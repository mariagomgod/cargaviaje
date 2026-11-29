// Error «esperado»: algo que se le puede explicar a la persona (campo mal escrito, sitio no encontrado, servicio caído…).
// `mensaje` va tal cual a la pantalla; `campo` (opcional) dice debajo de qué campo se escribe.
export class ErrorApp extends Error {
  constructor(mensaje, { status = 400, campo, codigo } = {}) {
    super(mensaje);
    this.name = 'ErrorApp';
    this.status = status;
    this.campo = campo;
    this.codigo = codigo || 'error';
    this.lugares = undefined; // sitios que ya se habían encontrado cuando falló lo que vino después (los pone planificar)
  }
}
