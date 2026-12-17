// =====================================================================
//  Worker de canciones de Newgrounds para Formas 2D Flipantes
//  Uso: https://TU-WORKER.workers.dev/?id=482872  ->  devuelve el MP3
// =====================================================================

// Webs que pueden usar este Worker. Añade aquí tu dominio propio si tienes uno.
const ALLOWED = [
  'https://formasflipantes2d.pages.dev',
];

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin') || '';
    const cors = {
      'Access-Control-Allow-Origin': ALLOWED.includes(origin) ? origin : ALLOWED[0],
      'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
      'Access-Control-Allow-Headers': 'Range',
      'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges',
      'Vary': 'Origin',
    };
    if (request.method === 'OPTIONS') return new Response(null, { headers: cors });

    const id = url.searchParams.get('id') || '';
    if (!/^\d{1,9}$/.test(id)) return new Response('Falta un id válido (?id=123456)', { status: 400, headers: cors });

    // Solo tu web puede usar el Worker (el reproductor de audio envía la web de origen)
    const ref = request.headers.get('Referer') || origin;
    if (ref && !ALLOWED.some(a => ref.startsWith(a))) {
      return new Response('Este Worker solo funciona desde Formas 2D Flipantes', { status: 403, headers: cors });
    }

    // 1) Buscar en la página de la canción la dirección real del MP3
    let mp3 = null;
    const cache = caches.default;
    const key = new Request('https://cache.formas2d/ng/' + id);
    try {
      const hit = await cache.match(key);
      if (hit) mp3 = hit.headers.get('x-mp3');
    } catch (e) {}

    if (!mp3) {
      const page = await fetch('https://www.newgrounds.com/audio/listen/' + id, {
        headers: { 'User-Agent': 'Mozilla/5.0 (Formas2DFlipantes)' },
      });
      if (!page.ok) return new Response('No encuentro esa canción en Newgrounds', { status: 404, headers: cors });
      const html = await page.text();
      // En la página la dirección aparece así: https:\/\/audio.ngfiles.com\/482000\/482872_Nombre.mp3?f123
      const m = html.match(/https?:\\?\/\\?\/audio\.ngfiles\.com\\?\/[^"'\s<>]+?\.mp3/);
      if (!m) return new Response('Esta canción no tiene un MP3 público', { status: 404, headers: cors });
      mp3 = m[0].replace(/\\\//g, '/');
      try {
        ctx.waitUntil(cache.put(key, new Response('ok', {
          headers: { 'x-mp3': mp3, 'Cache-Control': 'max-age=86400' },
        })));
      } catch (e) {}
    }

    // 2) Pasar el audio al juego (con Range, para que el navegador pueda ir cargándolo)
    const headers = { 'User-Agent': 'Mozilla/5.0 (Formas2DFlipantes)', 'Referer': 'https://www.newgrounds.com/' };
    const range = request.headers.get('Range');
    if (range) headers['Range'] = range;
    const audio = await fetch(mp3, { headers, cf: { cacheEverything: true, cacheTtl: 86400 } });
    if (!audio.ok && audio.status !== 206) {
      return new Response('Newgrounds no ha devuelto el audio', { status: 502, headers: cors });
    }

    const out = new Headers(cors);
    for (const h of ['Content-Type', 'Content-Length', 'Content-Range', 'Accept-Ranges']) {
      const v = audio.headers.get(h);
      if (v) out.set(h, v);
    }
    if (!out.get('Content-Type') || !out.get('Content-Type').startsWith('audio')) out.set('Content-Type', 'audio/mpeg');
    out.set('Cache-Control', 'public, max-age=86400');
    return new Response(request.method === 'HEAD' ? null : audio.body, { status: audio.status, headers: out });
  },
};
