import { INestApplication, ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { apiSimulation, simulationAllowed } from './dev/api-simulation';
import { localMediaDir, servesLocalMedia } from './media/media-storage';

export function configureApp(app: INestApplication, prefix: string) {
  app.setGlobalPrefix(prefix);
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.enableShutdownHooks();

  // Simulador de demoras y errores (apps/api/api-simulation.jsonc). Va primero
  // para afectar a todas las rutas. Solo en desarrollo.
  if (simulationAllowed()) app.use(apiSimulation(prefix));

  // Archivos locales (imágenes de productos) en /api/media/… Sin sesión: las
  // claves son aleatorias y no se adivinan. Con MEDIA_BASE_URL los sirve el
  // bucket o CDN y esta ruta no existe.
  if (servesLocalMedia()) {
    (app as NestExpressApplication).useStaticAssets(localMediaDir(), {
      prefix: `/${prefix}/media/`,
      index: false,
      dotfiles: 'deny',
      fallthrough: false,
      // El nombre cambia con cada imagen: se puede guardar sin caducidad.
      immutable: true,
      maxAge: '365d',
      setHeaders: (res) => {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
        // La app móvil las carga desde otro origen.
        res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      },
    });
  }

  const config = new DocumentBuilder()
    .setTitle('Inventia API')
    .setDescription(
      'Usuarios, comercios (tiendas), puntos de venta, asignaciones, dispositivos, ' +
        'catálogo de productos, ingreso de existencias por lote e importación masiva desde Excel/CSV. ' +
        'Ingresa con POST /api/auth/login y pega el accessToken en "Authorize".',
    )
    .setVersion('1.0')
    .addBearerAuth()
    .build();
  SwaggerModule.setup(
    `${prefix}/docs`,
    app,
    () => SwaggerModule.createDocument(app, config),
    { swaggerOptions: { persistAuthorization: true } },
  );
}
