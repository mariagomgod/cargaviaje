// Enlace «Maps URLs» de Google Maps (no necesita clave): lleva el origen, las paradas y el destino con sus coordenadas;
// Google Maps calcula el camino entre ellos.
// Límites de Google: hasta 9 paradas intermedias (3 en el navegador del móvil) y 2.048 caracteres.
export const MAX_PARADAS_GMAPS = 9;
const coord = (lat, lon) => Number(lat).toFixed(6) + ',' + Number(lon).toFixed(6);

export function enlaceGoogleMaps(o, d, cargadoresParada) {
  let u = 'https://www.google.com/maps/dir/?api=1&origin=' + encodeURIComponent(coord(o.lat, o.lon)) +
    '&destination=' + encodeURIComponent(coord(d.lat, d.lon)) + '&travelmode=driving';
  const wp = cargadoresParada.slice(0, MAX_PARADAS_GMAPS).map((c) => encodeURIComponent(coord(c.lat, c.lon)));
  if (wp.length) u += '&waypoints=' + wp.join('%7C');
  return { url: u, incluidas: wp.length, total: cargadoresParada.length };
}
