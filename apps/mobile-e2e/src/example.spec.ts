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
  await page.getByRole('button', { name: 'Salir' }).click();
  await expect(page).toHaveURL(/\/login$/);
});
