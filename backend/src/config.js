// Configuración del servidor. Las claves y los ajustes salen del entorno o del archivo .env (que NO se sube a ningún repositorio).
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// Lector mínimo de .env: líneas CLAVE=valor, «#» para comentarios, valores con o sin comillas. Lo que ya esté en el entorno manda.
export function leerEnv(ruta) {
  const salida = {};
  if (!ruta || !existsSync(ruta)) return salida;
  for (const linea of readFileSync(ruta, 'utf8').split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(linea);
    if (!m || m[1].startsWith('#')) continue;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    else v = v.replace(/\s+#.*$/, '');
    salida[m[1]] = v;
  }
  return salida;
}

// Analítica de producto (Mixpanel). Sin MIXPANEL_TOKEN queda apagada y la app funciona igual.
const REGIONES_MIXPANEL = { eu: 'https://api-eu.mixpanel.com', us: 'https://api.mixpanel.com', in: 'https://api-in.mixpanel.com' };
function leerAnalitica(e) {
  const token = (e.MIXPANEL_TOKEN || '').trim();
  if (token && !/^[A-Za-z0-9]{16,64}$/.test(token)) throw new Error('MIXPANEL_TOKEN (archivo backend/.env) no parece un token de Mixpanel: son letras y números, sin espacios ni comillas. Cópialo de Mixpanel → Project settings → Access Keys → Project Token.');
  const region = (e.MIXPANEL_REGION || 'eu').trim().toLowerCase();
  if (!REGIONES_MIXPANEL[region]) throw new Error('MIXPANEL_REGION tiene que ser eu, us o in (la región que elegiste al crear el proyecto en Mixpanel).');
  const entorno = (e.ANALITICA_ENTORNO || 'local').trim().toLowerCase();
  if (!/^[a-z0-9_-]{1,30}$/.test(entorno)) throw new Error('ANALITICA_ENTORNO solo puede llevar letras sin tilde, números, guion y guion bajo (por ejemplo: local, pruebas, produccion).');
  const consola = e.ANALITICA_CONSOLA === '1';
  return {
    token, region, entorno, consola,
    url: (e.MIXPANEL_URL || REGIONES_MIXPANEL[region]).replace(/\/+$/, ''), // MIXPANEL_URL solo se usa en las pruebas
    activa: !!token || consola,
    loteMs: entero(e.ANALITICA_LOTE_MS, 5000), // cada cuánto se mandan los eventos acumulados
    esperaMs: entero(e.ANALITICA_ESPERA_MS, 10000),
    preguntaYa: e.ANALITICA_PREGUNTA_YA === '1' // SOLO PARA PROBAR: la pregunta de disponibilidad sale en cuanto se elige cargador (y sus respuestas llevan modo_prueba)
  };
}

const entero = (v, defecto) => { const n = parseInt(v, 10); return Number.isFinite(n) && n > 0 ? n : defecto; };

export function cargarConfig(env = process.env, rutaEnv = resolve(RAIZ, '.env')) {
  const e = { ...leerEnv(rutaEnv), ...Object.fromEntries(Object.entries(env).filter(([, v]) => v !== undefined && v !== '')) };
  return {
    puerto: entero(e.PORT, 3000),
    host: e.HOST || '127.0.0.1',
    claveGeoapify: (e.GEOAPIFY_API_KEY || '').trim(),
    claveGoogleMaps: (e.GOOGLE_MAPS_API_KEY || '').trim(),
    urlGeoapify: (e.GEOAPIFY_URL || 'https://api.geoapify.com').replace(/\/+$/, ''),
    urlOpenMeteo: (e.OPENMETEO_URL || 'https://api.open-meteo.com').replace(/\/+$/, ''),
    rutaCargadores: resolve(RAIZ, e.CARGADORES_PATH || 'data/cargadores.json'),
    rutaFrontend: resolve(RAIZ, e.FRONTEND_DIST || '../frontend/dist'),
    esperaMs: entero(e.ESPERA_MS, 20000),                       // tiempo máximo que se espera a Geoapify u Open-Meteo
    limitePorMinuto: entero(e.LIMITE_PETICIONES_MIN, 120),      // peticiones por minuto y por dirección IP
    confiarEnProxy: e.TRUST_PROXY === '1' || e.TRUST_PROXY === 'true', // detrás de un proxy (Vercel, nginx…): la IP viene en X-Forwarded-For
    origenCors: (e.CORS_ORIGIN || '').trim(),                   // solo si el frontend se sirve desde otro sitio (p. ej. un servidor de desarrollo)
    registro: e.LOG !== '0',                                    // escribir una línea por petición
    cacheRutas: { ttlMs: entero(e.CACHE_RUTAS_MIN, 30) * 60000, max: entero(e.CACHE_RUTAS_MAX, 200) },
    rutaBaseDatos: e.DB_PATH === ':memory:' ? ':memory:' : resolve(RAIZ, e.DB_PATH || 'data/cargaviaje.db'), // usuarios, sesiones y vehículos (un solo archivo)
    rutaVehiculos: resolve(RAIZ, e.VEHICULOS_CSV || 'data/vehiculos.csv'),                                   // el CSV de vehículos: al arrancar, si ha cambiado, se vuelve a cargar en la base de datos
    cookieSegura: e.COOKIE_SECURE === '1' ? true : e.COOKIE_SECURE === '0' ? false : 'auto',                  // «auto»: solo cuando la conexión es https
    sesionDias: entero(e.SESION_DIAS, 30),                                                                    // cuánto dura una sesión iniciada
    // Intentos de entrar o registrarse: protege las cuentas (adivinar contraseñas) y el servidor (crear cuentas sin parar)
    analitica: leerAnalitica(e),
    acceso: { fallosPorCuenta: entero(e.LOGIN_FALLOS_CUENTA, 5), fallosPorIp: entero(e.LOGIN_FALLOS_IP, 20), registrosPorIp: entero(e.REGISTROS_HORA_IP, 10), ventanaMin: entero(e.LOGIN_VENTANA_MIN, 15) }
  };
}
