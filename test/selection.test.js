/* Test della geometria di selezione: `node test/selection.test.js`. Nessuna dipendenza. */
const fs = require('fs');
const path = require('path').join(__dirname, '..', 'assets', 'js') + require('path').sep;

function makeEl(){ const h={}; return {
  handlers:h, classList:{add(){},remove(){}}, style:{},
  addEventListener(n,f){ (h[n]||(h[n]=[])).push(f); },
  setPointerCapture(){}, releasePointerCapture(){},
}; }

const win = { addEventListener(){}, setTimeout, document:{ createElement:()=>({getContext:()=>({})}) } };
win.window = win;
global.window = win; global.document = win.document;
new Function('window','document','global', fs.readFileSync(path+'core.js','utf8')+fs.readFileSync(path+'selection.js','utf8'))(win, win.document, win);

const S = win.SitoGalattico.selection;
const overlay = makeEl(), rectEl = makeEl();
const canvas = { width:800, height:1132, getBoundingClientRect:()=>({left:0,top:0,width:400,height:566}) };
S.mount({overlay, rectEl, canvas});
S.setEnabled(true);

const events = [];
['change','commit','clear','toosmall','tap'].forEach(n=>S.on(n,p=>events.push(n)));
const fire=(n,x,y)=>overlay.handlers[n].forEach(f=>f({clientX:x,clientY:y,pointerId:1,preventDefault(){}}));
const drag=(x1,y1,x2,y2)=>{ fire('pointerdown',x1,y1); fire('pointermove',x2,y2); fire('pointerup',x2,y2); };

const eq=(label,got,want)=>{
  const ok = JSON.stringify(got)===JSON.stringify(want);
  console.log((ok?'PASS  ':'FAIL  ')+label, ok?'':'\n  got  '+JSON.stringify(got)+'\n  want '+JSON.stringify(want));
  if(!ok) process.exitCode=1;
};

drag(100,100,300,400);
eq('nuova selezione -> px', S.get().px, {x:200,y:200,w:400,h:600});

// trascinamento interno: sposta di +20,+20 client px = +40,+40 px canvas
fire('pointerdown',200,300); fire('pointermove',220,320); fire('pointerup',220,320);
eq('spostamento riquadro', S.get().px, {x:240,y:240,w:400,h:600});

// angolo in basso a destra (320,420 client) afferrato e portato a 360,480
fire('pointerdown',320,420); fire('pointermove',360,480); fire('pointerup',360,480);
eq('ridimensionamento da angolo', S.get().px, {x:240,y:240,w:480,h:720});

// clamp: non deve uscire dal canvas
drag(380,540,10000,10000);
const p=S.get().px;
eq('clamp entro il canvas', [p.x+p.w<=canvas.width, p.y+p.h<=canvas.height], [true,true]);

// selezione microscopica -> scartata
events.length=0;
drag(50,50,52,52);
eq('area troppo piccola -> nessuna selezione', [S.isEmpty(), events.includes('toosmall')], [true,true]);

// frecce da tastiera: spostamento di 1 px e clamp ai bordi
drag(100,100,300,400);
const before = S.get().px;
S.nudge(5, -3);
eq('nudge sposta di pochi pixel', S.get().px, {x:before.x+5, y:before.y-3, w:before.w, h:before.h});

S.nudge(-100000, -100000);
const atEdge = S.get().px;
eq('nudge non esce dalla pagina', [atEdge.x, atEdge.y], [0, 0]);
eq('nudge conserva le dimensioni', [atEdge.w, atEdge.h], [before.w, before.h]);

// Ctrl + frecce: lato destro e lato in basso
S.setPx({x:100,y:100,w:200,h:300});
eq('setPx in pixel interi', S.get().px, {x:100,y:100,w:200,h:300});
S.resizeBy(-1, 0);
eq('Ctrl+← toglie 1 px a destra', S.get().px, {x:100,y:100,w:199,h:300});
S.resizeBy(0, 10);
eq('Ctrl+Shift+↓ aggiunge 10 px in basso', S.get().px, {x:100,y:100,w:199,h:310});
S.resizeBy(100000, 100000);
eq('ridimensionamento fermo al bordo pagina', S.get().px, {x:100,y:100,w:700,h:1032});
S.resizeBy(-100000, 0);
eq('ridimensionamento non scende sotto il minimo', S.get().px.w, 8);
S.setPx({x:100,y:100,w:200,h:300});
S.nudge(1, 0); S.nudge(1, 0); S.nudge(1, 0);
eq('tre frecce = esattamente 3 px', S.get().px, {x:103,y:100,w:200,h:300});

// clic dentro la selezione senza trascinare -> tap, la selezione non si muove
events.length=0;
const r0 = S.get().px;   // in client: x 51.5..151.5, y 50..200
fire('pointerdown',100,120); fire('pointermove',101,121); fire('pointerup',101,121);
eq('clic dentro -> tap', events.includes('tap'), true);
eq('il clic non sposta la selezione', S.get().px, r0);

// lato destro afferrato (client x = 151.5) e portato a 171.5: solo la larghezza cambia
S.setPx({x:100,y:100,w:200,h:300});   // client: x 50..150, y 50..200
fire('pointerdown',150,120); fire('pointermove',170,125); fire('pointerup',170,125);
eq('trascinamento del lato destro', S.get().px, {x:100,y:100,w:240,h:300});
fire('pointerdown',100,200); fire('pointermove',100,180); fire('pointerup',100,180);
eq('trascinamento del lato in basso', S.get().px, {x:100,y:100,w:240,h:260});
fire('pointerdown',50,150); fire('pointermove',60,150); fire('pointerup',60,150);
eq('trascinamento del lato sinistro', S.get().px, {x:120,y:100,w:220,h:260});

S.clear();
eq('clear -> vuota', S.isEmpty(), true);
eq('nudge senza selezione non fa nulla', S.nudge(5, 5), false);
