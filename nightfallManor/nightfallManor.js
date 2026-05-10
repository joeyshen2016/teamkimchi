import * as THREE from 'three';

// ========== scene setup ==========
const canvas = document.getElementById('game');
const renderer = new THREE.WebGLRenderer({canvas, antialias:true});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0a1220);
scene.fog = new THREE.FogExp2(0x0a1220, 0.025);

const camera = new THREE.PerspectiveCamera(72, innerWidth/innerHeight, 0.05, 200);
camera.position.set(0, 1.6, 0);

function onResize(){
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth/innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', onResize); onResize();

// ========== lighting ==========
const ambient = new THREE.AmbientLight(0x4a5a78, 0.55);
scene.add(ambient);

const moon = new THREE.DirectionalLight(0x8aacd0, 0.7);
moon.position.set(-12, 18, -10);
scene.add(moon);

const fill = new THREE.HemisphereLight(0x6a88aa, 0x1a1208, 0.4);
scene.add(fill);

// flashlight (player held)
const flashlight = new THREE.SpotLight(0xffeac0, 5.0, 22, Math.PI*0.28, 0.4, 1.2);
flashlight.castShadow = false;
const flashTarget = new THREE.Object3D();
scene.add(flashlight); scene.add(flashTarget);
flashlight.target = flashTarget;
let flashOn = true;

// room lights (a few dim point lights so unlit rooms still read)
function addRoomLight(x,y,z,color=0x6a3a2a,intensity=0.6,dist=8){
  const l = new THREE.PointLight(color, intensity, dist, 1.6);
  l.position.set(x,y,z);
  scene.add(l);
  // tiny visible filament
  const m = new THREE.Mesh(
    new THREE.SphereGeometry(0.06, 8, 8),
    new THREE.MeshBasicMaterial({color})
  );
  m.position.copy(l.position);
  scene.add(m);
}

// ========== materials ==========
const matFloor = new THREE.MeshStandardMaterial({color:0x1a1410, roughness:0.95});
const matWall  = new THREE.MeshStandardMaterial({color:0x2a2218, roughness:0.9});
const matWallAlt = new THREE.MeshStandardMaterial({color:0x342418, roughness:0.9});
const matCeil  = new THREE.MeshStandardMaterial({color:0x14100a, roughness:1});
const matWood  = new THREE.MeshStandardMaterial({color:0x4a3018, roughness:0.85});
const matFurn  = new THREE.MeshStandardMaterial({color:0x382418, roughness:0.9});
const matDoor  = new THREE.MeshStandardMaterial({color:0x6a3a1a, roughness:0.7});
const matLockedDoor = new THREE.MeshStandardMaterial({color:0x4a1a1a, roughness:0.7, emissive:0x2a0808, emissiveIntensity:0.6});
const matExitDoor = new THREE.MeshStandardMaterial({color:0x1a3a4a, roughness:0.7, emissive:0x0a2030, emissiveIntensity:0.5});

// ========== world ==========
// House layout: rough rectangle 26 x 20, with internal walls dividing rooms.
// Coordinate space: x: -13..13, z: -10..10. Outside is grass / yard.

const HOUSE = { x0:-13, x1:13, z0:-10, z1:10, h:3.0 };
const colliders = []; // axis-aligned 2D boxes for walls/furniture (player AND enemy collide)

function addBox(x,y,z, sx,sy,sz, mat, opts={}){
  const m = new THREE.Mesh(new THREE.BoxGeometry(sx,sy,sz), mat);
  m.position.set(x,y,z);
  m.castShadow = !!opts.cast;
  m.receiveShadow = true;
  scene.add(m);
  if(opts.collide !== false){
    colliders.push({minX:x-sx/2, maxX:x+sx/2, minZ:z-sz/2, maxZ:z+sz/2, soft:!!opts.soft});
  }
  return m;
}

// outdoor ground (yard around manor)
const ground = new THREE.Mesh(new THREE.PlaneGeometry(80,80), new THREE.MeshStandardMaterial({color:0x0a1208, roughness:1}));
ground.rotation.x = -Math.PI/2; ground.receiveShadow = true; scene.add(ground);

// floor
addBox(0, 0, 0, 26, 0.05, 20, matFloor, {collide:false});
// ceiling
addBox(0, HOUSE.h, 0, 26, 0.05, 20, matCeil, {collide:false});

// outer walls — leave a gap for front door
function addWall(x1,z1,x2,z2, mat=matWall, h=HOUSE.h, t=0.25){
  const cx=(x1+x2)/2, cz=(z1+z2)/2;
  const sx=Math.abs(x2-x1)+t, sz=Math.abs(z2-z1)+t;
  return addBox(cx, h/2, cz, Math.max(sx,t), h, Math.max(sz,t), mat, {cast:true});
}
// south wall (front) — gap from x=-1.5 to 1.5 for door
addWall(HOUSE.x0, HOUSE.z1, -1.5, HOUSE.z1);
addWall(1.5, HOUSE.z1, HOUSE.x1, HOUSE.z1);
// north wall
addWall(HOUSE.x0, HOUSE.z0, HOUSE.x1, HOUSE.z0);
// west wall
addWall(HOUSE.x0, HOUSE.z0, HOUSE.x0, HOUSE.z1);
// east wall
addWall(HOUSE.x1, HOUSE.z0, HOUSE.x1, HOUSE.z1);

// internal divisions — create rooms (gaps = doorways)
// vertical wall at x=-4 (splits W foyer-ish from middle)
addWall(-4, HOUSE.z0, -4, -4);
addWall(-4, -1, -4, 4);
addWall(-4, 6, -4, HOUSE.z1);
// vertical wall at x=4
addWall(4, HOUSE.z0, 4, -4);
addWall(4, -1, 4, 5);
addWall(4, 7, 4, HOUSE.z1);
// horizontal at z=-3 (splits north rooms from middle)
addWall(HOUSE.x0, -3, -8, -3);
addWall(-6, -3, -1, -3);
addWall(2, -3, 7, -3);
addWall(9, -3, HOUSE.x1, -3);
// horizontal at z=4 (splits south foyer area)
addWall(HOUSE.x0, 4, -8, 4);
addWall(-6, 4, -1, 4);
addWall(2, 4, 9, 4);
addWall(11, 4, HOUSE.x1, 4);

// room lights (above ceiling cutouts won't matter, just put under ceiling)
addRoomLight(-9, 2.5, -7, 0xffaa66, 1.6, 12);  // NW bedroom
addRoomLight( 0, 2.5, -7, 0x88aacc, 1.0, 10);  // N hall (cool)
addRoomLight( 9, 2.5, -7, 0xffaa66, 1.6, 12);  // NE study
addRoomLight(-9, 2.5,  0, 0xaa6633, 1.3, 11);  // W kitchen
addRoomLight( 0, 2.5,  0, 0xffbb77, 1.4, 12);  // central dining
addRoomLight( 9, 2.5,  0, 0x9a66bb, 1.2, 11);  // E parlor (purple)
addRoomLight(-9, 2.5,  7, 0xaa6633, 1.3, 11);  // SW closet hall
addRoomLight( 0, 2.5,  7, 0xffaa66, 1.6, 12);  // foyer
addRoomLight( 9, 2.5,  7, 0x9a66bb, 1.2, 11);  // SE storage

// ===== front door (locked target) =====
const exitDoor = addBox(0, 1.4, HOUSE.z1+0.05, 2.6, 2.6, 0.18, matLockedDoor, {cast:true, collide:true});
// the visible "lock glow"
const lockGlow = new THREE.Mesh(
  new THREE.SphereGeometry(0.12, 16, 16),
  new THREE.MeshBasicMaterial({color:0xff5a5a})
);
lockGlow.position.set(0, 1.4, HOUSE.z1+0.18);
scene.add(lockGlow);

// outdoor stoop / pathway lights so player sees they escaped
const stoopL1 = new THREE.PointLight(0x88aacc, 0.6, 10); stoopL1.position.set(-3, 1.6, HOUSE.z1+2); scene.add(stoopL1);
const stoopL2 = new THREE.PointLight(0x88aacc, 0.6, 10); stoopL2.position.set( 3, 1.6, HOUSE.z1+2); scene.add(stoopL2);

// ===== furniture & hide spots =====
const hideSpots = []; // wardrobes you can press E to enter
function addWardrobe(x,z, rot=0){
  const w = 1.4, d = 0.7, h = 2.1;
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = rot;
  const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), matWood);
  body.position.y = h/2; body.castShadow = true; body.receiveShadow = true;
  const door = new THREE.Mesh(new THREE.BoxGeometry(w*0.94, h*0.92, 0.05),
    new THREE.MeshStandardMaterial({color:0x382010, roughness:0.7}));
  door.position.set(0, h/2, d/2 + 0.03);
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.04,8,8),
    new THREE.MeshStandardMaterial({color:0x886633, metalness:0.6, roughness:0.4}));
  knob.position.set(w*0.35, h/2, d/2+0.07);
  g.add(body, door, knob);
  scene.add(g);
  // collider — but soft so we can step into it via interaction
  const cosR = Math.abs(Math.cos(rot)), sinR = Math.abs(Math.sin(rot));
  const sx = w*cosR + d*sinR, sz = w*sinR + d*cosR;
  colliders.push({minX:x-sx/2, maxX:x+sx/2, minZ:z-sz/2, maxZ:z+sz/2});
  hideSpots.push({x, z, group:g, door});
}
addWardrobe(-12, -8.5, 0);
addWardrobe( 12, -8.5, 0);
addWardrobe(-12,  8.5, 0);
addWardrobe( 12,  8.5, 0);

// generic furniture (visual + collide)
function addBed(x,z, rot=0){
  const g = new THREE.Group(); g.position.set(x,0,z); g.rotation.y = rot;
  const frame = new THREE.Mesh(new THREE.BoxGeometry(2.2,0.5,1.4), matWood);
  frame.position.y = 0.25;
  const mattress = new THREE.Mesh(new THREE.BoxGeometry(2.0,0.3,1.25),
    new THREE.MeshStandardMaterial({color:0x6a3a3a, roughness:0.9}));
  mattress.position.y = 0.65;
  const pillow = new THREE.Mesh(new THREE.BoxGeometry(0.6,0.12,0.45),
    new THREE.MeshStandardMaterial({color:0xa89070, roughness:0.9}));
  pillow.position.set(-0.7, 0.86, 0);
  g.add(frame, mattress, pillow); scene.add(g);
  const sx = Math.abs(Math.cos(rot))*2.2 + Math.abs(Math.sin(rot))*1.4;
  const sz = Math.abs(Math.sin(rot))*2.2 + Math.abs(Math.cos(rot))*1.4;
  colliders.push({minX:x-sx/2, maxX:x+sx/2, minZ:z-sz/2, maxZ:z+sz/2});
}
function addTable(x,z, w=1.4, d=0.9){
  const g = new THREE.Group(); g.position.set(x,0,z);
  const top = new THREE.Mesh(new THREE.BoxGeometry(w,0.08,d), matWood);
  top.position.y = 0.85;
  g.add(top);
  for(const [dx,dz] of [[w/2-0.08,d/2-0.08],[-(w/2-0.08),d/2-0.08],[w/2-0.08,-(d/2-0.08)],[-(w/2-0.08),-(d/2-0.08)]]){
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08,0.85,0.08), matWood);
    leg.position.set(dx, 0.42, dz);
    g.add(leg);
  }
  scene.add(g);
  colliders.push({minX:x-w/2, maxX:x+w/2, minZ:z-d/2, maxZ:z+d/2});
}
function addChair(x,z){
  const g = new THREE.Group(); g.position.set(x,0,z);
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.5,0.06,0.5), matWood);
  seat.position.y = 0.5;
  const back = new THREE.Mesh(new THREE.BoxGeometry(0.5,0.6,0.06), matWood);
  back.position.set(0,0.8,-0.22);
  g.add(seat, back); scene.add(g);
  colliders.push({minX:x-0.25, maxX:x+0.25, minZ:z-0.25, maxZ:z+0.25});
}
function addBookshelf(x,z, rot=0){
  const w=1.4, d=0.4, h=2.4;
  const g = new THREE.Group(); g.position.set(x,0,z); g.rotation.y=rot;
  const body = new THREE.Mesh(new THREE.BoxGeometry(w,h,d), matFurn);
  body.position.y = h/2;
  g.add(body);
  for(let i=0;i<4;i++){
    const shelf = new THREE.Mesh(new THREE.BoxGeometry(w*0.9, 0.04, d*0.85),
      new THREE.MeshStandardMaterial({color:0x1a1008, roughness:0.95}));
    shelf.position.y = 0.35 + i*0.55;
    g.add(shelf);
    // some books
    for(let b=0;b<5;b++){
      const bk = new THREE.Mesh(new THREE.BoxGeometry(0.09,0.4,0.22),
        new THREE.MeshStandardMaterial({color: new THREE.Color().setHSL(Math.random(),0.4,0.18+Math.random()*0.1), roughness:0.9}));
      bk.position.set(-w*0.4 + b*0.18, 0.6 + i*0.55, 0);
      g.add(bk);
    }
  }
  scene.add(g);
  const cosR=Math.abs(Math.cos(rot)), sinR=Math.abs(Math.sin(rot));
  const sx=w*cosR+d*sinR, sz=w*sinR+d*cosR;
  colliders.push({minX:x-sx/2, maxX:x+sx/2, minZ:z-sz/2, maxZ:z+sz/2});
}

// NW bedroom
addBed(-9, -7.5, Math.PI/2);
addTable(-11.5, -5.5, 0.8, 0.6);
// NE study
addTable(8, -7);
addChair(8, -8);
addBookshelf(11, -7, -Math.PI/2);
addBookshelf(11, -5, -Math.PI/2);
// W kitchen
addTable(-10, 0, 1.6, 0.9);
addChair(-10, 1);
// central dining
addTable(0, 0.5, 2.4, 1.0);
addChair(-1.4, 0.5); addChair(1.4, 0.5);
addChair(0, -0.6); addChair(0, 1.6);
// E parlor
addBookshelf( 11, 0, -Math.PI/2);
addTable(7, 1, 1.2, 0.7);
// SW closet hall
addTable(-7, 7, 0.9, 0.5);
// SE storage
addTable(7, 7, 1.2, 0.8);
addBookshelf(11, 8, -Math.PI/2);

// internal door visuals (decorative — doorways are physically gaps)
function decorDoorway(x,z, rot=0){
  const g = new THREE.Group(); g.position.set(x,0,z); g.rotation.y=rot;
  const frameTop = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.2, 0.3), matFurn);
  frameTop.position.y = 2.4;
  g.add(frameTop);
  scene.add(g);
}
decorDoorway(-4, -3.5); decorDoorway(4, -3.5);
decorDoorway(-4, 4.5); decorDoorway(4, 4.5);
decorDoorway(-2.5, -3, Math.PI/2); decorDoorway(2.5, -3, Math.PI/2);
decorDoorway(-2.5, 4, Math.PI/2); decorDoorway(2.5, 4, Math.PI/2);

// ===== keys (collectibles) =====
const keys = [];
function addKey(x,z){
  const g = new THREE.Group();
  // ring + teeth
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.12, 0.03, 10, 24),
    new THREE.MeshStandardMaterial({color:0xffd770, emissive:0xaa7720, emissiveIntensity:0.7, metalness:0.7, roughness:0.3})
  );
  ring.rotation.x = Math.PI/2;
  const shaft = new THREE.Mesh(
    new THREE.BoxGeometry(0.32, 0.04, 0.04),
    new THREE.MeshStandardMaterial({color:0xffd770, emissive:0xaa7720, emissiveIntensity:0.7, metalness:0.7, roughness:0.3})
  );
  shaft.position.set(0.18, 0, 0);
  const tooth = new THREE.Mesh(
    new THREE.BoxGeometry(0.05, 0.1, 0.04),
    new THREE.MeshStandardMaterial({color:0xffd770, emissive:0xaa7720, emissiveIntensity:0.7, metalness:0.7, roughness:0.3})
  );
  tooth.position.set(0.32, -0.06, 0);
  g.add(ring, shaft, tooth);
  // glow
  const glow = new THREE.Mesh(
    new THREE.SphereGeometry(0.5, 12, 12),
    new THREE.MeshBasicMaterial({color:0xffd770, transparent:true, opacity:0.05})
  );
  g.add(glow);
  const pl = new THREE.PointLight(0xffd770, 0.6, 3);
  g.add(pl);
  g.position.set(x, 1.05, z);
  scene.add(g);
  keys.push({obj:g, taken:false});
}
// place 3 keys (deterministic interesting spots)
addKey(-9, -7.5);   // on bed in NW bedroom
addKey( 9,  0.5);   // E parlor
addKey(-7,  7);     // SW closet hall table

// ===== pickups visualization helpers =====
const tmpVec = new THREE.Vector3();

// ===== player ==========
const player = {
  pos: new THREE.Vector3(0, 1.6, 8.4),
  yaw: Math.PI,  // facing into the house (+z toward door at south, but they spawn outside facing in)
  pitch: 0,
  vel: new THREE.Vector3(),
  height: 1.6,
  radius: 0.3,
  hp: 3, maxHp: 3,
  noise: 0,        // 0..1, sprint adds, stationary decays
  hidden: false,
  hidingAt: null,  // ref to hideSpot
  iframes: 0,
};
camera.position.copy(player.pos);

// spawn inside the manor (south foyer, facing north into the house)
player.pos.set(0, 1.6, 7.5);
player.yaw = 0;
camera.position.copy(player.pos);

// ===== stalker enemy =====
const stalker = (()=>{
  const g = new THREE.Group();
  // tall, gaunt silhouette — original design (cloaked figure)
  const robe = new THREE.Mesh(
    new THREE.ConeGeometry(0.55, 1.7, 12, 1, true),
    new THREE.MeshStandardMaterial({color:0x12080c, roughness:1, side:THREE.DoubleSide})
  );
  robe.position.y = 0.85;
  const torso = new THREE.Mesh(
    new THREE.CylinderGeometry(0.32, 0.42, 1.2, 12),
    new THREE.MeshStandardMaterial({color:0x1c1014, roughness:0.95})
  );
  torso.position.y = 1.5;
  const head = new THREE.Mesh(
    new THREE.SphereGeometry(0.22, 16, 14),
    new THREE.MeshStandardMaterial({color:0xc0a890, roughness:0.85})
  );
  head.position.y = 2.25;
  // glowing eyes (two small spheres)
  const eyeMat = new THREE.MeshBasicMaterial({color:0xff5a3a});
  const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 8), eyeMat);
  const eyeR = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 8), eyeMat);
  eyeL.position.set(-0.07, 2.27, 0.18);
  eyeR.position.set( 0.07, 2.27, 0.18);
  // hood
  const hood = new THREE.Mesh(
    new THREE.SphereGeometry(0.32, 16, 12, 0, Math.PI*2, 0, Math.PI/2),
    new THREE.MeshStandardMaterial({color:0x0a0408, roughness:1, side:THREE.DoubleSide})
  );
  hood.position.y = 2.32;
  g.add(robe, torso, head, hood, eyeL, eyeR);
  scene.add(g);
  return {
    obj:g,
    pos: new THREE.Vector3(8, 0, -7),
    facing: 0,
    state: 'patrol', // 'patrol' | 'investigate' | 'chase'
    target: new THREE.Vector3(8, 0, -7),
    speed: 1.6,
    waypointIdx: 0,
    eyes: [eyeL, eyeR],
    eyeMat,
    waypoints: [
      new THREE.Vector3(-9, 0, -7),
      new THREE.Vector3( 0, 0, -7),
      new THREE.Vector3( 9, 0, -7),
      new THREE.Vector3( 9, 0,  0),
      new THREE.Vector3( 9, 0,  7),
      new THREE.Vector3( 0, 0,  7),
      new THREE.Vector3(-9, 0,  7),
      new THREE.Vector3(-9, 0,  0),
    ],
    waitT: 0,
    hitCooldown: 0,
  };
})();
stalker.obj.position.copy(stalker.pos);

// ========== input ==========
const state = { started:false, dead:false, won:false, keys:0 };
const keysDown = {};
const GAME_KEYS = new Set(['KeyW','KeyA','KeyS','KeyD','KeyE','KeyF','KeyR',
  'ArrowLeft','ArrowRight','ArrowUp','ArrowDown','ShiftLeft','ShiftRight','Space']);

window.addEventListener('keydown', e=>{
  if(GAME_KEYS.has(e.code)) e.preventDefault();
  if(e.repeat) return;
  keysDown[e.code] = true;
  if(e.code === 'KeyF'){ flashOn = !flashOn; updateFlashlight(); }
  if(e.code === 'KeyE') tryInteract();
  if(e.code === 'KeyR' && (state.dead || state.won)) restart();
}, {capture:true});
window.addEventListener('keyup', e=>{ keysDown[e.code] = false; }, {capture:true});
// also drop all keys on blur so they don't stick
window.addEventListener('blur', ()=>{ for(const k in keysDown) keysDown[k] = false; });

// pointer lock
let locked = false;
canvas.addEventListener('click', () => {
  if(state.started && !state.dead && !state.won) canvas.requestPointerLock();
});
document.addEventListener('pointerlockchange', () => {
  locked = document.pointerLockElement === canvas;
});
addEventListener('mousemove', e=>{
  if(!locked) return;
  player.yaw   -= e.movementX * 0.0024;
  player.pitch -= e.movementY * 0.0024;
  player.pitch = Math.max(-1.3, Math.min(1.3, player.pitch));
});

// start menu
document.getElementById('begin').addEventListener('click', startGame);
document.getElementById('death-retry').addEventListener('click', restart);
document.getElementById('win-retry').addEventListener('click', restart);

function startGame(){
  document.getElementById('start').classList.add('hide');
  state.started = true;
  canvas.requestPointerLock();
}

function restart(){
  // reset world
  player.pos.set(0, 1.6, 7.5);
  player.yaw = 0; player.pitch = 0;
  player.hp = player.maxHp; player.noise = 0; player.iframes = 0;
  player.hidden = false; player.hidingAt = null;
  state.keys = 0; state.dead = false; state.won = false;
  for(const k of keys){ k.taken=false; k.obj.visible = true; }
  stalker.pos.set(8, 0, -7); stalker.state='patrol'; stalker.waypointIdx=0; stalker.waitT=0;
  exitDoor.material = matLockedDoor;
  lockGlow.material.color.setHex(0xff5a5a);
  document.getElementById('death').classList.remove('show');
  document.getElementById('win').classList.remove('show');
  updateHUD();
  if(!locked) canvas.requestPointerLock();
}

// ========== collision ==========
function collidePoint(x, z, r){
  // returns {x, z} adjusted out of any collider; r = player radius
  for(const c of colliders){
    const cx = Math.max(c.minX, Math.min(x, c.maxX));
    const cz = Math.max(c.minZ, Math.min(z, c.maxZ));
    const dx = x - cx, dz = z - cz;
    const d2 = dx*dx + dz*dz;
    if(d2 < r*r){
      if(d2 < 1e-6){
        // pushed inside — push along smaller axis
        const px = Math.min(x - c.minX, c.maxX - x);
        const pz = Math.min(z - c.minZ, c.maxZ - z);
        if(px < pz){
          x = (Math.abs(c.minX - x) < Math.abs(c.maxX - x)) ? c.minX - r - 0.001 : c.maxX + r + 0.001;
        } else {
          z = (Math.abs(c.minZ - z) < Math.abs(c.maxZ - z)) ? c.minZ - r - 0.001 : c.maxZ + r + 0.001;
        }
      } else {
        const d = Math.sqrt(d2);
        x = cx + dx/d * r;
        z = cz + dz/d * r;
      }
    }
  }
  return {x, z};
}

// ========== interactions ==========
function tryInteract(){
  if(player.hidden){
    // exit hide
    player.hidden = false;
    player.hidingAt = null;
    showHidden(false);
    showHint('You step back out');
    setTimeout(()=>showHint(''), 1200);
    return;
  }
  // pick up nearest key in range
  for(const k of keys){
    if(k.taken) continue;
    const dx = k.obj.position.x - player.pos.x;
    const dz = k.obj.position.z - player.pos.z;
    const dy = k.obj.position.y - player.pos.y;
    if(dx*dx+dz*dz < 2.0*2.0 && Math.abs(dy) < 1.4){
      k.taken = true;
      k.obj.visible = false;
      state.keys += 1;
      pop('+1 KEY', '#ffd770');
      updateHUD();
      if(state.keys >= 3){
        exitDoor.material = matExitDoor;
        lockGlow.material.color.setHex(0x6adc9a);
        showHint('Front door is unlocked');
      } else {
        showHint(`${3-state.keys} key${3-state.keys===1?'':'s'} left`);
      }
      setTimeout(()=>showHint(''), 1800);
      return;
    }
  }
  // hide in nearest wardrobe
  for(const h of hideSpots){
    const dx = h.x - player.pos.x, dz = h.z - player.pos.z;
    if(dx*dx+dz*dz < 1.6*1.6){
      player.hidden = true;
      player.hidingAt = h;
      // teleport eye to wardrobe interior
      player.pos.x = h.x; player.pos.z = h.z;
      showHidden(true);
      return;
    }
  }
  // exit door (when keys >= 3 and near door)
  if(state.keys >= 3){
    const dx = 0 - player.pos.x, dz = HOUSE.z1 - player.pos.z;
    if(dx*dx+dz*dz < 2.5*2.5){
      win();
    }
  }
}

// ========== HUD helpers ==========
const heartsEl = document.getElementById('hearts');
function updateHUD(){
  heartsEl.innerHTML = '';
  for(let i=0;i<player.maxHp;i++){
    const h = document.createElement('div');
    h.className = 'heart' + (i<player.hp?'':' empty');
    heartsEl.appendChild(h);
  }
  document.getElementById('keys').textContent = state.keys;
  document.getElementById('keys-count').textContent = state.keys;
  document.getElementById('noise-fill').style.width = (player.noise*100).toFixed(0)+'%';
}
updateHUD();

const hintEl = document.getElementById('hint');
let hintTimer = 0;
function showHint(text){
  if(text){ hintEl.textContent = text; hintEl.classList.add('show'); }
  else hintEl.classList.remove('show');
}
function showHidden(on){
  document.getElementById('hidden-ind').classList.toggle('show', on);
}

const cueEl = document.getElementById('cue');
let cueTimer = 0;
function showCue(text){
  cueEl.textContent = text;
  cueEl.classList.add('show');
  cueTimer = 1.5;
}

function pop(text, color){
  const el = document.createElement('div');
  el.className = 'pop'; el.textContent = text;
  if(color) el.style.color = color;
  el.style.left = '50%';
  el.style.top  = (innerHeight*0.55) + 'px';
  document.getElementById('pops').appendChild(el);
  setTimeout(()=>el.remove(), 1500);
}

function flashDamage(){
  const v = document.getElementById('dmg-vig');
  v.classList.add('show');
  setTimeout(()=>v.classList.remove('show'), 220);
}

function updateFlashlight(){
  flashlight.intensity = flashOn ? 5.0 : 0;
}

function die(){
  state.dead = true;
  document.getElementById('death').classList.add('show');
  document.exitPointerLock?.();
}
function win(){
  state.won = true;
  document.getElementById('win').classList.add('show');
  document.exitPointerLock?.();
}

// ========== contextual hints ==========
function updateContextHint(){
  if(player.hidden){ showHint('Press E to leave'); return; }
  // near key?
  for(const k of keys){
    if(k.taken) continue;
    const dx = k.obj.position.x - player.pos.x, dz = k.obj.position.z - player.pos.z;
    if(dx*dx+dz*dz < 2.0*2.0){ showHint('Press E to take key'); return; }
  }
  // near wardrobe?
  for(const h of hideSpots){
    const dx = h.x - player.pos.x, dz = h.z - player.pos.z;
    if(dx*dx+dz*dz < 1.6*1.6){ showHint('Press E to hide'); return; }
  }
  // near door, all keys?
  if(state.keys >= 3){
    const dx = 0 - player.pos.x, dz = HOUSE.z1 - player.pos.z;
    if(dx*dx+dz*dz < 2.5*2.5){ showHint('Press E to escape'); return; }
  }
  showHint('');
}

// ========== game loop ==========
let last = performance.now();
const fwd2 = new THREE.Vector3();
const right2 = new THREE.Vector3();
const dangerVig = document.getElementById('danger-vig');

function tick(){
  const now = performance.now();
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;

  if(state.started && !state.dead && !state.won){
    // arrow keys look around (in addition to mouse)
    const lookSpeed = 1.8;
    if(keysDown['ArrowLeft'])  player.yaw   += lookSpeed * dt;
    if(keysDown['ArrowRight']) player.yaw   -= lookSpeed * dt;
    if(keysDown['ArrowUp'])    player.pitch += lookSpeed * dt;
    if(keysDown['ArrowDown'])  player.pitch -= lookSpeed * dt;
    player.pitch = Math.max(-1.3, Math.min(1.3, player.pitch));

    // movement input
    const fwdAxis = (keysDown['KeyW']?1:0) - (keysDown['KeyS']?1:0);
    const strafe  = (keysDown['KeyD']?1:0) - (keysDown['KeyA']?1:0);
    const sprinting = keysDown['ShiftLeft'] || keysDown['ShiftRight'];

    if(!player.hidden){
      const baseSpeed = 3.4;
      const sp = baseSpeed * (sprinting ? 1.7 : 1);
      // forward in XZ from yaw
      fwd2.set(-Math.sin(player.yaw), 0, -Math.cos(player.yaw));
      right2.set(Math.cos(player.yaw), 0, -Math.sin(player.yaw));
      const mvx = fwd2.x*fwdAxis + right2.x*strafe;
      const mvz = fwd2.z*fwdAxis + right2.z*strafe;
      const mlen = Math.hypot(mvx, mvz) || 1;
      const stepX = mvx/mlen * sp * dt * (Math.hypot(fwdAxis,strafe)>0?1:0);
      const stepZ = mvz/mlen * sp * dt * (Math.hypot(fwdAxis,strafe)>0?1:0);

      let nx = player.pos.x + stepX;
      let nz = player.pos.z + stepZ;
      ({x:nx, z:nz} = collidePoint(nx, player.pos.z, player.radius));
      ({x:nx, z:nz} = collidePoint(nx, nz, player.radius));
      ({x:nx, z:nz} = collidePoint(player.pos.x, nz, player.radius));
      // re-resolve combined
      ({x:nx, z:nz} = collidePoint(nx, nz, player.radius));
      player.pos.x = nx; player.pos.z = nz;

      // noise: sprinting adds, walking small, idle decay
      const moving = (Math.abs(stepX)+Math.abs(stepZ)) > 0.001;
      if(sprinting && moving) player.noise = Math.min(1, player.noise + 0.45*dt);
      else if(moving) player.noise = Math.min(0.55, player.noise + 0.05*dt);
      else player.noise = Math.max(0, player.noise - 0.25*dt);
    } else {
      // hidden: noise quickly drops
      player.noise = Math.max(0, player.noise - 0.6*dt);
    }

    if(player.iframes > 0) player.iframes -= dt;

    // camera
    camera.position.x = player.pos.x;
    camera.position.z = player.pos.z;
    camera.position.y = 1.6 + (player.hidden ? -0.05 : 0);
    camera.rotation.set(player.pitch, player.yaw, 0, 'YXZ');

    // flashlight follows camera
    flashlight.position.copy(camera.position);
    const lookDir = new THREE.Vector3(0,0,-1).applyEuler(camera.rotation);
    flashTarget.position.copy(camera.position).add(lookDir);

    // bob keys
    for(const k of keys){
      if(k.taken) continue;
      k.obj.rotation.y += dt*1.8;
      k.obj.position.y = 1.05 + Math.sin(now*0.003)*0.06;
    }

    // ===== stalker AI =====
    updateStalker(dt);

    updateContextHint();
    updateHUD();

    // danger vignette if stalker close
    const dxs = stalker.pos.x - player.pos.x;
    const dzs = stalker.pos.z - player.pos.z;
    const distS = Math.hypot(dxs, dzs);
    dangerVig.classList.toggle('show', distS < 8 && !player.hidden && stalker.state === 'chase');

    // proximity cue (footsteps "heard")
    cueTimer -= dt;
    if(cueTimer <= 0 && stalker.state !== 'chase' && distS < 6 && !player.hidden){
      showCue('…footsteps nearby…');
      cueTimer = 3 + Math.random()*2;
    } else if(cueTimer <= 0){
      cueEl.classList.remove('show');
    }
  }

  renderer.render(scene, camera);
  requestAnimationFrame(tick);
}

// ===== stalker logic =====
const stalkerTmp = new THREE.Vector3();
function lineOfSight(a, b){
  // simple — sample along the segment, see if any collider blocks
  const dx = b.x - a.x, dz = b.z - a.z;
  const dist = Math.hypot(dx, dz);
  const steps = Math.max(2, Math.floor(dist / 0.5));
  for(let i=1;i<steps;i++){
    const t = i/steps;
    const x = a.x + dx*t, z = a.z + dz*t;
    for(const c of colliders){
      if(c.soft) continue;
      if(x > c.minX && x < c.maxX && z > c.minZ && z < c.maxZ) return false;
    }
  }
  return true;
}

function moveStalkerToward(target, dt){
  const dx = target.x - stalker.pos.x;
  const dz = target.z - stalker.pos.z;
  const d = Math.hypot(dx, dz);
  if(d < 0.05) return d;
  const sp = stalker.speed * (stalker.state === 'chase' ? 1.55 : 1.0);
  let stepX = dx/d * sp * dt;
  let stepZ = dz/d * sp * dt;

  // wall avoidance — slide along axes
  let nx = stalker.pos.x + stepX, nz = stalker.pos.z + stepZ;
  const r = 0.45;
  // x first
  let bumped = false;
  for(const c of colliders){
    if(c.soft) continue;
    if(nx + r > c.minX && nx - r < c.maxX && stalker.pos.z + r > c.minZ && stalker.pos.z - r < c.maxZ){
      nx = stalker.pos.x; bumped = true; break;
    }
  }
  for(const c of colliders){
    if(c.soft) continue;
    if(nx + r > c.minX && nx - r < c.maxX && nz + r > c.minZ && nz - r < c.maxZ){
      nz = stalker.pos.z; bumped = true; break;
    }
  }
  stalker.pos.x = nx; stalker.pos.z = nz;
  // face direction
  stalker.facing = Math.atan2(dx, dz);
  stalker.obj.position.set(stalker.pos.x, 0, stalker.pos.z);
  stalker.obj.rotation.y = stalker.facing;
  return d;
}

function updateStalker(dt){
  // detection
  const dx = player.pos.x - stalker.pos.x;
  const dz = player.pos.z - stalker.pos.z;
  const dist = Math.hypot(dx, dz);
  const ang = Math.atan2(dx, dz);
  const facingDelta = ((ang - stalker.facing + Math.PI*3) % (Math.PI*2)) - Math.PI;

  let canSee = false;
  if(!player.hidden){
    const inCone = Math.abs(facingDelta) < 0.9;     // ~50 deg half-angle
    const inSightDist = inCone && dist < 12;
    const veryClose = dist < 2.5;                    // peripheral
    if((inSightDist || veryClose) && lineOfSight(stalker.pos, player.pos)){
      canSee = true;
    }
  }
  // noise also alerts
  const heardByNoise = !player.hidden && player.noise > 0.55 && dist < 16;

  if(canSee || heardByNoise){
    stalker.state = canSee ? 'chase' : 'investigate';
    stalker.target.set(player.pos.x, 0, player.pos.z);
  }

  // state machine
  if(stalker.state === 'patrol'){
    stalker.eyeMat.color.setHex(0xff5a3a);
    if(stalker.waitT > 0){
      stalker.waitT -= dt;
    } else {
      const wp = stalker.waypoints[stalker.waypointIdx];
      const d = moveStalkerToward(wp, dt);
      if(d < 0.5){
        stalker.waitT = 1.2 + Math.random()*1.4;
        stalker.waypointIdx = (stalker.waypointIdx + 1) % stalker.waypoints.length;
      }
    }
  } else if(stalker.state === 'investigate'){
    stalker.eyeMat.color.setHex(0xffaa3a);
    const d = moveStalkerToward(stalker.target, dt);
    if(d < 0.6){
      // give up after a beat
      stalker.waitT = 1.5;
      stalker.state = 'patrol';
    }
  } else if(stalker.state === 'chase'){
    stalker.eyeMat.color.setHex(0xff3030);
    stalker.target.set(player.pos.x, 0, player.pos.z);
    moveStalkerToward(stalker.target, dt);
    // attack
    if(dist < 1.2 && !player.hidden){
      if(stalker.hitCooldown <= 0){
        stalker.hitCooldown = 1.2;
        if(player.iframes <= 0){
          player.hp -= 1;
          player.iframes = 0.8;
          flashDamage();
          updateHUD();
          if(player.hp <= 0) die();
        }
      }
    }
    // lose chase if can't see for a while
    if(!canSee && dist > 6){
      // continue toward last known briefly, then back to patrol
      if(Math.hypot(stalker.target.x - stalker.pos.x, stalker.target.z - stalker.pos.z) < 0.6){
        stalker.state = 'patrol';
        stalker.waitT = 1.0;
      }
    }
  }

  if(stalker.hitCooldown > 0) stalker.hitCooldown -= dt;

  // small breathing bob
  stalker.obj.position.y = Math.sin(performance.now()*0.003)*0.03;
}

requestAnimationFrame(tick);
