import { createDatabase } from './database';

describe('createDatabase', () => {
  it('no abre conexiones hasta que se usa', async () => {
    const database = createDatabase('postgres://nadie:nada@localhost:1/nada');
    await expect(database.close()).resolves.toBeUndefined();
  });
});
