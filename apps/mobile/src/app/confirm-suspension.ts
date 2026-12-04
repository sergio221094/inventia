import { AlertController } from '@ionic/angular';

/** Suspender pide confirmación; reactivar se aplica de inmediato. */
export async function confirmSuspension(
  alerts: AlertController,
  name: string,
  warning: string,
): Promise<boolean> {
  const alert = await alerts.create({
    header: `Suspender ${name}`,
    message: warning,
    buttons: [
      { text: 'Cancelar', role: 'cancel' },
      { text: 'Confirmar', role: 'confirm' },
    ],
  });
  await alert.present();
  return (await alert.onDidDismiss()).role === 'confirm';
}
