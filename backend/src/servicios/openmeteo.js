// Previsión del tiempo (Open-Meteo, sin clave).
import { pedirJson } from './upstream.js';

export function crearOpenMeteo({ url, esperaMs, fetchFn }) {
  // puntos: [{lat, lon, t}] con t en milisegundos. Devuelve, por punto, la temperatura y la probabilidad de lluvia de la hora más cercana (o null si esa hora no tiene previsión).
  async function tiempo(puntos) {
    const q = 'latitude=' + puntos.map((p) => p.lat.toFixed(3)).join(',') + '&longitude=' + puntos.map((p) => p.lon.toFixed(3)).join(',') +
      '&hourly=temperature_2m,precipitation_probability&timezone=auto&timeformat=unixtime&forecast_days=16';
    const js = await pedirJson(url + '/v1/forecast?' + q, 'Open-Meteo', { esperaMs, fetchFn });
    const lista = Array.isArray(js) ? js : [js]; // con una sola localización devuelve un objeto, con varias una lista
    return puntos.map((p, i) => {
      const h = lista[i] && lista[i].hourly;
      if (!h || !h.time || !h.time.length) return null;
      const t = p.t / 1000;
      let mejor = -1, dist = Infinity;
      for (let j = 0; j < h.time.length; j++) {
        const d = Math.abs(h.time[j] - t);
        if (d < dist) { dist = d; mejor = j; }
      }
      if (dist > 1800) return null; // la hora pedida queda fuera de la previsión
      return { temp: h.temperature_2m ? h.temperature_2m[mejor] : null, lluvia: h.precipitation_probability ? h.precipitation_probability[mejor] : null };
    });
  }
  return { tiempo };
}
