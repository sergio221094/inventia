import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  DestroyRef,
  OnInit,
  inject,
  input,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { RouterLink } from '@angular/router';
import {
  SessionSettingsService,
  UserSessionSettings,
  apiErrorMessage,
  idleForm,
} from '@org/auth';
import { Observable } from 'rxjs';
import { IdleFields } from './idle-fields';
import { SkeletonCard } from '../shared/skeleton';

@Component({
  selector: 'app-settings-user',
  imports: [
    SkeletonCard,
    ReactiveFormsModule,
    MatButtonModule,
    MatCardModule,
    IdleFields,
    RouterLink,
  ],
  templateUrl: './settings-user.html',
  styleUrl: '../users/users.scss',
})
export class SettingsUser implements OnInit {
  /** Lo entrega la ruta. */
  readonly userId = input.required<string>();

  private readonly settings = inject(SessionSettingsService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly idle = idleForm();
  protected readonly user = signal<UserSessionSettings | null>(null);
  protected readonly failed = signal(false);
  protected readonly saving = signal(false);
  protected readonly message = signal<string | null>(null);
  protected readonly error = signal<string | null>(null);

  constructor() {
    this.idle.group.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => {
      this.message.set(null);
      this.error.set(null);
    });
  }

  ngOnInit(): void {
    this.load();
  }

  protected load(): void {
    this.failed.set(false);
    this.settings
      .user(this.userId())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (user) => this.show(user),
        error: () => this.failed.set(true),
      });
  }

  protected save(): void {
    if (this.idle.group.invalid) {
      this.idle.group.markAllAsTouched();
      return;
    }
    this.send(
      this.settings.saveUser(this.userId(), this.idle.group.getRawValue()),
      'Configuración guardada.',
    );
  }

  protected reset(): void {
    this.send(
      this.settings.resetUser(this.userId()),
      'Ahora usa la configuración general.',
    );
  }

  private send(request: Observable<UserSessionSettings>, done: string): void {
    if (this.saving()) return;
    this.saving.set(true);
    this.message.set(null);
    this.error.set(null);
    request.subscribe({
      next: (user) => {
        this.saving.set(false);
        this.show(user);
        this.message.set(done);
      },
      error: (response: HttpErrorResponse) => {
        this.saving.set(false);
        this.error.set(
          apiErrorMessage(
            response,
            'No pudimos guardar la configuración. Intenta de nuevo.',
          ),
        );
      },
    });
  }

  private show(user: UserSessionSettings): void {
    this.user.set(user);
    this.idle.show(user);
  }
}
