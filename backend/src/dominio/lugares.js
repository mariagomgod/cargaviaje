// Sitios (origen y destino): cómo se describen y se ordenan las sugerencias de Geoapify.
import { bonitaProv } from './textos.js';

// Un sitio elegido de la lista solo vale si lo que hay escrito sigue siendo lo que se eligió y las coordenadas son de España, Portugal o Gibraltar.
export function lugarValido(x, texto) {
  return !!x && typeof x === 'object' && x.texto === texto && typeof x.nombre === 'string' && x.nombre.length <= 300 &&
    typeof x.lat === 'number' && typeof x.lon === 'number' && x.lat > 26 && x.lat < 45 && x.lon > -20 && x.lon < 6;
}

export function describirLugar(r) {
  const princ = String(r.address_line1 || r.name || r.city || String(r.formatted || '').split(',')[0] || '').trim();
  const resto = [];
  [r.city, r.county ? bonitaProv(r.county) : '', r.state].forEach((x) => {
    x = String(x == null ? '' : x).trim();
    if (x && x !== princ && resto.indexOf(x) < 0) resto.push(x);
  });
  if (!resto.length && r.address_line2) {
    const a2 = String(r.address_line2).replace(/,\s*España$/, '').trim();
    if (a2 && a2 !== princ) resto.push(a2);
  }
  const cc = String(r.country_code || '').toLowerCase(), pais = String(r.country || '').trim();
  if (cc && cc !== 'es' && pais && pais !== princ && !resto.some((x) => x.indexOf(pais) >= 0)) resto.push(pais);
  return { principal: princ, detalle: resto.join(', '), primero: resto[0] || '' };
}

// Orden de la lista: primero ciudades y pueblos, luego zonas (barrios, distritos, provincias), después códigos postales y, al final, calles y locales.
const PRIORIDAD_LUGAR = { city: 0, suburb: 1, district: 1, county: 2, state: 2, country: 3, postcode: 4, street: 5, amenity: 6, building: 6 };
const prioridadLugar = (tipo) => Object.prototype.hasOwnProperty.call(PRIORIDAD_LUGAR, tipo) ? PRIORIDAD_LUGAR[tipo] : 7;

// results: la lista «results» de la respuesta de autocompletar de Geoapify. Devuelve las sugerencias listas para enseñar.
export function procesarSugerencias(results) {
  const vistos = Object.create(null), lista = [];
  (Array.isArray(results) ? results : []).forEach((x) => {
    if (!x || x.lat == null || x.lon == null || !isFinite(Number(x.lat)) || !isFinite(Number(x.lon))) return;
    const d = describirLugar(x);
    if (!d.principal) return;
    const k = (d.principal + '|' + d.detalle).toLowerCase();
    if (vistos[k]) return;
    vistos[k] = true;
    lista.push({ principal: d.principal, detalle: d.detalle, primero: d.primero, lat: Number(x.lat), lon: Number(x.lon), tipo: String(x.result_type || ''), pais: String(x.country_code || '').toLowerCase(), orden: lista.length });
  });
  lista.sort((a, b) => (prioridadLugar(a.tipo) - prioridadLugar(b.tipo)) || (a.orden - b.orden)); // dentro de cada grupo se mantiene el orden de Geoapify
  return lista.map(({ orden, ...resto }) => resto);
}
