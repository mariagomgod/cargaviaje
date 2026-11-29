import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import { api, alPerderSesion } from './api.js';
import App from './App.jsx';
import Entrar from './componentes/Entrar.jsx';
import Registro from './componentes/Registro.jsx';

const TITULO_PRINCIPAL = document.title;
const RUTAS_ACCESO = ['/entrar', '/registro'];
const rutaActual = () => location.pathname.replace(/\/+$/, '') || '/';

// Lo primero que hace la página: preguntar al servidor si hay una sesión iniciada.
//   sin sesión → solo se pueden ver /entrar y /registro (cualquier otra dirección lleva a /entrar)
//   con sesión → la pantalla principal (/entrar y /registro llevan a /)
// El servidor es quien manda: aunque alguien se saltara esta pantalla, la API contesta 401 a todo lo que no sea registrarse o entrar.
export default function Raiz() {
  const [sesion, setSesion] = useState(undefined); // undefined: comprobando · { usuario: null } · { usuario, autocompletado, enBaseDeDatos }
  const [ruta, setRuta] = useState(rutaActual);
  const [aviso, setAviso] = useState(null);        // mensaje para la pantalla de entrada: { txt, tipo, email? }
  const [fallo, setFallo] = useState('');
  const [intento, setIntento] = useState(0);
  const [saliendo, setSaliendo] = useState(false);
  const [errorSalir, setErrorSalir] = useState('');

  const ir = useCallback((destino, { reemplazar = false } = {}) => {
    if (destino !== rutaActual()) history[reemplazar ? 'replaceState' : 'pushState'](null, '', destino);
    setRuta(destino);
  }, []);
  useEffect(() => { const f = () => setRuta(rutaActual()); addEventListener('popstate', f); return () => removeEventListener('popstate', f); }, []);

  // Si en cualquier momento el servidor dice que ya no hay sesión (caducó, o se cerró en otro sitio), se vuelve a entrar.
  useEffect(() => {
    alPerderSesion(() => { setSesion({ usuario: null }); setAviso({ txt: 'Tu sesión ha terminado. Inicia sesión de nuevo.', tipo: 'info' }); });
    return () => alPerderSesion(null);
  }, []);

  useEffect(() => {
    setFallo('');
    api.sesion().then(setSesion, (e) => setFallo(e.message));
  }, [intento]);

  const dentro = !!(sesion && sesion.usuario);
  useLayoutEffect(() => {
    if (sesion === undefined) return;
    if (dentro && ruta !== '/') ir('/', { reemplazar: true });
    else if (!dentro && !RUTAS_ACCESO.includes(ruta)) ir('/entrar', { reemplazar: true });
  }, [sesion, dentro, ruta, ir]);

  const pantalla = sesion === undefined ? 'cargando' : dentro ? (ruta === '/' ? 'app' : 'redirigiendo') : ruta === '/registro' ? 'registro' : ruta === '/entrar' ? 'entrar' : 'redirigiendo';
  useEffect(() => {
    document.title = pantalla === 'entrar' ? 'Iniciar sesión · Cargaviaje' : pantalla === 'registro' ? 'Crear cuenta · Cargaviaje' : TITULO_PRINCIPAL;
    if (pantalla === 'entrar' || pantalla === 'registro') window.scrollTo(0, 0);
  }, [pantalla]);

  async function salir() {
    setSaliendo(true); setErrorSalir('');
    try {
      await api.salir();
      setSesion({ usuario: null }); setAviso({ txt: 'Has cerrado la sesión.', tipo: 'info' }); ir('/entrar', { reemplazar: true });
    } catch (e) {
      setErrorSalir('No he podido cerrar la sesión: ' + e.message);
    } finally { setSaliendo(false); }
  }

  if (fallo) {
    return (
      <main className="acceso"><div className="acceso-tarjeta">
        <h1 className="acceso-titulo">No puedo conectar</h1>
        <p className="aviso" role="alert">{fallo}</p>
        <button type="button" className="principal" id="reintentar" onClick={() => setIntento((n) => n + 1)}>Reintentar</button>
      </div></main>
    );
  }
  if (pantalla === 'cargando') return <main className="acceso"><p className="cargando" role="status">Cargando…</p></main>;
  if (pantalla === 'entrar') {
    return <Entrar aviso={aviso} irA={ir} alEntrar={(perfil) => { setAviso(null); setSesion(perfil); ir('/', { reemplazar: true }); }} />;
  }
  if (pantalla === 'registro') {
    return <Registro irA={ir} alRegistrar={(email) => { setAviso({ txt: 'Cuenta creada. Ahora inicia sesión con tu correo y tu contraseña.', tipo: 'ok', email }); ir('/entrar'); }} />;
  }
  if (pantalla === 'app') return <App key={sesion.usuario.email} perfil={sesion} alSalir={salir} saliendo={saliendo} errorSalir={errorSalir} />;
  return null;
}
