import { useEffect, useRef, useState } from 'react';
import { api, ErrorApp } from '../api.js';
import { Campo, CampoClave, PantallaAcceso } from './CampoForm.jsx';
import { erroresDeRegistro } from '../validar.js';
import { NOMBRE_ENCHUFE } from '../formato.js';

const OTRA = '__otra__';

// Registro. La marca y el modelo se eligen de la base de datos de vehículos, pero siempre se pueden escribir a mano:
// la base de datos ayuda a rellenar, nunca impide registrarse.
export default function Registro({ alRegistrar, irA }) {
  const [d, setD] = useState({ nombre: '', apellidos: '', email: '', password: '', autonomia: '', anio: '' });
  const [marcas, setMarcas] = useState(undefined);        // undefined: cargando · null: no se ha podido · lista de { nombre, modelos }
  const [marcaSel, setMarcaSel] = useState('');           // '' (sin elegir) · nombre de una marca · OTRA (escribirla a mano)
  const [marcaTexto, setMarcaTexto] = useState('');
  const [modelos, setModelos] = useState(null);           // { marca, modelos: [...] } de la marca elegida · 'fallo' si no se han podido pedir
  const [modeloSel, setModeloSel] = useState('');
  const [modeloTexto, setModeloTexto] = useState('');
  const [coincidencia, setCoincidencia] = useState(null);
  const [errores, setErrores] = useState({});
  const [general, setGeneral] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const turno = useRef(0);

  useEffect(() => {
    let vivo = true;
    api.marcas().then((r) => { if (vivo) setMarcas(r.marcas); }, () => { if (vivo) setMarcas(null); });
    const e = document.getElementById('reg-nombre'); if (e) e.focus();
    return () => { vivo = false; };
  }, []);

  const marcaManual = marcas === null || (Array.isArray(marcas) && !marcas.length) || marcaSel === OTRA;
  const marcaFinal = marcaManual ? marcaTexto : marcaSel;
  const eligiendoMarca = !marcaManual && marcaSel !== '';

  // Los modelos de la marca elegida (solo los de esa marca).
  useEffect(() => {
    setModelos(null); setModeloSel(''); setCoincidencia(null);
    if (!eligiendoMarca) return undefined;
    let vivo = true;
    api.modelos(marcaSel).then((r) => { if (vivo) setModelos(r.enBaseDeDatos && r.modelos.length ? r : 'fallo'); }, () => { if (vivo) setModelos('fallo'); });
    return () => { vivo = false; };
  }, [marcaSel, eligiendoMarca]);

  const modeloManual = marcaManual || modelos === 'fallo' || modeloSel === OTRA;
  const modeloFinal = modeloManual ? modeloTexto : modeloSel;
  const fichaModelo = !modeloManual && modelos && modelos !== 'fallo' && modeloSel ? modelos.modelos.find((m) => m.nombre === modeloSel) : null;
  const anioOk = /^\d{4}$/.test(d.anio.trim());

  // ¿Está este coche (con su año) en la base de datos? Solo para avisar de qué se rellenará solo: no impide nada.
  useEffect(() => {
    setCoincidencia(null);
    if (!fichaModelo || !anioOk) return undefined;
    let vivo = true;
    const t = setTimeout(() => { api.coincidencia(marcaSel, modeloSel, d.anio.trim()).then((r) => { if (vivo) setCoincidencia(r); }, () => {}); }, 300);
    return () => { vivo = false; clearTimeout(t); };
  }, [fichaModelo, anioOk, d.anio, marcaSel, modeloSel]);

  // El enchufe no se escribe: sale de la base de datos de vehículos según la marca y el modelo (el año solo desempata cuando un modelo cambió de enchufe entre generaciones).
  // El servidor lo vuelve a calcular al crear la cuenta; esto es solo lo que se enseña.
  const enchufeDelAnio = coincidencia && coincidencia.valido && coincidencia.autocompletado ? coincidencia.autocompletado.enchufe : null;
  const enchufe = fichaModelo ? (fichaModelo.enchufe || enchufeDelAnio) : null;
  let textoEnchufe;
  if (enchufe) textoEnchufe = NOMBRE_ENCHUFE[enchufe] || enchufe;
  else if (fichaModelo) textoEnchufe = coincidencia ? 'No consta ese año' : 'Depende del año';
  else if (modeloManual) textoEnchufe = 'No consta';
  else textoEnchufe = 'Al elegir el modelo';

  const cambiar = (campo, v) => { setD((x) => ({ ...x, [campo]: v })); setErrores((x) => (x[campo] ? { ...x, [campo]: '' } : x)); };
  const idCampo = (c) => (c === 'marca' ? (marcaManual ? 'reg-marca-texto' : 'reg-marca') : c === 'modelo' ? (modeloManual ? 'reg-modelo-texto' : 'reg-modelo') : 'reg-' + c);

  function enfocarPrimero(e) {
    const primero = ['nombre', 'apellidos', 'email', 'password', 'marca', 'modelo', 'autonomia', 'anio'].find((c) => e[c]);
    if (primero) { const el = document.getElementById(idCampo(primero)); if (el) el.focus(); }
  }

  async function enviar(ev) {
    ev.preventDefault();
    if (ocupado) return;
    const datos = { ...d, marca: marcaFinal.trim(), modelo: modeloFinal.trim() };
    const e = erroresDeRegistro(datos);
    setErrores(e); setGeneral('');
    if (Object.keys(e).length) { enfocarPrimero(e); return; }
    setOcupado(true);
    const mio = ++turno.current;
    try {
      await api.registrar({ nombre: datos.nombre.trim(), apellidos: datos.apellidos.trim(), email: datos.email.trim(), password: datos.password, marca: datos.marca, modelo: datos.modelo, autonomia: Number(datos.autonomia), anio: Number(datos.anio) });
      alRegistrar(datos.email.trim().toLowerCase());
    } catch (err) {
      if (mio !== turno.current) return;
      setOcupado(false);
      if (err instanceof ErrorApp && err.campo) { const x = { [err.campo]: err.message }; setErrores(x); enfocarPrimero(x); return; }
      setGeneral(err instanceof ErrorApp ? err.message : 'Algo ha fallado. Vuelve a probar.');
    }
  }

  return (
    <PantallaAcceso
      titulo="Crea tu cuenta"
      pie={<>¿Ya tienes cuenta? <a href="/entrar" id="ir-entrar" onClick={(ev) => { ev.preventDefault(); irA('/entrar'); }}>Inicia sesión</a></>}
    >
      <form id="form-registro" noValidate onSubmit={enviar}>
        <fieldset>
          <legend>Tus datos</legend>
          <div className="fila-auto">
            <Campo id="reg-nombre" etiqueta="Nombre" error={errores.nombre} hijos={(a) => <input {...a} name="nombre" type="text" autoComplete="given-name" maxLength={60} value={d.nombre} onChange={(ev) => cambiar('nombre', ev.target.value)} />} />
            <Campo id="reg-apellidos" etiqueta="Apellidos" error={errores.apellidos} hijos={(a) => <input {...a} name="apellidos" type="text" autoComplete="family-name" maxLength={100} value={d.apellidos} onChange={(ev) => cambiar('apellidos', ev.target.value)} />} />
          </div>
          <Campo id="reg-email" etiqueta="Correo electrónico" error={errores.email} hijos={(a) => <input {...a} name="email" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" autoCorrect="off" spellCheck="false" maxLength={254} value={d.email} onChange={(ev) => cambiar('email', ev.target.value)} />} />
          <CampoClave id="reg-password" etiqueta="Contraseña" nueva valor={d.password} error={errores.password} ayuda="Mínimo 8 caracteres." alCambiar={(v) => cambiar('password', v)} />
        </fieldset>

        <fieldset>
          <legend>Tu coche</legend>
          <p className="ayuda" style={{ margin: 0 }}>Elige tu marca y tu modelo de la lista. Si no están, escríbelos tú: podrás registrarte igualmente.</p>
          <div className="fila-auto">
            {marcaManual ? (
              <Campo
                id="reg-marca-texto" etiqueta="Marca" error={errores.marca}
                ayuda={marcaSel === OTRA ? undefined : marcas === null ? 'No he podido cargar la lista de marcas: escríbela a mano.' : undefined}
                hijos={(a) => (
                  <>
                    <input {...a} name="marca" type="text" autoComplete="off" maxLength={60} value={marcaTexto} onChange={(ev) => { setMarcaTexto(ev.target.value); setErrores((x) => (x.marca ? { ...x, marca: '' } : x)); }} />
                    {marcaSel === OTRA && Array.isArray(marcas) && marcas.length ? <button type="button" className="enlace" id="reg-volver-marcas" onClick={() => { setMarcaSel(''); setErrores((x) => ({ ...x, marca: '' })); setTimeout(() => { const s = document.getElementById('reg-marca'); if (s) s.focus(); }, 0); }}>Elegir de la lista</button> : null}
                  </>
                )}
              />
            ) : (
              <Campo
                id="reg-marca" etiqueta="Marca" error={errores.marca}
                hijos={(a) => (
                  <select {...a} name="marca" value={marcaSel} disabled={marcas === undefined} onChange={(ev) => { setMarcaSel(ev.target.value); setModeloTexto(''); setErrores((x) => ({ ...x, marca: '', modelo: '' })); if (ev.target.value === OTRA) setTimeout(() => { const t = document.getElementById('reg-marca-texto'); if (t) t.focus(); }, 0); }}>
                    <option value="">{marcas === undefined ? 'Cargando marcas…' : 'Elige tu marca'}</option>
                    {(marcas || []).map((m) => <option key={m.nombre} value={m.nombre}>{m.nombre}</option>)}
                    <option value={OTRA}>Mi marca no está en la lista…</option>
                  </select>
                )}
              />
            )}
            {modeloManual ? (
              <Campo
                id="reg-modelo-texto" etiqueta="Modelo" error={errores.modelo}
                ayuda={modelos === 'fallo' && !marcaManual ? 'No tenemos modelos de esta marca: escríbelo a mano.' : undefined}
                hijos={(a) => (
                  <>
                    <input {...a} name="modelo" type="text" autoComplete="off" maxLength={80} value={modeloTexto} onChange={(ev) => { setModeloTexto(ev.target.value); setErrores((x) => (x.modelo ? { ...x, modelo: '' } : x)); }} />
                    {modeloSel === OTRA && modelos && modelos !== 'fallo' ? <button type="button" className="enlace" id="reg-volver-modelos" onClick={() => { setModeloSel(''); setErrores((x) => ({ ...x, modelo: '' })); setTimeout(() => { const s = document.getElementById('reg-modelo'); if (s) s.focus(); }, 0); }}>Elegir de la lista</button> : null}
                  </>
                )}
              />
            ) : (
              <Campo
                id="reg-modelo" etiqueta="Modelo" error={errores.modelo}
                hijos={(a) => (
                  <select {...a} name="modelo" value={modeloSel} disabled={!modelos} onChange={(ev) => { setModeloSel(ev.target.value); setErrores((x) => ({ ...x, modelo: '' })); if (ev.target.value === OTRA) setTimeout(() => { const t = document.getElementById('reg-modelo-texto'); if (t) t.focus(); }, 0); }}>
                    <option value="">{!eligiendoMarca ? 'Primero elige la marca' : !modelos ? 'Cargando modelos…' : 'Elige tu modelo'}</option>
                    {modelos && modelos !== 'fallo' ? modelos.modelos.map((m) => <option key={m.nombre} value={m.nombre}>{m.nombre}</option>) : null}
                    {modelos && modelos !== 'fallo' ? <option value={OTRA}>Mi modelo no está en la lista…</option> : null}
                  </select>
                )}
              />
            )}
          </div>
          <div className="fila-auto">
            <Campo
              id="reg-autonomia" etiqueta="Autonomía de tu coche (km)" error={errores.autonomia}
              hijos={(a) => <input {...a} name="autonomia" type="text" inputMode="numeric" pattern="[0-9]*" autoComplete="off" maxLength={4} required aria-required="true" placeholder="Por ejemplo: 350" value={d.autonomia} onChange={(ev) => cambiar('autonomia', ev.target.value.replace(/\D/g, ''))} />}
            />
            <Campo
              id="reg-enchufe" etiqueta="Enchufe de tu coche"
              hijos={(a) => <input {...a} name="enchufe" type="text" readOnly aria-readonly="true" className={'solo-lectura' + (enchufe ? '' : ' sin-dato')} value={textoEnchufe} />}
            />
          </div>
          <Campo
            id="reg-anio" etiqueta="Año del coche" error={errores.anio}
            hijos={(a) => <input {...a} name="anio" type="text" inputMode="numeric" pattern="[0-9]*" autoComplete="off" maxLength={4} placeholder="Por ejemplo: 2022" value={d.anio} onChange={(ev) => cambiar('anio', ev.target.value.replace(/\D/g, ''))} />}
          />
        </fieldset>

        <p className="aviso" id="error-general" role="alert" hidden={!general}>{general}</p>
        <button className="principal" id="registrarse" type="submit" disabled={ocupado}>{ocupado ? 'Creando la cuenta…' : 'Crear cuenta'}</button>
      </form>
    </PantallaAcceso>
  );
}
