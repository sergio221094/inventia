import { Component, inject } from '@angular/core';
import {
  IonButton,
  IonButtons,
  IonCard,
  IonCardContent,
  IonContent,
  IonHeader,
  IonMenuButton,
  IonTitle,
  IonToolbar,
  NavController,
} from '@ionic/angular';

/** Entrada a la gestión de comercios. */
@Component({
  selector: 'app-tenant-management',
  imports: [
    IonButton,
    IonButtons,
    IonCard,
    IonCardContent,
    IonContent,
    IonHeader,
    IonMenuButton,
    IonTitle,
    IonToolbar,
  ],
  templateUrl: './tenant-management.html',
  styleUrl: '../page.scss',
})
export class TenantManagement {
  private readonly navigation = inject(NavController);

  protected readonly options = [
    {
      title: 'Comercios',
      detail:
        'Gestiona tus tiendas, datos principales, configuraciones y sucursales generales.',
      url: '/comercios/listado',
      icon: 'store',
      action: 'Gestionar comercios',
    },
    {
      title: 'Puntos de venta',
      detail:
        'Configura cajas, terminales, ubicaciones de cobro y puntos de atención.',
      url: '/comercios/puntos-de-venta',
      icon: 'pos',
      action: 'Gestionar puntos de venta',
    },
  ];

  protected open(url: string): void {
    void this.navigation.navigateForward(url);
  }
}
