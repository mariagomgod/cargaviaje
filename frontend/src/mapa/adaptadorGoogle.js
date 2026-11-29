// Adaptador de Google Maps. Tiene la forma pequeña que usa el motor del mapa (map, layerGroup, polyline, circleMarker):
// así el resto del código no sabe nada de Google. Todo lo que toca a la librería de Google está en este archivo.
// Mientras Google carga, lo que se pide (ruta, puntos, vista) se guarda y se dibuja en cuanto el mapa está listo.
// Los puntos redondos y las etiquetas se dibujan con elementos de la propia página puestos sobre el mapa (OverlayView),
// para poder usar los mismos estilos y botones de siempre.

export function crearAdaptador(contenedor) {
  var M = null, C = null;                   // clases de Google (maps y core), cuando ya han cargado
  var mapaReal = null, ventana = null, cola = [], Superposicion = null;
  var vista = { lat: 40.2, lng: -3.6, zoom: 6 };
  var zFrente = 1, ultimoClicPunto = 0;

  function cuando(fn) { if (mapaReal) fn(); else cola.push(fn); }
  function lug(p) { return { lat: p[0], lng: p[1] }; }
  // Size y event vienen de la librería «core»; si no estuvieran ahí, se buscan en google.maps y, como último recurso, se usa un objeto con ancho y alto.
  function tam(w, h) { var S = (C && C.Size) || (window.google && google.maps && google.maps.Size); return S ? new S(w, h) : { width: w, height: h }; }
  function eventos() { return (C && C.event) || (window.google && google.maps && google.maps.event); }

  // Grupo de capas: se vacía de golpe y sabe si una capa sigue en él.
  function Grupo() { this.capas = []; }
  Grupo.prototype.addTo = function () { return this; };
  Grupo.prototype.addLayer = function (c) { if (this.capas.indexOf(c) < 0) this.capas.push(c); c._mostrar(); return this; };
  Grupo.prototype.clearLayers = function () { this.capas.forEach(function (c) { c._quitar(); }); this.capas = []; return this; };
  Grupo.prototype.hasLayer = function (c) { return this.capas.indexOf(c) >= 0; };

  // Línea (la ruta y la franja de cada parada).
  function Linea(pts, est) { this.pts = pts; this.est = est; this.z = 2; this.real = null; }
  Linea.prototype.addTo = function (g) { g.addLayer(this); return this; };
  Linea.prototype.bringToBack = function () { this.z = 1; if (this.real) this.real.setOptions({ zIndex: 1 }); return this; };
  Linea.prototype.getBounds = function () {
    var s = 90, n = -90, w = 180, e = -180;
    this.pts.forEach(function (p) { if (p[0] < s) s = p[0]; if (p[0] > n) n = p[0]; if (p[1] < w) w = p[1]; if (p[1] > e) e = p[1]; });
    return { s: s, w: w, n: n, e: e };
  };
  Linea.prototype._mostrar = function () {
    var t = this;
    cuando(function () {
      if (!t.real) t.real = new M.Polyline({ path: t.pts.map(lug), strokeColor: t.est.color, strokeOpacity: t.est.opacity, strokeWeight: t.est.weight, zIndex: t.z, clickable: false });
      t.real.setMap(mapaReal);
    });
  };
  Linea.prototype._quitar = function () { var t = this; cuando(function () { if (t.real) t.real.setMap(null); }); };

  // Punto redondo (cargadores, origen, destino, anillos de las paradas), con etiqueta fija y ventana al pulsarlo.
  // Se dibuja con elementos de la propia página puestos sobre el mapa (OverlayView), para poder usar los mismos estilos y botones de siempre.
  function Punto(p, est) { this.p = p; this.est = est; this.html = null; this.dir = 'top'; this.off = [0, 0]; this.fnVentana = null; this.z = 1; this.sup = null; this.raiz = null; this.circ = null; this.etq = null; }
  Punto.prototype.addTo = function (g) { g.addLayer(this); return this; };
  Punto.prototype.bindTooltip = function (html, o) { this.html = html; this.dir = (o && o.direction) || 'top'; this.off = (o && o.offset) || [0, 0]; return this; };
  Punto.prototype.setTooltipContent = function (html) { this.html = html; if (this.etq) this.etq.innerHTML = html; return this; };
  Punto.prototype.bindPopup = function (fn) { this.fnVentana = fn; return this; };
  Punto.prototype.openPopup = function () { var t = this; cuando(function () { abrirVentana(t); }); return this; };
  Punto.prototype.bringToFront = function () { this.z = ++zFrente; if (this.raiz) this.raiz.style.zIndex = this._zFinal(); return this; };
  Punto.prototype.setStyle = function (est) { this.est = Object.assign({}, this.est, est); this._pintar(); return this; };
  Punto.prototype._zFinal = function () { return this.html !== null ? 100000 : this.z; };   // los puntos con etiqueta quedan encima de los cargadores
  Punto.prototype._pintar = function () {
    var c = this.circ;
    if (!c) return;
    var e = this.est, w = e.weight || 0, d = 2 * e.radius + w;   // el diámetro es el doble del radio más el grosor del borde (igual que en las leyendas)
    c.style.width = c.style.height = d + 'px';
    c.style.left = c.style.top = (-d / 2) + 'px';
    c.style.borderWidth = w + 'px';
    c.style.borderColor = e.color;
    c.style.background = e.fill === false ? 'transparent' : e.fillColor;
  };
  Punto.prototype._montar = function (raiz) {
    var t = this, c = document.createElement('div');
    c.className = 'gm-circulo' + (this.fnVentana ? ' clicable' : '');
    this.circ = c; this._pintar();
    if (this.fnVentana) c.addEventListener('click', function (ev) { ev.stopPropagation(); abrirVentana(t); });
    raiz.appendChild(c);
    if (this.html !== null) {
      var e = document.createElement('div');
      e.className = 'etq ' + (this.dir === 'right' ? 'etq-derecha' : 'etq-arriba');
      e.innerHTML = this.html;
      if (this.dir === 'right') { e.style.left = (this.off[0] + 6) + 'px'; e.style.top = this.off[1] + 'px'; }
      else { e.style.left = this.off[0] + 'px'; e.style.bottom = (6 - this.off[1]) + 'px'; }
      raiz.appendChild(e);
      this.etq = e;
      // La X y la chapita de la etiqueta no deben arrastrar ni pulsar el mapa.
      if (M.OverlayView && typeof M.OverlayView.preventMapHitsAndGesturesFrom === 'function') M.OverlayView.preventMapHitsAndGesturesFrom(e);
    }
    raiz.style.zIndex = this._zFinal();
    this.raiz = raiz;
  };
  Punto.prototype._mostrar = function () {
    var t = this;
    cuando(function () { if (!t.sup) t.sup = new Superposicion(t); t.sup.setMap(mapaReal); });
  };
  Punto.prototype._quitar = function () { var t = this; cuando(function () { if (t.sup) t.sup.setMap(null); }); };

  function definirSuperposicion() {
    Superposicion = class extends M.OverlayView {
      constructor(punto) { super(); this.punto = punto; this.raiz = null; }
      onAdd() {
        var r = document.createElement('div');
        r.className = 'gm-punto';
        this.punto._montar(r);
        this.raiz = r;
        this.getPanes().overlayMouseTarget.appendChild(r);
      }
      draw() {
        if (!this.raiz) return;
        var pr = this.getProjection(), pos = pr && pr.fromLatLngToDivPixel(lug(this.punto.p));
        if (!pos) return;
        this.raiz.style.left = Math.round(pos.x) + 'px';
        this.raiz.style.top = Math.round(pos.y) + 'px';
      }
      onRemove() {
        if (this.raiz) { this.raiz.remove(); this.raiz = null; }
        this.punto.raiz = null; this.punto.circ = null; this.punto.etq = null;
      }
    };
  }

  // Una sola ventana de Google abierta a la vez (como en el mapa anterior); su contenido se construye al abrirla.
  function cerrarVentana() { if (ventana) ventana.close(); }
  function abrirVentana(p) {
    if (!mapaReal || !p.fnVentana) return;
    ultimoClicPunto = Date.now();
    if (!ventana) ventana = new M.InfoWindow({ maxWidth: 320, ariaLabel: 'Datos del cargador' });
    var cont = document.createElement('div');
    cont.className = 'ventana-gm';
    cont.appendChild(p.fnVentana());
    ventana.setContent(cont);
    ventana.setOptions({ position: lug(p.p), pixelOffset: tam(0, -(p.est.radius + (p.est.weight || 0) / 2)) });
    ventana.open({ map: mapaReal });
  }

  // El mapa.
  function Mapa() {}
  Mapa.prototype.setView = function (p, z) {
    vista = { lat: p[0], lng: p[1], zoom: z };
    cuando(function () { mapaReal.setCenter({ lat: p[0], lng: p[1] }); mapaReal.setZoom(z); });
    return this;
  };
  Mapa.prototype.getZoom = function () { return mapaReal ? mapaReal.getZoom() : vista.zoom; };
  Mapa.prototype.fitBounds = function (b, o) {
    var pad = o && o.padding ? o.padding[0] : 0;
    cuando(function () { mapaReal.fitBounds({ south: b.s, west: b.w, north: b.n, east: b.e }, pad); });
    return this;
  };
  Mapa.prototype.invalidateSize = function () { if (mapaReal) { try { eventos().trigger(mapaReal, 'resize'); } catch (e) { /* el mapa se ajusta solo */ } } };
  Mapa.prototype.closePopup = function () { cerrarVentana(); };

  function crearMapaReal() {
    mapaReal = new M.Map(contenedor, {
      center: { lat: vista.lat, lng: vista.lng }, zoom: vista.zoom,
      mapTypeControl: false, streetViewControl: false, fullscreenControl: false,
      gestureHandling: 'greedy', clickableIcons: false
    });
    // Pulsar el mapa cierra la ventana abierta (el clic que la abre no cuenta).
    mapaReal.addListener('click', function () { if (Date.now() - ultimoClicPunto > 400) cerrarVentana(); });
    cola.splice(0).forEach(function (fn) { try { fn(); } catch (e) { /* una capa que falla no impide dibujar las demás */ } });
  }

  return {
    map: function () { return new Mapa(); },
    layerGroup: function () { return new Grupo(); },
    polyline: function (pts, est) { return new Linea(pts, est); },
    circleMarker: function (p, est) { return new Punto(p, est); },
    iniciar: function (maps, core) { M = maps; C = core; definirSuperposicion(); crearMapaReal(); }
  };
}

const SIN_MAPA = ' La ruta y la lista de cargadores funcionan igual.';

// Carga el script de Google Maps con la clave que da el servidor. Si falla, la página sigue calculando la ruta y la lista de cargadores.
export function cargarGoogle(clave, adaptador, alAviso) {
  if (!/^AIza[0-9A-Za-z_-]{35}$/.test(clave || '')) { alAviso('Falta la clave de Google Maps en el servidor, por eso no sale el mapa.' + SIN_MAPA); return; }
  window.gm_authFailure = function () {
    alAviso('Google no ha aceptado la clave del mapa. Mira en Google Cloud que «Maps JavaScript API» esté activada, que la facturación esté activa y que la clave no esté restringida a otro sitio web.' + SIN_MAPA);
  };
  const noCarga = function () { alAviso('No se ha podido cargar Google Maps. Comprueba tu conexión a internet.' + SIN_MAPA); };
  window.__cargaviajeGoogle = function () {
    Promise.all([google.maps.importLibrary('maps'), google.maps.importLibrary('core')]).then(function (r) { adaptador.iniciar(r[0], r[1]); }, noCarga);
  };
  if (window.google && window.google.maps && typeof window.google.maps.importLibrary === 'function') { window.__cargaviajeGoogle(); return; } // ya estaba cargado
  const s = document.createElement('script');
  s.async = true;
  s.src = 'https://maps.googleapis.com/maps/api/js?key=' + encodeURIComponent(clave) + '&loading=async&callback=__cargaviajeGoogle&language=es&region=ES';
  s.onerror = noCarga;
  document.head.appendChild(s);
}
