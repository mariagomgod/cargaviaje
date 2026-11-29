// Contraseñas: nunca se guardan. Se guarda su «huella» hecha con scrypt (viene con Node), con una sal distinta para cada persona.
// Formato guardado: scrypt$N$r$p$sal$huella  (los parámetros van dentro para poder endurecerlos en el futuro sin romper las cuentas que ya existen).
import { scrypt, randomBytes, timingSafeEqual } from 'node:crypto';

const PARAMS = { N: 32768, r: 8, p: 3 }; // 32 MiB y unos 0,2 s por contraseña: lo bastante lento para que adivinarlas sea carísimo
const LARGO = 64, MAX_MEMORIA = 128 * 1024 * 1024;

// Como mucho dos huellas a la vez: cada una usa 32 MiB de memoria y así nadie puede agotarla mandando muchos intentos a la vez.
let activas = 0; const cola = [];
async function turno() { if (activas >= 2) await new Promise((ok) => cola.push(ok)); activas++; }
function liberar() { activas--; const s = cola.shift(); if (s) s(); }

function derivar(clave, sal, { N, r, p }) {
  return new Promise((ok, mal) => scrypt(clave.normalize('NFKC'), sal, LARGO, { N, r, p, maxmem: MAX_MEMORIA }, (e, k) => (e ? mal(e) : ok(k))));
}

export async function hashClave(clave) {
  const sal = randomBytes(16);
  await turno();
  try { const h = await derivar(clave, sal, PARAMS); return ['scrypt', PARAMS.N, PARAMS.r, PARAMS.p, sal.toString('base64'), h.toString('base64')].join('$'); } finally { liberar(); }
}

export async function verificarClave(clave, guardado) {
  const t = String(guardado).split('$');
  if (t.length !== 6 || t[0] !== 'scrypt') return false;
  const params = { N: Number(t[1]), r: Number(t[2]), p: Number(t[3]) };
  if (!(params.N >= 1024 && params.N <= 1 << 20 && params.r >= 1 && params.r <= 16 && params.p >= 1 && params.p <= 16)) return false;
  const sal = Buffer.from(t[4], 'base64'), esperado = Buffer.from(t[5], 'base64');
  await turno();
  try {
    const h = await derivar(clave, sal, params);
    return h.length === esperado.length && timingSafeEqual(h, esperado);
  } finally { liberar(); }
}

// Para que entrar con un correo que no existe tarde lo mismo que con uno que sí existe (y no se pueda saber quién tiene cuenta midiendo el tiempo).
let falso;
export async function hashFalso() { if (!falso) falso = await hashClave('contraseña-que-nadie-usa'); return falso; }
