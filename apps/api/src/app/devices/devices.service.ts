import { Injectable, NotFoundException } from '@nestjs/common';
import { devices, refreshTokens, type Database } from '@org/db';
import { and, asc, eq, isNull } from 'drizzle-orm';
import { dbContext, type Actor } from '../access/actor';
import { hashToken, newToken } from '../common/secrets';
import { InjectDatabase } from '../database/database.module';

const publicColumns = {
  id: devices.id,
  tenantId: devices.tenantId,
  name: devices.name,
  revokedAt: devices.revokedAt,
  createdAt: devices.createdAt,
};

@Injectable()
export class DevicesService {
  constructor(@InjectDatabase() private readonly database: Database) {}

  register(actor: Actor, name: string) {
    const tenantId = actor.tenantId as string; // solo tenant_admin llega aquí
    const deviceToken = newToken();
    return this.database.withContext({ tenantId }, async (tx) => {
      const [device] = await tx
        .insert(devices)
        .values({ tenantId, name, tokenHash: hashToken(deviceToken) })
        .returning(publicColumns);
      return { ...device, deviceToken };
    });
  }

  list(actor: Actor) {
    return this.database.withContext(dbContext(actor), (tx) =>
      tx.select(publicColumns).from(devices).orderBy(asc(devices.createdAt)),
    );
  }

  async revoke(actor: Actor, id: string) {
    await this.database.withContext(dbContext(actor), async (tx) => {
      const revoked = await tx
        .update(devices)
        .set({ revokedAt: new Date(), updatedAt: new Date() })
        .where(and(eq(devices.id, id), isNull(devices.revokedAt)))
        .returning({ id: devices.id });
      if (!revoked.length) {
        throw new NotFoundException('Dispositivo no encontrado o ya revocado.');
      }
      await tx.delete(refreshTokens).where(eq(refreshTokens.deviceId, id));
    });
  }
}
