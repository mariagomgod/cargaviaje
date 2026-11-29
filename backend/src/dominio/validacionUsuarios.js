// Comprobación de lo que llega al registrarse o iniciar sesión. Los mensajes se enseñan tal cual debajo del campo.
import { ErrorApp } from './errores.js';

// La autonomía va de 30 a 1.000 km: es el mismo rango (y el mismo mensaje) que en el formulario del viaje.
export const LIMITES_USUARIO = { nombreMax: 60, apellidosMax: 100, emailMax: 254, claveMin: 8, claveMax: 128, marcaMax: 60, modeloMax: 80, anioMin: 1990, autonomiaMin: 30, autonomiaMax: 1000 };
const MUY_COMUNES = new Set(['12345678', '123456789', '1234567890', 'password', 'password1', 'contrasena', 'contrasena1', 'qwertyui', 'qwertyuiop', '11111111', '00000000', 'iloveyou', 'abcd1234', '87654321', 'cargaviaje']);

const mal = (m, campo) => new ErrorApp(m, { campo, codigo: 'dato-invalido' });
const esObjeto = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const hayControl = (t) => /[\u0000-\u001f\u007f]/.test(t);

function texto(valor, campo, { vacio, largo, max }) {
  if (typeof valor !== 'string') throw mal(vacio, campo);
  const t = valor.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (!t) throw mal(vacio, campo);
  if (t.length > max) throw mal(largo + ' (' + max + ' letras como máximo).', campo);
  if (hayControl(t)) throw mal('Hay un carácter que no se puede usar.', campo);
  return t;
}

export function validarEmail(valor) {
  const e = typeof valor === 'string' ? valor.trim().toLowerCase() : '';
  if (!e) throw mal('Escribe tu correo electrónico.', 'email');
  if (e.length > LIMITES_USUARIO.emailMax || !/^[^\s@]+@[^\s@.]+(\.[^\s@.]+)*\.[^\s@.]{2,}$/.test(e) || hayControl(e)) throw mal('Escribe un correo válido, por ejemplo nombre@correo.com.', 'email');
  return e;
}

export function validarClaveNueva(valor, email) {
  if (typeof valor !== 'string' || !valor) throw mal('Escribe una contraseña.', 'password');
  if (valor.length < LIMITES_USUARIO.claveMin) throw mal('La contraseña tiene que tener al menos ' + LIMITES_USUARIO.claveMin + ' caracteres.', 'password');
  if (valor.length > LIMITES_USUARIO.claveMax) throw mal('La contraseña es demasiado larga (' + LIMITES_USUARIO.claveMax + ' caracteres como máximo).', 'password');
  const simple = valor.normalize('NFKC').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  if (MUY_COMUNES.has(simple) || /^(.)\1+$/.test(simple) || (email && simple === email)) throw mal('Esa contraseña es demasiado fácil de adivinar. Prueba con otra más larga o menos común.', 'password');
  return valor;
}

export function validarRegistro(b, anioActual = new Date().getFullYear()) {
  if (!esObjeto(b)) throw new ErrorApp('Petición vacía.', { codigo: 'peticion-invalida' });
  // mismo orden que en la pantalla: así el primer error es el primer campo con problema
  const nombre = texto(b.nombre, 'nombre', { vacio: 'Escribe tu nombre.', largo: 'El nombre es demasiado largo', max: LIMITES_USUARIO.nombreMax });
  const apellidos = texto(b.apellidos, 'apellidos', { vacio: 'Escribe tus apellidos.', largo: 'Los apellidos son demasiado largos', max: LIMITES_USUARIO.apellidosMax });
  const email = validarEmail(b.email);
  const password = validarClaveNueva(b.password, email);
  const marca = texto(b.marca, 'marca', { vacio: 'Elige o escribe la marca de tu coche.', largo: 'La marca es demasiado larga', max: LIMITES_USUARIO.marcaMax });
  const modelo = texto(b.modelo, 'modelo', { vacio: 'Elige o escribe el modelo de tu coche.', largo: 'El modelo es demasiado largo', max: LIMITES_USUARIO.modeloMax });
  // Autonomía (obligatoria): número entero de km. Se acepta un número o un texto de cifras; todo lo demás (vacío, decimales, letras) es un error.
  const aut = typeof b.autonomia === 'number' ? b.autonomia : typeof b.autonomia === 'string' && /^\d{1,4}$/.test(b.autonomia.trim()) ? Number(b.autonomia) : NaN;
  const vacia = b.autonomia === undefined || b.autonomia === null || (typeof b.autonomia === 'string' && !b.autonomia.trim());
  if (vacia) throw mal('Escribe la autonomía de tu coche, en km.', 'autonomia');
  if (!(Number.isInteger(aut) && aut >= LIMITES_USUARIO.autonomiaMin && aut <= LIMITES_USUARIO.autonomiaMax)) throw mal('La autonomía tiene que estar entre 30 y 1.000 km.', 'autonomia');
  const anio = typeof b.anio === 'number' ? b.anio : typeof b.anio === 'string' && /^\d{4}$/.test(b.anio.trim()) ? Number(b.anio) : NaN;
  if (!(Number.isInteger(anio) && anio >= LIMITES_USUARIO.anioMin && anio <= anioActual + 1)) throw mal('Escribe el año de tu coche con 4 cifras (entre ' + LIMITES_USUARIO.anioMin + ' y ' + (anioActual + 1) + ').', 'anio');
  // El enchufe NO se pide: lo decide el servidor con la base de datos de vehículos (si la página lo mandara, se ignoraría).
  return { nombre, apellidos, email, password, marca, modelo, autonomia: aut, anio };
}

export function validarAcceso(b) {
  if (!esObjeto(b)) throw new ErrorApp('Petición vacía.', { codigo: 'peticion-invalida' });
  if (typeof b.email !== 'string' || !b.email.trim() || b.email.length > LIMITES_USUARIO.emailMax) throw mal('Escribe tu correo electrónico.', 'email');
  if (typeof b.password !== 'string' || !b.password) throw mal('Escribe tu contraseña.', 'password');
  if (b.password.length > LIMITES_USUARIO.claveMax) throw new ErrorApp('El correo o la contraseña no son correctos.', { status: 401, codigo: 'credenciales' });
  return { email: b.email.trim().toLowerCase(), password: b.password };
}
