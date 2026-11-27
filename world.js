import * as THREE from 'three';

// ---------- palette ----------
const C = {
  g1: '#4caf50', g2: '#43a047', g3: '#5bbd5f', slab: '#2e6b31',
  cliff: '#37803a', cliff2: '#2e7031',
  tan: '#d7b98a', tan2: '#cfae7e',
  red: '#d32f2f', red2: '#c62828', white: '#f5f5f5', cream: '#efe3c2',
  brown: '#7a4a2a', grey: '#9e9e9e', grey2: '#8d8d8d', stone: '#8a93a8',
  blue: '#4fc3f7', glass: '#81d4fa', board: '#e8d5a8', board2: '#dcc690',
  bark: '#6b4226', bark2: '#5a3720', rbark: '#7a3f2b', rbark2: '#6a3524'
};
const SPRUCE = ['#174d26', '#1e5b2c', '#25703a', '#2e8545', '#3a9a50'];
const REDW = ['#1c5229', '#25703a', '#2f8444'];
const OAK = ['#2e7d32', '#43a047', '#4caf50', '#5cba58', '#7ccf5e'];

const WALL = C.cream;   // all house walls: one colour
const WOOD = C.bark;    // doorway arch colour

const CH = 16;          // chunk size (world units)
const STUD_DIST = 45;   // chunks farther than this drop studs
const HALF = 48;        // island is 96 x 96
const G = 24;           // terrace grid: 24 x 24 cells
const CELL = 4;         // cell width in units

// ---------- seeded random ----------
let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const pick = a => a[Math.floor(rnd() * a.length)];

// ---------- stud texture: 2x2 studs per tile (1 tile = 1 world unit) ----------
// Stud size = 0.5 unit = the width of the player's foot.
const STUD_TILE = 2;
const texCache = {};
function studTexture(color) {
  if (texCache[color]) return texCache[color];
  const size = 512;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, size, size);
  const step = size / STUD_TILE;
  const pad = step * 0.16;
  const s = step - pad * 2;
  let r = 1;
  const rand = () => { r = (r * 16807) % 2147483647; return r / 2147483647; };
  for (let y = 0; y < STUD_TILE; y++) {
    for (let x = 0; x < STUD_TILE; x++) {
      const px = x * step + pad, py = y * step + pad;
      const v = (rand() - 0.5) * 0.07;
      ctx.fillStyle = `rgba(255,255,255,${0.09 + v})`;
      ctx.fillRect(px, py, s, s);
      ctx.fillStyle = `rgba(255,255,255,${0.30 + v})`;
      ctx.fillRect(px, py, s, s * 0.18);
      ctx.fillRect(px, py, s * 0.18, s);
      ctx.fillStyle = `rgba(0,0,0,${0.22 - v})`;
      ctx.fillRect(px, py + s * 0.82, s, s * 0.18);
      ctx.fillRect(px + s * 0.82, py, s * 0.18, s);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  texCache[color] = tex;
  return tex;
}

const matCache = {};
function mats(c) {
  return matCache[c] || (matCache[c] = {
    near: new THREE.MeshStandardMaterial({ map: studTexture(c), roughness: 0.45 }),
    far: new THREE.MeshStandardMaterial({ color: c, roughness: 0.5 })
  });
}

// ---------- brick geometry: bevelled box, studs on the flat top only ----------
const geoCache = {};
function brickGeo(w, h, d) {
  const key = w + 'x' + h + 'x' + d;
  if (geoCache[key]) return geoCache[key];
  const b = 0.02, hy = h - b, k = 0.7071;
  const p = [], n = [], u = [];
  const q = (nr, v, uv) => {
    for (const i of [0, 1, 2, 0, 2, 3]) {
      p.push(v[i][0], v[i][1], v[i][2]);
      n.push(nr[0], nr[1], nr[2]);
      u.push(uv ? uv[i][0] : 0, uv ? uv[i][1] : 0);
    }
  };
  q([0, 0, 1], [[0, 0, d], [w, 0, d], [w, hy, d], [0, hy, d]]);
  q([0, 0, -1], [[w, 0, 0], [0, 0, 0], [0, hy, 0], [w, hy, 0]]);
  q([1, 0, 0], [[w, 0, d], [w, 0, 0], [w, hy, 0], [w, hy, d]]);
  q([-1, 0, 0], [[0, 0, 0], [0, 0, d], [0, hy, d], [0, hy, 0]]);
  q([0, k, k], [[0, hy, d], [w, hy, d], [w - b, h, d - b], [b, h, d - b]]);
  q([0, k, -k], [[w, hy, 0], [0, hy, 0], [b, h, b], [w - b, h, b]]);
  q([k, k, 0], [[w, hy, d], [w, hy, 0], [w - b, h, b], [w - b, h, d - b]]);
  q([-k, k, 0], [[0, hy, 0], [0, hy, d], [b, h, d - b], [b, h, b]]);
  q([0, 1, 0], [[b, h, d - b], [w - b, h, d - b], [w - b, h, b], [b, h, b]],
    [[b, d - b], [w - b, d - b], [w - b, b], [b, b]]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2));
  geoCache[key] = g;
  return g;
}

// ---------- brick store: chunk -> (size|colour|cast) -> positions ----------
// All coordinates are in world units (1 unit = 1 brick). Brick h=1, plate h=0.5.
const store = new Map();
const flats = []; // floor plates (plaza, path, house floors): [x, z, w, d], top at 0.5
let cast = true;
function put(x, y, z, w, h, d, c) {
  const cx = Math.floor(x / CH), cz = Math.floor(z / CH);
  const ck = cx + ',' + cz;
  let ch = store.get(ck);
  if (!ch) { ch = { cx, cz, map: new Map() }; store.set(ck, ch); }
  const k = w + 'x' + h + 'x' + d + '|' + c + '|' + (cast ? 1 : 0);
  let g = ch.map.get(k);
  if (!g) { g = { w, h, d, c, cast, list: [] }; ch.map.set(k, g); }
  g.list.push(x, y, z);
}

// ---------- solid objects (collision) ----------
// Each box is [x0, z0, x1, z1] on the ground plane. Tall enough that nothing is jumped over.
const solids = [];
function solid(x0, z0, x1, z1) { solids.push([x0, z0, x1, z1]); }

// True if a circle of radius r at (wx, wz) touches any solid object.
export function blockedAt(wx, wz, r = 0.5) {
  for (const b of solids) {
    const nx = Math.max(b[0], Math.min(wx, b[2]));
    const nz = Math.max(b[1], Math.min(wz, b[3]));
    const dx = wx - nx, dz = wz - nz;
    if (dx * dx + dz * dz < r * r) return true;
  }
  return false;
}

// Small bricks: mostly 1x2 and 1x1, some 2x2. Staggered rows of depth 2.
function fill(x0, z0, w, d, y, h, cols, skip) {
  if (y === 0 && h === 0.5) flats.push([x0, z0, w, d]);
  const add = (x, z, ww, dd) => {
    if (skip && skip(x, z, ww, dd)) return;
    put(x, y, z, ww, h, dd, pick(cols));
  };
  let r = 0;
  for (let z = z0; z < z0 + d; r++) {
    const rd = Math.min(2, z0 + d - z);
    let x = x0;
    const end = x0 + w;
    if (r % 2 && w > 2) { add(x, z, 1, rd); x += 1; }
    while (x < end) {
      const ww = (end - x >= 2 && rnd() < 0.25) ? 2 : 1;
      if (ww === 1 && rd === 2 && rnd() < 0.4) {
        add(x, z, 1, 1);
        add(x, z + 1, 1, 1);
      } else {
        add(x, z, ww, rd);
      }
      x += ww;
    }
    z += rd;
  }
}

// BIG bricks (2x2, 2x4, 4x4) for trees, rocks, big shapes. Staggered rows.
function fillBig(x0, z0, w, d, y, cols) {
  let r = 0;
  for (let z = z0; z < z0 + d; r++) {
    const left = z0 + d - z;
    const rd = (left >= 4 && rnd() < 0.6) ? 4 : (left >= 2 ? 2 : 1);
    let x = x0;
    const end = x0 + w;
    if (r % 2 && w > 4) { put(x, y, z, 2, 1, rd, pick(cols)); x += 2; }
    while (x < end) {
      const rem = end - x;
      let ww = pick([4, 4, 2, 2]);
      if (ww > rem) ww = rem >= 2 ? 2 : 1;
      put(x, y, z, ww, 1, rd, pick(cols));
      x += ww;
    }
    z += rd;
  }
}

// One wall layer of 1x4 / 1x2 / 1x1 bricks, staggered by row.
// cuts = [[from,to,colour]]: filled with one brick of that colour,
// or left EMPTY when colour is null (window hole).
function wallRun(ax, fixed, a, b, y, row, col, cuts = []) {
  const place = (s, e, c) => {
    if (!c) return;
    if (ax === 'x') put(s, y, fixed, e - s, 1, 1, c);
    else put(fixed, y, s, 1, 1, e - s, c);
  };
  const seg = (s, e) => {
    let pos = s, first = true;
    while (pos < e) {
      const rem = e - pos;
      let len = rem >= 4 ? 4 : rem >= 2 ? 2 : 1;
      if (first && row % 2 && rem >= 3) len = 2;
      first = false;
      place(pos, pos + len, col);
      pos += len;
    }
  };
  let pos = a;
  for (const c of cuts.slice().sort((p, q) => p[0] - q[0])) {
    seg(pos, c[0]);
    place(c[0], c[1], c[2]);
    pos = c[1];
  }
  seg(pos, b);
}

// Hollow rectangle of walls (used by the fountain ring)
function rectWalls(x, z, w, d, y0, layers, colA, colB) {
  for (let L = 0; L < layers; L++) {
    const col = L % 2 ? colB : colA, y = y0 + L;
    wallRun('x', z + d - 1, x, x + w, y, L, col);
    wallRun('x', z, x, x + w, y, L, col);
    wallRun('z', x, z + 1, z + d - 1, y, L, col);
    wallRun('z', x + w - 1, z + 1, z + d - 1, y, L, col);
  }
}

// ---------- terrain terraces ----------
const lv = []; // lv[cz][cx] = level 0..3 (each level = 2 layers = 2 units high)
function buildLevels() {
  for (let cz = 0; cz < G; cz++) {
    lv.push([]);
    for (let cx = 0; cx < G; cx++) {
      const wx = cx * CELL - HALF + CELL / 2, wz = cz * CELL - HALF + CELL / 2;
      const m = Math.max(Math.abs(wx), Math.abs(wz));
      const ring = Math.min(1, Math.max(0, (m - 26) / 12));
      const n = (Math.sin(cx * 1.7 + 1) + Math.cos(cz * 1.3 + 2) + Math.sin((cx + cz) * 0.9)) / 3;
      let l = Math.round(ring * (1.4 + n * 1.6));
      l = Math.max(0, Math.min(3, l));
      if (Math.abs(wx) <= 8 && wz < 0) l = 0; // flat corridor for the path
      lv[cz].push(l);
    }
  }
}
function heightAt(wx, wz) {
  const cx = Math.min(G - 1, Math.max(0, Math.floor((wx + HALF) / CELL)));
  const cz = Math.min(G - 1, Math.max(0, Math.floor((wz + HALF) / CELL)));
  return lv[cz][cx] * 2;
}
// Ground the player stands on: terrace height, or 0.5 on plaza/path/house floor plates
export function groundAt(wx, wz) {
  const h = heightAt(wx, wz);
  if (h < 0.5) {
    for (const f of flats) {
      if (wx >= f[0] && wx <= f[0] + f[2] && wz >= f[1] && wz <= f[1] + f[3]) return 0.5;
    }
  }
  return h;
}
// lowest and highest ground under an s x s footprint
function span(x, z, s) {
  let lo = 99, hi = -99;
  for (const dx of [0.5, s - 0.5]) for (const dz of [0.5, s - 0.5]) {
    const h = heightAt(x + dx, z + dz);
    lo = Math.min(lo, h); hi = Math.max(hi, h);
  }
  return [lo, hi];
}

// ---------- trees ----------
const taken = [];
function free(x, z, r) { return !taken.some(t => Math.hypot(t[0] - x, t[1] - z) < t[2] + r); }

// centred square layer
function layer(cx, cz, w, y, cols) { fillBig(cx - w / 2, cz - w / 2, w, w, y, cols); }

function spruce(x, z) {
  const [lo, hi] = span(x, z, 2);
  const baseW = 6 + 2 * Math.floor(rnd() * 3);       // 6, 8, 10
  const tierH = 2 + Math.floor(rnd() * 2);           // 2 or 3 layers
  for (let y = lo; y < hi + 3; y++) fillBig(x, z, 2, 2, y, [C.bark, C.bark2]);
  solid(x, z, x + 2, z + 2);                         // trunk collision
  let y = hi + 3, w = baseW, t = 0;
  while (w >= 2) {
    const sh = (w > 2 && rnd() < 0.3) ? pick([-1, 1]) : 0;
    for (let l = 0; l < tierH; l++) {
      const c = SPRUCE[Math.min(4, l === 0 ? t : t + 1)];
      layer(x + 1 + sh, z + 1, w, y + l, [c]);
    }
    y += tierH; w -= 2; t++;
  }
}

function redwood(x, z) {
  const [lo, hi] = span(x, z, 4);
  for (let y = lo; y < hi; y++) fillBig(x, z, 4, 4, y, [C.rbark, C.rbark2]);
  fillBig(x - 1, z - 1, 6, 6, hi, [C.rbark2, C.rbark]);       // root flare
  solid(x - 1, z - 1, x + 5, z + 5);                          // trunk + flare collision
  for (let y = hi + 1; y < hi + 10; y++) fillBig(x, z, 4, 4, y, [C.rbark, C.rbark2]);
  const c = hi + 10, cx = x + 2, cz = z + 2;
  for (let i = 0; i < 3; i++) layer(cx, cz, 12, c + i, [REDW[0]]);
  for (let i = 3; i < 5; i++) layer(cx, cz, 8, c + i, [REDW[1]]);
  for (let i = 5; i < 7; i++) layer(cx, cz, 4, c + i, [REDW[2]]);
  for (let i = 0; i < 3; i++) {                                 // side lobes
    const lx = cx + pick([-5, -4, 4, 5]), lz = cz + pick([-5, -4, 4, 5]);
    const ly = c - 1 + Math.floor(rnd() * 3);
    for (let l = 0; l < 3; l++) layer(lx, lz, 6, ly + l, [REDW[l === 2 ? 1 : 0]]);
  }
}

function oak(x, z) {
  const [lo, hi] = span(x, z, 2);
  for (let y = lo; y < hi + 4; y++) fillBig(x, z, 2, 2, y, [C.bark, C.brown]);
  solid(x, z, x + 2, z + 2);                         // trunk collision
  const c = hi + 4, cx = x + 1, cz = z + 1;
  layer(cx, cz, 8, c, [OAK[0]]);
  layer(cx, cz, 10, c + 1, [OAK[1], OAK[2]]);
  layer(cx, cz, 10, c + 2, [OAK[2], OAK[3]]);
  layer(cx, cz, 8, c + 3, [OAK[3]]);
  layer(cx, cz, 6, c + 4, [OAK[3], OAK[4]]);
  layer(cx, cz, 4, c + 5, [OAK[4]]);
  for (let i = 0; i < 2; i++) {                                 // side lobes
    const lx = cx + pick([-4, 4]), lz = cz + pick([-3, 0, 3]);
    layer(lx, lz, 4, c + 1, [OAK[1]]);
    layer(lx, lz, 4, c + 2, [OAK[2]]);
  }
}

function rock(x, z) {
  const [lo, hi] = span(x, z, 4);
  for (let y = lo; y <= hi; y++) fillBig(x, z, 4, 4, y, [C.grey, C.grey2, C.stone]);
  fillBig(x + 1, z + 1, 2, 2, hi + 1, [C.grey2, C.stone]);
  solid(x, z, x + 4, z + 4);                         // boulder collision
}

// ---------- houses ----------
// 6 deep (x) by 8 long (z). face '+x' = door on the right wall, '-x' = door on the left wall.
// Walls are ONE colour, no frame, no pillars. Only the doorway has a round wooden arch,
// built from small half-size bricks (0.5 unit).
const HW = 6, HD = 8;
const houseRects = [];

// Door wall middle part (z = a+1 .. a+7, y = 0..5) from 0.5-unit bricks:
// open doorway 4 wide, round arch of wood bricks around it, cream bricks elsewhere.
function doorArch(doorX, a) {
  const cz = a + 4;                 // doorway centre
  for (let r = 0; r < 11; r++) {    // 11 rows of 0.5 height (y 0..5.5)
    const y = r * 0.5;
    let run = null;
    const flush = () => {
      if (run && run.cls) put(doorX, y, run.start, 1, 0.5, run.len, run.cls === 'w' ? WOOD : WALL);
      run = null;
    };
    for (let i = 0; i < 12; i++) {
      const z0 = a + 1 + i * 0.5;
      const dz = z0 + 0.25 - cz;
      const dy = y + 0.25 - 3;      // arch circle is centred 3 units up
      const dist = y < 3 ? Math.abs(dz) : Math.hypot(dz, dy);
      let cls = null;               // null = open doorway
      if (dist >= 2.5) cls = (y < 5) ? 'c' : null;   // cream wall around the arch
      else if (dist >= 2) cls = 'w';                 // wooden arch ring
      if (!run || run.cls !== cls) { flush(); run = { cls, start: z0, len: 0 }; }
      run.len += 0.5;
    }
    flush();
  }
}

function house(x, z, face) {
  const w = HW, d = HD, a = z, b = z + d;
  const plus = face === '+x';
  houseRects.push([x - 6, z - 4, x + w + 6, z + d + 4]);
  const doorX = plus ? x + w - 1 : x;
  const backX = plus ? x : x + w - 1;

  // wall collision: door wall (4-wide opening in the middle), back wall, two side walls
  solid(doorX, a, doorX + 1, a + 2);
  solid(doorX, a + 6, doorX + 1, b);
  solid(backX, a, backX + 1, b);
  solid(x, z, x + w, z + 1);
  solid(x, z + d - 1, x + w, z + d);

  // wood floor inside, door threshold, walkway to the plaza (low plates, no shadows)
  cast = false;
  fill(x + 1, z + 1, w - 2, d - 2, 0, 0.5, [C.brown, C.bark]);
  fill(doorX, z + 2, 1, 4, 0, 0.5, [C.brown]);
  fill(plus ? x + w : x - 8, z + 2, 8, 4, 0, 0.5, [C.tan, C.tan2]);
  cast = true;

  // door wall: plain edges + small-brick arch in the middle
  for (let L = 0; L < 5; L++) {
    put(doorX, L, a, 1, 1, 1, WALL);
    put(doorX, L, b - 1, 1, 1, 1, WALL);
  }
  doorArch(doorX, a);

  // back wall (two open windows) and side walls (one open window each), all cream
  for (let L = 0; L < 5; L++) {
    const bc = (L === 1 || L === 2) ? [[a + 2, a + 3, null], [a + 5, a + 6, null]] : [];
    wallRun('z', backX, a, b, L, L, WALL, bc);
    const sc = (L === 1 || L === 2) ? [[x + 2, x + 4, null]] : [];
    wallRun('x', z, x + 1, x + w - 1, L, L, WALL, sc);
    wallRun('x', z + d - 1, x + 1, x + w - 1, L, L, WALL, sc);
  }

  // stepped red roof
  for (let i = 0; i < 4; i++) {
    fill(x - 1 + i, z - 1 + i, w + 2 - 2 * i, d + 2 - 2 * i, 5 + i, 1, [C.red, C.red2]);
  }
}

function buildSpawn() {
  buildLevels();

  // ---- floor + ground + hills (no shadow casting: saves phone performance) ----
  cast = false;
  put(-HALF, -2, -HALF, HALF * 2, 1, HALF * 2, C.slab);
  const holes = [[-8, -8, 16, 16], [-2, -48, 4, 40]];
  const inHole = (x, z, w, d) =>
    holes.some(h => x >= h[0] && z >= h[1] && x + w <= h[0] + h[2] && z + d <= h[1] + h[3]);
  fill(-HALF, -HALF, HALF * 2, HALF * 2, -1, 1, [C.g1, C.g2, C.g3], inHole);

  // terraced hills: top layer bright grass, sides darker, only exposed layers built
  for (let cz = 0; cz < G; cz++) for (let cx = 0; cx < G; cx++) {
    const top = lv[cz][cx] * 2;
    for (let y = 0; y < top; y++) {
      const exposed = y === top - 1 || [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dz]) => {
        const nx = cx + dx, nz = cz + dz;
        if (nx < 0 || nz < 0 || nx >= G || nz >= G) return true;
        return lv[nz][nx] * 2 <= y;
      });
      if (!exposed) continue;
      fill(cx * CELL - HALF, cz * CELL - HALF, CELL, CELL, y, 1,
        y === top - 1 ? [C.g1, C.g2, C.g3] : [C.cliff, C.cliff2]);
    }
  }

  // plaza + path north (half-height plates)
  fill(-8, -8, 16, 16, 0, 0.5, [C.tan, C.tan2]);
  fill(-2, -48, 4, 40, 0, 0.5, [C.tan, C.tan2]);
  cast = true;

  // fountain
  rectWalls(-3, -3, 6, 6, 0.5, 1, C.grey, C.grey2);
  cast = false;
  fill(-2, -2, 4, 4, 0.5, 0.6, [C.blue]);
  cast = true;
  for (let L = 0; L < 3; L++) fill(-1, -1, 2, 2, 0.5 + L, 1, [C.grey, C.grey2]);
  put(-1, 3.5, -1, 2, 0.5, 2, C.blue);
  solid(-3, -3, 3, 3);

  // north gate (to Evergreen Forest)
  for (let L = 0; L < 6; L++) {
    fill(-5, -30, 2, 2, L, 1, [C.grey, C.grey2]);
    fill(3, -30, 2, 2, L, 1, [C.grey, C.grey2]);
  }
  fill(-5, -30, 10, 2, 6, 1, [C.red]);
  fill(-5, -30, 10, 2, 7, 1, [C.red2]);
  solid(-5, -30, -3, -28);
  solid(3, -30, 5, -28);

  // quest board
  put(2, 0.5, 5, 1, 3, 1, C.brown);
  put(7, 0.5, 5, 1, 3, 1, C.brown);
  fill(3, 5, 4, 1, 1.5, 1, [C.board]);
  fill(3, 5, 4, 1, 2.5, 1, [C.board2]);
  solid(2, 5, 8, 6);

  // houses: all doors face the plaza (spawn)
  house(-22, -11, '+x');
  house(-22, 3, '+x');
  house(16, -11, '-x');
  house(16, 3, '-x');

  // ---- forest: spruces, redwoods, oaks, boulders (avoid plaza, path, houses) ----
  const cnt = { spruce: 0, redwood: 0, oak: 0, rock: 0 };
  const cap = { spruce: 34, redwood: 8, oak: 14, rock: 12 };
  for (let i = 0; i < 600; i++) {
    const x = Math.floor(rnd() * 90 - 45), z = Math.floor(rnd() * 90 - 45);
    const m = Math.max(Math.abs(x), Math.abs(z));
    if (Math.hypot(x, z) < 20) continue;
    if (Math.abs(x) < 11 && z < 0) continue;
    if (houseRects.some(r => x > r[0] && x < r[2] && z > r[1] && z < r[3])) continue;
    const r = rnd();
    let type;
    if (m >= 34) type = r < 0.55 ? 'spruce' : r < 0.72 ? 'redwood' : r < 0.9 ? 'oak' : 'rock';
    else type = r < 0.35 ? 'spruce' : r < 0.7 ? 'oak' : 'rock';
    if (cnt[type] >= cap[type]) continue;
    const rad = { spruce: 6, redwood: 9, oak: 7, rock: 3 }[type];
    if (!free(x, z, rad)) continue;
    if (type === 'spruce') spruce(x, z);
    else if (type === 'redwood') redwood(x, z);
    else if (type === 'oak') oak(x, z);
    else rock(x, z);
    taken.push([x, z, rad]);
    cnt[type]++;
  }
}

// ---------- build instanced meshes per chunk ----------
const chunks = [];

export function init(scene) {
  buildSpawn();
  const m4 = new THREE.Matrix4();
  const col = new THREE.Color();
  for (const ch of store.values()) {
    const group = new THREE.Group();
    const rec = {
      x: ch.cx * CH + CH / 2, z: ch.cz * CH + CH / 2,
      near: true, meshes: []
    };
    for (const g of ch.map.values()) {
      const n = g.list.length / 3;
      const m = mats(g.c);
      const mesh = new THREE.InstancedMesh(brickGeo(g.w, g.h, g.d), m.near, n);
      for (let i = 0; i < n; i++) {
        const s = 1.02 + rnd() * 0.02;                     // height jitter 2-4%
        m4.makeScale(1, s, 1);
        m4.setPosition(g.list[i * 3], g.list[i * 3 + 1], g.list[i * 3 + 2]);
        mesh.setMatrixAt(i, m4);
        const k = 0.9 + rnd() * 0.1;                       // colour shift
        col.setRGB(k, k - rnd() * 0.02, k - rnd() * 0.02);
        mesh.setColorAt(i, col);
      }
      mesh.castShadow = g.cast;
      mesh.receiveShadow = true;
      group.add(mesh);
      rec.meshes.push({ mesh, mat: m });
    }
    scene.add(group);
    chunks.push(rec);
  }
}

// Distant chunks drop studs (flat colour)
export function update(dt, camPos) {
  if (!camPos) return;
  for (const ch of chunks) {
    const dist = Math.hypot(camPos.x - ch.x, camPos.z - ch.z);
    const wantNear = ch.near ? dist < STUD_DIST + 8 : dist < STUD_DIST;
    if (wantNear !== ch.near) {
      ch.near = wantNear;
      for (const o of ch.meshes) o.mesh.material = wantNear ? o.mat.near : o.mat.far;
    }
  }
}