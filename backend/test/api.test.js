// Pruebas del servidor entero (API, reglas, errores, límites, páginas) con Geoapify y Open-Meteo SIMULADOS.
// No se usan servicios reales: no hay acceso desde donde se preparó el proyecto.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { crearSimulado } from './ayudas/simulado.js';
import { escribirListado, CARGS } from './ayudas/datos.js';
import { crearApp } from '../src/app.js';
import { cargarConfig } from '../src/config.js';

const CLAVE_GEO = 'GEO-SECRETA-123', CLAVE_GOOGLE = 'GOOGLE-PUBLICA-456';
let sim, simPuerto, listado;
const abiertos = [];

// Cada servidor de prueba tiene su base de datos en memoria y una persona ya con la sesión iniciada (las pruebas de acceso están en usuarios.test.js).
const galletas = new Map();
async function arrancar(extra = {}, { listadoRuta, claveGeo = CLAVE_GEO, conSesion = true } = {}) {
  const config = cargarConfig({
    DB_PATH: ':memory:', PORT: '0', GEOAPIFY_API_KEY: claveGeo, GOOGLE_MAPS_API_KEY: CLAVE_GOOGLE, GEOAPIFY_URL: 'http://127.0.0.1:' + simPuerto, OPENMETEO_URL: 'http://127.0.0.1:' + simPuerto,
    CARGADORES_PATH: listadoRuta || listado, LOG: '0', ESPERA_MS: '3000', ...extra
  }, '/no/existe/.env');
  const app = crearApp(config);
  await new Promise((r) => app.servidor.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + app.servidor.address().port;
  if (conSesion) {
    const id = app.usuarios.crear({ email: 'prueba@correo.test', nombre: 'Ana', apellidos: 'Prueba', claveHash: 'no-se-usa', marca: 'Tesla', modelo: 'Model 3', anio: 2022 });
    galletas.set(base, 'cv_sesion=' + app.sesiones.crear(id));
  }
  const a = { base, app, cerrar: () => new Promise((r) => { app.servidor.closeAllConnections?.(); app.servidor.close(r); }) };
  abiertos.push(a);
  return a;
}
const cab = (base, extra = {}) => ({ ...(galletas.has(base) ? { cookie: galletas.get(base) } : {}), ...extra });
const post = (base, ruta, cuerpo) => fetch(base + ruta, { method: 'POST', headers: cab(base, { 'content-type': 'application/json' }), body: typeof cuerpo === 'string' ? cuerpo : JSON.stringify(cuerpo) });
const get = (base, ruta) => fetch(base + ruta, { headers: cab(base) });
const viaje = (extra = {}) => ({
  origen: { texto: 'Madrid' }, destino: { texto: 'Valencia' },
  coche: { autonomia: 300, bateria: 100, enchufe: 'CCS', potenciaMinima: 0 }, ...extra
});
const conCoche = (c, extra = {}) => viaje({ coche: { autonomia: 300, bateria: 100, enchufe: 'CCS', potenciaMinima: 0, ...c }, ...extra });
const kmsDe = (r) => r.paradas.map((p) => Math.round(r.cargadores.lista.find((c) => c.id === p.cargador).km));

let srv;
before(async () => { sim = crearSimulado(); simPuerto = await sim.escuchar(); listado = escribirListado(); srv = await arrancar(); });
after(async () => { for (const a of abiertos) await a.cerrar(); await sim.cerrar(); });
beforeEach(() => { sim.reiniciar(); srv.app.cacheRutas.mapa.clear(); }); // cada prueba empieza sin rutas guardadas

// ---------- configuración ----------
test('GET /api/config da la clave del mapa, la fuente de los cargadores y los límites, y NUNCA la clave de Geoapify', async () => {
  const r = await get(srv.base, '/api/config'); const t = await r.text(); const j = JSON.parse(t);
  assert.equal(r.status, 200);
  assert.equal(j.googleMapsApiKey, CLAVE_GOOGLE);
  assert.equal(j.cargadores.total, CARGS.length); assert.equal(j.cargadores.fuente, 'Datos de prueba');
  assert.deepEqual(j.limites.autonomia, [30, 1000]); assert.deepEqual(j.enchufes, ['CCS', 'T2', 'CHAdeMO']);
  assert.ok(!t.includes(CLAVE_GEO));
});

test('sin clave de Google la configuración lo dice (null) y el servidor sigue funcionando', async () => {
  const a = await arrancar({ GOOGLE_MAPS_API_KEY: '' }, {});
  // una variable vacía se ignora: se lee la del entorno de la prueba, que ya no tiene valor
  const j = await (await get(a.base, '/api/config')).json();
  assert.equal(j.googleMapsApiKey, null);
});

test('GET /api/salud responde ok', async () => { assert.deepEqual(await (await get(srv.base, '/api/salud')).json(), { ok: true }); });

// ---------- sugerencias de sitios ----------
test('sugerencias: con menos de 3 letras no se llama a Geoapify', async () => {
  const j = await (await get(srv.base, '/api/lugares?texto=ma')).json();
  assert.deepEqual(j, { resultados: [] }); assert.equal(sim.urls.length, 0);
});

test('sugerencias: pide a Geoapify con la clave del servidor, filtra España, Portugal y Gibraltar, ordena (ciudades primero) y quita repetidos', async () => {
  sim.poner({ sug: [
    { address_line1: 'Calle Madrid', lat: 40.1, lon: -3.1, result_type: 'street', country_code: 'es', city: 'Getafe', state: 'Comunidad de Madrid' },
    { name: 'Madrid', city: 'Madrid', lat: 40.4, lon: -3.7, result_type: 'city', country_code: 'es', county: 'Madrid', state: 'Comunidad de Madrid' },
    { name: 'Madrid', city: 'Madrid', lat: 40.4, lon: -3.7, result_type: 'city', country_code: 'es', county: 'Madrid', state: 'Comunidad de Madrid' },
    { name: 'Madrid', lat: 15, lon: -91, result_type: 'city', country_code: 'pt', country: 'Portugal', city: 'Madrid' },
    { lat: null, lon: 1, name: 'sin coordenadas' }
  ] });
  const j = await (await get(srv.base, '/api/lugares?texto=' + encodeURIComponent('Madr'))).json();
  assert.equal(j.resultados.length, 3);
  assert.equal(j.resultados[0].tipo, 'city'); assert.equal(j.resultados[0].principal, 'Madrid');
  assert.equal(j.resultados[2].tipo, 'street');
  assert.equal(j.resultados[1].pais, 'pt'); assert.match(j.resultados[1].detalle, /Portugal/);
  const u = new URL('http://x' + sim.urls[0]);
  assert.equal(u.pathname, '/v1/geocode/autocomplete');
  assert.equal(u.searchParams.get('apiKey'), CLAVE_GEO); assert.equal(u.searchParams.get('filter'), 'countrycode:es,pt,gi');
  assert.equal(u.searchParams.get('limit'), '10'); assert.equal(u.searchParams.get('lang'), 'es'); assert.equal(u.searchParams.get('text'), 'Madr');
});

test('sugerencias: la misma consulta no se repite a Geoapify (cada una gasta un crédito)', async () => {
  const a = await arrancar();
  await get(a.base, '/api/lugares?texto=Valen'); await get(a.base, '/api/lugares?texto=valen'); await get(a.base, '/api/lugares?texto=VALEN');
  assert.equal(sim.cuantas('/v1/geocode/autocomplete'), 1);
});

test('sugerencias: errores de Geoapify (límite, clave, caída) llegan con su mensaje y sin la clave', async () => {
  for (const [estado, status, texto] of [[429, 429, /límite diario de Geoapify/], [401, 502, /no acepta la clave \(error 401\)/], [500, 502, /ha respondido con un error \(500\)/]]) {
    sim.poner({ fallos: { autocomplete: estado } });
    const r = await get(srv.base, '/api/lugares?texto=Zzz' + estado); const t = await r.text();
    assert.equal(r.status, status); assert.match(JSON.parse(t).error.mensaje, texto); assert.ok(!t.includes(CLAVE_GEO));
  }
});

// ---------- planificar ----------
test('planificar Madrid → Valencia (300 km, 100 %, CCS): una parada en el km 205 y todo lo que la pantalla necesita', async () => {
  const r = await post(srv.base, '/api/viajes', viaje()); const j = await r.json();
  assert.equal(r.status, 200);
  assert.deepEqual(kmsDe(j), [205]);
  assert.equal(j.origen.nombre, 'Madrid, España'); assert.equal(j.origen.elegido, false); assert.equal(j.destino.pais, 'es');
  assert.equal(j.ruta.distanciaM, 340000); assert.equal(j.ruta.tiempoS, 13600); assert.equal(j.ruta.puntos.length, 401);
  assert.deepEqual(j.ruta.puntos[0], [40, -4]);
  assert.equal(j.cargadores.lista.length, 6); assert.equal(j.cargadores.sinFiltrar, 6);
  const p = j.paradas[0], c = j.cargadores.lista.find((x) => x.id === p.cargador);
  assert.equal(c.kw, 150); assert.equal(c.nivel, 'rapido'); assert.equal(c.op, 'Operador 205'); assert.equal(c.h24, true);
  assert.equal(p.numero, 1); assert.equal(p.porcentajeAutonomia, 68); assert.equal(p.bateriaLlegada, 32); assert.equal(p.elegida, false);
  assert.equal(p.otras.total, 1); assert.equal(p.otras.lista[0].esPropuesta, false); assert.equal(p.mismoSitio.total, 0);
  assert.ok(p.franja.length > 10);
  assert.equal(j.fallo, null); assert.deepEqual(j.fuera, []);
  assert.deepEqual(j.primerTramo, { alcanceKm: 300, desdeKm: 180, hastaKm: 270 });
});

test('el enlace de Google Maps lleva origen, destino y la parada, sin ninguna clave', async () => {
  const j = await (await post(srv.base, '/api/viajes', viaje())).json();
  const c = j.cargadores.lista.find((x) => x.id === j.paradas[0].cargador);
  const u = new URL(j.enlaceGoogleMaps.url);
  assert.equal(u.origin + u.pathname, 'https://www.google.com/maps/dir/');
  assert.equal(u.searchParams.get('api'), '1'); assert.equal(u.searchParams.get('travelmode'), 'driving');
  assert.equal(u.searchParams.get('origin'), '40.000000,-4.000000'); assert.equal(u.searchParams.get('destination'), '40.000000,0.000000');
  assert.equal(u.searchParams.get('waypoints'), c.lat.toFixed(6) + ',' + c.lon.toFixed(6));
  assert.ok(j.enlaceGoogleMaps.url.includes('%7C') === false && j.enlaceGoogleMaps.url.length < 2048);
  assert.deepEqual([j.enlaceGoogleMaps.incluidas, j.enlaceGoogleMaps.total], [1, 1]);
  assert.ok(!j.enlaceGoogleMaps.url.includes('key=') && !JSON.stringify(j).includes(CLAVE_GEO) && !JSON.stringify(j).includes(CLAVE_GOOGLE));
});

test('se pide a Geoapify con la clave del servidor, solo por carretera y sin barcos', async () => {
  await post(srv.base, '/api/viajes', viaje());
  const g = sim.urls.filter((x) => x.startsWith('/v1/geocode/search')).map((x) => new URL('http://x' + x));
  assert.equal(g.length, 2);
  for (const u of g) { assert.equal(u.searchParams.get('apiKey'), CLAVE_GEO); assert.equal(u.searchParams.get('filter'), 'countrycode:es,pt,gi'); assert.equal(u.searchParams.get('limit'), '1'); }
  const r = new URL('http://x' + sim.urls.find((x) => x.startsWith('/v1/routing')));
  assert.equal(r.searchParams.get('waypoints'), '40,-4|40,0'); assert.equal(r.searchParams.get('mode'), 'drive'); assert.equal(r.searchParams.get('avoid'), 'ferries'); assert.equal(r.searchParams.get('apiKey'), CLAVE_GEO);
});

test('con los sitios ya elegidos no se vuelve a buscar, y cambiar el coche no vuelve a pedir la ruta (se guarda)', async () => {
  const a = await arrancar();
  const j1 = await (await post(a.base, '/api/viajes', viaje())).json();
  const elegir = (x) => ({ texto: x.texto, lugar: { texto: x.texto, lat: x.lat, lon: x.lon, nombre: x.nombre, pais: x.pais } });
  const base = { origen: elegir(j1.origen), destino: elegir(j1.destino) };
  const j2 = await (await post(a.base, '/api/viajes', { ...base, coche: { autonomia: 300, bateria: 60, enchufe: 'CCS', potenciaMinima: 0 }, incluirRuta: false })).json();
  assert.deepEqual(kmsDe(j2), [143]); assert.equal(j2.ruta.puntos, undefined); assert.equal(j2.origen.elegido, true);
  const j3 = await (await post(a.base, '/api/viajes', { ...base, coche: { autonomia: 300, bateria: 100, enchufe: 'CCS', potenciaMinima: 150 }, incluirRuta: false })).json();
  assert.equal(j3.cargadores.lista.length, 3); assert.equal(j3.cargadores.sinFiltrar, 6);
  assert.equal(sim.cuantas('/v1/geocode/search'), 2); assert.equal(sim.cuantas('/v1/routing'), 1);
});

test('un sitio «elegido» cuyo texto ha cambiado, o con coordenadas fuera de la zona, se busca otra vez', async () => {
  const a = await arrancar();
  await post(a.base, '/api/viajes', { ...viaje(), origen: { texto: 'Madrid', lugar: { texto: 'Madrid centro', lat: 40.0, lon: -4.0, nombre: 'X' } } });
  await post(a.base, '/api/viajes', { ...viaje(), destino: { texto: 'Valencia', lugar: { texto: 'Valencia', lat: -33, lon: 151, nombre: 'Sídney' } } });
  assert.equal(sim.cuantas('/v1/geocode/search'), 4);
});

test('misma ruta pedida a la vez: una sola llamada a Geoapify', async () => {
  const a = await arrancar();
  await Promise.all([post(a.base, '/api/viajes', viaje()), post(a.base, '/api/viajes', conCoche({ bateria: 60 })), post(a.base, '/api/viajes', conCoche({ autonomia: 200 }))]);
  assert.equal(sim.cuantas('/v1/routing'), 1);
});

test('batería de salida del 60 %: la primera parada es el km 143 (y las demás con la batería llena)', async () => {
  assert.deepEqual(kmsDe(await (await post(srv.base, '/api/viajes', conCoche({ bateria: 60 }))).json()), [143]);
});

test('sin hacer falta parar: sin paradas y el enlace va solo con origen y destino', async () => {
  const j = await (await post(srv.base, '/api/viajes', conCoche({ autonomia: 500 }))).json();
  assert.deepEqual(j.paradas, []); assert.equal(j.fallo, null); assert.ok(!j.enlaceGoogleMaps.url.includes('waypoints'));
  assert.ok(j.cargadores.lista.every((c) => c.uso.tipo === 'sin-paradas'));
});

test('sin solución: dice qué parada falta y entre qué km, y no ofrece el enlace de Google Maps', async () => {
  const j = await (await post(srv.base, '/api/viajes', conCoche({ autonomia: 100 }))).json();
  assert.deepEqual(kmsDe(j), [82, 143, 205]); // con 100 km de autonomía caben tres paradas; para la cuarta no hay ningún cargador entre el km 265 y el 295
  assert.equal(j.fallo.numero, 4); assert.equal(Math.round(j.fallo.desdeKm), 265); assert.equal(Math.round(j.fallo.hastaKm), 295); assert.equal(j.fallo.sinAlcance, false);
  assert.ok(j.fallo.franja.length > 2); assert.equal(j.enlaceGoogleMaps, null);
});

test('con poca batería (40 %) y ningún cargador en el margen, se propone el más cercano al que llega (apuro)', async () => {
  const j = await (await post(srv.base, '/api/viajes', conCoche({ autonomia: 300, bateria: 30 }))).json();
  // alcance = 90 km: llega al km 82 (50 kW) con 3 % de batería
  assert.deepEqual(kmsDe(j), [82]); assert.equal(j.paradas[0].apuro, true); assert.equal(j.paradas[0].bateriaLlegada, 3);
  const k = await (await post(srv.base, '/api/viajes', conCoche({ autonomia: 300, bateria: 10 }))).json();
  assert.equal(k.paradas.length, 0); assert.equal(k.fallo.sinAlcance, true); assert.equal(Math.round(k.fallo.alcanceKm), 30);
});

test('la persona elige otra parada del tramo: se usa esa, la propuesta de la app queda marcada y la elección se devuelve', async () => {
  const j1 = await (await post(srv.base, '/api/viajes', viaje())).json();
  const otra = j1.paradas[0].otras.lista[0].id;                       // el cargador del km 252
  const j2 = await (await post(srv.base, '/api/viajes', viaje({ elecciones: [otra] }))).json();
  assert.equal(j2.paradas[0].cargador, otra); assert.equal(j2.paradas[0].elegida, true); assert.deepEqual(j2.elecciones, [otra]);
  assert.equal(j2.paradas[0].otras.lista.find((x) => x.esPropuesta).id, j1.paradas[0].cargador);
  const usos = Object.fromEntries(j2.cargadores.lista.map((c) => [c.id, c.uso]));
  assert.deepEqual(usos[otra], { tipo: 'parada', numero: 1, elegida: true });
  assert.deepEqual(usos[j1.paradas[0].cargador], { tipo: 'propuesta', numero: 1 });
});

test('una elección a la que el coche no llega (o que ya no existe) se olvida', async () => {
  const j = await (await post(srv.base, '/api/viajes', viaje({ elecciones: [5, 9999] }))).json(); // km 303 queda a más de 300 km; 9999 no está entre los cercanos
  assert.deepEqual(j.elecciones, [null, null]); assert.equal(j.paradas[0].elegida, false);
});

test('qué se puede hacer con cada cargador: parada, usable como parada, o ya no sirve', async () => {
  const j = await (await post(srv.base, '/api/viajes', viaje())).json();
  const uso = (km) => j.cargadores.lista.find((c) => Math.round(c.km) === km).uso;
  assert.deepEqual(uso(205), { tipo: 'parada', numero: 1, elegida: false });
  assert.deepEqual(uso(82), { tipo: 'usable', numero: 1 }); assert.deepEqual(uso(252), { tipo: 'usable', numero: 1 });
  assert.deepEqual(uso(303), { tipo: 'despues' });
});

test('Portugal: el aviso de «parte del viaje queda fuera de España» (fuera) con el país', async () => {
  sim.poner({ d_cc: 'pt' });
  const j = await (await post(srv.base, '/api/viajes', viaje())).json();
  assert.deepEqual(j.fuera, ['pt']); assert.equal(j.destino.nombre, 'Valencia, Portugal');
});

// ---------- errores de lo que se escribe ----------
const malo = async (cuerpo, mensaje, campo, status = 400) => {
  const r = await post(srv.base, '/api/viajes', cuerpo); const j = await r.json();
  assert.equal(r.status, status); assert.equal(j.error.mensaje, mensaje); assert.equal(j.error.campo, campo);
};
test('campos mal rellenados: mismos mensajes que la pantalla, con el campo', async () => {
  await malo(viaje({ origen: { texto: '  ' } }), 'Escribe el origen.', 'origen');
  await malo(viaje({ destino: {} }), 'Escribe el destino.', 'destino');
  await malo(conCoche({ autonomia: 29 }), 'La autonomía tiene que estar entre 30 y 1.000 km.', 'autonomia');
  await malo(conCoche({ autonomia: 1001 }), 'La autonomía tiene que estar entre 30 y 1.000 km.', 'autonomia');
  await malo(conCoche({ autonomia: '300' }), 'La autonomía tiene que estar entre 30 y 1.000 km.', 'autonomia');
  await malo(conCoche({ bateria: 101 }), 'La batería tiene que estar entre 0 y 100 %.', 'bateria');
  await malo(conCoche({ bateria: 50.5 }), 'La batería tiene que estar entre 0 y 100 %.', 'bateria');
  await malo(conCoche({ bateria: -1 }), 'La batería tiene que estar entre 0 y 100 %.', 'bateria');
  assert.equal(sim.urls.length, 0); // nada de esto llega a Geoapify
});
test('enchufe, potencia y elecciones no válidos, texto demasiado largo y cuerpos que no son JSON', async () => {
  await malo(conCoche({ enchufe: 'Tesla' }), 'Enchufe no válido.', undefined);
  await malo(conCoche({ potenciaMinima: 75 }), 'Potencia mínima no válida.', undefined);
  await malo(viaje({ elecciones: ['a'] }), 'Las paradas elegidas no son válidas.', undefined);
  await malo(viaje({ origen: { texto: 'x'.repeat(121) } }), 'El texto es demasiado largo (120 letras como máximo).', 'origen');
  const r = await post(srv.base, '/api/viajes', '{no es json'); assert.equal(r.status, 400); assert.equal((await r.json()).error.codigo, 'json');
  const s = await post(srv.base, '/api/viajes', 'null'); assert.equal(s.status, 400);
});
test('petición demasiado grande: 413', async () => {
  const r = await post(srv.base, '/api/viajes', JSON.stringify({ x: 'a'.repeat(70000) })).catch((e) => e);
  assert.ok(r.status === 413 || r instanceof Error); // el servidor corta la conexión al pasarse
});

test('sitio no encontrado: mensaje con el nombre y el campo', async () => {
  const j = await (await post(srv.base, '/api/viajes', viaje({ destino: { texto: 'zzzz' } }))).json();
  assert.equal(j.error.mensaje, 'No he encontrado «zzzz» en España. Prueba con otro nombre, por ejemplo una ciudad, o añade la provincia.'); assert.equal(j.error.campo, 'destino');
});
test('el origen y el destino son el mismo sitio', async () => {
  sim.poner({ d: [40.0, -4.0] });
  const j = await (await post(srv.base, '/api/viajes', viaje())).json();
  assert.equal(j.error.mensaje, 'El origen y el destino son el mismo sitio. Cambia uno de los dos.'); assert.equal(j.error.campo, 'destino');
});
test('si la ruta falla después de buscar los sitios, el error dice qué sitio se encontró para cada campo (y no si el fallo es antes)', async () => {
  sim.reiniciar({ d: [40.0, -4.0] });
  const j = await (await post(srv.base, '/api/viajes', viaje())).json();
  assert.equal(j.error.codigo, 'mismo-sitio');
  assert.equal(typeof j.error.lugares.origen.nombre, 'string'); assert.equal(j.error.lugares.origen.elegido, false); assert.equal(j.error.lugares.destino.elegido, false);
  sim.reiniciar({});
  const k = await (await post(srv.base, '/api/viajes', viaje({ destino: { texto: 'zzzz' } }))).json();
  assert.equal(k.error.lugares, undefined); // no se encontró el destino: no hay nada que enseñar
});
test('Ceuta, Melilla, Baleares y Canarias: sin carretera hasta la península (no se llega a calcular ruta)', async () => {
  for (const [o, d, texto, campo] of [[[35.89, -5.32], [40, 0], 'uno de ellos está en Ceuta', 'origen'], [[40, -4], [35.29, -2.94], 'uno de ellos está en Melilla', 'destino'],
    [[39.57, 2.65], [40, 0], 'uno de ellos está en las Islas Baleares', 'origen'], [[28.1, -15.4], [40, 0], 'uno de ellos está en las Islas Canarias', 'origen'], [[35.89, -5.32], [35.29, -2.94], 'están en Ceuta y en Melilla', 'origen']]) {
    sim.reiniciar({ o, d });
    const j = await (await post(srv.base, '/api/viajes', viaje())).json();
    assert.match(j.error.mensaje, new RegExp('^Entre esos dos sitios no hay carretera \\(' + texto)); assert.equal(j.error.campo, campo); assert.equal(sim.cuantas('/v1/routing'), 0);
  }
  // dentro de la misma zona sí se calcula
  sim.reiniciar({ o: [39.57, 2.65], d: [39.7, 3.0], dist: 40000, tiempo: 2400 });
  const ok = await post(srv.base, '/api/viajes', viaje()); assert.equal(ok.status, 200);
});
test('ruta con barco (marcada de tres formas): se rechaza', async () => {
  for (const ferry of ['props', 'paso', 'tipo']) {
    sim.reiniciar({ ferry });
    const j = await (await post(srv.base, '/api/viajes', viaje())).json();
    assert.match(j.error.mensaje, /incluye un barco \(ferry\)/); assert.equal(j.error.campo, 'destino');
  }
});
test('Geoapify sin ruta (error 4xx/5xx) y sin geometría', async () => {
  sim.poner({ fallos: { routing: 500 } });
  const j = await (await post(srv.base, '/api/viajes', viaje())).json();
  assert.match(j.error.mensaje, /no ha podido calcular una ruta por carretera entre esos dos sitios \(error 500\)/); assert.equal(j.error.campo, 'destino');
  sim.reiniciar({ geom: [[-4, 40]] });
  const k = await (await post(srv.base, '/api/viajes', viaje())).json();
  assert.equal(k.error.mensaje, 'No hay ruta por carretera entre esos dos sitios.');
});
test('límite de Geoapify (429) y clave rechazada (401) en la ruta: llegan como tales y no se confunden con «sin ruta»', async () => {
  sim.poner({ fallos: { routing: 429 } });
  let r = await post(srv.base, '/api/viajes', viaje()); assert.equal(r.status, 429); assert.match((await r.json()).error.mensaje, /límite diario de Geoapify/);
  sim.poner({ fallos: { routing: 401 } });
  r = await post(srv.base, '/api/viajes', viaje()); const t = await r.text(); assert.equal(r.status, 502); assert.match(JSON.parse(t).error.mensaje, /no acepta la clave \(error 401\)/); assert.ok(!t.includes(CLAVE_GEO));
});
test('Geoapify tarda demasiado: se corta y se dice', async () => {
  const a = await arrancar({ ESPERA_MS: '200' });
  sim.poner({ demoraMs: { geocode: 1500 } });
  const r = await post(a.base, '/api/viajes', viaje()); const j = await r.json();
  assert.equal(r.status, 504); assert.equal(j.error.mensaje, 'Geoapify tarda demasiado en responder. Vuelve a probar en un momento.');
});
test('Geoapify no responde (conexión rechazada): se dice y no se cae el servidor', async () => {
  const a = await arrancar({ GEOAPIFY_URL: 'http://127.0.0.1:1' });
  const r = await post(a.base, '/api/viajes', viaje()); assert.equal(r.status, 502); assert.equal((await r.json()).error.mensaje, 'No he podido conectar con Geoapify. Vuelve a probar en un momento.');
  assert.equal((await get(a.base, '/api/salud')).status, 200);
});
test('sin clave de Geoapify en el servidor: 503 con el aviso (y la página sigue sirviéndose)', async () => {
  const a = await arrancar({}, { claveGeo: '' });
  const r = await post(a.base, '/api/viajes', viaje()); assert.equal(r.status, 503); assert.match((await r.json()).error.mensaje, /Falta la clave de Geoapify en el servidor/);
  const s = await get(a.base, '/api/lugares?texto=Madrid'); assert.equal(s.status, 503);
});
test('un error nunca enseña la clave de Geoapify', async () => {
  const cuerpos = [];
  for (const f of [{ geocode: 500 }, { geocode: 401 }, { routing: 500 }, { routing: 429 }, { autocomplete: 500 }]) {
    sim.reiniciar({ fallos: f });
    cuerpos.push(await (await post(srv.base, '/api/viajes', viaje())).text(), await (await get(srv.base, '/api/lugares?texto=Madrid')).text());
  }
  assert.ok(cuerpos.every((t) => !t.includes(CLAVE_GEO)));
});

// ---------- desvío y tiempo ----------
test('desvío por carretera de una parada: +0,5 km y +2 min con el simulado, y se guarda', async () => {
  const j = await (await post(srv.base, '/api/viajes', viaje())).json();
  const c = j.cargadores.lista.find((x) => x.id === j.paradas[0].cargador);
  const cuerpo = { origen: { lat: j.origen.lat, lon: j.origen.lon }, destino: { lat: j.destino.lat, lon: j.destino.lon }, parada: { lat: c.lat, lon: c.lon } };
  const d = await (await post(srv.base, '/api/desvios', cuerpo)).json();
  assert.equal(d.km, 0.5); assert.equal(Math.round(d.min * 10) / 10, 2.1);
  const antes = sim.cuantas('/v1/routing');
  await post(srv.base, '/api/desvios', cuerpo);
  assert.equal(sim.cuantas('/v1/routing'), antes); // la segunda vez sale de la memoria
  const u = new URL('http://x' + sim.urls.filter((x) => x.startsWith('/v1/routing')).pop());
  assert.equal(u.searchParams.get('waypoints').split('|').length, 3); assert.equal(u.searchParams.get('avoid'), 'ferries');
});
test('desvío: datos que faltan y fallo de Geoapify', async () => {
  let r = await post(srv.base, '/api/desvios', { origen: { lat: 40, lon: -4 } }); assert.equal(r.status, 400);
  const j = await (await post(srv.base, '/api/viajes', viaje())).json();
  const cuerpo = { origen: { lat: j.origen.lat, lon: j.origen.lon }, destino: { lat: j.destino.lat, lon: j.destino.lon }, parada: { lat: 40.001, lon: -3.0 } };
  sim.poner({ fallos: { routing: 500 } });
  r = await post(srv.base, '/api/desvios', cuerpo); assert.equal(r.status, 502);
});

test('tiempo en las paradas: temperatura, lluvia y la hora estimada (repartida por kilómetros)', async () => {
  const salida = Math.floor(Date.now() / 3600000) * 3600000 + 3600000;
  const r = await post(srv.base, '/api/tiempo', { salidaMs: salida, distanciaM: 340000, duracionS: 13600, paradas: [{ lat: 40.001, lon: -2.0, km: 170 }, { lat: 40.001, lon: -1.0, km: 255 }] });
  const j = await r.json();
  assert.equal(r.status, 200); assert.equal(j.paradas.length, 2);
  assert.equal(j.paradas[0].t, salida + 13600000 * 0.5); assert.equal(j.paradas[0].temp, 7); assert.equal(j.paradas[0].lluvia, 20);
  const u = new URL('http://x' + sim.urls[0]);
  assert.equal(u.pathname, '/v1/forecast'); assert.equal(u.searchParams.get('latitude'), '40.001,40.001'); assert.equal(u.searchParams.get('longitude'), '-2.000,-1.000'); assert.equal(u.searchParams.get('forecast_days'), '16');
  assert.ok(!sim.urls[0].includes(CLAVE_GEO)); // Open-Meteo no necesita clave y no se le manda ninguna
});
test('tiempo: sin duración se usa 80 km/h, y una hora fuera de la previsión sale «sin previsión»', async () => {
  const salida = Date.now() + 40 * 86400000;
  const j = await (await post(srv.base, '/api/tiempo', { salidaMs: salida, distanciaM: 160000, paradas: [{ lat: 40, lon: -2, km: 80 }] })).json();
  assert.equal(j.paradas[0].t, salida + 3600000); assert.equal(j.paradas[0].sinPrevision, true);
});
test('tiempo: errores (datos que faltan, Open-Meteo caído o con límite)', async () => {
  let r = await post(srv.base, '/api/tiempo', { distanciaM: 1000, paradas: [] }); assert.equal(r.status, 400);
  const cuerpo = { salidaMs: Date.now(), distanciaM: 100000, paradas: [{ lat: 40, lon: -2, km: 50 }] };
  sim.poner({ fallos: { forecast: 429 } });
  r = await post(srv.base, '/api/tiempo', cuerpo); assert.equal(r.status, 429); assert.match((await r.json()).error.mensaje, /límite de consultas de Open-Meteo/);
  sim.poner({ fallos: { forecast: 500 } });
  r = await post(srv.base, '/api/tiempo', cuerpo); assert.equal(r.status, 502);
});

// ---------- límites, rutas y páginas ----------
test('límite de peticiones por minuto: la que se pasa recibe 429 con Retry-After', async () => {
  const a = await arrancar({ LIMITE_PETICIONES_MIN: '5' });
  for (let i = 0; i < 5; i++) assert.equal((await get(a.base, '/api/salud')).status, 200);
  const r = await get(a.base, '/api/salud'); assert.equal(r.status, 429); assert.ok(Number(r.headers.get('retry-after')) >= 1);
  assert.equal((await r.json()).error.codigo, 'demasiadas');
});
test('direcciones y métodos que no existen en la API', async () => {
  assert.equal((await get(srv.base, '/api/nada')).status, 404);
  assert.equal((await get(srv.base, '/api/viajes')).status, 405);
  assert.equal((await post(srv.base, '/api/salud', {})).status, 405);
});
test('CORS: solo si se configura un origen; la API responde a la petición previa', async () => {
  const sin = await fetch(srv.base + '/api/salud', { headers: { origin: 'http://otro.test' } });
  assert.equal(sin.headers.get('access-control-allow-origin'), null);
  const a = await arrancar({ CORS_ORIGIN: 'http://localhost:5173' });
  const pre = await fetch(a.base + '/api/viajes', { method: 'OPTIONS' });
  assert.equal(pre.status, 204); assert.equal(pre.headers.get('access-control-allow-origin'), 'http://localhost:5173');
  assert.equal((await get(a.base, '/api/salud')).headers.get('access-control-allow-origin'), 'http://localhost:5173');
});
test('la página: se sirve desde frontend/dist, cualquier ruta sin extensión devuelve la página, no se sale de la carpeta y sin frontend avisa', async () => {
  const dist = mkdtempSync(join(tmpdir(), 'dist-')); mkdirSync(join(dist, 'assets'));
  writeFileSync(join(dist, 'index.html'), '<!doctype html><title>Cargaviaje</title>'); writeFileSync(join(dist, 'assets', 'app-ABCD1234.js'), 'console.log(1)'); writeFileSync(join(dist, 'a.css'), 'body{}');
  const a = await arrancar({ FRONTEND_DIST: dist });
  const h = await get(a.base, '/'); assert.equal(h.status, 200); assert.match(h.headers.get('content-type'), /text\/html/); assert.match(await h.text(), /Cargaviaje/);
  const js = await get(a.base, '/assets/app-ABCD1234.js'); assert.match(js.headers.get('content-type'), /javascript/); assert.match(js.headers.get('cache-control'), /immutable/);
  assert.match((await get(a.base, '/a.css')).headers.get('content-type'), /text\/css/);
  assert.match(await (await get(a.base, '/cualquier/ruta')).text(), /Cargaviaje/);
  assert.equal((await get(a.base, '/falta.js')).status, 404);
  const raw = await new Promise((res) => { import('node:net').then(({ default: net }) => { const s = net.connect(new URL(a.base).port, '127.0.0.1', () => s.write('GET /../../../etc/passwd HTTP/1.1\r\nHost: x\r\n\r\n')); let d = ''; s.on('data', (t) => (d += t)); s.on('close', () => res(d)); setTimeout(() => s.destroy(), 500); }); });
  assert.ok(!raw.includes('root:')); // el navegador ya normaliza la ruta; aquí se manda sin normalizar
  assert.equal((await post(a.base, '/', {})).status, 405);
  const sin = await arrancar({ FRONTEND_DIST: join(dist, 'no-existe') });
  const r = await get(sin.base, '/'); assert.equal(r.status, 503); assert.match(await r.text(), /Falta el frontend/);
});

// ---------- el listado ----------
test('si falta el listado de cargadores el servidor no arranca y dice cómo generarlo', () => {
  assert.throws(() => crearApp(cargarConfig({ CARGADORES_PATH: '/no/existe.json', LOG: '0' }, '/no/existe/.env')), /npm run importar/);
});
