import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alignedCut, combineCuts, customCut, stickerPaths, perforate, importCut } from '../src/cut.js';
import { correction, dispatch, pressure } from '../src/printing.js';

test('custom contours retain rotation, stretch, open strokes and inner loops',()=>{
  const k={sw:300,sh:400,s:1.8,x:90,y:600,rot:35,stretchX:1.3,stretchY:.8,cutlines:[
    {closed:true,points:[[0,0],[1,0],[1,1],[0,1]]},
    {closed:true,points:[[.3,.3],[.45,.3],[.4,.4]]},
    {closed:false,points:[[.6,.6],[.9,.6]]}
  ]};
  const cut=customCut(k);
  assert.deepEqual(cut.paths.map(p=>p.length),[5,4,2]);
  const restored=stickerPaths(k,cut.contours);
  restored.forEach((p,i)=>p.points.forEach((pt,j)=>pt.forEach((v,n)=>assert.ok(Math.abs(v-k.cutlines[i].points[j][n])<1e-8))));
  const perf=combineCuts([cut],53,true);
  assert.ok(perf.paths.length>3);
  assert.equal(importCut(perf.plt).knifePressure,53);
  assert.throws(()=>combineCuts([customCut({...k,x:-800})],42));
});
test('perforation carries an 8 mm cut and .05 mm bridge through corners',()=>{
  const paths=perforate([{x:0,y:0},{x:100,y:0},{x:100,y:544}]);
  assert.deepEqual(paths,[[{x:0,y:0},{x:100,y:0},{x:100,y:220}],[{x:100,y:222},{x:100,y:542}]]);
});
test('calibration offsets oppose measured error and respect inverted feed coordinates and boundaries',()=>{
  const cut=importCut('IN VER0.1.0 KP42 U900,120 D900,120 D970,320 U6476,0  @ ');
  const offset=correction([1,2,-.5,-1.5]);
  assert.deepEqual(offset,{dx:-1.5,dy:1});
  assert.deepEqual(alignedCut(cut,offset).paths[0][0],{x:60,y:860});
  assert.throws(()=>alignedCut(cut,{dx:-4}));
  assert.throws(()=>correction([0,0,0,NaN]));
  assert.throws(()=>correction([0,0,6,0]));
});
test('pressure is keyed by device, material and cut mode',()=>{
  const store={get:key=>key===JSON.stringify(['pressure','A','Oracal 651 white','kiss']) ? 39 : undefined};
  assert.equal(pressure(store,'A','Oracal 651 white','kiss'),39);
  assert.equal(pressure(store,'B','Oracal 651 white','kiss'),35);
  assert.equal(pressure(store,'A','Oracal 651 clear','kiss'),35);
  assert.equal(pressure(store,'A','Oracal 651 white','perf'),45);
});
test('bulk scheduler reserves once, serializes per printer and stops on failed or cancelled jobs',async()=>{
  const signal=new AbortController().signal, printers=['a','b'], active=new Set(), totals=[0,0];
  await dispatch([{id:0,count:999},{id:1,count:2}],printers,async(p,r)=>{
    assert.ok(!active.has(p)); active.add(p); totals[r.id]++;
    await Promise.resolve(); active.delete(p);
  },signal);
  assert.deepEqual(totals,[999,2]);
  for(const count of [0,1.2,1000]) await assert.rejects(dispatch([{count}],printers,()=>{},signal));
  let starts=0;
  await assert.rejects(dispatch([{count:3}],['a'],async()=>{starts++;throw Error('unconfirmed');},signal),/unconfirmed/);
  assert.equal(starts,1);
  await assert.rejects(dispatch([{count:1}],printers,()=>assert.fail(),AbortSignal.abort()),/abort/i);
});
