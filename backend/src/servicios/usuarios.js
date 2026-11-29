// Usuarios registrados. La contraseña no está aquí: solo su huella (ver claves.js).
import { ErrorApp } from '../dominio/errores.js';
import { esDuplicado } from './baseDatos.js';

// Lo que sabe la pantalla de una persona (sin la huella de la contraseña).
// autonomia y enchufe son null en las cuentas creadas antes de la versión 26 (y el enchufe también si el coche no estaba en la base de datos de vehículos).
export const usuarioPublico = (u) => ({
  nombre: u.nombre, apellidos: u.apellidos, email: u.email,
  vehiculo: { marca: u.vehiculo_marca, modelo: u.vehiculo_modelo, anio: u.vehiculo_anio, autonomia: u.vehiculo_autonomia ?? null, enchufe: u.vehiculo_enchufe ?? null }
});

export function crearUsuarios(db, { ahora = () => new Date() } = {}) {
  const iUsuario = db.prepare('INSERT INTO usuarios (email, nombre, apellidos, clave_hash, vehiculo_marca, vehiculo_modelo, vehiculo_anio, vehiculo_autonomia, vehiculo_enchufe, creado_en) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  const qEmail = db.prepare('SELECT * FROM usuarios WHERE email = ?');
  const uAcceso = db.prepare('UPDATE usuarios SET ultimo_acceso = ? WHERE id = ?');
  return {
    crear({ email, nombre, apellidos, claveHash, marca, modelo, anio, autonomia = null, enchufe = null }) {
      try { return Number(iUsuario.run(email, nombre, apellidos, claveHash, marca, modelo, anio, autonomia, enchufe, ahora().toISOString()).lastInsertRowid); }
      catch (e) { if (esDuplicado(e)) throw new ErrorApp('Ya hay una cuenta con ese correo. Inicia sesión o usa otro correo.', { status: 409, campo: 'email', codigo: 'email-repetido' }); throw e; }
    },
    porEmail: (email) => qEmail.get(email) || null,
    registrarAcceso: (id) => { uAcceso.run(ahora().toISOString(), id); }
  };
}
