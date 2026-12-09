import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Query,
  Res,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { MAX_IMPORT_BYTES } from '@org/db';
import type { Actor } from '../../access/actor';
import { Allow, CurrentActor } from '../../auth/decorators';
import {
  ImportOptionsDto,
  ImportUploadBody,
  ListImportsQuery,
  TemplateQuery,
} from './imports.dto';
import { ImportsService, type UploadedFile as Upload } from './imports.service';

const ADMINS = ['platform_admin', 'tenant_admin'] as const;
const NO_SELLERS = 'Un vendedor no puede importar existencias.';

/** Lo único que se usa de la respuesta de Express. */
interface HeaderSetter {
  set(headers: Record<string, string>): unknown;
}

const upload = () =>
  UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_IMPORT_BYTES, files: 1 },
    }),
  );

@ApiTags('Importación de existencias')
@ApiBearerAuth()
@Controller('stock/imports')
export class ImportsController {
  constructor(private readonly imports: ImportsService) {}

  @Get('template')
  @Allow(NO_SELLERS, ...ADMINS)
  @ApiOperation({
    summary: 'Descargar la plantilla de importación (.xlsx o .csv)',
    description:
      'El .xlsx trae la hoja «Existencias» (la que se importa) y «Instrucciones». Con `examples=true` incluye filas de ejemplo.',
  })
  async template(
    @Query() query: TemplateQuery,
    @Res({ passthrough: true }) res: HeaderSetter,
  ) {
    const file = await this.imports.template(query.format, query.examples);
    res.set({
      'Content-Type': file.contentType,
      'Content-Disposition': `attachment; filename="${file.fileName}"`,
    });
    return new StreamableFile(file.buffer);
  }

  @Post('preview')
  @HttpCode(200)
  @Allow(NO_SELLERS, ...ADMINS)
  @upload()
  @ApiConsumes('multipart/form-data')
  @ApiBody({ type: ImportUploadBody })
  @ApiOperation({
    summary: 'Validar un archivo sin importarlo (vista previa / dry-run)',
    description:
      'Devuelve el reporte fila por fila: cuáles son válidas y cuáles tienen error (con número de fila, columna y motivo). No guarda nada. ' +
      'Un archivo ilegible o sin las columnas obligatorias responde 400.',
  })
  preview(
    @CurrentActor() actor: Actor,
    @UploadedFile() file: Upload | undefined,
    @Body() body: ImportOptionsDto,
  ) {
    return this.imports.preview(actor, file, body);
  }

  @Post()
  @Allow(NO_SELLERS, ...ADMINS)
  @upload()
  @ApiConsumes('multipart/form-data')
  @ApiBody({ type: ImportUploadBody })
  @ApiOperation({
    summary: 'Importar un archivo de existencias',
    description:
      'Aplica las filas en una sola transacción, creando o actualizando lotes y registrando un movimiento de entrada (origen «import») por fila. ' +
      'mode=strict (por defecto): con algún error responde 422 y no importa nada. mode=skip_invalid: importa las filas válidas. ' +
      'Un archivo idéntico a uno ya importado responde 409 salvo allowDuplicate=true.',
  })
  import(
    @CurrentActor() actor: Actor,
    @UploadedFile() file: Upload | undefined,
    @Body() body: ImportOptionsDto,
  ) {
    return this.imports.import(actor, file, body);
  }

  @Get()
  @Allow(NO_SELLERS, ...ADMINS)
  @ApiOperation({ summary: 'Historial de importaciones del comercio' })
  list(@CurrentActor() actor: Actor, @Query() query: ListImportsQuery) {
    return this.imports.list(actor, query);
  }
}
