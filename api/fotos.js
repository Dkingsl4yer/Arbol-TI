import { put } from '@vercel/blob';
import { randomBytes } from 'node:crypto';
import { DIAS, ETIQUETA, directo, json, leerIndice, cambiarIndice, ruta, demasiado, ip } from './_comun.js';

// Lista de fotos aprobadas
export async function GET() {
  try {
    const { fotos } = await leerIndice(true);
    const r = json({ directo: directo(), dias: DIAS, fotos: fotos.map(f => f.id) }, 200, 'public, max-age=0, must-revalidate');
    r.headers.set('Vercel-CDN-Cache-Control', 'max-age=60');
    r.headers.set('Vercel-Cache-Tag', ETIQUETA);
    return r;
  } catch (e) {
    console.error(e);
    return json({ error: 'El almacén no está listo', detalle: e?.name || 'Error' }, 503);
  }
}

// Recibe una selfie de alguien que aceptó compartirla
export async function POST(request) {
  const origen = request.headers.get('origin'), sitio = request.headers.get('x-forwarded-host') || request.headers.get('host');
  if (!origen || new URL(origen).host !== sitio) return json({ error: 'Origen no permitido' }, 403);
  if (demasiado('ip:' + ip(request), 40, 60) || demasiado('total', 150, 60)) return json({ error: 'Hay muchas fotos en este momento. Intenta en un rato.' }, 429);
  let datos;
  try { datos = await request.json() } catch { return json({ error: 'Datos no válidos' }, 400) }
  if (datos?.acepta !== true) return json({ error: 'Falta la autorización' }, 400);
  const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(typeof datos.foto === 'string' ? datos.foto : '');
  const foto = m && Buffer.from(m[1], 'base64');
  if (!foto || foto.length < 500 || foto.length > 150_000 || foto.readUIntBE(0, 3) !== 0xffd8ff) return json({ error: 'La foto no es válida' }, 400);
  try {
    const t = Date.now(), id = `${t.toString(36)}-${randomBytes(12).toString('hex')}`;
    await put(ruta(id), foto, { access: 'private', contentType: 'image/jpeg', ttlDays: DIAS });
    if (directo()) await cambiarIndice(f => [{ id, t }, ...f]);
    return json({ id, publicada: directo() }, 201);
  } catch (e) {
    console.error(e);
    return json({ error: 'No se pudo guardar la foto', detalle: e?.name || 'Error' }, 503);
  }
}
