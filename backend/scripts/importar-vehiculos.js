// Vuelve a cargar el CSV de vehículos en la base de datos (marcas, modelos y datos técnicos).
//
// Uso:   npm run importar-vehiculos [-- ruta/al/archivo.csv]
//
// No hace falta ejecutarlo a mano: el servidor ya lo hace al arrancar cuando el CSV ha cambiado.
// Sirve para comprobar un CSV nuevo antes de arrancar y ver qué avisos o filas descartadas hay. Los usuarios y sus sesiones no se tocan.
import { cargarConfig } from '../src/config.js';
import { abrirBaseDeDatos } from '../src/servicios/baseDatos.js';
import { sincronizarVehiculos } from '../src/servicios/vehiculosCsv.js';
import { resolve } from 'node:path';

const config = cargarConfig();
const csv = process.argv[2] ? resolve(process.argv[2]) : config.rutaVehiculos;
const db = abrirBaseDeDatos(config.rutaBaseDatos);
const r = sincronizarVehiculos(db, csv, { aviso: (m) => console.warn('AVISO ' + m), forzar: true });
const marcas = db.prepare('SELECT COUNT(*) AS n FROM marcas').get().n, modelos = db.prepare('SELECT COUNT(*) AS n FROM modelos').get().n;
console.log('CSV: ' + csv);
console.log('Resultado: ' + r.estado + ' · ' + r.filas + ' filas leídas · ' + marcas + ' marcas · ' + modelos + ' modelos en la base de datos');
if (r.errores.length) { console.log('Filas descartadas:'); for (const e of r.errores) console.log('  - ' + (e.linea ? 'línea ' + e.linea + ': ' : '') + e.motivo); }
db.close();
process.exit(r.estado === 'importado' ? 0 : 1);
