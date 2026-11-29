// Todo lo que se pide a Geoapify (direcciones, sugerencias y rutas). La clave solo existe aquí, en el servidor.
import { ErrorApp } from '../dominio/errores.js';
import { pedirJson } from './upstream.js';
import { aplanar } from '../dominio/geometria.js';
import { usaBarco } from '../dominio/zonas.js';
import { procesarSugerencias } from '../dominio/lugares.js';

const PAISES = 'es,pt,gi'; // España, Portugal y Gibraltar (los cargadores del listado son solo de España)

export function crearGeoapify({ clave, url, esperaMs, fetchFn, aviso }) {
  const opciones = { esperaMs, fetchFn, aviso };
  function llamar(ruta, params) {
    if (!clave) throw new ErrorApp('Falta la clave de Geoapify en el servidor (GEOAPIFY_API_KEY).', { status: 503, codigo: 'sin-clave' });
    const q = new URLSearchParams(params);
    q.set('apiKey', clave);
    return pedirJson(url + ruta + '?' + q.toString(), 'Geoapify', opciones);
  }

  // Busca un texto y devuelve el primer resultado.
  async function geocodificar(texto, campo) {
    const r = await llamar('/v1/geocode/search', { text: texto, lang: 'es', limit: '1', filter: 'countrycode:' + PAISES, format: 'json' });
    const res = r && r.results && r.results[0];
    if (!res || res.lat == null || res.lon == null || !isFinite(Number(res.lat)) || !isFinite(Number(res.lon))) {
      throw new ErrorApp('No he encontrado «' + texto + '» en España. Prueba con otro nombre, por ejemplo una ciudad, o añade la provincia.', { campo, codigo: 'no-encontrado' });
    }
    return { lat: Number(res.lat), lon: Number(res.lon), nombre: res.formatted || texto, pais: String(res.country_code || '').toLowerCase() };
  }

  // Sugerencias al escribir (cada consulta gasta 1 crédito de Geoapify).
  async function sugerencias(texto, max = 10) {
    const r = await llamar('/v1/geocode/autocomplete', { text: texto, lang: 'es', limit: String(max), filter: 'countrycode:' + PAISES, format: 'json' });
    return procesarSugerencias(r && r.results);
  }

  function ruta(puntos) {
    return llamar('/v1/routing', { waypoints: puntos.map((p) => p.lat + ',' + p.lon).join('|'), mode: 'drive', avoid: 'ferries' });
  }

  async function calcularRuta(o, d) {
    let r;
    try {
      r = await ruta([o, d]);
    } catch (e) {
      // Geoapify no explica en su documentación qué error da cuando no hay ruta; cualquier error que no sea de clave o de límite se trata como "sin ruta".
      if (e instanceof ErrorApp && e.estadoOrigen && e.estadoOrigen !== 429) {
        throw new ErrorApp('Geoapify no ha podido calcular una ruta por carretera entre esos dos sitios (error ' + e.estadoOrigen + '). Si se repite, puede que no haya carretera que los una, por ejemplo una isla y la península.', { campo: 'destino', codigo: 'sin-ruta' });
      }
      throw e;
    }
    const f = r && r.features && r.features[0];
    if (f && usaBarco(f)) throw new ErrorApp('La ruta que calcula Geoapify entre esos dos sitios incluye un barco (ferry), y esta app solo planifica viajes por carretera. Cambia el origen o el destino.', { campo: 'destino', codigo: 'barco' });
    const pts = f && f.geometry ? aplanar(f.geometry) : [];
    if (pts.length < 2) throw new ErrorApp('No hay ruta por carretera entre esos dos sitios.', { campo: 'destino', codigo: 'sin-ruta' });
    const p = f.properties || {};
    return { pts, distanciaM: p.distance, tiempoS: p.time };
  }

  // Ruta origen → cargador → destino, para saber cuánto se desvía el viaje por pasar por ese cargador.
  async function calcularDesvio(o, c, d, rutaDirecta) {
    const r = await ruta([o, c, d]);
    const f = r && r.features && r.features[0], p = f && f.properties;
    if (!p || !isFinite(Number(p.distance))) throw new ErrorApp('Geoapify no ha dado la distancia de la ruta por ese cargador.', { status: 502, codigo: 'respuesta' });
    return {
      km: (Number(p.distance) - rutaDirecta.distanciaM) / 1000,
      min: rutaDirecta.tiempoS && isFinite(Number(p.time)) ? (Number(p.time) - rutaDirecta.tiempoS) / 60 : null
    };
  }

  return { geocodificar, sugerencias, calcularRuta, calcularDesvio };
}
