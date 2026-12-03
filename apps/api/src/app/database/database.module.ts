import { Global, Inject, Module, OnApplicationShutdown } from '@nestjs/common';
import { createDatabase, type Database } from '@org/db';
import { requiredEnv } from '../common/env';

export const DATABASE = Symbol('DATABASE');
export const InjectDatabase = () => Inject(DATABASE);

@Global()
@Module({
  providers: [
    {
      provide: DATABASE,
      // La API se conecta con inventia_app, el usuario sujeto a RLS.
      useFactory: () => createDatabase(requiredEnv('DATABASE_URL_APP')),
    },
  ],
  exports: [DATABASE],
})
export class DatabaseModule implements OnApplicationShutdown {
  constructor(@InjectDatabase() private readonly database: Database) {}

  async onApplicationShutdown() {
    await this.database.close();
  }
}
