import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bounds, joinAt, openAt, shape, splitAt } from '../src/node-geometry.js';

test('open removes the incoming edge, split preserves every edge with independently movable ends', () => {
  const box = shape(false, [30,50]);
  const paths = [structuredClone(box)];
  openAt(box,2);
  assert.deepEqual(box, { closed:false, points:[[1,1],[0,1],[0,0],[1,0]] });
  splitAt(paths,0,2);
  assert.deepEqual(paths[0].points, [...box.points, [1,1]]);
  paths[0].points[0][1] = .5;
  assert.deepEqual(paths[0].points.at(-1), [1,1]);
});

test('open paths split and rejoin in either selection order without a doubled node', () => {
  for (const reverse of [false,true]) {
    const points = [[0,0],[.2,.5],[.4,.6],[1,1]];
    const paths = [{closed:false, points:structuredClone(points)}];
    splitAt(paths,0,1);
    assert.equal(paths.length,2);
    assert.notEqual(paths[0].points[1],paths[1].points[0]);
    const ends = [{path:0,node:1},{path:1,node:0}];
    if (reverse) ends.reverse();
    const at = joinAt(paths, ...ends);
    assert.deepEqual(paths,[{closed:false, points:reverse ? points.reverse() : points}]);
    assert.deepEqual(paths[at.path].points[at.node],[.2,.5]);
  }
});

test('interior joins preserve the unused strands and keep closed loops intact', () => {
  const paths = [{closed:false,points:[[0,0],[0,.5],[0,1]]},shape(false,[40,80])];
  const at = joinAt(paths,{path:0,node:1},{path:1,node:2});
  assert.deepEqual(paths[at.path].points, [[0,1],[0,.5],[1,1],[0,1],[0,0],[1,0],[1,1]]);
  assert.deepEqual(paths[1],{closed:false,points:[[0,0],[0,.5]]});
});

test('default hang-tag hole stays round on stretched art and fits small stickers', () => {
  for (const dimensions of [[85,55],[3,10]]) {
    const {points} = shape(true,dimensions);
    const diameter = bounds(points).size.map((s,i) => s*dimensions[i]);
    assert.ok(Math.abs(diameter[0]-diameter[1]) < 1e-10);
    assert.ok(Math.abs(diameter[0]-Math.min(5,dimensions[0]/2)) < 1e-10);
    assert.ok(points.flat().every(n => n>=0 && n<=1));
  }
});
