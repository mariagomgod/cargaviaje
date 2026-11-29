// Arranque: node src/server.js (o «npm start»).
// Los usuarios se guardan con el SQLite que trae Node (módulo node:sqlite), que existe desde Node 22.13.
const [mayor, menor] = process.versions.node.split('.').map(Number);
if (mayor < 22 || (mayor === 22 && menor < 13)) {
  console.error('Cargaviaje necesita Node 22.13 o más nuevo (tienes la ' + process.versions.node + '). Instala una versión más reciente desde https://nodejs.org y vuelve a arrancar.');
  process.exit(1);
}
const { cargarConfig } = await import('./config.js');
const { crearApp } = await import('./app.js');

let config;
try {
  config = cargarConfig();
} catch (e) { // por ejemplo, un MIXPANEL_TOKEN mal copiado: se dice qué pasa sin enseñar el código del programa
  console.error('No he podido arrancar: ' + e.message);
  process.exit(1);
}
let app;
try {
  app = crearApp(config);
} catch (e) {
  console.error('No he podido arrancar: ' + e.message);
  process.exit(1);
}
if (!config.claveGeoapify) console.warn('AVISO: falta GEOAPIFY_API_KEY (archivo backend/.env). Sin ella no se pueden buscar sitios ni calcular rutas.');
if (!config.claveGoogleMaps) console.warn('AVISO: falta GOOGLE_MAPS_API_KEY (archivo backend/.env). Sin ella la página no enseña el mapa.');
// La analítica dice en qué estado está sin enseñar nunca el token.
if (app.analitica.modo === 'mixpanel') console.log('Analítica: Mixpanel (región ' + config.analitica.region.toUpperCase() + ', entorno «' + config.analitica.entorno + '»). Los eventos salen de este servidor; a Mixpanel no llega ningún dato personal.');
else if (app.analitica.modo === 'consola') console.warn('Analítica: modo consola (ANALITICA_CONSOLA=1): los eventos se escriben aquí y NO se mandan a ningún sitio.');
if (config.analitica.preguntaYa && app.analitica.activa) console.warn('AVISO: ANALITICA_PREGUNTA_YA=1 (modo de prueba): la pregunta «¿El cargador estaba disponible…?» sale en cuanto eliges un cargador y sus respuestas llevan modo_prueba=true. Úsalo solo con un proyecto de pruebas de Mixpanel.');
if (app.analitica.modo === 'apagada') console.log('Analítica: apagada (no hay MIXPANEL_TOKEN en backend/.env). La app funciona igual; mira ANALITICA.md para encenderla.');
app.servidor.listen(config.puerto, config.host, () => {
  console.log('Cargaviaje en http://' + (config.host === '0.0.0.0' ? 'localhost' : config.host) + ':' + config.puerto + ' · ' + app.cargadores.lista.length + ' instalaciones de carga (' + app.cargadores.fuente + ')');
});
// Al apagar: se cierra el servidor y se mandan a Mixpanel los eventos que estaban esperando.
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => app.servidor.close(() => app.analitica.cerrar().finally(() => process.exit(0))));
