/**
 * Datos de demostración: BORRA todo (comercios, sedes, usuarios, productos,
 * lotes, movimientos…) excepto los administradores globales, y crea 20
 * comercios realistas con sedes, usuarios e inventario por sede.
 *
 * Uso: pnpm nx run db:seed-demo
 */
import 'dotenv/config';
import { hash } from '@node-rs/argon2';
import { sql } from 'drizzle-orm';
import { createDatabase } from './lib/database';
import { createProduct, receiveStock } from './lib/inventory';
import { pointsOfSale, tenants, userPointsOfSale, users } from './schema';

const DEMO_PASSWORD = 'Inventia2026';

/** [nombre, unidad, costo, días de vencimiento (null = no vence)] */
type Item = [string, string, number, number | null];

const CATALOGS: Record<string, Item[]> = {
  ferreteria: [
    ['Martillo de acero con mango de fibra 16 oz', 'unidad', 28900, null],
    ['Destornillador de pala 6 pulgadas', 'unidad', 9500, null],
    ['Taladro percutor 650 W Black+Decker', 'unidad', 189000, null],
    ['Cinta métrica 5 m Stanley', 'unidad', 18700, null],
    ['Caja de tornillos para drywall x100', 'caja', 12400, null],
    ['Alicate universal 8 pulgadas', 'unidad', 21500, null],
    ['Candado de seguridad 50 mm', 'unidad', 24900, null],
    ['Cemento gris Argos 50 kg', 'bulto', 31800, null],
    ['Guantes de carnaza para trabajo', 'par', 11200, null],
    ['Broca para concreto 8 mm', 'unidad', 6800, null],
  ],
  barrio: [
    ['Arroz Diana 500 g', 'bolsa', 2600, 300],
    ['Aceite Premier 1 litro', 'botella', 11800, 360],
    ['Leche entera Alquería 1 litro', 'bolsa', 4300, 45],
    ['Huevos AA x30', 'cubeta', 17500, 25],
    ['Café Sello Rojo 250 g', 'bolsa', 8900, 240],
    ['Panela cuadrada x10', 'paquete', 9600, 180],
    ['Gaseosa Coca-Cola 1.5 litros', 'botella', 5200, 150],
    ['Papel higiénico Familia x4', 'paquete', 6400, null],
    ['Jabón de loza Axion 450 g', 'unidad', 4700, null],
    ['Atún Van Camps en agua 160 g', 'lata', 5900, 600],
  ],
  super: [
    ['Pasta Doria spaghetti 500 g', 'bolsa', 3400, 420],
    ['Salsa de tomate Fruco 400 g', 'bolsa', 4800, 300],
    ['Pechuga de pollo en bandeja 1 kg', 'bandeja', 14800, 8],
    ['Yogurt Alpina griego 150 g', 'unidad', 2900, 28],
    ['Detergente Fab en polvo 1 kg', 'bolsa', 9700, null],
    ["Cereal Zucaritas Kellogg's 300 g", 'caja', 11900, 270],
    ['Galletas Saltín Noel x6', 'paquete', 4100, 200],
    ['Jugo Hit mango 1 litro', 'caja', 3600, 120],
    ['Shampoo Sedal ceramidas 340 ml', 'unidad', 13900, null],
    ['Queso campesino 500 g', 'paquete', 11200, 20],
  ],
  drogueria: [
    ['Acetaminofén 500 mg caja x16 tabletas', 'caja', 3900, 540],
    ['Ibuprofeno 400 mg caja x10 tabletas', 'caja', 5200, 540],
    ['Alcohol antiséptico 700 ml', 'botella', 7400, 720],
    ['Suero oral Pedialyte sabor uva 500 ml', 'botella', 8900, 365],
    ['Crema dental Colgate Total 75 ml', 'unidad', 6700, null],
    ['Termómetro digital clínico', 'unidad', 15800, null],
    ['Vitamina C 1000 mg tubo x10 efervescentes', 'tubo', 9100, 480],
    ['Gasas estériles 10x10 cm x10', 'paquete', 4600, 900],
    ['Protector solar Eucerin FPS 50 120 ml', 'unidad', 48900, 600],
    ['Loratadina 10 mg caja x10 tabletas', 'caja', 3300, 600],
  ],
  panaderia: [
    ['Pan francés bolsa x6', 'bolsa', 3200, 3],
    ['Croissant de mantequilla', 'unidad', 2400, 3],
    ['Torta de chocolate porción grande', 'porción', 4800, 4],
    ['Pan de bono x4', 'bolsa', 3600, 3],
    ['Harina de trigo Haz de Oros 1 kg', 'bolsa', 3700, 240],
    ['Mantequilla sin sal 250 g', 'barra', 8700, 90],
    ['Levadura seca instantánea 125 g', 'bolsa', 6200, 365],
    ['Azúcar blanca Incauca 1 kg', 'bolsa', 4200, 540],
    ['Roscón de arequipe', 'unidad', 3100, 4],
    ['Mermelada de mora 300 g', 'frasco', 7300, 300],
  ],
  papeleria: [
    ['Cuaderno argollado Norma 100 hojas cuadriculado', 'unidad', 7900, null],
    ['Resma de papel carta Reprograf 75 g x500', 'resma', 15900, null],
    ['Marcadores Sharpie punta fina x12', 'caja', 31800, null],
    ['Lápiz Faber-Castell 2B caja x12', 'caja', 9800, null],
    ['Colores Norma x24 largos', 'caja', 18900, null],
    ['Pegante en barra UHU 21 g', 'unidad', 4200, null],
    ['Carpeta oficio con gancho plástico', 'unidad', 1800, null],
    ['Calculadora científica Casio fx-82', 'unidad', 68000, null],
    ['Tijeras escolares punta roma', 'unidad', 3900, null],
    ['Cartulina plana colores surtidos x10', 'paquete', 6500, null],
  ],
  veterinaria: [
    ['Concentrado Dog Chow adultos 8 kg', 'bulto', 109000, 270],
    ['Concentrado Whiskas gato adulto pescado 3 kg', 'bolsa', 58000, 270],
    ['Antipulgas Bravecto perro mediano', 'unidad', 124000, 540],
    ['Shampoo antipulgas para perros 350 ml', 'botella', 21900, 540],
    ['Arena sanitaria para gatos 10 kg', 'bolsa', 32800, null],
    ['Collar ajustable talla M', 'unidad', 12500, null],
    ['Juguete mordedor de caucho', 'unidad', 9800, null],
    ['Vitaminas Nutri-Plus gel 120 g', 'tubo', 38900, 450],
    ['Plato antiderrame para mascotas', 'unidad', 14500, null],
    ['Snack Pedigree Dentastix x7', 'paquete', 16900, 360],
  ],
  licores: [
    ['Aguardiente Antioqueño tapa azul 750 ml', 'botella', 38500, null],
    ['Ron Medellín añejo 3 años 750 ml', 'botella', 52900, null],
    ['Whisky Old Parr 12 años 750 ml', 'botella', 142000, null],
    ['Cerveza Águila Light six pack lata 330 ml', 'paquete', 14800, 180],
    ['Cerveza Club Colombia Dorada six pack', 'paquete', 19200, 180],
    ['Vino tinto Casillero del Diablo Cabernet 750 ml', 'botella', 41800, null],
    ['Tequila José Cuervo Especial 750 ml', 'botella', 98500, null],
    ['Agua Cristal con gas 600 ml', 'botella', 1900, 365],
    ['Hielo en bolsa 2 kg', 'bolsa', 2800, 2],
    ['Gaseosa Sprite 2.5 litros', 'botella', 6100, 150],
  ],
  fruteria: [
    ['Manzana roja importada', 'kg', 7800, 12],
    ['Banano criollo', 'kg', 2400, 6],
    ['Aguacate Hass', 'kg', 9400, 8],
    ['Fresas frescas bandeja 500 g', 'bandeja', 6200, 5],
    ['Mango de azúcar', 'kg', 3900, 7],
    ['Tomate chonto', 'kg', 3300, 7],
    ['Cebolla cabezona blanca', 'kg', 2600, 20],
    ['Papa pastusa', 'kg', 1900, 25],
    ['Limón Tahití', 'kg', 4100, 15],
    ['Zanahoria', 'kg', 2200, 18],
  ],
  cafe: [
    ['Café en grano Juan Valdez Huila 340 g', 'bolsa', 32900, 270],
    ['Café molido Quindío 500 g', 'bolsa', 21800, 270],
    ['Chocolate Luker de mesa 500 g', 'paquete', 11900, 365],
    ['Té Hindú verde x20 sobres', 'caja', 5600, 540],
    ['Leche de almendras Alpina 1 litro', 'caja', 12800, 120],
    ['Azúcar morena en sobres x100', 'caja', 7900, 540],
    ['Vaso desechable térmico 8 oz x50', 'paquete', 9700, null],
    ['Jarabe de vainilla Monin 700 ml', 'botella', 42500, 540],
    ['Galletas de avena artesanales x12', 'paquete', 8400, 20],
    ['Filtros de papel para cafetera x100', 'paquete', 6900, null],
  ],
  pinturas: [
    ['Pintura vinilo Viniltex blanco 1 galón', 'galón', 72000, 720],
    ['Esmalte sintético Pintuco negro 1/4 de galón', 'galón', 38500, 720],
    ['Rodillo de felpa 9 pulgadas', 'unidad', 11800, null],
    ['Brocha de cerda 3 pulgadas', 'unidad', 9600, null],
    ['Thinner corriente 1 litro', 'botella', 14200, 900],
    ['Estuco plástico Pintuco 5 kg', 'balde', 26500, 720],
    ['Lija de agua grano 220 x10', 'paquete', 8700, null],
    ['Cinta de enmascarar 48 mm x40 m', 'rollo', 6300, null],
    ['Sellador acrílico transparente 1 galón', 'galón', 54000, 720],
    ['Bandeja para pintura con cubeta', 'unidad', 7400, null],
  ],
  miscelanea: [
    ['Cargador USB-C 20 W Samsung', 'unidad', 34900, null],
    ['Audífonos con cable JBL Tune 110', 'unidad', 45500, null],
    ['Pilas AA Duracell x4', 'paquete', 11800, 900],
    ['Bombillo LED 9 W luz blanca', 'unidad', 4900, null],
    ['Extensión eléctrica 3 m x4 tomas', 'unidad', 18700, null],
    ['Termo Stanley acero 750 ml', 'unidad', 85000, null],
    ['Linterna recargable LED', 'unidad', 23900, null],
    ['Reloj de pared analógico 30 cm', 'unidad', 19800, null],
    ['Set de destapadores y abrelatas', 'set', 12400, null],
    ['Recipientes herméticos Tupperware x3', 'set', 29900, null],
  ],
};

interface Business {
  name: string;
  slug: string;
  type: keyof typeof CATALOGS;
}

const BUSINESSES: Business[] = [
  {
    name: 'Ferretería El Tornillo Feliz',
    slug: 'tornillofeliz',
    type: 'ferreteria',
  },
  { name: 'Ferretería Don Martillo', slug: 'donmartillo', type: 'ferreteria' },
  { name: 'Tienda Doña Rosa', slug: 'donarosa', type: 'barrio' },
  { name: 'Tienda La Esquina de Don Pepe', slug: 'donpepe', type: 'barrio' },
  { name: 'Supermercado Mercacentro', slug: 'mercacentro', type: 'super' },
  { name: 'Minimercado El Buen Precio', slug: 'buenprecio', type: 'super' },
  { name: 'Droguería Salud Vital', slug: 'saludvital', type: 'drogueria' },
  {
    name: 'Droguería Farmacia del Parque',
    slug: 'farmaparque',
    type: 'drogueria',
  },
  {
    name: 'Panadería El Trigal Dorado',
    slug: 'trigaldorado',
    type: 'panaderia',
  },
  { name: 'Panadería Pan de Casa', slug: 'pandecasa', type: 'panaderia' },
  { name: 'Papelería Punto y Coma', slug: 'puntoycoma', type: 'papeleria' },
  { name: 'Papelería Colorines', slug: 'colorines', type: 'papeleria' },
  {
    name: 'Veterinaria Patitas Felices',
    slug: 'patitasfelices',
    type: 'veterinaria',
  },
  { name: 'Mascotas Huellitas', slug: 'huellitas', type: 'veterinaria' },
  {
    name: 'Licorera La Bodega Nocturna',
    slug: 'bodeganocturna',
    type: 'licores',
  },
  {
    name: 'Frutería La Cosecha Fresca',
    slug: 'cosechafresca',
    type: 'fruteria',
  },
  { name: 'Cafetería Aroma de Montaña', slug: 'aromamontana', type: 'cafe' },
  {
    name: 'Distribuidora Alimentos del Valle',
    slug: 'alimentosvalle',
    type: 'barrio',
  },
  { name: 'Almacén de Pinturas ColorMax', slug: 'colormax', type: 'pinturas' },
  {
    name: 'Miscelánea Todo a la Mano',
    slug: 'todoalamano',
    type: 'miscelanea',
  },
];

const SEDES: [string, string][] = [
  ['Sede Chapinero', 'Cra 13 # 57-24, Bogotá'],
  ['Sede Kennedy', 'Av. Américas # 68-40, Bogotá'],
  ['Sede Usaquén', 'Cll 119 # 6-18, Bogotá'],
  ['Sede Suba', 'Cra 91 # 145-30, Bogotá'],
  ['Sede Centro', 'Cll 19 # 5-32, Bogotá'],
  ['Sede Fontibón', 'Cll 17 # 99-12, Bogotá'],
];

const FIRST = [
  'Camila',
  'Andrés',
  'Valentina',
  'Julián',
  'Laura',
  'Santiago',
  'Daniela',
  'Mateo',
  'Paula',
  'Sebastián',
  'Natalia',
  'Felipe',
  'Carolina',
  'Esteban',
  'Juliana',
  'David',
  'Mariana',
  'Nicolás',
  'Isabela',
  'Camilo',
];
const LAST = [
  'Rojas',
  'Gómez',
  'Herrera',
  'Castaño',
  'Ortiz',
  'Mejía',
  'Vargas',
  'Pardo',
  'Londoño',
  'Ramírez',
  'Cárdenas',
  'Salazar',
  'Quintero',
  'Beltrán',
  'Moreno',
  'Duarte',
];

const pad = (n: number, size: number) => String(n).padStart(size, '0');

function isoDate(daysFromToday: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysFromToday);
  return d.toISOString().slice(0, 10);
}

/** EAN-13 válido a partir de una semilla numérica. */
function ean13(seed: number): string {
  const body = `770${pad(seed, 9)}`;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(body[i]) * (i % 2 ? 3 : 1);
  return body + ((10 - (sum % 10)) % 10);
}

async function main() {
  const url = process.env['DATABASE_URL_OWNER'];
  if (!url) throw new Error('Falta la variable de entorno DATABASE_URL_OWNER');
  const database = createDatabase(url);
  const passwordHash = await hash(DEMO_PASSWORD);

  try {
    // 1. Limpieza total, conservando a los administradores globales.
    await database.db.transaction(async (tx) => {
      await tx.execute(
        sql`SELECT set_config('app.platform_admin', 'on', true)`,
      );
      for (const table of [
        'inventory_lot_units',
        'stock_movements',
        'stock_imports',
        'inventory_lots',
        'products',
        'user_points_of_sale',
        'points_of_sale',
      ]) {
        await tx.execute(sql.raw(`DELETE FROM ${table}`));
      }
      await tx.execute(
        sql`DELETE FROM refresh_tokens WHERE tenant_id IS NOT NULL`,
      );
      await tx.execute(
        sql`DELETE FROM user_device_pins WHERE tenant_id IS NOT NULL`,
      );
      await tx.execute(
        sql`DELETE FROM session_settings WHERE tenant_id IS NOT NULL`,
      );
      await tx.execute(sql`DELETE FROM users WHERE role <> 'platform_admin'`);
      await tx.execute(sql`DELETE FROM tenants`);
    });
    console.log('Base de datos limpia (se conservó el administrador global).');

    // 2. Comercios, sedes, usuarios y existencias.
    let person = 0;
    const credentials: string[] = [];
    for (const [t, biz] of BUSINESSES.entries()) {
      const [tenant] = await database.db
        .insert(tenants)
        .values({
          name: biz.name,
          taxId: `900.${pad(100 + t * 37, 3)}.${pad(200 + t * 53, 3)}-${t % 10}`,
        })
        .returning();

      const sedeCount = 2 + (t % 2); // 2 o 3 sedes
      const sedes = await database.db
        .insert(pointsOfSale)
        .values(
          Array.from({ length: sedeCount }, (_, s) => {
            const [name, address] = SEDES[(t + s) % SEDES.length];
            return { tenantId: tenant.id, name, address };
          }),
        )
        .returning();

      const fullName = () => {
        person++;
        return `${FIRST[person % FIRST.length]} ${LAST[(person * 7) % LAST.length]}`;
      };
      // Celular colombiano ficticio y estable por persona (310 000 0001, …).
      const phone = () => `310${String(person).padStart(7, '0')}`;
      const adminUser = `admin.${biz.slug}`;
      await database.db.insert(users).values({
        tenantId: tenant.id,
        username: adminUser,
        fullName: fullName(),
        phone: phone(),
        passwordHash,
        role: 'tenant_admin',
      });
      // Un vendedor por sede, asignado a ella.
      for (const [s, sede] of sedes.entries()) {
        const sellerUser = `vendedor${s + 1}.${biz.slug}`;
        const [seller] = await database.db
          .insert(users)
          .values({
            tenantId: tenant.id,
            username: sellerUser,
            fullName: fullName(),
            phone: phone(),
            passwordHash,
            role: 'seller',
          })
          .returning();
        await database.db.insert(userPointsOfSale).values({
          tenantId: tenant.id,
          userId: seller.id,
          pointOfSaleId: sede.id,
        });
      }
      credentials.push(`${biz.name}: ${adminUser} (+ ${sedeCount} vendedores)`);

      // Catálogo del comercio y existencias por sede (6 productos cada una).
      await database.withContext({ tenantId: tenant.id }, async (tx) => {
        const catalog = CATALOGS[biz.type];
        const created = [];
        for (const [i, [name, unit, cost, days]] of catalog.entries()) {
          created.push(
            await createProduct(tx, tenant.id, {
              sku: `${biz.slug.slice(0, 4).toUpperCase()}-${pad(i + 1, 3)}`,
              name,
              barcode: ean13(t * 1000 + i),
              unit,
              tracksLots: days !== null,
              tracksExpiration: days !== null,
              // Margen de ~35 % sobre el costo, redondeado a la centena.
              salePrice: Math.ceil((cost * 1.35) / 100) * 100,
            }),
          );
        }
        for (const [s, sede] of sedes.entries()) {
          for (let k = 0; k < 6; k++) {
            const i = (s * 3 + k) % catalog.length;
            const [, , cost, days] = catalog[i];
            const lots = (i + s) % 3 === 0 ? 2 : 1;
            for (let l = 0; l < lots; l++) {
              await receiveStock(tx, tenant.id, {
                productId: created[i].id,
                pointOfSaleId: sede.id,
                quantity: 12 + ((t * 7 + i * 11 + s * 5 + l * 17) % 90),
                unitCost: Math.round(cost * (1 + l * 0.04)),
                entryDate: isoDate(-(3 + l * 12 + (i % 5))),
                reference: `Factura FV-${pad(1000 + t * 10 + i, 5)}`,
                ...(days !== null
                  ? {
                      lotCode: `L${isoDate(-10).slice(2, 4)}${pad(i + 1, 2)}-${l + 1}`,
                      expiresAt: isoDate(days + l * 5),
                    }
                  : {}),
              });
            }
          }
        }
      });
      console.log(`✓ ${biz.name} (${sedeCount} sedes)`);
    }

    console.log(
      `\nContraseña de todos los usuarios de demostración: ${DEMO_PASSWORD}`,
    );
    console.log(credentials.join('\n'));
  } finally {
    await database.close();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
