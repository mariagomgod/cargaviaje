import { useRef } from 'react';
import CampoLugar from './CampoLugar.jsx';
import SelectorSalida from './SelectorSalida.jsx';
import { NOMBRE_ENCHUFE, fmt, textoHora, sinEspana } from '../formato.js';
import { salidaMs } from '../fecha.js';
import { bateriaValida } from '../validar.js';
import { useCambioNativo } from '../hooks.js';

function textoCoche(f) {
  const a = Number(f.autonomia), kw = Number(f.potencia), b = Number(f.bateria);
  return 'Coche: ' + fmt(a) + ' km de autonomía · ' + NOMBRE_ENCHUFE[f.enchufe] + (bateriaValida(f.bateria) && b < 100 ? ' · sales con el ' + fmt(b) + ' % de batería' : '') + (kw ? ' · cargadores de ' + fmt(kw) + ' kW o más' : '');
}

// El formulario del viaje. Con la ruta hecha, todo el bloque (sitios, salida, coche y botón) se pliega en un resumen para que se vean las paradas sin bajar.
// Se enseñan los sitios que Geoapify ha encontrado (no lo escrito), para notar un nombre mal entendido.
export default function FormularioViaje({
  form, vehiculo, avisoCoche, errores, plegado, hayRuta, desfase, ocupado, elegido, encontrado, nombres, cierreSug,
  alEnviar, alEscribirLugar, alElegirLugar, alAnunciar, alCambiarCampo, alEscribirNumero, alIntercambiar, alDesplegar, alOcultar, alSalida
}) {
  const autonomia = useRef(null), bateria = useRef(null);
  // «change» del navegador (al terminar de editar el campo): recalcula con la ruta ya hecha.
  useCambioNativo(autonomia, (ev) => alCambiarCampo('autonomia', ev.target.value));
  useCambioNativo(bateria, (ev) => alCambiarCampo('bateria', ev.target.value));

  const ms = salidaMs(form.salida);
  const filaOcultar = !hayRuta || plegado || desfase;

  // Batería al salir: solo números enteros de 0 a 100. No se pueden escribir letras, signos ni decimales (tampoco pegarlos) y lo que pasa de 100 se queda en 100.
  const teclaBateria = (ev) => {
    if (ev.key && ev.key.length === 1 && !ev.ctrlKey && !ev.metaKey && !ev.altKey && !/[0-9]/.test(ev.key)) ev.preventDefault();
  };
  const cambioBateria = (ev) => {
    const v = ev.target.value;
    if (v === '') { alEscribirNumero('bateria', ''); return; }
    let n = Math.floor(Number(v));
    if (!(n >= 0)) { alEscribirNumero('bateria', ''); return; }
    if (n > 100) n = 100;
    alEscribirNumero('bateria', String(n) !== v ? String(n) : v);
  };

  return (
    <form id="formulario" noValidate onSubmit={alEnviar}>
      <div id="viaje-resumen" className="viaje-resumen" role="group" aria-label="Datos del viaje" hidden={!plegado}>
        <div className="vr-cuerpo">
          <span className="vr-enc" id="vr-enc-origen">{'Origen: ' + sinEspana(nombres.origen)}</span>
          <span className="vr-enc" id="vr-enc-destino">{'Destino: ' + sinEspana(nombres.destino)}</span>
          <span className="vr-salida" id="vr-salida" hidden={ms === null}>{ms === null ? '' : 'Salida: ' + textoHora(ms)}</span>
          <span className="vr-coche" id="vr-coche">{textoCoche(form)}</span>
        </div>
        <button type="button" className="enlace" id="vr-cambiar" aria-controls="viaje-campos" aria-expanded={plegado ? 'false' : 'true'} onClick={alDesplegar}>Cambiar</button>
      </div>
      <div id="fila-ocultar" className="fila-ocultar" hidden={filaOcultar}><button type="button" className="enlace" id="vr-ocultar" onClick={alOcultar}>Ocultar los datos</button></div>
      <div id="viaje-campos" className="viaje-campos" hidden={plegado}>
        <CampoLugar
          id="origen" etiqueta="Origen" valor={form.origen} elegido={elegido.origen} encontrado={encontrado.origen} error={errores.origen} cierre={cierreSug}
          alEscribir={(v) => alEscribirLugar('origen', v)} alElegir={(x) => alElegirLugar('origen', x)} alAnunciar={alAnunciar}
        />
        <CampoLugar
          id="destino" etiqueta="Destino" valor={form.destino} elegido={elegido.destino} encontrado={encontrado.destino} error={errores.destino} cierre={cierreSug}
          alEscribir={(v) => alEscribirLugar('destino', v)} alElegir={(x) => alElegirLugar('destino', x)} alAnunciar={alAnunciar}
          acciones={<button type="button" className="enlace" id="intercambiar" aria-label="Intercambiar origen y destino" onClick={alIntercambiar}>⇅ Intercambiar</button>}
        />
        <SelectorSalida valor={form.salida} plegado={plegado} alCambiar={alSalida} />
      </div>
      <div id="campos-coche" className="viaje-campos" hidden={plegado}>
        {/* Marca y año del coche: son los del perfil y solo se enseñan (para cambiarlos habría que cambiar el perfil, y eso queda para una próxima versión). */}
        <div className="fila fila-marca-anio">
          <div className="campo">
            <label htmlFor="marca-coche">Marca del vehículo</label>
            <input id="marca-coche" name="marca" type="text" readOnly aria-readonly="true" autoComplete="off" className="solo-lectura" value={vehiculo.marca} title={vehiculo.marca} />
          </div>
          <div className="campo">
            <label htmlFor="anio-coche">Año del vehículo</label>
            <input id="anio-coche" name="anio" type="text" readOnly aria-readonly="true" autoComplete="off" className="solo-lectura" value={String(vehiculo.anio)} />
          </div>
        </div>
        <div className="campo">
          <label htmlFor="modelo">Modelo del vehículo</label>
          <input
            id="modelo" name="modelo" type="text" maxLength={80} autoComplete="off" placeholder="Por ejemplo: Model 3"
            value={form.modelo} onChange={(ev) => alEscribirNumero('modelo', ev.target.value)}
          />
        </div>
        <p className="desfase" id="aviso-coche" role="status" hidden={!avisoCoche}>{avisoCoche}</p>
        <div className="fila">
          <div className="campo">
            <label htmlFor="autonomia">Autonomía de tu coche (km)</label>
            <input
              id="autonomia" name="autonomia" ref={autonomia} type="number" inputMode="numeric" min="30" max="1000" step="10"
              value={form.autonomia} onChange={(ev) => alEscribirNumero('autonomia', ev.target.value)}
              aria-describedby="error-autonomia" aria-invalid={errores.autonomia ? 'true' : undefined}
            />
          </div>
          <div className="campo">
            <label htmlFor="enchufe">Enchufe de tu coche</label>
            <select id="enchufe" name="enchufe" value={form.enchufe} onChange={(ev) => alCambiarCampo('enchufe', ev.target.value)}>
              <option value="CCS">CCS</option>
              <option value="T2">Tipo 2</option>
              <option value="CHAdeMO">CHAdeMO</option>
            </select>
          </div>
        </div>
        <p className="aviso error-campo" id="error-autonomia" role="alert" hidden={!errores.autonomia}>{errores.autonomia}</p>
        <div className="campo">
          <label htmlFor="bateria">Batería al salir (%)</label>
          <input
            id="bateria" name="bateria" ref={bateria} type="number" inputMode="numeric" min="0" max="100" step="1"
            value={form.bateria} onKeyDown={teclaBateria} onChange={cambioBateria}
            aria-describedby="error-bateria" aria-invalid={errores.bateria ? 'true' : undefined}
          />
        </div>
        <p className="aviso error-campo" id="error-bateria" role="alert" hidden={!errores.bateria}>{errores.bateria}</p>
        <div className="campo">
          <label htmlFor="potencia">Potencia mínima del cargador</label>
          <select id="potencia" name="potencia" value={form.potencia} onChange={(ev) => alCambiarCampo('potencia', ev.target.value)}>
            <option value="0">Sin mínimo</option>
            <option value="50">50 kW o más</option>
            <option value="100">100 kW o más</option>
            <option value="150">150 kW o más</option>
          </select>
        </div>
      </div>
      <button className="principal" id="planificar" type="submit" hidden={plegado} disabled={ocupado}>{ocupado ? 'Buscando…' : 'Planificar viaje'}</button>
    </form>
  );
}
