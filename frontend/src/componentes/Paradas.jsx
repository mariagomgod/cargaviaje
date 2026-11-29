import { useMemo } from 'react';
import { NOMBRE_ENCHUFE, NOMBRE_PAIS, fmt, distTexto } from '../formato.js';

// Cada resultado nuevo (otra batería, otra parada elegida…) vuelve a pintar la lista desde cero, como en la v21: se cierran las «Otras opciones» y
// el navegador recoloca el panel igual que antes. El tiempo y el desvío, que llegan después, no cambian el resultado y no la repintan.
let vez = 0;

// Lo que se ve de cada tarjeta mientras llegan el desvío por carretera y el tiempo previsto (vienen de otras consultas, más lentas).
function TextoDesvio({ d }) {
  if (!d) return null;
  if (d.tipo === 'calculando') return 'Calculando el desvío por carretera…';
  if (d.tipo === 'no') return 'Desvío por carretera: no disponible' + (d.mensaje ? '. ' + d.mensaje : '');
  const km = Math.max(0, d.km), min = d.min === null ? null : Math.max(0, d.min);
  if (km < 0.5 && (min === null || min < 1)) return 'Desvío por carretera: casi ninguno';
  return <>Desvío por carretera: <span className="num">{'+' + fmt(km, km < 10 ? 1 : 0) + ' km' + (min === null ? '' : ' · +' + fmt(min, 0) + ' min')}</span></>;
}
function TextoTiempo({ t }) {
  if (!t || !t.txt) return null;
  return <>Tiempo a la llegada: <span className="num">{t.txt}</span>{t.detalle ? ' (' + t.detalle + ')' : ''}</>;
}

function Tarjeta({ st, c, porId, desvio, tiempo, alElegir, alIrACargador, alReabrir }) {
  const n = st.numero, i = n - 1;
  const mismo = st.mismoSitio.lista.map((id) => porId.get(id)).filter(Boolean);
  const textoMismo = mismo.map((o) => o.op + ' (' + fmt(o.kw) + ' kW)').join(', ') + (st.mismoSitio.total > 3 ? ' y ' + fmt(st.mismoSitio.total - 3) + ' más' : '');
  const otras = st.otras.lista.map((o) => ({ o: porId.get(o.id), esProp: o.esPropuesta })).filter((x) => x.o);
  return (
    <div className="parada">
      <button
        type="button" className="parada-cab"
        onClick={() => { alIrACargador(c.id); alReabrir(n); }}
      >
        <span className="tit"><span className="tit-izq"><span className="anillo"></span>{'Parada ' + n}{st.elegida ? <>{' '}<span className="tuya">Elegida por ti</span></> : null}</span><span className="num">{'km ' + fmt(c.km)}</span></span>
        <span className="nom">{c.op + (c.prov ? ' · ' + c.prov : '')}</span>
        <span className="detalle"><span className="num">{fmt(c.kw) + ' kW'}</span>{' · en línea recta a ' + distTexto(c.dist) + ' de la carretera · ' + (c.h24 ? 'abre 24 h' : 'no consta que abra 24 h')}</span>
        <span className="detalle">{'Habrás recorrido el ' + fmt(st.porcentajeAutonomia) + ' % de tu autonomía.'}</span>
        {st.bateriaLlegada < 10 ? <span className="detalle reserva">{'Llegarías con un ' + fmt(Math.max(0, st.bateriaLlegada)) + ' % de batería, menos del 10 % de reserva: es un margen muy justo.'}</span> : null}
        {mismo.length ? <span className="detalle">{'En el mismo sitio (a menos de 50 m) también: ' + textoMismo + '.'}</span> : null}
      </button>
      <div className="parada-extra">
        <span className="p-desvio" data-n={n}><TextoDesvio d={desvio} /></span>
        <span className="p-tiempo" data-n={n}><TextoTiempo t={tiempo} /></span>
        {st.elegida ? <button type="button" className="enlace" aria-label={'Volver a la parada propuesta por la app en la parada ' + n} onClick={() => alElegir(i, null)}>Volver a la propuesta de la app</button> : null}
      </div>
      {st.otras.total ? (
        <details className="alt">
          <summary>{'Otras opciones en este tramo (' + st.otras.total + ')'}</summary>
          <ul>
            {otras.map(({ o, esProp }) => (
              <li key={o.id} className={'alt-fila' + (esProp ? ' es-propuesta' : '')}>
                <button type="button" className="alt-btn" title={o.nombre} onClick={() => alIrACargador(o.id)}>
                  {o.op + (o.prov ? ' · ' + o.prov : '') + ' · ' + fmt(o.kw) + ' kW · km ' + fmt(o.km) + (esProp ? ' · propuesta de la app' : '')}
                </button>
                <button
                  type="button" className="alt-usar"
                  aria-label={(esProp ? 'Volver a la propuesta de la app en la parada ' + n + ': ' : 'Usar como parada ' + n + ': ') + o.op + (o.prov ? ', ' + o.prov : '') + ', ' + fmt(o.kw) + ' kilovatios, kilómetro ' + fmt(o.km)}
                  onClick={() => alElegir(i, o.id)}
                >Usar esta parada</button>
              </li>
            ))}
          </ul>
          {st.otras.total > 3 ? <div style={{ marginTop: '6px' }}>Se muestran las 3 de más potencia.</div> : null}
        </details>
      ) : null}
    </div>
  );
}

// Cuando falta una parada, la app ofrece ella misma dónde parar: cargadores a los que llega el coche desde la salida o la parada anterior
// (el mismo alcance que usa «Usar como parada» en el mapa; no cambia la regla de paradas, solo enseña opciones para elegir).
// Primero los que dejan al menos un 10 % de batería, del más lejano al más cercano (así se avanza lo máximo sin quedarse justo);
// si no hay ninguno con esa reserva, los más cercanos, avisando del margen. Se saltan los que están a menos de 50 m de otro ya ofrecido. Orden y máximo (3): decisión de la app, sin fuente.
function opcionesParadaQueFalta(plan, fallo, porId) {
  const c = plan.coche, k = fallo.numero - 1;
  const ultima = plan.paradas.length ? porId.get(plan.paradas[plan.paradas.length - 1].cargador) : null;
  const ini = ultima ? ultima.km : 0, bateriaSalida = k === 0 ? c.bateria : 100;
  const llegada = (o) => bateriaSalida - (o.km - ini) / c.autonomia * 100;
  const mismoSitio = (a, b) => Math.hypot((a.lat - b.lat) * 111320, (a.lon - b.lon) * 111320 * Math.cos(a.lat * Math.PI / 180)) <= 50;
  const alcanzables = plan.cargadores.lista.filter((o) => o.km > ini + 1e-9 && o.km <= ini + fallo.alcanceKm + 1e-9);
  const seguros = alcanzables.filter((o) => llegada(o) >= 10).sort((a, b) => (b.km - a.km) || (b.kw - a.kw) || (a.dist - b.dist));
  const orden = seguros.length ? seguros : alcanzables.sort((a, b) => (a.km - b.km) || (b.kw - a.kw) || (a.dist - b.dist));
  const elegidos = [];
  for (const o of orden) { if (elegidos.length < 3 && !elegidos.some((e) => mismoSitio(e, o))) elegidos.push(o); }
  return elegidos.map((o) => ({ o, bateria: Math.max(0, Math.round(llegada(o))) }));
}

// «Paradas propuestas»: una tarjeta por parada, con el tiempo y el desvío cuando llegan, y el aviso (con paradas alternativas para elegir) si falta alguna.
//   plan: respuesta del servidor · porId: cargadores por id · desvios / tiempos: por número de parada
export default function Paradas({ plan, porId, hayParadas, desvios, tiempos, alElegir, alIrACargador, alReabrir, alVolverPropuestas }) {
  const idResultado = useMemo(() => ++vez, [plan]); // eslint-disable-line react-hooks/exhaustive-deps
  const c = plan ? plan.coche : null;
  const paradas = plan ? plan.paradas : [];
  const fallo = plan ? plan.fallo : null;
  const nElegidas = paradas.filter((s) => s.elegida).length;
  const totalKm = plan ? plan.ruta.distanciaM / 1000 : 0;
  const filtro = c && c.potenciaMinima ? ' de ' + fmt(c.potenciaMinima) + ' kW o más' : '';
  const t0 = plan ? plan.primerTramo : null;

  let vacio = null;
  if (plan && !paradas.length && !fallo) {
    vacio = c.bateria === 100
      ? 'No hace falta parar: el viaje (' + fmt(totalKm) + ' km) cabe en el 90 % de tu autonomía (' + fmt(c.autonomia * 0.9) + ' km).'
      : 'No hace falta parar: el viaje (' + fmt(totalKm) + ' km) cabe con la batería con la que sales (' + fmt(c.bateria) + ' %), dejando un 10 % de reserva: puedes hacer hasta ' + fmt(t0.hastaKm) + ' km.';
  }

  let textoFallo = '';
  if (fallo) {
    textoFallo = fallo.sinAlcance
      ? 'La parada 1 no se puede proponer: con el ' + fmt(c.bateria) + ' % de batería (según tu autonomía, unos ' + fmt(fallo.alcanceKm) + ' km) no llegas a ningún cargador ' + NOMBRE_ENCHUFE[c.enchufe] + filtro + ' cerca de la ruta. Carga el coche donde estés o sube la batería al salir.'
      : 'La parada ' + fallo.numero + ' no se puede proponer: entre el km ' + fmt(fallo.desdeKm) + ' y el km ' + fmt(fallo.hastaKm) +
        ' no hay ningún cargador ' + NOMBRE_ENCHUFE[c.enchufe] + filtro + ' cerca de la ruta.';
  }

  const opciones = fallo ? opcionesParadaQueFalta(plan, fallo, porId) : [];
  const fuera = plan ? plan.fuera : [];

  return (
    <section id="paradas-sec" hidden={!hayParadas}>
      <h2>Paradas propuestas</h2>
      <p className="nota paradas-aviso" id="paradas-aviso" role="status" hidden={!nElegidas}>
        {nElegidas ? 'Has elegido tú ' + (nElegidas === 1 ? 'una parada' : fmt(nElegidas) + ' paradas') + '. Las paradas siguientes se han vuelto a calcular con la misma regla.' : ''}
        {nElegidas ? <button type="button" className="enlace" id="volver-propuestas" onClick={alVolverPropuestas}>Volver a las paradas propuestas</button> : null}
      </p>
      <p className="desfase" id="aviso-fuera" role="status" hidden={!fuera.length}>
        {fuera.length ? 'Parte del viaje queda en ' + fuera.map((p) => NOMBRE_PAIS[p] || p.toUpperCase()).join(' y ') + ': la app solo tiene cargadores de España.' : ''}
      </p>
      <div id="paradas" key={idResultado}>
        {vacio ? <p style={{ margin: 0 }}>{vacio}</p> : null}
        {paradas.map((st) => {
          const car = porId.get(st.cargador);
          return car ? (
            <Tarjeta
              key={st.numero + '-' + st.cargador} st={st} c={car} porId={porId} desvio={desvios[st.numero]} tiempo={tiempos[st.numero]}
              alElegir={alElegir} alIrACargador={alIrACargador} alReabrir={alReabrir}
            />
          ) : null;
        })}
        {fallo ? <p className="aviso" style={{ margin: 0 }}>{textoFallo}</p> : null}
        {fallo && opciones.length ? (
          <div className="opciones-fallo" id="opciones-fallo">
            <p>Elige una de estas paradas:</p>
            <ul>
              {opciones.map(({ o, bateria }) => (
                <li key={o.id} className="alt-fila">
                  <button type="button" className="alt-btn" title={o.nombre} onClick={() => alIrACargador(o.id)}>
                    {o.op + (o.prov ? ' · ' + o.prov : '') + ' · ' + fmt(o.kw) + ' kW · km ' + fmt(o.km) + ' · llegas con un ' + fmt(bateria) + ' % de batería' + (bateria < 10 ? ' (margen muy justo)' : '')}
                  </button>
                  <button
                    type="button" className="alt-usar"
                    aria-label={'Usar como parada ' + fallo.numero + ': ' + o.op + (o.prov ? ', ' + o.prov : '') + ', ' + fmt(o.kw) + ' kilovatios, kilómetro ' + fmt(o.km)}
                    onClick={() => alElegir(fallo.numero - 1, o.id)}
                  >Usar esta parada</button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </section>
  );
}
