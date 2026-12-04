import { test, expect, type Page } from '@playwright/test';

// La API se simula: estas pruebas cubren solo la app.
const user = {
  id: '1',
  username: 'ana',
  fullName: 'Ana',
  role: 'tenant_admin',
};

async function fill(page: Page) {
  await page.getByLabel('Usuario').fill('ana');
  await page.getByLabel('Contraseña', { exact: true }).fill('clave-segura');
  await page.getByRole('button', { name: 'Ingresar' }).click();
}

async function logout(page: Page) {
  await page.getByRole('button', { name: 'Abrir menú' }).click();
  await page.getByRole('button', { name: 'Cerrar sesión' }).click();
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
  // Durante la transición de Ionic conviven las dos pantallas.
  await expect(
    page.getByRole('heading', { name: 'Bienvenido, Ana' }),
  ).toBeVisible();
  await logout(page);
  await expect(page).toHaveURL(/\/login$/);
});

/** Simula la API para quien tiene sesión; devuelve lo enviado. */
async function mockApi(page: Page) {
  const sent: { url: string; body: unknown }[] = [];
  const session = { accessToken: 'a', refreshToken: 'r', user };
  await page.route('**/api/**', (route) => {
    const url = new URL(route.request().url()).pathname;
    const body = route.request().postDataJSON();
    sent.push({ url, body });
    if (url === '/api/auth/me') {
      return route.fulfill({
        json: {
          message: 'Bienvenido, Ana',
          user,
          tenant: null,
          pointsOfSale: [],
        },
      });
    }
    if (url === '/api/auth/device-pin') {
      return route.fulfill({ status: 201, json: { deviceToken: 'd1' } });
    }
    if (url === '/api/auth/login/device-pin' && body.pin !== '4821') {
      return route.fulfill({
        status: 410,
        json: { message: 'El PIN ya no está disponible.' },
      });
    }
    if (url.startsWith('/api/auth/login')) {
      return route.fulfill({ json: session });
    }
    return route.fulfill({ status: 204 });
  });
  return sent;
}

const heading = (page: Page, name: string) =>
  page.getByRole('heading', { name });

const field = (page: Page, label: string) =>
  page.getByLabel(label, { exact: true }).filter({ visible: true });

const press = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true }).click();

test('muestra el rol y recuerda al usuario', async ({ page }) => {
  await mockApi(page);
  await page.goto('/login');
  await fill(page);
  await expect(page.getByText('Rol: Administrador de comercio')).toBeVisible();
  await logout(page);

  await expect(heading(page, 'Hola, Ana')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Usar PIN' })).toHaveCount(0);
  await press(page, 'Entrar con otra cuenta');
  await expect(heading(page, 'Iniciar sesión')).toBeVisible();
});

test('configura el PIN desde el menú e ingresa con él', async ({ page }) => {
  const sent = await mockApi(page);
  await page.goto('/login');
  await fill(page);
  await expect(heading(page, 'Bienvenido, Ana')).toBeVisible();

  await page.getByRole('button', { name: 'Abrir menú' }).click();
  await page.getByRole('button', { name: 'Configuración' }).click();
  await page.getByText('PIN de acceso', { exact: true }).click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'PIN de acceso' }),
  ).toBeVisible();
  await field(page, 'Nuevo PIN').fill('4821');
  await field(page, 'Confirmar PIN').fill('4822');
  await field(page, 'Tu contraseña actual').fill('clave-segura');
  await press(page, 'Activar PIN');
  await expect(page.getByRole('alert')).toHaveText('Los PIN no coinciden.');
  await field(page, 'Confirmar PIN').fill('4821');
  await press(page, 'Activar PIN');
  await expect(page.getByRole('status')).toContainText('PIN guardado');

  // Las pantallas internas vuelven atrás; el menú está en las principales.
  await press(page, 'Volver');
  await page.getByRole('button', { name: 'Abrir menú' }).click();
  await page.getByRole('button', { name: 'Inicio' }).click();
  await logout(page);

  await expect(heading(page, 'Hola, Ana')).toBeVisible();
  await field(page, 'PIN').fill('4821');
  await press(page, 'Ingresar');
  await expect(heading(page, 'Bienvenido, Ana')).toBeVisible();
  expect(
    sent.find((r) => r.url === '/api/auth/login/device-pin')?.body,
  ).toEqual({ deviceToken: 'd1', pin: '4821' });

  // Un PIN anulado por la API obliga a usar la contraseña.
  await logout(page);
  await field(page, 'PIN').fill('0000');
  await press(page, 'Ingresar');
  await expect(page.getByRole('alert')).toHaveText(
    'El PIN ya no está disponible.',
  );
  await expect(field(page, 'Contraseña')).toBeVisible();
});

test('cierra la sesión por inactividad y lo avisa', async ({ page }) => {
  await page.clock.install();
  await mockApi(page);
  await page.goto('/login');
  await fill(page);
  await expect(heading(page, 'Bienvenido, Ana')).toBeVisible();
  await page.clock.fastForward('03:01');
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByText('se cerró por inactividad')).toBeVisible();
});

const seller = {
  id: '2',
  username: 'luis',
  fullName: 'Luis Díaz',
  role: 'seller',
};

async function openSettings(page: Page) {
  await expect(heading(page, 'Bienvenido, Ana')).toBeVisible();
  await page.getByRole('button', { name: 'Abrir menú' }).click();
  await page.getByRole('button', { name: 'Configuración' }).click();
  await expect(page.getByText('PIN de acceso', { exact: true })).toBeVisible();
}

/** Simula la configuración de sesión; devuelve los cambios enviados. */
async function mockSettings(page: Page) {
  let general = { idleLogout: true, idleMinutes: 3 };
  let other = { ...seller, ...general, tenantName: null, personalized: false };
  const sent: { method: string; url: string; body: unknown }[] = [];
  await page.route('**/api/session-settings**', (route) => {
    const method = route.request().method();
    const url = new URL(route.request().url()).pathname;
    const body = route.request().postDataJSON();
    if (method !== 'GET') {
      sent.push({ method, url, body });
      if (url === '/api/session-settings') general = body;
      else {
        other = {
          ...other,
          ...(method === 'PUT' ? body : general),
          personalized: method === 'PUT',
        };
      }
    }
    if (url === '/api/session-settings') {
      return route.fulfill({ json: { ...general, personalized: false } });
    }
    return route.fulfill({
      json: url === '/api/session-settings/users' ? [other] : other,
    });
  });
  return sent;
}

test('un administrador configura el cierre de sesión', async ({ page }) => {
  await mockApi(page);
  const sent = await mockSettings(page);
  await page.goto('/login');
  await fill(page);
  await openSettings(page);
  await page.getByText('Cierre de sesión', { exact: true }).click();

  const minutes = field(page, 'Minutos de inactividad');
  const status = page.getByRole('status').filter({ visible: true });
  await minutes.fill('200');
  await press(page, 'Guardar');
  expect(sent).toHaveLength(0);
  await minutes.fill('10');
  await press(page, 'Guardar');
  await expect(status).toHaveText('Configuración guardada.');
  expect(sent[0].body).toEqual({ idleLogout: true, idleMinutes: 10 });

  await press(page, 'Configurar usuarios');
  await page.locator('ion-searchbar input').fill('diaz');
  await press(page, 'Configurar a Luis Díaz');
  await expect(heading(page, 'Luis Díaz')).toBeVisible();
  await expect(minutes).toHaveValue('3');
  await minutes.fill('25');
  await press(page, 'Guardar');
  await expect(status).toHaveText('Configuración guardada.');
  await press(page, 'Usar la configuración general');
  await expect(status).toHaveText('Ahora usa la configuración general.');

  await press(page, 'Volver');
  await press(page, 'Cambio para todos');
  await page.getByRole('switch').filter({ visible: true }).click();
  await press(page, 'Aplicar a todos');
  await press(page, 'Cancelar');
  expect(sent).toHaveLength(3);
  await press(page, 'Aplicar a todos');
  await press(page, 'Confirmar');
  await expect(status).toHaveText('Configuración aplicada a todos.');
  expect(sent[3]).toEqual({
    method: 'PUT',
    url: '/api/session-settings/users',
    body: { idleLogout: false, idleMinutes: 3 },
  });
});

test('un vendedor solo configura su PIN', async ({ page }) => {
  await mockApi(page);
  await page.route('**/api/auth/login', (route) =>
    route.fulfill({
      json: {
        accessToken: 'a',
        refreshToken: 'r',
        user: { ...user, role: 'seller' },
      },
    }),
  );
  await page.goto('/login');
  await fill(page);
  await openSettings(page);
  await expect(page.getByText('Cierre de sesión', { exact: true })).toHaveCount(
    0,
  );
  await page.goto('/configuracion/sesion');
  await expect(page).not.toHaveURL(/sesion/);
});

/** Simula usuarios, comercios y puntos de venta; devuelve los cambios. */
async function mockUsers(page: Page, role: string) {
  await mockApi(page);
  const me = { ...user, role, tenantId: role === 'tenant_admin' ? 't1' : null };
  await page.route('**/api/auth/login', (route) =>
    route.fulfill({
      json: { accessToken: 'a', refreshToken: 'r', user: me },
    }),
  );
  const luis = {
    ...seller,
    tenantId: 't1',
    active: true,
    pointsOfSale: [],
  };
  const sent: { method: string; url: string; body: unknown }[] = [];
  await page.route(/\/api\/(users|tenants)(\/.*)?$/, (route) => {
    const method = route.request().method();
    const url = new URL(route.request().url()).pathname;
    const body = route.request().postDataJSON();
    if (method !== 'GET') sent.push({ method, url, body });
    if (url === '/api/tenants') {
      return route.fulfill({
        json: [{ id: 't1', name: 'El Tornillo', status: 'active' }],
      });
    }
    if (url === '/api/tenants/t1/points-of-sale') {
      return route.fulfill({
        json: [{ id: 'p1', name: 'Centro', address: null, active: true }],
      });
    }
    if (url.endsWith('/password')) return route.fulfill({ status: 204 });
    if (method === 'POST') {
      return route.fulfill({ status: 201, json: { ...luis, ...body } });
    }
    if (method === 'PATCH') {
      return route.fulfill({ json: { ...luis, ...body, pointsOfSale: [] } });
    }
    return route.fulfill({ json: url === '/api/users' ? [luis] : luis });
  });
  await page.goto('/login');
  await fill(page);
  await expect(heading(page, 'Bienvenido, Ana')).toBeVisible();
  await page.getByRole('button', { name: 'Abrir menú' }).click();
  return sent;
}

const openUsers = (page: Page) =>
  page.getByRole('button', { name: 'Gestión de usuarios' }).click();

const select = (page: Page, control: string) =>
  page.locator(`ion-select[formcontrolname="${control}"]:visible`).click();

async function choose(page: Page, role: 'radio' | 'checkbox', name: string) {
  await page.getByRole(role, { name }).click();
  await press(page, 'Aceptar');
  await expect(page.locator('ion-alert')).toHaveCount(0);
}

async function fillNewUser(page: Page, password: string) {
  await field(page, 'Nombre completo').fill('Marta Ruiz');
  await field(page, 'Usuario').fill('marta');
  await field(page, 'Contraseña').fill(password);
  await field(page, 'Confirmar contraseña').fill(password);
  await press(page, 'Crear');
}

test('el administrador de comercio crea un vendedor', async ({ page }) => {
  const sent = await mockUsers(page, 'tenant_admin');
  await openUsers(page);
  await press(page, 'Crear usuario');
  await expect(page.locator('ion-select:visible')).toHaveCount(1);

  await select(page, 'pointOfSaleIds');
  await choose(page, 'checkbox', 'Centro');
  await fillNewUser(page, 'debil');
  expect(sent).toHaveLength(0);
  await fillNewUser(page, 'Clave-segura1');
  await expect(page.getByRole('status')).toContainText('"marta" creado');
  expect(sent[0].body).toEqual({
    role: 'seller',
    username: 'marta',
    fullName: 'Marta Ruiz',
    password: 'Clave-segura1',
    pointOfSaleIds: ['p1'],
  });
});

test('el administrador global elige rol y comercio', async ({ page }) => {
  const sent = await mockUsers(page, 'platform_admin');
  await openUsers(page);
  await press(page, 'Crear usuario');
  await select(page, 'role');
  await choose(page, 'radio', 'Administrador de comercio');
  await select(page, 'tenantId');
  await choose(page, 'radio', 'El Tornillo');
  await fillNewUser(page, 'Clave-segura1');
  await expect(page.getByRole('status')).toContainText('"marta" creado');
  expect(sent[0].body).toMatchObject({ role: 'tenant_admin', tenantId: 't1' });
});

test('busca, modifica y restablece la contraseña', async ({ page }) => {
  const sent = await mockUsers(page, 'tenant_admin');
  await openUsers(page);
  await expect(heading(page, 'Luis Díaz')).toBeVisible();
  const search = page.locator('ion-searchbar input');
  await search.fill('nadie');
  await expect(page.getByText('Ningún usuario coincide')).toBeVisible();
  await search.fill('diaz');

  await press(page, 'Modificar a Luis Díaz');
  await field(page, 'Nombre completo').fill('Luis Díaz Mora');
  await press(page, 'Guardar cambios');
  await expect(page.getByRole('status')).toHaveText('Cambios guardados.');
  expect(sent[0].body).toMatchObject({ fullName: 'Luis Díaz Mora' });

  await press(page, 'Restablecer contraseña');
  // Durante la transición conviven las dos pantallas.
  await expect(page.locator('app-edit-user')).toBeHidden();
  await field(page, 'Contraseña').fill('Clave-segura1');
  await field(page, 'Confirmar contraseña').fill('Clave-segura2');
  await page
    .getByRole('button', { name: 'Restablecer contraseña', exact: true })
    .filter({ visible: true })
    .click();
  expect(sent).toHaveLength(1);
  await field(page, 'Confirmar contraseña').fill('Clave-segura1');
  await page
    .getByRole('button', { name: 'Restablecer contraseña', exact: true })
    .filter({ visible: true })
    .click();
  await expect(page.getByRole('status').filter({ visible: true })).toHaveText(
    'Contraseña actualizada.',
  );
  expect(sent[1]).toEqual({
    method: 'PUT',
    url: '/api/users/2/password',
    body: { password: 'Clave-segura1' },
  });
});

test('un vendedor no gestiona usuarios', async ({ page }) => {
  await mockUsers(page, 'seller');
  await expect(
    page.getByRole('button', { name: 'Configuración' }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Gestión de usuarios' }),
  ).toHaveCount(0);
  await page.goto('/usuarios');
  await expect(page).not.toHaveURL(/usuarios/);
});

/** Simula comercios y puntos de venta con estado; devuelve los cambios. */
async function mockTenants(page: Page, role: string) {
  await mockApi(page);
  await page.route('**/api/auth/login', (route) =>
    route.fulfill({
      json: { accessToken: 'a', refreshToken: 'r', user: { ...user, role } },
    }),
  );
  let tenant = { id: 't1', name: 'El Tornillo', taxId: null, status: 'active' };
  let point = {
    id: 'p1',
    name: 'Centro',
    address: null,
    active: true,
    tenantName: 'El Tornillo',
  };
  const sent: { method: string; url: string; body: unknown }[] = [];
  await page.route(/\/api\/(tenants|points-of-sale)(\/.*)?$/, (route) => {
    const method = route.request().method();
    const url = new URL(route.request().url()).pathname;
    const body = route.request().postDataJSON();
    if (method !== 'GET') sent.push({ method, url, body });
    if (method === 'POST') {
      return route.fulfill({ status: 201, json: { id: 'n', ...body } });
    }
    const isPoint = url.includes('points-of-sale');
    if (method === 'PATCH') {
      if (isPoint) point = { ...point, ...body };
      else tenant = { ...tenant, ...body };
    }
    const item = isPoint ? point : tenant;
    const list = url === '/api/tenants' || url === '/api/points-of-sale';
    return route.fulfill({ json: list && method === 'GET' ? [item] : item });
  });
  await page.goto('/login');
  await fill(page);
  await expect(heading(page, 'Bienvenido, Ana')).toBeVisible();
  await page.getByRole('button', { name: 'Abrir menú' }).click();
  return sent;
}

async function openTenants(page: Page, option: string) {
  await page.getByRole('button', { name: 'Gestión de comercios' }).click();
  await page.locator('ion-item:visible', { hasText: option }).first().click();
}

const status = (page: Page) =>
  page.getByRole('status').filter({ visible: true });

test('crea, modifica y suspende un comercio', async ({ page }) => {
  const sent = await mockTenants(page, 'platform_admin');
  await openTenants(page, 'Crear, modificar y suspender.');

  await press(page, 'Crear comercio');
  await field(page, 'Nombre del comercio').fill('La Esquina');
  await press(page, 'Crear');
  await expect(status(page)).toContainText('"La Esquina" creado');
  expect(sent[0].body).toEqual({ name: 'La Esquina' });
  await press(page, 'Volver');

  await press(page, 'Modificar El Tornillo');
  await field(page, 'NIT o cédula (opcional)').fill('900123');
  await press(page, 'Guardar cambios');
  await expect(status(page)).toHaveText('Cambios guardados.');
  expect(sent[1].body).toEqual({ name: 'El Tornillo', taxId: '900123' });
  await press(page, 'Volver');
  await expect(page.getByText('NIT o cédula: 900123')).toBeVisible();

  await press(page, 'Suspender El Tornillo');
  await press(page, 'Cancelar');
  await expect(page.locator('ion-alert')).toHaveCount(0);
  expect(sent).toHaveLength(2);
  await press(page, 'Suspender El Tornillo');
  await press(page, 'Confirmar');
  await expect(page.getByText('Estado: Suspendido')).toBeVisible();
  await press(page, 'Reactivar El Tornillo');
  await expect(page.getByText('Estado: Suspendido')).toHaveCount(0);
  expect(sent.slice(2).map((r) => r.body)).toEqual([
    { status: 'suspended' },
    { status: 'active' },
  ]);
});

test('crea, modifica y suspende un punto de venta', async ({ page }) => {
  const sent = await mockTenants(page, 'platform_admin');
  await openTenants(page, 'Los locales de cada comercio.');

  await press(page, 'Crear punto de venta');
  await select(page, 'tenantId');
  await choose(page, 'radio', 'El Tornillo');
  await field(page, 'Nombre del punto de venta').fill('Norte');
  await press(page, 'Crear');
  await expect(status(page)).toContainText('"Norte" creado');
  expect(sent[0]).toEqual({
    method: 'POST',
    url: '/api/tenants/t1/points-of-sale',
    body: { name: 'Norte' },
  });
  await press(page, 'Volver');

  await press(page, 'Modificar Centro');
  await field(page, 'Dirección (opcional)').fill('Calle 1');
  await press(page, 'Guardar cambios');
  await expect(status(page)).toHaveText('Cambios guardados.');
  await press(page, 'Volver');
  await expect(page.getByText('Dirección: Calle 1')).toBeVisible();

  await press(page, 'Suspender Centro');
  await press(page, 'Confirmar');
  await expect(page.getByText('Estado: Suspendido')).toBeVisible();
  expect(sent[2].body).toEqual({ active: false });
});

test('solo el administrador global gestiona comercios', async ({ page }) => {
  await mockTenants(page, 'tenant_admin');
  await expect(
    page.getByRole('button', { name: 'Gestión de usuarios' }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Gestión de comercios' }),
  ).toHaveCount(0);
  await page.goto('/comercios/listado');
  await expect(page).not.toHaveURL(/comercios/);
});
