/**
 * PIN personal de la app móvil, contra una API y una base reales. Requiere
 * migraciones aplicadas y el administrador global del seed (SEED_ADMIN_*).
 */
import axios from 'axios';

const run = `p${Date.now().toString(36)}`;
const password = 'Clave-de-prueba-123';

const call = (method: string, url: string, token?: string, data?: unknown) =>
  axios.request({
    method,
    url: `/api${url}`,
    data,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    validateStatus: () => true,
  });

const login = async (username: string, secret = password) =>
  (await call('post', '/auth/login', undefined, { username, password: secret }))
    .data.accessToken as string;

const pinLogin = (deviceToken: string, pin: string) =>
  call('post', '/auth/login/device-pin', undefined, { deviceToken, pin });

describe('PIN personal', () => {
  let root: string;
  let seller: string;
  let sellerId: string;

  const activate = async (token: string, pin = '4821') => {
    const res = await call('post', '/auth/device-pin', token, {
      password,
      pin,
    });
    expect(res.status).toBe(201);
    return res.data.deviceToken as string;
  };

  beforeAll(async () => {
    root = await login(
      process.env['SEED_ADMIN_USERNAME'] as string,
      process.env['SEED_ADMIN_PASSWORD'],
    );
    const tenant = await call('post', '/tenants', root, { name: `T ${run}` });
    const user = await call('post', '/users', root, {
      role: 'seller',
      tenantId: tenant.data.id,
      username: `seller.${run}`,
      fullName: 'Vendedor',
      phone: '3001234567',
      password,
    });
    sellerId = user.data.id;
    seller = await login(`seller.${run}`);
  });

  it('exige sesión, la contraseña actual y 4 dígitos', async () => {
    const url = '/auth/device-pin';
    const send = (token: string | undefined, data: object) =>
      call('post', url, token, data);

    expect((await send(undefined, { password, pin: '4821' })).status).toBe(401);
    expect((await send(seller, { password: 'otra', pin: '4821' })).status).toBe(
      400,
    );
    expect((await send(seller, { password, pin: '48210' })).status).toBe(400);
  });

  it('ingresa con el PIN, también el administrador global', async () => {
    for (const token of [seller, root]) {
      const secret =
        token === root ? process.env['SEED_ADMIN_PASSWORD'] : password;
      const created = await call('post', '/auth/device-pin', token, {
        password: secret,
        pin: '4821',
      });
      const { deviceToken } = created.data;
      const res = await pinLogin(deviceToken, '4821');
      expect(res.status).toBe(200);
      expect((await call('get', '/auth/me', res.data.accessToken)).status).toBe(
        200,
      );
      await call('post', '/auth/device-pin/revoke', undefined, { deviceToken });
      expect((await pinLogin(deviceToken, '4821')).status).toBe(410);
    }
  });

  it('anula el PIN al quinto error', async () => {
    const device = await activate(seller);
    for (let i = 0; i < 4; i++) {
      expect((await pinLogin(device, '0000')).status).toBe(401);
    }
    expect((await pinLogin(device, '0000')).status).toBe(410);
    expect((await pinLogin(device, '4821')).status).toBe(410);
  });

  it('anula el PIN al restablecer la contraseña', async () => {
    const device = await activate(seller);
    const reset = await call('put', `/users/${sellerId}/password`, root, {
      password,
    });
    expect(reset.status).toBe(204);
    expect((await pinLogin(device, '4821')).status).toBe(410);
  });
});
