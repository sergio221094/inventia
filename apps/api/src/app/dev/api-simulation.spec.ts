import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { decide, matchesPath, parseConfig } from './api-simulation';

const always = () => 0;
const never = () => 0.99;

describe('simulador de respuestas', () => {
  it('compara rutas con :parámetros y * al final', () => {
    expect(matchesPath('/products', '/products')).toBe(true);
    expect(matchesPath('/products', '/products/1')).toBe(false);
    expect(matchesPath('/products/:id/price', '/products/abc/price')).toBe(
      true,
    );
    expect(matchesPath('/products/*', '/products/abc/price')).toBe(true);
    expect(matchesPath('/products/*', '/products')).toBe(false);
    expect(matchesPath('/products', '/products?search=x')).toBe(true);
  });

  it('desactivado, excluido u OPTIONS: no hace nada', () => {
    expect(decide({ enabled: false, delayMs: 10 }, 'GET', '/x')).toBeNull();
    expect(
      decide(
        { enabled: true, exclude: ['/auth/login'] },
        'POST',
        '/auth/login',
      ),
    ).toBeNull();
    expect(decide({ enabled: true }, 'OPTIONS', '/x')).toBeNull();
  });

  it('aplica la demora y el error generales, con mensaje por código', () => {
    const d = decide(
      { enabled: true, delayMs: 100, jitterMs: 50, error: { status: 503 } },
      'GET',
      '/products',
      () => 0.5,
    );
    expect(d?.delayMs).toBe(125);
    expect(d?.error).toEqual({
      type: 'http',
      status: 503,
      message: 'Servicio no disponible (simulado).',
    });
  });

  it('respeta la probabilidad del error', () => {
    const config = {
      enabled: true,
      error: { status: 500, probability: 0.3 },
    };
    expect(decide(config, 'GET', '/x', always)?.error?.status).toBe(500);
    expect(decide(config, 'GET', '/x', never)?.error).toBeNull();
  });

  it('la primera regla que coincide manda; error null la deja pasar bien', () => {
    const config = {
      enabled: true,
      delayMs: 100,
      error: { status: 500 },
      routes: [
        { method: 'GET', path: '/products', delayMs: 3000, error: null },
        { path: '/users/*', error: { type: 'network' as const } },
      ],
    };
    expect(decide(config, 'GET', '/products', always)).toEqual({
      delayMs: 3000,
      error: null,
    });
    // Otro método: no aplica la regla, quedan los generales.
    expect(decide(config, 'POST', '/products', always)?.error?.status).toBe(
      500,
    );
    const users = decide(config, 'GET', '/users/1', always);
    expect(users?.delayMs).toBe(100);
    expect(users?.error?.type).toBe('network');
  });

  it('el archivo del repositorio se puede leer y viene desactivado', () => {
    const text = readFileSync(
      resolve(__dirname, '../../../api-simulation.jsonc'),
      'utf8',
    );
    const config = parseConfig(text);
    expect(config.enabled).toBe(false);
    expect(config.exclude).toContain('/auth/refresh');
  });

  it('tolera comas sobrantes al descomentar ejemplos', () => {
    expect(
      parseConfig('{ "enabled": true, "routes": [ { "path": "/a" }, ], }'),
    ).toEqual({ enabled: true, routes: [{ path: '/a' }] });
  });
});
