import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { api, ErrorApp } from './api.js';
import { nuevoId, enviarEvento, clasificarFallo } from './analitica.js';
import { NOMBRE_ENCHUFE, fmt, textoHora } from './formato.js';
import { isoLocal, proximaHora, salidaMs, diaIso, diasDesdeHoy, SALIDA_PREVISION } from './fecha.js';
import { recuperarViaje, guardarViaje, leerModoAccesible, guardarModoAccesible, lugarValido } from './almacen.js';
import { MSG_AUTONOMIA, MSG_BATERIA, autonomiaValida, bateriaValida } from './validar.js';
import { radiosDelModo } from './mapa/motor.js';
import MapaGoogle from './mapa/MapaGoogle.jsx';
import Cabecera from './componentes/Cabecera.jsx';
import FormularioViaje from './componentes/FormularioViaje.jsx';
import Paradas from './componentes/Paradas.jsx';
import ResumenViaje from './componentes/ResumenViaje.jsx';
import Listado from './componentes/Listado.jsx';
import LeyendaMapa from './componentes/LeyendaMapa.jsx';
import PreguntaCargador from './componentes/PreguntaCargador.jsx';

const MENSAJE_RECUPERADO = 'Se han recuperado los datos de tu último viaje. Cambia lo que quieras y pulsa «Planificar viaje».';
const MENSAJE_BUSCANDO = 'Buscando las direcciones y la ruta…'; // el mismo que al pulsar «Planificar viaje»: se enseña mientras se recupera la ruta de antes
const SIN_ERRORES = { origen: '', destino: '', autonomia: '', bateria: '' };

const ENCHUFES = ['CCS', 'T2', 'CHAdeMO'];
// Lo que se rellena solo con los datos del coche del perfil (marca, modelo y año los pone la propia pantalla; aquí van la autonomía y el enchufe):
//   · autonomía: la que la persona escribió al registrarse (en las cuentas anteriores a la versión 26 no hay: entonces, la de la base de datos si algún día la trae, y si no queda lo de antes)
//   · enchufe: el de la base de datos de vehículos (como siempre); si en este momento no lo da, el que se guardó en el perfil al registrarse; si no hay ninguno, queda lo de antes
// Lo que falte lo pone la persona.
function datosDelCoche(perfil) {
  const a = perfil.autocompletado, v = perfil.usuario.vehiculo;
  const deLaBase = a && Number.isInteger(a.autonomia) && autonomiaValida(a.autonomia) ? a.autonomia : null;
  const autonomia = Number.isInteger(v.autonomia) && autonomiaValida(v.autonomia) ? v.autonomia : deLaBase;
  const enchufe = a && ENCHUFES.includes(a.enchufe) ? a.enchufe : ENCHUFES.includes(v.enchufe) ? v.enchufe : null;
  return { enchufe, autonomia, aviso: a && typeof a.aviso === 'string' ? a.aviso : '' };
}

const cocheDe = (f) => ({ autonomia: Number(f.autonomia), bateria: Number(f.bateria), enchufe: f.enchufe, potenciaMinima: Number(f.potencia) });
const filtroDe = (kw) => (kw ? ' de ' + fmt(kw) + ' kW o más' : '');
// Un sitio para mandar al servidor: el texto y, si se eligió de la lista, dónde está (así no se busca otra vez).
const lugarParaEnviar = (texto, elegido) => ({ texto, lugar: lugarValido(elegido, texto) ? elegido : undefined });
// La ruta que se ve, para pedir otra vez cálculos sobre ella: los sitios ya están resueltos.
const lugaresDeLaRuta = (r) => ({
  origen: { texto: r.origen.texto, lugar: { texto: r.origen.texto, lat: r.origen.lat, lon: r.origen.lon, nombre: r.origen.nombre, pais: r.origen.pais } },
  destino: { texto: r.destino.texto, lugar: { texto: r.destino.texto, lat: r.destino.lat, lon: r.destino.lon, nombre: r.destino.nombre, pais: r.destino.pais } }
});

// La pantalla. Solo enseña lo que el servidor ha calculado y sabe a qué llamar: la ruta, los cargadores, las paradas, el tiempo y los desvíos
// vienen de /api. Las claves (Geoapify, Google Maps) y los datos de cargadores están en el servidor.
export default function App({ perfil, alSalir, saliendo, errorSalir }) {
  const persona = perfil.usuario.email;
  const [guardado] = useState(() => recuperarViaje(persona));
  const aRecuperar = !!(guardado && guardado.ruta); // había una ruta en pantalla al cerrar o refrescar la página: se vuelve a pedir (recuperarRuta)
  const [coche] = useState(() => datosDelCoche(perfil));
  const [form, setForm] = useState(() => ({
    origen: guardado ? guardado.origen : '',
    destino: guardado ? guardado.destino : '',
    // Modelo: el del perfil. Si el coche no está en la base de datos y la persona lo cambió en su último viaje, se recuerda lo que escribió (se puede cambiar).
    // Autonomía y enchufe: ver datosDelCoche; lo que falte sale del último viaje y, si no, de lo de siempre.
    modelo: (perfil.enBaseDeDatos || !guardado || guardado.modelo === null ? perfil.usuario.vehiculo.modelo : guardado.modelo).slice(0, 80),
    autonomia: coche.autonomia ? String(coche.autonomia) : guardado ? String(guardado.autonomia) : '300',
    bateria: guardado ? String(guardado.bateria) : '100',
    enchufe: coche.enchufe || (guardado ? guardado.enchufe : 'CCS'),
    potencia: guardado ? guardado.potencia : '0',
    salida: isoLocal(proximaHora()) // la próxima hora en punto; el tiempo solo sale para los 16 próximos días, pero se puede elegir cualquier día hasta un año vista
  }));
  const [elegido, setElegido] = useState(() => ({ origen: guardado ? guardado.elegidoOrigen : null, destino: guardado ? guardado.elegidoDestino : null })); // sitio escogido en la lista de sugerencias
  const [encontrado, setEncontrado] = useState({ origen: '', destino: '' }); // texto bajo el campo: ya no se enseña nada ahí (el sitio que encuentra el servidor se ve en el resumen al plegar el formulario)
  const [nombres, setNombres] = useState({ origen: '', destino: '' }); // los sitios que ha encontrado el servidor (para el resumen plegado)
  const [errores, setErrores] = useState(SIN_ERRORES);
  const [mensaje, setMensaje] = useState({ txt: aRecuperar ? MENSAJE_BUSCANDO : guardado ? MENSAJE_RECUPERADO : '', tipo: 'info' });
  const [estadoSug, setEstadoSug] = useState('');
  const [cierreSug, setCierreSug] = useState(0);
  const [plegado, setPlegado] = useState(false);
  const [ocupado, setOcupado] = useState(aRecuperar);
  const [conRuta, setConRuta] = useState(false);
  const [ruta, setRuta] = useState(null);          // { puntos, origen, destino, distanciaM, tiempoS }
  const [plan, setPlan] = useState(null);          // lo que calcula el servidor con la ruta y el coche
  const [planValido, setPlanValido] = useState(true);
  const [planificado, setPlanificado] = useState(null);
  const [versionPlan, setVersionPlan] = useState(0);
  const [calculo, setCalculo] = useState('—');
  const [listaAbierta, setListaAbierta] = useState(false);
  const [accesible, setAccesible] = useState(() => leerModoAccesible());
  const [hayEtiquetasCerradas, setHayEtiquetasCerradas] = useState(false);
  const [aviso, setAviso] = useState('');
  const [config, setConfig] = useState(undefined); // undefined = cargando · null = no ha contestado el servidor
  const [tiempos, setTiempos] = useState({});
  const [mensajeTiempo, setMensajeTiempo] = useState({ txt: '', tipo: 'nota' });
  const [desvios, setDesvios] = useState({});
  const [, setTickFoco] = useState(0);
  const [pregunta, setPregunta] = useState(null);  // «¿El cargador estaba disponible cuando llegaste?» (solo si toca preguntarla)

  const panel = useRef(null), mapaRef = useRef(null);
  // Analítica: qué búsqueda y qué ruta están en pantalla, y qué cargadores ya se han apuntado como elegidos (para no avisar dos veces de lo mismo).
  const seg = useRef({ busqueda: null, ruta: null, enviados: new Set() });
  const preguntaVista = useRef(false), preguntasCerradas = useRef(new Set());
  const turnoPlan = useRef(0), turnoTiempo = useRef(0), turnoDesvio = useRef(0);
  const ocupadoRef = useRef(aRecuperar);
  const foco = useRef(null), focoParada = useRef(null);
  // Siempre lo último que hay en pantalla, para los escuchadores que no se vuelven a crear (el mapa, los cambios nativos).
  const vivo = useRef({});
  vivo.current = { form, elegido, errores, ruta, plan, planValido, elegirParada, config };

  const porId = useMemo(() => new Map((plan ? plan.cargadores.lista : []).map((c) => [c.id, c])), [plan]);
  const hayParadas = !!(ruta && plan && planValido);
  const desfase = !!(ruta && planificado && (form.origen.trim() !== planificado.origen || form.destino.trim() !== planificado.destino));
  const clave = config ? (config.googleMapsApiKey || null) : undefined;

  // ---------- arranque ----------
  useEffect(() => {
    api.configuracion().then(setConfig, (e) => { setConfig(null); setAviso(e.message); });
  }, []);
  useEffect(() => { if (aRecuperar) recuperarRuta(guardado.ruta); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- analítica (solo si el servidor la tiene encendida; nunca cambia lo que se ve ni lo que se calcula) ----------
  const medir = (nombre, props) => { const c = vivo.current.config; if (c && c.analitica) enviarEvento(nombre, props); };
  // La persona «elige un cargador» al cambiar una parada o al llevarse la ruta (abrirla en Google Maps, copiar el enlace, compartirla). Cada elección distinta se apunta una vez.
  function avisarCargadorElegido(via, cargadores, extra) {
    const s = seg.current;
    if (!s.busqueda || !s.ruta || !cargadores.length) return;
    const huella = via + '|' + cargadores.join(',') + '|' + (extra && extra.cargador !== undefined ? extra.cargador : '');
    if (s.enviados.has(huella)) return;
    s.enviados.add(huella);
    medir('charger_selected', { search_id: s.busqueda, route_id: s.ruta, via, cargadores, ...extra });
  }
  // Apunta (en el servidor, para que valga en cualquier dispositivo) que más tarde hay que preguntar si el primer cargador estaba libre.
  // Se calcula la hora de llegada con la salida elegida y la duración de la ruta; la pregunta sale 1 hora después.
  function programarValoracion(r) {
    const v = vivo.current, s = seg.current;
    if (!v.config || !v.config.analitica || !s.busqueda || !s.ruta || !v.ruta || !r || !r.paradas.length) return;
    try {
      const primera = r.paradas[0], c = r.cargadores.lista.find((x) => x.id === primera.cargador);
      if (!c) return;
      const llegada = Math.max(salidaMs(v.form.salida) || 0, Date.now()) + v.ruta.tiempoS * 1000;
      api.valoracionProgramar({
        ruta_id: s.ruta, busqueda_id: s.busqueda, cargador: primera.cargador,
        cargador_texto: ((c.op || 'un cargador') + (c.prov ? ' · ' + c.prov : '')).slice(0, 120), llegada_prevista_ms: llegada
      }).catch(() => {});
    } catch { /* la analítica no puede romper nada */ }
  }
  // «Abrir en Google Maps» o «Compartir»: la persona se lleva la ruta con las paradas que se ven.
  function llevarRuta(via) {
    const v = vivo.current;
    if (!v.plan || !v.planValido || !v.plan.paradas.length) return;
    avisarCargadorElegido(via, v.plan.paradas.map((p) => p.cargador));
    programarValoracion(v.plan);
  }
  // ¿Toca preguntar algo? Al entrar y al volver a la pestaña. Solo una pregunta por visita, y si se cierra con «Ahora no» no vuelve a salir hasta la próxima.
  useEffect(() => {
    if (!config || !config.analitica) return undefined;
    let sigue = true;
    const buscar = () => {
      if (preguntaVista.current || document.visibilityState === 'hidden') return;
      api.valoracionPendiente().then((r) => {
        if (!sigue || preguntaVista.current || !r || !r.pendiente || preguntasCerradas.current.has(r.pendiente.ruta_id)) return;
        preguntaVista.current = true; setPregunta(r.pendiente);
      }, () => {});
    };
    buscar();
    document.addEventListener('visibilitychange', buscar);
    return () => { sigue = false; document.removeEventListener('visibilitychange', buscar); };
  }, [config]);
  function cerrarPregunta() { if (pregunta) preguntasCerradas.current.add(pregunta.ruta_id); setPregunta(null); }

  // ---------- errores y foco ----------
  const quitarMarca = (id) => setErrores((e) => (e[id] ? { ...e, [id]: '' } : e));
  function pedirFoco(id, seleccionar) { foco.current = { id, seleccionar }; setTickFoco((t) => t + 1); }
  // Un error de un campo se escribe justo debajo de ese campo, que se marca en rojo. El mensaje de abajo del todo queda para los avisos generales.
  function errorDeCampo(id, txt, enfocar) {
    setMensaje({ txt: '', tipo: 'info' });
    setPlegado(false); // el campo tiene que verse
    setErrores((e) => ({ ...e, [id]: txt }));
    if (enfocar) pedirFoco(id);
  }
  useLayoutEffect(() => {
    const f = foco.current;
    if (!f) return;
    foco.current = null;
    const e = document.getElementById(f.id);
    if (e) { e.focus(); if (f.seleccionar && e.select) e.select(); }
  });
  // Después de elegir otra parada, el foco vuelve a su tarjeta.
  useLayoutEffect(() => {
    const f = focoParada.current;
    if (!f) return;
    focoParada.current = null;
    const cabs = document.querySelectorAll('#paradas .parada-cab'), el = cabs[f.i === null ? 0 : Math.min(f.i, cabs.length - 1)];
    if (el) el.focus();
  }, [plan]);
  // Al plegar el formulario se ve el resumen y las paradas, no la parte de abajo del formulario.
  useEffect(() => { if (plegado && panel.current) panel.current.scrollTop = 0; }, [plegado]);

  // ---------- modo accesible: colores (variables del diseño) y tamaños de las leyendas ----------
  useLayoutEffect(() => {
    const raiz = document.documentElement;
    if (accesible) raiz.setAttribute('data-accesible', '1'); else raiz.removeAttribute('data-accesible');
    const r = radiosDelModo(accesible);
    ['rapido', 'medio', 'lento'].forEach((n) => raiz.style.setProperty('--d-' + n, (2 * r[n] + 1.5) + 'px'));
  }, [accesible]);

  // ---------- el formulario ----------
  function escribirLugar(campo, v) {
    setForm((f) => ({ ...f, [campo]: v }));
    quitarMarca(campo);
    const el = vivo.current.elegido[campo];
    if (el && el.texto !== v.trim()) { // lo escrito ya no es el sitio elegido
      setElegido((e) => ({ ...e, [campo]: null }));
      setEncontrado((e) => ({ ...e, [campo]: '' }));
    }
  }
  function elegirLugar(campo, x) {
    const texto = (x.principal + (x.primero ? ', ' + x.primero : '')).slice(0, 120), tr = texto.trim();
    const nuevo = { texto: tr, lat: x.lat, lon: x.lon, nombre: x.principal + (x.detalle ? ', ' + x.detalle : ''), pais: x.pais || '' };
    const valido = lugarValido(nuevo, tr) ? nuevo : null; // unas coordenadas que no son de la zona no se usan: se buscará el texto
    setForm((f) => ({ ...f, [campo]: texto }));
    setElegido((e) => ({ ...e, [campo]: valido }));
    setEncontrado((e) => ({ ...e, [campo]: '' }));
    quitarMarca(campo);
    setEstadoSug(valido ? 'Elegido: ' + nuevo.nombre : '');
  }
  function escribirNumero(campo, v) {
    setForm((f) => ({ ...f, [campo]: v }));
    quitarMarca(campo);
  }
  // Cambiar enchufe, potencia, autonomía o batería no vuelve a buscar la ruta: el servidor la tiene guardada y solo recalcula.
  function cambiarCampo(campo, v) {
    const f = { ...vivo.current.form, [campo]: v };
    setForm(f);
    if (vivo.current.ruta) recalcular(f);
  }
  function intercambiar() {
    setForm((f) => ({ ...f, origen: f.destino, destino: f.origen }));
    setElegido((e) => ({ origen: e.destino, destino: e.origen }));
    setEncontrado((e) => ({ origen: e.destino, destino: e.origen }));
    setCierreSug((c) => c + 1);
    setErrores(SIN_ERRORES);
  }
  function desplegar() { setPlegado(false); pedirFoco('origen', true); }
  function ocultar() {
    const e = vivo.current.errores;
    if (e.autonomia) { pedirFoco('autonomia'); return; } // primero hay que arreglar la autonomía
    if (e.bateria) { pedirFoco('bateria'); return; }     // y la batería
    setPlegado(true);
  }

  // ---------- planificar ----------
  function aplicarPlan(r) {
    setPlan(r); setPlanValido(true); setVersionPlan((v) => v + 1);
    setMensaje(r.cargadores.lista.length
      ? { txt: '', tipo: 'info' }
      : { txt: 'No hay cargadores ' + NOMBRE_ENCHUFE[r.coche.enchufe] + filtroDe(r.coche.potenciaMinima) + ' a menos de 2 km de esta ruta.', tipo: 'info' });
  }

  async function planificar(ev) {
    ev.preventDefault();
    if (ocupadoRef.current) return;
    const f = vivo.current.form, el = vivo.current.elegido;
    const origen = f.origen.trim(), destino = f.destino.trim();
    setErrores(SIN_ERRORES);
    if (!origen || !destino) { errorDeCampo(!origen ? 'origen' : 'destino', !origen ? 'Escribe el origen.' : 'Escribe el destino.', true); return; }
    if (!autonomiaValida(f.autonomia)) { errorDeCampo('autonomia', MSG_AUTONOMIA, true); return; }
    if (!bateriaValida(f.bateria)) { errorDeCampo('bateria', MSG_BATERIA, true); return; }
    guardarViaje({ o: origen, d: destino, a: Number(f.autonomia), b: Number(f.bateria), e: f.enchufe, p: f.potencia, m2: f.modelo.trim().slice(0, 80), oc: el.origen, dc: el.destino }, persona);

    // Analítica: empieza una búsqueda. Solo números y opciones del coche; nunca el texto de origen o destino.
    const busqueda = nuevoId(), c = cocheDe(f);
    seg.current = { busqueda, ruta: null, enviados: new Set() };
    medir('route_search_started', {
      search_id: busqueda, autonomia_km: c.autonomia, bateria_inicial_pct: c.bateria, enchufe: c.enchufe, potencia_minima_kw: c.potenciaMinima,
      origen_de_lista: !!lugarParaEnviar(origen, el.origen).lugar, destino_de_lista: !!lugarParaEnviar(destino, el.destino).lugar
    });

    ocupadoRef.current = true; setOcupado(true);
    setMensaje({ txt: 'Buscando las direcciones y la ruta…', tipo: 'info' });
    const t0 = performance.now(), mio = ++turnoPlan.current;
    // Mientras se calcula la ruta nueva no se enseña nada de la anterior, aunque se cambien las opciones.
    setRuta(null); setPlan(null); setPlanificado(null); setCalculo('—');
    setEncontrado({ origen: '', destino: '' });
    setCierreSug((c) => c + 1); // que no salga una lista cuando ya se está buscando
    try {
      const r = await api.viaje({ origen: lugarParaEnviar(origen, el.origen), destino: lugarParaEnviar(destino, el.destino), coche: cocheDe(f), elecciones: [], incluirRuta: true });
      if (mio !== turnoPlan.current) return;
      const o = r.origen, d = r.destino;
      setNombres({ origen: o.nombre, destino: d.nombre });
      setRuta({ puntos: r.ruta.puntos, origen: o, destino: d, distanciaM: r.ruta.distanciaM, tiempoS: r.ruta.tiempoS, desvios: new Map() });
      setConRuta(true);
      setListaAbierta(false);
      setPlanificado({ origen, destino });
      aplicarPlan(r);
      setPlegado(true);
      // Desde que se pulsa «Planificar viaje» hasta que están la ruta y las paradas (el tiempo y el desvío llegan después).
      const segundos = (performance.now() - t0) / 1000;
      setCalculo(segundos < 0.1 ? 'menos de 0,1 s' : fmt(segundos, 1) + ' s');
      // Analítica: la ruta se ha calculado y se enseña (una vez por búsqueda; los recálculos no cuentan).
      seg.current.ruta = nuevoId();
      medir('route_planned', {
        search_id: busqueda, route_id: seg.current.ruta, distancia_km: r.ruta.distanciaM / 1000, duracion_min: r.ruta.tiempoS / 60,
        paradas_propuestas: r.paradas.length, plan_completo: !r.fallo, cargadores_cercanos: r.cargadores.lista.length, tiempo_calculo_s: segundos
      });
    } catch (e) {
      if (mio !== turnoPlan.current) return;
      const k = clasificarFallo(e); // analítica: la búsqueda no ha dado ruta (el sitio no existe, no hay carretera…) o ha fallado algo técnico
      medir(k.evento, { search_id: busqueda, motivo: k.motivo });
      setRuta(null); setPlan(null); setPlanificado(null); setConRuta(false);
      if (e instanceof ErrorApp && e.campo) { errorDeCampo(e.campo, e.message, true); } // error de un campo: debajo de ese campo
      else { setMensaje({ txt: e instanceof ErrorApp ? e.message : 'Algo ha fallado: ' + (e && e.message ? e.message : e), tipo: 'error' }); setPlegado(false); }
    } finally {
      ocupadoRef.current = false; setOcupado(false);
    }
  }

  // Al volver a abrir o refrescar la página con una ruta que estaba en pantalla: se pide otra vez al servidor con los mismos sitios, el mismo coche y las paradas que la persona había elegido.
  // Es el mismo viaje, no una búsqueda nueva: no se apunta nada en la analítica (solo se recuperan los identificadores de ese viaje, para que lo que se haga después siga siendo suyo).
  // Si no se puede (sin conexión, el servidor falla…) queda el formulario relleno con su aviso, como antes.
  async function recuperarRuta(g) {
    const mio = ++turnoPlan.current, t0 = performance.now();
    try {
      const f = vivo.current.form;
      if (!autonomiaValida(f.autonomia) || !bateriaValida(f.bateria)) throw new Error('datos no válidos');
      const r = await api.viaje({ origen: lugarParaEnviar(g.origen.texto, g.origen), destino: lugarParaEnviar(g.destino.texto, g.destino), coche: cocheDe(f), elecciones: g.elecciones, incluirRuta: true });
      if (mio !== turnoPlan.current) return;
      const o = r.origen, d = r.destino;
      setNombres({ origen: o.nombre, destino: d.nombre });
      setRuta({ puntos: r.ruta.puntos, origen: o, destino: d, distanciaM: r.ruta.distanciaM, tiempoS: r.ruta.tiempoS, desvios: new Map() });
      setConRuta(true);
      setPlanificado({ origen: g.origen.texto, destino: g.destino.texto });
      seg.current = { busqueda: g.busqueda, ruta: g.ruta, enviados: new Set() };
      aplicarPlan(r);
      setPlegado(true);
      const segundos = (performance.now() - t0) / 1000;
      setCalculo(segundos < 0.1 ? 'menos de 0,1 s' : fmt(segundos, 1) + ' s');
    } catch {
      if (mio === turnoPlan.current) setMensaje({ txt: MENSAJE_RECUPERADO, tipo: 'info' });
    } finally {
      ocupadoRef.current = false; setOcupado(false);
    }
  }

  // Recalcula lo que se ve con las opciones actuales, sobre la ruta ya calculada (el servidor no vuelve a llamar a Geoapify si la tiene guardada).
  async function recalcular(f) {
    const v = vivo.current;
    if (!v.ruta) return;
    const autoMal = !autonomiaValida(f.autonomia), batMal = !bateriaValida(f.bateria);
    if (autoMal || batMal) {
      // Las paradas y el tiempo dependen de la autonomía y de la batería: con un valor no válido se quitan, para no enseñar las de antes.
      turnoPlan.current++;
      setPlanValido(false);
      errorDeCampo(autoMal ? 'autonomia' : 'bateria', autoMal ? MSG_AUTONOMIA : MSG_BATERIA, false);
      return;
    }
    setErrores((e) => ({ ...e, autonomia: '', bateria: '' }));
    const mio = ++turnoPlan.current;
    try {
      const r = await api.viaje({ ...lugaresDeLaRuta(v.ruta), coche: cocheDe(f), elecciones: [], incluirRuta: false }); // otras opciones: se vuelve a las paradas propuestas
      if (mio !== turnoPlan.current) return;
      aplicarPlan(r);
    } catch (e) {
      if (mio !== turnoPlan.current) return;
      setMensaje({ txt: e instanceof ErrorApp ? e.message : 'Algo ha fallado: ' + (e && e.message ? e.message : e), tipo: 'error' });
    }
  }

  // La persona cambia una parada por otra del mismo tramo (id) o vuelve a la propuesta (id = null; i = null: a todas las propuestas).
  async function elegirParada(i, id, sinFoco) {
    const v = vivo.current;
    if (!v.ruta || !v.plan || !v.planValido) return;
    if (mapaRef.current) mapaRef.current.cerrarVentana();
    // las elecciones de paradas posteriores dependían de esta: se descartan
    const elecciones = i === null ? [] : Array.from({ length: i + 1 }, (_, q) => (q === i ? id : (v.plan.elecciones[q] === undefined ? null : v.plan.elecciones[q])));
    const mio = ++turnoPlan.current;
    try {
      const r = await api.viaje({ ...lugaresDeLaRuta(v.ruta), coche: v.plan.coche, elecciones, incluirRuta: false });
      if (mio !== turnoPlan.current) return;
      focoParada.current = sinFoco ? null : { i };
      aplicarPlan(r);
      if (id !== null && r.paradas.length) { // analítica: la persona ha elegido un cargador concreto para esa parada
        try {
          avisarCargadorElegido('cambio_de_parada', r.paradas.map((p) => p.cargador), { cargador: id, numero_parada: i + 1 });
          programarValoracion(r);
        } catch { /* la analítica no puede romper nada */ }
      }
    } catch (e) {
      if (mio !== turnoPlan.current) return;
      setMensaje({ txt: e instanceof ErrorApp ? e.message : 'Algo ha fallado: ' + (e && e.message ? e.message : e), tipo: 'error' });
    }
  }

  // ---------- tiempo previsto (Open-Meteo, a través del servidor) ----------
  // La temperatura y la lluvia de cada parada van dentro de su tarjeta. Se vuelve a pedir si cambian las paradas o la salida.
  useLayoutEffect(() => { // antes de pintar: así la tarjeta nueva sale ya con «Consultando…» y no un instante sin él
    const mio = ++turnoTiempo.current;
    setTiempos({});
    if (!hayParadas || !plan.paradas.length) { setMensajeTiempo({ txt: '', tipo: 'nota' }); return; } // sin paradas no hay tiempo que enseñar ni que pedir
    const sal = salidaMs(form.salida);
    if (sal === null) { setMensajeTiempo({ txt: 'Elige el día y la hora de salida para ver el tiempo.', tipo: 'nota' }); return; }
    if (diasDesdeHoy(diaIso(new Date(sal))) >= SALIDA_PREVISION) { setMensajeTiempo({ txt: 'Todavía no hay previsión para esa fecha: Open-Meteo da hasta 16 días.', tipo: 'nota' }); return; }
    setMensajeTiempo({ txt: 'Consultando el tiempo…', tipo: 'nota' });
    api.tiempo({
      salidaMs: sal, distanciaM: ruta.distanciaM, duracionS: ruta.tiempoS,
      paradas: plan.paradas.map((p) => { const c = porId.get(p.cargador); return { lat: c.lat, lon: c.lon, km: c.km }; })
    }).then((r) => {
      if (mio !== turnoTiempo.current) return;
      setMensajeTiempo({ txt: '', tipo: 'nota' });
      const t = {};
      r.paradas.forEach((p, i) => {
        const dato = p.sinPrevision ? null : (p.temp === null || p.temp === undefined ? '—' : fmt(p.temp, 0) + ' °C') + ' · lluvia ' + (p.lluvia === null || p.lluvia === undefined ? '—' : fmt(p.lluvia) + ' %');
        t[i + 1] = { txt: dato || 'sin previsión para esa hora', detalle: 'aprox. ' + textoHora(p.t) };
      });
      setTiempos(t);
    }).catch((e) => {
      if (mio !== turnoTiempo.current) return;
      setMensajeTiempo({ txt: (e instanceof ErrorApp ? e.message : 'No he podido obtener el tiempo.') + ' La ruta y las paradas siguen siendo válidas.', tipo: 'error' });
    });
  }, [ruta, plan, planValido, form.salida, porId]);

  // ---------- desvío real por carretera ----------
  // Para cada parada propuesta se pide la ruta origen → cargador → destino y se compara con la ruta directa.
  // Solo informa: no cambia qué paradas se proponen. Las llamadas van una detrás de otra y se paran si una falla.
  useLayoutEffect(() => { // antes de pintar: la tarjeta nueva sale ya con «Calculando el desvío…», como en la v21
    const mio = ++turnoDesvio.current;
    if (!hayParadas) { setDesvios({}); return; }
    const lista = plan.paradas.map((p) => ({ n: p.numero, c: porId.get(p.cargador) })).filter((x) => x.c);
    const cache = ruta.desvios, clave = (c) => c.lat + ',' + c.lon;
    const inicial = {};
    lista.forEach(({ n, c }) => { inicial[n] = cache.has(clave(c)) ? { tipo: 'ok', ...cache.get(clave(c)) } : { tipo: 'calculando' }; });
    setDesvios(inicial);
    const poner = (n, v) => setDesvios((d) => ({ ...d, [n]: v }));
    let parar = false;
    // Se espera un momento antes de pedir nada: si se cambian varias opciones seguidas, solo cuenta la última y no se gastan créditos de más.
    let cadena = new Promise((ok) => setTimeout(ok, 400));
    lista.forEach(({ n, c }) => {
      if (cache.has(clave(c))) return;
      cadena = cadena.then(() => {
        if (mio !== turnoDesvio.current) return undefined;
        if (parar) { poner(n, { tipo: 'no' }); return undefined; }
        return api.desvio({ origen: { lat: ruta.origen.lat, lon: ruta.origen.lon }, destino: { lat: ruta.destino.lat, lon: ruta.destino.lon }, parada: { lat: c.lat, lon: c.lon } }).then((d) => {
          cache.set(clave(c), d);
          if (mio === turnoDesvio.current) poner(n, { tipo: 'ok', ...d });
        }, (e) => {
          parar = true;
          if (mio === turnoDesvio.current) poner(n, { tipo: 'no', mensaje: e instanceof ErrorApp ? e.message : 'No he podido calcularlo.' });
        });
      });
    });
  }, [ruta, plan, planValido, porId]);

  // ---------- recordar el viaje que está en pantalla ----------
  // Para recuperarlo si se refresca la página: los sitios, el coche con el que se calculó, las paradas que la persona eligió y los identificadores de la analítica.
  // El coche y las paradas son los del último resultado (también si se cambiaron después de planificar). Si el resultado no es válido, se queda lo último que sí lo era.
  useEffect(() => {
    if (!ruta || !plan || !planValido || !planificado) return;
    const c = plan.coche, el = vivo.current.elegido;
    const sitio = (x) => ({ texto: x.texto, lat: x.lat, lon: x.lon, nombre: x.nombre, pais: x.pais || '' });
    guardarViaje({
      o: planificado.origen, d: planificado.destino, a: c.autonomia, b: c.bateria, e: c.enchufe, p: c.potenciaMinima, m2: vivo.current.form.modelo.trim().slice(0, 80),
      oc: lugarValido(el.origen, planificado.origen) ? el.origen : null, dc: lugarValido(el.destino, planificado.destino) ? el.destino : null,
      r: { t: 1, o: sitio(ruta.origen), d: sitio(ruta.destino), el: plan.elecciones, b: seg.current.busqueda, i: seg.current.ruta }
    }, persona);
  }, [ruta, plan, planValido, planificado]); // eslint-disable-line react-hooks/exhaustive-deps

  const notaTiempo = hayParadas && plan.paradas.length
    ? 'La hora de cada parada es una estimación: la duración de la ruta repartida por kilómetros, sin contar el tiempo de carga. El tiempo sirve para saber qué te vas a encontrar al bajar del coche.'
    : '';
  const irACargador = (id) => { if (mapaRef.current) mapaRef.current.abrirCargador(id); };
  const filtro = plan ? filtroDe(plan.coche.potenciaMinima) : '';

  return (
    <div className={'app' + (conRuta ? ' con-ruta' : '')}>
      <aside className={'panel' + (plegado ? ' plegado' : '') + (desfase ? ' desfasado' : '')} ref={panel}>
        <Cabecera usuario={perfil.usuario} alSalir={alSalir} saliendo={saliendo} errorSalir={errorSalir} />

        <PreguntaCargador pregunta={pregunta} alTerminar={cerrarPregunta} />

        <div id="aviso-mapa" className="aviso" role="alert" hidden={!aviso}>{aviso}</div>

        <p className="solo-lectores" id="sug-estado" role="status" aria-live="polite">{estadoSug}</p>
        <FormularioViaje
          form={form} vehiculo={perfil.usuario.vehiculo} avisoCoche={coche.aviso} errores={errores} plegado={plegado} hayRuta={!!ruta} desfase={desfase} ocupado={ocupado}
          elegido={elegido} encontrado={encontrado} nombres={nombres} cierreSug={cierreSug}
          alEnviar={planificar} alEscribirLugar={escribirLugar} alElegirLugar={elegirLugar} alAnunciar={setEstadoSug}
          alCambiarCampo={cambiarCampo} alEscribirNumero={escribirNumero} alIntercambiar={intercambiar}
          alDesplegar={desplegar} alOcultar={ocultar} alSalida={(v) => setForm((f) => ({ ...f, salida: v }))}
        />

        <div id="desfase" className="desfase" role="status" hidden={!desfase}>Has cambiado el origen o el destino. Pulsa «Planificar viaje» para ver la ruta nueva; lo que hay debajo es de la ruta anterior.</div>

        <div id="mensaje" role="status" aria-live="polite" className={mensaje.tipo} hidden={!mensaje.txt}>{mensaje.txt}</div>

        <Paradas
          plan={hayParadas ? plan : null} porId={porId} hayParadas={hayParadas} desvios={desvios} tiempos={tiempos}
          alElegir={(i, id) => elegirParada(i, id, false)} alIrACargador={irACargador}
          alReabrir={(n) => mapaRef.current && mapaRef.current.reabrirEtiquetaParada(n)} alVolverPropuestas={() => elegirParada(null, null, false)}
        />

        <ResumenViaje
          visible={!!ruta} ruta={ruta} plan={plan} hayParadas={hayParadas} calculo={calculo} notaTiempo={notaTiempo}
          mensajeTiempo={mensajeTiempo} claveCompartir={versionPlan} alLlevar={llevarRuta}
        />

        <Listado
          lista={plan ? plan.cargadores.lista : null} filtro={filtro} accesible={accesible} abierto={listaAbierta}
          alAbrir={setListaAbierta} alIrACargador={irACargador}
        />

      </aside>
      <div className="mapa-caja">
        <MapaGoogle
          ref={mapaRef} clave={clave} ruta={ruta}
          cargadores={plan ? plan.cargadores.lista : null} etiquetaEnchufe={plan ? NOMBRE_ENCHUFE[plan.coche.enchufe] : ''}
          paradas={plan ? plan.paradas : null} fallo={plan ? plan.fallo : null} porId={porId}
          conParadas={hayParadas} accesible={accesible} conRuta={conRuta}
          alAviso={setAviso} alElegirParada={(i, id) => vivo.current.elegirParada(i, id, true)} alCambiarEtiquetas={setHayEtiquetasCerradas}
        />
        <LeyendaMapa
          visible={!!ruta} accesible={accesible} hayEtiquetasCerradas={hayEtiquetasCerradas}
          alCambiarModo={(v) => { setAccesible(v); guardarModoAccesible(v); }}
          alAbrirEtiquetas={() => mapaRef.current && mapaRef.current.abrirTodasEtiquetas()}
        />
      </div>
    </div>
  );
}
