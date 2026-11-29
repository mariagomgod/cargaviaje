import { useRef, useState } from 'react';

// Copia un texto al portapapeles. Si el navegador no tiene el portapapeles moderno (o lo niega), se prueba el método antiguo.
function copiarTexto(txt) {
  const viejo = () => new Promise((ok, ko) => {
    const ta = document.createElement('textarea');
    ta.value = txt; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;left:-9999px;top:0';
    document.body.appendChild(ta); ta.select();
    let bien = false;
    try { bien = document.execCommand('copy'); } catch (e) { bien = false; }
    ta.remove();
    if (bien) ok(); else ko(new Error('no se pudo copiar'));
  });
  if (navigator.clipboard && navigator.clipboard.writeText) {
    try { return navigator.clipboard.writeText(txt).catch(viejo); } catch (e) { return viejo(); }
  }
  return viejo();
}

// «Abrir en Google Maps» y «Compartir» (el menú de compartir del propio dispositivo). El enlace lo construye el servidor (url, y cuántas paradas caben en él).
// Se vuelve a crear con cada viaje o cada cambio de paradas (la pantalla le pone otra «key»): el enlace siempre es el del viaje que se ve.
//   enlace: { url, incluidas, total } · texto: lo que se comparte («Madrid → Valencia · 355 km · 1 parada de carga»)
//   alLlevar(via): se llama cuando la persona se lleva la ruta de verdad (abre Google Maps o la comparte); solo sirve para la analítica
export default function Compartir({ enlace, texto, alLlevar }) {
  const [msg, setMsg] = useState('');
  const [manual, setManual] = useState(false);
  const campo = useRef(null);
  const url = enlace ? enlace.url : '';
  const n = enlace ? enlace.total : 0;

  let limite = '';
  if (n > 9) limite = 'Google Maps admite 9 paradas intermedias: el enlace lleva las 9 primeras de las ' + n.toLocaleString('es-ES') + ', las demás no van en él.';

  const llevar = (via) => { try { if (alLlevar) alLlevar(via); } catch { /* la analítica no puede romper nada */ } };
  function copiar(antes) {
    if (!enlace) return;
    setManual(false);
    copiarTexto(url).then(() => { setMsg(antes + 'Enlace copiado.'); llevar('copiar_enlace'); }, () => {
      setMsg(antes + 'No se ha podido copiar. Copia el enlace de aquí:');
      setManual(true);
      setTimeout(() => { if (campo.current) { campo.current.focus(); campo.current.select(); } }, 0);
    });
  }
  function compartir() {
    if (!enlace) return;
    let p;
    try { p = navigator.share({ title: 'Viaje en coche eléctrico', text: texto, url }); } catch (e) { p = Promise.reject(e); }
    Promise.resolve(p).then(() => { setMsg(''); llevar('compartir'); }, (e) => {
      if (e && e.name === 'AbortError') return;   // la persona cerró el menú sin compartir
      copiar('No se ha podido abrir el menú de compartir. ');
    });
  }

  return (
    <div className="compartir" id="compartir" hidden={!enlace}>
      <div className="acciones-viaje">
        <a className="accion principal-a" id="abrir-gmaps" href={url || 'https://www.google.com/maps'} target="_blank" rel="noopener" aria-label="Abrir en Google Maps (se abre en una pestaña nueva)" onClick={() => llevar('abrir_google_maps')}>Abrir en Google Maps</a>
        <button type="button" className="accion" id="compartir-viaje" hidden={typeof navigator.share !== 'function'} onClick={compartir}>Compartir</button>
      </div>
      <p className="nota" id="compartir-msg" role="status" aria-live="polite">{msg}</p>
      <input type="text" id="compartir-url" ref={campo} readOnly hidden={!manual} aria-label="Enlace de Google Maps" value={manual ? url : ''} />
      <p className="nota" id="compartir-limite" hidden={!limite}>{limite}</p>
    </div>
  );
}
