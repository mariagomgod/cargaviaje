import { useState } from 'react';
import { Marca } from './Cabecera.jsx';

// Un campo de formulario con su etiqueta, su ayuda y su error debajo (el error es lo que se anuncia a quien usa lector de pantalla).
// `hijos` recibe los atributos de accesibilidad que tiene que llevar el campo.
export function Campo({ id, etiqueta, error, ayuda, hijos }) {
  const describe = [ayuda ? 'ayuda-' + id : '', 'error-' + id].filter(Boolean).join(' ');
  return (
    <div className="campo">
      <label htmlFor={id}>{etiqueta}</label>
      {hijos({ id, 'aria-describedby': describe, 'aria-invalid': error ? 'true' : undefined })}
      {ayuda ? <p className="ayuda" id={'ayuda-' + id}>{ayuda}</p> : null}
      <p className="aviso error-campo" id={'error-' + id} role="alert" hidden={!error}>{error}</p>
    </div>
  );
}

// Contraseña con botón para ver lo escrito (en el móvil es muy fácil equivocarse al teclear sin verla).
export function CampoClave({ id, etiqueta, valor, alCambiar, error, ayuda, nueva = false }) {
  const [ver, setVer] = useState(false);
  return (
    <Campo
      id={id} etiqueta={etiqueta} error={error} ayuda={ayuda}
      hijos={(a) => (
        <div className="clave">
          <input
            {...a} name={id} type={ver ? 'text' : 'password'} value={valor} onChange={(ev) => alCambiar(ev.target.value)}
            autoComplete={nueva ? 'new-password' : 'current-password'} autoCapitalize="none" autoCorrect="off" spellCheck="false" maxLength={128}
          />
          <button type="button" className="ver-clave" aria-pressed={ver} aria-label="Mostrar la contraseña" onClick={() => setVer(!ver)}>{ver ? 'Ocultar' : 'Mostrar'}</button>
        </div>
      )}
    />
  );
}

// El marco de las pantallas de registro y de inicio de sesión.
export function PantallaAcceso({ titulo, subtitulo, children, pie }) {
  return (
    <main className="acceso">
      <div className="acceso-tarjeta">
        <Marca />
        <h1 className="acceso-titulo">{titulo}</h1>
        {subtitulo ? <p className="acceso-sub">{subtitulo}</p> : null}
        {children}
        {pie ? <p className="acceso-pie">{pie}</p> : null}
      </div>
    </main>
  );
}
