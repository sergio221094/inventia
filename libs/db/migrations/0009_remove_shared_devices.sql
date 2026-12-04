-- Se retiran los dispositivos compartidos y el PIN asignado por el comercio.
-- Antes se cierran sus sesiones: sin la columna pasarían por sesiones normales.
DELETE FROM "refresh_tokens" WHERE "device_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "refresh_tokens" DROP CONSTRAINT "refresh_tokens_device_id_devices_id_fk";--> statement-breakpoint
ALTER TABLE "refresh_tokens" DROP COLUMN "device_id";--> statement-breakpoint
DROP TABLE "devices";--> statement-breakpoint
ALTER TABLE "users" DROP COLUMN "pin_hash";
