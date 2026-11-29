# Cargaviaje

Planificador de viajes largos en coche eléctrico por España. Pones el origen, el destino y los datos de tu coche, y te propone dónde parar a cargar (con cargadores reales del listado público de MITECO), el tiempo que hará en cada parada y un enlace para llevar el viaje a Google Maps.

Esta versión separa el programa en dos partes:

| Parte | Carpeta | Qué hace |
|---|---|---|
| **Servidor** (Node) | `backend/` | Guarda las claves, tiene el listado de cargadores, habla con Geoapify y con Open-Meteo, y decide las paradas. |
| **Página** (React) | `frontend/` | Solo enseña la información y sabe a qué dirección del servidor llamar. No lleva claves ni datos. |

El servidor también entrega la página ya construida, así que se abre todo desde una sola dirección (`http://localhost:3000`).

La versión 25 añade **métricas de producto con Mixpanel** (HEART + Métrica Estrella): ver `ANALITICA.md`. Está apagada hasta que pongas un token.

La versión 26 añade al registro la **autonomía** y el **enchufe** del coche (apartados 5 y 6): se guardan en el perfil y la pantalla principal los enseña ya rellenos.

**Para usar la app hay que crear una cuenta** (nombre, apellidos, correo, contraseña y los datos de tu coche) e iniciar sesión. Los usuarios, las contraseñas (cifradas) y la base de datos de vehículos se guardan en un archivo del servidor (`backend/data/cargaviaje.db`). Ver el apartado 5.

---

## 1. Lo que necesitas

- **Node 22.13 o más nuevo** (`node --version` lo dice). Hace falta porque las cuentas se guardan con el SQLite que ya trae Node (`node:sqlite`); con una versión anterior el servidor avisa y no arranca.
- Una clave de **Geoapify** (gratis): <https://www.geoapify.com/>. Sirve para buscar sitios y calcular la ruta.
- Una clave de **Google Maps** (con la API «Maps JavaScript API» activada y la facturación puesta): <https://console.cloud.google.com/>. Sirve solo para dibujar el mapa.

Open-Meteo (el tiempo) no necesita clave.

## 2. Ponerlo en marcha

```bash
# 1) Construir la página (una vez, y cada vez que cambies algo de frontend/src).
#    Si has recibido esto en un .zip, la página ya viene construida (frontend/dist): puedes saltarte este paso.
cd frontend
npm install
npm run build

# 2) Poner las claves
cd ../backend
cp .env.example .env
#   abre backend/.env con un editor y escribe tus dos claves

# 3) Arrancar el servidor
npm start
```

Abre <http://localhost:3000>. La primera vez te llevará a **Crear cuenta**; después de registrarte, inicia sesión y ya estás en el planificador.

Mientras programas la página puedes usar `npm run dev` dentro de `frontend/`: reconstruye al guardar cada archivo (después recarga el navegador). En `backend/`, `npm run dev` reinicia el servidor al guardar.

## 3. Las claves (`backend/.env`)

El archivo `.env` es el **único sitio** donde viven las claves. **No lo subas a GitHub ni lo mandes a nadie** (el `.gitignore` ya lo deja fuera).

| Variable | Para qué | Por defecto |
|---|---|---|
| `GEOAPIFY_API_KEY` | Buscar sitios, sugerencias y rutas. **Nunca sale del servidor.** | — (obligatoria) |
| `GOOGLE_MAPS_API_KEY` | Dibujar el mapa. | — (sin ella no sale el mapa, pero todo lo demás funciona) |
| `PORT` | Puerto del servidor. | `3000` |
| `HOST` | Dirección donde escucha. `127.0.0.1` = solo tu ordenador; `0.0.0.0` = también otros equipos. | `127.0.0.1` |
| `TRUST_PROXY` | Pon `1` si hay un proxy delante (nginx, Vercel…): así el límite por visitante usa su IP real. | `0` |
| `LIMITE_PETICIONES_MIN` | Peticiones por minuto y por visitante antes de decir «espera un poco». | `120` |
| `CACHE_RUTAS_MIN`, `CACHE_RUTAS_MAX` | Cuánto tiempo (minutos) y cuántas rutas se recuerdan para no volver a gastar créditos de Geoapify. | `30`, `200` |
| `ESPERA_MS` | Cuánto espera el servidor a Geoapify u Open-Meteo antes de rendirse. | `20000` |
| `CARGADORES_PATH` | Otro listado de cargadores. | `data/cargadores.json` |
| `FRONTEND_DIST` | Otra carpeta con la página construida. | `../frontend/dist` |
| `CORS_ORIGIN` | Solo si sirves la página desde otra dirección distinta a la del servidor. | vacío |
| `LOG` | `0` para que no escriba una línea por petición. | encendido |
| `DB_PATH` | Dónde se guardan usuarios y sesiones (un archivo SQLite que se crea solo). `:memory:` = no guardar nada (pruebas). | `data/cargaviaje.db` |
| `VEHICULOS_CSV` | CSV de vehículos. Si cambias el archivo, se vuelve a cargar solo al arrancar. | `data/vehiculos.csv` |
| `COOKIE_SECURE` | `1` = la cookie de sesión solo viaja por https; `0` = también por http; vacío = automático (solo con https). **Al publicarlo en internet pon `1` y usa https.** | automático |
| `SESION_DIAS` | Días que se mantiene iniciada la sesión (se renueva mientras la usas). | `30` |
| `LOGIN_FALLOS_CUENTA`, `LOGIN_FALLOS_IP`, `LOGIN_VENTANA_MIN` | Contraseñas falladas por correo / por conexión antes de bloquear un rato, y cuántos minutos dura el bloqueo. | `5`, `20`, `15` |
| `REGISTROS_HORA_IP` | Cuentas que se pueden crear por hora desde una misma conexión. | `10` |
| `MIXPANEL_TOKEN` | Enciende las métricas de producto. Es el *Project Token* de Mixpanel. **No sale nunca del servidor.** | — (apagadas) |
| `MIXPANEL_REGION` | `eu`, `us` o `in`: la región elegida al crear el proyecto en Mixpanel. | `eu` |
| `ANALITICA_ENTORNO` | Texto que se anota en cada evento (`local`, `pruebas`, `demo`…). | `local` |
| `ANALITICA_CONSOLA` | `1` = sin cuenta de Mixpanel: escribe los eventos en la consola y no los manda a ningún sitio. | apagado |
| `ANALITICA_PREGUNTA_YA` | `1` = **solo para probar**: la pregunta de disponibilidad sale nada más elegir cargador y sus respuestas llevan `modo_prueba`. | apagado |

### Lo que tienes que saber de la clave de Google Maps

Google Maps se dibuja **en el navegador**, así que su clave tiene que llegar al navegador (el servidor se la da a la página por `/api/config`). No hay forma de evitarlo. Por eso, en Google Cloud:

1. **Restringe la clave por sitio web** (HTTP referrers) a la dirección donde publiques la app.
2. **Restringe la clave a «Maps JavaScript API»**.
3. **Pon una cuota diaria** (por ejemplo, unas 300 cargas de mapa al día) para que nadie te pueda gastar dinero si la clave se copia.

La clave de Geoapify, en cambio, **no llega nunca al navegador**: todas las llamadas a Geoapify las hace el servidor.

## 4. Qué ofrece el servidor

| Dirección | Qué hace |
|---|---|
| `GET /api/salud` | Responde si el servidor está vivo. *(pública)* |
| `POST /api/registro` | Crea una cuenta (nombre, apellidos, correo, contraseña, marca, modelo, **autonomía en km**, año). El enchufe lo calcula el servidor con la base de datos de vehículos (si la página lo mandara, se ignora). No inicia sesión. *(pública)* |
| `POST /api/sesion` | Inicia sesión con correo y contraseña; pone la cookie de sesión y devuelve el perfil y lo que se autocompleta. *(pública)* |
| `GET /api/sesion` | Dice si hay sesión iniciada: `{usuario: null}` o el perfil. *(pública)* |
| `DELETE /api/sesion` | Cierra la sesión. *(pública)* |
| `GET /api/vehiculos/marcas` | Las marcas de la base de datos de vehículos. *(pública: hace falta para registrarse)* |
| `GET /api/vehiculos/modelos?marca=` | Los modelos de esa marca, con tipo, enchufes y años. Una marca que no está no da error: `enBaseDeDatos: false`. *(pública)* |
| `GET /api/vehiculos/coincidencia?marca=&modelo=&anio=` | Si ese coche está en la base de datos y qué se rellenaría solo. *(pública)* |
| `GET /api/config` | Da a la página lo que necesita para arrancar: clave del mapa, origen de los datos de cargadores, límites y opciones (enchufes, potencias). |
| `POST /api/eventos` | La página avisa de algo que ha pasado (búsqueda, ruta, cargador elegido). Solo vale lo que está en el plan de seguimiento: cualquier otro evento o propiedad se rechaza. Con la analítica apagada no hace nada. |
| `POST /api/valoraciones` · `GET /api/valoraciones/pendiente` · `POST /api/valoraciones/respuesta` | La pregunta «¿El cargador estaba disponible cuando llegaste?»: se apunta, se consulta si toca y se contesta (guardada en el servidor, así sale en cualquier dispositivo). |
| `GET /api/lugares?texto=` | Sugerencias de sitios mientras se escribe (ciudades primero). |
| `POST /api/viajes` | Calcula el viaje: busca origen y destino, pide la ruta, y devuelve los cargadores cercanos, las paradas propuestas, las alternativas, el aviso si queda fuera de España y el enlace de Google Maps. |
| `POST /api/tiempo` | Temperatura y probabilidad de lluvia en cada parada, a la hora a la que se llegará. |
| `POST /api/desvios` | Cuánto se desvía el viaje (km y minutos) por pasar por una parada. |

**Todo lo que no está marcado como pública exige sesión iniciada** y, sin ella, contesta `401` (también `/api/config`, que lleva la clave del mapa). Es el servidor quien lo comprueba: no depende de que la página se comporte bien.

Los errores siempre tienen la misma forma: `{"error": {"mensaje": "…", "campo": "destino", "codigo": "…"}}`. Si el error es de un campo (origen, destino, autonomía…), la página lo enseña justo debajo de ese campo.

El servidor limita las peticiones por visitante, recuerda las rutas ya calculadas y no deja pasar datos raros (autonomías fuera de rango, coordenadas fuera de España/Portugal/Gibraltar, etc.).

## 5. Cuentas, sesiones y seguridad

- **Registro**: nombre, apellidos, correo, contraseña (mínimo 8 caracteres), marca, modelo, **autonomía** (obligatoria, de 30 a 1.000 km) y año del coche. El **enchufe** aparece justo al lado de la autonomía, **sin poder editarse**: sale de la base de datos de vehículos según la marca y el modelo (si el modelo cambió de enchufe entre generaciones, como el Renault Zoe, decide el año; si el coche no está en la base de datos, queda vacío y se elige al planificar). Tras registrarte vas al inicio de sesión (no entras solo).
- **Contraseñas**: nunca se guardan; se guarda una huella hecha con **scrypt** (viene con Node) y una sal distinta para cada persona. Entrar con un correo que no existe tarda lo mismo que con uno que sí, y el mensaje de error es el mismo («El correo o la contraseña no son correctos»).
- **Sesión**: una cookie `cv_sesion` que la página no puede leer (`HttpOnly`) y que no viaja desde otras webs (`SameSite=Lax`). En la base de datos solo se guarda la huella de la cookie. Dura 30 días y se renueva mientras la usas; al cerrar sesión se borra.
- **Intentos**: 5 contraseñas falladas bloquean esa cuenta 15 minutos (20 por conexión), y hay un máximo de cuentas creadas por hora desde una misma conexión.
- **Bloqueo**: como el bloqueo es por correo, alguien que conozca tu correo podría bloquear tu cuenta unos minutos probando contraseñas. Es el precio de frenar a quien las adivina; se puede subir `LOGIN_FALLOS_CUENTA`.
- **Otras webs**: una petición que cambia algo (POST/DELETE) con un `Origin` que no sea el de la propia página se rechaza, y los POST tienen que ser JSON.
- **Perfil**: nombre, correo y coche (marca, modelo, año, autonomía y enchufe) se recuperan al iniciar sesión desde cualquier navegador. Las cuentas creadas antes de la versión 26 no tienen autonomía ni enchufe guardados: su pantalla principal funciona como antes (el enchufe sale de la base de datos si el coche está y la autonomía la pone la persona). El último viaje y el modo accesible siguen guardándose **solo en el navegador** (y el viaje es de cada persona: otra cuenta en el mismo navegador no lo ve).
- **Copia de seguridad**: es el archivo `backend/data/cargaviaje.db` (más `-wal` y `-shm` si el servidor está encendido). Para copiarlo con seguridad, para el servidor antes. No lo subas a GitHub (el `.gitignore` ya lo excluye): tiene correos y huellas de contraseñas.

**Lo que NO hay (todavía)**: recuperar una contraseña olvidada, verificar el correo, cambiar los datos del perfil desde la pantalla, borrar la cuenta. Sin enviar correos no se puede hacer una recuperación segura de contraseña; si alguien la olvida, hoy hay que borrarlo a mano de la base de datos.

## 6. Los vehículos (CSV → base de datos)

`backend/data/vehiculos.csv` (el Top 30 de marcas de vehículos eléctricos e híbridos enchufables en España) se carga en la base de datos al arrancar: **30 marcas, 155 modelos, 160 filas** (marca → modelo → generación con su periodo, tipo, conectores y potencias). Si cambias el CSV, se vuelve a cargar solo; `npm run importar-vehiculos -- ruta/al.csv` sirve para probar un CSV nuevo y ver sus avisos.

**La base de datos ayuda, nunca limita.** En el registro, la marca y el modelo se eligen de desplegables (los modelos son solo los de la marca elegida), pero siempre hay «Mi marca / mi modelo no está en la lista…» para escribirlos a mano, y si la lista no carga se escriben directamente. Registrarse nunca depende de que el coche esté en la base de datos.

**Pantalla principal al entrar**: se enseñan ya rellenos «Marca del vehículo» y «Año del vehículo» (del perfil, solo lectura: cambiarlos queda para cuando se pueda editar el perfil), «Modelo del vehículo» (solo el modelo, editable), «Autonomía de tu coche» (la del perfil, editable) y «Enchufe de tu coche» (el de la base de datos o, si no está, el guardado en el perfil; editable como siempre). Cambiar la autonomía o el enchufe para un viaje **no cambia el perfil**, y al recargar la página vuelven a lo del perfil. Para cuentas sin autonomía en el perfil, y si el CSV la trae, «Autonomía de tu coche» se rellena con la del CSV. Reglas:
- Un dato solo se rellena si **todas** las generaciones que coinciden dicen lo mismo, y **nunca se inventa** nada: lo que el CSV no trae se deja como estaba (lo último que escribiste, o el valor de siempre) para que lo pongas tú.
- Si el coche no está (o no está ese año): «Modelo del vehículo» se propone con lo que escribiste al registrarte (se puede cambiar) y autonomía y enchufe funcionan **exactamente como antes**, sin restricciones nuevas.
- Lo que escribes a mano y no tiene equivalente en la base de datos no se pisa nunca. Lo que sí tiene equivalente (por ejemplo, el enchufe) se rellena otra vez al entrar.
- Conectores: `CCS2` → CCS, `CHADEMO` → CHAdeMO; si no hay conector rápido y el de corriente alterna es `TYPE2` → Tipo 2.

**Cosas del CSV que conviene saber** (no se han «arreglado»: se han leído tal cual):
1. **No trae autonomía** (solo conectores y potencias). Por eso la autonomía no sale del CSV: la escribe la persona al registrarse (versión 26) y se guarda en su perfil. Está preparado: si añades una columna `autonomia_km` al final del CSV con números enteros, se usará para las cuentas que no tengan autonomía en el perfil.
2. **La cabecera no coincide con el orden de los datos** (la cabecera dice `prioridad_marca;marca;modelo;…` pero las filas son `marca;modelo;periodo;tipo;…;prioridad;notas`). El servidor lo detecta, avisa en el arranque y lee las columnas por la posición de los datos.
3. Un modelo de Toyota aparece como «Karoq» (que es un modelo de Škoda); el propio CSV lo marca con «Revisar denominación: bZ4X/Urban Cruiser». Está tal cual en la base de datos.
4. Algunas notas dicen «Validar versión» o «Revisar»: la pantalla las enseña como aviso para que compruebes que los datos son los de tu versión.

## 7. Los cargadores (MITECO)

`backend/data/cargadores.json` sale del listado público de puntos de recarga del Ministerio para la Transición Ecológica (MITECO). Para actualizarlo, descarga el CSV nuevo y ejecuta:

```bash
cd backend
npm run importar -- ruta/al/archivo.csv
```

Se quedan los conectores Tipo 2, CCS y CHAdeMO, agrupados por instalación. El servidor lee el listado una vez al arrancar: reinícialo después de importar.

## 8. Las pruebas

```bash
cd backend
npm test
```

Son **106 pruebas** sobre todas las direcciones de `/api`, con **Geoapify y Open-Meteo simulados** (no gastan créditos ni necesitan internet): la validación de lo que llega, las paradas y la batería de salida, los avisos (Portugal, Ceuta y Melilla, barcos), los errores de los servicios (límite, clave, caída, lentitud), el límite de peticiones, el recuerdo de rutas y que la clave de Geoapify nunca aparezca en una respuesta. 30 de ellas (`test/usuarios.test.js`) son de registro, inicio de sesión, contraseñas, sesiones, bloqueos, protección contra otras webs, que los datos duran al reiniciar el servidor y la base de datos de vehículos, la autonomía obligatoria, el enchufe sacado de la base de datos y la migración de una base de datos de la versión 25.

Otras 31 de ellas (`test/analitica.test.js`) son de la analítica, con **un Mixpanel de mentira** que no sale a internet: qué eventos salen y con qué propiedades, que no llega ningún dato personal ni el token a ningún sitio, que la analítica apagada no hace nada, que un fallo de Mixpanel no rompe la app, la pregunta de disponibilidad y que una base de datos de la versión 23 sigue funcionando.

Para probar la página entera en un navegador con los servicios simulados hay un servidor de pruebas: `node backend/test/ayudas/servidor-e2e.js` (imprime los puertos que usa; con `--mixpanel` enciende la analítica apuntando a un Mixpanel de mentira).

## 9. Cosas que conviene saber

- **No se ha probado con los servicios reales** de Geoapify, Open-Meteo ni Google Maps desde el entorno donde se programó: todas las pruebas usan servicios simulados. Haz primero un viaje de comprobación con tus claves.
- Los datos de cargadores son una **foto del listado público**: pueden estar desactualizados o tener errores. La app no sabe si un cargador está libre o averiado.
- Los créditos de Geoapify se gastan con cada sugerencia, cada búsqueda y cada ruta. Las rutas repetidas se recuerdan 30 minutos y las sugerencias 10 minutos (mientras el servidor siga encendido).
- El último viaje, el modo accesible y si «Colores del mapa» está abierto o cerrado se quedan **solo en tu navegador**. El servidor guarda las cuentas (ver el apartado 5).
- Al refrescar la página con una ruta en pantalla, la ruta **vuelve sola**: el navegador solo guarda los sitios, el coche y las paradas que elegiste (no la ruta dibujada) y la app vuelve a pedírsela al servidor, que la tiene guardada 30 minutos (si ya pasaron, se vuelve a pedir a Geoapify y gasta un crédito). No cuenta como una búsqueda nueva en la analítica.
- Al publicarlo en internet: usa **https** y pon `COOKIE_SECURE=1` (y `TRUST_PROXY=1` si hay un proxy delante). Sin https, la cookie de sesión y las contraseñas viajarían sin proteger.
- **Analítica**: los eventos salen del servidor, nunca del navegador, y a Mixpanel no llega ningún dato personal (ni nombre, ni correo, ni lo que escribes en origen y destino): la persona es un código al azar. Qué se mide, cómo conectarlo y cómo montar el panel: `ANALITICA.md`. **No está probado contra el Mixpanel real**, solo contra uno simulado.
- El servidor no usa librerías externas (solo Node, incluido su SQLite). La página usa React y se construye con esbuild.

## 10. Estructura

```
backend/
  src/
    server.js            arranque
    app.js               junta todo
    config.js            lee el .env
    rutas/api.js         las direcciones de /api del viaje
    rutas/acceso.js      registro, sesión y consulta de vehículos
    dominio/             reglas: paradas, textos, validación, zonas sin carretera, enlace de Google Maps, validación de cuentas
    rutas/analitica.js   los avisos de la página, la pregunta de disponibilidad y los eventos de registro y sesión
    servicios/           Geoapify, Open-Meteo, cargadores, recuerdo de rutas; base de datos, contraseñas, sesiones, usuarios y vehículos;
                         analitica.js (el plan de seguimiento y el envío a Mixpanel), analiticaUsuarios.js, valoraciones.js
    http/                páginas estáticas, límites de peticiones y de accesos, cookies
  data/cargadores.json   listado de MITECO
  data/vehiculos.csv     CSV de vehículos
  data/cargaviaje.db     usuarios y sesiones (se crea solo; no se sube a GitHub)
  scripts/               importadores (cargadores y vehículos)
  test/                  pruebas
frontend/
  index.html
  build.mjs              construye dist/
  src/
    Raiz.jsx             sesión y pantallas: entrar, registro o la aplicación
    App.jsx              el estado y los flujos del viaje
    componentes/         formulario, calendario, paradas, listado, compartir, entrar, registro, la pregunta de disponibilidad…
    analitica.js         avisa al servidor de lo que pasa (sin esperar y sin poder romper nada)
    mapa/                el mapa de Google
    api.js               cómo se llama al servidor
    estilos.css          el sistema de diseño
```
