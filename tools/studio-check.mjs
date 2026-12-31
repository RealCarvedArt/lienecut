import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';
import { createLocalServer } from '../server.mjs';

const server=createLocalServer(()=>readFileSync('dist/index.html','utf8'));
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const browser=await puppeteer.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
try {
  const page=await browser.newPage(), errors=[];
  page.on('pageerror',e=>{errors.push(e.message);console.error(e);});
  await page.evaluateOnNewDocument(()=>{
    window.sent=[];
    function device(serialNumber) {
      const pending={}, enc=new TextEncoder(), dec=new TextDecoder();
      return {
        serialNumber,configuration:{},open:async()=>{},close:async()=>{},claimInterface:async()=>{},
        transferIn:ep=>new Promise(r=>pending[ep]=str=>r({status:'ok',data:new DataView(enc.encode(str).buffer)})),
        async transferOut(ep,bytes) {
          const text=dec.decode(bytes);
          if (ep===6) {
            const {id,method,params}=JSON.parse(text.slice(9));
            let result;
            if (method==='get-prop') result=params[0]==='model'?['DHP700','US','1.0','1',5013,serialNumber]:[20,2000,0];
            else if (method==='combo-job') result=[{'job-id':123}];
            else if (method==='get-job-info') result=[{'job-state':9,'cut-contours':1}];
            else throw new Error('Unexpected printer command '+method);
            pending[ep](JSON.stringify({id,result}));
          } else {
            if (text.includes('IN VER')) window.sent.push([serialNumber,text.slice(text.indexOf('IN VER'))]);
            pending[ep]('OK');
          }
          return {status:'ok'};
        }
      };
    }
    const ports=[device('first'),device('second')];
    Object.defineProperty(navigator,'usb',{value:{getDevices:async()=>[],requestDevice:async()=>ports.shift(),addEventListener(){}}});
  });
  await page.setViewport({width:1440,height:1000});
  await page.goto('http://127.0.0.1:'+server.address().port);
  const ready=()=>page.waitForFunction(()=>!document.querySelector('#saveProjectBtn').disabled);
  const change=(selector,value)=>page.$eval(selector,(el,value)=>{el.value=value;el.dispatchEvent(new Event('input'));el.dispatchEvent(new Event('change'));},value);
  const click=selector=>page.click(selector);
  await click('#templateBtn');
  await click('#box'); await change('#width',60); await change('#height',85);
  await click('#oval'); await click('#apply'); await ready();
  await click('#list .nodes'); await click('#apply'); await ready();
  await change('#list .position','center');
  await change('#list input[aria-label^="White border"]','2');
  await page.$eval('#list .border-color',el=>{el.value='#dd0055';el.dispatchEvent(new Event('input'));});
  await click('#list .fill'); await ready();
  const sample=(x,y)=>page.$eval('#sheet',(el,x,y)=>[...el.getContext('2d').getImageData(x,y,1,1).data],x,y);
  // The template starts 3 mm from the sheet edge plus 1 mm for the centered border.
  assert.deepEqual(await sample(53,200),[221,0,85,255]);
  assert.deepEqual(await sample(100,200),[244,203,128,255]);
  await change('#list .position','inside'); await ready();
  assert.deepEqual(await sample(42,200),[255,255,255,255]);
  assert.deepEqual(await sample(60,200),[221,0,85,255]);
  await change('#list .position','outside'); await ready();
  assert.deepEqual(await sample(45,200),[221,0,85,255]);
  assert.deepEqual(await sample(68,200),[244,203,128,255]);
  await change('#list .position','center'); await ready();
  await page.select('#mode','perf'); await ready();
  assert.equal(await page.$eval('#kp',el=>el.value),'53');
  await page.evaluate(()=>{
    URL.createObjectURL=blob=>{window.saved=blob;return 'blob:test';};
    HTMLAnchorElement.prototype.click=()=>{};
  });
  await click('#saveProjectBtn'); await page.waitForFunction(()=>window.saved);
  const project=await page.evaluate(async()=>JSON.parse(await window.saved.text()));
  assert.equal(project.artwork[0].cutlines.length,2);
  assert.equal(project.artwork[0].borderColor,'#dd0055');
  assert.equal(project.settings.mode,'perf');
  await click('#connectBtn'); await page.waitForFunction(()=>!document.querySelector('#devices').hidden);
  await change('#kp','50');
  await click('#calibrate'); await click('#testPrint');
  await page.waitForFunction(()=>!document.querySelector('#calMeasure').hidden);
  assert.match(await page.evaluate(()=>window.sent[0][1]),/KP42 /);
  for (const key of 'ABCD') await page.$eval('#reading'+key,el=>{el.value='1';el.dispatchEvent(new Event('input'));});
  await click('#applyCal'); await click('#addPrinter');
  await page.waitForFunction(()=>document.querySelector('#printer').length===2);
  assert.equal(await page.$eval('#kp',el=>el.value),'53');
  await page.select('#printer','0'); await ready();
  assert.equal(await page.$eval('#kp',el=>el.value),'50');
  await click('#bulk');
  await page.$eval('#bulkFiles',el=>{
    const dt=new DataTransfer();
    for (const name of ['tag','card']) dt.items.add(new File([window.saved],name+'.lienecut'));
    el.files=dt.files; el.dispatchEvent(new Event('change'));
  });
  await change('#queueList input',1000); assert.equal(await page.$eval('#queueStart',el=>el.disabled),true);
  await change('#queueList input',1);
  page.once('dialog',d=>d.accept());
  await click('#queueStart');
  await page.waitForFunction(()=>!document.querySelector('#queueAdd').disabled);
  assert.match(await page.$eval('#queueStatus',el=>el.textContent),/2 of 2 sheets complete/);
  const jobs=await page.evaluate(()=>Object.fromEntries(window.sent.slice(1)));
  assert.match(jobs.first,/KP50 /); assert.match(jobs.second,/KP53 /);
  const start=plt=>plt.match(/U(\d+),(\d+)/).slice(1).map(Number);
  assert.deepEqual(start(jobs.first),start(jobs.second).map((v,i)=>v+(i?-40:40)));
  await click('#queueClose');
  assert.equal(await page.$eval('#count',el=>el.textContent),'1');
  assert.deepEqual(errors,[]);
  console.log('Template editing, printer profiles, alignment test sheet and parallel bulk printing passed with two simulated USB printers.');
} finally {await browser.close(); server.close();}
