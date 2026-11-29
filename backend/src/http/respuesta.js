// Respuesta con estado y cabeceras propios (por ejemplo, para poner o borrar la cookie de sesión). Lo que devuelve un manejador sin envolver va con estado 200.
export class Respuesta {
  constructor(cuerpo, { status = 200, cabeceras = {} } = {}) { this.cuerpo = cuerpo; this.status = status; this.cabeceras = cabeceras; }
}
