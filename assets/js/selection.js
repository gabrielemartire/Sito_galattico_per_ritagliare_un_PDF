/* Sito galattico — selection
 * Riquadro di selezione sopra il canvas visibile, via Pointer Events (mouse + dito).
 * Le coordinate sono normalizzate 0..1 sul canvas ruotato: restano valide anche se
 * la pagina viene ridimensionata, e si convertono in pixel solo al momento del ritaglio.
 */
(function (global) {
  'use strict';

  var SitoGalattico = global.SitoGalattico;
  var clamp = SitoGalattico.util.clamp;

  var HANDLE_HIT_PX = 16;  // tolleranza per afferrare un angolo
  var EDGE_HIT_PX = 8;     // tolleranza per afferrare un lato
  var MIN_SIDE_PX = 8;     // sotto questa soglia la selezione viene scartata

  SitoGalattico.selection = (function () {
    var bus = SitoGalattico.emitter();

    var overlay = null, rectEl = null, canvas = null;
    var sel = null;          // {x,y,w,h} normalizzati
    var enabled = false;

    var mode = null;         // 'new' | 'move' | 'resize'
    var anchor = null;       // angolo fisso durante new/resize
    var grabDx = 0, grabDy = 0;
    var downAt = null;       // punto a schermo del pointerdown
    var moved = false;       // il riquadro è stato davvero trascinato?
    var TAP_PX = 4;          // sotto questa distanza è un clic, non un trascinamento

    function mount(refs) {
      overlay = refs.overlay;
      rectEl = refs.rectEl;
      canvas = refs.canvas;

      overlay.addEventListener('pointerdown', onDown);
      overlay.addEventListener('pointermove', onMove);
      overlay.addEventListener('pointerup', onUp);
      overlay.addEventListener('pointercancel', onUp);
      global.addEventListener('resize', draw);
    }

    function setEnabled(on) {
      enabled = !!on;
      overlay.style.cursor = enabled ? 'crosshair' : 'default';
    }

    /* ---------- coordinate ---------- */

    function pointOf(e) {
      var r = canvas.getBoundingClientRect();
      return {
        x: clamp((e.clientX - r.left) / r.width, 0, 1),
        y: clamp((e.clientY - r.top) / r.height, 0, 1),
        rect: r
      };
    }

    /* Quale angolo è stato afferrato? Ritorna l'angolo OPPOSTO, che resta fermo. */
    function grabbedCorner(p) {
      if (!sel) return null;
      var corners = [
        { x: sel.x, y: sel.y, opp: { x: sel.x + sel.w, y: sel.y + sel.h } },
        { x: sel.x + sel.w, y: sel.y, opp: { x: sel.x, y: sel.y + sel.h } },
        { x: sel.x, y: sel.y + sel.h, opp: { x: sel.x + sel.w, y: sel.y } },
        { x: sel.x + sel.w, y: sel.y + sel.h, opp: { x: sel.x, y: sel.y } }
      ];
      for (var i = 0; i < corners.length; i++) {
        var dx = (corners[i].x - p.x) * p.rect.width;
        var dy = (corners[i].y - p.y) * p.rect.height;
        if (Math.sqrt(dx * dx + dy * dy) <= HANDLE_HIT_PX) return corners[i].opp;
      }
      return null;
    }

    /* Quale lato è stato afferrato? 'l' | 'r' | 't' | 'b', oppure null. */
    function grabbedEdge(p) {
      if (!sel) return null;
      var W = p.rect.width, H = p.rect.height;
      var x = p.x * W, y = p.y * H;
      var L = sel.x * W, R = (sel.x + sel.w) * W, T = sel.y * H, B = (sel.y + sel.h) * H;
      var n = EDGE_HIT_PX;
      var inY = y > T && y < B, inX = x > L && x < R;
      var best = null, dist = n + 1;
      [['l', inY, Math.abs(x - L)], ['r', inY, Math.abs(x - R)],
        ['t', inX, Math.abs(y - T)], ['b', inX, Math.abs(y - B)]].forEach(function (c) {
        if (c[1] && c[2] <= n && c[2] < dist) { best = c[0]; dist = c[2]; }
      });
      return best;
    }

    var EDGE_CURSOR = { l: 'ew-resize', r: 'ew-resize', t: 'ns-resize', b: 'ns-resize' };

    /* cursore che dice cosa succede se si preme qui */
    function hoverCursor(p) {
      var opp = grabbedCorner(p);
      if (opp) return (opp.x > sel.x) === (opp.y > sel.y) ? 'nwse-resize' : 'nesw-resize';
      var edge = grabbedEdge(p);
      if (edge) return EDGE_CURSOR[edge];
      return inside(p) ? 'move' : 'crosshair';
    }

    function inside(p) {
      return !!sel &&
        p.x >= sel.x && p.x <= sel.x + sel.w &&
        p.y >= sel.y && p.y <= sel.y + sel.h;
    }

    /* ---------- gesti ---------- */

    function onDown(e) {
      if (!enabled) return;
      e.preventDefault();
      // le frecce devono arrivare alla selezione, non a ciò che era attivo prima
      focus();
      var p = pointOf(e);
      var opposite = grabbedCorner(p);
      var edge = opposite ? null : grabbedEdge(p);
      downAt = { x: e.clientX, y: e.clientY };
      moved = false;

      if (opposite) {
        mode = 'resize';
        anchor = opposite;
      } else if (edge) {
        // un lato solo: l'altro asse resta com'è
        mode = 'edge';
        anchor = { edge: edge, x1: sel.x, y1: sel.y, x2: sel.x + sel.w, y2: sel.y + sel.h };
      } else if (inside(p)) {
        mode = 'move';
        grabDx = p.x - sel.x;
        grabDy = p.y - sel.y;
        rectEl.classList.add('move');
      } else {
        mode = 'new';
        anchor = { x: p.x, y: p.y };
        sel = { x: p.x, y: p.y, w: 0, h: 0 };
      }

      try { overlay.setPointerCapture(e.pointerId); } catch (err) { /* browser senza pointer capture */ }
      draw();
    }

    function onMove(e) {
      if (!mode) {
        if (enabled && sel) overlay.style.cursor = hoverCursor(pointOf(e));
        return;
      }
      var p = pointOf(e);

      if (mode === 'move') {
        // un clic con la mano che trema non deve spostare la selezione
        if (!moved && Math.abs(e.clientX - downAt.x) < TAP_PX &&
            Math.abs(e.clientY - downAt.y) < TAP_PX) return;
        moved = true;
        sel.x = clamp(p.x - grabDx, 0, 1 - sel.w);
        sel.y = clamp(p.y - grabDy, 0, 1 - sel.h);
      } else if (mode === 'edge') {
        var a = anchor, x1 = a.x1, y1 = a.y1, x2 = a.x2, y2 = a.y2;
        if (a.edge === 'l') x1 = p.x;
        if (a.edge === 'r') x2 = p.x;
        if (a.edge === 't') y1 = p.y;
        if (a.edge === 'b') y2 = p.y;
        sel = {
          x: Math.min(x1, x2), y: Math.min(y1, y2),
          w: Math.abs(x2 - x1), h: Math.abs(y2 - y1)
        };
      } else {
        sel = {
          x: Math.min(anchor.x, p.x),
          y: Math.min(anchor.y, p.y),
          w: Math.abs(p.x - anchor.x),
          h: Math.abs(p.y - anchor.y)
        };
      }

      draw();
      bus.emit('change', get());
    }

    function onUp(e) {
      if (!mode) return;
      var was = mode;
      mode = null;
      anchor = null;
      rectEl.classList.remove('move');
      try { overlay.releasePointerCapture(e.pointerId); } catch (err) { /* idem */ }

      // clic dentro la selezione senza trascinare: si apre la rifinitura
      if (was === 'move' && !moved) {
        draw();
        bus.emit('tap', get());
        return;
      }

      var px = toPixels();
      if (!px || px.w < MIN_SIDE_PX || px.h < MIN_SIDE_PX) {
        clear();
        if (was === 'new') bus.emit('toosmall');
        return;
      }
      draw();
      bus.emit('commit', get());
    }

    /* ---------- disegno ---------- */

    function draw() {
      if (!rectEl) return;
      if (!sel || sel.w <= 0 || sel.h <= 0) {
        rectEl.style.display = 'none';
        return;
      }
      rectEl.style.display = 'block';
      rectEl.style.left = (sel.x * 100) + '%';
      rectEl.style.top = (sel.y * 100) + '%';
      rectEl.style.width = (sel.w * 100) + '%';
      rectEl.style.height = (sel.h * 100) + '%';
    }

    function focus() {
      if (!overlay || !overlay.focus) return;
      try { overlay.focus({ preventScroll: true }); } catch (err) { overlay.focus(); }
    }

    /* ---------- ritocchi al pixel ---------- */

    /* Imposta la selezione in pixel interi del canvas, sempre dentro la pagina. */
    function setPx(px) {
      if (!canvas || !canvas.width || !px) return false;
      var W = canvas.width, H = canvas.height;
      var w = clamp(Math.round(px.w), MIN_SIDE_PX, W);
      var h = clamp(Math.round(px.h), MIN_SIDE_PX, H);
      var x = clamp(Math.round(px.x), 0, W - w);
      var y = clamp(Math.round(px.y), 0, H - h);
      sel = { x: x / W, y: y / H, w: w / W, h: h / H };
      draw();
      bus.emit('commit', get());
      return true;
    }

    /* Sposta di dx, dy pixel del canvas, senza uscire dalla pagina. */
    function nudge(dx, dy) {
      var p = toPixels();
      if (!p) return false;
      var x = clamp(p.x + dx, 0, canvas.width - p.w);
      var y = clamp(p.y + dy, 0, canvas.height - p.h);
      if (x === p.x && y === p.y) return false;
      return setPx({ x: x, y: y, w: p.w, h: p.h });
    }

    /* Allarga (positivo) o stringe (negativo) il lato destro e quello in basso. */
    function resizeBy(dw, dh) {
      var p = toPixels();
      if (!p) return false;
      var w = clamp(p.w + dw, MIN_SIDE_PX, canvas.width - p.x);
      var h = clamp(p.h + dh, MIN_SIDE_PX, canvas.height - p.y);
      if (w === p.w && h === p.h) return false;
      return setPx({ x: p.x, y: p.y, w: w, h: h });
    }

    /* ---------- stato ---------- */

    function toPixels() {
      if (!sel || !canvas || !canvas.width) return null;
      var x = Math.round(sel.x * canvas.width);
      var y = Math.round(sel.y * canvas.height);
      var w = Math.round(sel.w * canvas.width);
      var h = Math.round(sel.h * canvas.height);
      // non uscire mai dal canvas, nemmeno per un pixel di troppo
      w = Math.min(w, canvas.width - x);
      h = Math.min(h, canvas.height - y);
      return { x: x, y: y, w: w, h: h };
    }

    function get() {
      if (!sel) return null;
      return { norm: { x: sel.x, y: sel.y, w: sel.w, h: sel.h }, px: toPixels() };
    }

    function clear() {
      var had = !!sel;
      sel = null;
      mode = null;
      anchor = null;
      draw();
      if (had) bus.emit('clear');
    }

    return {
      on: bus.on,
      mount: mount,
      setEnabled: setEnabled,
      get: get,
      clear: clear,
      nudge: nudge,
      resizeBy: resizeBy,
      setPx: setPx,
      focus: focus,
      redraw: draw,
      isEmpty: function () { return !sel; }
    };
  })();
})(window);
