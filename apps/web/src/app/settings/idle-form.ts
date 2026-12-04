import { DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, Validators } from '@angular/forms';
import { IDLE_MINUTES, SessionSettings } from '@org/auth';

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

  return {
    group: new FormGroup({ idleLogout, idleMinutes }),
    show(settings: SessionSettings): void {
      stored = settings.idleMinutes;
      idleLogout.setValue(settings.idleLogout);
      idleMinutes.setValue(settings.idleMinutes);
      toggleMinutes(settings.idleLogout);
    },
  };
}

export type IdleFormGroup = ReturnType<typeof idleForm>['group'];
