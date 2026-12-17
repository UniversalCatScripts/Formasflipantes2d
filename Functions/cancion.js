// =====================================================================
//  Formas 2D Flipantes — canciones de Newgrounds (Cloudflare Pages Function)
//  Va en la carpeta "functions" de tu repositorio. Se usa así:
//    https://formasflipantes2d.pages.dev/cancion?id=482872
//  Como funciona en tu propia web, el navegador no lo bloquea.
// =====================================================================
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36';

export async function onRequest({ request, waitUntil }) {
  const url = new URL(request.url);
  const id = url.searchParams.get('id') || '';
  if (!/^\d{1,9}$/.test(id)) return new Response('Falta un id válido: /cancion?id=123456', { status: 400 });

  // Solo tu web puede usarlo (si viene de otra, se rechaza)
  const ref = request.headers.get('Referer');
  if (ref && new URL(ref).host !== url.host) return new Response('No permitido', { status: 403 });

  const range = request.headers.get('Range');
  const cache = caches.default;
  const key = new Request(url.origin + '/__ng_mp3/' + id);

  // ¿Ya sabemos dónde está el MP3?
  let mp3 = null;
  try { const hit = await cache.match(key); if (hit) mp3 = await hit.text(); } catch (e) {}

  if (!mp3) {
    // 1) Enlace de descarga (canciones con descarga activada): suele redirigir al MP3
    try {
      const r = await fetch(`https://www.newgrounds.com/audio/download/${id}`, { redirect: 'manual', headers: { 'User-Agent': UA } });
      const loc = r.headers.get('Location');
      if (loc && /ngfiles\.com\/.+\.mp3/i.test(loc)) mp3 = new URL(loc, 'https://www.newgrounds.com').href;
    } catch (e) {}

    // 2) Si no, buscar la dirección del MP3 dentro de la página de la canción
    if (!mp3) {
      const page = await fetch(`https://www.newgrounds.com/audio/listen/${id}`, { headers: { 'User-Agent': UA, 'Accept': 'text/html' } });
      if (!page.ok) return new Response(`Newgrounds no encuentra la canción ${id} (error ${page.status})`, { status: 404 });
      const html = (await page.text()).replace(/\\\//g, '/');
      const m = html.match(/https?:\/\/audio\.ngfiles\.com\/[^"'\s<>\\]+?\.mp3/i);
      if (!m) return new Response('Esta canción no tiene un MP3 público en Newgrounds', { status: 404 });
      mp3 = m[0];
    }
    try { waitUntil(cache.put(key, new Response(mp3, { headers: { 'Cache-Control': 'max-age=604800' } }))); } catch (e) {}
  }

  // 3) Pasar el audio al juego
  const headers = { 'User-Agent': UA, 'Referer': 'https://www.newgrounds.com/' };
  if (range) headers['Range'] = range;
  const audio = await fetch(mp3, { headers, cf: { cacheEverything: true, cacheTtl: 604800 } });
  if (!audio.ok && audio.status !== 206) return new Response(`Newgrounds no ha devuelto el audio (error ${audio.status})`, { status: 502 });

  const out = new Headers();
  for (const h of ['Content-Length', 'Content-Range', 'Accept-Ranges']) { const v = audio.headers.get(h); if (v) out.set(h, v); }
  out.set('Content-Type', 'audio/mpeg');
  out.set('Cache-Control', 'public, max-age=604800');
  return new Response(request.method === 'HEAD' ? null : audio.body, { status: audio.status, headers: out });
}
