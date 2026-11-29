// Geometría de la ruta y búsqueda de cargadores cerca de ella.
import { bonito, bonitaProv } from './textos.js';

export const RADIO_M = 2000;   // distancia máxima de un cargador a la ruta
export const CELDA = 3000;     // tamaño de celda del índice espacial (m); debe ser mayor que RADIO_M
const RAD = Math.PI / 180, R_TIERRA = 6378137;

// Devuelve la ruta como lista de [lat, lon]. Detecta el orden de las coordenadas por si viniera como [lon, lat].
export function aplanar(g) {
  const lineas = g.type === 'MultiLineString' ? g.coordinates : g.type === 'LineString' ? [g.coordinates] : [];
  const pts = [];
  for (const l of lineas) {
    for (const p of l) {
      const u = pts[pts.length - 1];
      if (!u || u[0] !== p[0] || u[1] !== p[1]) pts.push([p[0], p[1]]);
    }
  }
  if (!pts.length) return pts;
  const a = pts[0];
  const yaEsLatLon = a[0] > 26 && a[0] < 45 && a[1] > -20 && a[1] < 6;
  return yaEsLatLon ? pts : pts.map((p) => [p[1], p[0]]);
}

// Proyección Mercator: es igual en todas direcciones en cada punto, y la distancia real
// es la distancia en el plano multiplicada por cos(latitud).
export function proy(lat, lon) { return [lon * RAD * R_TIERRA, Math.log(Math.tan(Math.PI / 4 + lat * RAD / 2)) * R_TIERRA]; }

export function indexarRuta(pts) {
  const n = pts.length, xs = new Float64Array(n), ys = new Float64Array(n), cum = new Float64Array(n);
  const kseg = new Float64Array(n); // cos(latitud) de cada tramo: pasa del plano a metros reales
  let latMax = 0;
  for (let i = 0; i < n; i++) {
    const p = proy(pts[i][0], pts[i][1]); xs[i] = p[0]; ys[i] = p[1];
    latMax = Math.max(latMax, Math.abs(pts[i][0]));
    if (i > 0) {
      kseg[i - 1] = Math.cos((pts[i][0] + pts[i - 1][0]) / 2 * RAD);
      cum[i] = cum[i - 1] + Math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1]) * kseg[i - 1];
    }
  }
  const estira = 1 / Math.cos((latMax + 0.05) * RAD); // cuánto se estiran las distancias en el plano
  const celda = CELDA * estira, paso = 500 * estira;
  const celdas = new Map();
  const reg = (x, y, seg) => {
    const k = Math.floor(x / celda) + ',' + Math.floor(y / celda);
    let a = celdas.get(k);
    if (!a) { a = []; celdas.set(k, a); }
    if (a[a.length - 1] !== seg) a.push(seg);
  };
  for (let i = 0; i < n - 1; i++) {
    const dx = xs[i + 1] - xs[i], dy = ys[i + 1] - ys[i];
    const pasos = Math.max(1, Math.ceil(Math.hypot(dx, dy) / paso));
    for (let s = 0; s <= pasos; s++) reg(xs[i] + dx * s / pasos, ys[i] + dy * s / pasos, i);
  }
  return { xs, ys, cum, kseg, celda, celdas, n };
}

// Cargadores del enchufe `plug` a menos de RADIO_M de la ruta, ordenados por km. `id` es la posición en el listado de MITECO.
// ruta: { pts, idx, distanciaM }; cargadores: el listado [lat, lon, nombre, operador, provincia, 24h, { enchufe: kW }].
export function buscarCercanos(ruta, cargadores, plug) {
  const idx = ruta.idx, pts = ruta.pts;
  const total = idx.cum[idx.n - 1];
  const escala = ruta.distanciaM && total ? ruta.distanciaM / total : 1;
  const margen = 0.03;
  let minLat = Infinity, maxLat = -Infinity, minLon = Infinity, maxLon = -Infinity;
  for (const p of pts) {
    if (p[0] < minLat) minLat = p[0]; if (p[0] > maxLat) maxLat = p[0];
    if (p[1] < minLon) minLon = p[1]; if (p[1] > maxLon) maxLon = p[1];
  }
  minLat -= margen; maxLat += margen; minLon -= margen; maxLon += margen;
  const marca = new Int32Array(idx.n - 1).fill(-1);
  const salida = [];
  for (let c = 0; c < cargadores.length; c++) {
    const k = cargadores[c], kw = k[6][plug];
    if (kw === undefined) continue;
    const lat = k[0], lon = k[1];
    if (lat < minLat || lat > maxLat || lon < minLon || lon > maxLon) continue;
    const pp = proy(lat, lon), px = pp[0], py = pp[1], kc = Math.cos(lat * RAD);
    const cx = Math.floor(px / idx.celda), cy = Math.floor(py / idx.celda);
    let mejorD = Infinity, mejorKm = 0;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const lista = idx.celdas.get((cx + a) + ',' + (cy + b));
      if (!lista) continue;
      for (let j = 0; j < lista.length; j++) {
        const i = lista[j];
        if (marca[i] === c) continue;
        marca[i] = c;
        const ax = idx.xs[i], ay = idx.ys[i], dx = idx.xs[i + 1] - ax, dy = idx.ys[i + 1] - ay;
        const l2 = dx * dx + dy * dy;
        let t = l2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
        t = Math.max(0, Math.min(1, t));
        const d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy)) * kc;
        if (d < mejorD) { mejorD = d; mejorKm = (idx.cum[i] + t * Math.sqrt(l2) * idx.kseg[i]) * escala / 1000; }
      }
    }
    if (mejorD <= RADIO_M) {
      salida.push({ id: c, lat, lon, nombre: k[2], operador: k[3], provincia: k[4], op: bonito(k[3]), prov: bonitaProv(k[4]), h24: k[5] === 1, kw, km: mejorKm, dist: mejorD });
    }
  }
  salida.sort((x, y) => x.km - y.km);
  return salida;
}

// Puntos de la ruta entre dos kilómetros (para dibujar la franja donde se busca cada parada).
export function tramoDeRuta(ruta, desdeKm, hastaKm) {
  const idx = ruta.idx, esc = ruta.distanciaM / idx.cum[idx.n - 1], out = [];
  for (let i = 0; i < idx.n; i++) {
    const km = idx.cum[i] * esc / 1000;
    if (km >= desdeKm && km <= hastaKm) out.push(ruta.pts[i]);
  }
  return out;
}

// Metros entre dos puntos cercanos (aproximación plana, de sobra para unos cientos de metros).
export function metros(a, b) {
  const dy = (b.lat - a.lat) * 111320, dx = (b.lon - a.lon) * 111320 * Math.cos(a.lat * Math.PI / 180);
  return Math.sqrt(dx * dx + dy * dy);
}
