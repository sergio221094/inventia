import { HttpErrorResponse } from '@angular/common/http';
import { toLoginError } from './login-error';

const response = (status: number, message?: string) =>
  new HttpErrorResponse({ status, error: message ? { message } : null });

describe('toLoginError', () => {
  it('marca como error las credenciales incorrectas', () => {
    expect(
      toLoginError(response(401, 'Usuario o contraseña incorrectos.')),
    ).toEqual({ kind: 'error', message: 'Usuario o contraseña incorrectos.' });
  });

  it('advierte cuando el usuario está bloqueado o inactivo', () => {
    expect(toLoginError(response(401, 'Usuario bloqueado.')).kind).toBe(
      'warning',
    );
    expect(toLoginError(response(403, 'Tu usuario está inactivo.')).kind).toBe(
      'warning',
    );
  });

  it('explica una falla de conexión', () => {
    expect(toLoginError(response(0)).message).toContain('No pudimos conectar');
  });
});
