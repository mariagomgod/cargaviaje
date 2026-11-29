// La pregunta «¿El cargador estaba disponible cuando llegaste?». Cuando la persona elige parada o se lleva la ruta, se apunta aquí el primer cargador de su viaje
// y la hora a la que se calcula que llegaría; pasado un rato desde esa hora, la próxima vez que abra la app (en el dispositivo que sea) se le pregunta UNA vez.
// Se guarda en la base de datos del servidor (tabla «valoraciones») y no en el navegador, para que salga en cualquier dispositivo.
import { ErrorApp } from '../dominio/errores.js';

const HORA = 3600000, DIA = 86400000;
export const ESPERA_TRAS_LLEGADA = HORA;   // se pregunta una hora después de la llegada prevista
export const VALIDEZ = 14 * DIA;           // una pregunta sin contestar deja de salir 14 días después de cuando tocaba
const GUARDAR = 60 * DIA;                  // y se borra del todo a los 60 días

export function crearValoraciones(db, { ahora = Date.now, preguntarYa = false } = {}) {
  const iVal = db.prepare(`INSERT INTO valoraciones (usuario_id, ruta_id, busqueda_id, cargador_id, cargador_texto, operador, provincia, llegada_prevista, preguntar_desde, creada_en)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (usuario_id, ruta_id) DO UPDATE SET cargador_id = excluded.cargador_id, cargador_texto = excluded.cargador_texto, operador = excluded.operador, provincia = excluded.provincia,
      llegada_prevista = excluded.llegada_prevista, preguntar_desde = excluded.preguntar_desde WHERE valoraciones.respondida_en IS NULL`);
  const qPendiente = db.prepare(`SELECT ruta_id, cargador_texto FROM valoraciones WHERE usuario_id = ? AND respondida_en IS NULL AND preguntar_desde <= ? AND preguntar_desde >= ?
    ORDER BY preguntar_desde DESC LIMIT 1`);
  const qUna = db.prepare('SELECT * FROM valoraciones WHERE usuario_id = ? AND ruta_id = ? AND respondida_en IS NULL');
  const uResp = db.prepare('UPDATE valoraciones SET respondida_en = ? WHERE usuario_id = ? AND ruta_id = ? AND respondida_en IS NULL');
  const uCierraAnteriores = db.prepare('UPDATE valoraciones SET respondida_en = ? WHERE usuario_id = ? AND respondida_en IS NULL AND preguntar_desde <= ?');
  const dViejas = db.prepare('DELETE FROM valoraciones WHERE creada_en < ?');

  return {
    // Si ya se había apuntado esa ruta (y no se ha contestado), se actualiza: la pregunta es sobre el primer cargador de la ruta tal como queda al final.
    programar(usuarioId, { rutaId, busquedaId, cargadorId, cargadorTexto, operador, provincia, llegadaPrevista }) {
      const t = ahora();
      // preguntarYa (ANALITICA_PREGUNTA_YA=1) es solo para probar: toca preguntar ya, sin esperar a la llegada.
      iVal.run(usuarioId, rutaId, busquedaId, cargadorId, cargadorTexto, operador || null, provincia || null, llegadaPrevista, preguntarYa ? t - 1000 : llegadaPrevista + ESPERA_TRAS_LLEGADA, t);
    },
    // La pregunta que toca ahora (como mucho una, la más reciente), o null.
    pendiente(usuarioId) {
      const t = ahora();
      const f = qPendiente.get(usuarioId, t, t - VALIDEZ);
      return f ? { rutaId: f.ruta_id, cargadorTexto: f.cargador_texto } : null;
    },
    // Cierra la pregunta y devuelve lo que se guardó de ella (para el evento). Si no existe o ya está contestada: error 404.
    // La pregunta es sobre el ÚLTIMO viaje: al contestarla se dan por cerradas (sin respuesta) las anteriores que seguían sin contestar, para no preguntar
    // por viajes viejos en cada visita. Las que tocan más tarde (un viaje planificado para dentro de unos días) se conservan.
    responder(usuarioId, rutaId) {
      const f = qUna.get(usuarioId, rutaId);
      if (!f) throw new ErrorApp('Esa pregunta ya no existe o ya está contestada.', { status: 404, codigo: 'valoracion-no-encontrada' });
      const t = ahora();
      uResp.run(t, usuarioId, rutaId);
      uCierraAnteriores.run(t, usuarioId, f.preguntar_desde);
      return f;
    },
    limpiar: () => dViejas.run(ahora() - GUARDAR).changes
  };
}
