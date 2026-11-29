// Convierte el CSV de puntos de recarga de MITECO en data/cargadores.json (lo que usa el servidor).
//
// Uso:   node scripts/importar-miteco.js <archivo.csv> [salida.json]
//
// Qué hace (es lo mismo que se hizo para la versión de una sola página):
//  - lee el CSV (UTF-16, separador «;», coordenadas con la forma ="39.5948000", potencia con coma y «kW»);
//  - se queda con los conectores Tipo 2 (IEC_62196_T2), CCS (IEC_62196_T2_COMBO) y CHAdeMO (CHADEMO);
//  - agrupa por COD.INSTALACION: una instalación = un cargador de la lista, con la potencia máxima de cada tipo de enchufe;
//  - guarda las instalaciones en el orden del archivo (importa: en un empate de potencia y distancia gana la primera).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';

const TIPOS = { IEC_62196_T2: 'T2', IEC_62196_T2_COMBO: 'CCS', CHADEMO: 'CHAdeMO' };
const COLUMNAS = ['LATITUD', 'LONGITUD', 'NOMBRE INSTALACION', 'NOMBRE OPERADOR', 'PROVINCIA', 'TIPO HORARIO APERTURA', 'COD.INSTALACION', 'TIPO CONECTOR', 'POTENCIA MAXIMA'];

// El CSV de MITECO viene en UTF-16 sin marca BOM; por si algún día cambia, se detecta.
export function decodificar(buf) {
  if (buf[0] === 0xff && buf[1] === 0xfe) return buf.subarray(2).toString('utf16le');
  if (buf[0] === 0xfe && buf[1] === 0xff) throw new Error('UTF-16 big endian: no soportado');
  if (buf[1] === 0 && buf[0] !== 0) return buf.toString('utf16le');
  return buf.toString('utf8').replace(/^﻿/, '');
}

// Lector de CSV con «;». Todas las celdas vienen entre comillas (a veces con «=» delante) y algunas llevan comillas sin escapar
// dentro del texto (p. ej. «Calle X "La Pasionaria""»): una comilla solo cierra la celda si va seguida de «;» o de un fin de línea.
// Las comillas del interior del texto se quitan.
export function leerCsv(texto) {
  const filas = [];
  let fila = [], i = 0;
  const n = texto.length;
  while (i < n) {
    let valor;
    if (texto[i] === '=' && texto[i + 1] === '"') i++;
    if (texto[i] === '"') {
      let j = i + 1;
      while (j < n) {
        if (texto[j] === '"') {
          const s = texto[j + 1];
          if (s === undefined || s === ';' || s === '\r' || s === '\n') break;
        }
        j++;
      }
      valor = texto.slice(i + 1, j).replace(/"/g, '');
      i = j + 1;
    } else {
      let j = i;
      while (j < n && texto[j] !== ';' && texto[j] !== '\r' && texto[j] !== '\n') j++;
      valor = texto.slice(i, j);
      i = j;
    }
    fila.push(valor);
    if (texto[i] === ';') { i++; if (i >= n) fila.push(''); continue; }
    if (texto[i] === '\r') i++;
    if (texto[i] === '\n') i++;
    filas.push(fila); fila = [];
  }
  if (fila.length) filas.push(fila);
  return filas;
}

const numero = (s) => parseFloat(String(s).replace(/[^\d,.\-]/g, '').replace(',', '.'));
const coordenada = (s) => parseFloat(String(s).replace(/[="]/g, ''));
const redondear = (x, d) => Number(x.toFixed(d)); // toFixed redondea el valor exacto del número (Math.round sobre x·10^d daría otro resultado en los empates)

export function convertir(texto) {
  const filas = leerCsv(texto);
  const cab = filas[0].map((c) => c.trim());
  const ix = {};
  for (const c of COLUMNAS) {
    ix[c] = cab.indexOf(c);
    if (ix[c] < 0) throw new Error('Al CSV le falta la columna «' + c + '». ¿Ha cambiado el formato de MITECO?');
  }
  const grupos = new Map();
  let filasLeidas = 0, sinPotencia = 0;
  for (let k = 1; k < filas.length; k++) {
    const f = filas[k];
    if (f.length < cab.length) continue; // fila incompleta (p. ej. una línea en blanco al final)
    filasLeidas++;
    const tipo = TIPOS[f[ix['TIPO CONECTOR']]];
    if (!tipo) continue;
    const kw = numero(f[ix['POTENCIA MAXIMA']]);
    if (!Number.isFinite(kw)) { sinPotencia++; continue; }
    const cod = f[ix['COD.INSTALACION']];
    let g = grupos.get(cod);
    if (!g) {
      g = {
        lat: coordenada(f[ix['LATITUD']]), lon: coordenada(f[ix['LONGITUD']]),
        nombre: f[ix['NOMBRE INSTALACION']].trim(), operador: f[ix['NOMBRE OPERADOR']].trim(), provincia: f[ix['PROVINCIA']].trim(),
        h24: f[ix['TIPO HORARIO APERTURA']].trim() === '24/7' ? 1 : 0, kw: {}
      };
      grupos.set(cod, g);
    }
    g.kw[tipo] = Math.max(g.kw[tipo] || 0, kw);
  }
  const cargadores = [];
  for (const g of grupos.values()) {
    if (!Number.isFinite(g.lat) || !Number.isFinite(g.lon)) continue;
    const kw = {};
    for (const t of Object.keys(g.kw)) kw[t] = redondear(g.kw[t], 2);
    cargadores.push([redondear(g.lat, 5), redondear(g.lon, 5), g.nombre, g.operador, g.provincia, g.h24, kw]);
  }
  return { cargadores, filasLeidas, sinPotencia };
}

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
function fechaDelNombre(nombre) {
  const m = /_(\d{4})(\d{2})(\d{2})_/.exec(nombre);
  return m ? { iso: m[1] + '-' + m[2] + '-' + m[3], texto: Number(m[3]) + ' ' + MESES[Number(m[2]) - 1] + ' ' + m[1] } : null;
}

export function importar(rutaCsv, rutaSalida) {
  const { cargadores, filasLeidas, sinPotencia } = convertir(decodificar(readFileSync(rutaCsv)));
  const f = fechaDelNombre(basename(rutaCsv));
  const datos = {
    campos: ['lat', 'lon', 'nombre', 'operador', 'provincia', '24h', 'enchufes_kW'],
    fuente: 'MITECO' + (f ? ', CSV de ' + f.texto : '') + ', CC BY 4.0',
    licencia: 'CC BY 4.0',
    descarga: f ? f.iso : null,
    cargadores: null
  };
  mkdirSync(dirname(rutaSalida), { recursive: true });
  const cabeza = JSON.stringify({ ...datos, cargadores: [] }).replace(/"cargadores":\[\]\}$/, '"cargadores":[\n');
  writeFileSync(rutaSalida, cabeza + cargadores.map((c) => JSON.stringify(c)).join(',\n') + '\n]}\n');
  return { instalaciones: cargadores.length, filasLeidas, sinPotencia, fuente: datos.fuente };
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname)) {
  const [, , entrada, salida] = process.argv;
  if (!entrada) { console.error('Uso: node scripts/importar-miteco.js <archivo.csv> [salida.json]'); process.exit(1); }
  const r = importar(entrada, salida || new URL('../data/cargadores.json', import.meta.url).pathname);
  console.log('Hecho: ' + r.instalaciones + ' instalaciones (de ' + r.filasLeidas + ' conectores leídos). Fuente: ' + r.fuente + '.');
  if (r.sinPotencia) console.log('Aviso: ' + r.sinPotencia + ' conectores sin potencia legible se han saltado.');
}
