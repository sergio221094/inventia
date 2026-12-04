import { Component, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatToolbarModule } from '@angular/material/toolbar';
import { Router } from '@angular/router';
import { AuthService, Welcome } from '@org/auth';

/** Pantalla de bienvenida provisional, mientras se construye el panel. */
@Component({
  selector: 'app-home',
  imports: [MatButtonModule, MatCardModule, MatToolbarModule],
  templateUrl: './home.html',
  styleUrl: './home.scss',
})
export class Home {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  protected readonly welcome = signal<Welcome | null>(null);
  protected readonly failed = signal(false);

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

  protected logout(): void {
    this.auth.logout();
    void this.router.navigateByUrl('/login');
  }
}
