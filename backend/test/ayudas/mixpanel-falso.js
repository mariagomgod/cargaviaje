// Un «Mixpanel de mentira» para las pruebas: recibe lo mismo que recibiría api-eu.mixpanel.com/track y lo guarda para poder mirarlo.
// Contesta como Mixpanel con verbose=1: {"status":1,"error":null} (o {"status":0,"error":"…"} si se le pide fallar). No sale a internet.
import http from 'node:http';

export async function crearMixpanelFalso() {
  const eventos = [], peticiones = [];
  let modo = 'ok'; // 'ok' · 'error500' (contesta 500) · 'rechaza' (contesta 200 con status 0)
  const servidor = http.createServer((req, res) => {
    const trozos = [];
    req.on('data', (t) => trozos.push(t));
    req.on('end', () => {
      const cuerpo = Buffer.concat(trozos).toString('utf8');
      let lote = null; try { lote = JSON.parse(cuerpo); } catch { /* no es JSON */ }
      peticiones.push({ metodo: req.method, url: req.url, cabeceras: req.headers, cuerpo, lote });
      const responder = (estado, js) => { res.writeHead(estado, { 'content-type': 'application/json' }); res.end(JSON.stringify(js)); };
      if (req.method !== 'POST' || !req.url.startsWith('/track') || !Array.isArray(lote)) return responder(400, { status: 0, error: 'petición no válida' });
      if (modo === 'error500') return responder(500, { status: 0, error: 'error interno' });
      if (modo === 'rechaza') return responder(200, { status: 0, error: 'token no válido' });
      eventos.push(...lote);
      responder(200, { status: 1, error: null });
    });
  });
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
  return {
    url: 'http://127.0.0.1:' + servidor.address().port,
    eventos, peticiones,
    modo: (m) => { modo = m; },
    vaciar: () => { eventos.length = 0; peticiones.length = 0; },
    cerrar: () => new Promise((r) => { servidor.closeAllConnections?.(); servidor.close(r); })
  };
}
