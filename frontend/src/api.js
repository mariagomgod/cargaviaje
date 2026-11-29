// Las únicas llamadas que hace la página: todas al servidor de Cargaviaje (/api). Geoapify, Open-Meteo y las claves viven allí.
export class ErrorApp extends Error {
  constructor(mensaje, { campo, status, codigo, lugares } = {}) {
    super(mensaje);
    this.name = 'ErrorApp';
    this.campo = campo;
    this.status = status;
    this.codigo = codigo;
    this.lugares = lugares; // sitios que el servidor ya había encontrado cuando falló la ruta
  }
}

// Si el servidor dice que ya no hay sesión (caducó o se cerró en otro sitio), la pantalla vuelve al inicio de sesión.
let alSinSesion = null;
export function alPerderSesion(fn) { alSinSesion = fn; }

async function pedir(ruta, { cuerpo, signal, metodo } = {}) {
  let r;
  try {
    r = await fetch('/api' + ruta, cuerpo === undefined && !metodo
      ? { signal }
      : { method: metodo || 'POST', headers: cuerpo === undefined ? {} : { 'content-type': 'application/json' }, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo), signal });
  } catch (e) {
    if (e && e.name === 'AbortError') throw e;
    throw new ErrorApp('No he podido conectar con el servidor. Comprueba tu conexión a internet y que el servidor está encendido.', { codigo: 'sin-servidor' });
  }
  let js = null;
  try { js = await r.json(); } catch { /* sin cuerpo */ }
  if (!r.ok) {
    const e = js && js.error;
    if (r.status === 401 && e && e.codigo === 'sin-sesion' && alSinSesion) alSinSesion();
    throw new ErrorApp((e && e.mensaje) || 'El servidor ha respondido con un error (' + r.status + ').', { campo: e && e.campo, status: r.status, codigo: e && e.codigo, lugares: e && e.lugares });
  }
  if (js === null) throw new ErrorApp('El servidor ha contestado algo que no entiendo. Vuelve a probar.', { status: r.status });
  return js;
}

export const api = {
  configuracion: () => pedir('/config'),
  lugares: (texto, signal) => pedir('/lugares?texto=' + encodeURIComponent(texto), { signal }),
  viaje: (cuerpo) => pedir('/viajes', { cuerpo }),
  tiempo: (cuerpo) => pedir('/tiempo', { cuerpo }),
  desvio: (cuerpo) => pedir('/desvios', { cuerpo }),
  // cuenta y sesión
  sesion: () => pedir('/sesion'),
  registrar: (cuerpo) => pedir('/registro', { cuerpo }),
  entrar: (cuerpo) => pedir('/sesion', { cuerpo }),
  salir: () => pedir('/sesion', { metodo: 'DELETE' }),
  // base de datos de vehículos (pública: se usa antes de tener cuenta)
  marcas: () => pedir('/vehiculos/marcas'),
  modelos: (marca) => pedir('/vehiculos/modelos?marca=' + encodeURIComponent(marca)),
  coincidencia: (marca, modelo, anio) => pedir('/vehiculos/coincidencia?marca=' + encodeURIComponent(marca) + '&modelo=' + encodeURIComponent(modelo) + '&anio=' + encodeURIComponent(anio)),
  // analítica de producto (solo si el servidor la tiene encendida: /api/config → analitica)
  evento: (evento, propiedades) => pedir('/eventos', { cuerpo: { evento, propiedades } }),
  valoracionProgramar: (cuerpo) => pedir('/valoraciones', { cuerpo }),
  valoracionPendiente: () => pedir('/valoraciones/pendiente'),
  valoracionResponder: (ruta_id, respuesta) => pedir('/valoraciones/respuesta', { cuerpo: { ruta_id, respuesta } })
};
