// Llama a un servicio externo (Geoapify u Open-Meteo) y devuelve el JSON. Si no contesta a tiempo, corta y lo dice.
// Los errores se convierten en mensajes para la persona. La URL lleva la clave: nunca se escribe en mensajes ni en el registro.
import { ErrorApp } from '../dominio/errores.js';

export async function pedirJson(url, servicio, { esperaMs = 20000, fetchFn = fetch, aviso } = {}) {
  const ctl = new AbortController();
  let vencido = false;
  const reloj = setTimeout(() => { vencido = true; ctl.abort(); }, esperaMs);
  const tarda = servicio + ' tarda demasiado en responder. Vuelve a probar en un momento.';
  try {
    let r;
    try {
      r = await fetchFn(url, { signal: ctl.signal });
    } catch {
      throw new ErrorApp(vencido ? tarda : 'No he podido conectar con ' + servicio + '. Vuelve a probar en un momento.', { status: vencido ? 504 : 502, codigo: 'sin-conexion' });
    }
    if (servicio === 'Geoapify' && (r.status === 401 || r.status === 403)) {
      if (aviso) aviso('Geoapify ha rechazado la clave (HTTP ' + r.status + '). Revisa GEOAPIFY_API_KEY.');
      throw new ErrorApp('Geoapify no acepta la clave (error ' + r.status + ').', { status: 502, codigo: 'clave' });
    }
    if (r.status === 429) {
      throw new ErrorApp(servicio === 'Geoapify' ? 'Se ha superado el límite diario de Geoapify. Vuelve a probar mañana.' : 'Se ha superado el límite de consultas de ' + servicio + '. Espera un poco y vuelve a probar.', { status: 429, codigo: 'limite' });
    }
    if (!r.ok) {
      const e = new ErrorApp(servicio + ' ha respondido con un error (' + r.status + ').', { status: 502, codigo: 'servicio' });
      e.estadoOrigen = r.status; // el estado que dio el servicio externo (para distinguir «no hay ruta» de otros fallos)
      throw e;
    }
    try {
      return await r.json();
    } catch {
      throw new ErrorApp(vencido ? tarda : servicio + ' ha contestado algo que no entiendo. Vuelve a probar.', { status: vencido ? 504 : 502, codigo: 'respuesta' });
    }
  } finally {
    clearTimeout(reloj);
  }
}
