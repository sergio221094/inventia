import { DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, Validators } from '@angular/forms';
import type { SessionSettings } from './auth.models';
import { IDLE_MINUTES } from './session-settings';

/** Formulario del cierre por inactividad. Llamar en un contexto de inyección. */
export function idleForm() {
  const destroyRef = inject(DestroyRef);
  const idleLogout = new FormControl(true, { nonNullable: true });
  const idleMinutes = new FormControl(3, {
    nonNullable: true,
    validators: [
      Validators.required,
      Validators.min(IDLE_MINUTES.min),
      Validators.max(IDLE_MINUTES.max),
      Validators.pattern(/^\d+$/),
    ],
  });
  let stored = idleMinutes.value;

  const toggleMinutes = (enabled: boolean) => {
    if (enabled) return idleMinutes.enable();
    // Un campo apagado no debe conservar un valor inválido.
    if (idleMinutes.invalid) idleMinutes.setValue(stored);
    idleMinutes.disable();
  };
  idleLogout.valueChanges
    .pipe(takeUntilDestroyed(destroyRef))
    .subscribe(toggleMinutes);

  const group = new FormGroup({ idleLogout, idleMinutes });

  return {
    group,
    /** Los campos numéricos de Ionic entregan texto. */
    value(): SessionSettings {
      const raw = group.getRawValue();
      return {
        idleLogout: raw.idleLogout,
        idleMinutes: Number(raw.idleMinutes),
      };
    },
    show(settings: SessionSettings): void {
      stored = settings.idleMinutes;
      idleLogout.setValue(settings.idleLogout);
      idleMinutes.setValue(settings.idleMinutes);
      toggleMinutes(settings.idleLogout);
    },
  };
}

export type IdleFormGroup = ReturnType<typeof idleForm>['group'];
