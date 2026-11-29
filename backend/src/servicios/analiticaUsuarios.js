// Lo que la analítica necesita recordar de cada persona, en la base de datos de siempre (tabla nueva «analitica_usuarios»):
//   · su identificador al azar para Mixpanel (no se puede deducir del correo ni del número de usuario; si se borra a la persona, se borra con ella);
//   · cuántas rutas ha planificado y cuándo la última: así cada «route_planned» sabe si es la primera ruta y cuánto tiempo pasó desde la anterior.
import { randomUUID, createHash } from 'node:crypto';

const DIA = 86400000;

export function crearAnaliticaUsuarios(db, { ahora = Date.now } = {}) {
  const qFila = db.prepare('SELECT * FROM analitica_usuarios WHERE usuario_id = ?');
  const iFila = db.prepare('INSERT OR IGNORE INTO analitica_usuarios (usuario_id, id_analitica) VALUES (?, ?)');
  const uRuta = db.prepare('UPDATE analitica_usuarios SET rutas = ?, ultima_ruta_en = ?, ultima_ruta_id = ?, primera_ruta_id = COALESCE(primera_ruta_id, ?) WHERE usuario_id = ?');

  function fila(usuarioId) {
    const f = qFila.get(usuarioId);
    if (f) return f;
    iFila.run(usuarioId, randomUUID());
    return qFila.get(usuarioId);
  }

  return {
    // El identificador de esta persona para Mixpanel (se crea la primera vez que hace falta).
    idDe: (usuarioId) => fila(usuarioId).id_analitica,

    // ¿Esta ruta fue la primera que planificó la persona? (para marcar los cargadores elegidos en su primera ruta)
    esPrimeraRuta: (usuarioId, rutaId) => fila(usuarioId).primera_ruta_id === rutaId,

    // Apunta que la persona ha planificado una ruta. Devuelve { duplicada } o { numero, esPrimera, diasDesdeLaAnterior }.
    anotarRuta(usuarioId, rutaId) {
      const f = fila(usuarioId);
      if (f.ultima_ruta_id === rutaId) return { duplicada: true };
      const t = ahora(), numero = f.rutas + 1;
      uRuta.run(numero, t, rutaId, numero === 1 ? rutaId : null, usuarioId);
      return { duplicada: false, numero, esPrimera: numero === 1, diasDesdeLaAnterior: f.ultima_ruta_en ? Math.round(((t - f.ultima_ruta_en) / DIA) * 100) / 100 : null };
    }
  };
}

// Identificador estable de un cargador: sale de lo que lo define (dónde está y cómo se llama), no de su posición en el listado,
// que cambia cuando se actualizan los datos de MITECO. Así se puede seguir un mismo cargador de un mes a otro.
export function idDeCargador(k) {
  return createHash('sha1').update([k[0], k[1], k[2], k[3]].join('|')).digest('hex').slice(0, 12);
}
