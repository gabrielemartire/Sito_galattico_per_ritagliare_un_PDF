/* Sito galattico — refine
 * Finestra per rifinire una selezione al pixel: mostra ingrandita la zona attorno
 * al riquadro, con un po' di margine, e lascia trascinare ogni lato e ogni angolo,
 * spostarlo con le frecce o scrivere i numeri a mano.
 * Lavora in pixel interi del canvas sorgente; chi la apre decide cosa farne.
 */
(function (global) {
  'use strict';

  var SitoGalattico = global.SitoGalattico;
  var clamp = SitoGalattico.util.clamp;
  var $ = SitoGalattico.util.$;

  var MIN_SIDE_PX = 8;
  var EDGE_HIT_PX = 10;                    // tolleranza a schermo per afferrare un lato
  var CONTEXT = [0.04, 0.12, 0.3, 0.7, 1.5]; // margine attorno al riquadro, in frazione del lato maggiore
  var MIN_CONTEXT_PX = 16;
  var VIEW_HEIGHT = 0.62;                  // quanta altezza della finestra può occupare l'anteprima

  /* Geometria pura: nuovo riquadro dopo un trascinamento di dx, dy.
     edges: {l, r, t, b} i lati afferrati; nessuno = spostamento dell'intero riquadro.
     bounds: {x, y, w, h} entro cui restare. */
  function dragRect(start, edges, dx, dy, bounds, min) {
    min = min || MIN_SIDE_PX;
    var x1 = start.x, y1 = start.y, x2 = start.x + start.w, y2 = start.y + start.h;
    var bx2 = bounds.x + bounds.w, by2 = bounds.y + bounds.h;

    if (!edges.l && !edges.r && !edges.t && !edges.b) {
      dx = clamp(dx, bounds.x - x1, bx2 - x2);
      dy = clamp(dy, bounds.y - y1, by2 - y2);
      return { x: x1 + dx, y: y1 + dy, w: start.w, h: start.h };
    }
    if (edges.l) x1 = clamp(x1 + dx, bounds.x, x2 - min);
    if (edges.r) x2 = clamp(x2 + dx, x1 + min, bx2);
    if (edges.t) y1 = clamp(y1 + dy, bounds.y, y2 - min);
    if (edges.b) y2 = clamp(y2 + dy, y1 + min, by2);
    return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
  }

  /* Riquadro in pixel interi, almeno min di lato, dentro bounds. */
  function fitRect(r, bounds, min) {
    min = min || MIN_SIDE_PX;
    var w = clamp(Math.round(r.w), min, bounds.w);
    var h = clamp(Math.round(r.h), min, bounds.h);
    return {
      x: clamp(Math.round(r.x), bounds.x, bounds.x + bounds.w - w),
      y: clamp(Math.round(r.y), bounds.y, bounds.y + bounds.h - h),
      w: w,
      h: h
    };
  }

  SitoGalattico.refine = (function () {
    var el = {};
    var mounted = false;

    var src = null;          // canvas da cui si legge
    var rect = null;         // selezione, px del canvas sorgente
    var region = null;       // porzione del sorgente mostrata, px
    var level = 1;           // indice in CONTEXT
    var opts = null;

    var drag = null;         // {edges, start, cx, cy, scale}

    function mount() {
      if (mounted) return;
      mounted = true;
      ['refine', 'refineTitle', 'refineStage', 'refineHolder', 'refineCanvas', 'refineOverlay',
        'refineRect', 'refineSize', 'refineLess', 'refineMore', 'refineApply', 'refineCancel',
        'rfX', 'rfY', 'rfW', 'rfH'].forEach(function (id) { el[id] = $(id); });

      el.refineOverlay.addEventListener('pointerdown', onDown);
      el.refineOverlay.addEventListener('pointermove', onMove);
      el.refineOverlay.addEventListener('pointerup', onUp);
      el.refineOverlay.addEventListener('pointercancel', onUp);

      el.refineLess.addEventListener('click', function () { setLevel(level - 1); });
      el.refineMore.addEventListener('click', function () { setLevel(level + 1); });
      el.refineApply.addEventListener('click', apply);
      el.refineCancel.addEventListener('click', close);
      el.refine.addEventListener('click', function (e) { if (e.target === el.refine) close(); });

      [el.rfX, el.rfY, el.rfW, el.rfH].forEach(function (input) {
        input.addEventListener('input', onField);
      });

      // in cattura: la finestra ha la precedenza sulle scorciatoie della pagina
      global.addEventListener('keydown', onKey, true);
      global.addEventListener('resize', function () { if (isOpen()) layout(); });
    }

    function isOpen() { return mounted && !el.refine.hidden; }

    function bounds() { return { x: 0, y: 0, w: src.width, h: src.height }; }

    /* opts: {canvas, rect, title, describe(rect) -> testo, onApply(rect)} */
    function open(o) {
      mount();
      if (!o || !o.canvas || !o.canvas.width || !o.rect) return false;
      opts = o;
      src = o.canvas;
      rect = fitRect(o.rect, bounds());
      level = 1;
      el.refineTitle.textContent = o.title || 'Rifinisci la selezione';
      el.refine.hidden = false;
      layout();
      el.refineOverlay.focus();
      return true;
    }

    function close() {
      if (!mounted) return;
      el.refine.hidden = true;
      drag = null;
      src = null;
      var cb = opts && opts.onClose;
      opts = null;
      if (cb) cb();
    }

    function apply() {
      if (!isOpen()) return;
      var done = opts.onApply;
      var r = { x: rect.x, y: rect.y, w: rect.w, h: rect.h };
      close();
      if (done) done(r);
    }

    function setLevel(n) {
      n = clamp(n, 0, CONTEXT.length - 1);
      if (n === level) return;
      level = n;
      layout();
    }

    /* Sceglie la zona da mostrare attorno al riquadro e la ridisegna. */
    function layout() {
      var pad = Math.max(MIN_CONTEXT_PX, Math.round(Math.max(rect.w, rect.h) * CONTEXT[level]));
      var x1 = Math.max(0, rect.x - pad);
      var y1 = Math.max(0, rect.y - pad);
      var x2 = Math.min(src.width, rect.x + rect.w + pad);
      var y2 = Math.min(src.height, rect.y + rect.h + pad);
      region = { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };

      var c = el.refineCanvas;
      c.width = region.w;
      c.height = region.h;
      var ctx = c.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(src, region.x, region.y, region.w, region.h, 0, 0, region.w, region.h);

      var availW = el.refineStage.clientWidth;
      var availH = global.innerHeight * VIEW_HEIGHT;
      var k = Math.min(availW / region.w, availH / region.h);
      el.refineHolder.style.width = Math.max(1, Math.floor(region.w * k)) + 'px';
      // oltre la scala 1:1 i pixel si vedono quadrati: si capisce dove cade il bordo
      el.refineHolder.classList.toggle('pixelated', k > 1.5);

      el.refineLess.disabled = level === 0;
      el.refineMore.disabled = level === CONTEXT.length - 1;
      draw();
    }

    function draw() {
      var s = el.refineRect.style;
      s.left = ((rect.x - region.x) / region.w * 100) + '%';
      s.top = ((rect.y - region.y) / region.h * 100) + '%';
      s.width = (rect.w / region.w * 100) + '%';
      s.height = (rect.h / region.h * 100) + '%';

      var active = document.activeElement;
      [['rfX', rect.x], ['rfY', rect.y], ['rfW', rect.w], ['rfH', rect.h]].forEach(function (f) {
        if (el[f[0]] !== active) el[f[0]].value = f[1];
      });
      el.refineSize.textContent = opts && opts.describe ? opts.describe(rect) : (rect.w + ' × ' + rect.h + ' px');
    }

    /* Il riquadro è uscito (o quasi) dalla zona mostrata: si ricentra. */
    function ensureVisible() {
      var r = region;
      var touches =
        (rect.x <= r.x + 1 && r.x > 0) ||
        (rect.y <= r.y + 1 && r.y > 0) ||
        (rect.x + rect.w >= r.x + r.w - 1 && r.x + r.w < src.width) ||
        (rect.y + rect.h >= r.y + r.h - 1 && r.y + r.h < src.height);
      if (touches) layout(); else draw();
    }

    function setRect(r) {
      rect = fitRect(r, bounds());
      ensureVisible();
    }

    /* ---------- mouse e dito ---------- */

    function hit(e) {
      var hr = el.refineHolder.getBoundingClientRect();
      var k = hr.width / region.w;
      var L = hr.left + (rect.x - region.x) * k;
      var T = hr.top + (rect.y - region.y) * k;
      var R = L + rect.w * k;
      var B = T + rect.h * k;
      var x = e.clientX, y = e.clientY, n = EDGE_HIT_PX;

      var inY = y >= T - n && y <= B + n;
      var inX = x >= L - n && x <= R + n;
      var edges = {
        l: inY && Math.abs(x - L) <= n,
        r: inY && Math.abs(x - R) <= n,
        t: inX && Math.abs(y - T) <= n,
        b: inX && Math.abs(y - B) <= n
      };
      // riquadro sottile: vince il lato più vicino
      if (edges.l && edges.r) { if (Math.abs(x - L) < Math.abs(x - R)) edges.r = false; else edges.l = false; }
      if (edges.t && edges.b) { if (Math.abs(y - T) < Math.abs(y - B)) edges.b = false; else edges.t = false; }

      var any = edges.l || edges.r || edges.t || edges.b;
      var inside = x > L && x < R && y > T && y < B;
      return { edges: edges, any: any, inside: inside, scale: k };
    }

    function cursorFor(h) {
      var e = h.edges;
      if ((e.l && e.t) || (e.r && e.b)) return 'nwse-resize';
      if ((e.r && e.t) || (e.l && e.b)) return 'nesw-resize';
      if (e.l || e.r) return 'ew-resize';
      if (e.t || e.b) return 'ns-resize';
      return h.inside ? 'move' : 'default';
    }

    function onDown(e) {
      if (!isOpen()) return;
      var h = hit(e);
      if (!h.any && !h.inside) return;
      e.preventDefault();
      drag = {
        edges: h.any ? h.edges : { l: false, r: false, t: false, b: false },
        start: { x: rect.x, y: rect.y, w: rect.w, h: rect.h },
        cx: e.clientX,
        cy: e.clientY,
        scale: h.scale
      };
      try { el.refineOverlay.setPointerCapture(e.pointerId); } catch (err) { /* nulla */ }
    }

    function onMove(e) {
      if (!isOpen()) return;
      if (!drag) {
        el.refineOverlay.style.cursor = cursorFor(hit(e));
        return;
      }
      var dx = Math.round((e.clientX - drag.cx) / drag.scale);
      var dy = Math.round((e.clientY - drag.cy) / drag.scale);
      // durante il trascinamento si resta nella zona mostrata: la mappa non si muove sotto il dito
      rect = dragRect(drag.start, drag.edges, dx, dy, region);
      draw();
    }

    function onUp(e) {
      if (!drag) return;
      drag = null;
      try { el.refineOverlay.releasePointerCapture(e.pointerId); } catch (err) { /* nulla */ }
      ensureVisible();
    }

    /* ---------- numeri ---------- */

    function onField() {
      var v = function (input, fallback) {
        var n = parseInt(input.value, 10);
        return isNaN(n) ? fallback : n;
      };
      rect = fitRect({
        x: v(el.rfX, rect.x), y: v(el.rfY, rect.y),
        w: v(el.rfW, rect.w), h: v(el.rfH, rect.h)
      }, bounds());
      ensureVisible();
    }

    /* ---------- tastiera ---------- */

    var ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

    function onKey(e) {
      if (!isOpen()) return;
      var tag = document.activeElement && document.activeElement.tagName;
      var inField = tag === 'INPUT';

      if (e.key === 'Escape') { close(); stop(e); return; }
      if (e.key === 'Enter') { apply(); stop(e); return; }

      var step = ARROWS[e.key];
      if (step && !inField) {
        var d = e.shiftKey ? 10 : 1;
        if (e.ctrlKey || e.metaKey) {
          // Ctrl + freccia: lato destro (← →) e lato in basso (↑ ↓)
          setRect({ x: rect.x, y: rect.y, w: rect.w + step[0] * d, h: rect.h + step[1] * d });
        } else {
          setRect({ x: rect.x + step[0] * d, y: rect.y + step[1] * d, w: rect.w, h: rect.h });
        }
        stop(e);
        return;
      }
      if (inField) { e.stopPropagation(); return; }   // le frecce nei campi cambiano il numero
      if (e.key === '+' || e.key === '=') { setLevel(level - 1); stop(e); return; }
      if (e.key === '-' || e.key === '_') { setLevel(level + 1); stop(e); return; }

      // tutto il resto (PagSu, frecce della pagina…) non deve arrivare sotto la finestra
      if (e.key !== 'Tab') e.stopPropagation();
    }

    function stop(e) {
      e.preventDefault();
      e.stopPropagation();
    }

    return {
      open: open,
      close: close,
      isOpen: isOpen,
      dragRect: dragRect,
      fitRect: fitRect
    };
  })();
})(window);
