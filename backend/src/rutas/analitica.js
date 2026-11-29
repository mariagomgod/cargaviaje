// Direcciones de la analítica y avisos que manda el propio servidor (registro, inicio de sesión).
//   POST /api/eventos                    la página avisa de algo que ha pasado (búsqueda, ruta, cargador elegido). Solo vale lo que está en el plan de seguimiento.
//   POST /api/valoraciones               se apunta la pregunta «¿El cargador estaba disponible cuando llegaste?» para más adelante
//   GET  /api/valoraciones/pendiente     ¿toca preguntar algo a esta persona ahora?
//   POST /api/valoraciones/respuesta     la persona contesta (sí / no / no hice el viaje)
// Todas exigen sesión iniciada (como el resto de la API). Si la analítica está apagada no hacen nada y contestan que todo va bien.
import { ErrorApp } from '../dominio/errores.js';
import { validarEventoDePagina, comprueba } from '../servicios/analitica.js';
import { idDeCargador } from '../servicios/analiticaUsuarios.js';

const DIA = 86400000, HORA = 3600000;
const esObjeto = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const malo = (m) => new ErrorApp(m, { codigo: 'evento-invalido' });
const redondear = (n, d = 1) => Math.round(n * 10 ** d) / 10 ** d;

export function crearRutasAnalitica({ analitica, ids, valoraciones, cargadores, vehiculos, aviso = () => {}, ahora = Date.now, modoPrueba = false }) {
  const lista = cargadores.lista;
  // Lo que se sabe de un cargador por su número en el listado. El identificador que va a Mixpanel es el estable (ver idDeCargador).
  function datosCargador(i) {
    const k = Number.isInteger(i) ? lista[i] : undefined;
    if (!k) throw malo('Ese cargador no existe.');
    const kw = Math.max(0, ...Object.values(k[6] || {}).filter((x) => Number.isFinite(x)));
    return { id: idDeCargador(k), operador: String(k[3] || '').slice(0, 80), provincia: String(k[4] || '').slice(0, 60), kw };
  }

  // Añade lo que solo sabe el servidor (y no se fía de lo que diga la página).
  function enriquecer(nombre, p, usuario) {
    if (nombre === 'route_planned') {
      const r = ids.anotarRuta(usuario.id, p.route_id);
      if (r.duplicada) return null; // la página repitió el aviso de la misma ruta
      return { ...p, ruta_numero: r.numero, es_primera_ruta: r.esPrimera, ...(r.diasDesdeLaAnterior === null ? {} : { dias_desde_ruta_anterior: r.diasDesdeLaAnterior }) };
    }
    if (nombre === 'charger_selected') {
      const { cargadores: numeros, cargador, ...resto } = p;
      if (p.via === 'cambio_de_parada' && cargador === undefined) throw malo('Falta qué cargador se ha elegido.');
      const elegido = datosCargador(cargador === undefined ? numeros[0] : cargador);
      const todos = numeros.map(datosCargador);
      return { ...resto, es_primera_ruta: ids.esPrimeraRuta(usuario.id, p.route_id), charger_id: elegido.id, charger_ids: todos.map((x) => x.id), numero_cargadores_seleccionados: numeros.length, charger_operador: elegido.operador, charger_provincia: elegido.provincia, charger_potencia_max_kw: elegido.kw };
    }
    return p;
  }

  const seguro = (que, fn) => { try { fn(); } catch (e) { aviso('Analítica (' + que + '): ' + (e && e.message ? e.message : e)); } }; // la analítica nunca rompe el registro ni el inicio de sesión

  return {
    seguimiento: {
      registro(usuarioId, { marca, modelo, anio }) {
        if (!analitica.activa) return;
        seguro('registro', () => {
          const c = vehiculos.buscar({ marca, modelo, anio });
          analitica.registrar('user_registered', ids.idDe(usuarioId), { vehiculo_en_lista: c.valido, vehiculo_marca: c.valido ? c.marca : 'otra' }); // nunca el texto que escribió la persona
        });
      },
      acceso(u) {
        if (!analitica.activa) return;
        seguro('inicio de sesión', () => {
          const dias = Date.parse(u.creado_en);
          analitica.registrar('user_logged_in', ids.idDe(u.id), Number.isFinite(dias) ? { dias_desde_registro: redondear(Math.max(0, ahora() - dias) / DIA) } : {});
        });
      }
    },

    rutas: {
      'POST /api/eventos': async ({ cuerpo, usuario }) => {
        if (!analitica.activa) return { ok: true, activa: false };
        if (!esObjeto(cuerpo)) throw malo('Petición vacía.');
        const props = validarEventoDePagina(cuerpo.evento, cuerpo.propiedades);
        if (!analitica.permitir('eventos:' + usuario.id)) throw new ErrorApp('Demasiados avisos seguidos.', { status: 429, codigo: 'demasiados' });
        const finales = enriquecer(cuerpo.evento, props, usuario);
        if (finales) analitica.registrar(cuerpo.evento, ids.idDe(usuario.id), finales, 'pagina');
        return { ok: true };
      },

      'POST /api/valoraciones': async ({ cuerpo, usuario }) => {
        if (!analitica.activa) return { ok: true, activa: false };
        if (!esObjeto(cuerpo)) throw malo('Petición vacía.');
        const rutaId = comprueba.id(cuerpo.ruta_id), busquedaId = comprueba.id(cuerpo.busqueda_id);
        const texto = typeof cuerpo.cargador_texto === 'string' ? cuerpo.cargador_texto.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim() : '';
        const t = ahora(), llegada = cuerpo.llegada_prevista_ms;
        if (!rutaId || !busquedaId || !texto || texto.length > 120) throw malo('Faltan datos de la pregunta.');
        if (typeof llegada !== 'number' || !Number.isFinite(llegada) || llegada < t - 2 * DIA || llegada > t + 400 * DIA) throw malo('La hora de llegada no es válida.');
        const c = datosCargador(cuerpo.cargador);
        valoraciones.programar(usuario.id, { rutaId, busquedaId, cargadorId: c.id, cargadorTexto: texto, operador: c.operador, provincia: c.provincia, llegadaPrevista: Math.round(llegada) });
        return { ok: true };
      },

      'GET /api/valoraciones/pendiente': async ({ usuario }) => {
        if (!analitica.activa) return { pendiente: null };
        const p = valoraciones.pendiente(usuario.id);
        return { pendiente: p ? { ruta_id: p.rutaId, cargador_texto: p.cargadorTexto } : null };
      },

      'POST /api/valoraciones/respuesta': async ({ cuerpo, usuario }) => {
        if (!analitica.activa) return { ok: true, activa: false };
        if (!esObjeto(cuerpo)) throw malo('Petición vacía.');
        const rutaId = comprueba.id(cuerpo.ruta_id);
        if (!rutaId || !['si', 'no', 'no_fui'].includes(cuerpo.respuesta)) throw malo('Respuesta no válida.');
        const f = valoraciones.responder(usuario.id, rutaId);
        // «No hice el viaje» cierra la pregunta pero no cuenta como respuesta sobre el cargador: no se manda a Mixpanel.
        if (cuerpo.respuesta !== 'no_fui') {
          analitica.registrar('charger_availability_feedback', ids.idDe(usuario.id), {
            route_id: rutaId, search_id: f.busqueda_id, charger_id: f.cargador_id, charger_operador: f.operador || undefined, charger_provincia: f.provincia || undefined,
            respuesta: cuerpo.respuesta, horas_desde_llegada_prevista: redondear(Math.max(0, ahora() - f.llegada_prevista) / HORA),
            // Para que Mixpanel dé el porcentaje directamente (Aggregate Property → Average), sin fórmulas: 100 si la respuesta es esa y 0 si no.
            disponible_pct: cuerpo.respuesta === 'si' ? 100 : 0, no_disponible_pct: cuerpo.respuesta === 'no' ? 100 : 0,
            ...(modoPrueba ? { modo_prueba: true } : {}) // respuestas dadas con ANALITICA_PREGUNTA_YA=1: se pueden separar de las reales
          }, 'pagina');
        }
        return { ok: true };
      }
    }
  };
}
