// Lo que hace el servidor con un viaje: busca los sitios, calcula la ruta, encuentra los cargadores y propone las paradas.
import { ErrorApp } from './errores.js';
import { errorDeZonas } from './zonas.js';
import { indexarRuta, buscarCercanos } from './geometria.js';
import { calcularPlan } from './paradas.js';
import { enlaceGoogleMaps } from './enlaces.js';
import { validarViaje, validarDesvio, validarTiempo } from './validacion.js';
import { claveRuta } from '../servicios/cacheRutas.js';

const redondear5 = (pts) => pts.map((p) => [Math.round(p[0] * 1e5) / 1e5, Math.round(p[1] * 1e5) / 1e5]);

export function crearServicioViaje({ geoapify, openMeteo, cargadores, cacheRutas }) {
  // Si el sitio se eligió de la lista de sugerencias ya se sabe dónde está: no se vuelve a buscar (y no puede salir otro con el mismo nombre).
  async function resolverLugar(campo, x) {
    if (x.lugar) return { ...x.lugar, texto: x.texto, elegido: true };
    const g = await geoapify.geocodificar(x.texto, campo);
    return { ...g, texto: x.texto, elegido: false };
  }

  // La ruta (con su índice) se pide una vez y se guarda: ver CacheRutas.
  function rutaEntre(o, d) {
    return cacheRutas.obtener(claveRuta(o, d), async () => {
      const ruta = await geoapify.calcularRuta(o, d);
      ruta.idx = indexarRuta(ruta.pts);
      if (!ruta.distanciaM) ruta.distanciaM = ruta.idx.cum[ruta.idx.n - 1];
      return { ruta, cercanos: {}, desvios: new Map() };
    });
  }

  async function planificar(cuerpo) {
    const v = validarViaje(cuerpo);
    const [o, d] = await Promise.all([resolverLugar('origen', v.origen), resolverLugar('destino', v.destino)]);
    try {
      return await planificarEntre(v, o, d);
    } catch (e) {
      // Aunque la ruta falle (mismo sitio, sin carretera, barco…), la pantalla enseña qué sitio ha encontrado para cada campo.
      // (Se crea otro error: el original puede ser el de una ruta compartida con otra petición.)
      if (e instanceof ErrorApp) {
        const con = new ErrorApp(e.message, { status: e.status, campo: e.campo, codigo: e.codigo });
        con.lugares = { origen: { nombre: o.nombre, elegido: o.elegido }, destino: { nombre: d.nombre, elegido: d.elegido } };
        throw con;
      }
      throw e;
    }
  }

  async function planificarEntre(v, o, d) {
    if (Math.abs(o.lat - d.lat) < 0.001 && Math.abs(o.lon - d.lon) < 0.001) {
      throw new ErrorApp('El origen y el destino son el mismo sitio. Cambia uno de los dos.', { campo: 'destino', codigo: 'mismo-sitio' });
    }
    const zonas = errorDeZonas(o, d);
    if (zonas) throw new ErrorApp(zonas.mensaje, { campo: zonas.campo, codigo: 'zonas' });

    const entrada = await rutaEntre(o, d), ruta = entrada.ruta, coche = v.coche;
    if (!entrada.cercanos[coche.enchufe]) entrada.cercanos[coche.enchufe] = buscarCercanos(ruta, cargadores.lista, coche.enchufe);
    const todos = entrada.cercanos[coche.enchufe];
    const res = todos.filter((c) => c.kw >= coche.potenciaMinima);
    const plan = calcularPlan({ res, todosLen: todos.length, ruta, coche, eleccionesIds: v.elecciones });

    const lugar = (x) => ({ texto: x.texto, lat: x.lat, lon: x.lon, nombre: x.nombre, pais: x.pais || '', elegido: x.elegido });
    const fuera = [o, d].map((x) => x.pais).filter((p, i, a) => p && p !== 'es' && a.indexOf(p) === i);
    const respuesta = {
      origen: lugar(o), destino: lugar(d),
      ruta: { distanciaM: ruta.distanciaM, tiempoS: ruta.tiempoS || null },
      coche,
      fuera,
      cargadores: plan.cargadores,
      paradas: plan.paradas,
      fallo: plan.fallo,
      elecciones: plan.elecciones,
      primerTramo: plan.primerTramo,
      // Si faltan paradas no se ofrece el enlace: llevaría a Google Maps un viaje incompleto.
      enlaceGoogleMaps: plan.fallo ? null : enlaceGoogleMaps(o, d, plan._paradasCargadores)
    };
    if (v.incluirRuta) respuesta.ruta.puntos = redondear5(ruta.pts);
    return respuesta;
  }

  // Desvío real por carretera de una parada: ruta origen → cargador → destino frente a la directa. Solo informa.
  async function desvio(cuerpo) {
    const v = validarDesvio(cuerpo);
    const entrada = await rutaEntre(v.origen, v.destino);
    const clave = v.parada.lat + ',' + v.parada.lon;
    if (entrada.desvios.has(clave)) return entrada.desvios.get(clave);
    const r = await geoapify.calcularDesvio(v.origen, v.parada, v.destino, entrada.ruta);
    entrada.desvios.set(clave, r);
    return r;
  }

  // Tiempo previsto en cada parada. La hora de llegada es una estimación: la duración de la ruta repartida por kilómetros, sin contar el tiempo de carga.
  async function tiempo(cuerpo) {
    const v = validarTiempo(cuerpo);
    const totalKm = v.distanciaM / 1000;
    const durMs = (v.duracionS || totalKm / 80 * 3600) * 1000;
    const puntos = v.paradas.map((p) => ({ lat: p.lat, lon: p.lon, t: v.salidaMs + durMs * (p.km / totalKm) }));
    const valores = await openMeteo.tiempo(puntos);
    return { paradas: puntos.map((p, i) => (valores[i] ? { t: p.t, temp: valores[i].temp, lluvia: valores[i].lluvia } : { t: p.t, temp: null, lluvia: null, sinPrevision: true })) };
  }

  return { planificar, desvio, tiempo, sugerencias: (texto) => geoapify.sugerencias(texto) };
}
