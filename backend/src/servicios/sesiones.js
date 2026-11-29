// Sesiones: al iniciar sesión se crea un identificador al azar (256 bits) que viaja en una cookie y que en la base de datos solo se guarda como huella (SHA-256).
import { randomBytes, createHash } from 'node:crypto';

const FORMA_TOKEN = /^[A-Za-z0-9_-]{43}$/;
const huella = (t) => createHash('sha256').update(t).digest('hex');
const DIA = 86400000;

export function crearSesiones(db, { dias = 30, ahora = Date.now } = {}) {
  const duracion = dias * DIA;
  const iSesion = db.prepare('INSERT INTO sesiones (token_hash, usuario_id, creada_en, caduca_en) VALUES (?, ?, ?, ?)');
  const qSesion = db.prepare('SELECT s.token_hash AS h, s.caduca_en AS caduca, u.* FROM sesiones s JOIN usuarios u ON u.id = s.usuario_id WHERE s.token_hash = ?');
  const dSesion = db.prepare('DELETE FROM sesiones WHERE token_hash = ?');
  const uCaduca = db.prepare('UPDATE sesiones SET caduca_en = ? WHERE token_hash = ?');

  return {
    duracionS: Math.floor(duracion / 1000),
    crear(usuarioId) {
      const token = randomBytes(32).toString('base64url'), t = ahora();
      iSesion.run(huella(token), usuarioId, t, t + duracion);
      return token;
    },
    // La persona dueña de la cookie, o null si no hay sesión, ha caducado o la cookie no es de las nuestras.
    usuarioDe(token) {
      if (typeof token !== 'string' || !FORMA_TOKEN.test(token)) return null;
      const f = qSesion.get(huella(token));
      if (!f) return null;
      const t = ahora();
      if (f.caduca <= t) { dSesion.run(f.h); return null; }
      if (f.caduca - t < duracion - DIA) uCaduca.run(t + duracion, f.h); // mientras se use, la sesión se renueva (como mucho una vez al día)
      return f;
    },
    cerrar(token) { if (typeof token === 'string' && FORMA_TOKEN.test(token)) dSesion.run(huella(token)); },
    limpiar() { return db.prepare('DELETE FROM sesiones WHERE caduca_en <= ?').run(ahora()).changes; }
  };
}
