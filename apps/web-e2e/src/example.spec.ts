import { test, expect, type Page } from '@playwright/test';

// La API se simula: estas pruebas cubren solo la web.
const user = {
  id: '1',
  username: 'ana',
  fullName: 'Ana',
  role: 'tenant_admin',
};

async function fill(page: Page) {
  await page.getByLabel('Usuario').fill('ana');
  await page.getByRole('textbox', { name: 'Contraseña' }).fill('clave-segura');
  await page.getByRole('button', { name: 'Ingresar' }).click();
}

test('sin sesión, la entrada es el login', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Iniciar sesión',
  );
});

test('muestra el error de credenciales', async ({ page }) => {
  await page.route('**/api/auth/login', (route) =>
    route.fulfill({
      status: 401,
      json: { message: 'Usuario o contraseña incorrectos.' },
    }),
  );
  await page.goto('/login');
  await fill(page);
  await expect(page.getByRole('alert')).toHaveText(
    'Usuario o contraseña incorrectos.',
  );
});

test('ingresa y cierra la sesión', async ({ page }) => {
  await page.route('**/api/auth/login', (route) =>
    route.fulfill({ json: { accessToken: 'a', refreshToken: 'r', user } }),
  );
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({
      json: {
        message: 'Bienvenido, Ana',
        user,
        tenant: null,
        pointsOfSale: [],
      },
    }),
  );
  await page.route('**/api/auth/logout', (route) =>
    route.fulfill({ status: 204 }),
  );
  await page.goto('/login');
  await fill(page);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Bienvenido, Ana',
  );
  await expect(page.getByText('Rol: Administrador de comercio')).toBeVisible();
  await page.getByRole('button', { name: 'Cerrar sesión' }).click();
  await expect(page).toHaveURL(/\/login$/);
});

test('tras cerrar sesión solo pide la contraseña, hasta cambiar de cuenta', async ({
  page,
}) => {
  const juan = { ...user, username: 'juan', fullName: 'Juan Pérez' };
  const sent: unknown[] = [];
  await page.route('**/api/auth/login', (route) => {
    sent.push(route.request().postDataJSON());
    return route.fulfill({
      json: { accessToken: 'a', refreshToken: 'r', user: juan },
    });
  });
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({
      json: {
        message: 'Bienvenido, Juan Pérez',
        user: juan,
        tenant: null,
        pointsOfSale: [],
      },
    }),
  );
  await page.route('**/api/auth/logout', (route) =>
    route.fulfill({ status: 204 }),
  );
  const heading = page.getByRole('heading', { level: 1 });
  const password = page.getByRole('textbox', { name: 'Contraseña' });

  await page.goto('/login');
  await page.getByLabel('Usuario').fill('juan');
  await password.fill('clave-segura');
  await page.getByRole('button', { name: 'Ingresar' }).click();
  await expect(heading).toHaveText('Bienvenido, Juan Pérez');
  await page.getByRole('button', { name: 'Cerrar sesión' }).click();

  await expect(heading).toHaveText('Hola, Juan');
  await expect(page.getByLabel('Usuario', { exact: true })).toHaveCount(0);
  await page.reload();
  await expect(heading).toHaveText('Hola, Juan');
  await password.fill('otra-entrada');
  await page.getByRole('button', { name: 'Ingresar' }).click();
  await expect(heading).toHaveText('Bienvenido, Juan Pérez');
  expect(sent[1]).toEqual({ username: 'juan', password: 'otra-entrada' });
  await page.getByRole('button', { name: 'Cerrar sesión' }).click();

  // Un envío vacío no debe dejar errores al cambiar de cuenta.
  await page.getByRole('button', { name: 'Ingresar' }).click();
  await page.getByRole('button', { name: 'Entrar con otra cuenta' }).click();
  await expect(heading).toHaveText('Iniciar sesión');
  await expect(page.getByLabel('Usuario')).toHaveValue('');
  await expect(page.getByText('Escribe tu')).toHaveCount(0);
  await page.reload();
  await expect(heading).toHaveText('Iniciar sesión');
});

test('cierra la sesión por inactividad y lo avisa', async ({ page }) => {
  await page.clock.install();
  await page.route('**/api/auth/login', (route) =>
    route.fulfill({ json: { accessToken: 'a', refreshToken: 'r', user } }),
  );
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({
      json: {
        message: 'Bienvenido, Ana',
        user,
        tenant: null,
        pointsOfSale: [],
      },
    }),
  );
  await page.route('**/api/auth/logout', (route) =>
    route.fulfill({ status: 204 }),
  );
  await page.goto('/login');
  await fill(page);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Bienvenido, Ana',
  );
  await page.clock.fastForward('03:01');
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('status')).toContainText(
    'se cerró por inactividad',
  );
});

test('configura el cierre por inactividad desde el menú', async ({ page }) => {
  await page.clock.install();
  await page.route('**/api/auth/login', (route) =>
    route.fulfill({ json: { accessToken: 'a', refreshToken: 'r', user } }),
  );
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({
      json: {
        message: 'Bienvenido, Ana',
        user,
        tenant: null,
        pointsOfSale: [],
      },
    }),
  );
  await page.route('**/api/auth/logout', (route) =>
    route.fulfill({ status: 204 }),
  );
  let stored = { idleLogout: true, idleMinutes: 3 };
  await page.route('**/api/session-settings', (route) => {
    if (route.request().method() === 'PUT') {
      stored = route.request().postDataJSON();
    }
    return route.fulfill({ json: stored });
  });
  // /auth/me debe devolver lo guardado, como la API real.
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({
      json: {
        message: 'Bienvenido, Ana',
        user,
        tenant: null,
        pointsOfSale: [],
        sessionSettings: stored,
      },
    }),
  );
  await page.goto('/login');
  await fill(page);
  await page.getByRole('button', { name: 'Abrir menú' }).click();
  await page.getByRole('link', { name: 'Configuraciones' }).click();

  const toggle = page.getByRole('switch');
  const minutes = page.getByLabel('Minutos de inactividad');
  const save = page.getByRole('button', { name: 'Guardar' });
  await toggle.click();
  await expect(minutes).toBeDisabled();
  await save.click();
  await expect(page.getByRole('status')).toHaveText('Configuración guardada.');
  await page.clock.fastForward('30:00');
  await expect(page).toHaveURL(/\/configuraciones$/);

  await toggle.click();
  await minutes.fill('10');
  await save.click();
  await expect(page.getByRole('status')).toHaveText('Configuración guardada.');
  await page.clock.fastForward('09:00');
  await expect(page).toHaveURL(/\/configuraciones$/);
  await page.clock.fastForward('10:01');
  await expect(page).toHaveURL(/\/login$/);
});

test('un vendedor no tiene acceso a las configuraciones', async ({ page }) => {
  const seller = { ...user, role: 'seller' };
  await page.route('**/api/auth/login', (route) =>
    route.fulfill({
      json: { accessToken: 'a', refreshToken: 'r', user: seller },
    }),
  );
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({
      json: {
        message: 'Bienvenido, Ana',
        user: seller,
        tenant: null,
        pointsOfSale: [],
      },
    }),
  );
  await page.goto('/login');
  await fill(page);
  await expect(page.getByText('Rol: Vendedor')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Abrir menú' })).toHaveCount(0);
  await page.goto('/configuraciones');
  await expect(page).toHaveURL(/\/$/);
  for (const url of [
    '/usuarios',
    '/usuarios/nuevo',
    '/configuraciones/usuarios',
    '/comercios',
    '/comercios/listado',
    '/comercios/nuevo',
    '/comercios/puntos-de-venta',
    '/comercios/puntos-de-venta/nuevo',
  ]) {
    await page.goto(url);
    await expect(page).toHaveURL(/\/$/);
  }
});

async function openMenuAs(page: Page, role: string) {
  const actor = {
    ...user,
    role,
    tenantId: role === 'platform_admin' ? null : 't1',
  };
  // Solo la consulta: la creación la simula cada prueba.
  await page.route('**/api/tenants/t1/points-of-sale', (route) =>
    route.request().method() !== 'GET'
      ? route.fallback()
      : route.fulfill({
          json: [
            { id: 'p1', name: 'Sede Centro', active: true },
            { id: 'p2', name: 'Sede Norte', active: true },
            { id: 'p3', name: 'Sede Cerrada', active: false },
          ],
        }),
  );
  await page.route('**/api/auth/login', (route) =>
    route.fulfill({
      json: { accessToken: 'a', refreshToken: 'r', user: actor },
    }),
  );
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({
      json: {
        message: 'Bienvenido, Ana',
        user: actor,
        tenant: null,
        pointsOfSale: [],
      },
    }),
  );
  await page.goto('/login');
  await fill(page);
  await page.getByRole('button', { name: 'Abrir menú' }).click();
}

async function openUserManagement(page: Page, role: string) {
  await openMenuAs(page, role);
  await page.getByRole('link', { name: 'Gestión de usuarios' }).click();
}

async function openCreateUser(page: Page, role: string) {
  // La gestión abre con el listado; la creación la simula cada prueba.
  await page.route('**/api/users', (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({ json: [] })
      : route.fallback(),
  );
  await openUserManagement(page, role);
  await page.getByRole('link', { name: 'Crear usuario' }).click();
}

async function fillPasswords(page: Page, password: string, repeat = password) {
  await page
    .getByRole('textbox', { name: 'Contraseña', exact: true })
    .fill(password);
  await page
    .getByRole('textbox', { name: 'Confirmar contraseña' })
    .fill(repeat);
}

/** El texto en reposo cubre el selector vacío: se pulsa el campo completo. */
const openPoints = (page: Page) =>
  page.locator('mat-form-field', { hasText: 'Puntos de venta' }).click();

async function fillNewUser(page: Page) {
  await page.getByLabel('Nombre completo').fill('Luis Díaz');
  await page.getByRole('textbox', { name: 'Usuario' }).fill('luis.diaz');
  await fillPasswords(page, 'Clave-segura1');
  await page.getByRole('button', { name: 'Crear', exact: true }).click();
}

test('el administrador global elige rol y comercio', async ({ page }) => {
  await page.route('**/api/tenants', (route) =>
    route.fulfill({
      json: [{ id: 't1', name: 'Tienda Uno', status: 'active' }],
    }),
  );
  let sent: unknown;
  await page.route('**/api/users', (route) => {
    sent = route.request().postDataJSON();
    return route.fulfill({ status: 201, json: { username: 'luis.diaz' } });
  });
  await openCreateUser(page, 'platform_admin');

  await page.getByRole('combobox', { name: 'Rol' }).click();
  await expect(page.getByRole('option')).toHaveText([
    'Vendedor',
    'Administrador de comercio',
  ]);
  await page.getByRole('option', { name: 'Administrador de comercio' }).click();
  await page.getByRole('combobox', { name: 'Comercio' }).click();
  await page.getByRole('option', { name: 'Tienda Uno' }).click();
  await fillNewUser(page);

  await expect(page.getByRole('status')).toHaveText(
    'Usuario "luis.diaz" creado.',
  );
  expect(sent).toEqual({
    role: 'tenant_admin',
    tenantId: 't1',
    fullName: 'Luis Díaz',
    username: 'luis.diaz',
    password: 'Clave-segura1',
  });
  await expect(page.getByLabel('Nombre completo')).toHaveValue('');
});

test('el administrador de comercio solo crea vendedores', async ({ page }) => {
  let sent: unknown;
  await page.route('**/api/users', (route) => {
    sent = route.request().postDataJSON();
    return route.fulfill({
      status: 409,
      json: { message: 'El nombre de usuario ya está en uso.' },
    });
  });
  await openCreateUser(page, 'tenant_admin');

  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Crear vendedor',
  );
  // Sin rol ni comercio: solo puede elegir puntos de venta.
  await expect(page.getByRole('combobox')).toHaveCount(1);
  await openPoints(page);
  await expect(page.getByRole('option')).toHaveText([
    'Sede Centro',
    'Sede Norte',
  ]);
  await page.getByRole('option', { name: 'Sede Centro' }).click();
  await page.getByRole('option', { name: 'Sede Norte' }).click();
  await page.keyboard.press('Escape');
  await fillNewUser(page);

  await expect(page.getByRole('alert')).toHaveText(
    'El nombre de usuario ya está en uso.',
  );
  expect(sent).toEqual({
    role: 'seller',
    fullName: 'Luis Díaz',
    username: 'luis.diaz',
    password: 'Clave-segura1',
    pointOfSaleIds: ['p1', 'p2'],
  });
});

test('el campo punto de venta aparece solo para vendedores', async ({
  page,
}) => {
  await page.route('**/api/tenants', (route) =>
    route.fulfill({
      json: [{ id: 't1', name: 'Tienda Uno', status: 'active' }],
    }),
  );
  let sent: unknown;
  await page.route('**/api/users', (route) => {
    sent = route.request().postDataJSON();
    return route.fulfill({ status: 201, json: { username: 'luis.diaz' } });
  });
  await openCreateUser(page, 'platform_admin');
  const role = page.getByRole('combobox', { name: 'Rol' });
  const points = page.getByRole('combobox', { name: 'Puntos de venta' });
  await expect(points).toHaveCount(0);

  await role.click();
  await page.getByRole('option', { name: 'Vendedor' }).click();
  await expect(page.getByText('Selecciona primero el comercio.')).toBeVisible();
  await page.getByRole('combobox', { name: 'Comercio' }).click();
  await page.getByRole('option', { name: 'Tienda Uno' }).click();
  await openPoints(page);
  await page.getByRole('option', { name: 'Sede Norte' }).click();
  await page.keyboard.press('Escape');

  // Al cambiar de rol el campo desaparece.
  await role.click();
  await page.getByRole('option', { name: 'Administrador de comercio' }).click();
  await expect(points).toHaveCount(0);
  await role.click();
  await page.getByRole('option', { name: 'Vendedor' }).click();
  await fillNewUser(page);

  await expect(page.getByRole('status')).toHaveText(
    'Usuario "luis.diaz" creado.',
  );
  expect(sent).toMatchObject({ role: 'seller', pointOfSaleIds: ['p2'] });
});

test('el administrador global crea puntos de venta', async ({ page }) => {
  await page.route('**/api/tenants', (route) =>
    route.fulfill({
      json: [{ id: 't1', name: 'Tienda Uno', status: 'active' }],
    }),
  );
  let sent: unknown;
  await page.route('**/api/tenants/t1/points-of-sale', (route) => {
    sent = route.request().postDataJSON();
    return route.fulfill({ status: 201, json: { name: 'Sede Centro' } });
  });
  await page.route('**/api/points-of-sale', (route) =>
    route.fulfill({ json: [] }),
  );
  await openMenuAs(page, 'platform_admin');
  await page.getByRole('link', { name: 'Gestión de comercios' }).click();
  await page
    .getByRole('link', { name: 'Puntos de venta', exact: true })
    .click();
  await page.getByRole('link', { name: 'Crear punto de venta' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Crear punto de venta',
  );

  await page.getByRole('combobox', { name: 'Comercio' }).click();
  await page.getByRole('option', { name: 'Tienda Uno' }).click();
  await page.getByLabel('Nombre del punto de venta').fill('Sede Centro');
  await page.getByRole('button', { name: 'Crear', exact: true }).click();

  await expect(page.getByRole('status')).toHaveText(
    'Punto de venta "Sede Centro" creado.',
  );
  // La dirección vacía no se envía.
  expect(sent).toEqual({ name: 'Sede Centro' });
});

test('el administrador de comercio no gestiona comercios', async ({ page }) => {
  await openMenuAs(page, 'tenant_admin');
  await expect(
    page.getByRole('link', { name: 'Gestión de usuarios' }),
  ).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'Gestión de comercios' }),
  ).toHaveCount(0);
  for (const url of [
    '/comercios',
    '/comercios/listado',
    '/comercios/nuevo',
    '/comercios/puntos-de-venta',
    '/comercios/puntos-de-venta/nuevo',
  ]) {
    await page.goto(url);
    await expect(page).toHaveURL(/\/$/);
  }
});

test('el administrador global crea comercios', async ({ page }) => {
  let sent: unknown;
  await page.route('**/api/tenants', (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: [] });
    sent = route.request().postDataJSON();
    return route.fulfill({ status: 201, json: { name: 'Tienda Nueva' } });
  });
  await openMenuAs(page, 'platform_admin');
  await page.getByRole('link', { name: 'Gestión de comercios' }).click();
  await page.getByRole('link', { name: 'Comercios', exact: true }).click();
  await page.getByRole('link', { name: 'Crear comercio' }).click();

  await page.getByLabel('Nombre del comercio').fill('Tienda Nueva');
  await page.getByRole('button', { name: 'Crear', exact: true }).click();

  await expect(page.getByRole('status')).toHaveText(
    'Comercio "Tienda Nueva" creado.',
  );
  // El NIT vacío no se envía.
  expect(sent).toEqual({ name: 'Tienda Nueva' });
});

test('no crea con una contraseña débil o que no coincide', async ({ page }) => {
  let calls = 0;
  await page.route('**/api/users', (route) => {
    calls++;
    return route.fulfill({ status: 201, json: { username: 'luis.diaz' } });
  });
  await openCreateUser(page, 'tenant_admin');
  await page.getByLabel('Nombre completo').fill('Luis Díaz');
  await page.getByRole('textbox', { name: 'Usuario' }).fill('luis.diaz');
  const create = page.getByRole('button', { name: 'Crear', exact: true });

  await fillPasswords(page, 'sinmayuscula1');
  await create.click();
  await expect(
    page.getByText('La contraseña no cumple los requisitos.'),
  ).toBeVisible();

  await fillPasswords(page, 'Clave-segura1', 'Clave-segura2');
  await create.click();
  await expect(page.getByText('Las contraseñas no coinciden.')).toBeVisible();
  expect(calls).toBe(0);
});

test('busca, modifica y restablece la contraseña', async ({ page }) => {
  const base = { role: 'seller', tenantId: 't1', active: true };
  const ana = {
    ...base,
    id: 'u1',
    username: 'aperez',
    fullName: 'Ana Pérez',
    pointsOfSale: [{ id: 'p1', name: 'Sede Centro' }],
  };
  const luis = {
    ...base,
    id: 'u2',
    username: 'ldiaz',
    fullName: 'Luis Díaz',
    pointsOfSale: [],
  };
  await page.route('**/api/users', (route) =>
    route.fulfill({ json: [ana, luis] }),
  );
  let changes: unknown;
  await page.route('**/api/users/u1', (route) => {
    if (route.request().method() !== 'PATCH') {
      return route.fulfill({ json: ana });
    }
    changes = route.request().postDataJSON();
    return route.fulfill({ json: { ...ana, fullName: 'Ana María Pérez' } });
  });
  let password: unknown;
  await page.route('**/api/users/u1/password', (route) => {
    password = route.request().postDataJSON();
    return route.fulfill({ status: 204 });
  });
  await openUserManagement(page, 'tenant_admin');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Gestión de usuarios',
  );
  await expect(page.getByRole('link', { name: 'Crear usuario' })).toBeVisible();

  const search = page.getByLabel('Buscar por nombre o usuario');
  const items = page
    .getByRole('listitem')
    .filter({ has: page.getByRole('heading') });
  await expect(items).toHaveCount(2);
  await search.fill('ldi');
  await expect(items).toHaveText(/Luis Díaz/);
  await search.fill('perez');
  await expect(items).toHaveCount(1);
  await page.getByRole('link', { name: 'Modificar a Ana Pérez' }).click();

  await expect(page.getByRole('textbox', { name: 'Contraseña' })).toHaveCount(
    0,
  );
  await page.getByLabel('Nombre completo').fill('Ana María Pérez');
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(page.getByRole('status')).toHaveText('Cambios guardados.');
  expect(changes).toEqual({
    fullName: 'Ana María Pérez',
    username: 'aperez',
    active: true,
    pointOfSaleIds: ['p1'],
  });

  await page.getByRole('link', { name: 'Restablecer contraseña' }).click();
  await fillPasswords(page, 'Clave-nueva-2');
  await page.getByRole('button', { name: 'Restablecer contraseña' }).click();
  await expect(page.getByRole('status')).toHaveText('Contraseña actualizada.');
  expect(password).toEqual({ password: 'Clave-nueva-2' });
});

test('personaliza el cierre de otro usuario', async ({ page }) => {
  const general = { idleLogout: true, idleMinutes: 3 };
  let ana = {
    id: 'u1',
    username: 'aperez',
    fullName: 'Ana Pérez',
    role: 'seller',
    tenantName: 'Tienda Uno',
    personalized: false,
    ...general,
  };
  await page.route('**/api/session-settings', (route) =>
    route.fulfill({ json: { ...general, personalized: false } }),
  );
  await page.route('**/api/session-settings/users', (route) =>
    route.fulfill({ json: [ana] }),
  );
  let sent: unknown;
  await page.route('**/api/session-settings/users/u1', (route) => {
    const method = route.request().method();
    if (method === 'PUT') {
      sent = route.request().postDataJSON();
      ana = { ...ana, ...(sent as typeof general), personalized: true };
    }
    if (method === 'DELETE') ana = { ...ana, ...general, personalized: false };
    return route.fulfill({ json: ana });
  });
  await openMenuAs(page, 'tenant_admin');
  await page.getByRole('link', { name: 'Configuraciones' }).click();
  await page.getByRole('link', { name: 'Configurar usuarios' }).click();
  await page.getByLabel('Buscar por nombre o usuario').fill('perez');
  await page.getByRole('link', { name: 'Configurar a Ana Pérez' }).click();
  // Varias pantallas tienen el mismo campo: hay que esperar a la nueva.
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Configurar usuario',
  );

  const restore = page.getByRole('button', {
    name: 'Usar la configuración general',
  });
  await expect(restore).toHaveCount(0);
  await page.getByLabel('Minutos de inactividad').fill('30');
  await page.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByRole('status')).toHaveText('Configuración guardada.');
  expect(sent).toEqual({ idleLogout: true, idleMinutes: 30 });

  await restore.click();
  await expect(page.getByRole('status')).toHaveText(
    'Ahora usa la configuración general.',
  );
  await expect(page.getByLabel('Minutos de inactividad')).toHaveValue('3');
});

test('aplica la misma configuración a todos, con confirmación', async ({
  page,
}) => {
  const base = {
    role: 'seller',
    tenantName: 'Tienda Uno',
    personalized: false,
    idleLogout: true,
    idleMinutes: 3,
  };
  let list = [
    { ...base, id: 'u1', username: 'aperez', fullName: 'Ana Pérez' },
    { ...base, id: 'u2', username: 'ldiaz', fullName: 'Luis Díaz' },
  ];
  const calls: string[] = [];
  await page.route('**/api/session-settings', (route) =>
    route.fulfill({ json: { ...base, personalized: false } }),
  );
  await page.route('**/api/session-settings/users', (route) => {
    const method = route.request().method();
    if (method === 'PUT') {
      const sent = route.request().postDataJSON();
      list = list.map((item) => ({ ...item, ...sent, personalized: true }));
    }
    if (method === 'DELETE') {
      list = list.map((item) => ({ ...item, ...base, id: item.id }));
    }
    if (method !== 'GET') calls.push(method);
    return route.fulfill({ json: list });
  });
  await openMenuAs(page, 'tenant_admin');
  await page.getByRole('link', { name: 'Configuraciones' }).click();
  await page.getByRole('link', { name: 'Configurar usuarios' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Configuración por usuario',
  );

  const apply = page.getByRole('button', { name: 'Aplicar a todos' });
  await page.getByLabel('Minutos de inactividad').fill('25');
  await apply.click();
  await expect(
    page.getByText('de todos los usuarios del listado (2). ¿Continuar?'),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Cancelar' }).click();
  expect(calls).toEqual([]);

  await apply.click();
  await page.getByRole('button', { name: 'Confirmar' }).click();
  await expect(page.getByRole('status')).toHaveText(
    'Configuración aplicada a todos.',
  );
  await expect(
    page.getByText('Cierre a los 25 min (personalizada)'),
  ).toHaveCount(2);

  await page
    .getByRole('button', { name: 'Todos con la configuración general' })
    .click();
  await page.getByRole('button', { name: 'Confirmar' }).click();
  await expect(page.getByRole('status')).toHaveText(
    'Todos usan ahora la configuración general.',
  );
  expect(calls).toEqual(['PUT', 'DELETE']);
});

test('lista y busca comercios y puntos de venta', async ({ page }) => {
  await page.route('**/api/tenants', (route) =>
    route.fulfill({
      json: [
        { id: 't1', name: 'Ferretería Uno', taxId: '900', status: 'active' },
        { id: 't2', name: 'Estanco Dos', taxId: null, status: 'suspended' },
      ],
    }),
  );
  await page.route('**/api/points-of-sale', (route) =>
    route.fulfill({
      json: [
        {
          id: 'p1',
          name: 'Sede Centro',
          address: 'Calle 10',
          active: true,
          tenantName: 'Ferretería Uno',
        },
        {
          id: 'p2',
          name: 'Sede Norte',
          address: null,
          active: true,
          tenantName: 'Estanco Dos',
        },
      ],
    }),
  );
  await openMenuAs(page, 'platform_admin');
  await page.getByRole('link', { name: 'Gestión de comercios' }).click();
  await page.getByRole('link', { name: 'Comercios', exact: true }).click();
  const items = page
    .getByRole('listitem')
    .filter({ has: page.getByRole('heading') });
  await expect(items).toHaveCount(2);
  await page.getByLabel('Buscar por nombre o NIT').fill('ferreteria');
  await expect(items).toHaveCount(1);
  await expect(items).toContainText('NIT o cédula: 900');

  await page.getByRole('link', { name: '← Gestión de comercios' }).click();
  await page
    .getByRole('link', { name: 'Puntos de venta', exact: true })
    .click();
  await expect(items).toHaveCount(2);
  await page.getByLabel('Buscar por nombre o comercio').fill('estanco');
  await expect(items).toHaveCount(1);
  await expect(items).toContainText('Sede Norte');
  await expect(
    page.getByRole('link', { name: 'Crear punto de venta' }),
  ).toBeVisible();
});

test('modifica y suspende un comercio', async ({ page }) => {
  let tenant = { id: 't1', name: 'Tienda Uno', taxId: '900', status: 'active' };
  const sent: unknown[] = [];
  await page.route('**/api/tenants', (route) =>
    route.fulfill({ json: [tenant] }),
  );
  await page.route('**/api/tenants/t1', (route) => {
    if (route.request().method() === 'PATCH') {
      sent.push(route.request().postDataJSON());
      tenant = { ...tenant, name: 'Tienda Renombrada' };
    }
    return route.fulfill({ json: tenant });
  });
  await page.route('**/api/tenants/t1/status', (route) => {
    sent.push(route.request().postDataJSON());
    tenant = { ...tenant, ...route.request().postDataJSON() };
    return route.fulfill({ json: tenant });
  });
  await openMenuAs(page, 'platform_admin');
  await page.getByRole('link', { name: 'Gestión de comercios' }).click();
  await page.getByRole('link', { name: 'Comercios', exact: true }).click();

  const suspend = page.getByRole('button', { name: 'Suspender Tienda Uno' });
  await suspend.click();
  await page.getByRole('button', { name: 'Cancelar' }).click();
  expect(sent).toEqual([]);
  await suspend.click();
  await page.getByRole('button', { name: 'Confirmar' }).click();
  await expect(page.getByText('Suspendido')).toBeVisible();
  await page.getByRole('button', { name: 'Reactivar Tienda Uno' }).click();
  await expect(page.getByText('Suspendido')).toHaveCount(0);

  await page.getByRole('link', { name: 'Modificar Tienda Uno' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Modificar comercio',
  );
  await page.getByLabel('Nombre del comercio').fill('Tienda Renombrada');
  await page.getByLabel('NIT o cédula').fill('');
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(page.getByRole('status')).toHaveText('Cambios guardados.');
  expect(sent).toEqual([
    { status: 'suspended' },
    { status: 'active' },
    { name: 'Tienda Renombrada', taxId: null },
  ]);
});

test('modifica y suspende un punto de venta', async ({ page }) => {
  let point = {
    id: 'p1',
    name: 'Sede Centro',
    address: 'Calle 10',
    active: true,
    tenantName: 'Tienda Uno',
  };
  const sent: unknown[] = [];
  await page.route('**/api/points-of-sale', (route) =>
    route.fulfill({ json: [point] }),
  );
  await page.route('**/api/points-of-sale/p1', (route) => {
    if (route.request().method() === 'PATCH') {
      const changes = route.request().postDataJSON();
      sent.push(changes);
      point = { ...point, ...changes };
    }
    return route.fulfill({ json: point });
  });
  await openMenuAs(page, 'platform_admin');
  await page.getByRole('link', { name: 'Gestión de comercios' }).click();
  await page
    .getByRole('link', { name: 'Puntos de venta', exact: true })
    .click();

  await page.getByRole('button', { name: 'Suspender Sede Centro' }).click();
  await page.getByRole('button', { name: 'Confirmar' }).click();
  await expect(page.getByText('Suspendido')).toBeVisible();

  await page.getByRole('link', { name: 'Modificar Sede Centro' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Modificar punto de venta',
  );
  await page.getByLabel('Dirección').fill('Carrera 5');
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(page.getByRole('status')).toHaveText('Cambios guardados.');
  expect(sent).toEqual([
    { active: false },
    { name: 'Sede Centro', address: 'Carrera 5' },
  ]);
});
