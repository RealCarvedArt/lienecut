import { combineCuts, customCut } from './cut.js';
import { SHEET } from './protocol.js';

export const presets = new Map([
  ['Liene sticker sheets', {kiss:42,perf:53}],
  ['Oracal 651 white', {kiss:35,perf:45}],
  ['Oracal 651 clear', {kiss:35,perf:45}]
]);

export function pressure(store, printer, material, mode, fallback) {
  const value = store.get(JSON.stringify(['pressure',printer,material,mode]),null);
  return Number.isInteger(value) && value>=1 && value<=100 ? value : fallback ?? presets.get(material)?.[mode] ?? (mode==='kiss'?35:45);
}

export function correction(readings) {
  if (readings.length!==4 || readings.some(n=>!Number.isFinite(n) || Math.abs(n)>5)) throw new Error('Enter four measurements from −5 to +5 mm.');
  const [a,b,c,d] = readings;
  return {dx:Math.round(-10*(a+b))/20,dy:Math.round(-10*(c+d))/20};
}

export function testSheet(knifePressure) {
  const {w,h}=SHEET;
  const g = new OffscreenCanvas(w,h).getContext('2d');
  const cutlines=[];
  g.fillStyle='white'; g.fillRect(0,0,w,h);
  g.fillStyle='#152b21'; g.textAlign='center'; g.font='bold 44px Segoe UI';
  g.fillText('LieneCut   /   Alignment',w/2,150);
  g.font='30px Segoe UI';
  g.fillText('Read the cut across each scale in mm.',w/2,215);
  g.fillText('Zero means the blade is centered.',w/2,260);
  for (const [i,letter] of [...'ABCD'].entries()) {
    const x=i%2 ? 865 : 335, y=i<2 ? 630 : 1480;
    g.font='bold 54px Segoe UI'; g.fillText(letter,x,y-218);
    g.font='26px Segoe UI';
    const vertical = i>=2;
    for (let tick=-10;tick<=10;tick++) {
      const mm=tick/2, offset=mm*300/25.4, len=tick===0 ? 42 : tick%2 ? 10 : 22;
      if (vertical) g.fillRect(x-len,y+offset-1,2*len,2);
      else g.fillRect(x+offset-1,y-len,2,2*len);
      if (tick%10===0) g.fillText(String(mm),vertical?x+80:x+offset,vertical?y+9+offset:y+80);
    }
    const points=[-105,105].map(t=>[(x+(vertical?t:0))/w,(y+(vertical?0:t))/h]);
    cutlines.push({closed:false,points});
  }
  g.fillText('A and B measure left (−) or right (+).',w/2,970);
  g.fillText('C and D measure up (−) or down (+).',w/2,1040);
  g.fillText('One small division = 0.5 mm',w/2,1870);
  const cut=customCut({x:0,y:0,s:1,sw:w,sh:h,stretchX:1,stretchY:1,rot:0,cutlines});
  return {raster:g.getImageData(0,0,w,h),cut:combineCuts([cut],knifePressure)};
}

// Reserve a sheet synchronously before yielding. Never retry a job whose physical outcome is unknown.
export async function dispatch(rows, printers, send, signal) {
  if (!printers.length || !rows.length || rows.some(r=>!Number.isInteger(r.count) || r.count<1 || r.count>999)) throw new Error('Choose printers and 1–999 sheets per design.');
  let index=0, reserved=0, failure;
  async function worker(printer) {
    while (!failure && index<rows.length) {
      signal.throwIfAborted();
      const row=rows[index];
      if (++reserved===row.count) {index++; reserved=0;}
      try { await send(printer,row); }
      catch (e) { failure ??= e; }
    }
  }
  const results=await Promise.allSettled(printers.map(worker));
  if (failure) throw failure;
  signal.throwIfAborted();
  for (const result of results) if (result.status==='rejected') throw result.reason;
}
