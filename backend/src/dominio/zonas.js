// Ceuta, Melilla y los archipiélagos no tienen carretera hasta la península: un viaje entre zonas distintas necesitaría un barco.
// (Rectángulos aproximados; dentro de la misma zona el viaje se permite. Un barco entre dos islas del mismo archipiélago lo detecta usaBarco.)
export function zonaEspecial(lat, lon) {
  if (lat > 35.85 && lat < 35.93 && lon > -5.42 && lon < -5.25) return 'Ceuta';
  if (lat > 35.25 && lat < 35.35 && lon > -3.02 && lon < -2.90) return 'Melilla';
  if (lat > 38.5 && lat < 40.25 && lon > 1.1 && lon < 4.5) return 'las Islas Baleares';
  if (lat > 27.4 && lat < 29.6 && lon > -18.4 && lon < -13.2) return 'las Islas Canarias';
  return '';
}

// Mensaje de error si el viaje entre o y d necesitaría un barco por la zona de los dos sitios; si no, null.
export function errorDeZonas(o, d) {
  const zo = zonaEspecial(o.lat, o.lon), zd = zonaEspecial(d.lat, d.lon);
  if (zo === zd) return null;
  return {
    mensaje: 'Entre esos dos sitios no hay carretera (' + (zo && zd ? 'están en ' + zo + ' y en ' + zd : 'uno de ellos está en ' + (zo || zd)) + '): hace falta un barco, y esta app solo calcula viajes por carretera. Cambia el origen o el destino.',
    campo: zo ? 'origen' : 'destino'
  };
}

// Geoapify marca con «ferry» la ruta o el paso que usa un barco (su documentación no dice la ruta exacta del campo: se miran los sitios posibles).
export function usaBarco(f) {
  const p = f.properties || {};
  if (p.ferry === true) return true;
  return (Array.isArray(p.legs) ? p.legs : []).some((l) =>
    (Array.isArray(l.steps) ? l.steps : []).some((s) => s && (s.ferry === true || (s.instruction && /^Ferry/.test(String(s.instruction.type || ''))))));
}
