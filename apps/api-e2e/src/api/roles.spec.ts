/**
 * Reglas por rol contra una API y una base reales. Requiere migraciones
 * aplicadas y el administrador global del seed (SEED_ADMIN_*).
 */
import axios, { type AxiosResponse } from 'axios';

const run = Date.now().toString(36);
const password = 'clave-de-prueba-123';

const call = (method: string, url: string, token?: string, data?: unknown) =>
  axios.request({
    method,
    url: `/api${url}`,
    data,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    validateStatus: () => true,
  });

function expectStatus(res: AxiosResponse, status: number, message?: RegExp) {
  expect({ status: res.status, data: res.data }).toMatchObject({ status });
  if (message) expect(String(res.data.message)).toMatch(message);
  return res.data;
}

const login = (username: string, secret = password) =>
  call('post', '/auth/login', undefined, { username, password: secret });

describe('reglas por rol', () => {
  let root: string;
  let admin: string;
  let seller: string;
  const ids: Record<string, string> = {};

  const createUser = (token: string, name: string, body: object) =>
    call('post', '/users', token, {
      username: `${name}.${run}`,
      fullName: name,
      password,
      ...body,
    });

  beforeAll(async () => {
    const res = await login(
      process.env['SEED_ADMIN_USERNAME'] as string,
      process.env['SEED_ADMIN_PASSWORD'],
    );
    root = expectStatus(res, 200).accessToken;

    for (const key of ['a', 'b']) {
      const tenant = expectStatus(
        await call('post', '/tenants', root, { name: `Tienda ${key} ${run}` }),
        201,
      );
      ids[`tenant_${key}`] = tenant.id;
      ids[`pos_${key}`] = expectStatus(
        await call('post', `/tenants/${tenant.id}/points-of-sale`, root, {
          name: 'Centro',
        }),
        201,
      ).id;
    }

    ids['admin'] = expectStatus(
      await createUser(root, 'admin', {
        role: 'tenant_admin',
        tenantId: ids['tenant_a'],
      }),
      201,
    ).id;
    admin = expectStatus(await login(`admin.${run}`), 200).accessToken;

    ids['seller'] = expectStatus(
      await createUser(admin, 'seller', { role: 'seller', pin: '4821' }),
      201,
    ).id;
    seller = expectStatus(await login(`seller.${run}`), 200).accessToken;
  });

  it('exige token', async () => {
    expectStatus(await call('get', '/tenants'), 401);
  });

  it('no permite crear administradores globales', async () => {
    expectStatus(
      await createUser(root, 'otro', { role: 'platform_admin' }),
      403,
      /no se puede crear desde la app/,
    );
  });

  it('no devuelve hashes', async () => {
    const user = expectStatus(
      await call('get', `/users/${ids['seller']}`, admin),
      200,
    );
    expect(user).toMatchObject({ hasPin: true });
    expect(user).not.toHaveProperty('passwordHash');
    expect(user).not.toHaveProperty('pinHash');
  });

  it('rechaza usuarios y puntos de venta duplicados', async () => {
    expectStatus(
      await createUser(admin, 'seller', { role: 'seller' }),
      409,
      /ya está en uso/,
    );
    expectStatus(
      await call('post', `/tenants/${ids['tenant_a']}/points-of-sale`, root, {
        name: 'Centro',
      }),
      409,
    );
  });

  it('no deja asignar una tienda a un vendedor', async () => {
    expectStatus(
      await call('put', `/users/${ids['seller']}/tenant`, root, {
        tenantId: ids['tenant_b'],
      }),
      400,
      /No se puede asignar una tienda a un vendedor/,
    );
  });

  it('no asigna puntos de venta a administradores', async () => {
    expectStatus(
      await call('post', `/users/${ids['admin']}/points-of-sale`, root, {
        pointOfSaleId: ids['pos_a'],
      }),
      400,
      /administrador de comercio/,
    );
  });

  it('solo asigna puntos de venta del mismo comercio', async () => {
    const url = `/users/${ids['seller']}/points-of-sale`;
    expectStatus(
      await call('post', url, root, { pointOfSaleId: ids['pos_b'] }),
      400,
      /otro comercio/,
    );
    expectStatus(
      await call('post', url, admin, { pointOfSaleId: ids['pos_b'] }),
      404,
    );
    const user = expectStatus(
      await call('post', url, admin, { pointOfSaleId: ids['pos_a'] }),
      201,
    );
    expect(user.pointsOfSale).toHaveLength(1);
    expectStatus(
      await call('post', url, admin, { pointOfSaleId: ids['pos_a'] }),
      409,
    );
    expectStatus(await call('delete', `${url}/${ids['pos_a']}`, admin), 204);
    expectStatus(
      await call('post', url, root, { pointOfSaleId: ids['pos_a'] }),
      201,
    );
  });

  it('no deja un usuario a medias si falla una asignación', async () => {
    expectStatus(
      await createUser(root, 'medias', {
        role: 'seller',
        tenantId: ids['tenant_a'],
        pointOfSaleIds: [ids['pos_b']],
      }),
      400,
    );
    expectStatus(await login(`medias.${run}`), 401);
  });

  it('limita al administrador de comercio a su comercio', async () => {
    expect(
      expectStatus(await call('get', '/tenants', admin), 200),
    ).toHaveLength(1);
    expectStatus(await call('get', `/tenants/${ids['tenant_b']}`, admin), 404);
    expectStatus(
      await call('post', '/tenants', admin, { name: 'x' }),
      403,
      /Solo el administrador global/,
    );
    expectStatus(
      await call('post', `/tenants/${ids['tenant_a']}/points-of-sale`, admin, {
        name: 'Norte',
      }),
      403,
    );
    expectStatus(
      await createUser(admin, 'admin2', { role: 'tenant_admin' }),
      403,
    );
    expectStatus(
      await createUser(admin, 'ajeno', {
        role: 'seller',
        tenantId: ids['tenant_b'],
      }),
      403,
    );
    const users = expectStatus(await call('get', '/users', admin), 200);
    expect(
      users.every(
        (user: { tenantId: string }) => user.tenantId === ids['tenant_a'],
      ),
    ).toBe(true);
  });

  it('al vendedor solo le muestra la bienvenida', async () => {
    const me = expectStatus(await call('get', '/auth/me', seller), 200);
    expect(me.message).toMatch(/Bienvenido/);
    expectStatus(await call('get', '/users', seller), 403);
    expectStatus(await call('get', '/tenants', seller), 403);
    expectStatus(
      await createUser(seller, 'nadie', { role: 'seller' }),
      403,
      /no puede crear usuarios/,
    );
  });

  it('ingresa con PIN solo en un dispositivo autorizado', async () => {
    expectStatus(await call('post', '/devices', root, { name: 'Caja' }), 403);
    const device = expectStatus(
      await call('post', '/devices', admin, { name: 'Caja' }),
      201,
    );
    const body = {
      deviceToken: device.deviceToken,
      username: `seller.${run}`,
      pin: '4821',
    };
    expectStatus(
      await call('post', '/auth/login/pin', undefined, {
        ...body,
        deviceToken: 'inventado',
      }),
      401,
      /Dispositivo/,
    );
    const session = expectStatus(
      await call('post', '/auth/login/pin', undefined, body),
      200,
    );

    expectStatus(await call('delete', `/devices/${device.id}`, admin), 204);
    expectStatus(await call('get', '/auth/me', session.accessToken), 401);
    expectStatus(await call('post', '/auth/login/pin', undefined, body), 401);
  });

  it('bloquea tras 5 intentos aunque lleguen en paralelo', async () => {
    expectStatus(await createUser(admin, 'bloqueo', { role: 'seller' }), 201);
    const attempts = await Promise.all(
      Array.from({ length: 8 }, () => login(`bloqueo.${run}`, 'equivocada')),
    );
    expect(
      attempts.filter((res) => /bloqueado/.test(res.data.message)),
    ).toHaveLength(3);
    expectStatus(await login(`bloqueo.${run}`), 401, /bloqueado/);
  });

  it('usa cada token de renovación una sola vez', async () => {
    const { refreshToken } = expectStatus(await login(`admin.${run}`), 200);
    const body = { refreshToken };
    expectStatus(await call('post', '/auth/refresh', undefined, body), 200);
    expectStatus(await call('post', '/auth/refresh', undefined, body), 401);
  });

  it('desactivar un vendedor corta su acceso', async () => {
    const url = `/users/${ids['seller']}/status`;
    expectStatus(await call('patch', url, admin, { active: false }), 200);
    expectStatus(await call('get', '/auth/me', seller), 403, /inactivo/);
    expectStatus(await login(`seller.${run}`), 403);
    expectStatus(await call('patch', url, admin, { active: true }), 200);
  });

  it('reasigna la tienda de un administrador y suspende comercios', async () => {
    const moved = expectStatus(
      await call('put', `/users/${ids['admin']}/tenant`, root, {
        tenantId: ids['tenant_b'],
      }),
      200,
    );
    expect(moved.tenantId).toBe(ids['tenant_b']);
    expectStatus(await call('get', '/tenants', admin), 401);

    expectStatus(
      await call('patch', `/tenants/${ids['tenant_b']}/status`, root, {
        status: 'suspended',
      }),
      200,
    );
    expectStatus(await login(`admin.${run}`), 403, /suspendido/);
  });
});
