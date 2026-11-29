// Crea el servidor HTTP de Cargaviaje (sin arrancarlo): así se puede probar entero.
import http from 'node:http';
import { cargarConfig } from './config.js';
import { cargarCargadores } from './servicios/cargadores.js';
import { crearGeoapify } from './servicios/geoapify.js';
import { crearOpenMeteo } from './servicios/openmeteo.js';
import { CacheRutas } from './servicios/cacheRutas.js';
import { crearServicioViaje } from './dominio/viaje.js';
import { crearApi, errorParaRespuesta } from './rutas/api.js';
import { crearEstaticos } from './http/estaticos.js';
import { crearLimite, ipDe } from './http/limite.js';
import { crearLimiteAcceso } from './http/limiteAcceso.js';
import { leerCookie } from './http/cookies.js';
import { Respuesta } from './http/respuesta.js';
import { ErrorApp } from './dominio/errores.js';
import { abrirBaseDeDatos } from './servicios/baseDatos.js';
import { sincronizarVehiculos } from './servicios/vehiculosCsv.js';
import { crearVehiculos } from './servicios/vehiculos.js';
import { crearUsuarios } from './servicios/usuarios.js';
import { crearSesiones } from './servicios/sesiones.js';
import { crearAcceso, RUTAS_PUBLICAS } from './rutas/acceso.js';
import { crearAnalitica } from './servicios/analitica.js';
import { crearAnaliticaUsuarios } from './servicios/analiticaUsuarios.js';
import { crearValoraciones } from './servicios/valoraciones.js';
import { crearRutasAnalitica } from './rutas/analitica.js';

const MAX_CUERPO = 64 * 1024;

function leerCuerpo(req) {
  return new Promise((resolver, rechazar) => {
    let n = 0; const trozos = [];
    req.on('data', (t) => {
      n += t.length;
      if (n > MAX_CUERPO) { rechazar(new ErrorApp('La petición es demasiado grande.', { status: 413, codigo: 'grande' })); req.destroy(); return; }
      trozos.push(t);
    });
    req.on('end', () => {
      if (!n) return resolver(undefined);
      try { resolver(JSON.parse(Buffer.concat(trozos).toString('utf8'))); } catch { rechazar(new ErrorApp('La petición no es un JSON válido.', { codigo: 'json' })); }
    });
    req.on('error', rechazar);
  });
}

export function crearApp(config = cargarConfig(), { fetchFn = fetch } = {}) {
  const registro = (m) => { if (config.registro) console.log(new Date().toISOString() + ' ' + m); };
  const aviso = (m) => console.warn(new Date().toISOString() + ' AVISO ' + m);
  const cargadores = cargarCargadores(config.rutaCargadores);
  const geoapify = crearGeoapify({ clave: config.claveGeoapify, url: config.urlGeoapify, esperaMs: config.esperaMs, fetchFn, aviso });
  const openMeteo = crearOpenMeteo({ url: config.urlOpenMeteo, esperaMs: config.esperaMs, fetchFn });
  const cacheRutas = new CacheRutas(config.cacheRutas);
  const servicioViaje = crearServicioViaje({ geoapify, openMeteo, cargadores, cacheRutas });
  // Usuarios, sesiones y vehículos viven en un único archivo SQLite. El CSV de vehículos se vuelve a cargar solo si ha cambiado.
  const db = abrirBaseDeDatos(config.rutaBaseDatos);
  sincronizarVehiculos(db, config.rutaVehiculos, { aviso });
  const vehiculos = crearVehiculos(db);
  const usuarios = crearUsuarios(db);
  const sesiones = crearSesiones(db, { dias: config.sesionDias });
  const limiteAcceso = crearLimiteAcceso({ ...config.acceso, ventanaMs: config.acceso.ventanaMin * 60000 });
  const esHttps = (req) => Boolean(req.socket.encrypted) || (config.confiarEnProxy && String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https');
  // Analítica de producto (Mixpanel): apagada si no hay MIXPANEL_TOKEN. Los eventos los manda el servidor; a Mixpanel no llega ningún dato personal.
  const analitica = crearAnalitica({ config, aviso });
  const idsAnaliticos = crearAnaliticaUsuarios(db);
  const valoraciones = crearValoraciones(db, { preguntarYa: config.analitica.preguntaYa });
  const { rutas: rutasAnalitica, seguimiento } = crearRutasAnalitica({ analitica, ids: idsAnaliticos, valoraciones, cargadores, vehiculos, aviso, modoPrueba: config.analitica.preguntaYa });
  const api = { ...crearApi({ config, cargadores, servicioViaje }), ...crearAcceso({ config, usuarios, sesiones, vehiculos, limiteAcceso, esHttps, seguimiento }), ...rutasAnalitica };
  const estaticos = crearEstaticos(config.rutaFrontend);
  const limite = crearLimite({ porMinuto: config.limitePorMinuto, confiarEnProxy: config.confiarEnProxy });
  sesiones.limpiar();
  const reloj = setInterval(() => { try { sesiones.limpiar(); valoraciones.limpiar(); } catch (e) { aviso('No he podido limpiar las sesiones caducadas: ' + e.message); } }, 3600000);
  reloj.unref();

  // Una petición que cambia algo (POST, DELETE) solo vale si viene de esta misma página: así otra web no puede actuar con tu sesión.
  function origenPropio(req) {
    const o = req.headers.origin; if (!o) return true;
    try {
      const h = new URL(o).host;
      return h === req.headers.host || (config.confiarEnProxy && h === String(req.headers['x-forwarded-host'] || '').split(',')[0].trim()) || (config.origenCors !== '' && o === config.origenCors);
    } catch { return false; }
  }

  const cabecerasComunes = { 'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin', 'x-frame-options': 'DENY' };
  function json(res, status, cuerpo, extra = {}) {
    const txt = JSON.stringify(cuerpo);
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(txt), 'cache-control': 'no-store', ...cabecerasComunes, ...extra });
    res.end(txt);
  }

  const servidor = http.createServer(async (req, res) => {
    const t0 = Date.now();
    const url = new URL(req.url, 'http://localhost');
    let estado = 0;
    res.on('finish', () => { estado = res.statusCode; if (url.pathname.startsWith('/api/')) registro(req.method + ' ' + url.pathname + ' ' + estado + ' ' + (Date.now() - t0) + ' ms'); });
    for (const [k, v] of Object.entries(cabecerasComunes)) res.setHeader(k, v);
    try {
      if (!url.pathname.startsWith('/api/')) {
        if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { allow: 'GET, HEAD' }); res.end(); return; }
        return estaticos(req, res, url.pathname);
      }
      const cors = config.origenCors ? { 'access-control-allow-origin': config.origenCors, 'access-control-allow-credentials': 'true', vary: 'Origin' } : {};
      if (req.method === 'OPTIONS') {
        res.writeHead(204, { ...cors, 'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '600' });
        res.end(); return;
      }
      const l = limite(req);
      if (!l.ok) return json(res, 429, { error: { mensaje: 'Demasiadas peticiones seguidas. Espera un momento y vuelve a probar.', codigo: 'demasiadas' } }, { 'retry-after': String(l.esperaS), ...cors });
      const manejador = api[req.method + ' ' + url.pathname];
      if (!manejador) {
        const otroMetodo = Object.keys(api).some((k) => k.endsWith(' ' + url.pathname));
        return json(res, otroMetodo ? 405 : 404, { error: { mensaje: otroMetodo ? 'Método no permitido.' : 'No existe esa dirección de la API.', codigo: otroMetodo ? 'metodo' : 'no-existe' } }, cors);
      }
      const cambia = req.method !== 'GET' && req.method !== 'HEAD';
      if (cambia && !origenPropio(req)) return json(res, 403, { error: { mensaje: 'Petición rechazada: no viene de esta página.', codigo: 'origen' } }, cors);
      const ip = ipDe(req, config.confiarEnProxy);
      const usuario = sesiones.usuarioDe(leerCookie(req));
      if (!usuario && !RUTAS_PUBLICAS.has(req.method + ' ' + url.pathname)) return json(res, 401, { error: { mensaje: 'Inicia sesión para usar la aplicación.', codigo: 'sin-sesion' } }, cors);
      if (req.method === 'POST' && !/^application\/json\b/i.test(String(req.headers['content-type'] || ''))) return json(res, 415, { error: { mensaje: 'La petición tiene que ser JSON.', codigo: 'tipo' } }, cors);
      const cuerpo = req.method === 'POST' ? await leerCuerpo(req) : undefined;
      const r = await manejador({ query: url.searchParams, cuerpo, req, ip, usuario });
      return r instanceof Respuesta ? json(res, r.status, r.cuerpo, { ...r.cabeceras, ...cors }) : json(res, 200, r, cors);
    } catch (e) {
      const { status, cuerpo } = errorParaRespuesta(e, aviso);
      if (!res.headersSent) json(res, status, cuerpo, config.origenCors ? { 'access-control-allow-origin': config.origenCors, 'access-control-allow-credentials': 'true', vary: 'Origin' } : {});
      else res.end();
    }
  });
  servidor.requestTimeout = 60000;
  servidor.on('close', () => { clearInterval(reloj); analitica.cerrar().catch(() => {}).finally(() => { try { db.close(); } catch { /* ya cerrada */ } }); }); // antes de cerrar la base de datos, se mandan los eventos que quedaban
  return { servidor, config, cargadores, cacheRutas, db, usuarios, sesiones, vehiculos, analitica, valoraciones, idsAnaliticos };
}
