// Sheet raster -> PLT cut file. Pure (no DOM), so it runs in the browser and under node tests.
import { generateCutPath } from '../vendor/pixcut-trace/generate.ts';
import { encodePlt, pltStats, parsePlt } from '../vendor/pixcut-trace/plt.ts';
import { pathToPixels, pathToUnits } from '../vendor/pixcut-trace/transform.ts';
import { bbox } from './layout.js';
import { SHEET } from './protocol.js';

export const CUT_DEFAULTS = {
  marginMm: 1.5, // white border grown around each sticker's opaque pixels
  // Knife pressure, 1..100. The official app sends 42 for Liene sticker media (per popcornhax);
  // verified on our printer 2026-10-08: KP1 never lowers the blade.
  knifePressure: 42,
  cutHoles: false, // also cut along transparent holes inside a sticker
  alphaThreshold: 128,
};

export function validateCutSettings(o) {
  if (!Number.isInteger(o.knifePressure) || o.knifePressure < 1 || o.knifePressure > 100) throw new Error('Knife pressure must be an integer from 1 to 100.');
  if (!Number.isFinite(o.marginMm) || o.marginMm < 0 || o.marginMm > 10) throw new Error('White border must be between 0 and 10 mm.');
  if (typeof o.cutHoles !== 'boolean') throw new Error('Cut inner holes must be on or off.');
  if (!Number.isInteger(o.alphaThreshold) || o.alphaThreshold < 1 || o.alphaThreshold > 255) throw new Error('Invalid transparency threshold.');
}

/**
 * Trace the composited sheet (1200x2100 RGBA, transparent where nothing is placed) into a cut.
 * Returns { plt, contours (sheet-pixel space, after margin), paths, stats }.
 */
export function traceSheet(raster, opts = {}) {
  const o = { ...CUT_DEFAULTS, ...opts };
  validateCutSettings(o);
  if (raster.width !== SHEET.w || raster.height !== SHEET.h) {
    throw new Error(`sheet raster must be ${SHEET.w}x${SHEET.h}, got ${raster.width}x${raster.height}`);
  }
  let any = false;
  for (let i = 3; i < raster.data.length; i += 4) if (raster.data[i] >= o.alphaThreshold) { any = true; break; }
  if (!any) return { plt: '', contours: [], paths: [], stats: null };

  const r = generateCutPath(raster, {
    binarize: { mode: 'alpha', alphaThreshold: o.alphaThreshold },
    dilation: Math.max(0, o.marginMm),
    knifePressure: Math.round(o.knifePressure),
    includeHoles: o.cutHoles,
    fillMethod: 'fit',
    scaleRatio: 1, // The JPEG uses this exact sheet raster; stock overscan would shift cuts away from its centre.
    ...(o.overrides ?? {}),
  });
  return { plt: r.plt, contours: r.contours, paths: r.document.paths, stats: r.stats };
}

/** Pad a 1200x2100 RGB(A) sheet to the printer's 1216x2128 raster on white. Returns RGBA bytes. */
export function padToRaster(raster) {
  const { w, h, padX, padY, rasterW, rasterH } = SHEET;
  const out = new Uint8ClampedArray(rasterW * rasterH * 4).fill(255);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const s = (y * w + x) * 4;
      const d = ((y + padY) * rasterW + x + padX) * 4;
      const a = raster.data[s + 3] / 255; // composite onto white paper
      out[d] = 255 + (raster.data[s] - 255) * a;
      out[d + 1] = 255 + (raster.data[s + 1] - 255) * a;
      out[d + 2] = 255 + (raster.data[s + 2] - 255) * a;
    }
  }
  return { width: rasterW, height: rasterH, data: out };
}

// Editor points stay relative to the original unrotated bitmap through resize and rotation.
export function stickerPaths(k, contours) {
  const b = bbox(k), angle = -k.rot * Math.PI / 180;
  const c = Math.cos(angle), s = Math.sin(angle);
  return contours.flatMap(({outer,inners,open}) => [outer,...inners].map(poly => ({
    closed:!open, points:poly.map(p => {
      const x = p.x - k.x - b.w/2, y = p.y - k.y - b.h/2;
      return [.5 + (x*c-y*s)/(k.sw*k.s*k.stretchX), .5 + (x*s+y*c)/(k.sh*k.s*k.stretchY)];
    })
  })));
}

export function customCut(k) {
  const b = bbox(k), angle = k.rot * Math.PI / 180;
  const c = Math.cos(angle), s = Math.sin(angle);
  const contours = k.cutlines.map(({closed,points}) => ({
    open:!closed, inners:[], outer:points.map(([u,v]) => {
      const x = (u-.5)*k.sw*k.s*k.stretchX, y = (v-.5)*k.sh*k.s*k.stretchY;
      return {x:k.x+b.w/2+x*c-y*s, y:k.y+b.h/2+x*s+y*c};
    })
  }));
  const paths = contours.map(({open,outer}) => pathToUnits(open ? outer : [...outer,outer[0]], SHEET.w,SHEET.h,{scaleRatio:1,clip:false}));
  return {contours,paths};
}

// 40 plotter units/mm. Carry dash position across corners and leave a bridge at the seam.
export function perforate(path) {
  const distance = (p,q) => Math.hypot(p.x-q.x,p.y-q.y);
  const length = path.reduce((sum,p,i) => i ? sum+distance(path[i-1],p) : 0,0);
  if (length < 4) throw new Error('Cut path is too short to perforate.');
  const dash = length / Math.ceil(length/322) - 2;
  const runs = [];
  let run = [path[0]], left = dash;
  for (let i=1; i<path.length; i++) {
    const a = path[i-1], b = path[i], len = distance(a,b);
    let at = 0;
    while (len-at > 1e-7) {
      const step = Math.min(left,len-at);
      at += step;
      left -= step;
      const p = {x:Math.round(a.x+(b.x-a.x)*at/len), y:Math.round(a.y+(b.y-a.y)*at/len)};
      if (run && distance(run.at(-1),p)) run.push(p);
      if (left < 1e-7) {
        if (run?.length > 1) runs.push(run);
        run = run ? null : [p];
        left = run ? dash : 2;
      }
    }
  }
  return runs;
}

export function combineCuts(cuts, knifePressure, perf = false) {
  validateCutSettings({...CUT_DEFAULTS, knifePressure});
  let paths = cuts.flatMap(c => c.paths);
  const contours = cuts.flatMap(c => c.contours);
  if (!paths.length) return { plt: '', paths, contours, stats: null };
  let travel = 0;
  for (const path of paths) for (const [i,p] of path.entries()) {
    if (p.x < 0 || p.x > 4064 || p.y < 0 || p.y > 7112) throw new Error('Move custom cuts inside the sheet.');
    if (i) travel += Math.hypot(p.x-path[i-1].x,p.y-path[i-1].y);
  }
  if (perf) {
    if (travel > 322 * 32000) throw new Error('Too many perforations for one sheet.');
    paths = paths.flatMap(perforate);
  }
  const document = { knifePressure, paths };
  return { plt: encodePlt(document), paths, contours, stats: pltStats(document) };
}

export function alignedCut(cut, {dx=0,dy=0} = {}) {
  if (!dx && !dy) return cut;
  if (![dx,dy].every(n => Number.isFinite(n) && Math.abs(n)<=5)) throw new Error('Invalid alignment.');
  const doc = parsePlt(cut.plt);
  doc.paths = doc.paths.map(path => path.map(p => ({x:p.x+Math.round(40*dx),y:p.y-Math.round(40*dy)})));
  return importCut(encodePlt(doc));
}

/** Import only the PixCut dialect, preserving coordinates and pressure exactly. */
export function importCut(text) {
  if (text.length > 1024 * 1024) throw new Error('Cut file must be under 1 MiB.');
  if (!/^IN\s+VER0\.1\.0\s+KP\d+(?:\s+[UD]-?\d+,-?\d+)+\s+@\s*$/.test(text.trim())) {
    throw new Error('Choose a PixCut .plt file (IN VER0.1.0 KP…). Other HPGL formats are not supported.');
  }
  const document = parsePlt(text);
  if (document.knifePressure < 1 || document.knifePressure > 100) throw new Error('Cut file knife pressure must be 1–100.');
  if (!document.paths.length || document.paths.some(path => path.length < 2)) throw new Error('Cut file has no usable paths.');
  const points = [...document.paths.flat(), ...(document.park ? [document.park] : [])];
  if (points.some(p => p.x < 0 || p.x > 4064 || p.y < 0 || p.y > 7112)) {
    throw new Error('Cut file coordinates extend outside the 4 × 7 in sheet.');
  }
  return { plt: text, paths: document.paths, stats: pltStats(document), knifePressure: document.knifePressure,
    contours: document.paths.map(path => ({ outer: pathToPixels(path, SHEET.w, SHEET.h, { scaleRatio: 1 }), inners: [], open: true })) };
}

/** Capture both printer documents before any asynchronous encoding or UI edits. */
export function snapshotPrint(raster, cut) {
  if (!cut?.plt) throw new Error('No valid cut path.');
  importCut(cut.plt);
  if (raster.width !== SHEET.w || raster.height !== SHEET.h || raster.data.length !== SHEET.w*SHEET.h*4) throw new Error('Invalid print raster.');
  return {raster:padToRaster(raster), plt:new TextEncoder().encode(cut.plt)};
}
