// Registro, inicio y cierre de sesión, y la consulta pública de vehículos (hace falta antes de tener cuenta, para rellenar el registro).
import { ErrorApp } from '../dominio/errores.js';
import { validarRegistro, validarAcceso } from '../dominio/validacionUsuarios.js';
import { hashClave, verificarClave, hashFalso } from '../servicios/claves.js';
import { usuarioPublico } from '../servicios/usuarios.js';
import { cookieSesion, cookieBorrada, leerCookie } from '../http/cookies.js';
import { Respuesta } from '../http/respuesta.js';

// Todo lo demás de la API exige sesión iniciada.
export const RUTAS_PUBLICAS = new Set([
  'GET /api/salud', 'GET /api/sesion', 'POST /api/sesion', 'DELETE /api/sesion', 'POST /api/registro',
  'GET /api/vehiculos/marcas', 'GET /api/vehiculos/modelos', 'GET /api/vehiculos/coincidencia'
]);

const minutos = (s) => Math.max(1, Math.ceil(s / 60));
const muchos = (esperaS, mensaje) => new Respuesta({ error: { mensaje, codigo: 'demasiados-intentos' } }, { status: 429, cabeceras: { 'retry-after': String(esperaS) } });

export function crearAcceso({ config, usuarios, sesiones, vehiculos, limiteAcceso, esHttps, seguimiento = { registro() {}, acceso() {} }, anioActual = () => new Date().getFullYear() }) {
  const segura = (req) => (config.cookieSegura === 'auto' ? esHttps(req) : config.cookieSegura);

  // Lo que la pantalla principal necesita saber del coche de esta persona: qué rellenar solo (o nada, si no está en la base de datos).
  function perfil(u) {
    const v = { marca: u.vehiculo_marca, modelo: u.vehiculo_modelo, anio: u.vehiculo_anio };
    const c = vehiculos.buscar(v);
    return { usuario: usuarioPublico(u), enBaseDeDatos: c.valido, autocompletado: vehiculos.autocompletado(c) };
  }

  return {
    'GET /api/sesion': async ({ usuario }) => (usuario ? perfil(usuario) : { usuario: null }),

    'POST /api/registro': async ({ cuerpo, ip }) => {
      const d = validarRegistro(cuerpo, anioActual()); // primero lo barato: un error al escribir un dato no gasta intentos
      const l = limiteAcceso.puedeRegistrar(ip);
      if (!l.ok) return muchos(l.esperaS, 'Se han creado muchas cuentas desde esta conexión. Vuelve a probar en ' + minutos(l.esperaS) + ' min.');
      const claveHash = await hashClave(d.password);
      // El enchufe lo decide el servidor con la base de datos de vehículos (por marca y modelo): lo que mande la página no cuenta, porque esa casilla no se puede editar.
      const enchufe = vehiculos.enchufeDelCoche({ marca: d.marca, modelo: d.modelo, anio: d.anio });
      const id = usuarios.crear({ email: d.email, nombre: d.nombre, apellidos: d.apellidos, claveHash, marca: d.marca, modelo: d.modelo, anio: d.anio, autonomia: d.autonomia, enchufe });
      seguimiento.registro(id, d); // analítica: no puede romper el registro
      // Sin sesión automática: después del registro la persona entra con el formulario de inicio de sesión.
      return new Respuesta({ ok: true, email: d.email }, { status: 201 });
    },

    'POST /api/sesion': async ({ cuerpo, req, ip }) => {
      const { email, password } = validarAcceso(cuerpo);
      const l = limiteAcceso.puedeEntrar({ ip, cuenta: email });
      if (!l.ok) return muchos(l.esperaS, 'Demasiados intentos fallidos. Vuelve a probar en ' + minutos(l.esperaS) + ' min.');
      const u = usuarios.porEmail(email);
      // Con un correo que no existe se hace el mismo trabajo, para que no se pueda saber quién tiene cuenta por lo que tarda la respuesta.
      const bien = await verificarClave(password, u ? u.clave_hash : await hashFalso());
      if (!u || !bien) {
        limiteAcceso.fallo({ ip, cuenta: email });
        throw new ErrorApp('El correo o la contraseña no son correctos.', { status: 401, codigo: 'credenciales' });
      }
      limiteAcceso.acierto({ cuenta: email });
      sesiones.cerrar(leerCookie(req)); // si ya había una sesión en este navegador, se sustituye por una nueva
      const token = sesiones.crear(u.id);
      usuarios.registrarAcceso(u.id);
      seguimiento.acceso(u); // analítica: no puede romper el inicio de sesión
      return new Respuesta(perfil(u), { cabeceras: { 'set-cookie': cookieSesion(token, { maxAgeS: sesiones.duracionS, segura: segura(req) }) } });
    },

    'DELETE /api/sesion': async ({ req }) => {
      sesiones.cerrar(leerCookie(req));
      return new Respuesta({ ok: true }, { cabeceras: { 'set-cookie': cookieBorrada({ segura: segura(req) }) } });
    },

    'GET /api/vehiculos/marcas': async () => ({ marcas: vehiculos.marcas() }),

    'GET /api/vehiculos/modelos': async ({ query }) => {
      const marca = String(query.get('marca') || '').trim().slice(0, 80);
      const modelos = marca ? vehiculos.modelos(marca) : null;
      // Una marca que no está no es un error: la persona la escribe a mano.
      return { marca, enBaseDeDatos: modelos !== null, modelos: modelos || [] };
    },

    'GET /api/vehiculos/coincidencia': async ({ query }) => {
      const anio = /^\d{4}$/.test(String(query.get('anio') || '')) ? Number(query.get('anio')) : null;
      const c = vehiculos.buscar({ marca: String(query.get('marca') || '').slice(0, 80), modelo: String(query.get('modelo') || '').slice(0, 80), anio });
      return { valido: c.valido, motivo: c.valido ? null : c.motivo, autocompletado: vehiculos.autocompletado(c) };
    }
  };
}
