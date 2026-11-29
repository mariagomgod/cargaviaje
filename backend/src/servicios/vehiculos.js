// Consultas a la base de datos de vehículos: marcas, modelos de cada marca y qué datos hay para una marca + modelo + año.
// La base de datos es una ayuda para rellenar datos, nunca un límite: si algo no está, quien llama sigue adelante y se escribe a mano.
import { clave } from './vehiculosCsv.js';

const alfabeto = new Intl.Collator('es', { sensitivity: 'base', numeric: true });
const ENCHUFE_DC = { CCS2: 'CCS', CCS: 'CCS', CHADEMO: 'CHAdeMO' }; // el conector de carga rápida del CSV → las opciones de «Enchufe de tu coche»

const generacion = (g) => ({
  periodo: g.periodo, desde: g.anio_desde, hasta: g.anio_hasta, tipo: g.tipo, conectorAc: g.conector_ac, conectorDc: g.conector_dc,
  potenciaAcKw: g.potencia_ac_kw, potenciaDcKw: g.potencia_dc_kw, autonomiaKm: g.autonomia_km, notas: g.notas
});

// El enchufe que se rellena solo: el de carga rápida si el coche lo tiene (CCS o CHAdeMO) y, si no, el de carga normal (Tipo 2).
// Solo vale si TODAS las generaciones dicen lo mismo; si no, null (y lo elige la persona).
const enchufeDe1 = (g) => (g.conectorDc ? ENCHUFE_DC[g.conectorDc] || null : g.conectorAc === 'TYPE2' ? 'T2' : null);
function enchufeComun(gens) {
  const s = new Set(gens.map(enchufeDe1));
  return s.size === 1 ? [...s][0] : null;
}

export function crearVehiculos(db, { anioActual = () => new Date().getFullYear() } = {}) {
  const qMarcas = db.prepare('SELECT m.nombre AS nombre, COUNT(o.id) AS modelos FROM marcas m LEFT JOIN modelos o ON o.marca_id = m.id GROUP BY m.id');
  const qMarca = db.prepare('SELECT id, nombre FROM marcas WHERE clave = ?');
  const qModelos = db.prepare('SELECT id, nombre FROM modelos WHERE marca_id = ?');
  const qModelo = db.prepare('SELECT id, nombre FROM modelos WHERE marca_id = ? AND clave = ?');
  const qGens = db.prepare('SELECT * FROM generaciones WHERE modelo_id = ? ORDER BY anio_desde, periodo');

  function marcas() { return qMarcas.all().sort((a, b) => alfabeto.compare(a.nombre, b.nombre)).map((m) => ({ nombre: m.nombre, modelos: m.modelos })); }

  // null = esa marca no está en la base de datos.
  function modelos(nombreMarca) {
    const m = qMarca.get(clave(nombreMarca)); if (!m) return null;
    return qModelos.all(m.id).sort((a, b) => alfabeto.compare(a.nombre, b.nombre)).map((o) => {
      const gens = qGens.all(o.id).map(generacion);
      // enchufe: el del modelo si es el mismo en todas sus generaciones (así el registro puede enseñarlo en cuanto se elige el modelo); null si cambia de una generación a otra
      return { nombre: o.nombre, tipos: [...new Set(gens.map((g) => g.tipo))], enchufe: enchufeComun(gens), generaciones: gens };
    });
  }

  // Qué hay en la base de datos para esta marca, modelo y año.
  //   { valido: true, marca, modelo, generaciones }                          → coincidencia completa
  //   { valido: false, motivo: 'marca' | 'modelo' | 'anio', … }              → falta algo; el motivo dice qué (para explicarlo, no para impedir nada)
  function buscar({ marca, modelo, anio }) {
    const m = qMarca.get(clave(marca)); if (!m) return { valido: false, motivo: 'marca' };
    const o = qModelo.get(m.id, clave(modelo)); if (!o) return { valido: false, motivo: 'modelo', marca: m.nombre };
    const todas = qGens.all(o.id), tope = anioActual() + 1; // «actual» llega hasta el año que viene (ya hay coches del modelo del año siguiente)
    const gens = Number.isInteger(anio) ? todas.filter((g) => anio >= g.anio_desde && anio <= (g.anio_hasta === null ? tope : g.anio_hasta)) : [];
    if (!gens.length) return { valido: false, motivo: 'anio', marca: m.nombre, modelo: o.nombre, periodos: todas.map((g) => g.periodo) };
    return { valido: true, marca: m.nombre, modelo: o.nombre, generaciones: gens.map(generacion) };
  }

  // Lo que se rellena solo en la pantalla principal: el modelo, el enchufe y (si el CSV algún día la trae) la autonomía.
  // Un dato se rellena solo si TODAS las generaciones que coinciden dicen lo mismo; si no, se deja vacío y lo escribe la persona.
  function autocompletado(coincidencia) {
    if (!coincidencia || !coincidencia.valido) return null;
    const gens = coincidencia.generaciones;
    const unico = (valores) => { const s = new Set(valores); return s.size === 1 ? [...s][0] : null; };
    const enchufe = enchufeComun(gens);
    const autonomia = unico(gens.map((g) => g.autonomiaKm));
    const notas = [...new Set(gens.map((g) => g.notas).filter(Boolean))];
    const dudoso = notas.filter((n) => /versi[oó]n|revisar|seg[uú]n/i.test(n));
    return {
      modelo: coincidencia.marca + ' ' + coincidencia.modelo, enchufe: enchufe || null, autonomia: Number.isInteger(autonomia) ? autonomia : null,
      aviso: dudoso.length ? 'La ficha de este coche dice: «' + dudoso.join('» y «') + '». Comprueba que los datos son los de tu coche.' : null
    };
  }

  // El enchufe para guardar en el perfil al registrarse: se busca por marca y modelo (el año solo desempata cuando el modelo cambió de enchufe entre generaciones).
  // null = el coche no está en la base de datos, o no hay un enchufe único: en la pantalla principal lo elige la persona como siempre.
  function enchufeDelCoche({ marca, modelo, anio }) {
    const m = qMarca.get(clave(marca)); if (!m) return null;
    const o = qModelo.get(m.id, clave(modelo)); if (!o) return null;
    const todas = qGens.all(o.id).map(generacion);
    const comun = enchufeComun(todas);
    if (comun || !Number.isInteger(anio)) return comun;
    const tope = anioActual() + 1;
    const delAnio = todas.filter((g) => anio >= g.desde && anio <= (g.hasta === null ? tope : g.hasta));
    return delAnio.length ? enchufeComun(delAnio) : null;
  }

  return { marcas, modelos, buscar, autocompletado, enchufeDelCoche };
}
