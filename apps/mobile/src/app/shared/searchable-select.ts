import {
  Component,
  booleanAttribute,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { ControlValueAccessor, NgControl } from '@angular/forms';
import {
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonInput,
  IonItem,
  IonLabel,
  IonList,
  IonModal,
  IonSearchbar,
  IonTitle,
  IonToolbar,
} from '@ionic/angular';
import { filterBy } from '@org/auth';

export interface PickerOption {
  value: string;
  label: string;
  /** Textos extra por los que también se puede buscar (p. ej. el NIT). */
  searchText?: (string | null | undefined)[];
}

/**
 * Selector con buscador para listas que pueden crecer. Funciona con
 * `formControlName` como un `ion-select`: el valor es un id (o un arreglo de
 * ids con `multiple`). Se abre en una hoja con buscador.
 *
 *   <app-searchable-select formControlName="tenantId" label="Comercio"
 *     [options]="tenantOptions()" errorText="Selecciona el comercio." />
 */
@Component({
  selector: 'app-searchable-select',
  imports: [
    IonButton,
    IonButtons,
    IonContent,
    IonHeader,
    IonInput,
    IonItem,
    IonLabel,
    IonList,
    IonModal,
    IonSearchbar,
    IonTitle,
    IonToolbar,
  ],
  template: `
    <ion-input
      [label]="label()"
      labelPlacement="floating"
      fill="outline"
      [readonly]="true"
      inputmode="none"
      [value]="display()"
      [disabled]="disabled()"
      [attr.aria-haspopup]="'dialog'"
      (click)="openPicker()"
      (keydown.enter)="openPicker()"
    >
      <svg
        slot="end"
        viewBox="0 0 24 24"
        width="20"
        height="20"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="m6 9 6 6 6-6" />
      </svg>
    </ion-input>
    @if (showError()) {
      <p class="field-error" role="alert">{{ errorText() }}</p>
    }

    <ion-modal
      [isOpen]="isOpen()"
      (didPresent)="bar()?.setFocus()"
      (didDismiss)="closePicker()"
    >
      <ng-template>
        <ion-header>
          <ion-toolbar>
            <ion-title>{{ label() }}</ion-title>
            <ion-buttons slot="end">
              <ion-button (click)="closePicker()">
                {{ multiple() ? 'Listo' : 'Cerrar' }}
              </ion-button>
            </ion-buttons>
          </ion-toolbar>
          <ion-toolbar>
            <ion-searchbar
              [placeholder]="'Buscar ' + label().toLowerCase() + '…'"
              (ionInput)="query.set($event.detail.value ?? '')"
            />
          </ion-toolbar>
        </ion-header>
        <ion-content>
          <ion-list lines="full">
            @for (option of visible(); track option.value) {
              <ion-item
                [button]="true"
                [detail]="false"
                [class.picked]="isSelected(option.value)"
                [attr.aria-selected]="isSelected(option.value)"
                (click)="pick(option.value)"
              >
                <ion-label>{{ option.label }}</ion-label>
                @if (isSelected(option.value)) {
                  <svg
                    slot="end"
                    viewBox="0 0 24 24"
                    width="22"
                    height="22"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2.4"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    aria-hidden="true"
                  >
                    <path d="m5 12.5 4.5 4.5L19 7.5" />
                  </svg>
                }
              </ion-item>
            } @empty {
              <p class="no-results" role="status">Ningún resultado.</p>
            }
          </ion-list>
        </ion-content>
      </ng-template>
    </ion-modal>
  `,
  styles: `
    :host {
      display: block;
    }

    ion-input {
      cursor: pointer;
    }

    .field-error {
      margin: 4px 16px 0;
      color: var(--inv-error);
      font-size: 0.75rem;
    }

    .picked {
      --background: var(--inv-primary-soft);
      color: var(--ion-color-primary-shade);
      font-weight: 600;
    }

    .no-results {
      padding: 24px 16px;
      color: var(--inv-text-muted);
      text-align: center;
    }
  `,
})
export class SearchableSelect implements ControlValueAccessor {
  readonly label = input.required<string>();
  readonly options = input.required<PickerOption[]>();
  readonly multiple = input(false, { transform: booleanAttribute });
  readonly errorText = input('');

  protected readonly isOpen = signal(false);
  protected readonly query = signal('');
  protected readonly disabled = signal(false);
  private readonly value = signal<string | string[]>('');
  protected readonly bar = viewChild(IonSearchbar);

  private readonly control = inject(NgControl, { self: true, optional: true });
  private onChange: (value: string | string[]) => void = () => undefined;
  private onTouched: () => void = () => undefined;

  /** Etiquetas de lo elegido, separadas por coma. */
  protected readonly display = computed(() => {
    const value = this.value();
    const chosen = Array.isArray(value) ? value : value ? [value] : [];
    return this.options()
      .filter((option) => chosen.includes(option.value))
      .map((option) => option.label)
      .join(', ');
  });

  protected readonly visible = computed(() =>
    filterBy(this.options(), this.query(), (option) => [
      option.label,
      ...(option.searchText ?? []),
    ]),
  );

  constructor() {
    if (this.control) this.control.valueAccessor = this;
  }

  protected showError(): boolean {
    return !!this.control?.invalid && !!this.control.touched;
  }

  protected isSelected(value: string): boolean {
    const current = this.value();
    return Array.isArray(current) ? current.includes(value) : current === value;
  }

  protected openPicker(): void {
    if (this.disabled()) return;
    this.query.set('');
    this.isOpen.set(true);
  }

  protected closePicker(): void {
    this.isOpen.set(false);
    this.onTouched();
  }

  protected pick(value: string): void {
    if (this.multiple()) {
      const current = this.value();
      const list = Array.isArray(current) ? current : [];
      this.update(
        list.includes(value)
          ? list.filter((item) => item !== value)
          : [...list, value],
      );
      return;
    }
    this.update(value);
    this.closePicker();
  }

  private update(value: string | string[]): void {
    this.value.set(value);
    this.onChange(value);
  }

  writeValue(value: string | string[] | null): void {
    this.value.set(value ?? (this.multiple() ? [] : ''));
  }

  registerOnChange(fn: (value: string | string[]) => void): void {
    this.onChange = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }

  setDisabledState(disabled: boolean): void {
    this.disabled.set(disabled);
  }
}
