import { useRef, useState } from 'react';
import { guardarLeyendaCerrada, leerLeyendaCerrada } from '../almacen.js';

// El cuadro de «Colores del mapa» (la leyenda) sobre el mapa: niveles de potencia, parada propuesta, modo accesible y el botón para abrir las etiquetas cerradas.
export default function LeyendaMapa({ visible, accesible, hayEtiquetasCerradas, alCambiarModo, alAbrirEtiquetas }) {
  // En pantalla ancha empieza cerrada, y si la persona la abre o la cierra se acuerda (al refrescar la página queda como estaba); en el móvil, siempre plegada para no tapar el mapa.
  // En los dos casos la cruz (✕) la cierra y «Colores del mapa» la vuelve a abrir.
  const ancha = () => { try { return window.matchMedia('(min-width: 801px)').matches; } catch { return false; } };
  const [abierta, setAbierta] = useState(() => ancha() && !leerLeyendaCerrada());
  const poner = (si) => { setAbierta(si); if (ancha()) guardarLeyendaCerrada(!si); };
  const toggle = useRef(null);
  // La cruz (con el cuadro abierto) lo cierra y deja el foco en «Colores del mapa» para no perderlo.
  const cerrar = () => { poner(false); if (toggle.current) toggle.current.focus(); };
  return (
    <div id="leyenda-mapa" className={'leyenda-mapa' + (abierta ? ' abierta' : '')} role="group" aria-label="Colores del mapa" hidden={!visible}>
      <button type="button" className="ley-toggle" id="ley-toggle" ref={toggle} aria-expanded={abierta ? 'true' : 'false'} onClick={() => poner(!abierta)}>
        <svg className="ley-icono" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><circle cx="5" cy="6.5" r="1.8" /><circle cx="5" cy="12" r="1.8" /><circle cx="5" cy="17.5" r="1.8" /><path d="M10 6.5h10M10 12h10M10 17.5h10" /></svg>
        Colores del mapa
      </button>
      <button type="button" className="ley-cerrar" id="ley-cerrar" aria-label="Cerrar los colores del mapa" onClick={cerrar}>✕</button>
      <span className="leyenda-titulo" id="ley-titulo" hidden={!accesible}>{accesible ? 'Más oscuro y más grande = más potencia' : ''}</span>
      <span><span className="punto rapido"></span>Rápido · 150 kW o más</span>
      <span><span className="punto medio"></span>Medio · 50 a 149 kW</span>
      <span><span className="punto lento"></span>Lento · menos de 50 kW</span>
      <span><span className="anillo"></span>Parada propuesta</span>
      <label className="modo" htmlFor="modo-accesible"><input type="checkbox" id="modo-accesible" checked={accesible} onChange={(ev) => alCambiarModo(ev.target.checked)} />{' Modo accesible (daltonismo)'}</label>
      <button type="button" className="enlace" id="mostrar-etiquetas" hidden={!hayEtiquetasCerradas} onClick={alAbrirEtiquetas}>Abrir todas las etiquetas</button>
    </div>
  );
}
