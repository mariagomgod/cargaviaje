// Servicios externos SIMULADOS (Geoapify y Open-Meteo) para probar sin gastar créditos ni salir a internet.
// Se usa desde las pruebas del servidor y desde las del navegador. Se puede controlar con peticiones a /__control (ver abajo).
import http from 'node:http';

export function estadoInicial() {
  return {
    dist: 340000, tiempo: 13600, o: [40.0, -4.0], d: [40.0, 0.0], sug: [], geom: null, o_cc: 'es', d_cc: 'es', ferry: null,
    fallos: {},          // { geocode: 500, autocomplete: 429, routing: 401, forecast: 500 } → responder con ese estado HTTP
    demoraMs: {},        // { routing: 300 } → tardar en contestar
    sinResultados: false // geocode sin resultados
  };
}

export function crearSimulado() {
  let e = estadoInicial();
  const urls = [];
  const servidor = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const q = u.searchParams;
    const json = (obj, status = 200) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };

    // --- control (solo para las pruebas) ---
    if (u.pathname === '/__control' && req.method === 'POST') {
      let b = ''; req.on('data', (t) => (b += t)); req.on('end', () => { const c = JSON.parse(b || '{}'); e = c.reiniciar ? { ...estadoInicial(), ...c.estado } : { ...e, ...c.estado }; if (c.reiniciar) urls.length = 0; json({ ok: true }); });
      return;
    }
    if (u.pathname === '/__urls') return json({ urls });
    urls.push(req.url);

    const servir = () => {
      const quien = u.pathname === '/v1/geocode/search' ? 'geocode' : u.pathname === '/v1/geocode/autocomplete' ? 'autocomplete' : u.pathname === '/v1/routing' ? 'routing' : u.pathname === '/v1/forecast' ? 'forecast' : '';
      if (e.fallos[quien]) { res.writeHead(e.fallos[quien], { 'content-type': 'application/json' }); res.end('{"message":"simulado"}'); return; }
      if (quien === 'geocode') {
        const txt = q.get('text').toLowerCase();
        if (e.sinResultados || txt.includes('zzzz')) return json({ results: [] });
        const esOrigen = txt.includes('madrid') || txt.includes('origen');
        const [lat, lon] = esOrigen ? e.o : e.d;
        const cc = esOrigen ? e.o_cc : e.d_cc;
        const r = { lat, lon, formatted: q.get('text') + (cc === 'es' ? ', España' : ', Portugal'), country_code: cc };
        return json({ results: [r] });
      }
      if (quien === 'autocomplete') return json({ results: e.sug });
      if (quien === 'routing') {
        const pts = q.get('waypoints').split('|').map((x) => x.split(',').map(Number));
        const a = pts[0], b = pts[pts.length - 1];
        const coords = e.geom && pts.length === 2 ? e.geom : Array.from({ length: 401 }, (_, i) => [a[1] + (b[1] - a[1]) * i / 400, a[0] + (b[0] - a[0]) * i / 400]); // GeoJSON: [lon, lat]
        const extra = pts.length === 3 ? 500 : 0;
        const props = { distance: e.dist + extra, time: e.tiempo + extra / 4 };
        if (pts.length === 2 && e.ferry === 'props') props.ferry = true;
        if (pts.length === 2 && e.ferry === 'paso') props.legs = [{ steps: [{ ferry: true }] }];
        if (pts.length === 2 && e.ferry === 'tipo') props.legs = [{ steps: [{ instruction: { type: 'FerryEnter' } }] }];
        return json({ features: [{ geometry: { type: 'MultiLineString', coordinates: [coords] }, properties: props }] });
      }
      if (quien === 'forecast') {
        const n = q.get('latitude').split(',').length, ahora = Math.floor(Date.now() / 1000 / 3600) * 3600;
        const horas = Array.from({ length: 24 * 18 }, (_, i) => ahora - 86400 + 3600 * i);
        const uno = { hourly: { time: horas, temperature_2m: horas.map(() => 7.0), precipitation_probability: horas.map(() => 20) } };
        return json(n === 1 ? uno : Array.from({ length: n }, () => uno));
      }
      res.writeHead(404); res.end();
    };
    const quien = u.pathname.split('/').pop();
    const demora = e.demoraMs[{ search: 'geocode', autocomplete: 'autocomplete', routing: 'routing', forecast: 'forecast' }[quien]] || 0;
    demora ? setTimeout(servir, demora) : servir();
  });
  return {
    servidor, urls,
    get estado() { return e; },
    poner(c) { e = { ...e, ...c }; },
    reiniciar(c = {}) { e = { ...estadoInicial(), ...c }; urls.length = 0; },
    cuantas(trozo) { return urls.filter((x) => x.includes(trozo)).length; },
    escuchar(puerto = 0) { return new Promise((r) => servidor.listen(puerto, '127.0.0.1', () => r(servidor.address().port))); },
    cerrar() { return new Promise((r) => { servidor.closeAllConnections?.(); servidor.close(r); }); }
  };
}

// Uso desde la línea de comandos (pruebas del navegador): node simulado.js <puerto>
if (process.argv[1] && process.argv[1].endsWith('simulado.js') && process.argv[2]) {
  const s = crearSimulado();
  s.escuchar(Number(process.argv[2])).then((p) => console.log('simulado en ' + p));
}
