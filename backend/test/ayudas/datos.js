// Datos de prueba: ruta recta de 340 km por el paralelo 40 y cargadores en kilómetros conocidos.
import { writeFileSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

export const KM_CARG = [[82, 50], [105, 100], [143, 150], [205, 150], [252, 100], [303, 150]]; // [km, kW]
export const lonDe = (km) => -4.0 + 4.0 * km / 340.0;
export const CARGS = KM_CARG.map(([km, kw], i) => [Math.round((40.001 + i * 0.0001) * 1e5) / 1e5, Math.round(lonDe(km) * 1e5) / 1e5, 'Cargador km ' + km, 'Operador ' + km, 'Madrid', 1, { CCS: kw }]);

export function escribirListado(cargadores = CARGS, nombre = 'cargadores.json') {
  const dir = mkdtempSync(join(tmpdir(), 'cargaviaje-'));
  const ruta = join(dir, nombre);
  writeFileSync(ruta, JSON.stringify({ campos: ['lat', 'lon', 'nombre', 'operador', 'provincia', '24h', 'enchufes_kW'], fuente: 'Datos de prueba', licencia: 'prueba', descarga: '2026-01-01', cargadores }));
  return ruta;
}
