/**
 * Reglas por rol contra una API y una base reales. Requiere migraciones
 * aplicadas y el administrador global del seed (SEED_ADMIN_*).
 */
import axios, { type AxiosResponse } from 'axios';

const run = Date.now().toString(36);
const password = 'Clave-de-prueba-123';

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
      phone: '3001234567',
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
      await createUser(admin, 'seller', { role: 'seller' }),
      201,
    ).id;
    seller = expectStatus(await login(`seller.${run}`), 200).accessToken;
  });

  it('exige token', async () => {
    expectStatus(await call('get', '/tenants'), 401);
  });

  it('solo los administradores configuran la sesión de su comercio', async () => {
    const url = '/session-settings';
    const settings = { idleLogout: false, idleMinutes: 15 };

    expectStatus(await call('get', url, seller), 403);
    expectStatus(await call('put', url, seller, settings), 403);
    expectStatus(
      await call('put', url, admin, { idleLogout: true, idleMinutes: 0 }),
      400,
      /entre 1 y 120/,
    );

    expectStatus(await call('put', url, admin, settings), 200);
    expect(expectStatus(await call('get', url, admin), 200)).toEqual({
      ...settings,
      personalized: false,
    });
    // El vendedor del mismo comercio la recibe al ingresar.
    expect(
      expectStatus(await login(`seller.${run}`), 200).sessionSettings,
    ).toEqual(settings);
    expect(
      expectStatus(await call('get', '/auth/me', seller), 200).sessionSettings,
    ).toEqual(settings);

    // Otro comercio conserva los valores por defecto.
    expectStatus(
      await createUser(root, 'adminb', {
        role: 'tenant_admin',
        tenantId: ids['tenant_b'],
      }),
      201,
    );
    const other = expectStatus(await login(`adminb.${run}`), 200);
    expect(other.sessionSettings).toEqual({
      idleLogout: true,
      idleMinutes: 3,
    });

    // Guardar de nuevo actualiza la misma fila.
    const updated = { idleLogout: true, idleMinutes: 20 };
    expectStatus(await call('put', url, admin, updated), 200);
    expect(expectStatus(await call('get', url, admin), 200)).toMatchObject(
      updated,
    );
  });

  it('personaliza la sesión de otros usuarios según el rol', async () => {
    const url = (id: string) => `/session-settings/users/${id}`;
    const own = { idleLogout: true, idleMinutes: 45 };
    const sellerSettings = async () =>
      expectStatus(await call('get', '/auth/me', seller), 200).sessionSettings;
    const general = await sellerSettings();

    expectStatus(await call('get', '/session-settings/users', seller), 403);
    expectStatus(await call('put', url(ids['seller']), seller, own), 403);
    const peer = expectStatus(
      await createUser(root, 'colega', {
        role: 'tenant_admin',
        tenantId: ids['tenant_a'],
      }),
      201,
    );
    expectStatus(await call('put', url(peer.id), admin, own), 403);

    const listed = expectStatus(
      await call('get', '/session-settings/users', admin),
      200,
    ) as { role: string; tenantName: string }[];
    expect(listed.every((user) => user.role === 'seller')).toBe(true);
    expect(new Set(listed.map((user) => user.tenantName)).size).toBe(1);

    expect(
      expectStatus(await call('put', url(ids['seller']), admin, own), 200),
    ).toMatchObject({ ...own, personalized: true });
    expect(await sellerSettings()).toEqual(own);
    expect(
      expectStatus(await login(`seller.${run}`), 200).sessionSettings,
    ).toEqual(own);

    expect(
      expectStatus(await call('delete', url(ids['seller']), admin), 200),
    ).toMatchObject({ ...general, personalized: false });
    expect(await sellerSettings()).toEqual(general);

    // El propio no aparece ni se puede personalizar.
    for (const token of [admin, root]) {
      const me = expectStatus(await call('get', '/auth/me', token), 200).user;
      const list = expectStatus(
        await call('get', '/session-settings/users', token),
        200,
      ) as { id: string }[];
      expect(list.map((user) => user.id)).not.toContain(me.id);
      expectStatus(
        await call('put', url(me.id), token, own),
        400,
        /configuración general/,
      );
    }

    // El administrador global configura a cualquier otro.
    expectStatus(await call('put', url(ids['admin']), root, own), 200);
    expect(
      expectStatus(await call('get', '/session-settings', admin), 200)
        .personalized,
    ).toBe(true);
    expectStatus(await call('delete', url(ids['admin']), root), 200);

    // Un usuario de otro comercio no existe para el administrador.
    const foreign = expectStatus(
      await createUser(root, 'foraneo', {
        role: 'seller',
        tenantId: ids['tenant_b'],
      }),
      201,
    );
    expectStatus(await call('put', url(foreign.id), admin, own), 404);
    expect(foreign).not.toHaveProperty('idleMinutes');
  });

  it('aplica la misma configuración a todos sus vendedores', async () => {
    const url = '/session-settings/users';
    const all = { idleLogout: true, idleMinutes: 25 };
    const outsider = expectStatus(
      await createUser(root, 'externo', {
        role: 'seller',
        tenantId: ids['tenant_b'],
      }),
      201,
    );
    type Item = { id: string; role: string; personalized: boolean };
    expectStatus(await createUser(admin, 'segundo', { role: 'seller' }), 201);

    expectStatus(await call('put', url, seller, all), 403);
    expectStatus(await call('delete', url, seller), 403);
    expectStatus(
      await call('put', url, admin, { idleLogout: true, idleMinutes: 500 }),
      400,
    );

    const updated: Item[] = expectStatus(
      await call('put', url, admin, all),
      200,
    );
    expect(updated.length).toBeGreaterThan(1);
    for (const user of updated) {
      expect(user).toMatchObject({ ...all, role: 'seller' });
    }
    // Ni quien lo aplica ni otro comercio cambian.
    expect(
      expectStatus(await call('get', '/session-settings', admin), 200)
        .personalized,
    ).toBe(false);
    expect(
      expectStatus(await call('get', `${url}/${outsider.id}`, root), 200)
        .personalized,
    ).toBe(false);

    const restored: Item[] = expectStatus(
      await call('delete', url, admin),
      200,
    );
    expect(restored.some((user) => user.personalized)).toBe(false);
  });

  it('lista los puntos de venta visibles con su comercio', async () => {
    type Point = { id: string; tenantId: string; tenantName: string };
    const all: Point[] = expectStatus(
      await call('get', '/points-of-sale', root),
      200,
    );
    expect(all.map((point) => point.id)).toEqual(
      expect.arrayContaining([ids['pos_a'], ids['pos_b']]),
    );
    expect(all.every((point) => point.tenantName)).toBe(true);

    const own: Point[] = expectStatus(
      await call('get', '/points-of-sale', admin),
      200,
    );
    expect(own.every((point) => point.tenantId === ids['tenant_a'])).toBe(true);
    expectStatus(await call('get', '/points-of-sale', seller), 403);
  });

  it('edita y suspende puntos de venta', async () => {
    const point = expectStatus(
      await call('post', `/tenants/${ids['tenant_a']}/points-of-sale`, root, {
        name: 'Temporal',
        address: 'Calle 1',
      }),
      201,
    );
    const url = `/points-of-sale/${point.id}`;
    const worker = expectStatus(
      await createUser(admin, 'cajero', {
        role: 'seller',
        pointOfSaleIds: [point.id],
      }),
      201,
    );
    const token = expectStatus(await login(`cajero.${run}`), 200).accessToken;
    const welcome = async () =>
      expectStatus(await call('get', '/auth/me', token), 200).pointsOfSale;

    expectStatus(await call('patch', url, admin, { active: false }), 403);
    expectStatus(await call('patch', url, seller, { active: false }), 403);
    expectStatus(await call('patch', url, root, { name: ' ' }), 400);
    expectStatus(
      await call('patch', url, root, { tenantId: ids['tenant_b'] }),
      400,
    );
    expect(
      expectStatus(
        await call('patch', url, root, { name: 'Renombrado', address: null }),
        200,
      ),
    ).toMatchObject({ name: 'Renombrado', address: null, active: true });

    expect(await welcome()).toHaveLength(1);
    expectStatus(await call('patch', url, root, { active: false }), 200);
    expect(await welcome()).toHaveLength(0);
    expectStatus(
      await createUser(admin, 'tarde', {
        role: 'seller',
        pointOfSaleIds: [point.id],
      }),
      400,
      /inactivo/,
    );
    // La asignación sigue ahí al reactivarlo.
    expectStatus(await call('patch', url, root, { active: true }), 200);
    expect(await welcome()).toHaveLength(1);
    expect(worker.pointsOfSale).toHaveLength(1);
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

  it('exige una contraseña segura al crear', async () => {
    for (const [weak, message] of [
      ['Ab1', /entre 8 y 128/],
      ['sin-mayuscula-1', /una mayúscula/],
      ['Sin-numero', /un número/],
    ] as const) {
      expectStatus(
        await createUser(admin, 'debil', { role: 'seller', password: weak }),
        400,
        message,
      );
    }
  });

  it('el teléfono es obligatorio al crear, se normaliza y se puede cambiar', async () => {
    expectStatus(
      await createUser(admin, 'sintel', { role: 'seller', phone: undefined }),
      400,
      /teléfono es obligatorio/,
    );
    for (const phone of ['123', 'abc1234567', '+57 300 123 4567 0000 1']) {
      expectStatus(
        await createUser(admin, `mal${phone.length}`, {
          role: 'seller',
          phone,
        }),
        400,
        /7 a 15 dígitos/,
      );
    }
    const created = expectStatus(
      await createUser(admin, 'contel', {
        role: 'seller',
        phone: '+57 (300) 123-45.67',
      }),
      201,
    );
    expect(created.phone).toBe('+573001234567');

    const url = `/users/${created.id}`;
    expect(
      expectStatus(
        await call('patch', url, admin, { phone: '604 444 5555' }),
        200,
      ).phone,
    ).toBe('6044445555');
    // No se puede borrar.
    expectStatus(await call('patch', url, admin, { phone: null }), 400);
    expectStatus(await call('patch', url, admin, { phone: '' }), 400);
    // Lo ven el listado y la configuración de sesión.
    const listed = expectStatus(await call('get', '/users', admin), 200);
    expect(listed.find((u: { id: string }) => u.id === created.id).phone).toBe(
      '6044445555',
    );
  });

  it('modifica usuarios según el rol', async () => {
    const created = expectStatus(
      await createUser(admin, 'editable', { role: 'seller' }),
      201,
    );
    const url = `/users/${created.id}`;
    const updated = expectStatus(
      await call('patch', url, admin, {
        fullName: 'Nombre Nuevo',
        username: `editado.${run}`,
        pointOfSaleIds: [ids['pos_a']],
      }),
      200,
    );
    expect(updated).toMatchObject({
      fullName: 'Nombre Nuevo',
      username: `editado.${run}`,
    });
    expect(updated.pointsOfSale).toHaveLength(1);

    // Un fallo no deja cambios a medias.
    expectStatus(
      await call('patch', url, admin, {
        fullName: 'No debe quedar',
        pointOfSaleIds: [ids['pos_b']],
      }),
      404,
    );
    expect(expectStatus(await call('get', url, admin), 200).fullName).toBe(
      'Nombre Nuevo',
    );

    expectStatus(
      await call('patch', url, admin, { password: 'Otra-clave-1' }),
      400,
    );
    expectStatus(
      await call('patch', url, admin, { role: 'tenant_admin' }),
      400,
    );
    expectStatus(
      await call('patch', url, admin, { tenantId: ids['tenant_b'] }),
      403,
    );
    expectStatus(
      await call('patch', url, root, { tenantId: ids['tenant_b'] }),
      400,
    );
    expectStatus(await call('patch', url, seller, { fullName: 'x' }), 403);
    expectStatus(
      await call('patch', `/users/${ids['admin']}`, admin, { fullName: 'x' }),
      403,
    );
  });

  it('restablece la contraseña y cierra las sesiones', async () => {
    const created = expectStatus(
      await createUser(admin, 'reinicio', { role: 'seller' }),
      201,
    );
    const session = expectStatus(await login(`reinicio.${run}`), 200);
    const url = `/users/${created.id}/password`;
    const next = 'Clave-renovada-2';

    expectStatus(await call('put', url, seller, { password: next }), 403);
    expectStatus(await call('put', url, admin, { password: 'debil' }), 400);
    expectStatus(await call('put', url, admin, { password: next }), 204);

    expectStatus(await login(`reinicio.${run}`), 401);
    expectStatus(await login(`reinicio.${run}`, next), 200);
    expectStatus(
      await call('post', '/auth/refresh', undefined, {
        refreshToken: session.refreshToken,
      }),
      401,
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
