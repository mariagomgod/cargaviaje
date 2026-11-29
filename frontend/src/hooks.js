import { useEffect, useRef } from 'react';

// Escucha el evento «change» del navegador (el que salta al terminar de editar un campo, no en cada letra).
// El «onChange» de React salta en cada letra; para recalcular solo al terminar se usa este.
// «dep»: algo que cambia cuando el campo aparece o se vuelve a crear (si el campo no está siempre en la página).
export function useCambioNativo(ref, fn, dep) {
  const ultimo = useRef(fn);
  ultimo.current = fn;
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const f = (ev) => ultimo.current(ev);
    el.addEventListener('change', f);
    return () => el.removeEventListener('change', f);
  }, [ref, dep]);
}
