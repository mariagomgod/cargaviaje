// Cookies: solo la de la sesión. HttpOnly (la página no puede leerla, así que un fallo de seguridad en la página no la roba) y SameSite=Lax (otras webs no pueden usarla para actuar por ti).
export const NOMBRE_COOKIE = 'cv_sesion';

export function leerCookie(req, nombre = NOMBRE_COOKIE) {
  const h = req.headers.cookie; if (!h) return null;
  for (const trozo of h.split(';')) { const i = trozo.indexOf('='); if (i > 0 && trozo.slice(0, i).trim() === nombre) return trozo.slice(i + 1).trim(); }
  return null;
}

export const cookieSesion = (token, { maxAgeS, segura }) => NOMBRE_COOKIE + '=' + token + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + maxAgeS + (segura ? '; Secure' : '');
export const cookieBorrada = ({ segura }) => NOMBRE_COOKIE + '=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0' + (segura ? '; Secure' : '');
