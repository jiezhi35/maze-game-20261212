// Lantern Labyrinth — carry a lantern through a foggy, ever-growing maze.
// The map fills in as you walk, star shards hide in the dead ends, pale
// wisps drift the corridors, and one glowing portal is the way out.
// Keyboard (WASD / arrows, Shift to hurry) or mouse (click a corridor to
// walk there). Original game, plain canvas, no network, no assets.

import { Maze } from './maze.js';
import { Rng } from './rng.js';
import { Sound } from './audio.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');
const BASE_SEED = params.get('seed') || 'lantern';

const THEMES = [
  { name: 'Dusk Garden', floorA: '#22351f', floorB: '#1c2d1b', wall: '#3f6b35', wallTop: '#5c9448', accent: '#ffd97a', fog: '6,14,8', glow: '#ffe9a8' },
  { name: 'Ember Crypt', floorA: '#2e2019', floorB: '#261a14', wall: '#5d3a28', wallTop: '#8a5a38', accent: '#ffb35c', fog: '16,7,4', glow: '#ffcf8a' },
  { name: 'Frost Hollow', floorA: '#1d2c3d', floorB: '#182636', wall: '#3d5a76', wallTop: '#6f9cc0', accent: '#a8e6ff', fog: '5,12,22', glow: '#d8f4ff' },
  { name: 'Violet Deep', floorA: '#2a1e3f', floorB: '#221836', wall: '#4c3575', wallTop: '#7756ad', accent: '#e0aaff', fog: '12,5,24', glow: '#f0d0ff' },
  { name: 'Gilded Ruin', floorA: '#33291a', floorB: '#2b2215', wall: '#6b5626', wallTop: '#a3843c', accent: '#ffe066', fog: '18,13,4', glow: '#fff3b0' },
];

const DIFFICULTIES = {
  story:   { label: 'Story',   cols: 13, rows: 10, growth: 1, wisps: 1, braid: 0.5,  lantern: 3.6, blurb: 'A gentle stroll. Wide lantern light, one sleepy wisp.' },
  explorer:{ label: 'Explorer',cols: 17, rows: 13, growth: 2, wisps: 2, braid: 0.35, lantern: 3.1, blurb: 'The intended walk. Fog, loops and curious wisps.' },
  deep:    { label: 'Deep',    cols: 21, rows: 16, growth: 2, wisps: 3, braid: 0.22, lantern: 2.6, blurb: 'A small lantern in a big dark. For map-makers.' },
};

const sound = new Sound();
let W = 0, H = 0, DPR = 1;
function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
}
window.addEventListener('resize', resize);
resize();

const game = {
  state: 'title', // title | playing | paused | complete
  difficulty: 'explorer',
  level: 1,
  maze: null, theme: THEMES[0],
  startCell: null, exitCell: null, solution: [],
  player: { x: 0.5, y: 0.5, vx: 0, vy: 0, face: 1, walkPhase: 0, invuln: 0 },
  shards: [], wisps: [], explored: new Set(), decor: new Map(),
  path: [], hintUntil: 0, hintPath: [],
  time: 0, steps: 0, distance: 0, score: 0, penalties: 0, hintsUsed: 0,
  exploredPct: 0, message: '', messageUntil: 0,
  flash: 0, completeStats: null, startedAt: 0,
  keys: new Set(), buttons: [], mouse: { x: 0, y: 0 },
  fireflies: [], particles: [], camX: 0, camY: 0, cellPx: 48,
  best: loadBest(),
};

function loadBest() {
  try { return JSON.parse(localStorage.getItem('lantern-labyrinth-best') || '{}'); } catch { return {}; }
}
function saveBest() {
  try { localStorage.setItem('lantern-labyrinth-best', JSON.stringify(game.best)); } catch { /* private mode */ }
}
function announce(text) { statusEl.textContent = text; }
function say(text, seconds = 3) { game.message = text; game.messageUntil = performance.now() / 1000 + seconds; announce(text); }

function levelConfig(level) {
  const d = DIFFICULTIES[game.difficulty];
  return {
    cols: d.cols + (level - 1) * d.growth,
    rows: d.rows + Math.floor((level - 1) * d.growth * 0.75),
    wisps: d.wisps + Math.floor((level - 1) / 2),
    braid: d.braid,
    lantern: Math.max(2.2, d.lantern - (level - 1) * 0.08),
    shards: 3 + Math.min(3, Math.floor(level / 2)),
  };
}

function buildLevel(level) {
  const cfg = levelConfig(level);
  const seed = `${BASE_SEED}-${game.difficulty}-${level}`;
  game.level = level;
  game.theme = THEMES[(level - 1) % THEMES.length];
  game.maze = new Maze(cfg.cols, cfg.rows, seed, cfg.braid);
  game.startCell = game.maze.at(0, cfg.rows - 1);
  const far = game.maze.farthest(game.startCell);
  game.exitCell = far.cell;
  game.solution = game.maze.path(game.startCell, game.exitCell) || [];
  game.parSeconds = Math.max(30, Math.round(game.solution.length * 1.35));
  const rng = new Rng(seed + '-placement');
  const avoid = new Set([game.exitCell]);
  game.shards = game.maze.scatter(game.startCell, cfg.shards, avoid)
    .map((cell, i) => ({ cell, taken: false, phase: rng.range(0, Math.PI * 2), id: i }));
  const wispCells = game.maze.scatter(game.startCell, cfg.wisps, new Set([...avoid, ...game.shards.map((s) => s.cell)]));
  game.wisps = wispCells.map((cell, i) => ({
    cell, x: cell.x + 0.5, y: cell.y + 0.5, target: null, speed: 1.55 + level * 0.06,
    phase: rng.range(0, Math.PI * 2), id: i, repath: 0,
  }));
  game.player.x = game.startCell.x + 0.5;
  game.player.y = game.startCell.y + 0.5;
  game.player.invuln = 0;
  game.explored = new Set();
  game.path = []; game.hintPath = []; game.hintUntil = 0;
  game.time = 0; game.steps = 0; game.distance = 0; game.penalties = 0; game.hintsUsed = 0;
  game.flash = 0; game.particles = [];
  // Per-cell decoration, seeded so the maze looks the same every visit.
  game.decor = new Map();
  for (const cell of game.maze.cells) {
    const items = [];
    const n = rng.int(1, 4);
    for (let i = 0; i < n; i++) items.push({ dx: rng.range(0.12, 0.88), dy: rng.range(0.12, 0.88), r: rng.range(0.02, 0.055), kind: rng.int(0, 2) });
    game.decor.set(cell, items);
  }
  game.fireflies = Array.from({ length: 42 }, () => ({
    x: rng.range(0, cfg.cols), y: rng.range(0, cfg.rows),
    phase: rng.range(0, Math.PI * 2), speed: rng.range(0.2, 0.6),
  }));
  markExplored();
  updateCamera(1);
}

function playerCell() {
  return game.maze.at(Math.floor(game.player.x), Math.floor(game.player.y)) || game.startCell;
}

function markExplored() {
  const cfg = levelConfig(game.level);
  const r = cfg.lantern * 0.82;
  const px = game.player.x, py = game.player.y;
  for (const cell of game.maze.cells) {
    const dx = cell.x + 0.5 - px, dy = cell.y + 0.5 - py;
    if (dx * dx + dy * dy <= r * r) game.explored.add(cell);
  }
  game.exploredPct = Math.round((game.explored.size / game.maze.cells.length) * 100);
}

function liveScore() {
  const shards = game.shards.filter((s) => s.taken).length;
  return Math.max(0, 1000 + shards * 250 + game.exploredPct * 4
    - Math.floor(game.time) * 2 - game.steps - game.penalties - game.hintsUsed * 100);
}

function startGame(difficulty, level = 1) {
  game.difficulty = difficulty;
  buildLevel(level);
  game.state = 'playing';
  sound.ensure(); sound.ui();
  say(`Level ${level} — ${game.theme.name}. Find the glowing portal.`, 4);
}

function completeLevel() {
  const shards = game.shards.filter((s) => s.taken).length;
  const timeBonus = Math.max(0, (game.parSeconds - Math.floor(game.time)) * 5);
  const score = liveScore() + timeBonus + 500;
  const ratio = game.time / game.parSeconds;
  const stars = ratio <= 0.75 && shards >= Math.ceil(game.shards.length / 2) ? 3 : ratio <= 1.25 ? 2 : 1;
  game.completeStats = {
    level: game.level, theme: game.theme.name, time: game.time, steps: game.steps,
    shards, shardTotal: game.shards.length, exploredPct: game.exploredPct,
    score, stars, par: game.parSeconds, hints: game.hintsUsed,
  };
  const key = `${game.difficulty}-${game.level}`;
  if (!game.best[key] || score > game.best[key].score) {
    game.best[key] = { score, time: Math.round(game.time), stars };
    saveBest();
  }
  game.state = 'complete';
  sound.portal(); setTimeout(() => sound.fanfare(), 350);
  burst(game.exitCell.x + 0.5, game.exitCell.y + 0.5, game.theme.accent, 46);
  announce(`Level ${game.level} complete. Score ${score}.`);
}

function burst(x, y, color, n) {
  const rng = new Rng(`${x},${y},${game.time.toFixed(2)}`);
  for (let i = 0; i < n; i++) {
    const a = rng.range(0, Math.PI * 2), sp = rng.range(0.6, 3.2);
    game.particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 0.6, life: rng.range(0.5, 1.3), age: 0, color, r: rng.range(0.03, 0.09) });
  }
}

// ---------- movement & collision ----------

const WALL_HALF = 0.09; // half thickness of a wall, in cells
function wallRectsNear(x, y) {
  const rects = [];
  const cx = Math.floor(x), cy = Math.floor(y);
  for (let gy = cy - 1; gy <= cy + 1; gy++) {
    for (let gx = cx - 1; gx <= cx + 1; gx++) {
      const cell = game.maze.at(gx, gy);
      if (!cell) { rects.push({ x: gx, y: gy, w: 1, h: 1 }); continue; }
      if (cell.walls.n) rects.push({ x: gx - WALL_HALF, y: gy - WALL_HALF, w: 1 + WALL_HALF * 2, h: WALL_HALF * 2 });
      if (cell.walls.s) rects.push({ x: gx - WALL_HALF, y: gy + 1 - WALL_HALF, w: 1 + WALL_HALF * 2, h: WALL_HALF * 2 });
      if (cell.walls.w) rects.push({ x: gx - WALL_HALF, y: gy - WALL_HALF, w: WALL_HALF * 2, h: 1 + WALL_HALF * 2 });
      if (cell.walls.e) rects.push({ x: gx + 1 - WALL_HALF, y: gy - WALL_HALF, w: WALL_HALF * 2, h: 1 + WALL_HALF * 2 });
    }
  }
  return rects;
}

function collide(p, radius) {
  for (const r of wallRectsNear(p.x, p.y)) {
    const nx = Math.max(r.x, Math.min(p.x, r.x + r.w));
    const ny = Math.max(r.y, Math.min(p.y, r.y + r.h));
    const dx = p.x - nx, dy = p.y - ny;
    const d2 = dx * dx + dy * dy;
    if (d2 >= radius * radius) continue;
    if (d2 > 1e-9) {
      const d = Math.sqrt(d2);
      p.x = nx + (dx / d) * radius;
      p.y = ny + (dy / d) * radius;
    } else {
      // Centre inside the wall: push out along the shallowest axis.
      const left = p.x - r.x, right = r.x + r.w - p.x, top = p.y - r.y, bottom = r.y + r.h - p.y;
      const m = Math.min(left, right, top, bottom);
      if (m === left) p.x = r.x - radius;
      else if (m === right) p.x = r.x + r.w + radius;
      else if (m === top) p.y = r.y - radius;
      else p.y = r.y + r.h + radius;
    }
  }
}

function movePlayer(dt) {
  const p = game.player;
  let mx = 0, my = 0;
  if (game.keys.has('left')) mx -= 1;
  if (game.keys.has('right')) mx += 1;
  if (game.keys.has('up')) my -= 1;
  if (game.keys.has('down')) my += 1;
  if (mx !== 0 || my !== 0) game.path = [];
  if (mx === 0 && my === 0 && game.path.length > 0) {
    const target = game.path[0];
    const tx = target.x + 0.5, ty = target.y + 0.5;
    const dx = tx - p.x, dy = ty - p.y;
    if (Math.hypot(dx, dy) < 0.22) game.path.shift();
    else { mx = dx; my = dy; }
  }
  const len = Math.hypot(mx, my);
  p.moving = len > 0;
  if (!p.moving) return;
  const hurry = game.keys.has('hurry') ? 1.45 : 1;
  const speed = 4.3 * hurry;
  const stepX = (mx / len) * speed * dt;
  const stepY = (my / len) * speed * dt;
  const beforeX = p.x, beforeY = p.y;
  p.x += stepX; collide(p, 0.3);
  p.y += stepY; collide(p, 0.3);
  const moved = Math.hypot(p.x - beforeX, p.y - beforeY);
  game.distance += moved;
  const newSteps = Math.floor(game.distance * 2);
  if (newSteps > game.steps) {
    game.steps = newSteps;
    if (game.steps % 2 === 0) sound.step();
  }
  if (mx !== 0) p.face = mx > 0 ? 1 : -1;
  p.walkPhase += dt * speed * 2.4;
  if (moved < Math.hypot(stepX, stepY) * 0.25 && performance.now() - (p.lastBump || 0) > 350) {
    p.lastBump = performance.now(); sound.bump();
  }
}

function updateWisps(dt) {
  const pc = playerCell();
  for (const w of game.wisps) {
    w.repath -= dt;
    if (!w.target || w.repath <= 0) {
      const distToPlayer = Math.hypot(w.x - game.player.x, w.y - game.player.y);
      let goal = null;
      if (distToPlayer < 5.5) {
        const route = game.maze.path(w.cell, pc);
        if (route && route.length > 1) goal = route[1];
      }
      if (!goal) {
        const options = game.maze.neighbours(w.cell);
        goal = options[Math.floor(Math.random() * options.length)] || w.cell;
      }
      w.target = goal;
      w.repath = 0.9;
    }
    const tx = w.target.x + 0.5, ty = w.target.y + 0.5;
    const dx = tx - w.x, dy = ty - w.y;
    const d = Math.hypot(dx, dy);
    if (d < 0.06) { w.cell = w.target; w.target = null; }
    else {
      w.x += (dx / d) * w.speed * dt;
      w.y += (dy / d) * w.speed * dt;
      w.cell = game.maze.at(Math.floor(w.x), Math.floor(w.y)) || w.cell;
    }
    // A brush with a wisp: cold, costly, but never fatal.
    if (game.player.invuln <= 0 && Math.hypot(w.x - game.player.x, w.y - game.player.y) < 0.52) {
      game.player.invuln = 2.2;
      game.penalties += 150;
      game.time += 5;
      game.flash = 1;
      const away = Math.atan2(game.player.y - w.y, game.player.x - w.x);
      game.player.x += Math.cos(away) * 0.55;
      game.player.y += Math.sin(away) * 0.55;
      collide(game.player, 0.3);
      // Keep any click-to-walk route: she stumbles, then walks on.
      sound.wisp();
      say('A wisp brushes past — +5s, −150. Keep your lantern high!', 3);
    }
  }
}

function update(dt) {
  if (game.state !== 'playing') return;
  game.time += dt;
  game.player.invuln = Math.max(0, game.player.invuln - dt);
  game.flash = Math.max(0, game.flash - dt * 1.6);
  movePlayer(dt);
  markExplored();
  updateWisps(dt);
  for (const shard of game.shards) {
    if (!shard.taken && Math.hypot(shard.cell.x + 0.5 - game.player.x, shard.cell.y + 0.5 - game.player.y) < 0.55) {
      shard.taken = true;
      const n = game.shards.filter((s) => s.taken).length;
      sound.shard(n);
      burst(shard.cell.x + 0.5, shard.cell.y + 0.5, '#ffe9a8', 22);
      say(`Star shard ${n} of ${game.shards.length} — the lantern burns brighter.`, 2.5);
    }
  }
  for (const pt of game.particles) { pt.age += dt; pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.vy += dt * 0.8; }
  game.particles = game.particles.filter((pt) => pt.age < pt.life);
  updateCamera(dt * 4);
  if (playerCell() === game.exitCell
      && Math.hypot(game.exitCell.x + 0.5 - game.player.x, game.exitCell.y + 0.5 - game.player.y) < 0.6) {
    completeLevel();
  }
}

function updateCamera(snap = 0.12) {
  const viewCells = Math.max(9, Math.min(15, W / 92));
  game.cellPx = W / viewCells;
  const tx = game.player.x * game.cellPx - W / 2;
  const ty = game.player.y * game.cellPx - H / 2;
  const maxX = Math.max(0, game.maze.cols * game.cellPx - W);
  const maxY = Math.max(0, game.maze.rows * game.cellPx - H);
  const clampX = Math.max(-60, Math.min(maxX + 60, tx));
  const clampY = Math.max(-60, Math.min(maxY + 60, ty));
  const k = Math.min(1, snap);
  game.camX += (clampX - game.camX) * k;
  game.camY += (clampY - game.camY) * k;
}

// ---------- rendering ----------

function fmtTime(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawMaze(now) {
  const { maze, theme } = game;
  const px = game.cellPx;
  ctx.fillStyle = '#070a14';
  ctx.fillRect(0, 0, W, H);
  ctx.save();
  ctx.translate(-game.camX, -game.camY);
  const x0 = Math.max(0, Math.floor(game.camX / px) - 1);
  const y0 = Math.max(0, Math.floor(game.camY / px) - 1);
  const x1 = Math.min(maze.cols - 1, Math.ceil((game.camX + W) / px) + 1);
  const y1 = Math.min(maze.rows - 1, Math.ceil((game.camY + H) / px) + 1);
  // Floors with seeded decoration.
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const cell = maze.at(x, y);
      ctx.fillStyle = (x + y) % 2 === 0 ? theme.floorA : theme.floorB;
      ctx.fillRect(x * px, y * px, px + 1, px + 1);
      for (const item of game.decor.get(cell) || []) {
        ctx.fillStyle = item.kind === 0 ? 'rgba(255,255,255,0.07)' : item.kind === 1 ? 'rgba(0,0,0,0.18)' : 'rgba(255,233,168,0.10)';
        ctx.beginPath();
        ctx.arc((x + item.dx) * px, (y + item.dy) * px, item.r * px, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  // Start marker: a small stone circle where the walk began.
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc((game.startCell.x + 0.5) * px, (game.startCell.y + 0.5) * px, px * 0.3, 0, Math.PI * 2);
  ctx.stroke();
  // Hint / click-to-walk route dots.
  const route = now < game.hintUntil ? game.hintPath : game.path;
  if (route.length > 0) {
    ctx.fillStyle = now < game.hintUntil ? 'rgba(255,217,122,0.85)' : 'rgba(168,230,255,0.7)';
    for (const cell of route) {
      ctx.beginPath();
      ctx.arc((cell.x + 0.5) * px, (cell.y + 0.5) * px, px * 0.055, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  drawPortal(now);
  for (const shard of game.shards) if (!shard.taken) drawShard(shard, now);
  // Walls: hedges / stone with a lit top edge, drawn as thick strokes.
  ctx.lineCap = 'round';
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const cell = maze.at(x, y);
      const segs = [];
      if (cell.walls.n) segs.push([x, y, x + 1, y]);
      if (cell.walls.w) segs.push([x, y, x, y + 1]);
      if (y === maze.rows - 1 && cell.walls.s) segs.push([x, y + 1, x + 1, y + 1]);
      if (x === maze.cols - 1 && cell.walls.e) segs.push([x + 1, y, x + 1, y + 1]);
      for (const [ax, ay, bx, by] of segs) {
        ctx.strokeStyle = theme.wall;
        ctx.lineWidth = px * 0.2;
        ctx.beginPath(); ctx.moveTo(ax * px, ay * px); ctx.lineTo(bx * px, by * px); ctx.stroke();
        ctx.strokeStyle = theme.wallTop;
        ctx.lineWidth = px * 0.09;
        ctx.beginPath();
        ctx.moveTo(ax * px, ay * px - px * 0.035);
        ctx.lineTo(bx * px, by * px - px * 0.035);
        ctx.stroke();
      }
    }
  }
  // Fireflies drift above the hedges.
  for (const f of game.fireflies) {
    const fx = f.x + Math.sin(now * f.speed + f.phase) * 0.35;
    const fy = f.y + Math.cos(now * f.speed * 0.8 + f.phase) * 0.3;
    const tw = 0.35 + 0.65 * Math.abs(Math.sin(now * 1.4 + f.phase));
    ctx.fillStyle = `rgba(255,233,168,${0.55 * tw})`;
    ctx.beginPath(); ctx.arc(fx * px, fy * px, Math.max(1.6, px * 0.035), 0, Math.PI * 2); ctx.fill();
  }
  for (const w of game.wisps) drawWisp(w, now);
  drawPlayer(now);
  for (const pt of game.particles) {
    ctx.globalAlpha = Math.max(0, 1 - pt.age / pt.life);
    ctx.fillStyle = pt.color;
    ctx.beginPath(); ctx.arc(pt.x * px, pt.y * px, pt.r * px, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.restore();
  drawFog(now);
  drawCompass(now);
}

const fogCanvas = document.createElement('canvas');
function drawFog(now) {
  const cfg = levelConfig(game.level);
  const px = game.cellPx;
  fogCanvas.width = Math.max(2, Math.round(W / 2));
  fogCanvas.height = Math.max(2, Math.round(H / 2));
  const f = fogCanvas.getContext('2d');
  f.setTransform(0.5, 0, 0, 0.5, 0, 0);
  f.clearRect(0, 0, W, H);
  f.fillStyle = `rgba(${game.theme.fog},0.97)`;
  f.fillRect(0, 0, W, H);
  f.globalCompositeOperation = 'destination-out';
  // Explored ground stays dimly visible: the map you have earned.
  f.fillStyle = 'rgba(0,0,0,0.34)';
  for (const cell of game.explored) {
    f.fillRect(cell.x * px - game.camX - 2, cell.y * px - game.camY - 2, px + 4, px + 4);
  }
  // Lantern light: a soft radial hole that breathes a little.
  const flicker = 1 + Math.sin(now * 7.3) * 0.015 + Math.sin(now * 13.7) * 0.01;
  const lx = game.player.x * px - game.camX;
  const ly = game.player.y * px - game.camY;
  const lr = cfg.lantern * px * flicker;
  const grad = f.createRadialGradient(lx, ly, lr * 0.12, lx, ly, lr);
  grad.addColorStop(0, 'rgba(0,0,0,1)');
  grad.addColorStop(0.62, 'rgba(0,0,0,0.92)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  f.fillStyle = grad;
  f.beginPath(); f.arc(lx, ly, lr, 0, Math.PI * 2); f.fill();
  // The portal glows through fog once its cell has been explored.
  if (game.explored.has(game.exitCell)) {
    const ex = (game.exitCell.x + 0.5) * px - game.camX;
    const ey = (game.exitCell.y + 0.5) * px - game.camY;
    const eg = f.createRadialGradient(ex, ey, 4, ex, ey, px * 1.5);
    eg.addColorStop(0, 'rgba(0,0,0,0.95)');
    eg.addColorStop(1, 'rgba(0,0,0,0)');
    f.fillStyle = eg;
    f.beginPath(); f.arc(ex, ey, px * 1.5, 0, Math.PI * 2); f.fill();
  }
  ctx.drawImage(fogCanvas, 0, 0, W, H);
  // Warm tint inside the lantern's reach.
  const warm = ctx.createRadialGradient(lx, ly, 10, lx, ly, lr);
  warm.addColorStop(0, 'rgba(255,196,96,0.20)');
  warm.addColorStop(1, 'rgba(255,196,96,0)');
  ctx.fillStyle = warm;
  ctx.beginPath(); ctx.arc(lx, ly, lr, 0, Math.PI * 2); ctx.fill();
  if (game.flash > 0) {
    ctx.fillStyle = `rgba(150,200,255,${game.flash * 0.22})`;
    ctx.fillRect(0, 0, W, H);
  }
}

function drawPortal(now) {
  const px = game.cellPx;
  const cx = (game.exitCell.x + 0.5) * px;
  const cy = (game.exitCell.y + 0.5) * px;
  const pulse = 1 + Math.sin(now * 2.6) * 0.07;
  const glow = ctx.createRadialGradient(cx, cy, 2, cx, cy, px * 0.85 * pulse);
  glow.addColorStop(0, 'rgba(255,240,190,0.95)');
  glow.addColorStop(0.45, `${game.theme.accent}aa`);
  glow.addColorStop(1, 'rgba(255,217,122,0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(cx, cy, px * 0.85 * pulse, 0, Math.PI * 2); ctx.fill();
  // Two counter-rotating rings of sparks.
  for (let ring = 0; ring < 2; ring++) {
    const radius = px * (ring === 0 ? 0.34 : 0.24) * pulse;
    const dir = ring === 0 ? 1 : -1;
    for (let i = 0; i < 10; i++) {
      const a = dir * now * 1.7 + (i / 10) * Math.PI * 2;
      ctx.fillStyle = ring === 0 ? '#fff6d8' : game.theme.accent;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * radius, cy + Math.sin(a) * radius * 1.18, px * 0.045, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.strokeStyle = '#fff6d8';
  ctx.lineWidth = Math.max(2, px * 0.05);
  ctx.beginPath();
  ctx.ellipse(cx, cy, px * 0.3 * pulse, px * 0.42 * pulse, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#fff6d8';
  ctx.font = `700 ${Math.max(11, px * 0.24)}px Georgia, serif`;
  ctx.textAlign = 'center';
  ctx.fillText('EXIT', cx, cy - px * 0.58);
}

function drawShard(shard, now) {
  const px = game.cellPx;
  const cx = (shard.cell.x + 0.5) * px;
  const cy = (shard.cell.y + 0.5 + Math.sin(now * 2.2 + shard.phase) * 0.07) * px;
  const r = px * 0.17;
  const glow = ctx.createRadialGradient(cx, cy, 1, cx, cy, px * 0.5);
  glow.addColorStop(0, 'rgba(255,233,168,0.75)');
  glow.addColorStop(1, 'rgba(255,233,168,0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(cx, cy, px * 0.5, 0, Math.PI * 2); ctx.fill();
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(Math.sin(now * 1.6 + shard.phase) * 0.35);
  ctx.fillStyle = '#ffe9a8';
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const rr = i % 2 === 0 ? r : r * 0.42;
    if (i === 0) ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
    else ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#fffdf2';
  ctx.beginPath(); ctx.arc(0, 0, r * 0.32, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawWisp(w, now) {
  const px = game.cellPx;
  const bob = Math.sin(now * 2.4 + w.phase) * 0.08;
  const cx = w.x * px;
  const cy = (w.y + bob) * px;
  const glow = ctx.createRadialGradient(cx, cy, 1, cx, cy, px * 0.62);
  glow.addColorStop(0, 'rgba(190,225,255,0.8)');
  glow.addColorStop(1, 'rgba(140,190,255,0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(cx, cy, px * 0.62, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(225,242,255,0.92)';
  ctx.beginPath();
  ctx.ellipse(cx, cy, px * 0.2, px * 0.26, 0, 0, Math.PI * 2);
  ctx.fill();
  // Tattered tail.
  ctx.beginPath();
  ctx.moveTo(cx - px * 0.18, cy + px * 0.16);
  for (let i = 0; i <= 4; i++) {
    ctx.lineTo(cx - px * 0.18 + (i / 4) * px * 0.36, cy + px * (0.3 + (i % 2) * 0.1 + Math.sin(now * 5 + i) * 0.02));
  }
  ctx.lineTo(cx + px * 0.18, cy + px * 0.16);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#274b73';
  const look = Math.atan2(game.player.y - w.y, game.player.x - w.x);
  const ex = Math.cos(look) * px * 0.05, ey = Math.sin(look) * px * 0.04;
  ctx.beginPath(); ctx.arc(cx - px * 0.07 + ex, cy - px * 0.04 + ey, px * 0.032, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(cx + px * 0.07 + ex, cy - px * 0.04 + ey, px * 0.032, 0, Math.PI * 2); ctx.fill();
}

function drawPlayer(now) {
  const p = game.player;
  const px = game.cellPx;
  const bob = p.moving ? Math.abs(Math.sin(p.walkPhase)) * 0.05 : Math.sin(now * 2) * 0.015;
  const cx = p.x * px;
  const cy = (p.y - bob) * px;
  if (p.invuln > 0 && Math.floor(now * 10) % 2 === 0) ctx.globalAlpha = 0.45;
  // Shadow.
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath(); ctx.ellipse(cx, p.y * px + px * 0.26, px * 0.24, px * 0.09, 0, 0, Math.PI * 2); ctx.fill();
  // Cloak.
  ctx.fillStyle = '#7a3b4f';
  ctx.beginPath();
  ctx.moveTo(cx, cy - px * 0.34);
  ctx.quadraticCurveTo(cx + px * 0.3, cy - px * 0.05, cx + px * 0.24, cy + px * 0.3);
  ctx.quadraticCurveTo(cx, cy + px * 0.38, cx - px * 0.24, cy + px * 0.3);
  ctx.quadraticCurveTo(cx - px * 0.3, cy - px * 0.05, cx, cy - px * 0.34);
  ctx.fill();
  ctx.fillStyle = '#96506a';
  ctx.beginPath();
  ctx.moveTo(cx, cy - px * 0.34);
  ctx.quadraticCurveTo(cx + px * 0.2, cy, cx + px * 0.15, cy + px * 0.3);
  ctx.quadraticCurveTo(cx, cy + px * 0.36, cx - px * 0.05, cy + px * 0.3);
  ctx.quadraticCurveTo(cx - px * 0.12, cy, cx, cy - px * 0.34);
  ctx.fill();
  // Hood and face.
  ctx.fillStyle = '#5d2c3d';
  ctx.beginPath(); ctx.arc(cx, cy - px * 0.3, px * 0.19, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#f2c9a4';
  ctx.beginPath(); ctx.arc(cx + p.face * px * 0.03, cy - px * 0.28, px * 0.125, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#3a2430';
  ctx.beginPath(); ctx.arc(cx + p.face * px * 0.08, cy - px * 0.3, px * 0.026, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(cx + p.face * px * 0.005, cy - px * 0.3, px * 0.026, 0, Math.PI * 2); ctx.fill();
  // Lantern, held out toward the facing side, swinging as she walks.
  const swing = p.moving ? Math.sin(p.walkPhase) * 0.06 : Math.sin(now * 1.8) * 0.02;
  const lx = cx + p.face * px * 0.34;
  const ly = cy + px * (0.08 + swing);
  ctx.strokeStyle = '#f2c9a4';
  ctx.lineWidth = px * 0.07;
  ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(cx + p.face * px * 0.14, cy); ctx.lineTo(lx, ly - px * 0.1); ctx.stroke();
  const flame = ctx.createRadialGradient(lx, ly, 1, lx, ly, px * 0.34);
  flame.addColorStop(0, 'rgba(255,246,216,0.95)');
  flame.addColorStop(1, 'rgba(255,196,96,0)');
  ctx.fillStyle = flame;
  ctx.beginPath(); ctx.arc(lx, ly, px * 0.34, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#3a2c1c';
  ctx.lineWidth = Math.max(1.6, px * 0.035);
  roundRect(lx - px * 0.09, ly - px * 0.13, px * 0.18, px * 0.26, px * 0.04);
  ctx.stroke();
  ctx.fillStyle = '#ffdf8a';
  ctx.beginPath(); ctx.ellipse(lx, ly + px * 0.01, px * 0.045, px * 0.085, 0, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 1;
}

function drawCompass(now) {
  if (game.state !== 'playing') return;
  const px = game.cellPx;
  const cx = game.player.x * px - game.camX;
  const cy = game.player.y * px - game.camY;
  const angle = Math.atan2(game.exitCell.y + 0.5 - game.player.y, game.exitCell.x + 0.5 - game.player.x);
  const dist = Math.hypot(game.exitCell.x + 0.5 - game.player.x, game.exitCell.y + 0.5 - game.player.y);
  const r = px * 0.78 + Math.sin(now * 2.4) * 3;
  const ax = cx + Math.cos(angle) * r;
  const ay = cy + Math.sin(angle) * r;
  ctx.save();
  ctx.translate(ax, ay);
  ctx.rotate(angle);
  ctx.fillStyle = 'rgba(255,217,122,0.9)';
  ctx.beginPath();
  ctx.moveTo(11, 0); ctx.lineTo(-7, -6); ctx.lineTo(-3, 0); ctx.lineTo(-7, 6);
  ctx.closePath(); ctx.fill();
  ctx.restore();
  ctx.fillStyle = 'rgba(255,233,168,0.85)';
  ctx.font = '600 11px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText(`${Math.round(dist)}`, ax, ay - 14);
}

// ---------- HUD, minimap, screens ----------

function button(id, x, y, w, h, label, opts = {}) {
  const hover = game.mouse.x >= x && game.mouse.x <= x + w && game.mouse.y >= y && game.mouse.y <= y + h;
  ctx.fillStyle = opts.primary ? (hover ? '#e8b84b' : '#d9a83a') : hover ? 'rgba(255,233,168,0.28)' : 'rgba(10,14,28,0.72)';
  ctx.strokeStyle = opts.primary ? '#ffe9a8' : 'rgba(255,233,168,0.55)';
  ctx.lineWidth = 1.4;
  roundRect(x, y, w, h, 9);
  ctx.fill(); ctx.stroke();
  ctx.fillStyle = opts.primary ? '#2b1d05' : '#ffe9a8';
  ctx.font = `${opts.primary ? '700' : '600'} ${opts.font || 15}px Georgia, serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x + w / 2, y + h / 2 + 1);
  ctx.textBaseline = 'alphabetic';
  game.buttons.push({ id, x, y, w, h });
  return hover;
}

function panel(x, y, w, h) {
  ctx.fillStyle = 'rgba(8,11,24,0.78)';
  ctx.strokeStyle = 'rgba(255,217,122,0.4)';
  ctx.lineWidth = 1.4;
  roundRect(x, y, w, h, 14);
  ctx.fill(); ctx.stroke();
}

function drawMinimap() {
  const { maze, theme } = game;
  const mw = Math.min(196, W * 0.24);
  const scale = mw / maze.cols;
  const mh = scale * maze.rows;
  const x = W - mw - 16, y = 94;
  panel(x - 8, y - 26, mw + 16, mh + 38);
  ctx.fillStyle = '#ffe9a8';
  ctx.font = '700 12px Georgia, serif';
  ctx.textAlign = 'left';
  ctx.fillText(`MAP · ${game.exploredPct}% explored`, x, y - 9);
  ctx.fillStyle = 'rgba(255,255,255,0.05)';
  ctx.fillRect(x, y, mw, mh);
  for (const cell of game.explored) {
    ctx.fillStyle = theme.wallTop;
    ctx.globalAlpha = 0.5;
    ctx.fillRect(x + cell.x * scale, y + cell.y * scale, scale, scale);
  }
  ctx.globalAlpha = 1;
  ctx.strokeStyle = 'rgba(10,14,28,0.85)';
  ctx.lineWidth = Math.max(1, scale * 0.16);
  ctx.beginPath();
  for (const cell of game.explored) {
    const cx = x + cell.x * scale, cy = y + cell.y * scale;
    if (cell.walls.n) { ctx.moveTo(cx, cy); ctx.lineTo(cx + scale, cy); }
    if (cell.walls.w) { ctx.moveTo(cx, cy); ctx.lineTo(cx, cy + scale); }
    if (cell.walls.s) { ctx.moveTo(cx, cy + scale); ctx.lineTo(cx + scale, cy + scale); }
    if (cell.walls.e) { ctx.moveTo(cx + scale, cy); ctx.lineTo(cx + scale, cy + scale); }
  }
  ctx.stroke();
  for (const shard of game.shards) {
    if (!shard.taken && game.explored.has(shard.cell)) {
      ctx.fillStyle = '#ffe9a8';
      ctx.beginPath();
      ctx.arc(x + (shard.cell.x + 0.5) * scale, y + (shard.cell.y + 0.5) * scale, Math.max(2, scale * 0.22), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  if (game.explored.has(game.exitCell)) {
    ctx.fillStyle = theme.accent;
    ctx.font = `700 ${Math.max(10, scale * 1.1)}px Georgia, serif`;
    ctx.textAlign = 'center';
    ctx.fillText('✦', x + (game.exitCell.x + 0.5) * scale, y + (game.exitCell.y + 0.85) * scale);
  }
  ctx.fillStyle = '#fff6d8';
  ctx.strokeStyle = '#7a3b4f';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(x + game.player.x * scale, y + game.player.y * scale, Math.max(3, scale * 0.34), 0, Math.PI * 2);
  ctx.fill(); ctx.stroke();
}

function drawHud(now) {
  const shards = game.shards.filter((s) => s.taken).length;
  panel(14, 12, Math.min(560, W - 250), 44);
  ctx.fillStyle = '#ffe9a8';
  ctx.font = '700 16px Georgia, serif';
  ctx.textAlign = 'left';
  ctx.fillText(`Level ${game.level} · ${game.theme.name}`, 28, 40);
  ctx.font = '600 15px Georgia, serif';
  ctx.fillStyle = '#f4ead2';
  const stats = `⏱ ${fmtTime(game.time)} / par ${fmtTime(game.parSeconds)}   👣 ${game.steps}   ✦ ${shards}/${game.shards.length}   Score ${liveScore()}`;
  ctx.fillText(stats, 28 + Math.min(230, W * 0.24), 40);
  const bw = 92, gap = 8;
  let bx = W - 16 - (bw * 4 + gap * 3);
  if (W > 760) {
    button('hint', bx, 12, bw, 36, 'Hint (H)'); bx += bw + gap;
    button('restart', bx, 12, bw, 36, 'Restart (R)'); bx += bw + gap;
    button('pause', bx, 12, bw, 36, game.state === 'paused' ? 'Resume' : 'Pause (P)'); bx += bw + gap;
    button('mute', bx, 12, bw, 36, sound.muted ? 'Sound off' : 'Sound on');
  }
  drawMinimap();
  if (now < game.messageUntil && game.message) {
    ctx.font = '600 16px Georgia, serif';
    const tw = ctx.measureText(game.message).width + 36;
    panel((W - tw) / 2, H - 64, tw, 40);
    ctx.fillStyle = '#ffe9a8';
    ctx.textAlign = 'center';
    ctx.fillText(game.message, W / 2, H - 38);
  }
  ctx.fillStyle = 'rgba(244,234,210,0.75)';
  ctx.font = '13px Georgia, serif';
  ctx.textAlign = 'left';
  ctx.fillText('WASD / arrows move · Shift hurry · click a corridor to walk there · H hint', 16, H - 16);
}

function drawTitle(now) {
  drawMaze(now);
  ctx.fillStyle = 'rgba(5,7,16,0.55)';
  ctx.fillRect(0, 0, W, H);
  const cx = W / 2;
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffe9a8';
  ctx.font = `700 ${Math.min(76, W * 0.075)}px Georgia, serif`;
  ctx.shadowColor = 'rgba(255,196,96,0.65)';
  ctx.shadowBlur = 26;
  ctx.fillText('Lantern Labyrinth', cx, H * 0.2);
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#f4ead2';
  ctx.font = 'italic 19px Georgia, serif';
  ctx.fillText('Carry your lantern through the fog. The map fills as you walk —', cx, H * 0.2 + 38);
  ctx.fillText('gather the star shards, mind the wisps, and find the glowing way out.', cx, H * 0.2 + 64);
  const cards = Object.entries(DIFFICULTIES);
  const cardW = Math.min(270, (W - 120) / 3);
  const cardH = 148;
  const startX = cx - (cardW * 3 + 36) / 2;
  const cardY = H * 0.42;
  cards.forEach(([key, d], i) => {
    const x = startX + i * (cardW + 18);
    const hover = game.mouse.x >= x && game.mouse.x <= x + cardW && game.mouse.y >= cardY && game.mouse.y <= cardY + cardH;
    ctx.fillStyle = hover ? 'rgba(255,217,122,0.22)' : 'rgba(8,11,24,0.82)';
    ctx.strokeStyle = key === 'explorer' ? '#ffd97a' : 'rgba(255,233,168,0.45)';
    ctx.lineWidth = key === 'explorer' ? 2.2 : 1.4;
    roundRect(x, cardY, cardW, cardH, 16);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#ffe9a8';
    ctx.font = '700 25px Georgia, serif';
    ctx.fillText(d.label, x + cardW / 2, cardY + 42);
    ctx.fillStyle = '#f4ead2';
    ctx.font = '14px Georgia, serif';
    wrapText(d.blurb, x + cardW / 2, cardY + 70, cardW - 34, 19);
    const best = game.best[`${key}-1`];
    ctx.fillStyle = 'rgba(255,233,168,0.8)';
    ctx.font = 'italic 13px Georgia, serif';
    ctx.fillText(best ? `Best level 1: ${best.score} pts · ${'★'.repeat(best.stars)}` : `${d.cols}×${d.rows} maze · ${d.wisps} wisp${d.wisps > 1 ? 's' : ''}`, x + cardW / 2, cardY + cardH - 18);
    game.buttons.push({ id: `start-${key}`, x, y: cardY, w: cardW, h: cardH });
  });
  ctx.fillStyle = 'rgba(244,234,210,0.9)';
  ctx.font = '15px Georgia, serif';
  ctx.fillText('Move: WASD / arrow keys, or click a corridor to walk there · Shift: hurry · H: hint · P: pause · R: restart', cx, cardY + cardH + 46);
  ctx.fillText('Every level is a fresh procedural maze — bigger, darker, with more wisps. The golden arrow always points home.', cx, cardY + cardH + 72);
}

function wrapText(text, cx, y, maxWidth, lineHeight) {
  const words = text.split(' ');
  let line = '', yy = y;
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      ctx.fillText(line, cx, yy);
      line = word; yy += lineHeight;
    } else line = test;
  }
  if (line) ctx.fillText(line, cx, yy);
}

function drawComplete(now) {
  drawMaze(now);
  ctx.fillStyle = 'rgba(5,7,16,0.5)';
  ctx.fillRect(0, 0, W, H);
  const s = game.completeStats;
  const w = Math.min(520, W - 48), h = 430;
  const x = (W - w) / 2, y = (H - h) / 2;
  panel(x, y, w, h);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffe9a8';
  ctx.font = '700 38px Georgia, serif';
  ctx.fillText('The way out!', W / 2, y + 62);
  ctx.font = 'italic 17px Georgia, serif';
  ctx.fillStyle = '#f4ead2';
  ctx.fillText(`Level ${s.level} · ${s.theme} — lantern still burning.`, W / 2, y + 92);
  ctx.font = '44px Georgia, serif';
  ctx.fillStyle = '#ffd97a';
  ctx.fillText('★'.repeat(s.stars) + '☆'.repeat(3 - s.stars), W / 2, y + 148);
  const rows = [
    ['Time', `${fmtTime(s.time)}  (par ${fmtTime(s.par)})`],
    ['Steps', `${s.steps}`],
    ['Star shards', `${s.shards} of ${s.shardTotal}`],
    ['Map explored', `${s.exploredPct}%`],
    ['Hints used', `${s.hints}`],
    ['Score', `${s.score}`],
  ];
  ctx.font = '17px Georgia, serif';
  rows.forEach(([label, value], i) => {
    const ry = y + 192 + i * 30;
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(244,234,210,0.75)';
    ctx.fillText(label, x + 70, ry);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#ffe9a8';
    ctx.fillText(value, x + w - 70, ry);
  });
  button('next', W / 2 - 190, y + h - 64, 180, 46, `Level ${s.level + 1} →`, { primary: true, font: 17 });
  button('replay', W / 2 + 10, y + h - 64, 180, 46, 'Replay level', { font: 16 });
}

function drawPaused(now) {
  drawMaze(now);
  drawHud(now);
  ctx.fillStyle = 'rgba(5,7,16,0.55)';
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffe9a8';
  ctx.font = '700 44px Georgia, serif';
  ctx.fillText('Paused', W / 2, H / 2 - 30);
  ctx.font = '16px Georgia, serif';
  ctx.fillStyle = '#f4ead2';
  ctx.fillText('The fog waits with you.', W / 2, H / 2 + 4);
  button('pause', W / 2 - 90, H / 2 + 28, 180, 46, 'Resume (P)', { primary: true, font: 17 });
  button('title', W / 2 - 90, H / 2 + 88, 180, 42, 'Back to title');
}

// ---------- input ----------

const KEYMAP = {
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
  ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down',
  ShiftLeft: 'hurry', ShiftRight: 'hurry',
};

function useHint() {
  if (game.state !== 'playing') return;
  game.hintPath = game.maze.path(playerCell(), game.exitCell) || [];
  game.hintUntil = performance.now() / 1000 + 4;
  game.hintsUsed += 1;
  sound.ensure(); sound.hint();
  say('The lantern flares — follow the golden dots. (−100)', 2.5);
}

function handleAction(id) {
  sound.ensure();
  if (id.startsWith('start-')) startGame(id.slice(6), 1);
  else if (id === 'hint') useHint();
  else if (id === 'restart' && (game.state === 'playing' || game.state === 'paused')) {
    buildLevel(game.level); game.state = 'playing'; sound.ui();
    say('A fresh fog rolls in. Same maze, new walk.', 2.5);
  } else if (id === 'pause') {
    if (game.state === 'playing') game.state = 'paused';
    else if (game.state === 'paused') game.state = 'playing';
    sound.ui();
  } else if (id === 'mute') { sound.toggleMute(); }
  else if (id === 'next') { buildLevel(game.level + 1); game.state = 'playing'; say(`Level ${game.level} — ${game.theme.name}.`, 3.5); }
  else if (id === 'replay') { buildLevel(game.level); game.state = 'playing'; }
  else if (id === 'title') { game.state = 'title'; buildLevel(1); }
}

window.addEventListener('keydown', (e) => {
  if (KEYMAP[e.code]) { game.keys.add(KEYMAP[e.code]); e.preventDefault(); }
  if (e.code === 'KeyH') useHint();
  if (e.code === 'KeyP' || e.code === 'Escape') handleAction('pause');
  if (e.code === 'KeyR') handleAction('restart');
  if (e.code === 'KeyM') handleAction('mute');
  if (e.code === 'Enter' && game.state === 'title') startGame('explorer', 1);
  if (e.code === 'Enter' && game.state === 'complete') handleAction('next');
});
window.addEventListener('keyup', (e) => { if (KEYMAP[e.code]) game.keys.delete(KEYMAP[e.code]); });

canvas.addEventListener('pointermove', (e) => { game.mouse.x = e.clientX; game.mouse.y = e.clientY; });
canvas.addEventListener('pointerdown', (e) => {
  game.mouse.x = e.clientX; game.mouse.y = e.clientY;
  sound.ensure();
  for (let i = game.buttons.length - 1; i >= 0; i--) {
    const b = game.buttons[i];
    if (e.clientX >= b.x && e.clientX <= b.x + b.w && e.clientY >= b.y && e.clientY <= b.y + b.h) {
      handleAction(b.id);
      return;
    }
  }
  if (game.state !== 'playing') return;
  // Click a corridor: walk there along the shortest route.
  const gx = Math.floor((e.clientX + game.camX) / game.cellPx);
  const gy = Math.floor((e.clientY + game.camY) / game.cellPx);
  const target = game.maze.at(gx, gy);
  if (!target) return;
  const route = game.maze.path(playerCell(), target);
  if (route && route.length > 1) {
    game.path = route.slice(1);
    sound.ui();
  }
});

// ---------- deterministic screenshot scenes ----------

function stageShot(kind) {
  if (kind === 'title') {
    game.difficulty = 'explorer';
    buildLevel(2);
    walkSolution(0.4);
    game.state = 'title';
  } else if (kind === 'play') {
    game.difficulty = 'explorer';
    buildLevel(2);
    walkSolution(0.45);
    game.time = 83; game.steps = 118; game.distance = 59;
    if (game.shards[0]) game.shards[0].taken = true;
    game.state = 'playing';
    game.message = 'Star shard 1 of 4 — the lantern burns brighter.';
    game.messageUntil = Infinity;
  } else if (kind === 'deep') {
    game.difficulty = 'explorer';
    buildLevel(4);
    walkSolution(0.82);
    game.time = 164; game.steps = 231; game.distance = 115.5;
    game.shards.forEach((s, i) => { s.taken = i < 3; });
    game.state = 'playing';
    game.hintPath = game.maze.path(playerCell(), game.exitCell) || [];
    game.hintUntil = Infinity;
  } else if (kind === 'complete') {
    game.difficulty = 'explorer';
    buildLevel(2);
    walkSolution(1);
    game.time = 96; game.steps = 154; game.distance = 77;
    game.shards.forEach((s, i) => { s.taken = i < 3; });
    completeLevel();
    game.state = 'complete';
  }
  markExplored();
  updateCamera(1);
}

function walkSolution(fraction) {
  const route = game.solution;
  const upto = Math.max(1, Math.floor(route.length * fraction));
  for (let i = 0; i < upto; i++) {
    const cell = route[i];
    game.player.x = cell.x + 0.5;
    game.player.y = cell.y + 0.5;
    markExplored();
    // Also reveal a little around the walked route, as the lantern would.
    for (const c of game.maze.cells) {
      const dx = c.x - cell.x, dy = c.y - cell.y;
      if (dx * dx + dy * dy <= 4) game.explored.add(c);
    }
  }
  const last = route[Math.min(upto, route.length - 1)];
  game.player.x = last.x + 0.5;
  game.player.y = last.y + 0.5;
  game.player.face = 1;
}

// ---------- main loop ----------

buildLevel(1);
if (SHOT) stageShot(SHOT);

let lastTs = performance.now();
function frame(ts) {
  const dt = Math.min(0.05, (ts - lastTs) / 1000);
  lastTs = ts;
  const now = SHOT ? 12.5 : ts / 1000;
  if (!SHOT) update(dt);
  game.buttons = [];
  if (game.state === 'title') drawTitle(now);
  else if (game.state === 'complete') drawComplete(now);
  else if (game.state === 'paused') drawPaused(now);
  else { drawMaze(now); drawHud(now); }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// A small handle for automated play-testing.
window.__lantern = {
  game, startGame, buildLevel, useHint, handleAction,
  state: () => ({
    state: game.state, level: game.level, time: game.time, steps: game.steps,
    exploredPct: game.exploredPct, shards: game.shards.filter((s) => s.taken).length,
    player: { x: game.player.x, y: game.player.y },
    exit: { x: game.exitCell.x, y: game.exitCell.y },
    score: liveScore(),
  }),
  walkToExit: () => { game.path = (game.maze.path(playerCell(), game.exitCell) || []).slice(1); },
};
