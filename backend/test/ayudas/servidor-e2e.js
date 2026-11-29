// Servidor para las pruebas con navegador: la aplicación entera (servidor Node + la página de frontend/dist)
// con Geoapify y Open-Meteo SIMULADOS. No gasta créditos ni sale a internet.
//
//   node servidor-e2e.js [--listado=sintetico|muchos|real|<ruta>] [--sin-clave-google] [--clave-google=<clave de prueba>] [--frontend=<carpeta>] [--db=<archivo>] [--csv=<archivo>] [--mixpanel] [--pregunta-ya]
//   --pregunta-ya  (con --mixpanel) ANALITICA_PREGUNTA_YA=1: la pregunta de disponibilidad sale nada más elegir cargador
//   --mixpanel  enciende la analítica apuntando a un Mixpanel de MENTIRA (no sale a internet): los eventos se pueden leer en GET /mixpanel del puerto «control»
//
// Escribe una línea de JSON con los puertos cuando está listo: {"app":…, "sim":…, "control":…}
//   · app      la aplicación (la página y /api)
//   · sim      los servicios simulados (POST /__control para cambiar lo que contestan, GET /__urls para ver qué se les ha pedido)
//   · control  POST /reiniciar {estado}: deja los servicios simulados como se pide y arranca otra vez la aplicación sin nada guardado
//              (los usuarios y sus sesiones se conservan entre reinicios, en un archivo temporal o en --db; con {limpiarUsuarios: true} se borran todos)
//              GET  /mixpanel → {eventos, peticiones}: lo que habría recibido Mixpanel (antes se vacía la cola de envío) · POST /mixpanel/vaciar · POST /mixpanel/modo {modo: ok|error500|rechaza}
//              POST /valoracion/vencer: hace que ya toque la pregunta «¿El cargador estaba disponible…?» de todas las personas (salta la espera de 1 h tras la llegada)
//              POST /usuario {email?, nombre?, apellidos?, marca, modelo, anio}: crea una persona y devuelve {cookie: valor de la sesión} (atajo para no pasar por el registro en cada prueba)
import http from 'node:http';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { crearSimulado } from './simulado.js';
import { crearMixpanelFalso } from './mixpanel-falso.js';
import { escribirListado, CARGS, lonDe } from './datos.js';
import { crearApp } from '../../src/app.js';
import { cargarConfig } from '../../src/config.js';

const aqui = dirname(fileURLToPath(import.meta.url));
const args = Object.fromEntries(process.argv.slice(2).map((a) => { const m = /^--([^=]+)(?:=(.*))?$/.exec(a); return [m[1], m[2] === undefined ? true : m[2]]; }));
const FALSA = 'AIza' + 'T'.repeat(35); // clave de Google de mentira: el mapa que se usa en las pruebas es un simulacro

const sim = crearSimulado();
const puertoSim = await sim.escuchar();
const mixpanel = args.mixpanel ? await crearMixpanelFalso() : null;

let listado;
if (args.listado === 'real') listado = resolve(aqui, '../../data/cargadores.json');
else if (args.listado && args.listado !== 'sintetico' && args.listado !== 'muchos') listado = resolve(args.listado);
else if (args.listado === 'muchos') {
  // un cargador cada 8 km: salen más de 9 paradas con una autonomía corta
  const muchos = [];
  for (let km = 8, i = 0; km < 337; km += 8, i++) muchos.push([Math.round((40.001 + i * 0.0001) * 1e5) / 1e5, Math.round(lonDe(km) * 1e5) / 1e5, 'Cargador km ' + km, 'Operador ' + km, 'Madrid', 1, { CCS: 50.0 }]);
  listado = escribirListado(muchos, 'muchos.json');
} else listado = escribirListado(CARGS);

const entorno = {
  PORT: '0', GEOAPIFY_API_KEY: 'GEOAPIFY-DE-PRUEBA', GEOAPIFY_URL: 'http://127.0.0.1:' + puertoSim, OPENMETEO_URL: 'http://127.0.0.1:' + puertoSim,
  CARGADORES_PATH: listado, LOG: '0', ESPERA_MS: '8000', LIMITE_PETICIONES_MIN: '1000000',
  DB_PATH: typeof args.db === 'string' ? resolve(args.db) : resolve(mkdtempSync(resolve(tmpdir(), 'cv-e2e-')), 'e2e.db'), REGISTROS_HORA_IP: '1000000', LOGIN_FALLOS_CUENTA: '1000000', LOGIN_FALLOS_IP: '1000000'
};
if (typeof args.csv === 'string') entorno.VEHICULOS_CSV = resolve(args.csv);
if (mixpanel) Object.assign(entorno, { MIXPANEL_TOKEN: 'TOKENDEPRUEBA1234567890', MIXPANEL_URL: mixpanel.url, ANALITICA_ENTORNO: 'pruebas', ANALITICA_LOTE_MS: '50' }); // el token es de mentira
if (mixpanel && args['pregunta-ya']) entorno.ANALITICA_PREGUNTA_YA = '1';
if (!args['sin-clave-google']) entorno.GOOGLE_MAPS_API_KEY = typeof args['clave-google'] === 'string' ? args['clave-google'] : FALSA;
if (args.frontend) entorno.FRONTEND_DIST = resolve(args.frontend);

let app = null, puertoApp = 0;
async function arrancar() {
  app = crearApp(cargarConfig(entorno, '/no/existe/.env'));
  await new Promise((r) => app.servidor.listen(puertoApp, '127.0.0.1', r));
  puertoApp = app.servidor.address().port;
}
async function parar() {
  if (!app) return;
  const s = app.servidor, an = app.analitica; app = null;
  await an.cerrar(); // lo que estaba por enviar se manda antes de apagar
  await new Promise((r) => { s.closeAllConnections?.(); s.close(r); });
}

const control = http.createServer((req, res) => {
  let b = '';
  req.on('data', (t) => (b += t));
  req.on('end', async () => {
    try {
      const json = (x) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(x)); };
      if (req.method === 'GET' && req.url === '/mixpanel') {
        if (app) await app.analitica.vaciar();
        json({ activo: !!mixpanel, eventos: mixpanel ? mixpanel.eventos : [], peticiones: mixpanel ? mixpanel.peticiones.map((p) => ({ url: p.url, tipo: p.cabeceras['content-type'] })) : [] });
      } else if (req.method === 'POST' && req.url === '/mixpanel/vaciar') {
        if (app) await app.analitica.vaciar();
        if (mixpanel) mixpanel.vaciar();
        json({ ok: true });
      } else if (req.method === 'POST' && req.url === '/mixpanel/modo') {
        if (mixpanel) mixpanel.modo(JSON.parse(b).modo);
        json({ ok: true });
      } else if (req.method === 'POST' && req.url === '/valoracion/vencer') {
        app.db.prepare('UPDATE valoraciones SET preguntar_desde = creada_en - 1000 WHERE respondida_en IS NULL').run(); // toca ya, y la más reciente primero
        json({ ok: true });
      } else if (req.method === 'POST' && req.url === '/reiniciar') {
        const c = b ? JSON.parse(b) : {};
        sim.reiniciar(c.estado || {});
        await parar(); await arrancar();
        if (c.limpiarUsuarios) app.db.exec('DELETE FROM usuarios');
        res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"ok":true}');
      } else if (req.method === 'POST' && req.url === '/usuario') {
        const c = b ? JSON.parse(b) : {};
        app.db.prepare('DELETE FROM usuarios WHERE email = ?').run((c.email || 'prueba@correo.test').toLowerCase()); // la misma persona otra vez: se sustituye
        const id = app.usuarios.crear({ email: c.email || 'prueba@correo.test', nombre: c.nombre || 'Ana', apellidos: c.apellidos || 'Prueba', claveHash: 'no-se-usa', marca: c.marca || 'Tesla', modelo: c.modelo || 'Model 3', anio: c.anio || 2022, autonomia: c.autonomia ?? null, enchufe: c.enchufe ?? null }); // sin autonomia/enchufe = cuenta anterior a la versión 26
        res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ cookie: app.sesiones.crear(id) }));
      } else { res.writeHead(404); res.end(); }
    } catch (e) { res.writeHead(500); res.end(String(e && e.stack || e)); }
  });
});
await arrancar();
const puertoControl = await new Promise((r) => control.listen(0, '127.0.0.1', () => r(control.address().port)));
console.log(JSON.stringify({ app: puertoApp, sim: puertoSim, control: puertoControl }));
process.on('SIGTERM', () => process.exit(0));
