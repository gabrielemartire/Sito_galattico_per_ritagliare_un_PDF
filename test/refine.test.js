/* Test della geometria di rifinitura: `node test/refine.test.js`. Nessuna dipendenza. */
const fs = require('fs');
const path = require('path').join(__dirname, '..', 'assets', 'js') + require('path').sep;

const win = { addEventListener(){}, document: { createElement: () => ({ getContext: () => ({}) }) }, setTimeout };
win.window = win;
global.window = win; global.document = win.document;
new Function('window', 'document', 'global',
  fs.readFileSync(path + 'core.js', 'utf8') + fs.readFileSync(path + 'refine.js', 'utf8')
)(win, win.document, win);

const R = win.SitoGalattico.refine;
const eq = (label, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label,
    ok ? '' : '\n  got  ' + JSON.stringify(got) + '\n  want ' + JSON.stringify(want));
  if (!ok) process.exitCode = 1;
};

const B = { x: 0, y: 0, w: 1000, h: 800 };
const r = { x: 100, y: 100, w: 200, h: 100 };
const none = { l: false, r: false, t: false, b: false };

eq('sposta tutto', R.dragRect(r, none, 5, -3, B), { x: 105, y: 97, w: 200, h: 100 });
eq('spostamento fermo al bordo', R.dragRect(r, none, -500, 0, B), { x: 0, y: 100, w: 200, h: 100 });
eq('lato sinistro', R.dragRect(r, { l: true }, -10, 0, B), { x: 90, y: 100, w: 210, h: 100 });
eq('lato destro', R.dragRect(r, { r: true }, 7, 0, B), { x: 100, y: 100, w: 207, h: 100 });
eq('lato alto', R.dragRect(r, { t: true }, 0, 20, B), { x: 100, y: 120, w: 200, h: 80 });
eq('angolo in basso a destra', R.dragRect(r, { r: true, b: true }, 3, 4, B), { x: 100, y: 100, w: 203, h: 104 });
eq('il lato sinistro non scavalca il destro', R.dragRect(r, { l: true }, 1000, 0, B), { x: 292, y: 100, w: 8, h: 100 });
eq('fitRect arrotonda e resta dentro', R.fitRect({ x: 990.4, y: -5, w: 50.6, h: 2 }, B), { x: 949, y: 0, w: 51, h: 8 });
