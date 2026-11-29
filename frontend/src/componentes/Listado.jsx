import { fmt, distTexto } from '../formato.js';

const ETIQ_NIVEL = { rapido: 'Rápido · 150 kW o más', medio: 'Medio · 50 a 149 kW', lento: 'Lento · menos de 50 kW' };

// «Cargadores cerca de la ruta»: la lista por km (se desplegaba cerrada) y la leyenda de colores con cuántos hay de cada nivel.
export default function Listado({ lista, filtro, accesible, abierto, alAbrir, alIrACargador }) {
  const hay = !!lista && lista.length > 0;
  const cont = { rapido: 0, medio: 0, lento: 0 };
  if (hay) lista.forEach((c) => { cont[c.nivel]++; });
  // Con el semáforo la leyenda se explica sola (cada línea dice el nivel y los kW). Solo el modo accesible necesita una frase.
  const frase = accesible ? 'Más oscuro y más grande = más potencia. Los tonos cambian en 50 y 150 kW.' : '¿No distingues el rojo y el verde? Activa «Modo accesible» en «Colores del mapa».';
  return (
    <section id="listado" hidden={!hay}>
      <h2>Cargadores cerca de la ruta</h2>
      <details id="lista-det" open={abierto} onToggle={(ev) => alAbrir(ev.currentTarget.open)}>
        <summary id="lista-resumen">{hay ? 'Ver los ' + fmt(lista.length) + ' cargadores' + filtro + ', por km' : 'Ver los cargadores, por km'}</summary>
        <div className="leyenda" id="leyenda">
          {hay ? <>
            <p className="leyenda-frase">{frase}</p>
            {['rapido', 'medio', 'lento'].map((n) => <span key={n}><span className={'punto ' + n}></span>{ETIQ_NIVEL[n] + ' (' + cont[n] + ')'}</span>)}
          </> : null}
        </div>
        <ol id="lista" style={{ marginTop: '10px' }}>
          {hay ? lista.map((c) => (
            <li key={c.id}>
              <button type="button" className="item" title={c.nombre} onClick={() => alIrACargador(c.id)}>
                <span className="l1"><span className="nombre">{c.op}</span><span className="kw"><span className={'punto ' + c.nivel}></span>{fmt(c.kw) + ' kW'}</span></span>
                <span className="l2">{(c.prov ? c.prov + ' · ' : '') + 'km ' + fmt(c.km) + ' · a ' + distTexto(c.dist)}</span>
              </button>
            </li>
          )) : null}
        </ol>
      </details>
    </section>
  );
}
