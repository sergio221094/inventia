import { Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { AuthModule } from './auth/auth.module';
import { DatabaseExceptionFilter } from './common/database-exception.filter';
import { DatabaseModule } from './database/database.module';
import { DevicesController } from './devices/devices.controller';
import { DevicesService } from './devices/devices.service';
import { SessionSettingsController } from './session-settings/session-settings.controller';
import { SessionSettingsService } from './session-settings/session-settings.service';
import { PointsOfSaleController } from './tenants/points-of-sale.controller';
import { TenantsController } from './tenants/tenants.controller';
import { TenantsService } from './tenants/tenants.service';
import { UsersController } from './users/users.controller';
import { UsersService } from './users/users.service';

@Module({
  imports: [DatabaseModule, AuthModule],
  controllers: [
    AppController,
    TenantsController,
    PointsOfSaleController,
    UsersController,
    DevicesController,
    SessionSettingsController,
  ],
  providers: [
    AppService,
    TenantsService,
    UsersService,
    DevicesService,
    SessionSettingsService,
    { provide: APP_FILTER, useClass: DatabaseExceptionFilter },
  ],
})
export class AppModule {}
