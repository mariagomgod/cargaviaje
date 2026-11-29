// Pruebas de la analítica con Mixpanel (con un Mixpanel de mentira: no sale a internet ni gasta nada).
// Lo que se comprueba: qué eventos salen y con qué propiedades, que no llega ningún dato personal, que la analítica nunca rompe la app,
// la pregunta «¿El cargador estaba disponible cuando llegaste?» y que las bases de datos de antes siguen funcionando.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { crearApp } from '../src/app.js';
import { cargarConfig } from '../src/config.js';
import { crearAnalitica, validarEventoDePagina, EVENTOS_DE_LA_PAGINA, VERSION_APP } from '../src/servicios/analitica.js';
import { crearAnaliticaUsuarios, idDeCargador } from '../src/servicios/analiticaUsuarios.js';
import { crearValoraciones } from '../src/servicios/valoraciones.js';
import { abrirBaseDeDatos } from '../src/servicios/baseDatos.js';
import { escribirListado } from './ayudas/datos.js';
import { crearMixpanelFalso } from './ayudas/mixpanel-falso.js';

const TOKEN = 'abcdef0123456789abcdef0123456789';
const listado = escribirListado();
const abiertos = [], falsos = [];
async function falso() { const f = await crearMixpanelFalso(); falsos.push(f); return f; }
async function arrancar(extra = {}, { mp = null, avisos = null } = {}) {
  const env = { DB_PATH: ':memory:', PORT: '0', CARGADORES_PATH: listado, LOG: '0', GEOAPIFY_API_KEY: 'GEO-SECRETA', ANALITICA_LOTE_MS: '20', ...(mp ? { MIXPANEL_TOKEN: TOKEN, MIXPANEL_URL: mp.url } : {}), ...extra };
  const app = crearApp(cargarConfig(env, '/no/existe/.env'));
  await new Promise((r) => app.servidor.listen(0, '127.0.0.1', r));
  const a = { base: 'http://127.0.0.1:' + app.servidor.address().port, app, cerrar: () => new Promise((r) => { app.servidor.closeAllConnections?.(); app.servidor.close(r); }) };
  abiertos.push(a);
  return a;
}
after(async () => { for (const a of abiertos) await a.cerrar().catch(() => {}); for (const f of falsos) await f.cerrar().catch(() => {}); });

const json = (base, ruta, metodo, cuerpo, cab = {}) => fetch(base + ruta, { method: metodo, headers: { ...(cuerpo !== undefined ? { 'content-type': 'application/json' } : {}), ...cab }, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo) });
const DATOS = { nombre: 'Lucía', apellidos: 'García López', email: 'lucia@correo.test', password: 'una-clave-larga-1', marca: 'Tesla', modelo: 'Model 3', anio: 2022, autonomia: 350 };
const galleta = (r) => r.headers.get('set-cookie').split(';')[0];
async function conSesion(a, extra = {}) {
  const d = { ...DATOS, ...extra };
  assert.equal((await json(a.base, '/api/registro', 'POST', d)).status, 201);
  const r = await json(a.base, '/api/sesion', 'POST', { email: d.email, password: d.password });
  assert.equal(r.status, 200);
  return galleta(r);
}
const evento = (a, cookie, nombre, propiedades) => json(a.base, '/api/eventos', 'POST', { evento: nombre, propiedades }, { cookie });
const nuevoId = () => 'id' + Math.random().toString(36).slice(2, 12).padEnd(10, 'x');
const BUSQUEDA = { autonomia_km: 300, bateria_inicial_pct: 100, enchufe: 'CCS', potencia_minima_kw: 0, origen_de_lista: true, destino_de_lista: false };
const nombres = (mp) => mp.eventos.map((e) => e.event);
const props = (mp, nombre, n = -1) => mp.eventos.filter((e) => e.event === nombre).at(n).properties;

// ---------- configuración ----------
test('sin MIXPANEL_TOKEN la analítica está apagada: la app funciona igual, no se manda nada y la página lo sabe', async () => {
  const mp = await falso();
  const a = await arrancar({ MIXPANEL_URL: mp.url });
  assert.equal(a.app.analitica.modo, 'apagada'); assert.equal(a.app.analitica.activa, false);
  assert.equal((await (await json(a.base, '/api/config', 'GET', undefined, { cookie: await conSesion(a) })).json()).analitica, false);
  const cookie = await conSesion(a, { email: 'otra@correo.test' });
  const r = await evento(a, cookie, 'route_search_started', { search_id: nuevoId(), ...BUSQUEDA });
  assert.equal(r.status, 200); assert.deepEqual(await r.json(), { ok: true, activa: false });
  assert.deepEqual(await (await json(a.base, '/api/valoraciones/pendiente', 'GET', undefined, { cookie })).json(), { pendiente: null });
  await a.app.analitica.vaciar();
  assert.equal(mp.peticiones.length, 0);
});

test('configuración: el token tiene que parecer un token, la región es eu/us/in (por defecto eu) y la dirección de envío sale de la región', () => {
  const c = (extra) => cargarConfig({ DB_PATH: ':memory:', ...extra }, '/no/existe/.env').analitica;
  assert.equal(c({}).activa, false);
  assert.equal(c({ MIXPANEL_TOKEN: TOKEN }).region, 'eu'); assert.equal(c({ MIXPANEL_TOKEN: TOKEN }).url, 'https://api-eu.mixpanel.com'); assert.equal(c({ MIXPANEL_TOKEN: TOKEN }).activa, true);
  assert.equal(c({ MIXPANEL_TOKEN: TOKEN, MIXPANEL_REGION: 'US' }).url, 'https://api.mixpanel.com');
  assert.equal(c({ MIXPANEL_TOKEN: TOKEN, MIXPANEL_REGION: 'in' }).url, 'https://api-in.mixpanel.com');
  assert.equal(c({ ANALITICA_CONSOLA: '1' }).activa, true);
  assert.equal(c({ MIXPANEL_TOKEN: TOKEN }).entorno, 'local');
  assert.throws(() => c({ MIXPANEL_TOKEN: 'con espacios y símbolos!' }), /MIXPANEL_TOKEN/);
  assert.throws(() => c({ MIXPANEL_TOKEN: 'corto' }), /MIXPANEL_TOKEN/);
  assert.throws(() => c({ MIXPANEL_TOKEN: TOKEN, MIXPANEL_REGION: 'asia' }), /MIXPANEL_REGION/);
  assert.throws(() => c({ ANALITICA_ENTORNO: 'Mi Entorno!' }), /ANALITICA_ENTORNO/);
});

// ---------- eventos del servidor: registro e inicio de sesión ----------
test('registro e inicio de sesión mandan user_registered y user_logged_in con el identificador al azar, el token y las propiedades comunes', async () => {
  const mp = await falso(); const a = await arrancar({ ANALITICA_ENTORNO: 'pruebas' }, { mp });
  await conSesion(a); await a.app.analitica.vaciar();
  assert.deepEqual(nombres(mp), ['user_registered', 'user_logged_in']);
  const [reg, ent] = mp.eventos;
  for (const e of mp.eventos) {
    const p = e.properties;
    assert.equal(p.token, TOKEN); assert.equal(p.entorno, 'pruebas'); assert.equal(p.app_version, VERSION_APP); assert.equal(p.origen_evento, 'servidor');
    assert.match(p.distinct_id, /^[0-9a-f-]{36}$/); assert.equal(p.$user_id, p.distinct_id);
    assert.match(p.$insert_id, /^[0-9a-f-]{36}$/); assert.ok(Math.abs(p.time - Date.now()) < 10000, 'time en milisegundos y reciente');
  }
  assert.notEqual(reg.properties.$insert_id, ent.properties.$insert_id);
  assert.equal(reg.properties.distinct_id, ent.properties.distinct_id, 'la misma persona, el mismo identificador');
  assert.equal(reg.properties.vehiculo_en_lista, true); assert.equal(reg.properties.vehiculo_marca, 'Tesla');
  assert.equal(typeof ent.properties.dias_desde_registro, 'number');
  const p = mp.peticiones[0];
  assert.equal(p.metodo, 'POST'); assert.match(p.url, /^\/track\?verbose=1$/); assert.equal(p.cabeceras['content-type'], 'application/json');
});

test('a Mixpanel no llega ningún dato personal: ni nombre, ni apellidos, ni correo, ni contraseña, ni el texto del coche escrito a mano, ni la dirección IP', async () => {
  const mp = await falso(); const a = await arrancar({}, { mp });
  const cookie = await conSesion(a, { marca: 'Marca Secreta Inventada', modelo: 'Modelo Inventado 9', anio: 1999 });
  await evento(a, cookie, 'route_search_started', { search_id: nuevoId(), ...BUSQUEDA });
  await a.app.analitica.vaciar();
  const todo = JSON.stringify(mp.peticiones.map((p) => p.cuerpo));
  for (const dato of ['Lucía', 'García', 'lucia@correo.test', 'correo.test', 'una-clave-larga-1', 'Marca Secreta', 'Modelo Inventado', 'password', '127.0.0.1', '"ip"', '$ip']) assert.ok(!todo.includes(dato), 'no debe salir «' + dato + '»');
  assert.equal(props(mp, 'user_registered').vehiculo_marca, 'otra'); assert.equal(props(mp, 'user_registered').vehiculo_en_lista, false);
  const id = props(mp, 'user_registered').distinct_id;
  assert.doesNotMatch(id, /^\d+$/, 'no es un número de usuario'); assert.ok(!id.includes('lucia'));
});

test('el identificador es distinto para cada persona, no depende del número de usuario y se conserva entre sesiones; sin sesión no hay eventos de la página', async () => {
  const mp = await falso(); const a = await arrancar({}, { mp });
  await conSesion(a); await conSesion(a, { email: 'otra@correo.test' });
  await json(a.base, '/api/sesion', 'POST', { email: DATOS.email, password: DATOS.password });
  await a.app.analitica.vaciar();
  const regs = mp.eventos.filter((e) => e.event === 'user_registered').map((e) => e.properties.distinct_id);
  assert.equal(new Set(regs).size, 2);
  const lucia = mp.eventos.filter((e) => e.event === 'user_logged_in' && e.properties.distinct_id === regs[0]);
  assert.equal(lucia.length, 2);
  assert.equal((await json(a.base, '/api/eventos', 'POST', { evento: 'route_search_started', propiedades: {} })).status, 401);
  assert.equal((await json(a.base, '/api/valoraciones/pendiente', 'GET')).status, 401);
});

test('un inicio de sesión fallido o un registro con datos mal escritos no mandan ningún evento', async () => {
  const mp = await falso(); const a = await arrancar({}, { mp });
  await json(a.base, '/api/registro', 'POST', { ...DATOS, email: 'sin-arroba' });
  await json(a.base, '/api/sesion', 'POST', { email: 'nadie@correo.test', password: 'una-clave-larga-1' });
  await a.app.analitica.vaciar();
  assert.equal(mp.eventos.length, 0);
});

// ---------- eventos de la página ----------
test('la página puede avisar de una búsqueda y se manda con el identificador de la persona (no el que diga la página) y el origen «pagina»', async () => {
  const mp = await falso(); const a = await arrancar({}, { mp }); const cookie = await conSesion(a);
  const sid = nuevoId();
  const r = await evento(a, cookie, 'route_search_started', { search_id: sid, ...BUSQUEDA });
  assert.equal(r.status, 200); assert.deepEqual(await r.json(), { ok: true });
  await a.app.analitica.vaciar();
  const p = props(mp, 'route_search_started');
  assert.equal(p.search_id, sid); assert.equal(p.autonomia_km, 300); assert.equal(p.origen_de_lista, true); assert.equal(p.origen_evento, 'pagina');
  assert.equal(p.distinct_id, props(mp, 'user_registered').distinct_id);
});

test('lo que no está en el plan se rechaza (400): eventos desconocidos, eventos del servidor, propiedades de más (aunque sean un correo), tipos mal y propiedades que faltan', async () => {
  const mp = await falso(); const a = await arrancar({}, { mp }); const cookie = await conSesion(a);
  const mal = async (nombre, p) => { const r = await evento(a, cookie, nombre, p); assert.equal(r.status, 400, nombre + ' ' + JSON.stringify(p)); assert.equal((await r.json()).error.codigo, 'evento-invalido'); };
  const ok = { search_id: nuevoId(), ...BUSQUEDA };
  await mal('evento_que_no_existe', ok);
  await mal('user_registered', {}); await mal('user_logged_in', {}); await mal('charger_availability_feedback', { route_id: nuevoId() });
  await mal('__proto__', ok); await mal('constructor', ok); await mal('toString', ok);
  await mal('route_search_started', { ...ok, email: 'lucia@correo.test' });
  await mal('route_search_started', { ...ok, distinct_id: 'otra-persona' });
  await mal('route_search_started', { ...ok, $user_id: 'otra-persona' }); await mal('route_search_started', { ...ok, token: 'otro' }); await mal('route_search_started', { ...ok, time: 1 });
  await mal('route_search_started', { ...ok, autonomia_km: '300' }); await mal('route_search_started', { ...ok, autonomia_km: 5 }); await mal('route_search_started', { ...ok, enchufe: 'Schuko' });
  await mal('route_search_started', { ...ok, search_id: 'corto' }); await mal('route_search_started', { ...ok, search_id: 'con espacios y <script>' });
  await mal('route_search_started', { ...ok, origen_de_lista: 'sí' });
  const sinUno = { ...ok }; delete sinUno.destino_de_lista; await mal('route_search_started', sinUno);
  await mal('route_search_started', null); await mal('route_search_started', []); await mal('route_search_started', 'texto');
  assert.equal((await json(a.base, '/api/eventos', 'POST', null, { cookie })).status, 400);
  assert.equal((await json(a.base, '/api/eventos', 'POST', { propiedades: ok }, { cookie })).status, 400);
  assert.equal((await json(a.base, '/api/eventos', 'POST', { evento: { a: 1 }, propiedades: ok }, { cookie })).status, 400);
  await a.app.analitica.vaciar();
  assert.equal(mp.eventos.filter((e) => e.event !== 'user_registered' && e.event !== 'user_logged_in').length, 0, 'nada de lo rechazado se manda');
});

test('las direcciones de la analítica exigen JSON (415) y que la petición venga de la misma página (403)', async () => {
  const mp = await falso(); const a = await arrancar({}, { mp }); const cookie = await conSesion(a);
  const r = await fetch(a.base + '/api/eventos', { method: 'POST', headers: { cookie, 'content-type': 'text/plain' }, body: '{}' });
  assert.equal(r.status, 415);
  const o = await json(a.base, '/api/eventos', 'POST', { evento: 'route_search_started', propiedades: {} }, { cookie, origin: 'https://otra-web.example' });
  assert.equal(o.status, 403);
});

test('charger_selected dice si el cargador se eligió en la PRIMERA ruta de la persona (para medir «primera ruta con un cargador elegido»)', async () => {
  const mp = await falso(); const a = await arrancar({}, { mp }); const cookie = await conSesion(a);
  const plan = (rid) => ({ search_id: nuevoId(), route_id: rid, distancia_km: 340.5, duracion_min: 210, paradas_propuestas: 2, plan_completo: true, cargadores_cercanos: 6 });
  const r1 = nuevoId(), r2 = nuevoId(), sinPlan = nuevoId();
  await evento(a, cookie, 'route_planned', plan(r1)); await evento(a, cookie, 'route_planned', plan(r2));
  for (const r of [r2, r1, sinPlan]) assert.equal((await evento(a, cookie, 'charger_selected', { search_id: nuevoId(), route_id: r, via: 'abrir_google_maps', cargadores: [1] })).status, 200);
  await a.app.analitica.vaciar();
  assert.deepEqual(mp.eventos.filter((e) => e.event === 'charger_selected').map((e) => e.properties.es_primera_ruta), [false, true, false]);
});

test('route_planned: cuenta las rutas de cada persona (primera, segunda…), calcula el tiempo desde la anterior y no cuenta dos veces la misma ruta', async () => {
  const mp = await falso(); const a = await arrancar({}, { mp }); const cookie = await conSesion(a);
  const plan = (rid) => ({ search_id: nuevoId(), route_id: rid, distancia_km: 340.5, duracion_min: 210, paradas_propuestas: 2, plan_completo: true, cargadores_cercanos: 6, tiempo_calculo_s: 1.2 });
  const r1 = nuevoId(), r2 = nuevoId();
  assert.equal((await evento(a, cookie, 'route_planned', plan(r1))).status, 200);
  assert.equal((await evento(a, cookie, 'route_planned', plan(r1))).status, 200); // la misma ruta otra vez: no cuenta
  assert.equal((await evento(a, cookie, 'route_planned', plan(r2))).status, 200);
  await a.app.analitica.vaciar();
  const lista = mp.eventos.filter((e) => e.event === 'route_planned').map((e) => e.properties);
  assert.equal(lista.length, 2);
  assert.equal(lista[0].ruta_numero, 1); assert.equal(lista[0].es_primera_ruta, true); assert.ok(!('dias_desde_ruta_anterior' in lista[0]));
  assert.equal(lista[1].ruta_numero, 2); assert.equal(lista[1].es_primera_ruta, false); assert.equal(typeof lista[1].dias_desde_ruta_anterior, 'number');
  assert.equal(lista[1].distancia_km, 340.5); assert.equal(lista[1].plan_completo, true);
  // otra persona empieza de cero
  const otra = await conSesion(a, { email: 'otra@correo.test' });
  await evento(a, otra, 'route_planned', plan(nuevoId())); await a.app.analitica.vaciar();
  assert.equal(props(mp, 'route_planned').ruta_numero, 1);
});

test('el tiempo desde la ruta anterior se calcula en días, con el reloj que se le pase', () => {
  const abierta = abrirBaseDeDatos(':memory:');
  let t = Date.UTC(2026, 10, 1, 10);
  abierta.exec("INSERT INTO usuarios (email, nombre, apellidos, clave_hash, vehiculo_marca, vehiculo_modelo, vehiculo_anio, creado_en) VALUES ('a@b.es','A','B','x','M','N',2020,'2026-11-01')");
  const ids = crearAnaliticaUsuarios(abierta, { ahora: () => t });
  assert.deepEqual(ids.anotarRuta(1, 'ruta-0001'), { duplicada: false, numero: 1, esPrimera: true, diasDesdeLaAnterior: null });
  t += 36 * 3600000; // un día y medio después
  assert.deepEqual(ids.anotarRuta(1, 'ruta-0002'), { duplicada: false, numero: 2, esPrimera: false, diasDesdeLaAnterior: 1.5 });
  assert.deepEqual(ids.anotarRuta(1, 'ruta-0002'), { duplicada: true });
  t += 90 * 86400000;
  assert.equal(ids.anotarRuta(1, 'ruta-0003').diasDesdeLaAnterior, 90);
  assert.equal(ids.idDe(1), ids.idDe(1)); assert.match(ids.idDe(1), /^[0-9a-f-]{36}$/);
});

test('charger_selected: la página manda los números de cargador y el servidor pone el identificador estable, el operador y la provincia (no se fía de lo que diga la página)', async () => {
  const mp = await falso(); const a = await arrancar({}, { mp }); const cookie = await conSesion(a);
  const lista = a.app.cargadores.lista;
  const base = { search_id: nuevoId(), route_id: nuevoId() };
  assert.equal((await evento(a, cookie, 'charger_selected', { ...base, via: 'cambio_de_parada', cargadores: [2, 4], cargador: 4, numero_parada: 2 })).status, 200);
  assert.equal((await evento(a, cookie, 'charger_selected', { ...base, via: 'abrir_google_maps', cargadores: [1, 3, 5] })).status, 200);
  await a.app.analitica.vaciar();
  const [cambio, llevar] = mp.eventos.filter((e) => e.event === 'charger_selected').map((e) => e.properties);
  assert.equal(cambio.charger_id, idDeCargador(lista[4])); assert.deepEqual(cambio.charger_ids, [idDeCargador(lista[2]), idDeCargador(lista[4])]);
  assert.equal(cambio.numero_cargadores_seleccionados, 2); assert.equal(cambio.via, 'cambio_de_parada'); assert.equal(cambio.numero_parada, 2);
  assert.equal(cambio.charger_operador, lista[4][3]); assert.equal(cambio.charger_provincia, lista[4][4]); assert.equal(cambio.charger_potencia_max_kw, 100);
  assert.equal(llevar.charger_id, idDeCargador(lista[1])); assert.equal(llevar.numero_cargadores_seleccionados, 3); assert.ok(!('cargadores' in llevar) && !('cargador' in llevar));
  assert.match(cambio.charger_id, /^[0-9a-f]{12}$/);
  assert.equal(cambio.search_id, base.search_id); assert.equal(cambio.route_id, base.route_id);
  // un cargador que no existe, listas vacías o enormes, y un «cambio de parada» sin decir cuál
  for (const mal of [{ via: 'compartir', cargadores: [999] }, { via: 'compartir', cargadores: [] }, { via: 'compartir', cargadores: Array(31).fill(1) }, { via: 'compartir', cargadores: [-1] }, { via: 'compartir', cargadores: [1.5] }, { via: 'cambio_de_parada', cargadores: [1] }, { via: 'otra', cargadores: [1] }, { via: 'compartir', cargadores: [1], cargador: 999 }])
    assert.equal((await evento(a, cookie, 'charger_selected', { ...base, ...mal })).status, 400, JSON.stringify(mal));
});

test('hay un tope de eventos por persona y hora (600): pasado el tope, 429, y no se manda más', async () => {
  const mp = await falso(); const a = await arrancar({ LIMITE_PETICIONES_MIN: '1000000' }, { mp }); const cookie = await conSesion(a);
  let ultimo = 0;
  for (let i = 0; i < 601; i++) { ultimo = (await evento(a, cookie, 'route_search_started', { search_id: nuevoId(), ...BUSQUEDA })).status; if (ultimo !== 200) break; }
  assert.equal(ultimo, 429);
  await a.app.analitica.vaciar();
  assert.equal(mp.eventos.filter((e) => e.event === 'route_search_started').length, 600);
  assert.ok(mp.peticiones.every((p) => p.lote.length <= 50), 'lotes de 50 como mucho');
});

// ---------- la analítica nunca rompe la app ----------
test('si Mixpanel falla (error 500, rechaza el token o no está), el registro, el inicio de sesión y la página siguen funcionando; se reintenta y luego se descarta, con un solo aviso', async () => {
  const mp = await falso(); mp.modo('error500');
  const avisos = []; const orig = console.warn; console.warn = (t) => avisos.push(String(t));
  try {
    const a = await arrancar({}, { mp }); const cookie = await conSesion(a);
    assert.equal((await evento(a, cookie, 'route_search_started', { search_id: nuevoId(), ...BUSQUEDA })).status, 200);
    for (let i = 0; i < 5; i++) await a.app.analitica.vaciar();
    assert.equal(a.app.analitica.estado().enviados, 0);
    assert.ok(mp.peticiones.length >= 1);
    mp.modo('rechaza'); await json(a.base, '/api/sesion', 'POST', { email: DATOS.email, password: DATOS.password }); await a.app.analitica.vaciar();
    assert.equal(a.app.analitica.estado().enviados, 0, 'status 0 de Mixpanel = no enviado');
    assert.equal(avisos.filter((t) => /Mixpanel/.test(t)).length, 1, 'un solo aviso por minuto, no uno por evento');
    assert.ok(!avisos.join('').includes(TOKEN), 'el token no sale en los avisos');
    mp.modo('ok'); mp.vaciar();
    await json(a.base, '/api/sesion', 'POST', { email: DATOS.email, password: DATOS.password }); await a.app.analitica.vaciar();
    assert.ok(nombres(mp).includes('user_logged_in'), 'cuando Mixpanel vuelve, vuelve a enviar');
  } finally { console.warn = orig; }
});

test('si no se puede ni conectar con Mixpanel, la app sigue igual', async () => {
  const a = await arrancar({ MIXPANEL_TOKEN: TOKEN, MIXPANEL_URL: 'http://127.0.0.1:1', ANALITICA_ESPERA_MS: '500' });
  const cookie = await conSesion(a);
  assert.equal((await json(a.base, '/api/sesion', 'GET', undefined, { cookie })).status, 200);
  assert.equal((await evento(a, cookie, 'route_search_started', { search_id: nuevoId(), ...BUSQUEDA })).status, 200);
  await a.app.analitica.vaciar();
});

test('al cerrar el servidor se mandan los eventos que estaban esperando', async () => {
  const mp = await falso(); const a = await arrancar({ ANALITICA_LOTE_MS: '60000' }, { mp });
  await conSesion(a);
  assert.equal(mp.eventos.length, 0, 'todavía esperando (el lote sale cada 60 s)');
  await a.cerrar(); await new Promise((r) => setTimeout(r, 200));
  assert.deepEqual(nombres(mp), ['user_registered', 'user_logged_in']);
});

test('los eventos se mandan en lotes de 50 como mucho y ninguno se pierde ni se repite', () => {
  return (async () => {
    const mp = await falso();
    const an = crearAnalitica({ config: { analitica: { token: TOKEN, url: mp.url, entorno: 'local', loteMs: 20, esperaMs: 2000, consola: false } } });
    for (let i = 0; i < 130; i++) an.registrar('route_search_started', 'persona-1', { n: i });
    await an.vaciar();
    assert.equal(mp.eventos.length, 130); assert.ok(mp.peticiones.every((p) => p.lote.length <= 50));
    assert.equal(new Set(mp.eventos.map((e) => e.properties.$insert_id)).size, 130);
    assert.deepEqual(an.estado(), { modo: 'mixpanel', pendientes: 0, enviados: 130, fallidos: 0, descartados: 0 });
  })();
});

test('las propiedades reservadas no se pueden cambiar desde fuera (token, identificador, hora)', async () => {
  const mp = await falso();
  const an = crearAnalitica({ config: { analitica: { token: TOKEN, url: mp.url, entorno: 'local', loteMs: 20, esperaMs: 2000, consola: false } } });
  an.registrar('x', 'persona-1', { token: 'robado', distinct_id: 'otro', $user_id: 'otro', time: 1, $insert_id: 'fijo', entorno: 'falso' });
  await an.vaciar();
  const p = mp.eventos[0].properties;
  assert.equal(p.token, TOKEN); assert.equal(p.distinct_id, 'persona-1'); assert.equal(p.$user_id, 'persona-1'); assert.notEqual(p.time, 1); assert.notEqual(p.$insert_id, 'fijo'); assert.equal(p.entorno, 'local');
});

test('modo consola: los eventos se escriben (sin token) y no se manda nada a ningún sitio', async () => {
  const lineas = [];
  const an = crearAnalitica({ config: { analitica: { token: '', url: 'http://127.0.0.1:1', entorno: 'local', loteMs: 20, esperaMs: 100, consola: true } }, salida: (t) => lineas.push(t) });
  assert.equal(an.modo, 'consola'); assert.equal(an.activa, true);
  an.registrar('user_registered', 'persona-1', { vehiculo_en_lista: true });
  assert.equal(lineas.length, 1); assert.match(lineas[0], /^ANALITICA user_registered \{.*"distinct_id":"persona-1"/); assert.equal(an.estado().pendientes, 0);
  const con = crearAnalitica({ config: { analitica: { token: TOKEN, url: 'http://127.0.0.1:1', entorno: 'local', loteMs: 60000, esperaMs: 100, consola: true } }, salida: (t) => lineas.push(t) });
  con.registrar('x', 'p'); assert.ok(!lineas.join('').includes(TOKEN), 'ni en modo consola sale el token');
});

// ---------- la pregunta «¿El cargador estaba disponible cuando llegaste?» ----------
const HORA = 3600000;
const programar = (a, cookie, extra = {}) => json(a.base, '/api/valoraciones', 'POST', { ruta_id: nuevoId(), busqueda_id: nuevoId(), cargador: 2, cargador_texto: 'Operador 143 · Madrid', llegada_prevista_ms: Date.now() - 3 * HORA, ...extra }, { cookie });
const pendiente = async (a, cookie) => (await (await json(a.base, '/api/valoraciones/pendiente', 'GET', undefined, { cookie })).json()).pendiente;
const responder = (a, cookie, ruta_id, respuesta) => json(a.base, '/api/valoraciones/respuesta', 'POST', { ruta_id, respuesta }, { cookie });

test('la pregunta sale cuando ha pasado una hora de la llegada prevista, una sola vez, y la respuesta se manda como charger_availability_feedback', async () => {
  const mp = await falso(); const a = await arrancar({}, { mp }); const cookie = await conSesion(a);
  const ruta = nuevoId(), busqueda = nuevoId();
  assert.equal((await programar(a, cookie, { ruta_id: nuevoId(), llegada_prevista_ms: Date.now() + 5 * HORA })).status, 200);
  assert.equal(await pendiente(a, cookie), null, 'todavía no toca');
  assert.equal((await programar(a, cookie, { ruta_id: nuevoId(), llegada_prevista_ms: Date.now() - 30 * 60000 })).status, 200);
  assert.equal(await pendiente(a, cookie), null, 'tiene que pasar una hora desde la llegada prevista');
  assert.equal((await programar(a, cookie, { ruta_id: ruta, busqueda_id: busqueda, llegada_prevista_ms: Date.now() - 3 * HORA })).status, 200);
  assert.deepEqual(await pendiente(a, cookie), { ruta_id: ruta, cargador_texto: 'Operador 143 · Madrid' });
  const r = await responder(a, cookie, ruta, 'si');
  assert.equal(r.status, 200);
  assert.equal(await pendiente(a, cookie), null, 'ya contestada: no vuelve a salir');
  assert.equal((await responder(a, cookie, ruta, 'no')).status, 404, 'no se puede contestar dos veces');
  await a.app.analitica.vaciar();
  const f = mp.eventos.filter((e) => e.event === 'charger_availability_feedback');
  assert.equal(f.length, 1);
  const p = f[0].properties, lista = a.app.cargadores.lista;
  assert.equal(p.respuesta, 'si'); assert.equal(p.disponible_pct, 100); assert.equal(p.no_disponible_pct, 0); assert.equal(p.route_id, ruta); assert.equal(p.search_id, busqueda); assert.equal(p.charger_id, idDeCargador(lista[2]));
  assert.equal(p.charger_operador, lista[2][3]); assert.equal(p.charger_provincia, lista[2][4]); assert.ok(p.horas_desde_llegada_prevista >= 2.9 && p.horas_desde_llegada_prevista <= 3.2);
  assert.equal(p.distinct_id, props(mp, 'user_registered').distinct_id); assert.equal(p.origen_evento, 'pagina');
});

test('«No» se manda como respuesta; «No hice el viaje» cierra la pregunta y no se manda nada a Mixpanel', async () => {
  const mp = await falso(); const a = await arrancar({}, { mp }); const cookie = await conSesion(a);
  const r1 = nuevoId(), r2 = nuevoId();
  await programar(a, cookie, { ruta_id: r1 }); assert.equal((await responder(a, cookie, r1, 'no')).status, 200);
  await programar(a, cookie, { ruta_id: r2 }); assert.equal((await responder(a, cookie, r2, 'no_fui')).status, 200);
  assert.equal(await pendiente(a, cookie), null);
  await a.app.analitica.vaciar();
  const f = mp.eventos.filter((e) => e.event === 'charger_availability_feedback');
  assert.equal(f.length, 1); assert.equal(f[0].properties.respuesta, 'no'); assert.equal(f[0].properties.route_id, r1);
  assert.equal(f[0].properties.disponible_pct, 0); assert.equal(f[0].properties.no_disponible_pct, 100, 'con «No»: 0 % disponible y 100 % no disponible (la media en Mixpanel da el porcentaje)');
});

test('si hay varias preguntas a la vez sale la más reciente; apuntar la misma ruta otra vez actualiza el cargador (la pregunta es del primer cargador tal como quedó)', async () => {
  const mp = await falso(); const a = await arrancar({}, { mp }); const cookie = await conSesion(a);
  const vieja = nuevoId(), nueva = nuevoId();
  await programar(a, cookie, { ruta_id: vieja, llegada_prevista_ms: Date.now() - 30 * HORA });
  await programar(a, cookie, { ruta_id: nueva, llegada_prevista_ms: Date.now() - 5 * HORA, cargador: 1, cargador_texto: 'Primero' });
  assert.equal((await pendiente(a, cookie)).ruta_id, nueva);
  await programar(a, cookie, { ruta_id: nueva, llegada_prevista_ms: Date.now() - 5 * HORA, cargador: 3, cargador_texto: 'Cambiado' });
  assert.equal((await pendiente(a, cookie)).cargador_texto, 'Cambiado');
  await responder(a, cookie, nueva, 'si');
  await programar(a, cookie, { ruta_id: nueva, cargador: 5, cargador_texto: 'Ya contestada' }); // no reabre una pregunta contestada
  assert.equal(await pendiente(a, cookie), null, 'al contestar la última, la vieja sin contestar se da por cerrada: no se pregunta por viajes viejos');
  await a.app.analitica.vaciar();
  assert.equal(props(mp, 'charger_availability_feedback').charger_id, idDeCargador(a.app.cargadores.lista[3]));
  assert.equal(mp.eventos.filter((e) => e.event === 'charger_availability_feedback').length, 1, 'cerrar la vieja no manda ningún evento');
});

test('contestar cierra las preguntas anteriores sin contestar, pero no las de un viaje que toca más tarde', async () => {
  const mp = await falso(); const a = await arrancar({}, { mp }); const cookie = await conSesion(a);
  const vieja = nuevoId(), ultima = nuevoId(), futura = nuevoId();
  await programar(a, cookie, { ruta_id: vieja, llegada_prevista_ms: Date.now() - 30 * HORA });
  await programar(a, cookie, { ruta_id: ultima, llegada_prevista_ms: Date.now() - 5 * HORA });
  await programar(a, cookie, { ruta_id: futura, llegada_prevista_ms: Date.now() + 48 * HORA }); // todavía no toca
  assert.equal((await pendiente(a, cookie)).ruta_id, ultima);
  await responder(a, cookie, ultima, 'no_fui');
  assert.equal(await pendiente(a, cookie), null, 'la vieja ya no sale');
  assert.equal((await responder(a, cookie, vieja, 'si')).status, 404, 'y no se puede contestar: está cerrada');
  assert.equal((await responder(a, cookie, futura, 'si')).status, 200, 'la del viaje futuro sigue viva');
});

test('modo de prueba (ANALITICA_PREGUNTA_YA=1): la pregunta sale enseguida y sus respuestas se marcan con modo_prueba; sin el modo no sale antes de tiempo ni lleva la marca', async () => {
  assert.equal(cargarConfig({ DB_PATH: ':memory:' }, '/no/existe/.env').analitica.preguntaYa, false, 'apagado por defecto');
  const normal = await falso(), prueba = await falso();
  const a = await arrancar({}, { mp: normal }), b = await arrancar({ ANALITICA_PREGUNTA_YA: '1' }, { mp: prueba });
  assert.equal(b.app.config.analitica.preguntaYa, true);
  const ca = await conSesion(a), cb = await conSesion(b);
  const futura = { llegada_prevista_ms: Date.now() + 5 * HORA };
  const ra = nuevoId(), rb = nuevoId();
  await programar(a, ca, { ruta_id: ra, ...futura }); await programar(b, cb, { ruta_id: rb, ...futura });
  assert.equal(await pendiente(a, ca), null, 'sin el modo, no toca hasta una hora después de la llegada');
  assert.equal((await pendiente(b, cb)).ruta_id, rb, 'con el modo, toca ya');
  await responder(b, cb, rb, 'si');
  await a.app.analitica.vaciar(); await b.app.analitica.vaciar();
  assert.equal(props(prueba, 'charger_availability_feedback').modo_prueba, true);
  await responder(a, ca, ra, 'si'); await a.app.analitica.vaciar(); // la misma respuesta en el servidor normal: sin la marca
  assert.equal('modo_prueba' in props(normal, 'charger_availability_feedback'), false);
});

test('cada persona solo ve y contesta SUS preguntas', async () => {
  const mp = await falso(); const a = await arrancar({}, { mp });
  const ana = await conSesion(a), luis = await conSesion(a, { email: 'luis@correo.test' });
  const ruta = nuevoId(); await programar(a, ana, { ruta_id: ruta });
  assert.equal(await pendiente(a, luis), null);
  assert.equal((await responder(a, luis, ruta, 'si')).status, 404);
  assert.deepEqual((await pendiente(a, ana)).ruta_id, ruta);
  await a.app.analitica.vaciar();
  assert.equal(mp.eventos.filter((e) => e.event === 'charger_availability_feedback').length, 0);
});

test('la pregunta rechaza datos mal puestos y tiene vigencia: pasados 14 días sin contestar deja de salir, y a los 60 se borra', () => {
  const abierta = abrirBaseDeDatos(':memory:'); let t = Date.UTC(2026, 10, 1, 12);
  abierta.exec("INSERT INTO usuarios (email, nombre, apellidos, clave_hash, vehiculo_marca, vehiculo_modelo, vehiculo_anio, creado_en) VALUES ('a@b.es','A','B','x','M','N',2020,'2026-11-01')");
  const v = crearValoraciones(abierta, { ahora: () => t });
  v.programar(1, { rutaId: 'ruta-0001', busquedaId: 'busq-0001', cargadorId: 'abc', cargadorTexto: 'X', llegadaPrevista: t - 2 * HORA });
  assert.equal(v.pendiente(1).rutaId, 'ruta-0001');
  t += 13 * 86400000; assert.ok(v.pendiente(1));
  t += 2 * 86400000; assert.equal(v.pendiente(1), null, 'caducada');
  assert.equal(v.limpiar(), 0); t += 50 * 86400000; assert.equal(v.limpiar(), 1);
});

test('la pregunta valida lo que llega: ids, texto, hora y cargador', async () => {
  const mp = await falso(); const a = await arrancar({}, { mp }); const cookie = await conSesion(a);
  for (const mal of [{ ruta_id: 'x' }, { busqueda_id: '<b>' }, { cargador: 999 }, { cargador: 'uno' }, { cargador_texto: '' }, { cargador_texto: 'x'.repeat(121) }, { cargador_texto: 5 }, { llegada_prevista_ms: 'mañana' }, { llegada_prevista_ms: Date.now() - 5 * 86400000 }, { llegada_prevista_ms: Date.now() + 500 * 86400000 }, { llegada_prevista_ms: NaN }])
    assert.equal((await programar(a, cookie, mal)).status, 400, JSON.stringify(mal));
  assert.equal((await json(a.base, '/api/valoraciones', 'POST', null, { cookie })).status, 400);
  assert.equal((await responder(a, cookie, 'ruta-1234', 'quizas')).status, 400);
  assert.equal((await responder(a, cookie, 'x', 'si')).status, 400);
  assert.equal((await responder(a, cookie, 'ruta-que-no-existe', 'si')).status, 404);
  // el texto con saltos de línea o caracteres de control se limpia
  const ruta = nuevoId(); assert.equal((await programar(a, cookie, { ruta_id: ruta, cargador_texto: 'Línea 1\n\u0000Línea 2' })).status, 200);
  assert.equal((await pendiente(a, cookie)).cargador_texto, 'Línea 1 Línea 2');
});

// ---------- base de datos ----------
test('una base de datos de antes (sin las tablas de analítica) se abre y las tablas nuevas se crean solas, sin tocar a nadie', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cv-bd-')), ruta = join(dir, 'vieja.db');
  let db = abrirBaseDeDatos(ruta);
  db.exec("INSERT INTO usuarios (email, nombre, apellidos, clave_hash, vehiculo_marca, vehiculo_modelo, vehiculo_anio, creado_en) VALUES ('a@b.es','Ana','B','x','M','N',2020,'2026-11-01')");
  db.exec('DROP TABLE valoraciones; DROP TABLE analitica_usuarios;'); db.close(); // como la dejó la versión 23
  db = abrirBaseDeDatos(ruta);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM usuarios').get().n, 1);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name IN ('analitica_usuarios', 'valoraciones')").get().n, 2);
  const ids = crearAnaliticaUsuarios(db); assert.match(ids.idDe(1), /^[0-9a-f-]{36}$/);
  db.close();
});

test('si se borra a una persona se borra también su identificador de analítica y sus preguntas', () => {
  const db = abrirBaseDeDatos(':memory:');
  db.exec("INSERT INTO usuarios (email, nombre, apellidos, clave_hash, vehiculo_marca, vehiculo_modelo, vehiculo_anio, creado_en) VALUES ('a@b.es','Ana','B','x','M','N',2020,'2026-11-01')");
  crearAnaliticaUsuarios(db).idDe(1);
  crearValoraciones(db).programar(1, { rutaId: 'ruta-0001', busquedaId: 'busq-0001', cargadorId: 'abc', cargadorTexto: 'X', llegadaPrevista: Date.now() });
  db.exec('DELETE FROM usuarios');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM analitica_usuarios').get().n, 0); assert.equal(db.prepare('SELECT COUNT(*) AS n FROM valoraciones').get().n, 0);
});

test('el plan de seguimiento: cada evento de la página lleva solo propiedades con su comprobación, y los eventos del servidor no se pueden mandar desde la página', () => {
  assert.deepEqual(Object.keys(EVENTOS_DE_LA_PAGINA).sort(), ['charger_selected', 'route_planned', 'route_search_error', 'route_search_no_results', 'route_search_started']);
  for (const [n, d] of Object.entries(EVENTOS_DE_LA_PAGINA)) { for (const o of d.obligatorias) assert.ok(o in d.propiedades, n + ' ' + o); for (const f of Object.values(d.propiedades)) assert.equal(typeof f, 'function'); }
  assert.throws(() => validarEventoDePagina('route_search_no_results', { search_id: 'abcdefgh1', motivo: 'algo raro' }), /no es válida/);
  assert.deepEqual(validarEventoDePagina('route_search_no_results', { search_id: 'abcdefgh1', motivo: 'sin_ruta' }), { search_id: 'abcdefgh1', motivo: 'sin_ruta' });
  assert.throws(() => validarEventoDePagina('route_search_error', { search_id: 'abcdefgh1', motivo: 'servidor', __proto__x: 1 }), /no está permitida/);
});
