import { esId, json, leerIndice, servirFoto } from './_comun.js';

// Entrega una foto solo si está aprobada
export async function GET(request) {
  const id = new URL(request.url, 'http://x').searchParams.get('id');
  if (!esId(id)) return json({ error: 'No existe' }, 404);
  try {
    const { fotos } = await leerIndice();
    if (!fotos.some(f => f.id === id)) return json({ error: 'No existe' }, 404);
    return await servirFoto(id, 'public, max-age=600, s-maxage=600');
  } catch (e) {
    console.error(e);
    return json({ error: 'No disponible' }, 503);
  }
}
