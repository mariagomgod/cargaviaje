// Nombres más legibles: el listado trae muchos operadores TODO EN MAYÚSCULAS y la provincia al revés («Coruña, A»).
const MINUSCULAS = { de: 1, del: 1, la: 1, las: 1, los: 1, el: 1, y: 1, e: 1, en: 1, al: 1 };
const SIGLAS = /^(SAU|SLU|SRL|UTE|SCP|EDP)$/;

export function bonito(t) {
  t = String(t == null ? '' : t).trim();
  if (!/\p{Lu}/u.test(t) || t !== t.toUpperCase()) return t; // si ya lleva minúsculas, se deja como viene
  return t.replace(/\p{Lu}+/gu, (w, pos) => {
    const m = w.toLowerCase();
    if (MINUSCULAS[m]) return pos > 0 ? m : m.charAt(0).toUpperCase() + m.slice(1); // «de», «del», «la»…
    if (w.length <= 2 || SIGLAS.test(w)) return w;                                  // «S», «L», «SL», «SA», «EV», «EDP»…
    return m.charAt(0).toUpperCase() + m.slice(1);
  });
}

export function bonitaProv(p) {
  p = String(p == null ? '' : p).trim();
  const m = /^(.+),\s*(.+)$/.exec(p);
  if (m) p = m[2] + ' ' + m[1];                  // «Coruña, A» -> «A Coruña»
  if (p.indexOf('/') > 0) p = p.split('/')[0];   // «Alicante/Alacant» -> «Alicante»
  if (p === 'Araba') p = 'Álava';
  return p;
}
