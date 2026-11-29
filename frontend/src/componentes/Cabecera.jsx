// El logo (el mismo SVG de siempre) y el nombre. En las pantallas de acceso el nombre no es un título (el título es lo que se hace ahí).
export function Marca({ titulo = false }) {
  const Nombre = titulo ? 'h1' : 'p';
  return (
    <div className="marca">
      <svg className="marca-icono" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><rect className="lq" width="64" height="64" rx="14" /><g transform="translate(0 -6.5)"><path className="lg" d="M5 44 V37 C5 33.5 7.2 31 10.6 30.2 L18.6 28.4 L24.4 21 C25.8 19.2 27.8 18 30.2 18 H39.4 C42 18 44.2 19.2 45.6 21.2 L50 28 L53.6 29.2 C56.8 30.3 59 32.8 59 36.4 V44 Z" /><polygon className="lq" points="36,8 18,34 29,34 25,56 46,26 34,26" transform="translate(34 31.5) scale(0.46) translate(-32 -32)" /><circle className="lgq" cx="17" cy="45" r="7.2" strokeWidth="3.4" /><circle className="lgq" cx="47" cy="45" r="7.2" strokeWidth="3.4" /><path className="lgl" d="M7 58 H57" fill="none" strokeWidth="3.4" strokeLinecap="round" strokeDasharray="11 7" /></g></svg>
      <Nombre className="marca-nombre"><span className="m-carga">Carga</span><span className="m-viaje">viaje</span></Nombre>
    </div>
  );
}

// Cabecera de la pantalla principal: la marca, quién ha entrado y cómo salir.
export default function Cabecera({ usuario, alSalir, saliendo, errorSalir }) {
  const v = usuario ? usuario.vehiculo : null;
  return (
    <header id="cabecera">
      <div className="cabecera-fila">
        <Marca titulo />
        {usuario ? <button type="button" className="salir" id="salir" onClick={alSalir} disabled={saliendo}>{saliendo ? 'Saliendo…' : 'Cerrar sesión'}</button> : null}
      </div>
      {usuario ? (
        <p className="usuario" id="usuario-linea" title={usuario.email}>
          {'Hola, '}<strong>{usuario.nombre}</strong>{v ? <span className="usuario-coche">{' · ' + v.marca + ' ' + v.modelo + ' (' + v.anio + ')'}</span> : null}
        </p>
      ) : null}
      {errorSalir ? <p className="aviso" id="error-salir" role="alert">{errorSalir}</p> : null}
    </header>
  );
}
