// El motor del mapa: dibuja la ruta, los cargadores, las paradas y sus etiquetas, y construye las ventanas de cada cargador.
// No sabe nada de React ni de Google: usa el adaptador (adaptadorGoogle.js) y los datos que le da el servidor.
// Qué dibujar lo decide la pantalla (App); lo que hace falta saber de cada cargador (si es una parada, si sirve como parada…) viene calculado del servidor en «uso».
import { css, fmt, distTexto } from '../formato.js';

const NIVELES = { rapido: '--fast', medio: '--mid', lento: '--slow' };
// Tamaño de los puntos: igual para los tres niveles con el semáforo; en modo accesible crece con la potencia.
// Las leyendas usan estos mismos números (diámetro = 2 × radio + 1,5 del borde), así el tamaño que ves en la leyenda es el del mapa.
export const RADIOS_SEMAFORO = { rapido: 6.5, medio: 6.5, lento: 6.5 };
export const RADIOS_ACCESIBLE = { rapido: 10, medio: 7.5, lento: 5 };
export const radiosDelModo = (accesible) => (accesible ? RADIOS_ACCESIBLE : RADIOS_SEMAFORO);

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export class Motor {
  // opciones: { alElegir(indiceParada, idCargador | null), alCambiarEtiquetas(hayCerradas) }
  constructor(adaptador, contenedor, opciones) {
    this.A = adaptador;
    this.op = opciones;
    this.mapa = adaptador.map().setView([40.2, -3.6], 6);
    this.capaRuta = adaptador.layerGroup().addTo(this.mapa);
    this.capaTramos = adaptador.layerGroup().addTo(this.mapa);      // franja donde se busca cada parada
    this.capaCargadores = adaptador.layerGroup().addTo(this.mapa);
    this.capaParadas = adaptador.layerGroup().addTo(this.mapa);     // paradas elegidas, encima de todo
    this.accesible = false;
    this.conUso = false;          // si las ventanas pueden ofrecer «Usar como parada» (solo cuando las paradas son válidas)
    this.etiquetaEnchufe = '';
    this.puntos = new Map();      // id de cargador -> { p: su punto en el mapa, c: el cargador }
    this.firmaCargadores = null;  // qué cargadores hay pintados (para no pintarlos de nuevo si no cambian)
    this.anillos = new Map();     // número de parada -> su anillo
    this.etiquetas = {};
    this.etiquetaSiguiente = 0;
    this.hayCerradas = false;

    // Un solo escuchador para la X y para la chapita (las etiquetas las crea el mapa). Va en la fase de captura para que el mapa no vea ese clic.
    contenedor.addEventListener('click', (ev) => {
      const t = ev.target && ev.target.closest ? ev.target.closest('.etq-x, .etq-mas') : null;
      if (!t) return;
      ev.stopPropagation(); ev.preventDefault();
      this.cambiarEtiqueta(t.getAttribute('data-etq'), t.classList.contains('etq-x'));
      this.avisar();
    }, true);
  }

  // ---------- Etiquetas (Origen, Destino, Parada n) con una X arriba a la derecha ----------
  // La X no las quita: las encoge a una chapita (el número de la parada, o O y D) que, al pulsarla en el mapa, vuelve a abrir la etiqueta.
  htmlEtiqueta(id, e) {
    return e.cerrada
      ? '<button type="button" class="etq-mas" data-etq="' + id + '" aria-label="Abrir la etiqueta ' + esc(e.texto) + '" title="Abrir la etiqueta ' + esc(e.texto) + '">' + esc(e.corto) + '</button>'
      : '<span class="etq-txt">' + esc(e.texto) + '</span><button type="button" class="etq-x" data-etq="' + id + '" aria-label="Cerrar la etiqueta ' + esc(e.texto) + '" title="Cerrar la etiqueta">×</button>';
  }
  ponEtiqueta(capa, grupo, texto, corto, opciones) {
    const id = this.etiquetaSiguiente++;
    const e = this.etiquetas[id] = { l: capa, g: grupo, texto, corto, cerrada: false };
    capa.bindTooltip(this.htmlEtiqueta(id, e), Object.assign({ permanent: true, className: 'etq' }, opciones));
    return capa;
  }
  cambiarEtiqueta(id, cerrada) {
    const e = this.etiquetas[id];
    if (!e || e.cerrada === cerrada) return;
    e.cerrada = cerrada;
    try { e.l.setTooltipContent(this.htmlEtiqueta(id, e)); } catch (x) { /* nada */ }
  }
  etiquetasCerradas() {
    return Object.keys(this.etiquetas).filter((k) => {
      const e = this.etiquetas[k];
      if (!e.g.hasLayer(e.l)) { delete this.etiquetas[k]; return false; } // la capa se borró al repintar
      return e.cerrada;
    });
  }
  avisar() {
    const hay = this.etiquetasCerradas().length > 0;
    if (hay !== this.hayCerradas) { this.hayCerradas = hay; this.op.alCambiarEtiquetas(hay); }
  }
  reabrirEtiqueta(capa) {
    Object.keys(this.etiquetas).forEach((k) => { if (this.etiquetas[k].l === capa) this.cambiarEtiqueta(k, false); });
    this.avisar();
  }
  reabrirEtiquetaParada(n) { const a = this.anillos.get(n); if (a) this.reabrirEtiqueta(a); }
  abrirTodasEtiquetas() {
    Object.keys(this.etiquetas).forEach((k) => { const e = this.etiquetas[k]; if (e.g.hasLayer(e.l)) this.cambiarEtiqueta(k, false); });
    this.avisar();
  }

  // ---------- Capas ----------
  estilo(nivel) { return { radius: radiosDelModo(this.accesible)[nivel], color: css('--borde-mapa'), weight: 1.5, fillColor: css(NIVELES[nivel]), fillOpacity: 1 }; }

  limpiarParadas() {
    this.capaTramos.clearLayers(); this.capaParadas.clearLayers();
    this.anillos = new Map();
    this.avisar();
  }
  limpiarTodo() {
    this.capaRuta.clearLayers(); this.capaCargadores.clearLayers();
    this.puntos = new Map(); this.firmaCargadores = null;
    this.limpiarParadas();
    try { this.mapa.closePopup(); } catch (e) { /* sin ventana abierta */ }
  }

  pintarRuta(puntos, origen, destino) {
    const A = this.A;
    this.capaRuta.clearLayers();
    const linea = A.polyline(puntos, { color: css('--accent'), weight: 5, opacity: 0.9 }).addTo(this.capaRuta);
    [[origen, 'Origen'], [destino, 'Destino']].forEach((e) => {
      const pt = A.circleMarker([e[0].lat, e[0].lon], { radius: 8, color: css('--panel'), weight: 2, fillColor: css('--accent'), fillOpacity: 1 });
      this.ponEtiqueta(pt, this.capaRuta, e[1], e[1].charAt(0), { direction: 'top', offset: [0, -6] });
      pt.addTo(this.capaRuta);
    });
    this.mapa.fitBounds(linea.getBounds(), { padding: [30, 30] });
    this.avisar();
  }

  // lista: cargadores del servidor · etiquetaEnchufe: «CCS», «Tipo 2»… (para las ventanas)
  pintarCargadores(lista, etiquetaEnchufe) {
    // Si son los mismos puntos (mismos cargadores, niveles y enchufe) no se vuelven a crear: solo se actualizan sus datos, que es lo que leen las ventanas al abrirse.
    // Así, elegir otra parada no borra y dibuja de nuevo cientos de puntos (igual que en la v21).
    const firma = etiquetaEnchufe + '|' + lista.map((c) => c.id + ':' + c.nivel + ':' + c.lat + ':' + c.lon).join(',');
    if (firma === this.firmaCargadores) { lista.forEach((c) => { const x = this.puntos.get(c.id); if (x) x.c = c; }); return; }
    this.firmaCargadores = firma;
    this.capaCargadores.clearLayers();
    this.puntos = new Map();
    this.etiquetaEnchufe = etiquetaEnchufe;
    lista.forEach((c) => {
      const p = this.A.circleMarker([c.lat, c.lon], this.estilo(c.nivel))
        .bindPopup(() => this.ventanaCargador(this.puntos.get(c.id).c)) // se construye al abrirla: así refleja las paradas de ese momento
        .addTo(this.capaCargadores);
      this.puntos.set(c.id, { p, c });
    });
    // Los más potentes se dibujan encima de los demás.
    ['medio', 'rapido'].forEach((nv) => {
      lista.forEach((c) => { if (c.nivel === nv) { const x = this.puntos.get(c.id); if (x && x.p.bringToFront) x.p.bringToFront(); } });
    });
  }

  franja(puntos, color) {
    if (puntos && puntos.length > 1) this.A.polyline(puntos, { color, weight: 16, opacity: 0.28, lineCap: 'butt' }).addTo(this.capaTramos).bringToBack();
  }

  // paradas y fallo: tal como los da el servidor · porId: cargadores por id
  pintarParadas(paradas, fallo, porId) {
    this.capaTramos.clearLayers(); this.capaParadas.clearLayers();
    this.anillos = new Map();
    paradas.forEach((st) => {
      const c = porId.get(st.cargador);
      if (!c) return;
      this.franja(st.franja, css('--accent'));
      const anillo = this.A.circleMarker([c.lat, c.lon], { radius: 12, color: css('--accent'), weight: 3, fill: false });
      this.ponEtiqueta(anillo, this.capaParadas, 'Parada ' + st.numero, String(st.numero), { direction: 'right', offset: [10, 0] });
      anillo.addTo(this.capaParadas);
      this.anillos.set(st.numero, anillo);
    });
    if (fallo) this.franja(fallo.franja, css('--danger'));
    this.avisar();
  }

  // Cambia entre el semáforo y el modo accesible: tamaños y colores de los puntos (los colores salen de las variables del diseño).
  ponerModo(accesible) {
    this.accesible = !!accesible;
    this.puntos.forEach((x) => { x.p.setStyle(this.estilo(x.c.nivel)); });
  }

  // ---------- Moverse por el mapa ----------
  cerrarVentana() { try { this.mapa.closePopup(); } catch (e) { /* sin ventana abierta */ } }
  centrar(lat, lon) { this.mapa.setView([lat, lon], Math.max(this.mapa.getZoom(), 12)); }
  abrirCargador(id) {
    const x = this.puntos.get(id);
    if (!x) return;
    this.centrar(x.c.lat, x.c.lon);
    x.p.openPopup();
  }
  redimensionar() { this.mapa.invalidateSize(); }

  // Ventana de un cargador en el mapa: sus datos y, si cae en el tramo de una parada, el botón para usarlo como esa parada.
  // Lo que toca a las paradas lo ha calculado el servidor (c.uso).
  ventanaCargador(c) {
    const d = document.createElement('div');
    d.innerHTML = '<strong>' + esc(c.op) + '</strong>' + (c.prov ? ' · ' + esc(c.prov) : '') +
      '<br>Potencia máxima ' + esc(this.etiquetaEnchufe) + ': <span class="num">' + fmt(c.kw) + ' kW</span>' +
      '<br>' + (c.h24 ? 'Abre las 24 horas' : 'No consta que abra las 24 horas') +
      '<br>Km <span class="num">' + fmt(c.km) + '</span> de la ruta, en línea recta a ' + distTexto(c.dist) + ' de la carretera';
    const u = c.uso;
    if (!this.conUso || !u) return d;
    const extra = document.createElement('div');
    extra.className = 'popup-parada';
    const texto = (txt) => { const s = document.createElement('span'); s.textContent = txt; extra.appendChild(s); };
    const boton = (txt, i, id, clase) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = clase; b.textContent = txt;
      b.addEventListener('click', () => this.op.alElegir(i, id)); // desde el mapa no se mueve el foco ni la pantalla
      extra.appendChild(b);
    };
    if (u.tipo === 'parada') {
      texto(u.elegida ? 'Es la parada ' + u.numero + ' que has elegido tú.' : 'Es la parada ' + u.numero + ' propuesta por la app.');
      if (u.elegida) boton('Volver a la propuesta de la app', u.numero - 1, null, 'enlace');
    } else if (u.tipo === 'propuesta') {
      texto('Es la parada ' + u.numero + ' que propone la app.');
      boton('Volver a la propuesta de la app', u.numero - 1, null, 'enlace');
    } else if (u.tipo === 'usable') {
      boton('Usar como parada ' + u.numero, u.numero - 1, c.id, 'alt-usar');
    } else if (u.tipo === 'salida') {
      texto('Está en la salida: no sirve como parada.');
    } else if (u.tipo === 'despues') {
      texto('Queda después de tu última parada: el viaje no necesita otra.');
    } else {
      texto('En este viaje no hace falta parar.');
    }
    d.appendChild(extra);
    return d;
  }
}
