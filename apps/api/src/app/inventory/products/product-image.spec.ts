import {
  imageProblem,
  imageUrls,
  inspectImage,
  newImageKey,
  thumbKey,
} from './product-image';

/** Cabecera RIFF/WEBP con el fragmento indicado, rellena hasta `total` bytes. */
function webp(chunk: string, body: number[], total = 64): Buffer {
  const b = Buffer.alloc(total);
  b.write('RIFF', 0, 'ascii');
  b.writeUInt32LE(total - 8, 4);
  b.write('WEBP', 8, 'ascii');
  b.write(chunk, 12, 'ascii');
  b.writeUInt32LE(total - 20, 16);
  Buffer.from(body).copy(b, 20);
  return b;
}

/** WebP sin pérdida (VP8L) de `w`×`h`. */
function vp8l(w: number, h: number, total?: number): Buffer {
  const bits = (w - 1) | ((h - 1) << 14);
  return webp(
    'VP8L',
    [0x2f, bits & 0xff, (bits >>> 8) & 0xff, (bits >>> 16) & 0xff, bits >>> 24],
    total,
  );
}

/** WebP con pérdida (VP8) de `w`×`h`. */
function vp8(w: number, h: number): Buffer {
  return webp('VP8 ', [
    0,
    0,
    0,
    0x9d,
    0x01,
    0x2a,
    w & 0xff,
    w >> 8,
    h & 0xff,
    h >> 8,
  ]);
}

/** JPEG mínimo: SOI, un APP0 y un SOF0 con las dimensiones. */
function jpeg(w: number, h: number): Buffer {
  return Buffer.from([
    0xff,
    0xd8,
    0xff,
    0xe0,
    0x00,
    0x04,
    0x00,
    0x00,
    0xff,
    0xc0,
    0x00,
    0x11,
    0x08,
    h >> 8,
    h & 0xff,
    w >> 8,
    w & 0xff,
    0x03,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
  ]);
}

describe('imagen del producto', () => {
  describe('inspectImage lee el formato y las dimensiones del binario', () => {
    it('WebP sin pérdida, con pérdida y JPEG', () => {
      expect(inspectImage(vp8l(512, 512))).toEqual({
        contentType: 'image/webp',
        width: 512,
        height: 512,
      });
      expect(inspectImage(vp8(128, 128))).toMatchObject({
        width: 128,
        height: 128,
      });
      expect(inspectImage(jpeg(512, 384))).toEqual({
        contentType: 'image/jpeg',
        width: 512,
        height: 384,
      });
    });

    it('rechaza otros formatos, archivos truncados y WebP animados', () => {
      const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
      expect(inspectImage(png)).toBeNull();
      expect(inspectImage(Buffer.from('<svg></svg>'))).toBeNull();
      const truncated = vp8l(512, 512);
      truncated.writeUInt32LE(10_000, 4); // declara más de lo que trae
      expect(inspectImage(truncated)).toBeNull();
      expect(inspectImage(webp('VP8X', [0x02]))).toBeNull();
    });
  });

  describe('imageProblem', () => {
    it('acepta la variante con el lado exacto y dentro del peso', () => {
      expect(imageProblem('full', vp8l(512, 512))).toBeNull();
      expect(imageProblem('thumb', jpeg(128, 128))).toBeNull();
    });

    it('explica qué falla', () => {
      expect(imageProblem('full', undefined)).toMatch(/obligatoria/);
      expect(imageProblem('full', vp8l(500, 512))).toMatch(/512×512/);
      expect(imageProblem('thumb', vp8l(512, 512))).toMatch(/128×128/);
      expect(imageProblem('full', Buffer.from('hola mundo'))).toMatch(
        /WebP o JPEG/,
      );
      expect(imageProblem('thumb', vp8l(128, 128, 30 * 1024))).toMatch(/24 KB/);
    });
  });

  describe('claves y URL', () => {
    const tenant = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
    const id = '6f1c3c1e-4c1b-4b8e-9a51-0c1c2a3b4d5e';
    afterEach(() => delete process.env['MEDIA_BASE_URL']);

    it('la clave es aleatoria, por comercio y producto, con la extensión del formato', () => {
      const key = newImageKey(tenant, id, 'image/webp');
      expect(key).toMatch(
        new RegExp(`^products/${tenant}/${id}/[A-Za-z0-9_-]{22}\\.webp$`),
      );
      expect(newImageKey(tenant, id, 'image/webp')).not.toBe(key);
      expect(newImageKey(tenant, id, 'image/jpeg')).toMatch(/\.jpg$/);
      expect(thumbKey('products/a/b/abc.webp')).toBe('products/a/b/abc-thumb.webp');
    });

    it('sin referencia no hay imagen; sin MEDIA_BASE_URL las sirve la API', () => {
      expect(imageUrls({ imagePath: null })).toBeNull();
      expect(imageUrls({ imagePath: 'products/a/b/abc.webp' })).toEqual({
        url: '/media/products/a/b/abc.webp',
        thumbUrl: '/media/products/a/b/abc-thumb.webp',
      });
    });

    it('con MEDIA_BASE_URL (bucket o CDN) las URL son absolutas', () => {
      process.env['MEDIA_BASE_URL'] = 'https://media.ejemplo.com/';
      expect(imageUrls({ imagePath: 'products/a/b/abc.webp' })?.url).toBe(
        'https://media.ejemplo.com/products/a/b/abc.webp',
      );
    });
  });
});
