// La base de datos de Cargaviaje: un solo archivo SQLite (el módulo «node:sqlite» ya viene con Node 22.13 o más nuevo; no hay que instalar nada).
//   · vehículos: marcas → modelos → generaciones (salen del CSV de vehículos eléctricos)
//   · usuarios y sesiones: quién se ha registrado y quién tiene la sesión iniciada
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const ESQUEMA = `
CREATE TABLE IF NOT EXISTS meta (clave TEXT PRIMARY KEY, valor TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS marcas (
  id INTEGER PRIMARY KEY,
  nombre TEXT NOT NULL UNIQUE,          -- tal como sale en el CSV
  clave TEXT NOT NULL UNIQUE            -- el mismo nombre sin tildes, mayúsculas ni signos: para encontrar «skoda» aunque se escriba «Škoda»
);
CREATE TABLE IF NOT EXISTS modelos (
  id INTEGER PRIMARY KEY,
  marca_id INTEGER NOT NULL REFERENCES marcas(id) ON DELETE CASCADE,
  nombre TEXT NOT NULL,
  clave TEXT NOT NULL,
  UNIQUE (marca_id, clave)
);
-- Una fila del CSV = una generación (periodo de fabricación) de un modelo, con los datos técnicos que da el CSV. Lo que el CSV no dice se queda vacío (NULL).
CREATE TABLE IF NOT EXISTS generaciones (
  id INTEGER PRIMARY KEY,
  modelo_id INTEGER NOT NULL REFERENCES modelos(id) ON DELETE CASCADE,
  periodo TEXT NOT NULL,                -- como en el CSV: «2019-2023» o «2023-actual»
  anio_desde INTEGER NOT NULL,
  anio_hasta INTEGER,                   -- NULL = se sigue fabricando
  tipo TEXT NOT NULL CHECK (tipo IN ('BEV', 'PHEV')),
  conector_ac TEXT,
  conector_dc TEXT,                     -- NULL = sin carga rápida en corriente continua
  potencia_ac_kw REAL,
  potencia_dc_kw REAL,
  autonomia_km INTEGER,                 -- el CSV actual no trae autonomía: queda vacío hasta que el CSV la incluya
  prioridad_marca INTEGER,
  notas TEXT,
  UNIQUE (modelo_id, periodo)
);

CREATE TABLE IF NOT EXISTS usuarios (
  id INTEGER PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,           -- siempre en minúsculas
  nombre TEXT NOT NULL,
  apellidos TEXT NOT NULL,
  clave_hash TEXT NOT NULL,             -- NUNCA la contraseña: solo su «huella» (scrypt con sal propia)
  vehiculo_marca TEXT NOT NULL,         -- lo elegido en la lista o escrito a mano
  vehiculo_modelo TEXT NOT NULL,
  vehiculo_anio INTEGER NOT NULL,
  vehiculo_autonomia INTEGER,           -- km, la escribe la persona al registrarse (desde la versión 26; vacío en las cuentas anteriores)
  vehiculo_enchufe TEXT,                -- CCS, T2 o CHAdeMO: lo saca el servidor de la base de datos de vehículos (nunca lo manda la página); vacío si el coche no está en ella
  creado_en TEXT NOT NULL,
  ultimo_acceso TEXT
);
CREATE TABLE IF NOT EXISTS sesiones (
  token_hash TEXT PRIMARY KEY,          -- huella (SHA-256) del identificador que lleva la cookie: si alguien viera la base de datos no podría usarlo
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  creada_en INTEGER NOT NULL,
  caduca_en INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sesiones_usuario ON sesiones (usuario_id);
CREATE INDEX IF NOT EXISTS sesiones_caduca ON sesiones (caduca_en);

-- Analítica (desde la versión 25). Tablas nuevas: no se toca ninguna de las anteriores y se crean solas al arrancar con una base de datos que ya existía.
-- A Mixpanel solo llega id_analitica, un identificador al azar que no se puede deducir de nada de la persona (ni de su correo ni de su número de usuario).
CREATE TABLE IF NOT EXISTS analitica_usuarios (
  usuario_id INTEGER PRIMARY KEY REFERENCES usuarios(id) ON DELETE CASCADE,
  id_analitica TEXT NOT NULL UNIQUE,
  rutas INTEGER NOT NULL DEFAULT 0,     -- cuántas rutas ha planificado (para saber si es la primera o la segunda…)
  ultima_ruta_en INTEGER,               -- cuándo planificó la última (milisegundos): da el tiempo entre una ruta y la siguiente
  ultima_ruta_id TEXT,                  -- para no contar dos veces la misma ruta si la página repite el aviso
  primera_ruta_id TEXT                  -- la primera ruta que planificó: así se sabe si un cargador se eligió en su primera ruta
);
-- La pregunta «¿El cargador estaba disponible cuando llegaste?»: se guarda aquí (no en el navegador) para que salga en cualquier dispositivo.
CREATE TABLE IF NOT EXISTS valoraciones (
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  ruta_id TEXT NOT NULL,
  busqueda_id TEXT NOT NULL,
  cargador_id TEXT NOT NULL,            -- identificador estable del cargador (no cambia aunque se actualice el listado de MITECO)
  cargador_texto TEXT NOT NULL,         -- lo que ve la persona en la pregunta: operador y provincia
  operador TEXT,
  provincia TEXT,
  llegada_prevista INTEGER NOT NULL,    -- cuándo se calculó que llegaría (milisegundos)
  preguntar_desde INTEGER NOT NULL,     -- a partir de cuándo se le pregunta (un rato después de la llegada prevista)
  creada_en INTEGER NOT NULL,
  respondida_en INTEGER,
  PRIMARY KEY (usuario_id, ruta_id)
);
CREATE INDEX IF NOT EXISTS valoraciones_usuario ON valoraciones (usuario_id, respondida_en, preguntar_desde);
`;

export const VERSION_ESQUEMA = 1;

export function abrirBaseDeDatos(ruta) {
  if (ruta !== ':memory:') mkdirSync(dirname(ruta), { recursive: true });
  const db = new DatabaseSync(ruta);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  if (ruta !== ':memory:') db.exec('PRAGMA journal_mode = WAL;'); // varias lecturas a la vez mientras se escribe, y no se pierde nada si se corta la luz
  db.exec(ESQUEMA);
  if (!db.prepare('PRAGMA table_info(analitica_usuarios)').all().some((c) => c.name === 'primera_ruta_id')) db.exec('ALTER TABLE analitica_usuarios ADD COLUMN primera_ruta_id TEXT'); // por si la tabla se creó con una versión de prueba anterior
  // Versión 26: autonomía y enchufe del coche en el perfil. Una base de datos que ya existía los recibe vacíos para las cuentas anteriores (la pantalla principal sigue como antes con ellas).
  const colUsuarios = db.prepare('PRAGMA table_info(usuarios)').all().map((c) => c.name);
  if (!colUsuarios.includes('vehiculo_autonomia')) db.exec('ALTER TABLE usuarios ADD COLUMN vehiculo_autonomia INTEGER');
  if (!colUsuarios.includes('vehiculo_enchufe')) db.exec('ALTER TABLE usuarios ADD COLUMN vehiculo_enchufe TEXT');
  const v = db.prepare("SELECT valor FROM meta WHERE clave = 'version_esquema'").get();
  if (!v) db.prepare("INSERT INTO meta (clave, valor) VALUES ('version_esquema', ?)").run(String(VERSION_ESQUEMA));
  return db;
}

// Varias escrituras como una sola: o se hacen todas o no se hace ninguna.
export function enTransaccion(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { try { db.exec('ROLLBACK'); } catch { /* ya deshecha */ } throw e; }
}

export const esDuplicado = (e) => !!e && typeof e.message === 'string' && /UNIQUE constraint failed/.test(e.message);
