import { Component, input } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { IonInput, IonToggle } from '@ionic/angular';
import { IDLE_MINUTES, IdleFormGroup } from '@org/auth';

/** Activar el cierre por inactividad y elegir los minutos. */
@Component({
  selector: 'app-idle-fields',
  imports: [ReactiveFormsModule, IonInput, IonToggle],
  template: `
    <div [formGroup]="group()">
      <ion-toggle formControlName="idleLogout" justify="space-between">
        Cerrar sesión por inactividad
      </ion-toggle>
      <ion-input
        formControlName="idleMinutes"
        type="number"
        inputmode="numeric"
        label="Minutos de inactividad"
        labelPlacement="floating"
        fill="outline"
        [min]="limits.min"
        [max]="limits.max"
        [errorText]="
          'Escribe un número entero entre ' +
          limits.min +
          ' y ' +
          limits.max +
          '.'
        "
      />
    </div>
  `,
  styles: `
    div {
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
    ion-toggle {
      width: 100%;
      min-height: 48px;
    }
    ion-input {
      --border-radius: 8px;
      min-height: 56px;
    }
  `,
})
export class IdleFields {
  readonly group = input.required<IdleFormGroup>();
  protected readonly limits = IDLE_MINUTES;
}
