// La API que usa el navegador. Todo va en JSON; los errores tienen la forma { error: { mensaje, campo?, codigo } }.
import { ErrorApp } from '../dominio/errores.js';
import { LIMITES, ENCHUFES, POTENCIAS } from '../dominio/validacion.js';

const SUG_MIN = 3, SUG_MAX_LETRAS = LIMITES.textoMax;

export function crearApi({ config, cargadores, servicioViaje }) {
  const cacheSug = new Map(); // las mismas sugerencias no se vuelven a pedir a Geoapify (cada consulta gasta un crédito)
  const SUG_TTL = 10 * 60000, SUG_MAX_CACHE = 500;

  async function sugerencias(texto) {
    const k = texto.toLowerCase(), e = cacheSug.get(k);
    if (e && Date.now() - e.t < SUG_TTL) return e.lista;
    const lista = await servicioViaje.sugerencias(texto);
    cacheSug.set(k, { t: Date.now(), lista });
    while (cacheSug.size > SUG_MAX_CACHE) cacheSug.delete(cacheSug.keys().next().value);
    return lista;
  }

  const rutas = {
    'GET /api/salud': async () => ({ ok: true }),

    // Lo que necesita la pantalla para arrancar. La clave de Google Maps tiene que llegar al navegador (la usa el mapa): restríngela por sitio web en Google Cloud.
    'GET /api/config': async () => ({
      googleMapsApiKey: config.claveGoogleMaps || null,
      cargadores: { fuente: cargadores.fuente, licencia: cargadores.licencia, descarga: cargadores.descarga, total: cargadores.lista.length },
      limites: { autonomia: [LIMITES.autonomiaMin, LIMITES.autonomiaMax], bateria: [LIMITES.bateriaMin, LIMITES.bateriaMax], textoMax: LIMITES.textoMax },
      enchufes: ENCHUFES, potencias: POTENCIAS,
      analitica: config.analitica.activa // la página solo avisa de lo que hace si el servidor tiene la analítica encendida
    }),

    // Sugerencias de sitios mientras se escribe.
    'GET /api/lugares': async ({ query }) => {
      const texto = String(query.get('texto') || '').trim().slice(0, SUG_MAX_LETRAS);
      if (texto.length < SUG_MIN) return { resultados: [] };
      return { resultados: await sugerencias(texto) };
    },

    // Planifica el viaje: sitios, ruta, cargadores cercanos y paradas. Con los sitios ya elegidos y la ruta guardada no llama a Geoapify.
    'POST /api/viajes': async ({ cuerpo }) => servicioViaje.planificar(cuerpo),

    // Tiempo previsto en las paradas.
    'POST /api/tiempo': async ({ cuerpo }) => servicioViaje.tiempo(cuerpo),

    // Desvío por carretera de una parada.
    'POST /api/desvios': async ({ cuerpo }) => servicioViaje.desvio(cuerpo)
  };
  return rutas;
}

export function errorParaRespuesta(e, aviso) {
  if (e instanceof ErrorApp) {
    return { status: e.status, cuerpo: { error: { mensaje: e.message, ...(e.campo ? { campo: e.campo } : {}), codigo: e.codigo, ...(e.lugares ? { lugares: e.lugares } : {}) } } };
  }
  if (aviso) aviso('Error no esperado: ' + (e && e.stack ? e.stack : e));
  return { status: 500, cuerpo: { error: { mensaje: 'Algo ha fallado en el servidor. Vuelve a probar en un momento.', codigo: 'interno' } } };
}
