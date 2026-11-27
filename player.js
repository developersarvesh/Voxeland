import * as THREE from 'three';
import { groundAt, blockedAt } from './world.js';

// R6-style rig: head, torso, left/right arm, left/right leg.
let group, armL, armR, legL, legR;
const pos = new THREE.Vector3(0, 0, 0);
let walkT = 0;
const SPEED = 6;
const MAX_STEP = 0.6;   // highest ledge walkable without jumping
const LIMIT = 46;       // stay on the island
const RADIUS = 0.5;     // body radius for collision with solid objects

// jump + dash tuning
const GRAVITY = 32;
const JUMP_V = 13;        // peak ~2.6 units: enough to hop up one terrace (2 units)
const DASH_SPEED = 22;
const DASH_TIME = 0.18;   // seconds
const DASH_CD = 0.9;      // cooldown seconds
let vy = 0, grounded = true, jumpBuf = 0;
let dashT = 0, dashCd = 0, dashX = 0, dashZ = 0;

function part(w, h, d, color) {
  const m = new THREE.Mesh(
    new THREE.BoxGeometry(w, h, d),
    new THREE.MeshLambertMaterial({ color })
  );
  m.castShadow = true;
  return m;
}

function limb(w, h, d, color, x, y) {
  const pivot = new THREE.Group();
  const mesh = part(w - 0.04, h - 0.04, d - 0.04, color);
  mesh.position.y = -h / 2 - 0.02;
  pivot.add(mesh);
  pivot.position.set(x, y, 0);
  return pivot;
}

function makeHeadGeometry() {
  const h = 1.2, rb = 0.58, rt = 0.62, cr = 0.25, n = 8;
  const pts = [new THREE.Vector2(0, -h / 2)];
  for (let i = 0; i <= n; i++) {
    const a = -Math.PI / 2 + (i / n) * (Math.PI / 2);
    pts.push(new THREE.Vector2(rb - cr + Math.cos(a) * cr, -h / 2 + cr + Math.sin(a) * cr));
  }
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * (Math.PI / 2);
    pts.push(new THREE.Vector2(rt - cr + Math.cos(a) * cr, h / 2 - cr + Math.sin(a) * cr));
  }
  pts.push(new THREE.Vector2(0, h / 2));
  return new THREE.LatheGeometry(pts, 32);
}

export function initPlayer(scene) {
  group = new THREE.Group();

  const skin = 0xffd54a, shirt = 0x2979ff, pants = 0x37474f;

  const torso = part(2, 2, 1, shirt);
  torso.position.y = 3;

  const head = new THREE.Mesh(makeHeadGeometry(), new THREE.MeshLambertMaterial({ color: skin }));
  head.castShadow = true;
  head.position.y = 4.6;

  const faceMat = new THREE.MeshBasicMaterial({ color: 0x1a1a1a });

  const Rf = 0.605, eyeX = 0.17;
  for (const sx of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.08, 16, 12), faceMat);
    eye.scale.set(0.6, 1.7, 0.3);
    eye.position.set(sx * eyeX, 4.74, Math.sqrt(Rf * Rf - eyeX * eyeX) - 0.01);
    eye.rotation.y = sx * Math.asin(eyeX / Rf);
    group.add(eye);
  }

  const Rs = 0.595, pts = [];
  for (let i = 0; i <= 14; i++) {
    const x = -0.3 + (i / 14) * 0.6;
    const y = 4.38 + 0.14 * Math.pow(x / 0.3, 2);
    pts.push(new THREE.Vector3(x, y, Math.sqrt(Rs * Rs - x * x) + 0.005));
  }
  const smile = new THREE.Mesh(
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.035, 8, false),
    faceMat
  );
  group.add(smile);

  armL = limb(1, 2, 1, skin, -1.5, 4);
  armR = limb(1, 2, 1, skin, 1.5, 4);
  legL = limb(1, 2, 1, pants, -0.5, 1.9);
  legR = limb(1, 2, 1, pants, 0.5, 1.9);

  group.add(torso, head, armL, armR, legL, legR);
  group.scale.setScalar(0.5);
  scene.add(group);
  return { group, pos };
}

export function spawnPlayer(x, z, faceY = 0) {
  pos.set(x, groundAt(x, z), z);
  vy = 0; grounded = true; dashT = 0; dashCd = 0;
  group.rotation.y = faceY;
  group.position.copy(pos);
}

const clampL = v => Math.max(-LIMIT, Math.min(LIMIT, v));

// Move by (dx, dz). Blocked by high cliffs and solid objects (trees, rocks, walls...).
// Slides along obstacles. If already stuck inside something, moving out is always allowed.
function tryMove(dx, dz) {
  const stuck = blockedAt(pos.x, pos.z, RADIUS);
  const ok = (x, z) =>
    groundAt(x, z) <= pos.y + MAX_STEP && (stuck || !blockedAt(x, z, RADIUS));
  const nx = clampL(pos.x + dx), nz = clampL(pos.z + dz);
  if (ok(nx, nz)) { pos.x = nx; pos.z = nz; return; }
  if (ok(nx, pos.z)) { pos.x = nx; return; }
  if (ok(pos.x, nz)) { pos.z = nz; }
}

// smoothly turn the body toward an angle
function turnTo(target, rate, dt) {
  let diff = target - group.rotation.y;
  diff = Math.atan2(Math.sin(diff), Math.cos(diff));
  group.rotation.y += diff * Math.min(1, dt * rate);
}

// input: {x,y}, y negative = forward. camYaw: camera yaw.
// actions: {jump, dash} flags (cleared here after use).
// lock: true = always face the camera direction (shift-lock).
export function updatePlayer(dt, input, camYaw, actions = {}, lock = false) {
  const len = Math.hypot(input.x, input.y);
  const moving = len > 0.1;

  // world-space move direction (relative to the camera)
  let wx = 0, wz = 0;
  if (moving) {
    const k = Math.min(len, 1) / len;
    const ix = input.x * k, iy = input.y * k;
    const c = Math.cos(camYaw), s = Math.sin(camYaw);
    wx = ix * c + iy * s;
    wz = -ix * s + iy * c;
  }

  // buttons
  if (actions.jump) jumpBuf = 0.12;
  jumpBuf = Math.max(0, jumpBuf - dt);
  dashCd = Math.max(0, dashCd - dt);
  if (actions.dash && dashCd <= 0 && dashT <= 0) {
    if (moving) {
      const l = Math.hypot(wx, wz);
      dashX = wx / l; dashZ = wz / l;
    } else {
      dashX = Math.sin(group.rotation.y); dashZ = Math.cos(group.rotation.y);
    }
    dashT = DASH_TIME;
    dashCd = DASH_CD;
    if (!grounded) vy = 0; // hang in the air during an air dash
    if (!lock) group.rotation.y = Math.atan2(dashX, dashZ);
  }
  actions.jump = false;
  actions.dash = false;

  if (dashT > 0) {
    // dash: fast straight move, no steering, no gravity
    dashT -= dt;
    tryMove(dashX * DASH_SPEED * dt, dashZ * DASH_SPEED * dt);
    walkT += dt * 18;
  } else if (moving) {
    tryMove(wx * SPEED * dt, wz * SPEED * dt);
    if (!lock) turnTo(Math.atan2(wx, wz), 12, dt);
    walkT += dt * 10;
  } else {
    walkT = 0;
  }

  // shift-lock: body always faces where the camera looks
  if (lock && dashT <= 0) turnTo(Math.atan2(-Math.sin(camYaw), -Math.cos(camYaw)), 16, dt);

  // jump
  if (jumpBuf > 0 && grounded) { vy = JUMP_V; grounded = false; jumpBuf = 0; }

  // vertical: gravity, landing, stepping up, walking off ledges
  const g = groundAt(pos.x, pos.z);
  if (!grounded) {
    if (dashT <= 0) vy -= GRAVITY * dt;
    pos.y += vy * dt;
    if (pos.y <= g && vy <= 0) { pos.y = g; vy = 0; grounded = true; }
    else if (pos.y < g) pos.y = g;
  } else if (g > pos.y) {
    pos.y = g;                       // step up
  } else if (g < pos.y - 0.01) {
    grounded = false; vy = 0;        // walked off an edge
  }

  // animation
  const swing = (moving || dashT > 0) ? Math.sin(walkT) * 0.9 : 0;
  if (!grounded) {
    armL.rotation.x = -2.4; armR.rotation.x = -2.4; // arms up in the air
    legL.rotation.x = 0.3; legR.rotation.x = -0.3;
  } else {
    armL.rotation.x = swing;
    armR.rotation.x = -swing;
    legL.rotation.x = -swing * 0.4;
    legR.rotation.x = swing * 0.4;
  }

  group.position.copy(pos);
}