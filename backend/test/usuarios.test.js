// Pruebas de registro, inicio de sesión, seguridad y base de datos de vehículos (con el CSV real del proyecto).
// Geoapify y Open-Meteo no se usan aquí: solo se comprueba que quien no ha iniciado sesión no llega a ellos.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { crearApp } from '../src/app.js';
import { cargarConfig } from '../src/config.js';
import { hashClave, verificarClave } from '../src/servicios/claves.js';
import { crearSesiones } from '../src/servicios/sesiones.js';
import { abrirBaseDeDatos } from '../src/servicios/baseDatos.js';
import { sincronizarVehiculos } from '../src/servicios/vehiculosCsv.js';
import { crearVehiculos } from '../src/servicios/vehiculos.js';
import { escribirListado } from './ayudas/datos.js';

const listado = escribirListado();
const abiertos = [];
async function arrancar(extra = {}) {
  const config = cargarConfig({ DB_PATH: ':memory:', PORT: '0', CARGADORES_PATH: listado, LOG: '0', GEOAPIFY_API_KEY: 'GEO-SECRETA', GOOGLE_MAPS_API_KEY: 'GOOGLE-PUBLICA', ...extra }, '/no/existe/.env');
  const app = crearApp(config);
  await new Promise((r) => app.servidor.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + app.servidor.address().port;
  const a = { base, app, cerrar: () => new Promise((r) => { app.servidor.closeAllConnections?.(); app.servidor.close(r); }) };
  abiertos.push(a);
  return a;
}
after(async () => { for (const a of abiertos) await a.cerrar().catch(() => {}); });

const json = (base, ruta, metodo, cuerpo, cabeceras = {}) => fetch(base + ruta, { method: metodo, headers: { ...(cuerpo !== undefined ? { 'content-type': 'application/json' } : {}), ...cabeceras }, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo) });
const registro = (base, extra = {}) => json(base, '/api/registro', 'POST', { nombre: 'Lucía', apellidos: 'García López', email: 'lucia@correo.test', password: 'una-clave-larga-1', marca: 'Tesla', modelo: 'Model 3', anio: 2022, autonomia: 350, ...extra });
const entrar = (base, email = 'lucia@correo.test', password = 'una-clave-larga-1', cab = {}) => json(base, '/api/sesion', 'POST', { email, password }, cab);
const galleta = (r) => { const c = r.headers.get('set-cookie'); return c ? c.split(';')[0] : null; };
async function conSesion(base, extra = {}, login = {}) {
  assert.equal((await registro(base, extra)).status, 201);
  const r = await entrar(base, (extra.email || 'lucia@correo.test'), (extra.password || 'una-clave-larga-1'), login);
  assert.equal(r.status, 200);
  return { cookie: galleta(r), cuerpo: await r.json() };
}

// ---------- registro y acceso ----------
test('registro con un coche de la base de datos: se crea la cuenta, NO se inicia sesión sola, y al entrar llega el perfil con el autocompletado', async () => {
  const a = await arrancar();
  const r = await registro(a.base);
  assert.equal(r.status, 201); assert.equal(r.headers.get('set-cookie'), null);
  assert.equal((await json(a.base, '/api/sesion', 'GET')).status, 200);
  assert.deepEqual(await (await json(a.base, '/api/sesion', 'GET')).json(), { usuario: null });
  const e = await entrar(a.base); const j = await e.json();
  assert.equal(e.status, 200);
  assert.deepEqual(j.usuario, { nombre: 'Lucía', apellidos: 'García López', email: 'lucia@correo.test', vehiculo: { marca: 'Tesla', modelo: 'Model 3', anio: 2022, autonomia: 350, enchufe: 'CCS' } });
  assert.equal(j.enBaseDeDatos, true);
  assert.equal(j.autocompletado.modelo, 'Tesla Model 3'); assert.equal(j.autocompletado.enchufe, 'CCS'); assert.equal(j.autocompletado.autonomia, null); // el CSV no trae autonomía: no se inventa
  assert.ok(!JSON.stringify(j).includes('clave_hash') && !JSON.stringify(j).includes('scrypt'));
});

test('registro con un coche que NO está en la base de datos (marca o modelo escritos a mano): se registra y entra sin autocompletado', async () => {
  const a = await arrancar();
  for (const [i, v] of [{ marca: 'Marca Inventada', modelo: 'Modelo X1' }, { marca: 'Tesla', modelo: 'Roadster Raro' }, { marca: 'Tesla', modelo: 'Model 3', anio: 1995 }].entries()) {
    const email = 'a' + i + '@correo.test';
    const { cuerpo } = await conSesion(a.base, { email, ...v });
    assert.equal(cuerpo.enBaseDeDatos, false, JSON.stringify(v)); assert.equal(cuerpo.autocompletado, null);
    assert.equal(cuerpo.usuario.vehiculo.marca, v.marca); assert.equal(cuerpo.usuario.vehiculo.modelo, v.modelo);
  }
});

test('la cookie de sesión es HttpOnly y SameSite=Lax, y GET /api/sesion devuelve el perfil con ella', async () => {
  const a = await arrancar();
  await registro(a.base);
  const e = await entrar(a.base); const c = e.headers.get('set-cookie');
  assert.match(c, /^cv_sesion=[A-Za-z0-9_-]{43};/); assert.match(c, /HttpOnly/); assert.match(c, /SameSite=Lax/); assert.match(c, /Path=\//); assert.match(c, /Max-Age=2592000/);
  assert.doesNotMatch(c, /Secure/); // por http de prueba no lleva Secure
  const s = await (await json(a.base, '/api/sesion', 'GET', undefined, { cookie: galleta(e) })).json();
  assert.equal(s.usuario.email, 'lucia@correo.test');
});

test('la cookie lleva Secure con https detrás de un proxy de confianza o con COOKIE_SECURE=1, y no sin proxy de confianza', async () => {
  const p = await arrancar({ TRUST_PROXY: '1' }); await registro(p.base);
  assert.match((await entrar(p.base, undefined, undefined, { 'x-forwarded-proto': 'https' })).headers.get('set-cookie'), /; Secure/);
  assert.doesNotMatch((await entrar(p.base)).headers.get('set-cookie'), /Secure/);
  const f = await arrancar({ COOKIE_SECURE: '1' }); await registro(f.base);
  assert.match((await entrar(f.base)).headers.get('set-cookie'), /; Secure/);
  const n = await arrancar(); await registro(n.base); // sin TRUST_PROXY el encabezado de un cliente cualquiera no cuenta
  assert.doesNotMatch((await entrar(n.base, undefined, undefined, { 'x-forwarded-proto': 'https' })).headers.get('set-cookie'), /Secure/);
});

test('contraseña o correo incorrectos: mismo error 401 en los dos casos (no se sabe quién tiene cuenta)', async () => {
  const a = await arrancar(); await registro(a.base);
  const mala = await entrar(a.base, 'lucia@correo.test', 'otra-clave-distinta'), noExiste = await entrar(a.base, 'nadie@correo.test', 'una-clave-larga-1');
  assert.equal(mala.status, 401); assert.equal(noExiste.status, 401);
  const [m, n] = [await mala.json(), await noExiste.json()];
  assert.deepEqual(m, n); assert.equal(m.error.codigo, 'credenciales'); assert.equal(mala.headers.get('set-cookie'), null);
});

test('el correo no distingue mayúsculas, y un correo repetido da 409 en el campo email', async () => {
  const a = await arrancar();
  assert.equal((await registro(a.base, { email: 'Lucia@Correo.TEST' })).status, 201);
  const otra = await registro(a.base, { email: 'LUCIA@correo.test' }); const j = await otra.json();
  assert.equal(otra.status, 409); assert.equal(j.error.campo, 'email');
  assert.equal((await entrar(a.base, '  LUCIA@correo.test ')).status, 200);
});

test('validación del registro: cada error dice el campo y no se crea la cuenta', async () => {
  const a = await arrancar();
  const casos = [
    [{ nombre: '' }, 'nombre'], [{ nombre: 'x'.repeat(61) }, 'nombre'], [{ apellidos: '   ' }, 'apellidos'], [{ email: 'sin-arroba' }, 'email'], [{ email: 'a@b' }, 'email'],
    [{ password: 'corta1' }, 'password'], [{ password: '12345678' }, 'password'], [{ password: 'x'.repeat(129) }, 'password'], [{ marca: '' }, 'marca'], [{ modelo: '' }, 'modelo'],
    [{ anio: 1800 }, 'anio'], [{ anio: 2999 }, 'anio'], [{ anio: 'abcd' }, 'anio'], [{ anio: 20.5 }, 'anio'], [{ nombre: 'Ana\u0000' }, 'nombre'], [{ nombre: 5 }, 'nombre']
  ];
  for (const [extra, campo] of casos) {
    const r = await registro(a.base, { email: 'v' + Math.random().toString(36).slice(2) + '@correo.test', ...extra }); const j = await r.json();
    assert.equal(r.status, 400, JSON.stringify(extra)); assert.equal(j.error.campo, campo, JSON.stringify(extra)); assert.ok(j.error.mensaje.length > 5);
  }
  assert.equal(a.app.db.prepare('SELECT COUNT(*) AS n FROM usuarios').get().n, 0);
  assert.equal((await json(a.base, '/api/registro', 'POST', [1, 2])).status, 400);
  assert.equal((await registro(a.base, { anio: '2021' })).status, 201); // el año también se acepta escrito como texto
});

test('la contraseña no se guarda: solo su huella scrypt, distinta aunque dos personas usen la misma, y la sesión solo como SHA-256', async () => {
  const a = await arrancar();
  const { cookie } = await conSesion(a.base, { email: 'uno@correo.test' }); await conSesion(a.base, { email: 'dos@correo.test' });
  const filas = a.app.db.prepare('SELECT email, clave_hash FROM usuarios ORDER BY id').all();
  assert.match(filas[0].clave_hash, /^scrypt\$32768\$8\$3\$/); assert.ok(!filas[0].clave_hash.includes('una-clave-larga-1'));
  assert.notEqual(filas[0].clave_hash, filas[1].clave_hash);
  const token = cookie.split('=')[1]; const guardados = a.app.db.prepare('SELECT token_hash FROM sesiones').all().map((s) => s.token_hash);
  assert.equal(guardados.length, 2); assert.ok(!guardados.includes(token)); assert.ok(guardados.every((h) => /^[0-9a-f]{64}$/.test(h)));
});

test('al entrar de nuevo la sesión anterior de ese navegador deja de valer; al salir, la cookie se borra y la sesión también', async () => {
  const a = await arrancar(); const { cookie: c1 } = await conSesion(a.base);
  const r2 = await entrar(a.base, undefined, undefined, { cookie: c1 }); const c2 = galleta(r2);
  assert.notEqual(c1, c2);
  assert.deepEqual(await (await json(a.base, '/api/sesion', 'GET', undefined, { cookie: c1 })).json(), { usuario: null });
  const sal = await json(a.base, '/api/sesion', 'DELETE', undefined, { cookie: c2 });
  assert.equal(sal.status, 200); assert.match(sal.headers.get('set-cookie'), /Max-Age=0/);
  assert.equal((await json(a.base, '/api/config', 'GET', undefined, { cookie: c2 })).status, 401);
  assert.equal(a.app.db.prepare('SELECT COUNT(*) AS n FROM sesiones').get().n, 0);
});

// ---------- quien no ha iniciado sesión ----------
test('sin sesión no se llega a nada de la aplicación (ni a la clave del mapa), pero sí a lo público', async () => {
  const a = await arrancar();
  const cerradas = [['GET', '/api/config'], ['GET', '/api/lugares?texto=Madrid'], ['POST', '/api/viajes', {}], ['POST', '/api/tiempo', {}], ['POST', '/api/desvios', {}]];
  for (const [m, ruta, cuerpo] of cerradas) {
    const r = await json(a.base, ruta, m, cuerpo); const t = await r.text();
    assert.equal(r.status, 401, m + ' ' + ruta); assert.equal(JSON.parse(t).error.codigo, 'sin-sesion'); assert.ok(!t.includes('GOOGLE-PUBLICA') && !t.includes('GEO-SECRETA'));
  }
  for (const ruta of ['/api/salud', '/api/sesion', '/api/vehiculos/marcas', '/api/vehiculos/modelos?marca=Tesla', '/api/vehiculos/coincidencia?marca=Tesla&modelo=Model%203&anio=2022']) assert.equal((await json(a.base, ruta, 'GET')).status, 200, ruta);
  assert.equal((await json(a.base, '/api/config', 'GET', undefined, { cookie: 'cv_sesion=' + 'A'.repeat(43) })).status, 401); // una cookie inventada tampoco vale
  assert.equal((await json(a.base, '/api/config', 'GET', undefined, { cookie: 'cv_sesion=basura' })).status, 401);
  assert.equal((await json(a.base, '/api/nada', 'GET')).status, 404);
});

test('con sesión, la configuración llega (con la clave del mapa y nunca la de Geoapify)', async () => {
  const a = await arrancar(); const { cookie } = await conSesion(a.base);
  const r = await json(a.base, '/api/config', 'GET', undefined, { cookie }); const t = await r.text();
  assert.equal(r.status, 200); assert.equal(JSON.parse(t).googleMapsApiKey, 'GOOGLE-PUBLICA'); assert.ok(!t.includes('GEO-SECRETA'));
});

// ---------- protección contra intentos y peticiones de otras webs ----------
test('tras 5 contraseñas falladas la cuenta se bloquea un rato (incluso con la contraseña buena) y la respuesta lleva Retry-After', async () => {
  const a = await arrancar(); await registro(a.base);
  for (let i = 0; i < 5; i++) assert.equal((await entrar(a.base, undefined, 'mala-clave-' + i)).status, 401);
  const r = await entrar(a.base); const j = await r.json();
  assert.equal(r.status, 429); assert.ok(Number(r.headers.get('retry-after')) > 0); assert.equal(j.error.codigo, 'demasiados-intentos'); assert.match(j.error.mensaje, /min/);
  assert.equal((await entrar(a.base, 'otra@correo.test', 'x-clave-larga-1')).status, 401); // otra cuenta, desde la misma conexión, aún puede intentarlo
});

test('un acierto borra los fallos anteriores de esa cuenta', async () => {
  const a = await arrancar(); await registro(a.base);
  for (let i = 0; i < 4; i++) await entrar(a.base, undefined, 'mala-clave-' + i);
  assert.equal((await entrar(a.base)).status, 200);
  for (let i = 0; i < 4; i++) assert.equal((await entrar(a.base, undefined, 'mala-clave-' + i)).status, 401);
});

test('límite de cuentas creadas por hora desde una misma conexión', async () => {
  const a = await arrancar({ REGISTROS_HORA_IP: '3' });
  for (let i = 0; i < 3; i++) assert.equal((await registro(a.base, { email: 'r' + i + '@correo.test' })).status, 201);
  const r = await registro(a.base, { email: 'r9@correo.test' }); assert.equal(r.status, 429); assert.ok(Number(r.headers.get('retry-after')) > 0);
});

test('una petición que cambia algo y viene de otra web (Origin ajeno) se rechaza; la de esta misma página, no', async () => {
  const a = await arrancar(); const { cookie } = await conSesion(a.base);
  const ajeno = await json(a.base, '/api/viajes', 'POST', {}, { cookie, origin: 'https://malo.test' });
  assert.equal(ajeno.status, 403); assert.equal((await ajeno.json()).error.codigo, 'origen');
  assert.equal((await json(a.base, '/api/sesion', 'DELETE', undefined, { cookie: galleta(await entrar(a.base)), origin: 'https://malo.test' })).status, 403);
  assert.equal((await json(a.base, '/api/registro', 'POST', {}, { origin: 'null' })).status, 403);
  const propio = await json(a.base, '/api/viajes', 'POST', {}, { cookie, origin: a.base });
  assert.notEqual(propio.status, 403); assert.notEqual(propio.status, 401);
});

test('los POST tienen que ser JSON (un formulario de otra web no lo es), y las respuestas no se pueden meter en un iframe', async () => {
  const a = await arrancar(); const { cookie } = await conSesion(a.base);
  const r = await fetch(a.base + '/api/viajes', { method: 'POST', headers: { cookie, 'content-type': 'text/plain' }, body: '{}' });
  assert.equal(r.status, 415);
  const f = await fetch(a.base + '/api/viajes', { method: 'POST', headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' }, body: 'a=1' });
  assert.equal(f.status, 415);
  assert.equal((await fetch(a.base + '/api/salud')).headers.get('x-frame-options'), 'DENY');
});

// ---------- que los datos duran entre sesiones ----------
test('los datos del perfil siguen ahí después de parar y volver a arrancar el servidor (base de datos en archivo)', async () => {
  const carpeta = mkdtempSync(join(tmpdir(), 'cv-db-')), ruta = join(carpeta, 'cargaviaje.db');
  let a = await arrancar({ DB_PATH: ruta });
  const { cookie } = await conSesion(a.base, { marca: 'Renault', modelo: 'Zoe', anio: 2021 });
  await a.cerrar();
  a = await arrancar({ DB_PATH: ruta }); // otro arranque: mismo archivo
  const s = await (await json(a.base, '/api/sesion', 'GET', undefined, { cookie })).json(); // incluso la sesión sigue valiendo
  assert.equal(s.usuario.email, 'lucia@correo.test'); assert.deepEqual(s.usuario.vehiculo, { marca: 'Renault', modelo: 'Zoe', anio: 2021, autonomia: 350, enchufe: 'CCS' }); // Zoe cambió de enchufe entre generaciones: el año (2021) desempata
  const e = await (await entrar(a.base)).json();
  assert.equal(e.usuario.nombre, 'Lucía'); assert.equal(e.autocompletado.modelo, 'Renault Zoe');
  assert.equal(a.app.db.prepare('SELECT COUNT(*) AS n FROM marcas').get().n, 30); // y la base de vehículos no se duplica
  assert.equal((await registro(a.base)).status, 409);
});

test('las sesiones caducan, se renuevan mientras se usan y se limpian las caducadas', () => {
  const db = abrirBaseDeDatos(':memory:'); db.exec("INSERT INTO usuarios (email, nombre, apellidos, clave_hash, vehiculo_marca, vehiculo_modelo, vehiculo_anio, creado_en) VALUES ('a@a.test','A','B','x','M','N',2020,'2026-01-01')");
  let t = 1_000_000_000_000; const s = crearSesiones(db, { dias: 30, ahora: () => t });
  const tk = s.crear(1); assert.equal(s.usuarioDe(tk).email, 'a@a.test');
  t += 10 * 86400000; assert.ok(s.usuarioDe(tk)); // a los 10 días sigue (y se renueva)
  t += 29 * 86400000; assert.ok(s.usuarioDe(tk), 'se renovó, así que a los 39 días sigue');
  t += 31 * 86400000; assert.equal(s.usuarioDe(tk), null, 'sin usarla 31 días caduca');
  const t2 = s.crear(1); t += 31 * 86400000; assert.equal(s.limpiar(), 1); assert.equal(s.usuarioDe(t2), null);
  assert.equal(s.usuarioDe(undefined), null); assert.equal(s.usuarioDe('corto'), null);
});

test('claves: huella con scrypt, comprueba bien, rechaza la mala, formatos raros y parámetros absurdos', async () => {
  const h = await hashClave('mi clave ñandú 123'), h2 = await hashClave('mi clave ñandú 123');
  assert.notEqual(h, h2); assert.match(h, /^scrypt\$32768\$8\$3\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/);
  assert.equal(await verificarClave('mi clave ñandú 123', h), true); assert.equal(await verificarClave('mi clave ñandú 124', h), false);
  assert.equal(await verificarClave('x', 'texto-cualquiera'), false); assert.equal(await verificarClave('x', 'scrypt$9999999999$8$3$AA$AA'), false); assert.equal(await verificarClave('x', ''), false);
  assert.equal(await verificarClave('é', await hashClave('é')), true); // la misma letra escrita de dos formas (compuesta o con acento aparte) es la misma contraseña
  assert.equal(await verificarClave('é', await hashClave('é')), true);
});

// ---------- base de datos de vehículos ----------
test('GET /api/vehiculos/marcas: las 30 marcas del CSV, ordenadas, con su número de modelos', async () => {
  const a = await arrancar(); const j = await (await json(a.base, '/api/vehiculos/marcas', 'GET')).json();
  assert.equal(j.marcas.length, 30); assert.deepEqual(j.marcas.map((m) => m.nombre), [...j.marcas.map((m) => m.nombre)].sort((x, y) => x.localeCompare(y, 'es')));
  assert.ok(j.marcas.every((m) => m.modelos > 0)); assert.equal(j.marcas.reduce((n, m) => n + m.modelos, 0), 155);
});

test('GET /api/vehiculos/modelos: solo los modelos de esa marca (con su tipo, conectores y periodos); una marca desconocida no es un error', async () => {
  const a = await arrancar();
  const t = await (await json(a.base, '/api/vehiculos/modelos?marca=' + encodeURIComponent('  tesla '), 'GET')).json();
  assert.equal(t.enBaseDeDatos, true); assert.deepEqual(t.modelos.map((m) => m.nombre), ['Model 3', 'Model S', 'Model X', 'Model Y']);
  assert.deepEqual(t.modelos[0].generaciones.map((g) => [g.periodo, g.conectorAc, g.conectorDc]), [['2019-2023', 'TYPE2', 'CCS2'], ['2023-actual', 'TYPE2', 'CCS2']]);
  const todas = await Promise.all((await (await json(a.base, '/api/vehiculos/marcas', 'GET')).json()).marcas.map(async (m) => (await json(a.base, '/api/vehiculos/modelos?marca=' + encodeURIComponent(m.nombre), 'GET')).json()));
  assert.ok(todas.every((x) => x.enBaseDeDatos && x.modelos.length > 0));
  const nombres = todas.flatMap((x) => x.modelos.map((m) => m.nombre)); assert.equal(nombres.length, 155); assert.ok(!t.modelos.some((m) => m.nombre === 'Zoe'));
  for (const marca of ['Marca Rara', '', 'x'.repeat(500)]) { const r = await json(a.base, '/api/vehiculos/modelos?marca=' + encodeURIComponent(marca), 'GET'); const j = await r.json(); assert.equal(r.status, 200); assert.equal(j.enBaseDeDatos, false); assert.deepEqual(j.modelos, []); }
});

test('GET /api/vehiculos/coincidencia: marca + modelo + año válidos rellenan; año fuera de las generaciones, modelo o marca desconocidos no (y dicen por qué)', async () => {
  const a = await arrancar(); const q = (m, o, y) => json(a.base, '/api/vehiculos/coincidencia?marca=' + encodeURIComponent(m) + '&modelo=' + encodeURIComponent(o) + '&anio=' + y, 'GET').then((r) => r.json());
  const ok = await q('Nissan', 'Leaf', 2020); assert.equal(ok.valido, true); assert.equal(ok.autocompletado.enchufe, 'CHAdeMO'); assert.equal(ok.autocompletado.modelo, 'Nissan Leaf'); assert.equal(ok.autocompletado.autonomia, null);
  assert.equal((await q('renault', 'ZOE', 2019)).autocompletado.enchufe, 'T2');
  assert.deepEqual(await q('Tesla', 'Model 3', 1995), { valido: false, motivo: 'anio', autocompletado: null });
  assert.deepEqual(await q('Tesla', 'Cybertruck', 2024), { valido: false, motivo: 'modelo', autocompletado: null });
  assert.deepEqual(await q('Zzz', 'Uno', 2024), { valido: false, motivo: 'marca', autocompletado: null });
  assert.equal((await q('Tesla', 'Model 3', 'abc')).motivo, 'anio');
});

// ---------- el CSV ----------
const ENC = 'prioridad_marca;marca;modelo;generacion_periodo;tipo_vehiculo;conector_ac;conector_dc;potencia_ac_max_kw;potencia_dc_max_kw;notas';
function csv(lineas, enc = ENC) { const d = mkdtempSync(join(tmpdir(), 'cv-csv-')), r = join(d, 'v.csv'); writeFileSync(r, [enc, ...lineas].join('\n') + '\n'); return r; }

test('CSV propio: sin autonomía no se inventa; con una columna autonomia_km se usa; filas repetidas o rotas se descartan sin romper el resto', () => {
  const db = abrirBaseDeDatos(':memory:');
  const avisos = []; const r = csv(['1;Marca A;Uno;2020-actual;BEV;TYPE2;CCS2;11;100;', '1;Marca A;Uno;2020-actual;BEV;TYPE2;CCS2;11;100;', '1;Marca A;Dos;2018-2021;BEV;TYPE2;CHADEMO;7;50;', '1;Marca B;;2020-actual;BEV;TYPE2;CCS2;11;100;']);
  const s = sincronizarVehiculos(db, r, { aviso: (m) => avisos.push(m) });
  assert.equal(s.estado, 'importado'); assert.equal(s.filas, 2); assert.ok(s.errores.length >= 1);
  const v = crearVehiculos(db, { anioActual: () => 2026 });
  assert.deepEqual(v.marcas().map((m) => m.nombre), ['Marca A']);
  assert.equal(v.autocompletado(v.buscar({ marca: 'Marca A', modelo: 'Uno', anio: 2021 })).autonomia, null);
  const r2 = csv(['1;Marca A;Uno;2020-actual;BEV;TYPE2;CCS2;11;100;;380'], ENC + ';autonomia_km');
  sincronizarVehiculos(db, r2); assert.equal(v.autocompletado(v.buscar({ marca: 'Marca A', modelo: 'Uno', anio: 2021 })).autonomia, 380);
  assert.equal(sincronizarVehiculos(db, r2).estado, 'al-dia'); // mismo archivo: no se vuelve a cargar
});

test('sin CSV de vehículos (o con uno vacío) el servidor arranca igual, no hay marcas y se puede registrar a mano', async () => {
  const a = await arrancar({ VEHICULOS_CSV: '/no/existe.csv' });
  assert.equal((await (await json(a.base, '/api/vehiculos/marcas', 'GET')).json()).marcas.length, 0);
  const { cuerpo } = await conSesion(a.base, { marca: 'Lo Que Sea', modelo: 'Mi Coche' });
  assert.equal(cuerpo.enBaseDeDatos, false); assert.equal(cuerpo.autocompletado, null);
  const b = await arrancar({ VEHICULOS_CSV: csv([]) });
  assert.equal((await registro(b.base)).status, 201);
});

test('volver a cargar el CSV no toca a los usuarios', async () => {
  const a = await arrancar(); await conSesion(a.base);
  sincronizarVehiculos(a.app.db, './data/vehiculos.csv', { forzar: true, aviso: () => {} });
  assert.equal(a.app.db.prepare('SELECT COUNT(*) AS n FROM usuarios').get().n, 1); assert.equal(a.app.db.prepare('SELECT COUNT(*) AS n FROM sesiones').get().n, 1);
  assert.equal(a.app.db.prepare('SELECT COUNT(*) AS n FROM modelos').get().n, 155);
});

// ---------- versión 26: autonomía y enchufe del coche en el perfil ----------
test('la autonomía es obligatoria al registrarse: vacía, ausente, fuera de 30 a 1.000 km, con decimales o con letras → 400 en el campo «autonomia» y no se crea la cuenta', async () => {
  const a = await arrancar();
  const mal = [undefined, null, '', '   ', 29, 1001, 0, -5, '29', '1001', '300,5', 300.5, 'abc', '3e2', [300], { n: 300 }, true];
  for (const autonomia of mal) {
    const r = await registro(a.base, { autonomia }); const j = await r.json();
    assert.equal(r.status, 400, JSON.stringify(autonomia)); assert.equal(j.error.campo, 'autonomia', JSON.stringify(autonomia));
  }
  const sin = await json(a.base, '/api/registro', 'POST', { nombre: 'Lucía', apellidos: 'G', email: 'lucia@correo.test', password: 'una-clave-larga-1', marca: 'Tesla', modelo: 'Model 3', anio: 2022 });
  assert.equal(sin.status, 400); assert.equal((await sin.json()).error.mensaje, 'Escribe la autonomía de tu coche, en km.');
  assert.equal((await (await registro(a.base, { autonomia: 5000 })).json()).error.mensaje, 'La autonomía tiene que estar entre 30 y 1.000 km.');
  assert.equal(a.app.db.prepare('SELECT COUNT(*) AS n FROM usuarios').get().n, 0, 'ningún intento fallido crea la cuenta');
  for (const [i, autonomia] of [30, 1000, '280', ' 410 '].entries()) assert.equal((await registro(a.base, { email: 'ok' + i + '@correo.test', autonomia })).status, 201, String(autonomia));
});

test('la autonomía y el enchufe se guardan en el perfil y llegan al entrar y en cada consulta de la sesión; el enchufe lo decide el servidor con la base de datos, no la página', async () => {
  const a = await arrancar();
  // la página «manda» CHAdeMO para un Tesla: se ignora (esa casilla no es editable)
  const { cookie, cuerpo } = await conSesion(a.base, { autonomia: '410', enchufe: 'CHAdeMO' });
  assert.equal(cuerpo.usuario.vehiculo.autonomia, 410); assert.equal(cuerpo.usuario.vehiculo.enchufe, 'CCS');
  const s = await (await json(a.base, '/api/sesion', 'GET', undefined, { cookie })).json();
  assert.deepEqual(s.usuario.vehiculo, { marca: 'Tesla', modelo: 'Model 3', anio: 2022, autonomia: 410, enchufe: 'CCS' });
  const fila = a.app.db.prepare('SELECT vehiculo_autonomia AS a, vehiculo_enchufe AS e FROM usuarios').get();
  assert.equal(fila.a, 410); assert.equal(fila.e, 'CCS');
  assert.ok(!JSON.stringify(s).includes('clave_hash'));
});

test('el enchufe del perfil sale de la base de datos por marca y modelo (el año solo desempata): CCS, CHAdeMO, Tipo 2; vacío si el coche no está en ella o no hay un enchufe único', async () => {
  const a = await arrancar();
  const casos = [
    ['Tesla', 'Model 3', 2022, 'CCS'], ['Nissan', 'Leaf', 2020, 'CHAdeMO'], ['renault', 'ZOE', 2019, 'T2'], ['Renault', 'Zoe', 2021, 'CCS'],
    ['Marca Inventada', 'Modelo X1', 2022, null], ['Tesla', 'Roadster Raro', 2022, null], ['Renault', 'Zoe', 1995, null]
  ];
  for (const [i, [marca, modelo, anio, esperado]] of casos.entries()) {
    const email = 'e' + i + '@correo.test';
    const { cuerpo } = await conSesion(a.base, { email, marca, modelo, anio });
    assert.equal(cuerpo.usuario.vehiculo.enchufe, esperado, marca + ' ' + modelo + ' ' + anio);
    assert.equal(cuerpo.usuario.vehiculo.autonomia, 350);
  }
});

test('/api/vehiculos/modelos da el enchufe de cada modelo cuando es el mismo en todas sus generaciones (el registro lo enseña al elegir el modelo) y null cuando cambia', async () => {
  const a = await arrancar();
  const t = await (await json(a.base, '/api/vehiculos/modelos?marca=Tesla', 'GET')).json();
  assert.equal(t.modelos.find((m) => m.nombre === 'Model 3').enchufe, 'CCS');
  const r = await (await json(a.base, '/api/vehiculos/modelos?marca=Renault', 'GET')).json();
  assert.equal(r.modelos.find((m) => m.nombre === 'Zoe').enchufe, null);
  const n = await (await json(a.base, '/api/vehiculos/modelos?marca=Nissan', 'GET')).json();
  assert.equal(n.modelos.find((m) => m.nombre === 'Leaf').enchufe, 'CHAdeMO');
  // de los 155 modelos del CSV, solo uno cambia de enchufe entre generaciones
  const marcas = (await (await json(a.base, '/api/vehiculos/marcas', 'GET')).json()).marcas;
  let total = 0, sinEnchufe = [];
  for (const m of marcas) for (const o of (await (await json(a.base, '/api/vehiculos/modelos?marca=' + encodeURIComponent(m.nombre), 'GET')).json()).modelos) { total++; if (!o.enchufe) sinEnchufe.push(m.nombre + ' ' + o.nombre); }
  assert.equal(total, 155); assert.deepEqual(sinEnchufe, ['Renault Zoe']);
});

test('una base de datos de la versión 25 (sin las columnas nuevas) se actualiza sola al arrancar: las cuentas anteriores quedan con autonomía y enchufe vacíos y siguen entrando', async () => {
  const carpeta = mkdtempSync(join(tmpdir(), 'cv-db26-')), ruta = join(carpeta, 'cargaviaje.db');
  // una base «de la v25»: la tabla usuarios sin las dos columnas
  const vieja = new DatabaseSync(ruta);
  vieja.exec(`CREATE TABLE usuarios (id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE, nombre TEXT NOT NULL, apellidos TEXT NOT NULL, clave_hash TEXT NOT NULL, vehiculo_marca TEXT NOT NULL, vehiculo_modelo TEXT NOT NULL, vehiculo_anio INTEGER NOT NULL, creado_en TEXT NOT NULL, ultimo_acceso TEXT)`);
  vieja.prepare('INSERT INTO usuarios (email, nombre, apellidos, clave_hash, vehiculo_marca, vehiculo_modelo, vehiculo_anio, creado_en) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run('vieja@correo.test', 'Vieja', 'Cuenta', await hashClave('una-clave-larga-1'), 'Tesla', 'Model 3', 2022, '2026-11-01T10:00:00.000Z');
  vieja.close();
  const a = await arrancar({ DB_PATH: ruta });
  const cols = a.app.db.prepare('PRAGMA table_info(usuarios)').all().map((c) => c.name);
  assert.ok(cols.includes('vehiculo_autonomia') && cols.includes('vehiculo_enchufe'));
  const e = await entrar(a.base, 'vieja@correo.test'); const j = await e.json();
  assert.equal(e.status, 200); assert.deepEqual(j.usuario.vehiculo, { marca: 'Tesla', modelo: 'Model 3', anio: 2022, autonomia: null, enchufe: null });
  assert.equal(j.autocompletado.enchufe, 'CCS'); // la pantalla principal sigue sacándolo de la base de datos de vehículos, como antes
  assert.equal((await registro(a.base, { email: 'nueva@correo.test', autonomia: 300 })).status, 201); // y las cuentas nuevas ya guardan los dos datos
  assert.equal(a.app.db.prepare("SELECT vehiculo_autonomia AS a FROM usuarios WHERE email = 'nueva@correo.test'").get().a, 300);
});
