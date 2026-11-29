import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { textoHora } from '../formato.js';
import { SALIDA_PREVISION, SALIDA_MAX, pad2, diaIso, aDia, hoyLocal, sumaDias, diasDesdeHoy, proximaHora, salidaMs } from '../fecha.js';
import { useCambioNativo } from '../hooks.js';

// Día y hora de salida: cuadro propio con «Establecer».
// El selector del navegador se quedaba abierto encima de los campos de debajo. Aquí se elige el día (calendario por meses, hasta un año
// vista; los 16 primeros tienen previsión del tiempo) y la hora, y «Establecer» guarda la salida y cierra el cuadro. «Cancelar», Escape o pulsar fuera lo cierran sin cambiar nada.

// Lo escrito en hora y minutos: qué vale y qué no.
function leerHM(horaTxt, minTxt) {
  const h = horaTxt.trim(), m = minTxt.trim();
  const okH = /^\d{1,2}$/.test(h) && Number(h) <= 23, okM = /^\d{1,2}$/.test(m) && Number(m) <= 59;
  return { okH, okM, h: okH ? pad2(Number(h)) : null, m: okM ? pad2(Number(m)) : null };
}

const titulo = (a, m) => { const t = new Date(a, m, 1).toLocaleDateString('es-ES', { month: 'long', year: 'numeric' }); return t.charAt(0).toUpperCase() + t.slice(1); };

export default function SelectorSalida({ valor, plegado, alCambiar }) {
  const ms = salidaMs(valor);
  const [b, setB] = useState(null);           // borrador mientras el cuadro está abierto: { dia, h, m (últimas válidas), a, mes (el mes que se ve), horaTxt, minTxt, intento }
  const abierto = b !== null;
  const panel = useRef(null), boton = useRef(null), horaRef = useRef(null), minRef = useRef(null);
  const foco = useRef(null);                  // dónde poner el foco cuando se pinte: { dia: 'AAAA-MM-DD' } | { panel: true } | { campo: 'hora' | 'min' } | { boton: true }

  // ---------- abrir y cerrar ----------
  function abrir() {
    const d = ms === null ? proximaHora() : new Date(ms);
    let dia = diaIso(d);
    const desde = diasDesdeHoy(dia);
    if (desde < 0 || desde > SALIDA_MAX) dia = diaIso(hoyLocal()); // un día que ya pasó o demasiado lejano se cambia por hoy
    const f = aDia(dia);
    foco.current = { dia, abrir: true };
    setB({ dia, h: pad2(d.getHours()), m: pad2(d.getMinutes()), a: f.getFullYear(), mes: f.getMonth(), horaTxt: pad2(d.getHours()), minTxt: pad2(d.getMinutes()), intento: false });
  }
  function cerrar(devolverFoco) {
    if (devolverFoco) foco.current = { boton: true };
    setB(null);
  }
  // Al plegar el formulario el cuadro se cierra sin tocar el foco.
  useEffect(() => { if (plegado) setB(null); }, [plegado]);

  // Foco y desplazamiento después de pintar.
  useLayoutEffect(() => {
    const f = foco.current;
    if (!f) return;
    foco.current = null;
    if (f.abrir && panel.current) { try { panel.current.scrollIntoView({ block: 'nearest' }); } catch (e) { /* sin desplazamiento */ } }
    if (f.boton) { if (boton.current) boton.current.focus(); return; }
    if (f.campo) { const el = (f.campo === 'hora' ? horaRef : minRef).current; if (el) { el.focus(); el.select(); } return; }
    if (f.dia) {
      const d = panel.current && panel.current.querySelector('.dia[data-dia="' + f.dia + '"]');
      if (d && !d.disabled) d.focus({ preventScroll: !!f.abrir }); else if (panel.current) panel.current.focus({ preventScroll: true });
    }
  });

  // Pulsar fuera del cuadro lo cierra sin cambiar nada.
  useEffect(() => {
    if (!abierto) return undefined;
    const f = (ev) => { if (!(ev.target.closest && ev.target.closest('#salida-caja'))) setB(null); };
    document.addEventListener('mousedown', f);
    return () => document.removeEventListener('mousedown', f);
  }, [abierto]);

  // ---------- el mes ----------
  function cambiarMes(delta) {
    const hoy = hoyLocal(), max = sumaDias(hoy, SALIDA_MAX);
    const t = new Date(b.a, b.mes + delta, 1);
    if (t < new Date(hoy.getFullYear(), hoy.getMonth(), 1) || t > new Date(max.getFullYear(), max.getMonth(), 1)) return;
    setB({ ...b, a: t.getFullYear(), mes: t.getMonth() });
  }
  // Marca un día; si está en otro mes, se pasa a ese mes. conFoco = true: el foco va al día (teclado).
  function irADia(iso, conFoco) {
    const d = aDia(iso);
    if (conFoco) foco.current = { dia: iso };
    setB({ ...b, dia: iso, ...(d.getFullYear() !== b.a || d.getMonth() !== b.mes ? { a: d.getFullYear(), mes: d.getMonth() } : {}) });
  }
  function teclaDia(ev) {
    const act = document.activeElement, iso = act && act.getAttribute ? act.getAttribute('data-dia') : null, k = ev.key;
    if (!iso) return;
    const cur = aDia(iso), sem = (cur.getDay() + 6) % 7;
    let dest = null;
    if (k === 'ArrowLeft') dest = sumaDias(cur, -1);
    else if (k === 'ArrowRight') dest = sumaDias(cur, 1);
    else if (k === 'ArrowUp') dest = sumaDias(cur, -7);
    else if (k === 'ArrowDown') dest = sumaDias(cur, 7);
    else if (k === 'Home') dest = sumaDias(cur, -sem);
    else if (k === 'End') dest = sumaDias(cur, 6 - sem);
    else if (k === 'PageUp' || k === 'PageDown') {
      const p = new Date(cur.getFullYear(), cur.getMonth() + (k === 'PageUp' ? -1 : 1), 1), dm = new Date(p.getFullYear(), p.getMonth() + 1, 0).getDate();
      dest = new Date(p.getFullYear(), p.getMonth(), Math.min(cur.getDate(), dm));
    }
    if (!dest) return;
    ev.preventDefault();
    const hoy = hoyLocal(), max = sumaDias(hoy, SALIDA_MAX);
    if (dest < hoy) dest = hoy;
    if (dest > max) dest = max;
    irADia(diaIso(dest), true); // al mover el foco se marca el día, como en un grupo de botones de opción
  }

  // ---------- hora y minutos ----------
  // La hora y los minutos se escriben (dos cifras como mucho; en el móvil sale el teclado de números). Flecha arriba y abajo suben y bajan.
  function ponerHM(horaTxt, minTxt) {
    const r = leerHM(horaTxt, minTxt);
    setB((x) => ({ ...x, horaTxt, minTxt, h: r.okH ? r.h : x.h, m: r.okM ? r.m : x.m }));
  }
  function escribir(cual, ev) {
    const limpio = ev.target.value.replace(/\D/g, '').slice(0, 2); // solo cifras
    if (cual === 'hora') ponerHM(limpio, b.minTxt); else ponerHM(b.horaTxt, limpio);
  }
  // al salir del campo: «7» pasa a «07»
  function completar(cual) {
    if (!b) return;
    const r = leerHM(b.horaTxt, b.minTxt);
    if (cual === 'hora' && r.okH) setB((x) => ({ ...x, horaTxt: r.h }));
    if (cual === 'min' && r.okM) setB((x) => ({ ...x, minTxt: r.m }));
  }
  function teclaHM(cual, ev) {
    if (ev.key === 'Enter') { ev.preventDefault(); ev.stopPropagation(); establecer(); return; } // Intro establece (y no manda el formulario)
    const paso = ev.key === 'ArrowUp' ? 1 : ev.key === 'ArrowDown' ? -1 : 0;
    if (!paso) return;
    ev.preventDefault();
    const campo = ev.target, tope = cual === 'hora' ? 23 : 59;
    let n = /^\d{1,2}$/.test(campo.value) ? Number(campo.value) : (paso > 0 ? -1 : tope + 1);
    n += paso;
    if (n > tope) n = 0;
    if (n < 0) n = tope; // da la vuelta: 23 → 0, 0 → 23
    if (cual === 'hora') ponerHM(pad2(n), b.minTxt); else ponerHM(b.horaTxt, pad2(n));
    foco.current = { campo: cual };
  }
  useCambioNativo(horaRef, () => completar('hora'), abierto);
  useCambioNativo(minRef, () => completar('min'), abierto);

  function establecer() {
    const r = leerHM(b.horaTxt, b.minTxt);
    if (!r.okH || !r.okM) { // no se cierra: hay algo mal escrito
      setB({ ...b, intento: true });
      foco.current = { campo: !r.okH ? 'hora' : 'min' };
      return;
    }
    const nuevo = b.dia + 'T' + r.h + ':' + r.m;
    cerrar(true);
    if (nuevo !== valor) alCambiar(nuevo);
  }
  function quitar() {
    cerrar(true);
    if (valor !== '') alCambiar('');
  }

  // ---------- lo que se ve ----------
  const hoy = hoyLocal(), max = sumaDias(hoy, SALIDA_MAX);
  let dias = null, hayLejos = false, resumen = '', malH = false, malM = false, errores = '', antDes = false, sigDes = false, primero = null, haySel = false;
  if (abierto) {
    const { a, mes } = b;
    const hueco = (new Date(a, mes, 1).getDay() + 6) % 7, n = new Date(a, mes + 1, 0).getDate();
    dias = [];
    for (let i = 0; i < hueco; i++) dias.push({ vacio: true, clave: 'v' + i });
    for (let dn = 1; dn <= n; dn++) {
      const d = new Date(a, mes, dn), iso = diaIso(d), desde = diasDesdeHoy(iso);
      const fuera = desde < 0 || desde > SALIDA_MAX, lejos = !fuera && desde >= SALIDA_PREVISION;
      if (iso === b.dia) haySel = true;
      if (!fuera && !primero) primero = iso;
      if (lejos) hayLejos = true;
      dias.push({
        clave: iso, iso, dn, fuera, lejos, hoy: desde === 0, marcado: iso === b.dia,
        etiqueta: d.toLocaleDateString('es-ES', d.getFullYear() === hoy.getFullYear() ? { weekday: 'long', day: 'numeric', month: 'long' } : { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) +
          (desde === 0 ? ' (hoy)' : '') + (lejos ? ', todavía sin previsión del tiempo' : '')
      });
    }
    antDes = a < hoy.getFullYear() || (a === hoy.getFullYear() && mes <= hoy.getMonth());
    sigDes = a > max.getFullYear() || (a === max.getFullYear() && mes >= max.getMonth());
    const r = leerHM(b.horaTxt, b.minTxt);
    malH = !r.okH && (b.intento || b.horaTxt.trim() !== '');
    malM = !r.okM && (b.intento || b.minTxt.trim() !== '');
    errores = [malH ? 'La hora tiene que estar entre 0 y 23.' : '', malM ? 'Los minutos tienen que estar entre 0 y 59.' : ''].filter(Boolean).join(' ');
    resumen = 'Salida: ' + textoHora(new Date(b.dia + 'T' + b.h + ':' + b.m).getTime()) + (diasDesdeHoy(b.dia) >= SALIDA_PREVISION ? '. Todavía no hay previsión del tiempo para ese día.' : '');
  }

  return (
    <div className="campo">
      <label htmlFor="salida-btn" id="salida-etq">Día y hora de salida</label>
      <div className="entrada" id="salida-caja">
        <input id="salida" name="salida" type="hidden" value={valor} />
        <button
          type="button" id="salida-btn" ref={boton} className={'selector' + (ms === null ? ' vacio' : '')}
          aria-haspopup="dialog" aria-expanded={abierto ? 'true' : 'false'} aria-controls="salida-panel"
          onClick={() => { if (abierto) cerrar(true); else abrir(); }}
        >{ms === null ? 'Elige el día y la hora' : textoHora(ms)}</button>
        <div
          id="salida-panel" ref={panel} className="salida-panel" role="dialog" aria-labelledby="salida-etq" tabIndex={-1} hidden={!abierto}
          onKeyDown={(ev) => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); cerrar(true); } }}
          onBlur={(ev) => {
            const a = ev.relatedTarget; // el foco se va a otro campo (Tab): se cierra sin cambiar nada
            if (a && panel.current && !panel.current.contains(a) && a !== boton.current) cerrar(false);
          }}
        >
          {abierto ? (
            <>
              <div className="sp-bloque">
                <div className="sp-mes">
                  <button type="button" className="sp-nav" id="salida-ant" aria-label="Mes anterior" aria-disabled={antDes ? 'true' : 'false'} onClick={() => cambiarMes(-1)}>&#8249;</button>
                  <span className="sp-mes-tit" id="sp-dia-tit" aria-live="polite">{titulo(b.a, b.mes)}</span>
                  <button type="button" className="sp-nav" id="salida-sig" aria-label="Mes siguiente" aria-disabled={sigDes ? 'true' : 'false'} onClick={() => cambiarMes(1)}>&#8250;</button>
                </div>
                <div className="sp-sem" aria-hidden="true"><span>L</span><span>M</span><span>X</span><span>J</span><span>V</span><span>S</span><span>D</span></div>
                <div className="dias" id="salida-dias" role="group" aria-labelledby="sp-dia-tit" onKeyDown={teclaDia}
                  onClick={(ev) => { const x = ev.target.closest ? ev.target.closest('.dia') : null; if (x && !x.disabled) irADia(x.getAttribute('data-dia'), false); }}>
                  {dias.map((d) => d.vacio
                    ? <span key={d.clave} aria-hidden="true"></span>
                    : (
                      <button
                        key={d.clave} type="button" className={'dia' + (d.hoy ? ' hoy' : '') + (d.lejos ? ' lejos' : '')} data-dia={d.iso}
                        disabled={d.fuera} aria-pressed={d.marcado ? 'true' : 'false'}
                        tabIndex={d.marcado || (!haySel && d.iso === primero) ? 0 : -1} aria-label={d.etiqueta}
                      >{d.dn}</button>
                    ))}
                </div>
                <p className="sp-nota" id="sp-nota" hidden={!hayLejos}>Los días en gris todavía no tienen previsión del tiempo (Open-Meteo da hasta 16 días); puedes elegirlos igualmente.</p>
              </div>
              <div className="sp-bloque">
                <span className="sp-tit" id="sp-hora-tit">Hora</span>
                <div className="sp-hora" role="group" aria-labelledby="sp-hora-tit">
                  <label className="sp-sel"><span className="solo-lectores">Hora, de 0 a 23</span>
                    <input id="salida-hora" ref={horaRef} className="sp-num" type="text" inputMode="numeric" maxLength={2} autoComplete="off" placeholder="HH"
                      value={b.horaTxt} onChange={(ev) => escribir('hora', ev)} onFocus={(ev) => ev.target.select()} onKeyDown={(ev) => teclaHM('hora', ev)}
                      aria-invalid={malH ? 'true' : 'false'} aria-describedby={malH ? 'salida-error' : undefined} />
                  </label>
                  <span className="sp-dos" aria-hidden="true">:</span>
                  <label className="sp-sel"><span className="solo-lectores">Minutos, de 0 a 59</span>
                    <input id="salida-min" ref={minRef} className="sp-num" type="text" inputMode="numeric" maxLength={2} autoComplete="off" placeholder="MM"
                      value={b.minTxt} onChange={(ev) => escribir('min', ev)} onFocus={(ev) => ev.target.select()} onKeyDown={(ev) => teclaHM('min', ev)}
                      aria-invalid={malM ? 'true' : 'false'} aria-describedby={malM ? 'salida-error' : undefined} />
                  </label>
                </div>
                <p className="aviso sp-error" id="salida-error" role="alert" hidden={!errores}>{errores}</p>
              </div>
              <p className="sp-resumen" id="salida-resumen" aria-live="polite">{resumen}</p>
              <div className="sp-pie">
                <button type="button" className="enlace" id="salida-quitar" onClick={quitar}>Quitar la salida</button>
                <span className="sp-pie-dcha">
                  <button type="button" className="enlace" id="salida-cancelar" onClick={() => cerrar(true)}>Cancelar</button>
                  <button type="button" className="principal" id="salida-establecer" onClick={establecer}>Establecer</button>
                </span>
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
