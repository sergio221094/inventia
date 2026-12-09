import { createHash } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  buildTemplateCsv,
  buildTemplateXlsx,
  EXAMPLE_ROWS,
  findPreviousImport,
  ImportFileError,
  lockImportFile,
  parseImportFile,
  runStockImport,
  stockImports,
  type Database,
  type ParsedImport,
  type RunImportResult,
} from '@org/db';
import { desc, eq } from 'drizzle-orm';
import { dbContext, type Actor } from '../../access/actor';
import { scopeTenant } from '../../common/tenant-scope';
import { InjectDatabase } from '../../database/database.module';
import { findTenant } from '../../tenants/tenants.service';
import type { ImportOptionsDto, ListImportsQuery } from './imports.dto';

/** Lo que Multer entrega con almacenamiento en memoria. */
export interface UploadedFile {
  originalname: string;
  buffer: Buffer;
  size: number;
}

/** Sale del callback de la transacción para descartarla sin perder el resultado. */
class Discard {
  constructor(readonly result: RunImportResult) {}
}

interface PreparedFile {
  parsed: ParsedImport;
  fileName: string;
  fileHash: string;
}

const MAX_NAME = 200;

/** Multer decodifica el nombre como latin1: se restaura el UTF-8 y se quita la ruta. */
function cleanName(raw: string): string {
  const name = Buffer.from(raw, 'latin1').toString('utf8');
  return (name.split(/[\\/]/).pop() ?? name).slice(0, MAX_NAME) || 'archivo';
}

@Injectable()
export class ImportsService {
  constructor(@InjectDatabase() private readonly database: Database) {}

  async template(format: 'xlsx' | 'csv' = 'xlsx', examples = false) {
    const rows = examples ? EXAMPLE_ROWS : [];
    return format === 'csv'
      ? {
          buffer: buildTemplateCsv(rows),
          fileName: 'plantilla-importacion-existencias.csv',
          contentType: 'text/csv; charset=utf-8',
        }
      : {
          buffer: await buildTemplateXlsx(rows),
          fileName: 'plantilla-importacion-existencias.xlsx',
          contentType:
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        };
  }

  /** Lee y valida el archivo sin tocar la base de datos. */
  private async prepare(file?: UploadedFile): Promise<PreparedFile> {
    if (!file?.buffer) {
      throw new BadRequestException(
        'Adjunta el archivo en el campo "file" (multipart/form-data).',
      );
    }
    const fileName = cleanName(file.originalname);
    try {
      return {
        parsed: await parseImportFile(file.buffer, fileName),
        fileName,
        fileHash: createHash('sha256').update(file.buffer).digest('hex'),
      };
    } catch (error) {
      if (error instanceof ImportFileError) {
        throw new BadRequestException({
          message: error.message,
          code: error.code,
        });
      }
      throw error;
    }
  }

  /**
   * Vista previa: aplica el archivo dentro de una transacción y la descarta.
   * Como usa exactamente la misma lógica que la importación, lo que informa es
   * lo que ocurriría al confirmar.
   */
  async preview(
    actor: Actor,
    file: UploadedFile | undefined,
    options: ImportOptionsDto,
  ) {
    const tenantId = scopeTenant(actor, options.tenantId);
    const prepared = await this.prepare(file);
    const mode = options.mode ?? 'strict';

    let previous: Awaited<ReturnType<typeof findPreviousImport>> | undefined;
    let result: RunImportResult | undefined;
    try {
      await this.database.withContext(dbContext(actor), async (tx) => {
        if (actor.role === 'platform_admin') await findTenant(tx, tenantId);
        previous = await findPreviousImport(tx, tenantId, prepared.fileHash);
        throw new Discard(
          await runStockImport(tx, tenantId, prepared.parsed, {
            fileName: prepared.fileName,
            fileHash: prepared.fileHash,
            format: prepared.parsed.format,
            mode,
            pointOfSaleId: options.pointOfSaleId,
            actorId: actor.id,
            reference: options.reference,
          }),
        );
      });
    } catch (error) {
      if (!(error instanceof Discard)) throw error;
      result = error.result;
    }
    return this.report(prepared, mode, result as RunImportResult, {
      pointOfSaleId: options.pointOfSaleId,
      dryRun: true,
      committed: false,
      previous,
    });
  }

  /**
   * Importación: todo en una transacción. En modo `strict` cualquier fila con
   * error la descarta completa (422); en `skip_invalid` se confirman las
   * válidas. Un archivo idéntico a uno ya importado se rechaza (409).
   */
  async import(
    actor: Actor,
    file: UploadedFile | undefined,
    options: ImportOptionsDto,
  ) {
    const tenantId = scopeTenant(actor, options.tenantId);
    const prepared = await this.prepare(file);
    const mode = options.mode ?? 'strict';
    if (
      options.expectedFileHash &&
      options.expectedFileHash !== prepared.fileHash
    ) {
      throw new ConflictException(
        'El archivo es distinto al que se validó en la vista previa. Vuelve a validarlo.',
      );
    }

    let discarded: RunImportResult | undefined;
    let result: RunImportResult | undefined;
    try {
      result = await this.database.withContext(dbContext(actor), async (tx) => {
        if (actor.role === 'platform_admin') await findTenant(tx, tenantId);
        // Dos envíos simultáneos del mismo archivo se atienden uno tras otro.
        await lockImportFile(tx, tenantId, prepared.fileHash);
        const previous = await findPreviousImport(
          tx,
          tenantId,
          prepared.fileHash,
        );
        if (previous && !options.allowDuplicate) {
          throw new ConflictException({
            message: `Este archivo ya se importó el ${previous.createdAt.toISOString()}. Si es intencional, envía allowDuplicate=true.`,
            importId: previous.id,
          });
        }
        const run = await runStockImport(tx, tenantId, prepared.parsed, {
          fileName: prepared.fileName,
          fileHash: prepared.fileHash,
          format: prepared.parsed.format,
          mode,
          pointOfSaleId: options.pointOfSaleId,
          actorId: actor.id,
          reference: options.reference,
        });
        if (
          run.summary.validRows === 0 ||
          (mode === 'strict' && run.summary.invalidRows > 0)
        ) {
          throw new Discard(run);
        }
        return run;
      });
    } catch (error) {
      if (!(error instanceof Discard)) throw error;
      discarded = error.result;
    }

    if (discarded) {
      const { summary } = discarded;
      throw new UnprocessableEntityException({
        message:
          summary.validRows === 0
            ? 'El archivo no tiene filas válidas: no se importó nada.'
            : `El archivo tiene ${summary.invalidRows} fila(s) con errores: no se importó nada. Corrígelas o usa mode=skip_invalid.`,
        report: this.report(prepared, mode, discarded, {
          pointOfSaleId: options.pointOfSaleId,
          dryRun: false,
          committed: false,
        }),
      });
    }
    return this.report(prepared, mode, result as RunImportResult, {
      pointOfSaleId: options.pointOfSaleId,
      dryRun: false,
      committed: true,
    });
  }

  async list(actor: Actor, query: ListImportsQuery) {
    const tenantId = scopeTenant(actor, query.tenantId);
    const limit = query.limit ?? 20;
    const offset = query.offset ?? 0;
    const items = await this.database.withContext(dbContext(actor), (tx) =>
      tx
        .select()
        .from(stockImports)
        .where(eq(stockImports.tenantId, tenantId))
        .orderBy(desc(stockImports.createdAt), desc(stockImports.id))
        .limit(limit)
        .offset(offset),
    );
    return { items, limit, offset };
  }

  private report(
    prepared: PreparedFile,
    mode: string,
    result: RunImportResult,
    state: {
      pointOfSaleId: string;
      dryRun: boolean;
      committed: boolean;
      previous?: { id: string; fileName: string; createdAt: Date };
    },
  ) {
    return {
      dryRun: state.dryRun,
      committed: state.committed,
      importId: state.committed ? result.importId : null,
      pointOfSaleId: state.pointOfSaleId,
      fileName: prepared.fileName,
      fileHash: prepared.fileHash,
      format: prepared.parsed.format,
      mode,
      alreadyImported: state.previous
        ? {
            importId: state.previous.id,
            fileName: state.previous.fileName,
            importedAt: state.previous.createdAt,
          }
        : null,
      ignoredColumns: prepared.parsed.ignoredColumns,
      summary: result.summary,
      rows: result.rows,
    };
  }
}
