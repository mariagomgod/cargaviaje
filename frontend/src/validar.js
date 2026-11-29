// Lo que se comprueba en la pantalla antes de preguntar al servidor (el servidor lo vuelve a comprobar con los mismos mensajes).
export const MSG_AUTONOMIA = 'La autonomía tiene que estar entre 30 y 1.000 km.';
export const MSG_BATERIA = 'La batería tiene que estar entre 0 y 100 %.';
export const autonomiaValida = (s) => { const n = Number(s); return n >= 30 && n <= 1000; };
export const bateriaValida = (s) => /^\d{1,3}$/.test(String(s)) && Number(s) <= 100;

// ---------- registro e inicio de sesión (el servidor lo vuelve a comprobar con los mismos mensajes) ----------
export const MSG_EMAIL = 'Escribe un correo válido, por ejemplo nombre@correo.com.';
export const emailValido = (s) => { const e = String(s).trim(); return e.length <= 254 && /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)*\.[^\s@.]{2,}$/.test(e); };

// Devuelve { campo: mensaje } con TODOS los fallos a la vez (así se arreglan de una vez, no de uno en uno). Vacío = todo bien.
export function erroresDeRegistro(d, anioActual = new Date().getFullYear()) {
  const e = {};
  if (!d.nombre.trim()) e.nombre = 'Escribe tu nombre.';
  if (!d.apellidos.trim()) e.apellidos = 'Escribe tus apellidos.';
  if (!d.email.trim()) e.email = 'Escribe tu correo electrónico.'; else if (!emailValido(d.email)) e.email = MSG_EMAIL;
  if (!d.password) e.password = 'Escribe una contraseña.'; else if (d.password.length < 8) e.password = 'La contraseña tiene que tener al menos 8 caracteres.';
  if (!d.marca.trim()) e.marca = 'Elige o escribe la marca de tu coche.';
  if (!d.modelo.trim()) e.modelo = 'Elige o escribe el modelo de tu coche.';
  const au = String(d.autonomia === undefined || d.autonomia === null ? '' : d.autonomia).trim();
  if (!au) e.autonomia = 'Escribe la autonomía de tu coche, en km.'; else if (!(/^\d{1,4}$/.test(au) && autonomiaValida(au))) e.autonomia = MSG_AUTONOMIA;
  const a = /^\d{4}$/.test(d.anio.trim()) ? Number(d.anio) : NaN;
  if (!(a >= 1990 && a <= anioActual + 1)) e.anio = 'Escribe el año de tu coche con 4 cifras (entre 1990 y ' + (anioActual + 1) + ').';
  return e;
}
