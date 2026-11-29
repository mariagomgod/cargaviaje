import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api, ErrorApp } from '../api.js';

// Muchos nombres se repiten (Finisterre, San Martín…). Al escribir sale una lista con la provincia y la comunidad para elegir el que se quiere.
// Cada consulta de sugerencias gasta 1 crédito de Geoapify: por eso se espera a que se pare de escribir, se piden 3 letras como mínimo
// y no se repite una consulta ya hecha. (El servidor además guarda las que ya ha pedido.)
const SUG_MIN = 3, SUG_ESPERA_MS = 350;
const cacheSug = new Map(); // lo que ya se ha pedido en esta pestaña, por texto en minúsculas

// Origen o destino: campo de texto con la lista de sitios que coinciden.
//   valor / elegido / encontrado: lo que hay escrito, el sitio elegido de la lista (o null) y el texto bajo el campo (ya no se usa: siempre vacío).
//   cierre: número que sube cuando hay que cerrar la lista desde fuera (al planificar o al intercambiar).
export default function CampoLugar({ id, etiqueta, valor, elegido, encontrado, error, cierre, acciones, alEscribir, alElegir, alAnunciar }) {
  const entrada = useRef(null);
  const estado = useRef({ turno: 0, reloj: null });
  const [lista, setLista] = useState([]);
  const [aviso, setAviso] = useState('');
  const [activo, setActivo] = useState(-1);
  const [abierto, setAbierto] = useState(false);

  const cerrar = () => { setAbierto(false); setActivo(-1); };

  // Cierre pedido desde fuera.
  useEffect(() => {
    if (!cierre) return;
    clearTimeout(estado.current.reloj); estado.current.turno++;
    cerrar();
  }, [cierre]);
  useEffect(() => () => clearTimeout(estado.current.reloj), []);

  function pintar(nueva, avisoNuevo) {
    setLista(nueva); setAviso(avisoNuevo || ''); setActivo(-1);
    setAbierto(nueva.length > 0 || !!avisoNuevo);
    alAnunciar(nueva.length ? nueva.length + (nueva.length === 1 ? ' sugerencia' : ' sugerencias') + '. Usa las flechas arriba y abajo y Intro para elegir.' : (avisoNuevo || ''));
  }

  function pedir(texto) {
    const k = texto.toLowerCase();
    if (cacheSug.has(k)) return Promise.resolve(cacheSug.get(k));
    return api.lugares(texto).then((r) => {
      const l = r && Array.isArray(r.resultados) ? r.resultados : [];
      cacheSug.set(k, l);
      return l;
    });
  }

  function alCambiarTexto(ev) {
    const v = ev.target.value, vt = v.trim(), s = estado.current;
    alEscribir(v);   // la pantalla quita el sitio elegido si ya no coincide con lo escrito
    clearTimeout(s.reloj); s.turno++;
    if (vt.length < SUG_MIN || (elegido && elegido.texto === vt)) { cerrar(); return; }
    const turno = s.turno;
    s.reloj = setTimeout(() => {
      pedir(vt).then((nueva) => {
        if (s.turno !== turno || document.activeElement !== entrada.current) return; // ya se ha escrito otra cosa o se ha salido del campo
        pintar(nueva, nueva.length ? '' : 'No encuentro ese sitio en España. Prueba con otro nombre.');
      }, (e) => {
        if (s.turno !== turno || document.activeElement !== entrada.current) return;
        pintar([], (e instanceof ErrorApp ? e.message : 'No puedo mostrar sugerencias ahora.') + ' Puedes escribir el sitio y pulsar «Planificar viaje».');
      });
    }, cacheSug.has(vt.toLowerCase()) ? 0 : SUG_ESPERA_MS);
  }

  function mover(delta) {
    const n = lista.length;
    if (!n) return;
    setActivo((a) => (a < 0 ? (delta > 0 ? 0 : n - 1) : (a + delta + n) % n));
  }

  function elegirSug(i) {
    const x = lista[i];
    if (!x) return;
    clearTimeout(estado.current.reloj); estado.current.turno++;
    cerrar();
    alElegir(x);
  }

  function alTeclear(ev) {
    const esta = abierto && lista.length > 0;
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      if (!esta) {
        const guardada = !elegido && cacheSug.get(ev.target.value.trim().toLowerCase());
        if (!guardada || !guardada.length) return;
        pintar(guardada, '');
        ev.preventDefault();
        setActivo(ev.key === 'ArrowDown' ? 0 : guardada.length - 1);
        return;
      }
      ev.preventDefault(); mover(ev.key === 'ArrowDown' ? 1 : -1);
    } else if (ev.key === 'Enter' && esta && activo >= 0) {
      ev.preventDefault(); elegirSug(activo);
    } else if (ev.key === 'Escape' && abierto) {
      ev.preventDefault(); cerrar();
    }
  }

  // La opción marcada se mantiene a la vista.
  useLayoutEffect(() => {
    if (activo < 0) return;
    const el = document.getElementById('sug-' + id + '-' + activo);
    if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
  }, [activo, id]);

  const hayLista = abierto && (lista.length > 0 || !!aviso);
  return (
    <div className="campo">
      {acciones
        ? <div className="etiqueta-fila"><label htmlFor={id}>{etiqueta}</label>{acciones}</div>
        : <label htmlFor={id}>{etiqueta}</label>}
      <div className="entrada">
        <input
          id={id} name={id} ref={entrada} value={valor} onChange={alCambiarTexto} onKeyDown={alTeclear} onBlur={cerrar}
          autoComplete="off" maxLength={120} placeholder="Ciudad o dirección" role="combobox" aria-autocomplete="list"
          aria-expanded={hayLista ? 'true' : 'false'} aria-controls={'sug-' + id} aria-describedby={'error-' + id}
          aria-invalid={error ? 'true' : undefined}
          aria-activedescendant={hayLista && activo >= 0 ? 'sug-' + id + '-' + activo : undefined}
        />
        <ul
          className="sugerencias" id={'sug-' + id} role="listbox" aria-label={'Sitios que coinciden con el ' + id} hidden={!hayLista}
          onMouseDown={(ev) => ev.preventDefault() /* pulsar la lista no quita el foco al campo */}
          onClick={(ev) => { const li = ev.target.closest ? ev.target.closest('[role="option"]') : null; if (li) elegirSug(Number(li.getAttribute('data-i'))); }}
        >
          {aviso ? <li className="sug-aviso" role="presentation">{aviso}</li> : null}
          {lista.map((x, i) => (
            <li key={i} id={'sug-' + id + '-' + i} role="option" aria-selected={i === activo ? 'true' : 'false'} data-i={i}>
              <span className="sug-n">{x.principal}</span>
              {x.detalle ? <span className="sug-d">{x.detalle}</span> : null}
            </li>
          ))}
        </ul>
      </div>
      <span className="encontrado" id={'encontrado-' + id}>{encontrado}</span>
      <p className="aviso error-campo" id={'error-' + id} role="alert" hidden={!error}>{error}</p>
    </div>
  );
}
