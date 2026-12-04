import { Component, inject } from '@angular/core';
import {
  IonButtons,
  IonContent,
  IonHeader,
  IonItem,
  IonLabel,
  IonList,
  IonMenuButton,
  IonTitle,
  IonToolbar,
  NavController,
} from '@ionic/angular';
import { AuthService, isAdmin } from '@org/auth';

/** Opciones de configuración disponibles según el rol. */
@Component({
  selector: 'app-settings',
  imports: [
    IonButtons,
    IonContent,
    IonHeader,
    IonItem,
    IonLabel,
    IonList,
    IonMenuButton,
    IonTitle,
    IonToolbar,
  ],
  templateUrl: './settings.html',
  styleUrl: '../page.scss',
})
export class Settings {
  private readonly navigation = inject(NavController);

  protected readonly options = [
    {
      title: 'PIN de acceso',
      detail: 'Ingresa con 4 dígitos en este teléfono.',
      url: '/configuracion/pin',
    },
    // Los vendedores no configuran el cierre de sesión.
    ...(isAdmin(inject(AuthService).session()?.user.role)
      ? [
          {
            title: 'Cierre de sesión',
            detail: 'Cierre automático por inactividad.',
            url: '/configuracion/sesion',
          },
        ]
      : []),
  ];

  protected open(url: string): void {
    void this.navigation.navigateForward(url);
  }
}
