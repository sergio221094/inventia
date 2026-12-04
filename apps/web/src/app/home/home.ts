import { Component, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { AuthService, ROLE_LABELS, Welcome } from '@org/auth';

/** Pantalla de bienvenida provisional, mientras se construye el panel. */
@Component({
  selector: 'app-home',
  imports: [MatButtonModule, MatCardModule],
  templateUrl: './home.html',
  styleUrl: './home.scss',
})
export class Home {
  private readonly auth = inject(AuthService);

  protected readonly welcome = signal<Welcome | null>(null);
  protected readonly failed = signal(false);
  protected readonly roleLabels = ROLE_LABELS;

  constructor() {
    this.load();
  }

  protected load(): void {
    this.failed.set(false);
    this.auth.me().subscribe({
      next: (welcome) => this.welcome.set(welcome),
      error: () => this.failed.set(true),
    });
  }
}
