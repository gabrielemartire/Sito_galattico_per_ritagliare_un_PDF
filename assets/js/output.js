/* Sito galattico — output
 * Ritaglio del canvas visibile, stampa e salvataggio su disco.
 * La stampa ha tre strade, in ordine di preferenza:
 *   1. finestra separata (evita i blocchi di window.print() dentro un iframe)
 *   2. iframe nascosto, se il popup è stato bloccato
 *   3. modale con l'immagine e il download, se anche l'iframe non collabora
 */
(function (global) {
  'use strict';

  var SitoGalattico = global.SitoGalattico;

  SitoGalattico.output = (function () {

    /* ---------- ritaglio ---------- */

    function crop(sourceCanvas, px) {
      if (!sourceCanvas || !px || px.w < 1 || px.h < 1) return null;
      var out = document.createElement('canvas');
      out.width = px.w;
      out.height = px.h;
      var ctx = out.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, px.w, px.h);
      ctx.drawImage(sourceCanvas, px.x, px.y, px.w, px.h, 0, 0, px.w, px.h);
      return out;
    }

    /* ---------- documento di stampa ---------- */

    /* Un ritaglio per foglio, nell'ordine ricevuto.
       opts.mode: 'real' stampa alle dimensioni reali in mm, 'fit' adatta al foglio.
       opts.sizes: [{w, h}] in millimetri, uno per ritaglio, richiesto da 'real'.
       opts.heading: titolo in cima a ogni foglio (vuoto = nessun titolo).
       opts.captions: [testo] didascalia sotto ogni ritaglio (vuota = nessuna). */
    function printDocument(dataUrls, title, opts) {
      opts = opts || {};
      var esc = SitoGalattico.util.escapeHtml;
      var real = opts.mode === 'real';
      var sizes = opts.sizes || [];
      var captions = opts.captions || [];
      var heading = String(opts.heading || '').trim();

      var sheets = dataUrls.map(function (url, i) {
        var mm = sizes[i];
        var style = (real && mm && mm.w && mm.h)
          ? ' style="width:' + mm.w + 'mm;height:' + mm.h + 'mm"'
          : '';
        var cap = String(captions[i] || '').trim();
        return '<div class="sheet">' +
          (heading ? '<h1>' + esc(heading) + '</h1>' : '') +
          '<figure><img src="' + url + '" alt=""' + style + '>' +
          (cap ? '<figcaption>' + esc(cap) + '</figcaption>' : '') +
          '</figure></div>';
      }).join('');

      // @page senza margini: il browser non ha spazio per intestazione e piè di pagina
      // (indirizzo «about:blank», data, numeri). Il margine bianco lo fa ogni foglio.
      return '<!DOCTYPE html><html lang="it"><head><meta charset="utf-8">' +
        '<title>' + esc(heading || title) + '</title><style>' +
        '@page{margin:0}' +
        'html,body{margin:0;padding:0;background:#fff;color:#000}' +
        'body{font-family:Archivo,"Helvetica Neue",Helvetica,Arial,sans-serif}' +
        '.sheet{box-sizing:border-box;padding:' + SitoGalattico.PAPER.margin + 'mm;' +
          'page-break-after:always;break-after:page}' +
        '.sheet:last-child{page-break-after:auto;break-after:auto}' +
        'h1{margin:0 0 6mm;font-size:14pt;font-weight:700;line-height:1.25}' +
        'figure{display:table;margin:0 auto}' +
        'figcaption{display:table-caption;caption-side:bottom;padding-top:3mm;' +
          'font-size:10.5pt;line-height:1.35;text-align:center}' +
        'img{display:block;margin:0 auto}' +
        (real ? 'img{max-width:none}' : 'img{max-width:100%;height:auto}') +
        '</style></head><body>' + sheets + '</body></html>';
    }

    /* ---------- stampa ---------- */

    /* canvases: un singolo canvas oppure un elenco di canvas */
    function print(canvases, opts) {
      opts = opts || {};
      var list = canvases.length ? canvases : [canvases];
      var dataUrls = list.map(function (c) { return c.toDataURL('image/png'); });
      var html = printDocument(dataUrls, opts.title || 'Sito galattico — ritagli', {
        mode: opts.mode,
        sizes: opts.sizes,
        heading: opts.heading,
        captions: opts.captions
      });
      var report = opts.onRoute || function () {};
      var blocked = opts.onBlocked || function () {};

      // 1 — finestra separata
      var win = null;
      try { win = global.open('', '_blank'); } catch (err) { win = null; }
      if (win && win.document) {
        win.document.open();
        win.document.write(html);
        win.document.close();

        var fire = function () {
          try { win.focus(); win.print(); } catch (err) { console.warn('[sito-galattico]', err); }
        };
        var pending = 0;
        var images = win.document.images;
        for (var i = 0; i < images.length; i++) {
          if (!images[i].complete) {
            pending++;
            images[i].onload = images[i].onerror = function () {
              if (--pending === 0) global.setTimeout(fire, 80);
            };
          }
        }
        if (!pending) global.setTimeout(fire, 120);
        report('window');
        return;
      }

      // 2 — iframe nascosto
      printViaIframe(html, function (ok) {
        if (ok) report('iframe');
        else blocked(dataUrls);   // 3 — finestra di dialogo con anteprime e download
      });
    }

    function printViaIframe(html, done) {
      var settled = false;
      var frame = document.createElement('iframe');
      frame.setAttribute('aria-hidden', 'true');
      frame.style.cssText = 'position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0';

      var finish = function (ok, keep) {
        if (settled) return;
        settled = true;
        if (!keep && frame.parentNode) frame.remove();
        done(ok);
      };

      frame.onload = function () {
        if (settled) return;
        try {
          frame.contentWindow.focus();
          frame.contentWindow.print();
          // l'iframe resta vivo il tempo del dialogo di stampa, poi sparisce
          global.setTimeout(function () { if (frame.parentNode) frame.remove(); }, 60000);
          finish(true, true);
        } catch (err) {
          console.warn('[sito-galattico]', err);
          finish(false);
        }
      };

      document.body.appendChild(frame);

      if ('srcdoc' in frame) {
        frame.srcdoc = html;
      } else {
        try {
          var d = frame.contentWindow.document;
          d.open(); d.write(html); d.close();
          frame.onload();
        } catch (err) {
          finish(false);
          return;
        }
      }

      // se onload non arriva mai, non restiamo ad aspettare in eterno
      global.setTimeout(function () { finish(false); }, 3000);
    }

    /* ---------- salvataggio ---------- */

    function downloadUrl(href, filename) {
      var a = document.createElement('a');
      a.href = href;
      a.download = filename;
      a.rel = 'noopener';
      document.body.appendChild(a);
      a.click();
      a.remove();
    }

    function download(canvas, filename) {
      var save = function (href, revoke) {
        var a = document.createElement('a');
        a.href = href;
        a.download = filename;
        a.rel = 'noopener';
        document.body.appendChild(a);
        a.click();
        a.remove();
        if (revoke) global.setTimeout(function () { URL.revokeObjectURL(href); }, 10000);
      };

      if (canvas.toBlob) {
        canvas.toBlob(function (blob) {
          if (blob && global.URL && URL.createObjectURL) save(URL.createObjectURL(blob), true);
          else save(canvas.toDataURL('image/png'), false);
        }, 'image/png');
      } else {
        save(canvas.toDataURL('image/png'), false);
      }
    }

    return { crop: crop, print: print, download: download, downloadUrl: downloadUrl, printDocument: printDocument };
  })();
})(window);
