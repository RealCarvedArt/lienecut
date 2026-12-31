import { bounds, joinAt, openAt, samePoint, shape, splitAt } from './node-geometry.js';

const markup = `
<style>
.cut-editor { padding:0; border:1px solid var(--line); border-radius:10px; width:min(980px,96vw); max-width:96vw; max-height:96dvh; background:var(--paper); color:var(--ink); }
.cut-editor::backdrop { background:rgba(var(--d),.62); }
.cut-editor .bar { display:flex; align-items:center; gap:8px; padding:12px 16px; flex-wrap:wrap; }
.cut-editor h2 { margin:0 auto 0 0; font-size:17px; }
.cut-editor .body { display:grid; grid-template-columns:minmax(0,1fr) 270px; border-block:1px solid var(--line); }
.cut-editor .board { overflow:auto; position:relative; min-height:min(62dvh,550px); background:var(--workspace) radial-gradient(#c9cdc3 .8px,transparent .8px) 0 0/16px 16px; }
.cut-editor canvas { position:absolute; inset:0; touch-action:none; cursor:crosshair; outline-offset:-4px; }
.cut-editor .panel { padding:14px; display:flex; flex-direction:column; gap:12px; }
.cut-editor .pair { display:grid; grid-template-columns:1fr 1fr; gap:8px; }
.cut-editor .panel .btn { padding:6px; min-height:36px; font-size:12px; }
.cut-editor .btn[aria-pressed=true] { background:var(--green); color:white; }
.cut-editor label { font-size:12px; color:var(--muted); display:block; }
.cut-editor .panel input, .cut-editor select { display:block; width:100%; margin-top:4px; min-height:34px; font:13px 'Segoe UI',sans-serif; color:var(--ink); padding:5px; text-align:left; }
.cut-editor select { background:white; border:1px solid #9daea0; border-radius:5px; }
.cut-editor .group { border-top:1px solid var(--line); padding-top:12px; }
.cut-editor .bar p { flex:1 1 240px; margin:0; font-size:12px; color:var(--muted); }
.cut-editor .bar input { width:90px; vertical-align:middle; }
@media(max-width:680px) {
 .cut-editor .body { display:block; }
 .cut-editor .board { min-height:38dvh; }
 .cut-editor .bar { padding:8px; }
 .cut-editor .bar:last-child { position:sticky; bottom:0; background:var(--paper); border-top:1px solid var(--line); }
}
</style>
<div class="bar"><h2 id="cut-title">Edit cutlines</h2>
 <label>Zoom <input id="zoom" type="range" min="1" max="4" step=".5" value="1"></label>
 <button class="btn" id="undo">Undo</button>
</div>
<div class="body">
 <div class="board"><canvas tabindex="0" aria-label="Cutline preview" aria-describedby="cut-help"></canvas></div>
 <div class="panel">
  <button class="btn" id="draw">Draw path</button>
  <div class="pair"><button class="btn" id="box">Rectangle</button><button class="btn" id="oval">Ellipse / hole</button></div>
  <div class="group">
   <label>Cut path<select id="path"></select></label>
   <div class="pair">
    <label>Left (mm)<input type="number" step="any" id="left"></label>
    <label>Top (mm)<input type="number" step="any" id="top"></label>
    <label>Width (mm)<input type="number" step="any" id="width"></label>
    <label>Height (mm)<input type="number" step="any" id="height"></label>
   </div>
  </div>
  <div class="group">
   <label>Node <span id="countNodes"></span><input id="node" type="number" step="1" min="1"></label>
   <div class="pair">
    <label>Node X (mm)<input type="number" step="any" id="x"></label>
    <label>Node Y (mm)<input type="number" step="any" id="y"></label>
   </div>
  </div>
  <div class="pair">
   <button class="btn" id="insert">Insert node</button><button class="btn" id="deleteNode">Delete node</button>
   <button class="btn" id="open">Open path</button><button class="btn" id="split">Split here</button>
   <button class="btn" id="join">Join paths</button><button class="btn" id="deletePath">Delete path</button>
  </div>
 </div>
</div>
<div class="bar"><p role="status" id="cut-help"></p>
 <button class="btn" id="cancel">Cancel</button><button class="btn primary" id="apply">Apply cutlines</button>
</div>`;

export function editCutlines(image, initial, {widthMm, heightMm} = {}) {
  const dimensions = [widthMm ?? image.width * 25.4 / 300, heightMm ?? image.height * 25.4 / 300];
  const extent = bounds([[0,0], [1,1], ...initial.flatMap(p => p.points)]);
  const dialog = document.createElement('dialog');
  dialog.className = 'cut-editor';
  dialog.setAttribute('aria-labelledby', 'cut-title');
  dialog.innerHTML = markup;
  const $ = id => dialog.querySelector('#' + id);
  const canvas = dialog.querySelector('canvas'), board = canvas.parentElement;
  const g = canvas.getContext('2d');
  const history = [];
  let paths = structuredClone(initial), path = 0, node = 0, drawing = false, anchor = null;
  let drag = null, cursor = [.5, .5], origin, scale;
  const active = () => paths[path]?.points;
  const clamp = (v, i) => Math.min(extent.max[i], Math.max(extent.min[i], v));
  const px = point => point.map((v,i) => origin[i] + v * scale[i]);
  const message = text => { $('cut-help').textContent = text; };
  function remember() {
    history.push(structuredClone({paths, path, node, drawing}));
    if (history.length > 20) history.shift();
  }
  function resize() {
    const zoom = +$('zoom').value;
    const w = (board.clientWidth - 24) * zoom, h = (board.clientHeight - 24) * zoom;
    const ratio = Math.min((w-32)/(dimensions[0]*extent.size[0]), (h-32)/(dimensions[1]*extent.size[1]));
    scale = dimensions.map(v => v * ratio);
    origin = scale.map((s,i) => ((i ? h : w) - extent.size[i]*s)/2 - extent.min[i]*s + 12);
    const dpr = Math.min(devicePixelRatio, 4096 / Math.max(w+24,h+24));
    canvas.width = Math.round((w+24)*dpr);
    canvas.height = Math.round((h+24)*dpr);
    canvas.style.width = w+24 + 'px';
    canvas.style.height = h+24 + 'px';
    g.setTransform(dpr,0,0,dpr,0,0);
    paint();
    const [x,y] = px(active()?.[node] ?? cursor);
    board.scrollTo(x-board.clientWidth/2, y-board.clientHeight/2);
  }
  function paint() {
    g.clearRect(0,0,canvas.clientWidth,canvas.clientHeight);
    g.fillStyle = 'white';
    g.fillRect(...origin,...scale);
    g.drawImage(image,...origin,...scale);
    g.lineJoin = 'round';
    for (const [i, p] of paths.entries()) {
      g.beginPath();
      for (const point of p.points) g.lineTo(...px(point));
      if (p.closed) g.closePath();
      g.lineWidth = 4; g.strokeStyle = 'white'; g.stroke();
      g.lineWidth = 2; g.strokeStyle = i === path ? '#236348' : '#485761'; g.stroke();
    }
    function handle(point, radius, color) {
      g.beginPath(); g.arc(...px(point), radius, 0, Math.PI*2);
      g.fillStyle = color; g.fill(); g.lineWidth = 1.5; g.strokeStyle = '#202c29'; g.stroke();
    }
    for (const point of active() ?? []) handle(point, 3, 'white');
    if (active()?.[node]) handle(active()[node], 6, '#ffd08c');
    if (anchor) handle(paths[anchor.path].points[anchor.node], 7, '#bce397');
    if (drawing) handle(cursor, 4, '#236348');
  }
  const fields = ['left','top','width','height','x','y'];
  function refresh() {
    const points = active(), count = points?.length ?? 0, closed = paths[path]?.closed;
    const invalid = !count || paths.length > 1000 || paths.reduce((n,p) => n+p.points.length,0) > 20000;
    const locked = drawing || !!anchor;
    $('path').replaceChildren(...paths.map((p,i) => new Option(
      'Path ' + (i+1) + (p.closed ? ' · Closed' : ' · Open') + ' · ' + p.points.length + ' nodes',i)));
    $('path').value = path;
    $('path').disabled = drawing || !count;
    $('countNodes').textContent = 'of ' + count;
    $('node').max = count;
    $('node').value = count ? node+1 : '';
    $('node').disabled = !count || drawing;
    const b = bounds(points ?? []);
    const values = [...b.min, ...b.size, ...(points?.[node] ?? [0,0])];
    fields.forEach((id,i) => {
      $(id).value = count ? +((values[i]*dimensions[i%2]).toFixed(3)) : '';
      $(id).disabled = !count || locked || ((i===2 || i===3) && !values[i]);
    });
    $('undo').disabled = !history.length;
    $('draw').textContent = drawing ? 'Finish path' : 'Draw path';
    $('draw').disabled = !!anchor || (drawing && count < 2);
    $('draw').setAttribute('aria-pressed', drawing);
    $('box').disabled = $('oval').disabled = locked;
    $('open').textContent = closed ? 'Open here' : 'Close path';
    $('open').disabled = locked || !count || (!closed && count < 3);
    $('split').disabled = locked || !count || (!closed && (node===0 || node===count-1));
    $('join').disabled = drawing || paths.length < 2;
    $('join').textContent = !anchor ? 'Join paths' : anchor.path === path ? 'Cancel join' : 'Join here';
    $('join').setAttribute('aria-pressed', !!anchor);
    $('deletePath').disabled = locked || !count;
    $('deleteNode').disabled = locked || count <= (closed ? 3 : 2);
    $('insert').disabled = locked || !count;
    $('apply').disabled = locked || invalid;
    message(drawing ? 'Click to place nodes or use arrows and Enter. Finish the path, or click its first node to close it.' :
      anchor ? 'Select a node on another path, then choose Join here. Select the original path to cancel.' :
      !count ? 'Draw a path or add a shape. Use an ellipse for a hole inside the outline.' :
      invalid ? 'Reduce this sticker to 1,000 paths and 20,000 nodes or fewer.' :
      'Drag a node or nudge with arrows. Click a line to insert a node. Add a shape for an inner cut.');
    paint();
  }

  $('zoom').oninput = resize;
  $('undo').onclick = () => {
    if (!history.length) return;
    ({paths, path, node, drawing} = history.pop());
    anchor = drag = null; refresh();
  };
  $('path').onchange = () => { path = +$('path').value; node = 0; refresh(); };
  $('node').onchange = () => {
    if ($('node').value && $('node').checkValidity()) node = +$('node').value - 1;
    refresh();
  };
  fields.forEach((id,i) => $(id).onchange = () => {
    const axis = i%2;
    const points = active(), b = bounds(points);
    const value = $(id).valueAsNumber / dimensions[axis];
    const min = i < 2 ? value : b.min[axis];
    const size = i < 2 ? b.size[axis] : value;
    if (!Number.isFinite(value) || (i >= 4 ? clamp(value,axis) !== value :
        (i>=2 && value<=0) || min < extent.min[axis] || min+size > extent.max[axis]+1e-9)) {
      refresh(); message('Enter a value that keeps the path inside the work area.'); return;
    }
    remember();
    if (i >= 4) points[node][axis] = value;
    else for (const p of points) p[axis] = clamp(min + (p[axis]-b.min[axis]) * (i<2 ? 1 : size/b.size[axis]), axis);
    refresh();
  });
  function addPath(p) {
    remember();
    paths.push(p);
    path = paths.length-1; node = 0; drawing = !p.points.length;
    refresh(); canvas.focus();
  }
  $('box').onclick = () => addPath(shape(false, dimensions));
  $('oval').onclick = () => addPath(shape(true, dimensions));
  $('draw').onclick = () => {
    if (!drawing) { cursor = [.5,.5]; addPath({closed:false, points:[]}); }
    else { drawing = false; refresh(); }
  };
  $('open').onclick = () => {
    const points = active();
    if (!paths[path].closed && samePoint(points[0],points.at(-1)) && points.length < 4) {
      message('Move an end node or add another node before closing this path.'); return;
    }
    remember();
    if (paths[path].closed) openAt(paths[path],node);
    else {
      if (samePoint(points[0],points.at(-1))) points.pop();
      paths[path].closed = true;
    }
    node = 0; refresh();
  };
  $('split').onclick = () => {
    remember();
    const closed = paths[path].closed;
    splitAt(paths,path,node);
    if (closed) node = 0;
    refresh();
  };
  $('join').onclick = () => {
    if (!anchor) anchor = {path,node};
    else {
      if (anchor.path !== path) {
        remember();
        ({path,node} = joinAt(paths, anchor, {path,node}));
      }
      anchor = null;
    }
    refresh();
  };
  $('deletePath').onclick = () => {
    remember(); paths.splice(path,1); path = Math.max(path-1,0); node = 0; refresh();
  };
  $('deleteNode').onclick = () => {
    remember(); active().splice(node,1); node = Math.max(node-1,0); refresh();
  };
  $('insert').onclick = () => {
    const p = active();
    remember();
    if (!paths[path].closed && node === p.length-1) node--;
    const next = p[(node+1)%p.length];
    const midpoint = p[node].map((v,i) => (v+next[i])/2);
    p.splice(++node,0,midpoint); refresh(); canvas.focus();
  };
  const distance = (a,b) => Math.hypot((a[0]-b[0])*scale[0],(a[1]-b[1])*scale[1]);
  function place(point) {
    const p = active();
    if (p.length >= 3 && distance(p[0],point)<6) {
      remember(); paths[path].closed = true; drawing = false; node = 0;
    } else if (!p.length || !samePoint(p.at(-1),point)) {
      remember(); p.push(point); node = p.length-1;
    }
    refresh();
  }
  function local(event) {
    const rect = canvas.getBoundingClientRect();
    return [event.clientX - rect.left, event.clientY - rect.top].map((v,i) => (v-origin[i])/scale[i]);
  }
  canvas.onpointerdown = event => {
    if (!event.isPrimary || event.button !== 0) return;
    const point = local(event);
    if (drawing) { cursor = point.map(clamp); place(cursor); return; }
    let best = 10, hit = null;
    for (const [i,p] of paths.entries()) for (const [j,q] of p.points.entries()) {
      const d = distance(q,point);
      if (d < best || (d === best && i === path && j === node)) {
        best = d; hit = {path:i,node:j};
      }
    }
    if (!hit && !anchor) {
      best = 6;
      for (const [i,p] of paths.entries()) for (const [j,a] of p.points.entries()) {
        if (!p.closed && j === p.points.length-1) break;
        const b = p.points[(j+1)%p.points.length];
        const length = distance(a,b);
        const t = a.reduce((sum,v,k) => sum + (point[k]-v)*(b[k]-v)*scale[k]**2,0) / (length*length);
        if (!(t>0 && t<1)) continue;
        const q = a.map((v,k) => v + (b[k]-v)*t), d = distance(point,q);
        if (d < best) { best = d; hit = {path:i,node:j+1,insert:q}; }
      }
    }
    if (!hit) return;
    ({path,node} = hit);
    if (hit.insert) {
      node--; remember(); active().splice(++node,0,hit.insert);
    }
    if (!anchor) {
      drag = {id:event.pointerId, saved:!!hit.insert};
      canvas.setPointerCapture(event.pointerId);
    }
    refresh();
  };
  canvas.onpointermove = event => {
    if (drag?.id !== event.pointerId) return;
    if (!drag.saved) { remember(); drag.saved = true; }
    active()[node] = local(event).map(clamp); paint();
  };
  canvas.onlostpointercapture = () => { drag = null; refresh(); };
  canvas.onkeydown = event => {
    if (anchor) return;
    if (drawing && event.key === 'Enter') { place([...cursor]); event.preventDefault(); return; }
    if (!drawing && event.key === 'Delete') { $('deleteNode').click(); event.preventDefault(); return; }
    const delta = {ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[event.key];
    if (!delta || (!drawing && !active())) return;
    event.preventDefault();
    if (!drawing) remember();
    const point = drawing ? cursor : active()[node];
    for (let i=0;i<2;i++) point[i] = clamp(point[i] + delta[i]*(event.shiftKey ? 1 : .1)/dimensions[i],i);
    refresh();
  };
  dialog.onkeydown = event => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase()==='z' && event.target.tagName !== 'INPUT') {
      event.preventDefault(); $('undo').click();
    }
  };
  dialog.onpaste = event => event.stopPropagation();
  dialog.ondragover = dialog.ondrop = event => { event.preventDefault(); event.stopPropagation(); };
  $('apply').onclick = () => dialog.close('apply');
  $('cancel').onclick = () => dialog.close();
  document.body.append(dialog);
  dialog.showModal();
  resize(); refresh();
  const observer = new ResizeObserver(resize);
  observer.observe(board);
  return new Promise(resolve => {
    dialog.onclose = () => {
      observer.disconnect(); dialog.remove();
      resolve(dialog.returnValue === 'apply' ? paths : null);
    };
  });
}
