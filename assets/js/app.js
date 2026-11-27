/* Sito galattico — app
 * Collega DOM, view, selection e output, e tiene aggiornato lo stato a schermo.
 */
(function (global) {
  'use strict';

  var SitoGalattico = global.SitoGalattico;
  var $ = SitoGalattico.util.$;
  var view = SitoGalattico.view;
  var selection = SitoGalattico.selection;
  var output = SitoGalattico.output;
  var zoom = SitoGalattico.zoom;
  var refine = SitoGalattico.refine;

  var el = {};
  var lastCrop = null;
  var queue = [];          // ritagli in attesa di stampa
  var blockedUrls = [];    // usati dalla finestra di dialogo di emergenza
  var pendingNames = [];   // nomi file dei ritagli mandati in stampa

  document.addEventListener('DOMContentLoaded', function () {
    cacheDom();
    configurePdfJs();

    view.mount(el.viewCanvas);
    selection.mount({ overlay: el.overlay, rectEl: el.selRect, canvas: el.viewCanvas });
    zoom.mount({ stage: el.stage, holder: el.holder, canvas: el.viewCanvas });

    wireFile();
    wirePager();
    wireRotation();
    wireSelection();
    wireActions();
    wireQueue();
    wireScale();
    wireModal();
    wireZoom();
    wireKeyboard();

    updatePager();
    updateMeta();
    updatePaper();
    renderQueue();
  });

  function cacheDom() {
    ['fileInput', 'fileName', 'status', 'prevBtn', 'nextBtn', 'pageCount',
      'rotRange', 'degOut', 'rotReset', 'rotLeft', 'rotRight',
      'stage', 'holder', 'empty', 'viewCanvas',
      'overlay', 'selRect', 'preview', 'mPage', 'mRot', 'mSize', 'mMm',
      'addBtn', 'printBtn', 'downloadBtn', 'clearBtn',
      'zoomIn', 'zoomOut', 'zoomFit',
      'scaleReal', 'scaleFit', 'paper', 'paperCrop', 'paperNote',
      'queuePanel', 'queueList', 'queueCount', 'sheetTitle',
      'printAllBtn', 'downloadAllBtn', 'clearQueueBtn',
      'modal', 'modalShots', 'modalDownload', 'modalClose'
    ].forEach(function (id) { el[id] = $(id); });
  }

  function configurePdfJs() {
    if (!global.pdfjsLib) {
      setStatus('PDF.js non è stato caricato: serve una connessione alla prima apertura della pagina.', 'err');
      return;
    }
    global.pdfjsLib.GlobalWorkerOptions.workerSrc =
      'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  }

  /* ---------------- stato a schermo ---------------- */

  function setStatus(message, kind) {
    el.status.textContent = message;
    el.status.className = 'status' + (kind ? ' ' + kind : '');
  }

  function updatePager() {
    var n = view.getNumPages();
    if (!n) {
      el.pageCount.textContent = '— / —';
      el.prevBtn.disabled = el.nextBtn.disabled = true;
      return;
    }
    el.pageCount.textContent = 'pag. ' + view.getPageNumber() + ' / ' + n;
    el.prevBtn.disabled = view.getPageNumber() <= 1;
    el.nextBtn.disabled = view.getPageNumber() >= n;
  }

  function updateMeta() {
    var n = view.getNumPages();
    el.mPage.textContent = n ? (view.getPageNumber() + ' / ' + n) : '—';
    el.mRot.textContent = view.getAngle().toFixed(1) + '°';

    var s = selection.get();
    if (!s || !s.px) {
      el.mSize.textContent = '—';
      el.mMm.textContent = '—';
      return;
    }
    el.mSize.textContent = s.px.w + ' × ' + s.px.h + ' px';
    var mm = millimetres(s.px);
    el.mMm.textContent = mm ? ('≈ ' + mm.w + ' × ' + mm.h + ' mm') : '—';
  }

  function millimetres(px) {
    var ppp = view.getPxPerPoint();
    if (!ppp) return null;
    return {
      w: Math.round(SitoGalattico.util.pxToMm(px.w, ppp)),
      h: Math.round(SitoGalattico.util.pxToMm(px.h, ppp))
    };
  }

  function setActionsEnabled(on) {
    el.addBtn.disabled = el.printBtn.disabled =
      el.downloadBtn.disabled = el.clearBtn.disabled = !on;
  }

  function resetPreview() {
    lastCrop = null;
    el.preview.innerHTML = '<span class="none">Nessuna selezione.</span>';
    setActionsEnabled(false);
    updateMeta();
    updatePaper();
  }

  /* ---------------- scala di stampa ---------------- */

  function printMode() {
    return el.scaleFit.checked ? 'fit' : 'real';
  }

  function wireScale() {
    [el.scaleReal, el.scaleFit].forEach(function (radio) {
      radio.addEventListener('change', function () {
        updatePaper();
        setStatus(printMode() === 'real'
          ? 'Stampa a dimensione reale: il ritaglio esce nella misura indicata.'
          : 'Stampa adattata: il ritaglio viene ingrandito fino a riempire il foglio.');
      });
    });
  }

  /* Anteprima: dove finisce il ritaglio su un foglio A4, alla scala scelta. */
  function updatePaper() {
    var paper = SitoGalattico.PAPER;
    var s = selection.get();
    var mm = s && s.px ? millimetres(s.px) : null;

    if (!mm || !mm.w || !mm.h) {
      el.paperCrop.hidden = true;
      el.paper.classList.remove('landscape');
      el.paperNote.className = 'paper-note';
      el.paperNote.textContent = "Seleziona un'area per vedere come esce sul foglio.";
      return;
    }

    var real = printMode() === 'real';
    var fitsPortrait = mm.w <= paper.printable(false).w && mm.h <= paper.printable(false).h;
    var fitsLandscape = mm.w <= paper.printable(true).w && mm.h <= paper.printable(true).h;
    var landscape = !fitsPortrait && fitsLandscape;

    var sheet = paper.size(landscape);
    var printable = paper.printable(landscape);
    var shown = { w: mm.w, h: mm.h };

    if (!real) {
      // adattato: si ingrandisce (o riduce) fino al limite dell'area stampabile
      var k = Math.min(printable.w / mm.w, printable.h / mm.h);
      shown = { w: Math.round(mm.w * k), h: Math.round(mm.h * k) };
    }

    var over = real && !fitsPortrait && !fitsLandscape;
    var wPct = Math.min(100, shown.w / sheet.w * 100);
    var hPct = Math.min(100, shown.h / sheet.h * 100);

    el.paper.classList.toggle('landscape', landscape);
    el.paperCrop.hidden = false;
    el.paperCrop.classList.toggle('over', over);
    el.paperCrop.style.width = wPct + '%';
    el.paperCrop.style.height = hPct + '%';
    el.paperCrop.style.left = ((100 - wPct) / 2) + '%';
    el.paperCrop.style.top = ((100 - hPct) / 2) + '%';

    var note;
    if (over) {
      note = shown.w + ' × ' + shown.h + ' mm: più grande di un ' + paper.name +
        ' (' + printable.w + ' × ' + printable.h + ' mm stampabili), i bordi verranno tagliati. ' +
        'Usa «Adatta al foglio» o riduci la selezione.';
    } else if (real) {
      note = 'Esce ' + shown.w + ' × ' + shown.h + ' mm su ' + paper.name +
        (landscape ? ', in orizzontale.' : '.');
    } else {
      note = 'Ingrandito a ' + shown.w + ' × ' + shown.h + ' mm su ' + paper.name +
        (landscape ? ', in orizzontale.' : '.') +
        ' Reale: ' + mm.w + ' × ' + mm.h + ' mm.';
    }
    el.paperNote.className = 'paper-note' + (over ? ' warn' : '');
    el.paperNote.textContent = note;
  }

  /* ---------------- documento ---------------- */

  function wireFile() {
    el.fileInput.addEventListener('change', function () {
      var file = el.fileInput.files && el.fileInput.files[0];
      if (file) view.openFile(file);
      el.fileInput.value = '';   // stesso file due volte di fila: deve ricaricare
    });

    ['dragenter', 'dragover'].forEach(function (evt) {
      el.stage.addEventListener(evt, function (e) {
        e.preventDefault();
        el.stage.classList.add('drop');
      });
    });
    ['dragleave', 'drop'].forEach(function (evt) {
      el.stage.addEventListener(evt, function (e) {
        e.preventDefault();
        el.stage.classList.remove('drop');
      });
    });
    el.stage.addEventListener('drop', function (e) {
      var file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (file) view.openFile(file);
    });

    view.on('loading', function (info) {
      el.fileName.textContent = info.name;
      setStatus('Caricamento del PDF…');
    });

    view.on('loaded', function (info) {
      el.rotRange.value = '0';
      el.rotRange.disabled = false;
      el.rotReset.disabled = false;
      el.rotLeft.disabled = false;
      el.rotRight.disabled = false;
      el.degOut.textContent = '0.0°';
      selection.clear();
      resetPreview();
      queue = [];
      renderQueue();
      zoom.reset();
      setStatus('PDF caricato: ' + info.numPages +
        (info.numPages === 1 ? ' pagina.' : ' pagine.'), 'ok');
    });

    view.on('rendered', function () {
      el.holder.hidden = false;
      el.empty.style.display = 'none';
      selection.setEnabled(true);
      zoom.refresh();
      updatePager();
      updateMeta();
    });

    view.on('page', updatePager);
    view.on('composed', function () { zoom.refresh(); });   // la rotazione cambia le misure

    view.on('error', function (info) {
      setStatus(info.message, 'err');
    });
  }

  /* ---------------- pagine ---------------- */

  function wirePager() {
    el.prevBtn.addEventListener('click', function () {
      if (view.prev()) afterPageChange();
    });
    el.nextBtn.addEventListener('click', function () {
      if (view.next()) afterPageChange();
    });
  }

  function afterPageChange() {
    selection.clear();
    resetPreview();
    setStatus('Pagina ' + view.getPageNumber() + ' di ' + view.getNumPages() + '.');
  }

  /* ---------------- rotazione ---------------- */

  function wireRotation() {
    el.rotRange.addEventListener('input', function () {
      var changed = view.setFine(el.rotRange.value);
      el.degOut.textContent = view.getFine().toFixed(1) + '°';
      if (changed) invalidateForRotation();
    });

    el.rotLeft.addEventListener('click', function () { turn(-1); });
    el.rotRight.addEventListener('click', function () { turn(1); });

    el.rotReset.addEventListener('click', function () {
      el.rotRange.value = '0';
      var changed = view.resetRotation();
      el.degOut.textContent = '0.0°';
      if (changed) invalidateForRotation();
      setStatus('Rotazione azzerata.');
    });
  }

  function turn(dir) {
    view.rotate90(dir);
    invalidateForRotation();
    setStatus('Pagina ruotata: ' + view.getAngle().toFixed(1) + '°.');
  }

  /* Dopo una rotazione le vecchie coordinate non valgono più: si ricomincia. */
  function invalidateForRotation() {
    if (!selection.isEmpty()) {
      selection.clear();
      resetPreview();
      setStatus('Rotazione cambiata: la selezione è stata annullata.');
    } else {
      updateMeta();
    }
  }

  /* ---------------- selezione ---------------- */

  function wireSelection() {
    selection.on('change', function () {
      updateMeta();
      updatePaper();
    });

    selection.on('commit', function (s) {
      buildPreview(s);
      var mm = millimetres(s.px);
      setStatus('Selezione: ' + s.px.w + ' × ' + s.px.h + ' px' +
        (mm ? ' (≈ ' + mm.w + ' × ' + mm.h + ' mm su carta)' : '') + '.', 'ok');
    });

    selection.on('toosmall', function () {
      resetPreview();
      setStatus("Selezione troppo piccola: riprova trascinando un'area più grande.");
    });

    selection.on('clear', function () {
      updateMeta();
      updatePaper();
    });
  }

  function buildPreview(s) {
    lastCrop = output.crop(el.viewCanvas, s.px);
    if (!lastCrop) { resetPreview(); return; }

    var img = new Image();
    img.alt = 'Anteprima del ritaglio selezionato';
    img.src = lastCrop.toDataURL('image/png');
    el.preview.innerHTML = '';
    el.preview.appendChild(img);

    setActionsEnabled(true);
    updateMeta();
    updatePaper();
  }

  function currentCrop() {
    var s = selection.get();
    if (!s || !s.px) return null;
    // si ritaglia sempre dal canvas ruotato: si stampa quello che si vede
    lastCrop = output.crop(el.viewCanvas, s.px);
    return lastCrop;
  }

  function cropFileName(px) {
    if (!px) {
      var s = selection.get();
      px = s && s.px ? s.px : { w: 0, h: 0 };
    }
    var angle = view.getAngle();
    return view.getDocName() +
      '_p' + view.getPageNumber() +
      (angle ? '_rot' + angle.toFixed(1) : '') +
      '_' + px.w + 'x' + px.h + '.png';
  }

  /* ---------------- azioni ---------------- */

  function wireActions() {
    el.addBtn.addEventListener('click', function () {
      var canvas = currentCrop();
      if (!canvas) return;
      var s = selection.get();

      queue.push({
        canvas: canvas,
        dataUrl: canvas.toDataURL('image/png'),
        name: cropFileName(),
        page: view.getPageNumber(),
        w: s.px.w,
        h: s.px.h,
        mm: millimetres(s.px),
        // da dove viene, per poterlo rifinire dopo
        src: {
          page: view.getPageNumber(),
          quarter: view.getQuarter(),
          fine: view.getFine(),
          px: { x: s.px.x, y: s.px.y, w: s.px.w, h: s.px.h }
        }
      });

      selection.clear();
      resetPreview();
      renderQueue();
      setStatus('Aggiunto alla lista: ' + queue.length +
        (queue.length === 1 ? ' ritaglio in attesa di stampa.' : ' ritagli in attesa di stampa.'), 'ok');
    });

    el.printBtn.addEventListener('click', function () {
      var canvas = currentCrop();
      if (!canvas) return;
      pendingNames = [cropFileName()];
      var mm = millimetres(selection.get().px);

      output.print(canvas, {
        title: view.getDocName() + ' — ritaglio p.' + view.getPageNumber(),
        mode: printMode(),
        sizes: [mm],
        heading: el.sheetTitle.value,
        onRoute: function (route) {
          setStatus(route === 'window'
            ? 'Finestra di stampa aperta.'
            : 'Popup bloccato: stampa avviata direttamente da questa pagina.', 'ok');
        },
        onBlocked: openModal
      });
    });

    el.downloadBtn.addEventListener('click', function () {
      var canvas = currentCrop();
      if (!canvas) return;
      var name = cropFileName();
      output.download(canvas, name);
      setStatus('Immagine salvata: ' + name, 'ok');
    });

    el.clearBtn.addEventListener('click', function () {
      selection.clear();
      resetPreview();
      setStatus('Selezione annullata.');
    });
  }

  /* ---------------- rifinitura dei ritagli in lista ---------------- */

  function describePx(px) {
    var mm = millimetres(px);
    return px.w + ' × ' + px.h + ' px' + (mm ? ' · ≈ ' + mm.w + ' × ' + mm.h + ' mm' : '');
  }

  /* Riporta a schermo la pagina e la rotazione da cui viene un ritaglio. */
  function showSource(src, done) {
    var samePage = view.getPageNumber() === src.page;
    var sameRot = view.getQuarter() === src.quarter && view.getFine() === src.fine;
    if (samePage && sameRot) { done(); return; }

    if (!selection.isEmpty()) { selection.clear(); resetPreview(); }
    view.setRotation(src.quarter, src.fine);
    el.rotRange.value = String(src.fine);
    el.degOut.textContent = view.getFine().toFixed(1) + '°';
    updateMeta();

    if (samePage) { done(); return; }
    setStatus('Apro la pagina ' + src.page + ' per rifinire il ritaglio…');
    view.once('rendered', done);
    view.goTo(src.page);
  }

  function refineQueueItem(i) {
    var item = queue[i];
    if (!item || !item.src) return;
    showSource(item.src, function () {
      refine.open({
        canvas: el.viewCanvas,
        rect: item.src.px,
        title: 'Rifinisci il ritaglio ' + (i + 1) + ' (pag. ' + item.page + ')',
        describe: describePx,
        onApply: function (px) {
          var canvas = output.crop(el.viewCanvas, px);
          if (!canvas) return;
          item.canvas = canvas;
          item.dataUrl = canvas.toDataURL('image/png');
          item.name = cropFileName(px);
          item.w = px.w;
          item.h = px.h;
          item.mm = millimetres(px);
          item.src.px = { x: px.x, y: px.y, w: px.w, h: px.h };
          renderQueue();
          setStatus('Ritaglio ' + (i + 1) + ' rifinito: ' + describePx(px) + '.', 'ok');
        }
      });
    });
  }

  /* ---------------- zoom ---------------- */

  function wireZoom() {
    el.zoomIn.addEventListener('click', function () { zoom.zoomIn(); });
    el.zoomOut.addEventListener('click', function () { zoom.zoomOut(); });
    el.zoomFit.addEventListener('click', function () { zoom.fit(); });
    zoom.on('change', updateZoom);
    updateZoom();
  }

  function updateZoom() {
    var on = view.hasDocument();
    var level = zoom.get();
    el.zoomFit.textContent = Math.round(level * 100) + '%';
    el.zoomFit.title = level > 1 ? 'Torna a pagina intera' : 'Pagina intera';
    el.zoomOut.disabled = !on || level <= 1;
    el.zoomFit.disabled = !on || level <= 1;
    el.zoomIn.disabled = !on || level >= 8;
  }

  /* ---------------- lista dei ritagli ---------------- */

  function wireQueue() {
    el.printAllBtn.addEventListener('click', function () {
      if (!queue.length) return;
      pendingNames = queue.map(function (item) { return item.name; });

      output.print(queue.map(function (item) { return item.canvas; }), {
        title: view.getDocName() + ' — ' + queue.length + ' ritagli',
        mode: printMode(),
        sizes: queue.map(function (item) { return item.mm; }),
        heading: el.sheetTitle.value,
        captions: queue.map(function (item) { return item.caption || ''; }),
        onRoute: function (route) {
          setStatus((route === 'window'
            ? 'Finestra di stampa aperta: '
            : 'Popup bloccato, stampa avviata da questa pagina: ') +
            queue.length + (queue.length === 1 ? ' foglio.' : ' fogli.'), 'ok');
        },
        onBlocked: openModal
      });
    });

    el.downloadAllBtn.addEventListener('click', function () {
      if (!queue.length) return;
      queue.forEach(function (item, i) {
        global.setTimeout(function () { output.download(item.canvas, item.name); }, i * 350);
      });
      setStatus('Salvataggio di ' + queue.length +
        (queue.length === 1 ? ' immagine…' : ' immagini…'), 'ok');
    });

    el.clearQueueBtn.addEventListener('click', function () {
      queue = [];
      renderQueue();
      setStatus('Lista svuotata.');
    });

    el.queueList.addEventListener('click', function (e) {
      var fig = e.target.closest ? e.target.closest('figure') : null;
      var btn = e.target.closest ? e.target.closest('.remove') : null;
      if (e.target.tagName === 'INPUT') return;   // si sta scrivendo la didascalia
      if (fig && !btn) {
        refineQueueItem(parseInt(fig.getAttribute('data-index'), 10));
        return;
      }
      if (!btn) return;
      var i = parseInt(btn.getAttribute('data-index'), 10);
      if (isNaN(i)) return;
      queue.splice(i, 1);
      renderQueue();
      setStatus(queue.length ? 'Ritaglio rimosso dalla lista.' : 'Lista svuotata.');
    });
  }

  function renderQueue() {
    el.queuePanel.hidden = queue.length === 0;
    el.queueCount.textContent = queue.length;
    el.queueList.innerHTML = '';

    queue.forEach(function (item, i) {
      var fig = document.createElement('figure');
      fig.setAttribute('data-index', i);
      fig.title = item.src ? 'Clicca per rifinire il ritaglio' : '';
      if (item.src) fig.className = 'refinable';

      var img = new Image();
      img.src = item.dataUrl;
      img.alt = 'Ritaglio ' + (i + 1) + ', pagina ' + item.page;

      var cap = document.createElement('figcaption');
      cap.textContent = 'pag. ' + item.page +
        (item.mm ? ' · ' + item.mm.w + '×' + item.mm.h + ' mm' : ' · ' + item.w + '×' + item.h + ' px');

      var rm = document.createElement('button');
      rm.className = 'remove';
      rm.type = 'button';
      rm.setAttribute('data-index', i);
      rm.setAttribute('aria-label', 'Rimuovi il ritaglio ' + (i + 1));
      rm.textContent = '×';

      var note = document.createElement('input');
      note.type = 'text';
      note.className = 'caption';
      note.value = item.caption || '';
      note.placeholder = 'Didascalia';
      note.maxLength = 200;
      note.setAttribute('aria-label', 'Didascalia del ritaglio ' + (i + 1));
      note.addEventListener('input', function () { item.caption = note.value; });

      fig.appendChild(img);
      fig.appendChild(cap);
      fig.appendChild(note);
      fig.appendChild(rm);
      el.queueList.appendChild(fig);
    });
  }

  /* ---------------- modale di emergenza ---------------- */

  function openModal(dataUrls) {
    blockedUrls = [].concat(dataUrls);
    el.modalShots.innerHTML = '';
    blockedUrls.forEach(function (url, i) {
      var img = new Image();
      img.src = url;
      img.alt = 'Anteprima del ritaglio ' + (i + 1);
      el.modalShots.appendChild(img);
    });
    el.modalDownload.textContent = blockedUrls.length > 1
      ? 'Scarica i ' + blockedUrls.length + ' PNG'
      : 'Scarica il PNG';
    el.modal.hidden = false;
    el.modalClose.focus();
    setStatus('Stampa bloccata dal browser: vedi le istruzioni a schermo.', 'err');
  }

  function closeModal() {
    el.modal.hidden = true;
    el.modalShots.innerHTML = '';
    blockedUrls = [];
  }

  function wireModal() {
    el.modalClose.addEventListener('click', closeModal);
    el.modal.addEventListener('click', function (e) {
      if (e.target === el.modal) closeModal();
    });
    el.modalDownload.addEventListener('click', function () {
      blockedUrls.forEach(function (url, i) {
        var name = pendingNames[i] || ('sito-galattico-ritaglio-' + (i + 1) + '.png');
        global.setTimeout(function () { output.downloadUrl(url, name); }, i * 350);
      });
    });
  }

  /* ---------------- tastiera ---------------- */

  var ARROWS = {
    ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1]
  };

  /* campi dove le frecce servono a muoversi nel testo */
  function isTextField(node) {
    if (!node) return false;
    if (node.tagName === 'TEXTAREA' || node.isContentEditable) return true;
    if (node.tagName !== 'INPUT') return false;
    return !/^(range|radio|checkbox|button|submit|reset|file|color)$/i.test(node.type);
  }

  function wireKeyboard() {
    // in cattura: le frecce arrivano qui prima che slider, pulsanti o pagina le usino
    global.addEventListener('keydown', function (e) {
      if (refine.isOpen()) return;   // la finestra di rifinitura ha le sue scorciatoie

      if (e.key === 'Escape') {
        if (!el.modal.hidden) { closeModal(); return; }
        if (!selection.isEmpty()) {
          selection.clear();
          resetPreview();
          setStatus('Selezione annullata.');
        }
        return;
      }

      var typing = isTextField(document.activeElement);
      if (!view.hasDocument()) return;

      // PagSu / PagGiù: cambio pagina, sempre
      if (e.key === 'PageUp' && view.prev()) { afterPageChange(); e.preventDefault(); return; }
      if (e.key === 'PageDown' && view.next()) { afterPageChange(); e.preventDefault(); return; }

      // con una selezione aperta le frecce sono sue, ovunque sia il focus
      // (slider, pulsanti, scelte), tranne dove si sta scrivendo
      var step0 = ARROWS[e.key];
      if (step0 && !typing && !selection.isEmpty()) {
        var d = e.shiftKey ? 10 : 1;   // Shift: 10 px alla volta
        if (e.ctrlKey || e.metaKey) {
          // Ctrl + frecce: ← → stringono e allargano il lato destro, ↑ ↓ quello in basso
          selection.resizeBy(step0[0] * d, step0[1] * d);
        } else {
          selection.nudge(step0[0] * d, step0[1] * d);
        }
        e.preventDefault();
        e.stopPropagation();
        return;
      }

      if (typing) return;
      var tag = document.activeElement && document.activeElement.tagName;
      if (tag === 'INPUT') return;   // senza selezione lo slider e le scelte usano le loro frecce

      // Invio: aggiunge il ritaglio alla lista
      if (e.key === 'Enter' && !el.addBtn.disabled) {
        el.addBtn.click();
        e.preventDefault();
        return;
      }

      // zoom: + e − ingrandiscono e rimpiccioliscono, 0 torna a pagina intera
      if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        if (e.key === '+' || e.key === '=') { zoom.zoomIn(); e.preventDefault(); return; }
        if (e.key === '-' || e.key === '_') { zoom.zoomOut(); e.preventDefault(); return; }
        if (e.key === '0') { zoom.fit(); e.preventDefault(); return; }
      }

      var step = ARROWS[e.key];
      if (!step) return;

      if (selection.isEmpty() && step[1] === 0 && !e.ctrlKey && !e.metaKey) {
        // senza selezione, sinistra/destra cambiano pagina
        if (step[0] < 0 ? view.prev() : view.next()) { afterPageChange(); e.preventDefault(); }
      }
    });
  }
})(window);
