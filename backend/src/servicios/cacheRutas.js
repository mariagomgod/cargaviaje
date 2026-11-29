// Guarda en memoria las rutas ya calculadas (con su índice espacial y los cargadores cercanos de cada enchufe).
// Así, cambiar el enchufe, la potencia, la autonomía o la batería, o elegir otra parada, no vuelve a gastar créditos de Geoapify.
// Si el servidor se reinicia (o no es un servidor que siga encendido) la ruta simplemente se vuelve a pedir.
export class CacheRutas {
  constructor({ ttlMs = 30 * 60000, max = 200 } = {}) { this.ttlMs = ttlMs; this.max = max; this.mapa = new Map(); }

  // crear(): devuelve una promesa con la ruta. Dos peticiones a la vez de la misma ruta comparten una sola llamada.
  obtener(clave, crear) {
    const ahora = Date.now();
    const e = this.mapa.get(clave);
    if (e && ahora - e.t < this.ttlMs) { this.mapa.delete(clave); this.mapa.set(clave, e); return e.promesa; } // se vuelve a poner el último (los más usados duran más)
    if (e) this.mapa.delete(clave);
    const promesa = Promise.resolve().then(crear);
    const nueva = { t: ahora, promesa };
    this.mapa.set(clave, nueva);
    promesa.catch(() => { if (this.mapa.get(clave) === nueva) this.mapa.delete(clave); }); // un error no se guarda
    while (this.mapa.size > this.max) this.mapa.delete(this.mapa.keys().next().value);
    return promesa;
  }

  get tamano() { return this.mapa.size; }
}

export const claveRuta = (o, d) => [o.lat, o.lon, d.lat, d.lon].map((x) => Number(x).toFixed(5)).join(',');
