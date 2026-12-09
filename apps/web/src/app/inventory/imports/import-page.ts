import { DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { RouterLink } from '@angular/router';
import {
  AuthService,
  ImportMode,
  ImportReport,
  InventoryApi,
  PointOfSale,
} from '@org/auth';
import { PosPicker } from '../pos-picker';
import { TenantPicker } from '../tenant-picker';

const MAX_BYTES = 5 * 1024 * 1024;
const ACCEPTED = /\.(xlsx|csv)$/i;

/** Mensaje de un error de importación; 422 y 409 traen su propio detalle. */
function importMessage(response: HttpErrorResponse): string {
  const detail: unknown = response.error?.message;
  const text = Array.isArray(detail) ? detail.join(' ') : String(detail ?? '');
  if (response.status === 413) return 'El archivo supera los 5 MB.';
  if (response.status === 0) return 'No pudimos conectar con el servidor.';
  if (response.status >= 500) return 'Ocurrió un error al procesar el archivo.';
  return text || 'No pudimos procesar el archivo.';
}

/** Plantilla → archivo → vista previa por fila → confirmación. */
@Component({
  selector: 'app-import-page',
  imports: [
    DecimalPipe,
    FormsModule,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatInputModule,
    MatSlideToggleModule,
    PosPicker,
    RouterLink,
    TenantPicker,
  ],
  templateUrl: './import-page.html',
  styleUrl: './import-page.scss',
})
export class ImportPage {
  private readonly api = inject(InventoryApi);
  protected readonly isPlatformAdmin =
    inject(AuthService).session()?.user.role === 'platform_admin';

  protected readonly tenantId = signal('');
  /** Sede que recibe toda la mercancía del archivo. */
  protected readonly pointOfSaleId = signal('');
  protected readonly points = signal<PointOfSale[]>([]);
  protected readonly pointName = computed(
    () => this.points().find((p) => p.id === this.pointOfSaleId())?.name ?? '',
  );
  protected readonly file = signal<File | null>(null);
  protected readonly report = signal<ImportReport | null>(null);
  protected readonly mode = signal<ImportMode>('strict');
  protected readonly allowDuplicate = signal(false);
  protected readonly reference = signal('');
  protected readonly onlyErrors = signal(false);

  protected readonly examples = signal(false);
  protected readonly busy = signal<'preview' | 'import' | 'template' | null>(
    null,
  );
  protected readonly error = signal<string | null>(null);
  protected readonly done = signal<ImportReport | null>(null);

  /** Falta elegir comercio (administrador global) o sede. */
  protected readonly needsTenant = computed(
    () => (this.isPlatformAdmin && !this.tenantId()) || !this.pointOfSaleId(),
  );
  protected readonly visibleRows = computed(() => {
    const rows = this.report()?.rows ?? [];
    return this.onlyErrors() ? rows.filter((r) => r.status === 'error') : rows;
  });
  protected readonly hasErrors = computed(
    () => (this.report()?.summary.invalidRows ?? 0) > 0,
  );
  protected readonly duplicate = computed(
    () => !!this.report()?.alreadyImported,
  );
  /** Se puede confirmar: hay filas válidas y, en modo estricto, ninguna con error. */
  protected readonly canImport = computed(() => {
    const report = this.report();
    if (!report || this.busy() || this.needsTenant()) return false;
    if (report.summary.validRows === 0) return false;
    if (this.hasErrors() && this.mode() === 'strict') return false;
    return !this.duplicate() || this.allowDuplicate();
  });

  protected download(format: 'xlsx' | 'csv'): void {
    this.busy.set('template');
    this.error.set(null);
    this.api.template(format, this.examples()).subscribe({
      next: (blob) => {
        this.busy.set(null);
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `plantilla-existencias.${format}`;
        link.click();
        URL.revokeObjectURL(url);
      },
      error: () => {
        this.busy.set(null);
        this.error.set('No pudimos descargar la plantilla.');
      },
    });
  }

  protected choose(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.pick(input.files?.[0] ?? null);
    input.value = '';
  }

  protected drop(event: DragEvent): void {
    event.preventDefault();
    this.pick(event.dataTransfer?.files?.[0] ?? null);
  }

  private pick(file: File | null): void {
    this.report.set(null);
    this.done.set(null);
    this.error.set(null);
    this.allowDuplicate.set(false);
    this.file.set(null);
    if (!file) return;
    if (!ACCEPTED.test(file.name)) {
      this.error.set('Usa un archivo .xlsx o .csv.');
      return;
    }
    if (file.size > MAX_BYTES) {
      this.error.set('El archivo supera los 5 MB.');
      return;
    }
    this.file.set(file);
    this.preview();
  }

  protected preview(): void {
    const file = this.file();
    if (!file || this.needsTenant()) return;
    this.busy.set('preview');
    this.error.set(null);
    this.api.previewImport(file, this.options()).subscribe({
      next: (report) => {
        this.busy.set(null);
        this.report.set(report);
        // Con errores, la tabla abre filtrada a lo que hay que corregir.
        this.onlyErrors.set(report.summary.invalidRows > 0);
      },
      error: (response: HttpErrorResponse) => {
        this.busy.set(null);
        this.error.set(importMessage(response));
      },
    });
  }

  protected confirm(): void {
    const file = this.file();
    const report = this.report();
    if (!file || !report || !this.canImport()) return;
    this.busy.set('import');
    this.error.set(null);
    this.api
      .import(file, {
        ...this.options(),
        mode: this.mode(),
        expectedFileHash: report.fileHash,
        ...(this.allowDuplicate() ? { allowDuplicate: true } : {}),
      })
      .subscribe({
        next: (result) => {
          this.busy.set(null);
          this.done.set(result);
          this.report.set(null);
          this.file.set(null);
        },
        error: (response: HttpErrorResponse) => {
          this.busy.set(null);
          this.error.set(
            response.status === 409
              ? `${importMessage(response)} Vuelve a validar el archivo.`
              : importMessage(response),
          );
        },
      });
  }

  protected reset(): void {
    this.file.set(null);
    this.report.set(null);
    this.done.set(null);
    this.error.set(null);
  }

  /** Cambiar de sede invalida la vista previa: se valida otra vez con la nueva. */
  protected scopeChanged(): void {
    this.done.set(null);
    if (this.file()) this.preview();
    else this.report.set(null);
  }

  private options() {
    const reference = this.reference().trim();
    return {
      pointOfSaleId: this.pointOfSaleId(),
      ...(this.isPlatformAdmin ? { tenantId: this.tenantId() } : {}),
      ...(reference ? { reference } : {}),
    };
  }
}
