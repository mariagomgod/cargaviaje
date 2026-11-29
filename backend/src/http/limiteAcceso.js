// Límites para entrar y registrarse: frenan a quien prueba contraseñas (por cuenta y por dirección IP) y a quien crea cuentas sin parar.
export function crearLimiteAcceso({ fallosPorCuenta, fallosPorIp, registrosPorIp, ventanaMs, ventanaRegistroMs = 3600000, ahora = Date.now }) {
  const fallosCuenta = new Map(), fallosIp = new Map(), registros = new Map();
  let ultima = ahora();
  function limpiar() {
    const t = ahora(); if (t - ultima < 60000) return; ultima = t;
    for (const m of [fallosCuenta, fallosIp, registros]) for (const [k, v] of m) if (v.fin <= t) m.delete(k);
  }
  const vivo = (mapa, k) => { const v = mapa.get(k); return v && v.fin > ahora() ? v : null; };
  function sumar(mapa, k, ventana) { let v = vivo(mapa, k); if (!v) { v = { n: 0, fin: ahora() + ventana }; mapa.set(k, v); } v.n++; return v; }
  const espera = (v) => Math.max(1, Math.ceil((v.fin - ahora()) / 1000));
  return {
    // ¿Se puede intentar entrar con esta cuenta desde esta IP? Si no, cuántos segundos hay que esperar.
    puedeEntrar({ ip, cuenta }) {
      limpiar();
      const c = vivo(fallosCuenta, cuenta), i = vivo(fallosIp, ip);
      if (c && c.n >= fallosPorCuenta) return { ok: false, esperaS: espera(c) };
      if (i && i.n >= fallosPorIp) return { ok: false, esperaS: espera(i) };
      return { ok: true };
    },
    fallo({ ip, cuenta }) { sumar(fallosCuenta, cuenta, ventanaMs); sumar(fallosIp, ip, ventanaMs); },
    acierto({ cuenta }) { fallosCuenta.delete(cuenta); },
    puedeRegistrar(ip) { limpiar(); const v = sumar(registros, ip, ventanaRegistroMs); return v.n <= registrosPorIp ? { ok: true } : { ok: false, esperaS: espera(v) }; }
  };
}
