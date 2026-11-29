// Límite de peticiones por minuto y por dirección IP: protege los créditos de Geoapify de quien abuse de la API.
export function ipDe(req, confiarEnProxy) {
  if (confiarEnProxy) {
    const x = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    if (x) return x;
  }
  return req.socket.remoteAddress || 'desconocida';
}

export function crearLimite({ porMinuto, confiarEnProxy }) {
  const ventanas = new Map();
  let ultimaLimpieza = Date.now();
  const ip = (req) => ipDe(req, confiarEnProxy);
  return function comprobar(req) {
    const ahora = Date.now();
    if (ahora - ultimaLimpieza > 60000) { for (const [k, v] of ventanas) if (v.fin <= ahora) ventanas.delete(k); ultimaLimpieza = ahora; }
    const k = ip(req);
    let v = ventanas.get(k);
    if (!v || v.fin <= ahora) { v = { n: 0, fin: ahora + 60000 }; ventanas.set(k, v); }
    v.n++;
    return v.n <= porMinuto ? { ok: true } : { ok: false, esperaS: Math.max(1, Math.ceil((v.fin - ahora) / 1000)) };
  };
}
