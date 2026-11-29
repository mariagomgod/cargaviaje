// El listado de cargadores de MITECO (generado por scripts/importar-miteco.js). Se lee una vez al arrancar y se queda en memoria.
import { readFileSync } from 'node:fs';

export function cargarCargadores(ruta) {
  let datos;
  try {
    datos = JSON.parse(readFileSync(ruta, 'utf8'));
  } catch (e) {
    throw new Error('No puedo leer el listado de cargadores (' + ruta + '): ' + e.message + '. Genera el archivo con «npm run importar -- <archivo.csv>».');
  }
  if (!datos || !Array.isArray(datos.cargadores) || !datos.cargadores.length) throw new Error('El listado de cargadores (' + ruta + ') está vacío o no tiene el formato esperado.');
  return { lista: datos.cargadores, fuente: datos.fuente || 'MITECO', licencia: datos.licencia || '', descarga: datos.descarga || null };
}
