// Avisos de analítica: la página cuenta al servidor lo que hace la persona (empezar una búsqueda, ruta planificada, cargador elegido…) y el servidor
// decide qué manda a Mixpanel (ver backend/src/servicios/analitica.js). Aquí no hay ninguna clave ni ninguna conexión directa con Mixpanel.
// Regla de oro: la analítica NUNCA puede estropear lo que ve o hace la persona. Todo va dentro de try/catch y no espera ninguna respuesta.
import { api, ErrorApp } from './api.js';

// Identificador al azar (de una búsqueda o de una ruta). Si el navegador no tiene crypto.randomUUID (por ejemplo, entrando por http desde otro equipo), se hace a mano.
export function nuevoId() {
  const c = globalThis.crypto;
  try { if (c && typeof c.randomUUID === 'function') return c.randomUUID(); } catch { /* se hace a mano */ }
  const b = new Uint8Array(16);
  if (c && typeof c.getRandomValues === 'function') c.getRandomValues(b); else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

// Avisa al servidor sin esperar y sin molestar: si falla, no pasa nada.
export function enviarEvento(nombre, propiedades) {
  try { api.evento(nombre, propiedades).catch(() => {}); } catch { /* la analítica no puede romper nada */ }
}

// Una búsqueda que falla: ¿es «no hay resultado» (el sitio no existe, no hay carretera…) o un fallo técnico (sin conexión, servidor, servicio externo)?
const SIN_RESULTADOS = { 'no-encontrado': 'lugar_no_encontrado', 'mismo-sitio': 'mismo_sitio', 'sin-ruta': 'sin_ruta', barco: 'ferry', zonas: 'fuera_de_zona' };
const CODIGOS_EXTERNOS = ['sin-conexion', 'clave', 'servicio', 'respuesta', 'sin-clave'];
export function clasificarFallo(e) {
  if (e instanceof ErrorApp && Object.prototype.hasOwnProperty.call(SIN_RESULTADOS, e.codigo)) return { evento: 'route_search_no_results', motivo: SIN_RESULTADOS[e.codigo] };
  if (!(e instanceof ErrorApp) || e.codigo === 'sin-servidor') return { evento: 'route_search_error', motivo: 'sin_conexion' };
  if ([502, 503, 504].includes(e.status) || CODIGOS_EXTERNOS.includes(e.codigo)) return { evento: 'route_search_error', motivo: 'servicio_externo' };
  if (e.status >= 500) return { evento: 'route_search_error', motivo: 'servidor' };
  return { evento: 'route_search_error', motivo: 'otro' };
}
