/**
 * Pruebas de integración de la librería de base de datos (Jest + PostgreSQL real).
 * Requieren `docker compose up -d db`, las migraciones aplicadas (`pnpm nx run db:migrate`)
 * y DATABASE_URL_OWNER / DATABASE_URL_APP en el .env de la raíz.
 * Los unitarios de la librería siguen en Vitest (`nx test db`).
 */
module.exports = {
  displayName: 'db-integration',
  preset: '../../jest.preset.js',
  testEnvironment: 'node',
  rootDir: __dirname,
  testMatch: ['<rootDir>/tests/**/*.it.ts'],
  setupFiles: ['<rootDir>/tests/setup-env.ts'],
  testTimeout: 20000,
  transform: {
    '^.+\\.ts$': [
      'ts-jest',
      { tsconfig: '<rootDir>/tsconfig.it.json', diagnostics: true },
    ],
  },
  moduleFileExtensions: ['ts', 'js'],
  coverageDirectory: '../../coverage/libs/db-integration',
};
