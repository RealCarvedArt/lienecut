import { bbox } from './layout.js';
import { SHEET } from './protocol.js';
import { combineCuts, customCut, traceSheet } from './cut.js';

export function outerMargin(k) {
  return k.marginMm * (k.borderPosition === 'inside' ? 0 : k.borderPosition === 'center' ? .5 : 1);
}

export function outlinePath(contours) {
  const path = new Path2D();
  for (const c of contours) for (const poly of [c.outer, ...c.inners]) {
    poly.forEach((p, i) => i ? path.lineTo(p.x + .5, p.y + .5) : path.moveTo(p.x + .5, p.y + .5));
    if (!c.open) path.closePath();
  }
  return path;
}

function drawBitmap(g,k) {
  const b=bbox(k), w=k.sw*k.s*k.stretchX, h=k.sh*k.s*k.stretchY;
  g.save();
  g.translate(k.x+b.w/2,k.y+b.h/2);
  g.rotate(k.rot*Math.PI/180);
  g.imageSmoothingQuality='high';
  g.drawImage(k.bmp,-w/2,-h/2,w,h);
  g.restore();
}

// Trace only source alpha. Printable fill, crop and stroke must never feed back into the trace.
const mask = new OffscreenCanvas(SHEET.w,SHEET.h).getContext('2d',{willReadFrequently:true});
export function clearMask() { mask.clearRect(0,0,SHEET.w,SHEET.h); }
const cache = new WeakMap();
function autoCut(k, margin, holes, perf) {
  const key = [k.x,k.y,k.s,k.stretchX,k.stretchY,k.rot].join(',');
  let entry = cache.get(k);
  if (entry?.key !== key || entry.bmp !== k.bmp) {
    entry = {key,bmp:k.bmp,traces:new Map()};
    cache.set(k,entry);
  }
  const style = [margin,holes,perf].join(',');
  if (!entry.traces.has(style)) {
    clearMask();
    drawBitmap(mask,k);
    const result = traceSheet(mask.getImageData(0,0,SHEET.w,SHEET.h), {
      marginMm:margin, cutHoles:holes, overrides:perf ? {overcut:false} : {}
    });
    if (entry.traces.size >= 6) entry.traces.clear();
    entry.traces.set(style,result);
  }
  return entry.traces.get(style);
}

export function traceArtwork(items,settings) {
  const perf=settings.mode==='perf';
  const cuts=items.map(k => k.cutlines ? customCut(k) : autoCut(k,outerMargin(k),k.cutHoles,perf));
  return combineCuts(cuts,settings.knifePressure,perf);
}

export function drawStickers(g, items) {
  for (const k of items) {
    const width = k.marginMm * 300/25.4;
    const stroke = width && (k.borderColor || (k.borderPosition && k.borderPosition!=='outside'));
    if (!stroke && !k.crop && !k.fillColor) { if (!k.template) drawBitmap(g,k); continue; }
    g.save();
    try {
      if (k.crop || k.fillColor) {
        const cut = k.cutlines ? customCut(k) : autoCut(k,outerMargin(k),k.cutHoles,false);
        const path = outlinePath(cut.contours.filter(c=>!c.open));
        if (k.crop) g.clip(path,'evenodd');
        if (k.fillColor) { g.fillStyle=k.fillColor; g.fill(path,'evenodd'); }
      }
      const edge = stroke && outlinePath(k.template ? customCut(k).contours : autoCut(k,0,true,false).contours);
      if (stroke) {
        g.lineJoin='round';
        g.lineWidth=k.borderPosition==='center' ? width : 2*width;
        g.strokeStyle=k.borderColor ?? '#ffffff';
        if (k.borderPosition!=='inside' && k.borderPosition!=='center') {
          g.save();
          const outside = new Path2D(edge);
          outside.rect(0,0,SHEET.w,SHEET.h);
          g.clip(outside,'evenodd'); g.stroke(edge);
          g.restore();
        }
      }
      if (!k.template) drawBitmap(g,k);
      if (stroke && (k.borderPosition==='inside' || k.borderPosition==='center')) {
        if (k.borderPosition==='inside') g.clip(edge,'evenodd');
        g.stroke(edge);
      }
    } finally { g.restore(); }
  }
}
