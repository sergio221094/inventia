import { Component, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import {
  Capacitor,
  SystemBarType,
  SystemBars,
  SystemBarsStyle,
} from '@capacitor/core';
import {
  IonApp,
  IonContent,
  IonFooter,
  IonHeader,
  IonItem,
  IonLabel,
  IonList,
  IonMenu,
  IonMenuToggle,
  IonRouterOutlet,
  IonTitle,
  IonToolbar,
  NavController,
} from '@ionic/angular';
import { AuthService, isAdmin } from '@org/auth';

@Component({
  imports: [
    IonApp,
    IonContent,
    IonFooter,
    IonHeader,
    IonItem,
    IonLabel,
    IonList,
    IonMenu,
    IonMenuToggle,
    IonRouterOutlet,
    IonTitle,
    IonToolbar,
  ],
  selector: 'app-root',
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App {
  private readonly auth = inject(AuthService);
  private readonly navigation = inject(NavController);

  /** El menú solo existe dentro de la sesión. */
  protected readonly menuEnabled = signal(false);
  /** Se recalcula en cada pantalla: puede haber ingresado otra persona. */
  protected readonly options = signal<{ label: string; url: string }[]>([]);

  private menuOptions() {
    const role = this.auth.session()?.user.role;
    return [
      { label: 'Inicio', url: '/' },
      ...(isAdmin(role)
        ? [{ label: 'Gestión de usuarios', url: '/usuarios' }]
        : []),
      ...(role === 'platform_admin'
        ? [{ label: 'Gestión de comercios', url: '/comercios' }]
        : []),
      { label: 'Configuración', url: '/configuracion' },
    ];
  }

  protected open(url: string): void {
    void this.navigation.navigateRoot(url);
  }

  protected logout(): void {
    this.auth.logout();
    void this.navigation.navigateRoot('/login');
  }

  constructor() {
    inject(Router)
      .events.pipe(takeUntilDestroyed())
      .subscribe((event) => {
        if (event instanceof NavigationEnd) {
          this.menuEnabled.set(!event.urlAfterRedirects.startsWith('/login'));
          this.options.set(this.menuOptions());
        }
      });
    if (!Capacitor.isNativePlatform()) return;
    // Arriba el fondo es azul oscuro; abajo, claro.
    void SystemBars.setStyle({
      style: SystemBarsStyle.Dark,
      bar: SystemBarType.StatusBar,
    });
    // iOS ignora "bar": una segunda llamada pisaría el estilo de arriba.
    if (Capacitor.getPlatform() === 'android') {
      void SystemBars.setStyle({
        style: SystemBarsStyle.Light,
        bar: SystemBarType.NavigationBar,
      });
    }
  }
}
