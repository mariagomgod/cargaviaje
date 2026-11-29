// Paradas: regla de la app (entre el 60 % y el 90 % de la autonomía). No es un dato de ninguna fuente.
//
// Hace falta parar si lo que queda de ruta no cabe en el 90 % de la autonomía.
// Con la batería de salida por debajo del 100 %, la primera parada sigue la misma idea (llegar al cargador con entre un 10 % y un 40 % de batería):
// se busca entre (batería − 40) % y (batería − 10) % de la autonomía. Con el 100 % es exactamente el 60-90 % de siempre. Tras cada parada se supone la batería llena.
// Cada parada se elige en el tramo del 60 % al 90 %, desde la salida o desde la parada anterior,
// y entre los cargadores de ese tramo se propone el de más potencia (si empatan, el más cercano a la carretera).
// Si la persona ha elegido ella otro cargador del mismo tramo (elec[n] = ese cargador), se usa ese en lugar del propuesto
// y las paradas siguientes se calculan con la misma regla desde el cargador elegido. Sin elecciones, el resultado es el de siempre.
// Con el 40 % de batería o menos puede no haber ningún cargador dentro del margen del 10 %. Entonces la primera parada es el cargador más cercano al que llega el coche
// (hasta A·batería/100 km), aunque sea con menos del 10 % de batería, y se avisa en su tarjeta. Si no llega a ninguno, no hay solución y se dice.
import { metros, tramoDeRuta } from './geometria.js';

export const MISMO_SITIO_M = 50; // dos cargadores a menos de 50 m cuentan como el mismo sitio (decisión de la app, no de una fuente)
export const MAX_ALTERNATIVAS = 3;

// Alcance y tramo de búsqueda (en km desde donde sale el coche) de la parada k. La primera sale con la batería de salida; las demás, con la llena.
export function tramoParada(k, A, bateria) {
  const f = k === 0 ? bateria : 100;
  return { alcance: A * (f / 100), desde: Math.max(0, A * ((f - 40) / 100)), hasta: A * ((f - 10) / 100) };
}

export function calcularParadas(res, totalKm, autonomia, elec, bateria) {
  elec = elec || [];
  const b = bateria === undefined ? 100 : bateria;
  const paradas = [];
  let pos = 0;
  while (totalKm - pos > tramoParada(paradas.length, autonomia, b).hasta + 1e-9) {
    const k = paradas.length, tr = tramoParada(k, autonomia, b), desde = pos + tr.desde, hasta = pos + tr.hasta;
    let cand = res.filter((c) => c.km >= desde && c.km <= hasta && c.km > pos + 1e-9);
    cand.sort((a, c) => (c.kw - a.kw) || (a.dist - c.dist));
    let apuro = false;
    if (!cand.length && k === 0 && b <= 40) {
      cand = res.filter((c) => c.km > pos + 1e-9 && c.km <= pos + tr.alcance + 1e-9);
      cand.sort((p, q) => (p.km - q.km) || (q.kw - p.kw) || (p.dist - q.dist));
      apuro = cand.length > 0;
    }
    // La app propone dentro del tramo 60-90 %; la persona puede elegir cualquier cargador al que llegue el coche con una carga
    // (después de la salida o de la parada anterior y a menos de la autonomía). Una elección que ya no cumple eso se olvida.
    const e = elec[k], elegida = e && e !== cand[0] && e.km > pos + 1e-9 && e.km <= pos + tr.alcance + 1e-9 ? e : null;
    if (!cand.length && !elegida) {
      const sinAlcance = k === 0 && b <= 40;
      return { paradas, fallo: { desde: sinAlcance ? pos : desde, hasta: sinAlcance ? pos + tr.alcance : hasta, numero: paradas.length + 1, sinAlcance, alcance: tr.alcance } };
    }
    const c0 = elegida || cand[0];
    paradas.push({ c: c0, inicio: pos, desde: apuro ? pos : desde, hasta: apuro ? pos + tr.alcance : hasta, otras: cand.filter((x) => x !== c0), elegida: !!elegida, propuesta: cand[0] || null, apuro });
    pos = c0.km;
  }
  return { paradas, fallo: null };
}

// Qué se puede hacer con un cargador en el viaje que hay ahora (lo que enseña su ventana del mapa).
//  parada: es una de las paradas · propuesta: es la propuesta de la app en una parada que la persona ha cambiado ·
//  usable: sirve como parada n · salida / despues: no sirve (está en la salida o queda tras la última parada) · sin-paradas: el viaje no necesita parar.
export function usoCargador(c, sol, A, B) {
  const ps = sol.paradas;
  const inicio = (i) => (i === 0 ? 0 : ps[i - 1].c.km);
  let k = -1;
  for (let q = 0; q < ps.length; q++) if (ps[q].c === c) { k = q; break; }
  if (k >= 0) return { tipo: 'parada', numero: k + 1, elegida: ps[k].elegida };
  if (ps.length || sol.fallo) {
    // sirve para la primera parada a la que llega el coche desde la salida o la parada anterior (y para la que falta, si la hay)
    for (let q = 0; q < ps.length + (sol.fallo ? 1 : 0); q++) {
      if (c.km > inicio(q) + 1e-9 && c.km <= inicio(q) + tramoParada(q, A, B).alcance + 1e-9) { k = q; break; }
    }
    if (k >= 0 && ps[k] && ps[k].elegida && c === ps[k].propuesta) return { tipo: 'propuesta', numero: k + 1 };
    if (k >= 0) return { tipo: 'usable', numero: k + 1 };
    return { tipo: c.km <= 1e-9 ? 'salida' : 'despues' };
  }
  return { tipo: 'sin-paradas' };
}

export const nivel = (kw) => (kw >= 150 ? 'rapido' : kw >= 50 ? 'medio' : 'lento');
const porPotencia = (a, b) => (b.kw - a.kw) || (a.dist - b.dist);
const redondear5 = (pts) => pts.map((p) => [Math.round(p[0] * 1e5) / 1e5, Math.round(p[1] * 1e5) / 1e5]);

// Convierte un cargador del cálculo en lo que se envía a la pantalla.
function cargadorParaPantalla(c, uso) {
  return { id: c.id, lat: c.lat, lon: c.lon, nombre: c.nombre, op: c.op, prov: c.prov, h24: c.h24, kw: c.kw, nivel: nivel(c.kw), km: c.km, dist: c.dist, uso };
}

// Calcula las paradas de un viaje y devuelve todo lo que la pantalla necesita para enseñarlas.
//  res: cargadores cercanos que cumplen la potencia mínima · ruta: { pts, idx, distanciaM } · coche: { autonomia, bateria }
//  eleccionesIds: id del cargador que la persona ha elegido en cada parada (o null) · todosLen: cargadores del enchufe sin filtrar por potencia
export function calcularPlan({ res, todosLen, ruta, coche, eleccionesIds }) {
  const A = coche.autonomia, B = coche.bateria, totalKm = ruta.distanciaM / 1000;
  const porId = new Map(res.map((c) => [c.id, c]));
  const elecciones = (eleccionesIds || []).map((id) => (id === null || id === undefined ? undefined : porId.get(id)));
  const sol = calcularParadas(res, totalKm, A, elecciones, B);
  // una elección que ya no cabe se olvida
  const eleccionesFinal = elecciones.map((e, q) => (e && sol.paradas[q] && sol.paradas[q].c === e ? e.id : null));

  const paradas = sol.paradas.map((st, i) => {
    const c = st.c;
    const mismo = st.otras.filter((o) => metros(o, c) <= MISMO_SITIO_M).sort(porPotencia);
    const otras = st.otras.filter((o) => metros(o, c) > MISMO_SITIO_M).sort(porPotencia);
    const franja = tramoDeRuta(ruta, st.desde, st.hasta);
    return {
      numero: i + 1,
      cargador: c.id,
      elegida: st.elegida,
      apuro: st.apuro,
      inicioKm: st.inicio, desdeKm: st.desde, hastaKm: st.hasta,
      porcentajeAutonomia: Math.round((c.km - st.inicio) / A * 100),
      bateriaLlegada: Math.round((i === 0 ? B : 100) - (c.km - st.inicio) / A * 100), // batería con la que llega el coche a este cargador
      mismoSitio: { total: mismo.length, lista: mismo.slice(0, MAX_ALTERNATIVAS).map((o) => o.id) },
      otras: { total: otras.length, lista: otras.slice(0, MAX_ALTERNATIVAS).map((o) => ({ id: o.id, esPropuesta: st.elegida && o === st.propuesta })) },
      franja: franja.length > 1 ? redondear5(franja) : null
    };
  });
  let fallo = null;
  if (sol.fallo) {
    const f = sol.fallo, franja = tramoDeRuta(ruta, f.desde, f.hasta);
    fallo = { numero: f.numero, desdeKm: f.desde, hastaKm: f.hasta, sinAlcance: f.sinAlcance, alcanceKm: f.alcance, franja: franja.length > 1 ? redondear5(franja) : null };
  }
  const cargadores = res.map((c) => cargadorParaPantalla(c, usoCargador(c, sol, A, B)));
  const t0 = tramoParada(0, A, B);
  return {
    cargadores: { sinFiltrar: todosLen, lista: cargadores },
    paradas,
    fallo,
    elecciones: eleccionesFinal,
    primerTramo: { alcanceKm: t0.alcance, desdeKm: t0.desde, hastaKm: t0.hasta },
    // para el enlace de Google Maps (km y posición de cada parada, en orden)
    _paradasCargadores: sol.paradas.map((s) => s.c)
  };
}
