import { useEffect, useImperativeHandle, useRef } from 'react';
import { crearAdaptador, cargarGoogle } from './adaptadorGoogle.js';
import { Motor } from './motor.js';

// El mapa. React solo crea la caja (#mapa) y le pasa lo que hay que dibujar; todo lo de dentro lo maneja el motor con Google Maps.
// Los datos llegan ya calculados del servidor: aquí no se calcula nada.
export default function MapaGoogle({
  ref, clave, ruta, cargadores, etiquetaEnchufe, paradas, fallo, porId, conParadas, accesible, conRuta,
  alAviso, alElegirParada, alCambiarEtiquetas
}) {
  const caja = useRef(null);
  const motor = useRef(null);
  const adaptador = useRef(null);
  // Siempre la última versión de lo que hay que avisar a la pantalla (el motor se crea una sola vez).
  const vivo = useRef({});
  vivo.current = { alAviso, alElegirParada, alCambiarEtiquetas };

  useEffect(() => {
    adaptador.current = crearAdaptador(caja.current);
    motor.current = new Motor(adaptador.current, caja.current, {
      alElegir: (i, id) => vivo.current.alElegirParada(i, id),
      alCambiarEtiquetas: (hay) => vivo.current.alCambiarEtiquetas(hay)
    });
    return () => { motor.current = null; };
  }, []);

  // Google Maps se carga cuando el servidor ha dicho cuál es la clave (undefined = todavía no se sabe).
  useEffect(() => {
    if (clave === undefined) return;
    cargarGoogle(clave, adaptador.current, (txt) => vivo.current.alAviso(txt));
  }, [clave]);

  useEffect(() => { motor.current.ponerModo(accesible); }, [accesible]);

  useEffect(() => {
    const m = motor.current;
    if (ruta) m.pintarRuta(ruta.puntos, ruta.origen, ruta.destino);
    else m.limpiarTodo();
  }, [ruta]);

  useEffect(() => {
    const m = motor.current;
    if (cargadores) m.pintarCargadores(cargadores, etiquetaEnchufe);
  }, [cargadores, etiquetaEnchufe]);

  useEffect(() => { motor.current.conUso = !!conParadas; }, [conParadas]);

  useEffect(() => {
    const m = motor.current;
    if (conParadas && paradas) m.pintarParadas(paradas, fallo, porId);
    else m.limpiarParadas();
  }, [paradas, fallo, porId, conParadas]);

  // En pantallas estrechas el mapa cambia de sitio cuando hay ruta: Google tiene que enterarse del tamaño nuevo.
  useEffect(() => { motor.current.redimensionar(); }, [conRuta]);

  useImperativeHandle(ref, () => ({
    abrirCargador: (id) => motor.current && motor.current.abrirCargador(id),
    reabrirEtiquetaParada: (n) => motor.current && motor.current.reabrirEtiquetaParada(n),
    abrirTodasEtiquetas: () => motor.current && motor.current.abrirTodasEtiquetas(),
    cerrarVentana: () => motor.current && motor.current.cerrarVentana()
  }), []);

  return <div id="mapa" role="region" aria-label="Mapa de la ruta y los cargadores" ref={caja}></div>;
}
