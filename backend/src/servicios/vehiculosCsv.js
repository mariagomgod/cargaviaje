// Lee el CSV de vehículos eléctricos y lo guarda en la base de datos (marcas → modelos → generaciones).
// Regla de oro: solo se guarda lo que dice el CSV. Lo que no dice (por ejemplo la autonomía) se queda vacío; nada se inventa ni se completa.
import { createHash } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { enTransaccion } from './baseDatos.js';

// Súbelo si cambia la forma de leer el CSV: así, al arrancar, se vuelve a cargar aunque el CSV sea el mismo.
export const VERSION_IMPORTADOR = 1;

// «Škoda», «skoda» y «SKODA» son la misma marca; «ID.3», «ID 3» e «id-3» el mismo modelo. Esta clave sirve para compararlos.
export const clave = (t) => String(t === null || t === undefined ? '' : t).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9#+]/g, '');

// El orden de las columnas que dice la cabecera del CSV actual y el orden en que de verdad vienen los datos (la cabecera pone «prioridad_marca» la primera, los datos la traen la penúltima).
const CAMPOS = ['marca', 'modelo', 'periodo', 'tipo', 'ac', 'dc', 'potAc', 'potDc', 'prioridad', 'notas'];
const NOMBRE_COLUMNA = { marca: 'marca', modelo: 'modelo', periodo: 'generacion_periodo', tipo: 'tipo_vehiculo', ac: 'conector_ac', dc: 'conector_dc', potAc: 'potencia_ac_max_kw', potDc: 'potencia_dc_max_kw', prioridad: 'prioridad_marca', notas: 'notas', autonomia: 'autonomia_km' };
const ORDEN_DE_LOS_DATOS = Object.fromEntries(CAMPOS.map((c, i) => [c, i]));

export function decodificar(buf) {
  if (buf[0] === 0xff && buf[1] === 0xfe) return buf.subarray(2).toString('utf16le');
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf).replace(/^﻿/, ''); } catch { return new TextDecoder('windows-1252').decode(buf); } // un CSV guardado desde Excel suele venir en Windows-1252
}

// Lector de CSV con «;» (admite celdas entre comillas).
export function leerCsv(texto) {
  const filas = []; let fila = [], celda = '', comillas = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (comillas) {
      if (c === '"') { if (texto[i + 1] === '"') { celda += '"'; i++; } else comillas = false; } else celda += c;
    } else if (c === '"' && celda === '') comillas = true;
    else if (c === ';') { fila.push(celda); celda = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && texto[i + 1] === '\n') i++; fila.push(celda); celda = ''; if (fila.some((x) => x.trim() !== '')) filas.push(fila); fila = []; }
    else celda += c;
  }
  fila.push(celda); if (fila.some((x) => x.trim() !== '')) filas.push(fila);
  return filas;
}

const entero = (v) => (/^\d+$/.test(v) ? Number(v) : NaN);
const numero = (v) => { const n = Number(v.replace(',', '.')); return v !== '' && Number.isFinite(n) && n >= 0 ? n : NaN; };

// Una fila del CSV → un objeto con los campos limpios, o un texto con el motivo por el que no vale.
function construirFila(cel, pos) {
  const v = (c) => (pos[c] === undefined ? '' : String(cel[pos[c]] === undefined ? '' : cel[pos[c]]).trim());
  const marca = v('marca'), modelo = v('modelo');
  if (!marca || !modelo) return 'falta la marca o el modelo';
  const per = /^(\d{4})\s*-\s*(\d{4}|actual)$/i.exec(v('periodo'));
  if (!per) return 'el periodo «' + v('periodo') + '» no tiene la forma 2019-2023 ni 2023-actual';
  const desde = Number(per[1]), hasta = /^actual$/i.test(per[2]) ? null : Number(per[2]);
  if (hasta !== null && hasta < desde) return 'el periodo «' + v('periodo') + '» acaba antes de empezar';
  const tipo = v('tipo').toUpperCase();
  if (tipo !== 'BEV' && tipo !== 'PHEV') return 'el tipo «' + v('tipo') + '» no es BEV ni PHEV';
  const pAc = v('potAc') === '' ? null : numero(v('potAc')), pDc = v('potDc') === '' ? null : numero(v('potDc'));
  if (Number.isNaN(pAc) || Number.isNaN(pDc)) return 'una potencia no es un número';
  const prio = v('prioridad') === '' ? null : entero(v('prioridad'));
  if (Number.isNaN(prio)) return 'la prioridad «' + v('prioridad') + '» no es un número entero';
  const aut = pos.autonomia === undefined || v('autonomia') === '' ? null : entero(v('autonomia'));
  if (Number.isNaN(aut) || (aut !== null && (aut < 30 || aut > 1000))) return 'la autonomía «' + v('autonomia') + '» no es un número de km entre 30 y 1000';
  return {
    marca, modelo, periodo: per[1] + '-' + (hasta === null ? 'actual' : per[2]), desde, hasta, tipo,
    ac: v('ac').toUpperCase() || null, dc: v('dc').toUpperCase() || null, potAc: pAc, potDc: pDc, autonomia: aut, prioridad: prio, notas: v('notas') || null
  };
}

// Lee todo el CSV. Devuelve { filas, errores, avisos, columnas }. No toca la base de datos.
export function interpretar(texto) {
  const todo = leerCsv(texto);
  if (todo.length < 2) return { filas: [], errores: [], avisos: ['El CSV no tiene filas.'], columnas: 'ninguna' };
  const cabecera = todo[0].map((c) => c.trim().toLowerCase().replace(/^﻿/, '')), datos = todo.slice(1);
  const aut = cabecera.findIndex((c) => /^autonomia/.test(clave(c)));
  const conAutonomia = (pos) => (aut >= 0 ? { ...pos, autonomia: aut } : pos);
  const segunCabecera = {};
  for (const c of CAMPOS) { const i = cabecera.indexOf(NOMBRE_COLUMNA[c]); if (i >= 0) segunCabecera[c] = i; }
  const candidatas = [];
  if (CAMPOS.every((c) => segunCabecera[c] !== undefined)) candidatas.push({ nombre: 'cabecera', pos: conAutonomia(segunCabecera) });
  candidatas.push({ nombre: 'datos', pos: conAutonomia(ORDEN_DE_LOS_DATOS) });
  let mejor = null;
  for (const cand of candidatas) {
    const filas = [], errores = [];
    datos.forEach((cel, i) => { const r = construirFila(cel, cand.pos); if (typeof r === 'string') errores.push({ linea: i + 2, motivo: r }); else filas.push(r); });
    if (!mejor || errores.length < mejor.errores.length) mejor = { ...cand, filas, errores };
  }
  const avisos = [];
  if (mejor.nombre === 'datos' && candidatas.length > 0 && cabecera.join(';') !== CAMPOS.map((c) => NOMBRE_COLUMNA[c]).join(';')) {
    avisos.push('La cabecera del CSV (' + cabecera.join(';') + ') no coincide con el orden de los datos: se han leído las columnas por la posición de los datos (marca, modelo, periodo, tipo, conector AC, conector DC, potencia AC, potencia DC, prioridad, notas).');
  }
  // La misma marca, modelo y periodo dos veces: la segunda no se guarda.
  const vistos = new Set(), filas = [];
  for (const f of mejor.filas) {
    const k = clave(f.marca) + '|' + clave(f.modelo) + '|' + f.periodo;
    if (vistos.has(k)) { mejor.errores.push({ linea: 0, motivo: 'repetida: ' + f.marca + ' ' + f.modelo + ' ' + f.periodo }); continue; }
    vistos.add(k); filas.push(f);
  }
  return { filas, errores: mejor.errores, avisos, columnas: mejor.nombre, conAutonomia: aut >= 0 };
}

function guardar(db, filas) {
  db.exec('DELETE FROM generaciones; DELETE FROM modelos; DELETE FROM marcas;');
  const iMarca = db.prepare('INSERT INTO marcas (nombre, clave) VALUES (?, ?) ON CONFLICT (clave) DO NOTHING');
  const bMarca = db.prepare('SELECT id FROM marcas WHERE clave = ?');
  const iModelo = db.prepare('INSERT INTO modelos (marca_id, nombre, clave) VALUES (?, ?, ?) ON CONFLICT (marca_id, clave) DO NOTHING');
  const bModelo = db.prepare('SELECT id FROM modelos WHERE marca_id = ? AND clave = ?');
  const iGen = db.prepare('INSERT INTO generaciones (modelo_id, periodo, anio_desde, anio_hasta, tipo, conector_ac, conector_dc, potencia_ac_kw, potencia_dc_kw, autonomia_km, prioridad_marca, notas) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  for (const f of filas) {
    iMarca.run(f.marca, clave(f.marca));
    const m = bMarca.get(clave(f.marca)).id;
    iModelo.run(m, f.modelo, clave(f.modelo));
    const o = bModelo.get(m, clave(f.modelo)).id;
    iGen.run(o, f.periodo, f.desde, f.hasta, f.tipo, f.ac, f.dc, f.potAc, f.potDc, f.autonomia, f.prioridad, f.notas);
  }
}

// Carga el CSV en la base de datos si ha cambiado desde la última vez (o si la base de datos está vacía).
// Si el CSV falta o no vale, se deja la base de datos como estaba: sin catálogo la app sigue funcionando (todo se escribe a mano).
export function sincronizarVehiculos(db, rutaCsv, { aviso = () => {}, forzar = false } = {}) {
  if (!existsSync(rutaCsv)) { aviso('No encuentro el CSV de vehículos (' + rutaCsv + '). Se podrá registrar y usar la app igualmente, escribiendo la marca y el modelo a mano.'); return { estado: 'sin-csv', filas: 0, errores: [], avisos: [] }; }
  const buf = readFileSync(rutaCsv);
  const huella = createHash('sha256').update(buf).digest('hex') + ':' + VERSION_IMPORTADOR;
  const previa = db.prepare("SELECT valor FROM meta WHERE clave = 'vehiculos_huella'").get();
  const hay = db.prepare('SELECT COUNT(*) AS n FROM generaciones').get().n;
  if (!forzar && previa && previa.valor === huella && hay > 0) return { estado: 'al-dia', filas: hay, errores: [], avisos: [] };
  const r = interpretar(decodificar(buf));
  if (!r.filas.length) { aviso('El CSV de vehículos no tiene ninguna fila válida: dejo la base de datos como estaba.'); return { estado: 'vacio', filas: 0, errores: r.errores, avisos: r.avisos }; }
  enTransaccion(db, () => {
    guardar(db, r.filas);
    db.prepare("INSERT INTO meta (clave, valor) VALUES ('vehiculos_huella', ?) ON CONFLICT (clave) DO UPDATE SET valor = excluded.valor").run(huella);
  });
  for (const a of r.avisos) aviso(a);
  if (r.errores.length) aviso('El CSV de vehículos tiene ' + r.errores.length + ' fila(s) que no se han podido guardar: ' + r.errores.slice(0, 3).map((e) => (e.linea ? 'línea ' + e.linea + ' (' + e.motivo + ')' : e.motivo)).join('; ') + (r.errores.length > 3 ? '…' : ''));
  return { estado: 'importado', filas: r.filas.length, errores: r.errores, avisos: r.avisos };
}
