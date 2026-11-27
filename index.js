import * as THREE from 'three';
import { initPlayer, updatePlayer, spawnPlayer } from './player.js';
import * as world from './world.js';

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x87ceeb);
scene.fog = new THREE.Fog(0x9fb4e8, 40, 120);

const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 200);

scene.add(new THREE.AmbientLight(0xffffff, 0.55));
const sun = new THREE.DirectionalLight(0xfff0d0, 1.1);
sun.position.set(30, 50, 20);
sun.castShadow = true;
sun.shadow.camera.left = -30; sun.shadow.camera.right = 30;
sun.shadow.camera.top = 30; sun.shadow.camera.bottom = -30;
scene.add(sun);
scene.add(sun.target);

// Spawn Town island
world.init(scene);

// Player starts in the plaza, south of the fountain, facing north
const player = initPlayer(scene);
spawnPlayer(0, 6, Math.PI);

// Virtual joystick
const input = { x: 0, y: 0 };
const joy = document.getElementById('joy');
const knob = document.getElementById('knob');
let joyId = null;
function setJoy(e) {
  const r = joy.getBoundingClientRect();
  let dx = e.clientX - (r.left + r.width / 2);
  let dy = e.clientY - (r.top + r.height / 2);
  const max = r.width / 2;
  const len = Math.hypot(dx, dy);
  if (len > max) { dx = dx / len * max; dy = dy / len * max; }
  input.x = dx / max; input.y = dy / max;
  knob.style.transform = `translate(${dx}px,${dy}px)`;
}
joy.addEventListener('pointerdown', e => { joyId = e.pointerId; joy.setPointerCapture(joyId); setJoy(e); });
joy.addEventListener('pointermove', e => { if (e.pointerId === joyId) setJoy(e); });
const endJoy = e => {
  if (e.pointerId !== joyId) return;
  joyId = null; input.x = input.y = 0; knob.style.transform = '';
};
joy.addEventListener('pointerup', endJoy);
joy.addEventListener('pointercancel', endJoy);

// Action buttons (jump, dash)
const actions = { jump: false, dash: false };
document.getElementById('jumpBtn').addEventListener('pointerdown', e => { e.preventDefault(); actions.jump = true; });
document.getElementById('dashBtn').addEventListener('pointerdown', e => { e.preventDefault(); actions.dash = true; });

// Shift-lock toggle: player always faces where the camera looks
let lock = false;
const lockBtn = document.getElementById('lockBtn');
function toggleLock() { lock = !lock; lockBtn.classList.toggle('on', lock); }
lockBtn.addEventListener('pointerdown', e => { e.preventDefault(); toggleLock(); });

// Camera: swipe anywhere on the screen (not on joystick/buttons) to turn it
let camYaw = 0;          // 0 = camera behind player looking north (-z)
let camPitch = 0.5;      // radians above the player
const CAM_DIST = 11;
const SENS = 0.005;
let lookId = null, lastX = 0, lastY = 0;
const cv = renderer.domElement;
cv.addEventListener('pointerdown', e => {
  if (lookId !== null) return;
  lookId = e.pointerId; lastX = e.clientX; lastY = e.clientY;
  cv.setPointerCapture(lookId);
});
cv.addEventListener('pointermove', e => {
  if (e.pointerId !== lookId) return;
  camYaw -= (e.clientX - lastX) * SENS;
  camPitch += (e.clientY - lastY) * SENS;
  camPitch = Math.max(0.05, Math.min(1.3, camPitch));
  lastX = e.clientX; lastY = e.clientY;
});
const endLook = e => { if (e.pointerId === lookId) lookId = null; };
cv.addEventListener('pointerup', endLook);
cv.addEventListener('pointercancel', endLook);

// Keyboard (for testing on PC): WASD move, Space jump, Shift dash,
// C = shift-lock, arrow keys = turn camera
const keys = {};
addEventListener('keydown', e => {
  keys[e.code] = true;
  if (e.repeat) return;
  if (e.code === 'Space') actions.jump = true;
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') actions.dash = true;
  if (e.code === 'KeyC') toggleLock();
});
addEventListener('keyup', e => keys[e.code] = false);

addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
});

let shoulder = 0; // smooth over-the-shoulder offset in lock mode
const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05);

  if (keys.ArrowLeft) camYaw += 2 * dt;
  if (keys.ArrowRight) camYaw -= 2 * dt;
  if (keys.ArrowUp) camPitch = Math.max(0.05, camPitch - 1.5 * dt);
  if (keys.ArrowDown) camPitch = Math.min(1.3, camPitch + 1.5 * dt);

  let ix = input.x, iy = input.y;
  if (keys.KeyA) ix -= 1;
  if (keys.KeyD) ix += 1;
  if (keys.KeyW) iy -= 1;
  if (keys.KeyS) iy += 1;
  updatePlayer(dt, { x: ix, y: iy }, camYaw, actions, lock);

  // orbit camera around the player
  const p = player.pos;
  const sy = Math.sin(camYaw), cy = Math.cos(camYaw);
  shoulder += ((lock ? 1.6 : 0) - shoulder) * Math.min(1, dt * 8);
  const tx = p.x + cy * shoulder, ty = p.y + 1.5, tz = p.z - sy * shoulder;
  const hd = Math.cos(camPitch) * CAM_DIST;
  const camX = tx + sy * hd;
  const camZ = tz + cy * hd;
  const camY = Math.max(ty + Math.sin(camPitch) * CAM_DIST, world.groundAt(camX, camZ) + 1);
  camera.position.set(camX, camY, camZ);
  camera.lookAt(tx, ty, tz);

  sun.position.set(p.x + 30, p.y + 50, p.z + 20);
  sun.target.position.copy(p);
  sun.target.updateMatrixWorld();

  world.update(dt, camera.position);
  renderer.render(scene, camera);
});