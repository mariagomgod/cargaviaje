// Lo que se recuerda en el navegador (solo en este navegador y este dispositivo): el último viaje (y, si había una ruta en pantalla, lo mínimo para volver a pedirla), el modo accesible y si la leyenda del mapa estaba abierta o cerrada.
// Si el navegador no deja guardar, no pasa nada.
const CLAVE_VIAJE = 'planificadorVE_ultimoViaje';
const CLAVE_MODO = 'planificadorVE_modoAccesible';
const CLAVE_LEYENDA = 'planificadorVE_leyendaCerrada';

// Un sitio elegido de la lista solo vale si lo que hay escrito sigue siendo lo que se eligió y las coordenadas son de la zona (España, Portugal, Gibraltar).
// El servidor lo vuelve a comprobar: aquí solo sirve para saber si se puede enseñar «Elegido: …».
export function lugarValido(x, texto) {
  return !!x && typeof x === 'object' && x.texto === texto && typeof x.nombre === 'string' && x.nombre.length <= 300 &&
    typeof x.lat === 'number' && typeof x.lon === 'number' && x.lat > 26 && x.lat < 45 && x.lon > -20 && x.lon < 6;
}

// El último viaje es de una persona: si otra inicia sesión en este mismo navegador no ve el de la anterior.
// v.r (opcional) es la ruta que había en pantalla: { t: 1, o, d, el, b, i }
//   o y d: los sitios tal como los encontró el servidor · el: las paradas que la persona eligió (número de cargador o null)
//   b e i: identificadores de la búsqueda y de la ruta (solo para que la analítica siga siendo la de ese mismo viaje)
// No se guardan la ruta dibujada ni los cargadores: al volver a abrir la página se piden otra vez al servidor.
export function guardarViaje(v, persona) {
  try { localStorage.setItem(CLAVE_VIAJE, JSON.stringify({ ...v, u: persona })); } catch { /* sin almacenamiento */ }
}

// Lo que se guardó de la ruta, o null si no hay o no es de fiar (entonces solo se recupera el formulario, como siempre).
function rutaGuardada(r, v) {
  if (!r || typeof r !== 'object' || r.t !== 1) return null;
  const sitio = (x, texto) => (lugarValido(x, texto) ? { texto: x.texto, lat: x.lat, lon: x.lon, nombre: x.nombre, pais: typeof x.pais === 'string' && x.pais.length <= 3 ? x.pais : '' } : null);
  const origen = sitio(r.o, v.o), destino = sitio(r.d, v.d);
  const elecciones = Array.isArray(r.el) && r.el.length <= 60 && r.el.every((n) => n === null || (Number.isInteger(n) && n >= 0)) ? r.el.slice() : null;
  if (!origen || !destino || !elecciones) return null;
  const id = (x) => (typeof x === 'string' && /^[0-9a-zA-Z-]{8,64}$/.test(x) ? x : null);
  return { origen, destino, elecciones, busqueda: id(r.b), ruta: id(r.i) };
}

// Devuelve { origen, destino, autonomia, bateria, enchufe, potencia, modelo, elegidoOrigen, elegidoDestino, ruta } o null.
// ruta: { origen, destino, elecciones, busqueda, ruta } si había una ruta en pantalla, y si no null.
export function recuperarViaje(persona) {
  try {
    const v = JSON.parse(localStorage.getItem(CLAVE_VIAJE) || 'null');
    if (!v || !persona || v.u !== persona || typeof v.o !== 'string' || typeof v.d !== 'string' || !v.o || !v.d || v.o.length > 120 || v.d.length > 120) return null;
    if (!(v.a >= 30 && v.a <= 1000) || ['CCS', 'T2', 'CHAdeMO'].indexOf(v.e) < 0 || ['0', '50', '100', '150'].indexOf(String(v.p)) < 0) return null;
    if (v.b !== undefined && !(typeof v.b === 'number' && v.b >= 0 && v.b <= 100 && Math.floor(v.b) === v.b)) return null; // viajes guardados antes de existir la batería: 100 %
    const elegido = (x, texto) => (lugarValido(x, texto) ? { texto: x.texto, lat: x.lat, lon: x.lon, nombre: x.nombre, pais: typeof x.pais === 'string' && x.pais.length <= 3 ? x.pais : '' } : null);
    return { origen: v.o, destino: v.d, autonomia: v.a, bateria: v.b === undefined ? 100 : v.b, enchufe: v.e, potencia: String(v.p), modelo: typeof v.m2 === 'string' && v.m2.length <= 80 ? v.m2 : null, elegidoOrigen: elegido(v.oc, v.o), elegidoDestino: elegido(v.dc, v.d), ruta: rutaGuardada(v.r, v) };
  } catch { return null; }
}

export function leerModoAccesible() {
  try { return localStorage.getItem(CLAVE_MODO) === '1'; } catch { return false; }
}
export function guardarModoAccesible(si) {
  try { localStorage.setItem(CLAVE_MODO, si ? '1' : '0'); } catch { /* sin almacenamiento */ }
}

// La leyenda del mapa («Colores del mapa»): en pantalla ancha empieza cerrada, y si la persona la abre o la cierra se queda así al volver a abrir la página.
// Se guarda '1' (cerrada) o '0' (abierta); si no hay nada guardado, cerrada.
export function leerLeyendaCerrada() {
  try { return localStorage.getItem(CLAVE_LEYENDA) !== '0'; } catch { return true; }
}
export function guardarLeyendaCerrada(si) {
  try { localStorage.setItem(CLAVE_LEYENDA, si ? '1' : '0'); } catch { /* sin almacenamiento */ }
}
