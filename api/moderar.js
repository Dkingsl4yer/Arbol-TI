import { del } from '@vercel/blob';
import { cambiarIndice, claveCorrecta, demasiado, esId, fecha, ip, json, leerIndice, ruta, servirFoto, todasLasFotos } from './_comun.js';

async function permiso(request) {
  const ok = claveCorrecta(request);
  if (ok === null) return json({ error: 'Falta crear CLAVE_ADMIN en Vercel, con 10 caracteres o más.' }, 503);
  if (ok) return null;
  await new Promise(r => setTimeout(r, 700));
  return json({ error: demasiado('clave:' + ip(request), 15, 15) ? 'Demasiados intentos. Espera 15 minutos.' : 'Clave incorrecta' }, 401);
}

// Sin ?id: pendientes y aprobadas. Con ?id: la imagen.
export async function GET(request) {
  const no = await permiso(request); if (no) return no;
  try {
    const id = new URL(request.url, 'http://x').searchParams.get('id');
    if (id) return esId(id) ? await servirFoto(id, 'private, no-store') : json({ error: 'No existe' }, 404);
    const [ids, { fotos }] = await Promise.all([todasLasFotos(), leerIndice(true)]);
    const ok = new Set(fotos.map(f => f.id));
    return json({ pendientes: ids.filter(i => !ok.has(i)).sort(), aprobadas: fotos.map(f => f.id) });
  } catch (e) {
    console.error(e);
    return json({ error: 'El almacén no responde. Revisa que Blob esté conectado al proyecto.', detalle: e?.name || 'Error' }, 503);
  }
}

export async function POST(request) {
  const no = await permiso(request); if (no) return no;
  try {
    const { accion, ids } = await request.json();
    if (!Array.isArray(ids) || !ids.length || ids.length > 200 || !ids.every(esId)) return json({ error: 'Datos no válidos' }, 400);
    const s = new Set(ids);
    if (accion === 'aprobar') await cambiarIndice(f => [...f.filter(x => !s.has(x.id)), ...ids.map(id => ({ id, t: fecha(id) }))]);
    else if (accion === 'borrar') {
      const { fotos } = await leerIndice(true);
      if (fotos.some(x => s.has(x.id))) await cambiarIndice(f => f.filter(x => !s.has(x.id)));
      await del(ids.map(ruta));
    } else return json({ error: 'Acción desconocida' }, 400);
    return json({ ok: true });
  } catch (e) {
    console.error(e);
    return json({ error: 'No se pudo completar', detalle: e?.name || 'Error' }, 503);
  }
}
