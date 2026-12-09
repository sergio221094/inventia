import { Component, input } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { IDLE_MINUTES, type IdleFormGroup } from '@org/auth';

@Component({
  selector: 'app-idle-fields',
  imports: [
    ReactiveFormsModule,
    MatFormFieldModule,
    MatInputModule,
    MatSlideToggleModule,
  ],
  template: `
    <div [formGroup]="group()">
      <mat-slide-toggle formControlName="idleLogout">
        Cerrar sesión automáticamente por inactividad
      </mat-slide-toggle>

      <mat-form-field appearance="outline">
        <mat-label>Minutos de inactividad</mat-label>
        <input
          matInput
          type="number"
          inputmode="numeric"
          formControlName="idleMinutes"
          [min]="limits.min"
          [max]="limits.max"
          step="1"
        />
        <mat-error>
          Escribe un número entero entre {{ limits.min }} y {{ limits.max }}.
        </mat-error>
      </mat-form-field>
    </div>
  `,
  styles: `
    div {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 20px;
    }

    mat-form-field {
      width: 100%;
      max-width: 280px;
    }
  `,
})
export class IdleFields {
  readonly group = input.required<IdleFormGroup>();
  protected readonly limits = IDLE_MINUTES;
}
