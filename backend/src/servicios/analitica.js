// Analítica de producto con Mixpanel. Aquí está TODO lo que sale de la app hacia Mixpanel: qué eventos existen, qué propiedades lleva cada uno
// y cómo se envían. Sin librerías externas: se usa la API de envío de Mixpanel (POST /track) con el «fetch» que ya trae Node.
//
// Reglas de privacidad (se cumplen aquí y están probadas en test/analitica.test.js):
//   · Mixpanel nunca recibe nombre, apellidos, correo, contraseña, IP, ni texto escrito por la persona (ni siquiera los sitios de origen y destino).
//   · La persona se identifica con un identificador al azar (ver analiticaUsuarios.js) que no se puede deducir de nada suyo.
//   · Cada evento admite solo las propiedades del plan de seguimiento de abajo: cualquier otra cosa se rechaza.
//
// Tres modos: «mixpanel» (hay MIXPANEL_TOKEN), «consola» (ANALITICA_CONSOLA=1: los eventos se escriben en la consola del servidor, para ver qué se mediría
// sin tener cuenta) y «apagada» (no hay ninguno de los dos: no se hace nada y la app funciona igual).
import { randomUUID } from 'node:crypto';
import { ErrorApp } from '../dominio/errores.js';
import { ENCHUFES, POTENCIAS } from '../dominio/validacion.js';

export const VERSION_APP = '26'; // la versión de la app que manda cada evento (así en Mixpanel se distinguen los datos de cada versión)

// ---------- comprobaciones de cada propiedad: devuelven el valor limpio, o undefined si no vale ----------
export const comprueba = {
  numero: (min, max) => (v) => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? Math.round(v * 100) / 100 : undefined),
  entero: (min, max) => (v) => (Number.isInteger(v) && v >= min && v <= max ? v : undefined),
  booleano: (v) => (typeof v === 'boolean' ? v : undefined),
  uno: (lista) => (v) => (lista.includes(v) ? v : undefined),
  id: (v) => (typeof v === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(v) ? v : undefined) // identificadores de búsqueda y de ruta (los crea la página, al azar)
};
const { numero, entero, booleano, uno, id } = comprueba;

// ---------- el plan de seguimiento: lo que la PÁGINA puede avisar al servidor ----------
// (user_registered, user_logged_in y charger_availability_feedback los crea el propio servidor; la página no puede mandarlos.)
// Cada entrada: propiedades que acepta (y cómo se comprueban) y cuáles son obligatorias.
const VIA = ['cambio_de_parada', 'abrir_google_maps', 'copiar_enlace', 'compartir'];
export const EVENTOS_DE_LA_PAGINA = {
  route_search_started: {
    propiedades: { search_id: id, autonomia_km: numero(30, 1000), bateria_inicial_pct: entero(0, 100), enchufe: uno(ENCHUFES), potencia_minima_kw: uno(POTENCIAS), origen_de_lista: booleano, destino_de_lista: booleano },
    obligatorias: ['search_id', 'autonomia_km', 'bateria_inicial_pct', 'enchufe', 'potencia_minima_kw', 'origen_de_lista', 'destino_de_lista']
  },
  route_search_no_results: {
    propiedades: { search_id: id, motivo: uno(['lugar_no_encontrado', 'mismo_sitio', 'sin_ruta', 'ferry', 'fuera_de_zona', 'otro']) },
    obligatorias: ['search_id', 'motivo']
  },
  route_search_error: { // un fallo técnico (sin conexión, servidor caído…), distinto de «no hay resultados»
    propiedades: { search_id: id, motivo: uno(['sin_conexion', 'servicio_externo', 'servidor', 'otro']) },
    obligatorias: ['search_id', 'motivo']
  },
  route_planned: {
    propiedades: { search_id: id, route_id: id, distancia_km: numero(0, 6000), duracion_min: numero(0, 10000), paradas_propuestas: entero(0, 60), plan_completo: booleano, cargadores_cercanos: entero(0, 200000), tiempo_calculo_s: numero(0, 600) },
    obligatorias: ['search_id', 'route_id', 'distancia_km', 'duracion_min', 'paradas_propuestas', 'plan_completo', 'cargadores_cercanos']
  },
  charger_selected: {
    // `cargadores`: los números que da el servidor a cada cargador (hay que resolverlos aquí: el identificador que se manda a Mixpanel es otro, estable).
    propiedades: { search_id: id, route_id: id, via: uno(VIA), cargadores: (v) => (Array.isArray(v) && v.length >= 1 && v.length <= 30 && v.every((x) => Number.isInteger(x) && x >= 0 && x < 1e7) ? v : undefined), cargador: entero(0, 1e7 - 1), numero_parada: entero(1, 60) },
    obligatorias: ['search_id', 'route_id', 'via', 'cargadores']
  }
};

// Comprueba lo que manda la página contra el plan. Devuelve las propiedades limpias o lanza un ErrorApp 400.
export function validarEventoDePagina(nombre, props) {
  const def = Object.prototype.hasOwnProperty.call(EVENTOS_DE_LA_PAGINA, nombre) ? EVENTOS_DE_LA_PAGINA[nombre] : null;
  if (!def) throw new ErrorApp('Ese evento no existe.', { codigo: 'evento-invalido' });
  if (props === null || typeof props !== 'object' || Array.isArray(props)) throw new ErrorApp('Faltan las propiedades del evento.', { codigo: 'evento-invalido' });
  const limpias = {};
  for (const [k, v] of Object.entries(props)) {
    const f = Object.prototype.hasOwnProperty.call(def.propiedades, k) ? def.propiedades[k] : null;
    if (!f) throw new ErrorApp('La propiedad «' + k.slice(0, 40) + '» no está permitida en ' + nombre + '.', { codigo: 'evento-invalido' });
    const limpio = f(v);
    if (limpio === undefined) throw new ErrorApp('La propiedad «' + k + '» no es válida.', { codigo: 'evento-invalido' });
    limpias[k] = limpio;
  }
  for (const k of def.obligatorias) if (!(k in limpias)) throw new ErrorApp('Falta la propiedad «' + k + '».', { codigo: 'evento-invalido' });
  return limpias;
}

const MAX_COLA = 2000, LOTE = 50, REINTENTOS = 3, EVENTOS_POR_HORA_Y_PERSONA = 600;

export function crearAnalitica({ config, fetchFn = fetch, aviso = () => {}, salida = (t) => console.log(t), ahora = Date.now }) {
  const c = config.analitica;
  const modo = c.token ? 'mixpanel' : c.consola ? 'consola' : 'apagada';
  const activa = modo !== 'apagada';
  let cola = [], temporizador = null, descartados = 0, enviados = 0, fallidos = 0, ultimoAviso = 0;
  const topes = new Map(); // por persona: cuántos eventos de la página se han aceptado en la última hora

  function avisarFallo(texto) { // como mucho un aviso por minuto: si Mixpanel no contesta no se llena la consola
    const t = ahora();
    if (t - ultimoAviso > 60000) { ultimoAviso = t; aviso(texto); }
  }

  async function enviarLote(lote) {
    const r = await fetchFn(c.url + '/track?verbose=1', {
      method: 'POST', headers: { 'content-type': 'application/json', accept: 'text/plain' }, body: JSON.stringify(lote.map((x) => x.ev)), signal: AbortSignal.timeout(c.esperaMs)
    });
    let js = null;
    try { js = await r.json(); } catch { /* sin cuerpo */ }
    if (!r.ok || !js || js.status !== 1) throw new Error('Mixpanel ha contestado ' + r.status + (js && js.error ? ': ' + String(js.error).slice(0, 200) : ''));
  }

  // Manda lo acumulado, por lotes. Si falla, lo reintenta más tarde (hasta 3 veces por evento). No lanza nunca: la analítica no puede romper la app.
  // Las pasadas van una detrás de otra (cadena): quien espera a vaciar() sabe que lo que había apuntado antes ya se ha intentado enviar.
  let cadena = Promise.resolve();
  async function volcar() {
    if (temporizador) { clearTimeout(temporizador); temporizador = null; }
    while (cola.length) {
      const lote = cola.splice(0, LOTE);
      try { await enviarLote(lote); enviados += lote.length; }
      catch (e) {
        const quedan = lote.filter((x) => ++x.n < REINTENTOS);
        fallidos += lote.length - quedan.length;
        cola = quedan.concat(cola);
        avisarFallo('No he podido mandar eventos a Mixpanel (' + (e && e.message ? e.message : e) + '). ' + (quedan.length ? 'Lo reintento en unos segundos.' : 'Se descartan.') + ' ¿Están bien el MIXPANEL_TOKEN y la región (MIXPANEL_REGION)?');
        if (cola.length) { temporizador = setTimeout(() => { temporizador = null; vaciar(); }, c.loteMs * 4); temporizador.unref(); }
        return;
      }
    }
  }
  function vaciar() { cadena = cadena.then(volcar).catch(() => {}); return cadena; }
  function programar() {
    if (!cola.length || temporizador) return;
    if (cola.length >= 25) { setImmediate(vaciar); return; }
    temporizador = setTimeout(() => { temporizador = null; vaciar(); }, c.loteMs); temporizador.unref();
  }

  // Apunta un evento. `idAnalitico` es el identificador al azar de la persona. `origen`: 'servidor' o 'pagina' (quién lo avisó).
  function registrar(evento, idAnalitico, props = {}, origen = 'servidor') {
    if (!activa) return;
    try {
      const propiedades = {
        ...props,
        // Las propiedades reservadas van después: nada de lo anterior puede cambiarlas.
        token: c.token || undefined, time: ahora(), $insert_id: randomUUID(),
        distinct_id: idAnalitico, $user_id: idAnalitico,
        entorno: c.entorno, app_version: VERSION_APP, origen_evento: origen
      };
      if (!propiedades.token) delete propiedades.token;
      if (c.consola) { const visibles = { ...propiedades }; delete visibles.token; salida('ANALITICA ' + evento + ' ' + JSON.stringify(visibles)); }
      if (modo !== 'mixpanel') return;
      cola.push({ ev: { event: evento, properties: propiedades }, n: 0 });
      if (cola.length > MAX_COLA) { cola.shift(); descartados++; avisarFallo('Hay demasiados eventos esperando para Mixpanel: descarto los más antiguos.'); }
      programar();
    } catch (e) { avisar('No he podido apuntar el evento ' + evento + ': ' + (e && e.message ? e.message : e)); }
  }
  const avisar = (t) => { try { aviso(t); } catch { /* nada */ } };

  // Tope por persona para los eventos que manda la página (evita que alguien llene Mixpanel de basura).
  function permitir(clave) {
    const t = ahora(); let f = topes.get(clave);
    if (!f || f.fin <= t) { f = { n: 0, fin: t + 3600000 }; topes.set(clave, f); }
    if (topes.size > 5000) for (const [k, v] of topes) if (v.fin <= t) topes.delete(k);
    return ++f.n <= EVENTOS_POR_HORA_Y_PERSONA;
  }

  return {
    activa, modo, region: c.region, entorno: c.entorno,
    registrar, vaciar, permitir,
    estado: () => ({ modo, pendientes: cola.length, enviados, fallidos, descartados }),
    async cerrar() { if (temporizador) { clearTimeout(temporizador); temporizador = null; } await vaciar(); }
  };
}
