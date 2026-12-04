import { Component, inject, signal } from '@angular/core';
import {
  IonButton,
  IonButtons,
  IonCard,
  IonCardContent,
  IonContent,
  IonHeader,
  IonItem,
  IonLabel,
  IonList,
  IonSpinner,
  IonTitle,
  IonToolbar,
  NavController,
} from '@ionic/angular';
import { AuthService, Welcome } from '@org/auth';

/** Pantalla de bienvenida provisional, mientras se construye la app. */
@Component({
  selector: 'app-home',
  imports: [
    IonButton,
    IonButtons,
    IonCard,
    IonCardContent,
    IonContent,
    IonHeader,
    IonItem,
    IonLabel,
    IonList,
    IonSpinner,
    IonTitle,
    IonToolbar,
  ],
  templateUrl: './home.html',
  styleUrl: './home.scss',
})
export class Home {
  private readonly auth = inject(AuthService);
  private readonly navigation = inject(NavController);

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
    void this.navigation.navigateRoot('/login');
  }
}
