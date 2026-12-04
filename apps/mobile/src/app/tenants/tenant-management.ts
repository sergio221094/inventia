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

/** Entrada a la gestión de comercios. */
@Component({
  selector: 'app-tenant-management',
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
  templateUrl: './tenant-management.html',
  styleUrl: '../page.scss',
})
export class TenantManagement {
  private readonly navigation = inject(NavController);

  protected readonly options = [
    {
      title: 'Comercios',
      detail: 'Crear, modificar y suspender.',
      url: '/comercios/listado',
    },
    {
      title: 'Puntos de venta',
      detail: 'Los locales de cada comercio.',
      url: '/comercios/puntos-de-venta',
    },
  ];

  protected open(url: string): void {
    void this.navigation.navigateForward(url);
  }
}
