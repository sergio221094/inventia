import { Logger } from '@nestjs/common';
import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Simulador de respuestas para probar la app en desarrollo: demora todas las
 * peticiones (o algunas) y puede hacerlas fallar con el error que se elija.
 *
 * Se configura en `apps/api/api-simulation.jsonc` (ver ese archivo). Se lee en
 * cada petición: los cambios aplican al guardar, sin reiniciar la API.
 *
 * Solo funciona con NODE_ENV=development (`nx serve api`). En producción y en
 * las pruebas de punta a punta no existe.
 */

export interface SimulatedError {
  /**
   * `http`: responde con `status` y `message` (como lo haría la API).
   * `network`: corta la conexión sin responder (el cliente ve status 0).
   */
  type?: 'http' | 'network';
  /** Código HTTP, p. ej. 400, 401, 403, 404, 409, 429, 500, 503. */
  status?: number;
  message?: string;
  /** De 0 a 1: probabilidad de fallar. 1 = siempre (por defecto). */
  probability?: number;
}

export interface SimulationRule {
  /** GET, POST, PUT, PATCH, DELETE o * (por defecto, cualquiera). */
  method?: string;
  /** Ruta sin el prefijo /api: `/products`, `/products/*`, `/products/:id/price`. */
  path: string;
  delayMs?: number;
  /** null = responder bien aunque haya un error general. */
  error?: SimulatedError | null;
}

export interface SimulationConfig {
  enabled: boolean;
  /** Demora para todas las peticiones, en milisegundos. */
  delayMs?: number;
  /** Variación aleatoria que se suma a la demora (0 a jitterMs). */
  jitterMs?: number;
  /** Error para todas las peticiones; null = todas responden bien. */
  error?: SimulatedError | null;
  /** Reglas por ruta: la primera que coincide reemplaza los valores generales. */
  routes?: SimulationRule[];
  /** Rutas a las que nunca se les aplica nada. */
  exclude?: string[];
}

export interface Decision {
  delayMs: number;
  error: Required<Pick<SimulatedError, 'type' | 'status' | 'message'>> | null;
}

const DEFAULT_MESSAGES: Record<number, string> = {
  400: 'Solicitud inválida (simulado).',
  401: 'Sesión vencida (simulado).',
  403: 'No tienes permiso para esta acción (simulado).',
  404: 'No encontrado (simulado).',
  409: 'Conflicto con el estado actual (simulado).',
  413: 'El archivo es demasiado grande (simulado).',
  422: 'Datos no procesables (simulado).',
  429: 'Demasiadas solicitudes, intenta más tarde (simulado).',
  500: 'Error interno del servidor (simulado).',
  502: 'Puerta de enlace inválida (simulado).',
  503: 'Servicio no disponible (simulado).',
  504: 'Tiempo de espera agotado (simulado).',
};

/** `*` = un segmento o más al final; `:x` = un segmento cualquiera. */
export function matchesPath(pattern: string, path: string): boolean {
  const clean = (p: string) => p.split('?')[0].replace(/\/+$/, '') || '/';
  const want = clean(pattern).split('/');
  const got = clean(path).split('/');
  for (let i = 0; i < want.length; i++) {
    if (want[i] === '*') return got.length > i;
    if (i >= got.length) return false;
    if (want[i].startsWith(':')) continue;
    if (want[i] !== got[i]) return false;
  }
  return want.length === got.length;
}

/** Qué hacer con una petición; `random` se inyecta para poder probarlo. */
export function decide(
  config: SimulationConfig,
  method: string,
  path: string,
  random: () => number = Math.random,
): Decision | null {
  if (!config.enabled || method === 'OPTIONS') return null;
  if (config.exclude?.some((p) => matchesPath(p, path))) return null;
  const rule = config.routes?.find(
    (r) =>
      (!r.method || r.method === '*' || r.method.toUpperCase() === method) &&
      matchesPath(r.path, path),
  );
  const base = rule?.delayMs ?? config.delayMs ?? 0;
  const jitter = config.jitterMs ? Math.round(random() * config.jitterMs) : 0;
  const chosen = rule && 'error' in rule ? rule.error : config.error;
  let error: Decision['error'] = null;
  if (chosen && random() < (chosen.probability ?? 1)) {
    const status = chosen.status ?? 500;
    error = {
      type: chosen.type ?? 'http',
      status,
      message: chosen.message ?? DEFAULT_MESSAGES[status] ?? 'Error simulado.',
    };
  }
  return { delayMs: Math.max(0, base + jitter), error };
}

// ---------- Lectura del archivo ----------

const logger = new Logger('ApiSimulation');
let cache: { file: string; mtime: number; config: SimulationConfig } | null =
  null;

export function simulationFile(): string {
  return resolve(
    process.env['API_SIMULATION_FILE'] || 'apps/api/api-simulation.jsonc',
  );
}

/**
 * JSON con comentarios de línea completa (`// …`) y comas sobrantes antes de
 * `]` o `}` (para poder descomentar ejemplos sueltos sin romperlo).
 */
export function parseConfig(text: string): SimulationConfig {
  const json = text
    .split('\n')
    .filter((line) => !line.trim().startsWith('//'))
    .join('\n')
    .replace(/,(\s*[\]}])/g, '$1');
  return JSON.parse(json) as SimulationConfig;
}

function loadConfig(): SimulationConfig | null {
  const file = simulationFile();
  try {
    const mtime = statSync(file).mtimeMs;
    if (cache?.file === file && cache.mtime === mtime) return cache.config;
    const config = parseConfig(readFileSync(file, 'utf8'));
    cache = { file, mtime, config };
    logger.warn(
      config.enabled
        ? `Simulación ACTIVA (${file}): demora ${config.delayMs ?? 0} ms, ${config.routes?.length ?? 0} reglas.`
        : 'Simulación desactivada.',
    );
    return config;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      logger.error(`No se pudo leer ${file}: ${String(error)}`);
    }
    return null;
  }
}

// ---------- Middleware ----------

interface Req {
  method: string;
  originalUrl: string;
}
interface Res {
  headersSent: boolean;
  status(code: number): Res;
  setHeader(name: string, value: string): void;
  json(body: unknown): void;
  socket?: { destroy(): void } | null;
}

/** Middleware de Express; `prefix` es el prefijo global (`api`). */
export function apiSimulation(prefix: string) {
  const strip = new RegExp(`^/${prefix}(?=/|$)`);
  return (req: Req, res: Res, next: () => void) => {
    const config = loadConfig();
    if (!config?.enabled) return next();
    const path = req.originalUrl.split('?')[0].replace(strip, '') || '/';
    const decision = decide(config, req.method, path);
    if (!decision) return next();
    setTimeout(() => {
      const error = decision.error;
      if (!error) return next();
      logger.warn(
        `${req.method} ${path} → ${error.type === 'network' ? 'conexión cortada' : error.status} (simulado)`,
      );
      if (error.type === 'network') {
        res.socket?.destroy();
        return;
      }
      if (res.headersSent) return;
      res.setHeader('X-Simulated', 'true');
      res.status(error.status).json({
        statusCode: error.status,
        message: error.message,
        error: 'Simulado',
      });
    }, decision.delayMs);
  };
}

/** Solo en desarrollo; nunca en producción ni en las pruebas automáticas. */
export const simulationAllowed = () =>
  process.env['NODE_ENV'] === 'development';
