import { createProduct, setProductImagePath } from '../../src';
import { closeAll, cleanup, inTenant, newTenant } from './support';

afterEach(cleanup);
afterAll(closeAll);

async function setup() {
  const tenant = await newTenant();
  const product = await inTenant(tenant, (tx) =>
    createProduct(tx, tenant, { sku: 'IMG-1', name: 'Con imagen' }),
  );
  const path = (name: string, ext = 'webp') =>
    `products/${tenant}/${product.id}/${name}.${ext}`;
  return { tenant, product, path };
}

describe('imagen del producto (solo la referencia)', () => {
  it('guarda la ruta y devuelve la anterior para borrar sus archivos', async () => {
    const { tenant, product, path } = await setup();
    expect(product.imagePath).toBeNull();

    const first = await inTenant(tenant, (tx) =>
      setProductImagePath(tx, tenant, product.id, path('aaaaaaaaaaaaaaaa')),
    );
    expect(first.product.imagePath).toBe(path('aaaaaaaaaaaaaaaa'));
    expect(first.previous).toBeNull();

    const second = await inTenant(tenant, (tx) =>
      setProductImagePath(tx, tenant, product.id, path('bbbbbbbbbbbbbbbb', 'jpg')),
    );
    expect(second.product.imagePath).toBe(path('bbbbbbbbbbbbbbbb', 'jpg'));
    expect(second.previous).toBe(path('aaaaaaaaaaaaaaaa'));
  });

  it('quitarla deja la referencia en nulo', async () => {
    const { tenant, product, path } = await setup();
    await inTenant(tenant, (tx) =>
      setProductImagePath(tx, tenant, product.id, path('cccccccccccccccc')),
    );
    const removed = await inTenant(tenant, (tx) =>
      setProductImagePath(tx, tenant, product.id, null),
    );
    expect(removed.product.imagePath).toBeNull();
    expect(removed.previous).toBe(path('cccccccccccccccc'));
  });

  it('la base rechaza rutas con otro formato (p. ej. que salgan de la carpeta)', async () => {
    const { tenant, product } = await setup();
    for (const bad of [
      '../../etc/passwd',
      `products/${tenant}/${product.id}/corto.webp`,
      `products/${tenant}/${product.id}/aaaaaaaaaaaaaaaa.png`,
      `products/${tenant}/${product.id}/../aaaaaaaaaaaaaaaa.webp`,
    ]) {
      await expect(
        inTenant(tenant, (tx) =>
          setProductImagePath(tx, tenant, product.id, bad),
        ),
      ).rejects.toThrow();
    }
  });

  it('no toca productos de otro comercio', async () => {
    const { product, path } = await setup();
    const other = await newTenant();
    await expect(
      inTenant(other, (tx) =>
        setProductImagePath(tx, other, product.id, path('dddddddddddddddd')),
      ),
    ).rejects.toMatchObject({ code: 'PRODUCT_NOT_FOUND' });
  });
});
