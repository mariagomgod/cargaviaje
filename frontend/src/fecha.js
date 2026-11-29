// Día y hora de salida (fechas en hora local, sin zona).
export const SALIDA_PREVISION = 16; // días de previsión que da Open-Meteo: hoy y los 15 siguientes
export const SALIDA_MAX = 365;      // hasta cuándo se puede elegir (un año)
export const pad2 = (n) => String(n).padStart(2, '0');
export const isoLocal = (d) => d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + 'T' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
export const proximaHora = () => { const d = new Date(); d.setMinutes(0, 0, 0); d.setHours(d.getHours() + 1); return d; };
export const diaIso = (d) => isoLocal(d).slice(0, 10);
export const aDia = (iso) => new Date(iso + 'T00:00');
export const hoyLocal = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
export const sumaDias = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
export const diasDesdeHoy = (iso) => Math.round((aDia(iso) - hoyLocal()) / 86400000);
// Milisegundos de una salida «AAAA-MM-DDTHH:MM» (hora local), o null si está vacía o no vale.
export function salidaMs(v) { const d = v ? new Date(v) : null; return d && !isNaN(d.getTime()) ? d.getTime() : null; }
