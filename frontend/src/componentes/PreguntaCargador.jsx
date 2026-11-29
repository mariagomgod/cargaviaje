import { useEffect, useState } from 'react';
import { api } from '../api.js';

// «¿El cargador estaba disponible cuando llegaste?»: una pregunta rápida, de un toque, que sale una sola vez cuando ya ha pasado la hora a la que se calculó
// que la persona llegaría. Se puede ignorar («Ahora no») y no tapa nada: es una tarjeta más del panel.
//   pregunta: { ruta_id, cargador_texto } · alTerminar: la tarjeta se quita (contestada o cerrada)
export default function PreguntaCargador({ pregunta, alTerminar }) {
  const [estado, setEstado] = useState('preguntando'); // preguntando · enviando · gracias
  const [fallo, setFallo] = useState('');
  useEffect(() => { setEstado('preguntando'); setFallo(''); }, [pregunta && pregunta.ruta_id]);
  useEffect(() => {
    if (estado !== 'gracias') return undefined;
    const t = setTimeout(alTerminar, 3500);
    return () => clearTimeout(t);
  }, [estado]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!pregunta) return null;

  async function contestar(respuesta) {
    if (estado === 'enviando') return;
    setEstado('enviando'); setFallo('');
    try {
      await api.valoracionResponder(pregunta.ruta_id, respuesta);
      if (respuesta === 'no_fui') alTerminar(); else setEstado('gracias');
    } catch (e) {
      if (e && e.status === 404) { alTerminar(); return; } // ya estaba contestada (por ejemplo, en otro dispositivo)
      setEstado('preguntando'); setFallo('No he podido guardar tu respuesta. Vuelve a probar.');
    }
  }

  if (estado === 'gracias') return <div className="pregunta-cargador" id="pregunta-cargador" role="status"><p className="pregunta-gracias">¡Gracias! Nos ayuda a saber si los cargadores están libres.</p></div>;
  const ocupado = estado === 'enviando';
  return (
    <section className="pregunta-cargador" id="pregunta-cargador" aria-labelledby="pregunta-titulo">
      <p className="pregunta-titulo" id="pregunta-titulo">¿El cargador estaba disponible cuando llegaste?</p>
      <p className="pregunta-detalle">{'Hablamos de ' + pregunta.cargador_texto + ', la primera parada de tu último viaje.'}</p>
      <div className="pregunta-respuestas">
        <button type="button" className="accion" id="pregunta-si" disabled={ocupado} onClick={() => contestar('si')}>Sí</button>
        <button type="button" className="accion" id="pregunta-no" disabled={ocupado} onClick={() => contestar('no')}>No</button>
        <button type="button" className="accion" id="pregunta-no-fui" disabled={ocupado} onClick={() => contestar('no_fui')}>No hice el viaje</button>
        <button type="button" className="enlace" id="pregunta-luego" disabled={ocupado} onClick={alTerminar}>Ahora no</button>
      </div>
      <p className="aviso" id="pregunta-error" role="alert" hidden={!fallo}>{fallo}</p>
    </section>
  );
}
