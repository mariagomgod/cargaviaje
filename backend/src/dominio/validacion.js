// Comprobación de lo que llega del navegador. Los mensajes son los mismos que los de la pantalla.
import { ErrorApp } from './errores.js';
import { lugarValido } from './lugares.js';

export const LIMITES = { autonomiaMin: 30, autonomiaMax: 1000, bateriaMin: 0, bateriaMax: 100, textoMax: 120 };
export const ENCHUFES = ['CCS', 'T2', 'CHAdeMO'];
export const POTENCIAS = [0, 50, 100, 150];
const MAX_ELECCIONES = 60;

const esObjeto = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const malPeticion = (m) => new ErrorApp(m, { codigo: 'peticion-invalida' });

export function validarCoche(c) {
  if (!esObjeto(c)) throw malPeticion('Faltan los datos del coche.');
  const autonomia = typeof c.autonomia === 'number' ? c.autonomia : NaN;
  if (!(autonomia >= LIMITES.autonomiaMin && autonomia <= LIMITES.autonomiaMax)) throw new ErrorApp('La autonomía tiene que estar entre 30 y 1.000 km.', { campo: 'autonomia' });
  const bateria = typeof c.bateria === 'number' ? c.bateria : NaN;
  if (!(Number.isInteger(bateria) && bateria >= LIMITES.bateriaMin && bateria <= LIMITES.bateriaMax)) throw new ErrorApp('La batería tiene que estar entre 0 y 100 %.', { campo: 'bateria' });
  if (!ENCHUFES.includes(c.enchufe)) throw malPeticion('Enchufe no válido.');
  if (!POTENCIAS.includes(c.potenciaMinima)) throw malPeticion('Potencia mínima no válida.');
  return { autonomia, bateria, enchufe: c.enchufe, potenciaMinima: c.potenciaMinima };
}

export function validarLugar(x, campo) {
  const etiqueta = campo === 'origen' ? 'el origen' : 'el destino';
  if (!esObjeto(x) || typeof x.texto !== 'string' || !x.texto.trim()) throw new ErrorApp('Escribe ' + etiqueta + '.', { campo });
  const texto = x.texto.trim();
  if (texto.length > LIMITES.textoMax) throw new ErrorApp('El texto es demasiado largo (' + LIMITES.textoMax + ' letras como máximo).', { campo });
  // Un sitio elegido de la lista solo vale si el texto sigue siendo el mismo y las coordenadas son de la zona; si no, se busca el texto.
  const lugar = lugarValido(x.lugar, texto)
    ? { lat: x.lugar.lat, lon: x.lugar.lon, nombre: x.lugar.nombre, pais: typeof x.lugar.pais === 'string' && x.lugar.pais.length <= 3 ? x.lugar.pais : '' }
    : null;
  return { texto, lugar };
}

export function validarViaje(b) {
  if (!esObjeto(b)) throw malPeticion('Petición vacía.');
  // mismo orden que en la pantalla: origen y destino, autonomía y batería
  const origen = validarLugar(b.origen, 'origen'), destino = validarLugar(b.destino, 'destino');
  const coche = validarCoche(b.coche);
  const el = b.elecciones === undefined ? [] : b.elecciones;
  if (!Array.isArray(el) || el.length > MAX_ELECCIONES || !el.every((v) => v === null || (Number.isInteger(v) && v >= 0))) throw malPeticion('Las paradas elegidas no son válidas.');
  return { origen, destino, coche, elecciones: el, incluirRuta: b.incluirRuta !== false };
}

const lat = (v) => typeof v === 'number' && v >= -90 && v <= 90;
const lon = (v) => typeof v === 'number' && v >= -180 && v <= 180;
export const punto = (p, que) => {
  if (!esObjeto(p) || !lat(p.lat) || !lon(p.lon)) throw malPeticion('Falta la posición de ' + que + '.');
  return { lat: p.lat, lon: p.lon };
};

export function validarDesvio(b) {
  if (!esObjeto(b)) throw malPeticion('Petición vacía.');
  return { origen: punto(b.origen, 'el origen'), destino: punto(b.destino, 'el destino'), parada: punto(b.parada, 'la parada') };
}

export function validarTiempo(b) {
  if (!esObjeto(b)) throw malPeticion('Petición vacía.');
  if (typeof b.salidaMs !== 'number' || !isFinite(b.salidaMs)) throw malPeticion('Falta la hora de salida.');
  if (!(typeof b.distanciaM === 'number' && b.distanciaM > 0)) throw malPeticion('Falta la distancia del viaje.');
  const duracionS = typeof b.duracionS === 'number' && b.duracionS > 0 ? b.duracionS : null;
  if (!Array.isArray(b.paradas) || !b.paradas.length || b.paradas.length > MAX_ELECCIONES) throw malPeticion('Faltan las paradas.');
  const paradas = b.paradas.map((p) => {
    const q = punto(p, 'una parada');
    if (typeof p.km !== 'number' || !isFinite(p.km) || p.km < 0) throw malPeticion('Falta el kilómetro de una parada.');
    return { ...q, km: p.km };
  });
  return { salidaMs: b.salidaMs, distanciaM: b.distanciaM, duracionS, paradas };
}
