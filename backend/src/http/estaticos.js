// Sirve la página (frontend/dist) desde el mismo servidor, para que el navegador y la API estén en el mismo sitio.
import { createReadStream, statSync, existsSync } from 'node:fs';
import { join, normalize, extname, sep } from 'node:path';

const TIPOS = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.map': 'application/json', '.txt': 'text/plain; charset=utf-8', '.woff2': 'font/woff2'
};

export function crearEstaticos(raiz) {
  const hay = () => existsSync(join(raiz, 'index.html'));
  function enviar(res, ruta, extra = {}) {
    const st = statSync(ruta);
    res.writeHead(200, { 'content-type': TIPOS[extname(ruta).toLowerCase()] || 'application/octet-stream', 'content-length': st.size, ...extra });
    createReadStream(ruta).pipe(res);
  }
  return function servir(req, res, ruta) {
    if (!hay()) {
      res.writeHead(503, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('Falta el frontend. Ejecuta «npm run build» en la carpeta frontend y vuelve a arrancar.');
      return;
    }
    let rel;
    try { rel = normalize(decodeURIComponent(ruta)).replace(/^[/\\]+/, ''); } catch { rel = ''; }
    const archivo = join(raiz, rel);
    if (archivo !== raiz && !archivo.startsWith(raiz + sep)) { res.writeHead(403); res.end(); return; } // no salir de la carpeta
    let ok = false;
    try { ok = statSync(archivo).isFile(); } catch { /* no existe */ }
    if (ok) return enviar(res, archivo, { 'cache-control': /\.(js|css)$/.test(archivo) && /-[A-Z0-9]{8}\./.test(archivo) ? 'public, max-age=31536000, immutable' : 'no-cache' });
    if (extname(rel)) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }); res.end('No encontrado'); return; }
    enviar(res, join(raiz, 'index.html'), { 'cache-control': 'no-cache' }); // cualquier otra ruta: la página
  };
}
