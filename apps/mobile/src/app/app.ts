import { Component } from '@angular/core';
import {
  Capacitor,
  SystemBarType,
  SystemBars,
  SystemBarsStyle,
} from '@capacitor/core';
import { IonApp, IonRouterOutlet } from '@ionic/angular';

@Component({
  imports: [IonApp, IonRouterOutlet],
  selector: 'app-root',
  template: '<ion-app><ion-router-outlet /></ion-app>',
})
export class App {
  constructor() {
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
