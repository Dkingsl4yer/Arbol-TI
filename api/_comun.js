// Funciones compartidas. El guion bajo evita que Vercel lo publique como ruta.
import { put, get, list, del } from '@vercel/blob';
import { dangerouslyDeleteByTag } from '@vercel/functions';
import { createHash, timingSafeEqual } from 'node:crypto';

export const DIAS = 15;          // las fotos se borran solas después de estos días
export const MAX_FOTOS = 200;    // fotos aprobadas que se conservan a la vez
const INDICE = 'indice.json';    // lista de fotos aprobadas: [{ id, t }], la más nueva primero

export const ETIQUETA = 'lista-fotos';   // marca de caché de la lista: se borra al publicar o quitar una foto
export const directo = () => process.env.PUBLICAR_DIRECTO === 'si';
export const esId = id => typeof id === 'string' && /^[a-z0-9]{8,9}-[a-f0-9]{24}$/.test(id);
export const ruta = id => `fotos/${id}.jpg`;
export const fecha = id => parseInt(id.split('-')[0], 36);
export const json = (datos, status = 200, cache = 'no-store') =>
  Response.json(datos, { status, headers: { 'Cache-Control': cache, 'X-Content-Type-Options': 'nosniff' } });

let memoria = null;             // copia de 30 segundos para no gastar cupo en cada foto
export async function leerIndice(fresco = false) {
  if (!fresco && memoria && Date.now() - memoria.cuando < 30_000) return memoria.dato;
  const dato = await bajarIndice();
  memoria = { cuando: Date.now(), dato };
  return dato;
}
async function bajarIndice() {
  const r = await get(INDICE, { access: 'private', useCache: false });
  if (!r || r.statusCode !== 200) return { fotos: [], etag: null };
  const limite = Date.now() - DIAS * 864e5;
  const fotos = JSON.parse(await new Response(r.stream).text()).filter(f => f.t > limite);
  return { fotos, etag: r.blob.etag || 'sin-etag' };
}

// Cambia la lista sin pisar otro cambio hecho al mismo tiempo
export async function cambiarIndice(cambio) {
  for (let intento = 0; ; intento++) {
    const { fotos, etag } = await leerIndice(true);
    const todas = cambio(fotos).sort((a, b) => b.t - a.t);
    const quedan = todas.slice(0, MAX_FOTOS), sobran = todas.slice(MAX_FOTOS);
    try {
      await put(INDICE, JSON.stringify(quedan), {
        access: 'private', contentType: 'application/json', cacheControlMaxAge: 60,
        // tras dos choques seguidos se guarda igual, para no bloquear la aprobación
        ...(etag ? { allowOverwrite: true, ...(intento < 2 && etag !== 'sin-etag' ? { ifMatch: etag.replace(/^W\//, '') } : {}) } : {})
      });
      memoria = null;
      // los demás celulares ven el cambio en su siguiente consulta, sin esperar a que venza la caché
      await dangerouslyDeleteByTag(ETIQUETA).catch(e => console.error('caché', e));
      if (sobran.length) await del(sobran.map(f => ruta(f.id)));
      return quedan;
    } catch (e) {
      if (intento >= 4) throw e;
      await new Promise(r => setTimeout(r, 80 + Math.random() * 200));
    }
  }
}

export async function todasLasFotos() {
  const { blobs } = await list({ prefix: 'fotos/', limit: 1000 });
  return blobs.map(b => b.pathname.slice(6, -4)).filter(esId);
}

export async function servirFoto(id, cache) {
  const r = await get(ruta(id), { access: 'private' });
  if (!r || r.statusCode !== 200) return json({ error: 'No existe' }, 404);
  return new Response(r.stream, { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': cache, 'X-Content-Type-Options': 'nosniff' } });
}

export function claveCorrecta(request) {
  const real = process.env.CLAVE_ADMIN || '';
  if (real.length < 10) return null;                       // falta configurarla o es muy corta
  const h = s => createHash('sha256').update(s).digest();
  let dada = '';
  try { dada = decodeURIComponent(request.headers.get('x-clave') || '') } catch {}
  return timingSafeEqual(h(dada), h(real));
}

// Freno sencillo contra abusos. En la oficina muchos comparten la misma IP, por eso es amplio.
const visto = new Map();
export function demasiado(quien, max, minutos) {
  const ahora = Date.now(), previas = (visto.get(quien) || []).filter(t => ahora - t < minutos * 6e4);
  if (visto.size > 5000) visto.clear();
  previas.push(ahora); visto.set(quien, previas);
  return previas.length > max;
}
export const ip = request => (request.headers.get('x-forwarded-for') || 'x').split(',')[0].trim();
