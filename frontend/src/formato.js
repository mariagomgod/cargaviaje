// Cómo se escriben los números, las distancias y las horas.
export const NOMBRE_ENCHUFE = { CCS: 'CCS', T2: 'Tipo 2', CHAdeMO: 'CHAdeMO' };
export const NOMBRE_PAIS = { pt: 'Portugal', gi: 'Gibraltar' };

// Formatea con coma decimal. Redondea antes para que -0,4 salga como «0» y no como «-0».
export function fmt(n, d) {
  const f = Math.pow(10, d || 0);
  return (Math.round(n * f) / f + 0).toLocaleString('es-ES', { maximumFractionDigits: d || 0, minimumFractionDigits: d || 0 });
}

export function distTexto(m) {
  const r = Math.round(m / 10) * 10;
  return r < 1000 ? fmt(r) + ' m' : fmt(m / 1000, 1) + ' km';
}

export function duracion(s) {
  if (!s) return '—';
  const min = Math.round(s / 60), h = Math.floor(min / 60);
  return h ? h + ' h ' + (min % 60) + ' min' : min + ' min';
}

export function textoHora(ms) {
  return new Date(ms).toLocaleString('es-ES', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

// «Madrid, España» -> «Madrid» (el país no se escribe cuando es España).
export const sinEspana = (nombre) => String(nombre).replace(/,\s*España$/, '');
export const primeraParte = (nombre) => String(nombre || '').split(',')[0].trim();

// Variables de color del diseño (el mapa las lee al dibujar).
export const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
