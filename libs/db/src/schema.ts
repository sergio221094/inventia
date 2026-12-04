import { sql } from 'drizzle-orm';
import {
  pgTable,
  pgEnum,
  uuid,
  text,
  boolean,
  integer,
  timestamp,
  index,
  unique,
  primaryKey,
  foreignKey,
  check,
} from 'drizzle-orm/pg-core';

// ---------- Tipos enumerados ----------

export const userRole = pgEnum('user_role', [
  'platform_admin', // administrador global de Inventia (tú)
  'tenant_admin', // administrador de un comercio
  'seller', // vendedor
]);

export const tenantStatus = pgEnum('tenant_status', ['active', 'suspended']);

// ---------- Columnas comunes ----------

const timestamps = {
  createdAt: timestamp('created_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
};

// ---------- Comercios ----------

export const tenants = pgTable('tenants', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  taxId: text('tax_id'), // NIT o cédula, opcional
  status: tenantStatus('status').notNull().default('active'),
  ...timestamps,
});

// ---------- Puntos de venta ----------

export const pointsOfSale = pgTable(
  'points_of_sale',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    name: text('name').notNull(),
    address: text('address'),
    active: boolean('active').notNull().default(true),
    ...timestamps,
  },
  (t) => [
    index('points_of_sale_tenant_idx').on(t.tenantId),
    // Permite que otras tablas exijan "este punto de venta es de este mismo comercio".
    unique('points_of_sale_tenant_id_id_uq').on(t.tenantId, t.id),
    unique('points_of_sale_tenant_name_uq').on(t.tenantId, t.name),
  ],
);

// ---------- Usuarios ----------

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    // Nulo solo para el administrador global; los demás pertenecen a un único comercio.
    tenantId: uuid('tenant_id').references(() => tenants.id),
    username: text('username').notNull(), // se guarda siempre en minúsculas
    fullName: text('full_name').notNull(),
    passwordHash: text('password_hash').notNull(), // Argon2id
    pinHash: text('pin_hash'), // Argon2id; solo vendedores
    role: userRole('role').notNull(),
    active: boolean('active').notNull().default(true),
    failedAttempts: integer('failed_attempts').notNull().default(0),
    lockedUntil: timestamp('locked_until', { withTimezone: true }),
    // Configuración de sesión personalizada. Nulos: usa la general.
    idleLogout: boolean('idle_logout'),
    idleMinutes: integer('idle_minutes'),
    ...timestamps,
  },
  (t) => [
    unique('users_username_uq').on(t.username),
    index('users_tenant_idx').on(t.tenantId),
    unique('users_tenant_id_id_uq').on(t.tenantId, t.id),
    // El administrador global no tiene comercio; todos los demás sí.
    check(
      'users_role_tenant_ck',
      sql`(${t.role} = 'platform_admin') = (${t.tenantId} IS NULL)`,
    ),
    check('users_username_lower_ck', sql`${t.username} = lower(${t.username})`),
    check(
      'users_idle_settings_ck',
      sql`(${t.idleLogout} IS NULL) = (${t.idleMinutes} IS NULL) AND ${t.idleMinutes} BETWEEN 1 AND 120`,
    ),
  ],
);

// ---------- Asignación de usuarios a puntos de venta ----------

export const userPointsOfSale = pgTable(
  'user_points_of_sale',
  {
    tenantId: uuid('tenant_id').notNull(),
    userId: uuid('user_id').notNull(),
    pointOfSaleId: uuid('point_of_sale_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.pointOfSaleId] }),
    // Las dos llaves compuestas impiden asignar un vendedor del comercio A
    // a un punto de venta del comercio B, aunque la API tenga un error.
    foreignKey({
      name: 'upos_user_fk',
      columns: [t.tenantId, t.userId],
      foreignColumns: [users.tenantId, users.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'upos_point_of_sale_fk',
      columns: [t.tenantId, t.pointOfSaleId],
      foreignColumns: [pointsOfSale.tenantId, pointsOfSale.id],
    }).onDelete('cascade'),
    index('upos_tenant_idx').on(t.tenantId),
  ],
);

// ---------- Dispositivos autorizados (ingreso con PIN) ----------

export const devices = pgTable(
  'devices',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    name: text('name').notNull(),
    // SHA-256 del token del dispositivo; el token en claro nunca se guarda.
    tokenHash: text('token_hash').notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    unique('devices_token_hash_uq').on(t.tokenHash),
    index('devices_tenant_idx').on(t.tenantId),
  ],
);

// ---------- Sesiones (tokens de renovación) ----------

export const refreshTokens = pgTable(
  'refresh_tokens',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    // Nulo solo para sesiones del administrador global.
    tenantId: uuid('tenant_id').references(() => tenants.id),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    // Con valor cuando la sesión se abrió con PIN en un dispositivo.
    deviceId: uuid('device_id').references(() => devices.id, {
      onDelete: 'cascade',
    }),
    tokenHash: text('token_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    unique('refresh_tokens_token_hash_uq').on(t.tokenHash),
    index('refresh_tokens_user_idx').on(t.userId),
  ],
);

// ---------- PIN personal de acceso (app móvil) ----------

// Lo configura cada usuario en su teléfono; distinto del PIN que el comercio
// asigna a sus vendedores para los dispositivos autorizados.
export const userDevicePins = pgTable(
  'user_device_pins',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    // Nulo solo para el administrador global.
    tenantId: uuid('tenant_id').references(() => tenants.id, {
      onDelete: 'cascade',
    }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    // SHA-256 del token que guarda el teléfono.
    tokenHash: text('token_hash').notNull(),
    pinHash: text('pin_hash').notNull(), // Argon2id
    failedAttempts: integer('failed_attempts').notNull().default(0),
    ...timestamps,
  },
  (t) => [
    unique('user_device_pins_token_hash_uq').on(t.tokenHash),
    index('user_device_pins_user_idx').on(t.userId),
  ],
);

// ---------- Configuración de sesión ----------

export const sessionSettings = pgTable(
  'session_settings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    // Nulo para la configuración de los administradores globales.
    tenantId: uuid('tenant_id').references(() => tenants.id, {
      onDelete: 'cascade',
    }),
    idleLogout: boolean('idle_logout').notNull().default(true),
    idleMinutes: integer('idle_minutes').notNull().default(3),
    ...timestamps,
  },
  (t) => [
    // Una sola fila por comercio, y una sola sin comercio.
    unique('session_settings_tenant_uq').on(t.tenantId).nullsNotDistinct(),
    check(
      'session_settings_idle_minutes_ck',
      sql`${t.idleMinutes} BETWEEN 1 AND 120`,
    ),
  ],
);
