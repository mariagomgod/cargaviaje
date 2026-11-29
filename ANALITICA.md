# Métricas de producto con Mixpanel (versión 25)

Esta guía es para ti. Explica **qué mide Cargaviaje**, **qué tienes que hacer tú en Mixpanel** (paso a paso) y **cómo montar el panel** con los seis bloques: Métrica Estrella, Engagement, Task Success, Retention, Happiness y Adoption.

## 1. Qué hace, en pocas palabras

- La app avisa a Mixpanel de lo que pasa (un **evento** = un aviso de que ha pasado algo: «alguien ha buscado una ruta»).
- Los avisos **salen siempre del servidor**, nunca del navegador. La página solo le cuenta al servidor lo que ha pasado, y el servidor decide qué manda. Por eso no hay clave de Mixpanel en la página, no hay *cookies* nuevas y no se pierden datos por los bloqueadores de anuncios.
- **A Mixpanel no llega ningún dato personal**: ni nombre, ni apellidos, ni correo, ni contraseña, ni lo que escribes en origen y destino, ni el modelo que escribes. La persona es un **código al azar** (no se puede deducir de su correo ni de su número de usuario). Está comprobado con pruebas.
- Si **no** pones `MIXPANEL_TOKEN`, la analítica está apagada y la app funciona igual que antes.
- No he tocado el registro (sigue en un solo paso) ni el cálculo de rutas.

## 2. Lo que tienes que hacer tú en Mixpanel

### Paso 1. Crear tu cuenta y un proyecto de **pruebas**
1. Entra en <https://mixpanel.com> y crea tu cuenta.
2. Crea un proyecto llamado, por ejemplo, **Cargaviaje pruebas**. Si ya tienes cuenta: *Organization Settings → Projects → Create Project*.
3. Al crearlo te pide dónde se guardan los datos: **UE (EU)** o **EE. UU. (US)**. **Esto no se puede cambiar después.** Si eliges UE, entras por <https://eu.mixpanel.com>. Apunta lo que elijas: tiene que coincidir con `MIXPANEL_REGION` en el paso 3.

> Por qué un proyecto de pruebas: así tus pruebas no se mezclan con los datos buenos de la demo. La documentación de Mixpanel recomienda tener uno separado. Más adelante creas otro, **Cargaviaje**, y solo cambias el token.

### Paso 2. Copiar el token del proyecto
En Mixpanel: la rueda de **Settings** → **Project settings** → apartado **Access Keys** → **Project Token**.

- El token es una cadena de letras y números. Es lo único que necesita la app.
- **No me lo mandes a mí ni lo pegues en ningún chat, documento o captura.** Solo va en el archivo `backend/.env` de tu ordenador (ese archivo no se sube a GitHub).

### Paso 3. Ponerlo en `backend/.env`
Abre `backend/.env` con un editor de texto y añade (sin comillas ni espacios):

```
MIXPANEL_TOKEN=pega_aqui_tu_token
MIXPANEL_REGION=eu
```

`eu` si elegiste UE, `us` si elegiste EE. UU. (hay también `in` para India). Si pones mal el token o la región, el servidor te lo dice al arrancar.

Opcional, solo para probar: `ANALITICA_ENTORNO=pruebas` (queda anotado en cada evento) y `ANALITICA_PREGUNTA_YA=1` (ver el paso 5).

### Paso 4. Arrancar y comprobar que llegan los eventos
1. `cd backend` y `npm start`. En la consola debe salir: `Analítica: Mixpanel (región EU, entorno «…»)`.
2. Abre la app y haz esto, una vez cada cosa (así Mixpanel conoce todos los eventos antes de montar los informes):
   - Crea una cuenta nueva e inicia sesión → `user_registered`, `user_logged_in`.
   - Planifica un viaje (por ejemplo Madrid → Valencia con autonomía 300) → `route_search_started`, `route_planned`.
   - Escribe un origen que no existe («Zzzzz») y pulsa Planificar → `route_search_no_results`.
   - En un viaje con paradas, abre «Otras opciones en este tramo» y pulsa «Usar esta parada» (o «Abrir en Google Maps») → `charger_selected`.
   - La pregunta «¿El cargador estaba disponible cuando llegaste?» → `charger_availability_feedback`. Ver el paso 5.
3. En Mixpanel mira **Data → Events** (antes se llamaba *Live View*): los eventos aparecen en unos segundos. Si pulsas el modo JSON de un evento ves exactamente lo que se ha mandado: comprueba que no hay nombre ni correo.

**Si no aparece nada** pasado un minuto: (a) ¿el token está copiado entero?, (b) ¿la región es la del proyecto?, (c) ¿en la consola del servidor sale el aviso «No he podido mandar eventos a Mixpanel»? Mixpanel no confirma si el token o la región son correctos: si no lo son, simplemente no verás los eventos. Es lo que **no he podido comprobar desde aquí**.

### Paso 5. Ver la pregunta de disponibilidad sin esperar horas
La pregunta sale **una hora después de la llegada prevista** del viaje (salida + duración de la ruta), en cualquier dispositivo donde abras la app con tu cuenta. Para probarla hoy:

1. Pon `ANALITICA_PREGUNTA_YA=1` en `backend/.env` **solo en el proyecto de pruebas** y reinicia el servidor.
2. Planifica un viaje con paradas, elige un cargador y **recarga la página**: sale la tarjeta. Contesta «Sí» o «No».
3. Las respuestas de este modo llevan `modo_prueba = true`, para no confundirlas con respuestas reales. **Quita esa línea antes de la demo.**

Las respuestas «No hice el viaje» y «Ahora no» **no** cuentan como respuesta (la primera cierra la pregunta; la segunda solo la oculta hasta la próxima visita).

### Paso 6. Montar el panel (Board)
En Mixpanel los paneles se llaman **Boards**. Documentación oficial: <https://docs.mixpanel.com/docs/boards>.

1. Menú **Boards** → **+ New Board** → ponle nombre: *Cargaviaje · métricas*.
2. Para cada informe de abajo: dentro del Board pulsa **Add** → crea un informe nuevo (Insights, Funnels o Retention) → configúralo → guárdalo en el Board.
3. Para separar los bloques puedes añadir una **tarjeta de texto** con el nombre de cada bloque (pasa el ratón por una fila y pulsa **+**).

Todos los informes usan **solo eventos reales**: no hay datos de ejemplo ni números escritos a mano.

## 3. Los informes, bloque a bloque

Vocabulario de Mixpanel: **Insights** cuenta eventos o personas; **Funnels** (embudo) mide cuántos pasan de un paso al siguiente; **Retention** mide quién vuelve. «Por semana» = en el informe, agrupa por **Week**.

### Bloque 1 · Métrica Estrella (North Star)
> **Rutas planificadas por semana en las que la persona elige al menos un punto de recarga.**

«Elegir un punto de recarga» = cambiar una parada («Usar esta parada» o desde el mapa) **o** llevarse la ruta (Abrir en Google Maps o Compartir; si el menú de compartir del dispositivo falla y la app copia el enlace, cuenta como `copiar_enlace`). Que la app proponga paradas ella sola **no** cuenta.

| Informe | Cómo montarlo |
|---|---|
| **NSM · Rutas con cargador elegido por semana** | **Insights** → evento `charger_selected` → medida **Aggregate Property** → propiedad `route_id` → **Distinct count**. Gráfico de línea, agrupado por semana. |

Se cuentan **rutas distintas**, no clics: si en una ruta cambias dos paradas y la compartes, cuenta una vez.

### Bloque 2 · Engagement
| Informe | Cómo montarlo |
|---|---|
| Rutas planificadas por semana | **Insights** → `route_planned` → **Total Events**, por semana. |
| Usuarios activos por semana (WAU) | **Insights** → `route_search_started` → **Weekly Active Users (WAU)**. |
| Media de rutas por persona | **Insights** → `route_planned` → **Frequency per User** → **Average**, por semana. |
| Frecuencia de uso | **Insights** → `route_planned` → **Frequency per User** → **Distribution** (cuántas personas han planificado 1, 2, 3… rutas). |

### Bloque 3 · Task Success (¿consiguen lo que querían?)
Estos informes son **Funnels** con **Holding property constant → `search_id`** (en *Advanced*) y contando **Totals**. Así cada búsqueda cuenta como un intento, aunque la haga la misma persona varias veces.

| Informe | Cómo montarlo |
|---|---|
| % de búsquedas que acaban con al menos un cargador elegido, y % de búsquedas que llegan a ruta | **Funnels** → pasos: `route_search_started` → `route_planned` → `charger_selected`. Mantener constante `search_id`. Counting: **Totals**. Ventana de conversión: **1 día**. El paso 2 es «% que llegan a ruta»; el paso 3 es «% que acaban con cargador elegido». |
| % de búsquedas sin resultados | **Funnels** → `route_search_started` → `route_search_no_results`. Mantener constante `search_id`. Counting: **Totals**. Ventana: **1 día**. La conversión es el % de búsquedas que no dieron resultado. |

«Sin resultados» = el sitio no existe, no hay carretera, es el mismo sitio, hace falta barco, o queda fuera de España/Portugal/Gibraltar. Los **fallos técnicos** (sin conexión, Geoapify caído) van aparte, en `route_search_error`, para que no se mezclen.

### Bloque 4 · Retention (¿vuelven?)
| Informe | Cómo montarlo |
|---|---|
| **% de personas que planifican otra ruta en los 90 días siguientes a la primera** | **Funnels** → paso 1: `route_planned` con filtro `es_primera_ruta = true` → paso 2: `route_planned` con filtro `es_primera_ruta = false`. Counting: **Uniques**. Ventana de conversión: **90 días**. (La documentación de Mixpanel dice que el mismo evento puede ir en el paso 1 y el 2 para medir si alguien lo repite.) |
| Tiempo hasta volver | **Insights** → `route_planned` con filtro `ruta_numero = 2` → **Aggregate Property** → `dias_desde_ruta_anterior` → **Median**. |
| Cohortes semanales | **Retention** → evento inicial `route_planned` con `es_primera_ruta = true`; evento de vuelta `route_planned` con `es_primera_ruta = false`; intervalo **Week**. |

### Bloque 5 · Happiness
La pregunta «¿El cargador estaba disponible cuando llegaste?» sale después del viaje, es de un toque y se puede ignorar. Cada respuesta lleva `disponible_pct` (100 si «Sí», 0 si «No») y `no_disponible_pct` (al revés): así Mixpanel da el porcentaje directamente con una **media**, sin fórmulas.

| Informe | Cómo montarlo |
|---|---|
| % que dice Sí y % que dice No, por semana | **Insights** → `charger_availability_feedback` → **Aggregate Property** → `disponible_pct` → **Average**. Añade el mismo evento otra vez con `no_disponible_pct` → **Average**. Línea, por semana. |
| Número de respuestas y reparto Sí/No | **Insights** → `charger_availability_feedback` → **Total Events**, desglose (**Breakdown**) por `respuesta`, columnas apiladas, por semana. La altura total es el número de respuestas. |

### Bloque 6 · Adoption (¿se enganchan al empezar?)
| Informe | Cómo montarlo |
|---|---|
| Usuarios nuevos registrados por semana | **Insights** → `user_registered` → **Unique Users**, por semana. |
| % de registrados que hacen su primera búsqueda | **Funnels** → `user_registered` → `route_search_started`. Counting: **Uniques**. Ventana: **30 días**. |
| % de registrados que planifican su primera ruta eligiendo un cargador | **Funnels** → `user_registered` → `route_planned` (filtro `es_primera_ruta = true`) → `charger_selected` (filtro `es_primera_ruta = true`). Counting: **Uniques**. Ventana: **30 días**. |

## 4. Los eventos

| Evento | Cuándo sale | Lo manda | Propiedades principales |
|---|---|---|---|
| `user_registered` | Al crear la cuenta (sigue siendo un solo paso). | Servidor | `vehiculo_en_lista`, `vehiculo_marca` (solo si es una marca de la lista; si no, «otra») |
| `user_logged_in` | Al iniciar sesión. | Servidor | `dias_desde_registro` |
| `route_search_started` | Al pulsar «Planificar viaje» con el formulario correcto. | Página | `search_id`, `autonomia_km`, `bateria_inicial_pct`, `enchufe`, `potencia_minima_kw`, `origen_de_lista`, `destino_de_lista` |
| `route_search_no_results` | La búsqueda no da ruta por motivos «normales». | Página | `search_id`, `motivo` |
| `route_search_error` *(extra)* | La búsqueda falla por un problema técnico. | Página | `search_id`, `motivo` |
| `route_planned` | La ruta se ha calculado y se enseña (una vez por búsqueda; recalcular no cuenta). | Página + servidor | `search_id`, `route_id`, `distancia_km`, `duracion_min`, `paradas_propuestas`, `plan_completo`, `cargadores_cercanos`, `tiempo_calculo_s`, y del servidor: `ruta_numero`, `es_primera_ruta`, `dias_desde_ruta_anterior` |
| `charger_selected` | Cambiar una parada o llevarse la ruta con paradas. Cada elección distinta, una vez. | Página + servidor | `search_id`, `route_id`, `via`, `numero_parada`, y del servidor: `charger_id`, `numero_cargadores_seleccionados`, `charger_operador`, `charger_provincia`, `charger_potencia_max_kw`, `es_primera_ruta` |
| `charger_availability_feedback` | La persona contesta «Sí» o «No» a la pregunta. | Servidor | `route_id`, `search_id`, `charger_id`, `respuesta`, `disponible_pct`, `no_disponible_pct`, `horas_desde_llegada_prevista` |

**En todos los eventos:** `distinct_id` y `$user_id` (el código al azar de la persona), `time` (milisegundos), `$insert_id` (evita contarlos dos veces), `entorno`, `app_version` (26; los eventos anteriores a la versión 26 llevan 25) y `origen_evento` («servidor» o «pagina»).

Dónde está cada cosa de la que pedías:

| Pediste | Propiedad |
|---|---|
| Identificador de usuario | `distinct_id` / `$user_id` |
| Fecha y hora | `time` |
| Identificador de búsqueda | `search_id` |
| Identificador de ruta | `route_id` |
| Resultado de la búsqueda | el propio evento (`route_planned` o `route_search_no_results`) y `motivo`, `plan_completo` |
| Número de cargadores seleccionados | `numero_cargadores_seleccionados` |
| Identificador del cargador | `charger_id` (no cambia aunque se actualice el listado de MITECO, mientras el cargador siga con el mismo nombre, operador y coordenadas) |
| Respuesta de disponibilidad | `respuesta` |

## 5. Lo que no he podido comprobar y otros límites

1. **Las pruebas automáticas usan un Mixpanel de mentira** (31 pruebas del servidor y 57 con navegador, solo de la analítica). Contra el Mixpanel de verdad hay una comprobación a mano: ver el punto 10 (revisión del 18-nov-2026). Mixpanel no permite comprobar por API que un token es correcto; la forma de verlo es mirar **Data → Events**.
2. **La retención a 90 días no se puede ver entera antes de la demo**: para saber si alguien vuelve a los 90 días hay que esperar 90 días. Los informes funcionan igual y se llenan según llega la gente; lo que enseñes en la demo será lo que haya pasado hasta ese día.
3. **«Happiness» solo tiene datos si hay personas que han hecho viajes y contestan.** No hay respuestas inventadas. Con `ANALITICA_PREGUNTA_YA=1` puedes ver la tarjeta y montar el informe en el proyecto de pruebas, pero esas respuestas no son reales.
4. **Las cuentas anteriores a esta versión no tienen `user_registered`**: Adoption solo cuenta registros nuevos.
5. **No he usado fórmulas** a propósito: en el plan gratuito, Mixpanel permite crearlas pero no guardarlas para reutilizarlas (según su página de precios). Por eso los porcentajes salen de embudos y de medias.
6. **El Board ya está creado en tu Mixpanel** (15-nov-2026), con el conector de Mixpanel para Claude: «Cargaviaje — HEART y North Star», con 14 informes en 7 filas. Lo comprobé leyéndolo de vuelta. Para que funcionara hubo que usar el conector de la región de Europa (`https://mcp-eu.mixpanel.com/mcp`), porque tu proyecto está en `eu.mixpanel.com`. Lo que **no** he podido comprobar es cómo se verán los informes con muchos datos: hoy solo hay una persona registrada y un viaje. Tres informes salen vacíos porque aún no hay datos (la pregunta de disponibilidad y la segunda ruta). Y el embudo de Task Success cuenta eventos en un día; el conector no permite pedir «mantener la propiedad `search_id` constante», así que es una aproximación. Si quieres el embudo exacto, cámbialo en Mixpanel con el paso descrito más arriba.
7. **Si el servidor está apagado, no se mide nada.** Los eventos esperan unos segundos en memoria antes de enviarse (y se reintentan si Mixpanel falla); si el servidor se cae de golpe, esos pocos segundos se pierden. Al apagarlo con normalidad se envían antes de cerrar.
8. **El plan gratuito de Mixpanel** admite hasta 1 millón de eventos al mes (según su página de precios): de sobra para una demo.
9. **Aviso legal, una línea (no es asesoramiento legal):** si abres la app a usuarios reales, tendrás que informarles de que se mide el uso y de cómo.
10. **Revisión del 18-nov-2026 contra tu Mixpanel real (EU), solo leyendo; no se ha cambiado nada en Mixpanel ni se ha enviado ningún dato de prueba.** Habían llegado 17 eventos de 3 personas (3 registros, 2 búsquedas y rutas, 3 elecciones de parada en 2 rutas y 1 respuesta a la pregunta de disponibilidad). Resultado:
    - **Los eventos llegan bien desde la app**: los 6 eventos con sus propiedades (`route_id`, `search_id`, `es_primera_ruta`, `ruta_numero`, `via`, `disponible_pct`…), `entorno`, `app_version` y `origen_evento`. Cada persona lleva siempre el mismo código al azar (`distinct_id` = `$user_id`): la misma persona se reconoce entre el 15 y el 18 de noviembre y no hay datos personales.
    - **Informes con datos**: rutas con parada elegida, rutas planificadas, personas activas, rutas por persona, conteos y embudo de Task Success (2 → 2 → 2), registros nuevos, registro → primera búsqueda (3 → 2), registro → primera parada (3 → 2 → 2) y los dos de disponibilidad (1 respuesta: «Sí», 100 %).
    - **Informes vacíos o a cero porque aún no hay actividad real (no es un fallo)**: *De la primera a la segunda ruta*, *Días hasta la segunda ruta* y *Retención semanal desde la primera ruta* necesitan que alguien planifique una **segunda** ruta (hoy cada persona tiene una sola). La propiedad `dias_desde_ruta_anterior` solo se envía a partir de la segunda ruta, porque antes no hay «ruta anterior». Con una sola respuesta de disponibilidad, el 100 % no significa nada todavía.
    - **Algo que conviene saber al mirar los paneles**: al leer los informes guardados, algunos traían al principio números de cuando se crearon y al volver a pedirlos ya eran los de hoy. Es la memoria (caché) de Mixpanel, no un fallo de la app; si un panel parece desfasado, vuelve a abrirlo.
    - **Un cambio**: `app_version` pasa de 25 a 26, para distinguir en Mixpanel los eventos de cada versión. Los eventos ya enviados siguen con 25.

## 6. Ver los eventos sin cuenta de Mixpanel

Con `ANALITICA_CONSOLA=1` (y sin `MIXPANEL_TOKEN`) los eventos se escriben en la consola del servidor y **no se mandan a ninguna parte**. Sirve para ver qué se mediría.
