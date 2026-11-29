import { useEffect, useRef, useState } from 'react';
import { api, ErrorApp } from '../api.js';
import { Campo, CampoClave, PantallaAcceso } from './CampoForm.jsx';
import { emailValido, MSG_EMAIL } from '../validar.js';

// Inicio de sesión. Al entrar bien, la pantalla principal; con el correo y la contraseña mal, el mismo mensaje en los dos casos (no se dice cuál falla).
export default function Entrar({ aviso, alEntrar, irA }) {
  const [email, setEmail] = useState(aviso && aviso.email ? aviso.email : '');
  const [password, setPassword] = useState('');
  const [errores, setErrores] = useState({});
  const [general, setGeneral] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const refEmail = useRef(null);

  useEffect(() => { // lo primero que falta por escribir
    const e = refEmail.current;
    if (e && !e.value) e.focus(); else { const p = document.getElementById('login-password'); if (p) p.focus(); }
  }, []);

  async function enviar(ev) {
    ev.preventDefault();
    if (ocupado) return;
    const e = {};
    if (!email.trim()) e.email = 'Escribe tu correo electrónico.'; else if (!emailValido(email)) e.email = MSG_EMAIL;
    if (!password) e.password = 'Escribe tu contraseña.';
    setErrores(e); setGeneral('');
    const primero = ['email', 'password'].find((c) => e[c]);
    if (primero) { document.getElementById('login-' + primero).focus(); return; }
    setOcupado(true);
    try {
      alEntrar(await api.entrar({ email: email.trim(), password }));
    } catch (err) {
      setOcupado(false);
      if (err instanceof ErrorApp && err.campo && ['email', 'password'].includes(err.campo)) { setErrores({ [err.campo]: err.message }); document.getElementById('login-' + err.campo).focus(); return; }
      setGeneral(err instanceof ErrorApp ? err.message : 'Algo ha fallado. Vuelve a probar.');
      setPassword('');
      document.getElementById('login-password').focus();
    }
  }

  return (
    <PantallaAcceso
      titulo="Inicia sesión" subtitulo="Entra con tu cuenta para planificar tu viaje."
      pie={<>¿Todavía no tienes cuenta? <a href="/registro" id="ir-registro" onClick={(ev) => { ev.preventDefault(); irA('/registro'); }}>Crea una</a></>}
    >
      <>
        {aviso ? <p className={'mensaje-acceso ' + (aviso.tipo === 'ok' ? 'ok' : 'info')} id="aviso-acceso" role="status">{aviso.txt}</p> : null}
        <form id="form-entrar" noValidate onSubmit={enviar}>
          <Campo
            id="login-email" etiqueta="Correo electrónico" error={errores.email}
            hijos={(a) => <input {...a} ref={refEmail} name="email" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" autoCorrect="off" spellCheck="false" maxLength={254} value={email} onChange={(ev) => { setEmail(ev.target.value); setErrores((x) => ({ ...x, email: '' })); }} />}
          />
          <CampoClave id="login-password" etiqueta="Contraseña" valor={password} error={errores.password} alCambiar={(v) => { setPassword(v); setErrores((x) => ({ ...x, password: '' })); }} />
          <p className="aviso" id="error-general" role="alert" hidden={!general}>{general}</p>
          <button className="principal" id="entrar" type="submit" disabled={ocupado}>{ocupado ? 'Entrando…' : 'Entrar'}</button>
        </form>
      </>
    </PantallaAcceso>
  );
}
