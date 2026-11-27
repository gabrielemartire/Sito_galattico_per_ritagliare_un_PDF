/* Sito galattico — zoom
 * Ingrandisce la pagina dentro l'area del documento, che diventa scorrevole.
 * Il livello è relativo a «Adatta» (1 = la pagina intera sta nel riquadro).
 * Si cambia la larghezza a schermo del canvas, non i suoi pixel: selezione,
 * righelli e ritaglio lavorano già su coordinate relative e restano esatti.
 */
(function (global) {
  'use strict';

  var SitoGalattico = global.SitoGalattico;
  var clamp = SitoGalattico.util.clamp;

  var MIN = 1;
  var MAX = 8;
  var STEP = 1.25;          // ogni clic su + o − moltiplica o divide per questo
  var FIT_HEIGHT = 0.72;    // a «Adatta» la pagina non supera il 72% dell'altezza della finestra

  SitoGalattico.zoom = (function () {
    var bus = SitoGalattico.emitter();
    var stage = null, holder = null, canvas = null;
    var level = 1;

    function mount(refs) {
      stage = refs.stage;
      holder = refs.holder;
      canvas = refs.canvas;

      // Ctrl/Cmd + rotella, e il pizzico del trackpad (che arriva come ctrl + rotella)
      stage.addEventListener('wheel', function (e) {
        if (!(e.ctrlKey || e.metaKey) || holder.hidden) return;
        e.preventDefault();
        zoomBy(Math.exp(-e.deltaY * 0.01), { x: e.clientX, y: e.clientY });
      }, { passive: false });

      global.addEventListener('resize', function () { apply(); });
    }

    /* larghezza a schermo della pagina intera dentro il riquadro */
    function fitWidth() {
      if (!canvas || !canvas.width) return 0;
      var cs = global.getComputedStyle(stage);
      var availW = stage.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      var availH = global.innerHeight * FIT_HEIGHT;
      var k = Math.min(availW / canvas.width, availH / canvas.height, 1);
      return Math.max(1, canvas.width * k);
    }

    /* anchor: punto a schermo che deve restare fermo (di solito il puntatore) */
    function apply(anchor) {
      if (!canvas || !canvas.width) return;
      var before = holder.getBoundingClientRect();
      if (!anchor) {
        var sr = stage.getBoundingClientRect();
        anchor = { x: sr.left + sr.width / 2, y: sr.top + sr.height / 2 };
      }
      var fx = before.width ? (anchor.x - before.left) / before.width : 0.5;
      var fy = before.height ? (anchor.y - before.top) / before.height : 0.5;

      holder.style.width = Math.round(fitWidth() * level) + 'px';
      stage.classList.toggle('zoomed', level > 1);

      var after = holder.getBoundingClientRect();
      stage.scrollLeft += (after.left + fx * after.width) - anchor.x;
      stage.scrollTop += (after.top + fy * after.height) - anchor.y;

      bus.emit('change', { level: level });
    }

    function set(next, anchor) {
      next = clamp(next, MIN, MAX);
      if (Math.abs(next - 1) < 0.02) next = 1;   // vicino ad «Adatta»: si aggancia
      if (next === level) return false;
      level = next;
      apply(anchor);
      return true;
    }

    function zoomBy(factor, anchor) { return set(level * factor, anchor); }

    return {
      on: bus.on,
      mount: mount,
      refresh: function () { apply(); },
      zoomIn: function () { return zoomBy(STEP); },
      zoomOut: function () { return zoomBy(1 / STEP); },
      fit: function () { return set(1); },
      reset: function () { level = 1; apply(); },
      get: function () { return level; }
    };
  })();
})(window);
