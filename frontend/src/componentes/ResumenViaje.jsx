import Compartir from './Compartir.jsx';
import { NOMBRE_ENCHUFE, fmt, duracion, primeraParte } from '../formato.js';

// «Tu viaje»: distancia, duración, paradas, cargadores cercanos, el tiempo de cálculo y el bloque para llevar el viaje a Google Maps.
export default function ResumenViaje({ visible, ruta, plan, hayParadas, calculo, notaTiempo, mensajeTiempo, claveCompartir, alLlevar }) {
  const c = plan ? plan.coche : null;
  const filtro = c && c.potenciaMinima ? ' de ' + fmt(c.potenciaMinima) + ' kW o más' : '';
  const nParadas = plan ? plan.paradas.length : 0;
  const enlace = hayParadas && plan ? plan.enlaceGoogleMaps : null;
  const o = ruta ? primeraParte(ruta.origen.nombre) || 'el origen' : '', d = ruta ? primeraParte(ruta.destino.nombre) || 'el destino' : '';
  const texto = ruta && plan
    ? o + ' → ' + d + ' · ' + fmt(Math.round(ruta.distanciaM / 1000)) + ' km · ' + (nParadas ? fmt(nParadas) + (nParadas === 1 ? ' parada' : ' paradas') + ' de carga' : 'sin paradas de carga')
    : '';
  return (
    <section id="resumen" hidden={!visible}>
      <h2>Tu viaje</h2>
      <dl>
        <dt>Distancia</dt><dd id="r-distancia">{ruta ? fmt(ruta.distanciaM / 1000) + ' km' : ''}</dd>
        <dt>Duración al volante (sin contar la carga)</dt><dd id="r-duracion">{ruta ? duracion(ruta.tiempoS) : ''}</dd>
        <dt>Paradas propuestas</dt><dd id="r-paradas">{!plan ? '' : !hayParadas ? '—' : plan.fallo ? 'sin solución' : String(nParadas)}</dd>
        <dt>Cargadores <span id="r-plug">{c ? NOMBRE_ENCHUFE[c.enchufe] + filtro : ''}</span> a menos de 2 km en línea recta</dt>
        <dd id="r-cuantos">{plan ? fmt(plan.cargadores.lista.length) + (c.potenciaMinima ? ' de ' + fmt(plan.cargadores.sinFiltrar) : '') : ''}</dd>
        <dt>Tiempo de cálculo</dt><dd id="r-calculo">{calculo}</dd>
      </dl>
      <p className={mensajeTiempo.tipo === 'error' ? 'aviso' : 'nota'} id="tiempo-msg" hidden={!mensajeTiempo.txt}>{mensajeTiempo.txt}</p>
      <p className="nota" id="nota-tiempo">{notaTiempo}</p>
      <Compartir key={claveCompartir} enlace={enlace} texto={texto} alLlevar={alLlevar} />
    </section>
  );
}
