// Maze generation and pathfinding for Lantern Labyrinth.
//
// A level is a grid of cells. Each cell stores its four walls; carving a
// passage clears the wall on both sides. Generation is an iterative
// recursive-backtracker (perfect maze: exactly one route between any two
// cells), then a "braid" pass knocks out a share of dead-end walls so the
// maze grows loops — loops are what make dodging a wisp and taking a
// shortcut feel like choices instead of backtracking homework.

import { Rng } from './rng.js';

export const DIRS = [
  { dx: 0, dy: -1, wall: 'n', opposite: 's', name: 'north' },
  { dx: 1, dy: 0, wall: 'e', opposite: 'w', name: 'east' },
  { dx: 0, dy: 1, wall: 's', opposite: 'n', name: 'south' },
  { dx: -1, dy: 0, wall: 'w', opposite: 'e', name: 'west' },
];

export class Maze {
  constructor(cols, rows, seed, braid = 0.35) {
    this.cols = cols;
    this.rows = rows;
    this.rng = new Rng(seed);
    this.cells = [];
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        this.cells.push({ x, y, walls: { n: true, e: true, s: true, w: true }, seen: false });
      }
    }
    this.carve();
    this.braid(braid);
  }

  at(x, y) {
    if (x < 0 || y < 0 || x >= this.cols || y >= this.rows) return null;
    return this.cells[y * this.cols + x];
  }

  carve() {
    const start = this.at(0, 0);
    start.seen = true;
    const stack = [start];
    while (stack.length > 0) {
      const cell = stack[stack.length - 1];
      const options = [];
      for (const d of DIRS) {
        const next = this.at(cell.x + d.dx, cell.y + d.dy);
        if (next && !next.seen) options.push({ d, next });
      }
      if (options.length === 0) { stack.pop(); continue; }
      const { d, next } = this.rng.pick(options);
      cell.walls[d.wall] = false;
      next.walls[d.opposite] = false;
      next.seen = true;
      stack.push(next);
    }
  }

  braid(fraction) {
    for (const cell of this.cells) {
      const open = DIRS.filter((d) => !cell.walls[d.wall]);
      if (open.length !== 1) continue; // only dead ends get a second door
      if (!this.rng.chance(fraction)) continue;
      const closed = DIRS.filter((d) => cell.walls[d.wall] && this.at(cell.x + d.dx, cell.y + d.dy));
      if (closed.length === 0) continue;
      const d = this.rng.pick(closed);
      cell.walls[d.wall] = false;
      this.at(cell.x + d.dx, cell.y + d.dy).walls[d.opposite] = false;
    }
  }

  neighbours(cell) {
    const out = [];
    for (const d of DIRS) {
      if (cell.walls[d.wall]) continue;
      const next = this.at(cell.x + d.dx, cell.y + d.dy);
      if (next) out.push(next);
    }
    return out;
  }

  degree(cell) { return this.neighbours(cell).length; }

  // Breadth-first distances from one cell to everywhere: the workhorse for
  // exit placement (farthest cell), shard placement, hints and click-to-walk.
  distances(from) {
    const dist = new Map([[from, 0]]);
    const queue = [from];
    for (let i = 0; i < queue.length; i++) {
      const cell = queue[i];
      for (const next of this.neighbours(cell)) {
        if (!dist.has(next)) { dist.set(next, dist.get(cell) + 1); queue.push(next); }
      }
    }
    return dist;
  }

  path(from, to) {
    if (from === to) return [from];
    const prev = new Map([[from, null]]);
    const queue = [from];
    for (let i = 0; i < queue.length; i++) {
      const cell = queue[i];
      if (cell === to) break;
      for (const next of this.neighbours(cell)) {
        if (!prev.has(next)) { prev.set(next, cell); queue.push(next); }
      }
    }
    if (!prev.has(to)) return null;
    const route = [];
    for (let c = to; c; c = prev.get(c)) route.push(c);
    return route.reverse();
  }

  farthest(from) {
    let best = from, bestDist = -1;
    for (const [cell, d] of this.distances(from)) {
      if (d > bestDist) { best = cell; bestDist = d; }
    }
    return { cell: best, distance: bestDist };
  }

  // Pick `count` reward cells: far from the start, spread apart, preferring
  // dead ends so shards reward exploring the maze's quiet corners.
  scatter(from, count, avoid) {
    const dist = this.distances(from);
    const candidates = this.cells.filter((c) => c !== from && !avoid.has(c) && dist.get(c) >= 4);
    candidates.sort((a, b) => {
      const deadA = this.degree(a) === 1 ? 6 : 0;
      const deadB = this.degree(b) === 1 ? 6 : 0;
      return (dist.get(b) + deadB + this.rng.range(0, 5)) - (dist.get(a) + deadA + this.rng.range(0, 5));
    });
    const chosen = [];
    for (const cell of candidates) {
      if (chosen.length >= count) break;
      const spread = chosen.every((c) => Math.abs(c.x - cell.x) + Math.abs(c.y - cell.y) >= 4);
      if (spread) chosen.push(cell);
    }
    return chosen;
  }
}
