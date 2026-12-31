// Open just before a node. Splitting a loop keeps the seam as two movable ends.
export function openAt(path, index, split = false) {
  const p = path.points;
  path.points = p.slice(index).concat(p.slice(0, index));
  if (split) path.points.push([...p[index]]);
  path.closed = false;
}

export function splitAt(paths, index, node) {
  const path = paths[index];
  if (path.closed) return openAt(path, node, true);
  if (!node || node === path.points.length - 1) return;
  const tail = path.points.splice(node + 1);
  paths.splice(index + 1, 0, { closed: false, points: [[...path.points[node]], ...tail] });
}

export const samePoint = (a, b) => a[0] === b[0] && a[1] === b[1];

// Orient each strand away from its selected node. Keep unused branches as separate cuts.
function strand(paths, index, node) {
  const path = paths[index];
  if (path.closed) openAt(path, node, true);
  else if (node === path.points.length - 1) path.points.reverse();
  else if (node > 0) {
    const head = path.points.splice(0, node);
    paths.push({ closed: false, points: [...head, [...path.points[0]]] });
  }
  return path.points;
}

export function joinAt(paths, a, b) {
  const left = strand(paths, a.path, a.node).reverse();
  const right = strand(paths, b.path, b.node);
  if (samePoint(left.at(-1), right[0])) right.shift();
  const node = left.length - 1;
  left.push(...right);
  paths.splice(b.path, 1);
  return { path: a.path - (b.path < a.path ? 1 : 0), node };
}

export function bounds(points) {
  const min = [Infinity, Infinity], max = [-Infinity, -Infinity];
  for (const p of points) for (let i = 0; i < 2; i++) {
    min[i] = Math.min(min[i], p[i]);
    max[i] = Math.max(max[i], p[i]);
  }
  return { min, max, size: [max[0] - min[0], max[1] - min[1]] };
}

export function shape(ellipse, dimensions) {
  if (!ellipse) return { closed: true, points: [[0, 0], [1, 0], [1, 1], [0, 1]] };
  const radius = Math.min(2.5, Math.min(...dimensions) / 4);
  const points = Array.from({ length: 48 }, (_, i) => {
    const angle = i * Math.PI / 24;
    return [.5 + radius * Math.cos(angle) / dimensions[0], .5 + radius * Math.sin(angle) / dimensions[1]];
  });
  return { closed: true, points };
}
