import { Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { AuthModule } from './auth/auth.module';
import { DatabaseExceptionFilter } from './common/database-exception.filter';
import { DatabaseModule } from './database/database.module';
import { ImportsController } from './inventory/imports/imports.controller';
import { ImportsService } from './inventory/imports/imports.service';
import { LocalMediaStorage, MediaStorage } from './media/media-storage';
import { ProductsController } from './inventory/products/products.controller';
import { ProductsService } from './inventory/products/products.service';
import { StockController } from './inventory/stock/stock.controller';
import { StockService } from './inventory/stock/stock.service';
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
    SessionSettingsController,
    ProductsController,
    StockController,
    ImportsController,
  ],
  providers: [
    AppService,
    TenantsService,
    UsersService,
    SessionSettingsService,
    ProductsService,
    StockService,
    ImportsService,
    // Hoy una carpeta local; en producción, otra implementación (S3, R2…).
    { provide: MediaStorage, useClass: LocalMediaStorage },
    { provide: APP_FILTER, useClass: DatabaseExceptionFilter },
  ],
})
export class AppModule {}
