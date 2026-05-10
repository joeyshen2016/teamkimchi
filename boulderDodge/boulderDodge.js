import * as THREE from 'three';

// ===========================================================================
// Boulder Dodge — First Person
// ===========================================================================

const canvas = document.getElementById('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.setClearColor(0x1a1028);

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x2a1830, 0.008);

const camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.1, 600);

addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
});

// ---- world dimensions ----
const ARENA_R = 80;        // arena radius (flat ground)
const HILL_BASE_R = 50;    // where slope starts (radius from center of hill base)
const HILL_TOP_R = 14;     // top plateau
const HILL_HEIGHT = 38;
const HILL_CENTER = new THREE.Vector3(0, 0, -55); // hill is "north"

// Procedural hill height function: returns y (world up) for a given world (x,z).
// Used by player physics, boulder physics, prop placement.
function hillY(x, z) {
  const dx = x - HILL_CENTER.x;
  const dz = z - HILL_CENTER.z;
  const r = Math.sqrt(dx*dx + dz*dz);
  if (r >= HILL_BASE_R) return 0;
  if (r <= HILL_TOP_R) return HILL_HEIGHT;
  // smooth slope
  const t = (HILL_BASE_R - r) / (HILL_BASE_R - HILL_TOP_R);
  // ease so the top is a flat plateau and the base feathers
  const e = t*t*(3 - 2*t);
  return e * HILL_HEIGHT;
}

// Slope normal (analytical via small finite difference) — used for boulder physics.
const _eps = 0.6;
function hillNormal(x, z) {
  const hL = hillY(x - _eps, z), hR = hillY(x + _eps, z);
  const hD = hillY(x, z - _eps), hU = hillY(x, z + _eps);
  const n = new THREE.Vector3(hL - hR, 2*_eps, hD - hU).normalize();
  return n;
}

// ---- lights ----
const moon = new THREE.DirectionalLight(0xffb89a, 1.1);
moon.position.set(-30, 80, 20);
moon.castShadow = true;
moon.shadow.mapSize.set(1024, 1024);
moon.shadow.camera.left = -90; moon.shadow.camera.right = 90;
moon.shadow.camera.top = 90; moon.shadow.camera.bottom = -90;
moon.shadow.camera.near = 1; moon.shadow.camera.far = 200;
scene.add(moon);

const ambient = new THREE.AmbientLight(0x6a4a5a, 1.6);
scene.add(ambient);

// hemisphere fill — adds soft sky/ground bounce so map reads brighter
const hemi = new THREE.HemisphereLight(0xc89aa8, 0x3a2018, 0.9);
scene.add(hemi);

// blood-moon backdrop sphere
{
  const skyGeo = new THREE.SphereGeometry(280, 24, 16);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: { time: { value: 0 } },
    vertexShader: `varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `
      varying vec3 vP;
      uniform float time;
      void main(){
        vec3 p = normalize(vP);
        float h = p.y * 0.5 + 0.5;
        vec3 horizon = vec3(0.18, 0.05, 0.07);
        vec3 zenith  = vec3(0.05, 0.02, 0.07);
        vec3 c = mix(horizon, zenith, smoothstep(0.0, 0.7, h));
        // blood moon
        vec3 mDir = normalize(vec3(-0.4, 0.7, 0.3));
        float md = max(0.0, dot(p, mDir));
        float moon = smoothstep(0.985, 0.998, md);
        float halo = smoothstep(0.95, 0.998, md);
        c += vec3(0.95, 0.25, 0.18) * moon;
        c += vec3(0.7, 0.15, 0.10) * halo * 0.4;
        // subtle stars (fragment-noise)
        float n = fract(sin(dot(p.xy * 50.0, vec2(12.9898, 78.233))) * 43758.5453);
        if (n > 0.997 && p.y > 0.1) c += vec3(0.7, 0.5, 0.4) * (n - 0.997) * 50.0;
        gl_FragColor = vec4(c, 1.0);
      }
    `,
  });
  scene.add(new THREE.Mesh(skyGeo, skyMat));
}

// ---- ground ----
{
  const groundGeo = new THREE.CircleGeometry(ARENA_R + 40, 64);
  groundGeo.rotateX(-Math.PI / 2);
  // displace slightly to break flatness elsewhere — not on the hill (hill is its own mesh)
  const pos = groundGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const r = Math.hypot(x - HILL_CENTER.x, z - HILL_CENTER.z);
    if (r >= HILL_BASE_R) {
      const n = (Math.sin(x*0.3)+Math.cos(z*0.27))*0.15;
      pos.setY(i, n);
    }
  }
  groundGeo.computeVertexNormals();
  const groundMat = new THREE.MeshStandardMaterial({
    color: 0x4a2e2a, roughness: 1.0, metalness: 0,
  });
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.receiveShadow = true;
  scene.add(ground);
}

// ---- hill mesh (cone with rounded top) ----
{
  const seg = 96;
  const hillGeo = new THREE.PlaneGeometry((HILL_BASE_R + 5)*2, (HILL_BASE_R + 5)*2, seg, seg);
  hillGeo.rotateX(-Math.PI / 2);
  const pos = hillGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const lx = pos.getX(i), lz = pos.getZ(i);
    const wx = lx + HILL_CENTER.x, wz = lz + HILL_CENTER.z;
    let y = hillY(wx, wz);
    // rocky noise on the slope
    const dx = wx - HILL_CENTER.x, dz = wz - HILL_CENTER.z;
    const r = Math.sqrt(dx*dx + dz*dz);
    if (r > HILL_TOP_R + 1 && r < HILL_BASE_R - 1) {
      y += (Math.sin(wx*0.6) + Math.cos(wz*0.5) + Math.sin(wx*1.4 + wz*0.9)) * 0.35;
    }
    pos.setY(i, y);
  }
  hillGeo.computeVertexNormals();
  const hillMat = new THREE.MeshStandardMaterial({
    color: 0x5a3028, roughness: 1.0,
  });
  // vertex colors for darker tops/lighter bottoms
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const t = THREE.MathUtils.clamp(y / HILL_HEIGHT, 0, 1);
    const c = new THREE.Color().setHSL(0.04, 0.4, 0.18 + (1-t)*0.08);
    colors[i*3] = c.r; colors[i*3+1] = c.g; colors[i*3+2] = c.b;
  }
  hillGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  hillMat.vertexColors = true;
  const hill = new THREE.Mesh(hillGeo, hillMat);
  hill.position.copy(HILL_CENTER); hill.position.y = 0;
  hill.receiveShadow = true;
  scene.add(hill);
}

// ---- distant skull mountains (silhouettes) ----
{
  const mtGeo = new THREE.ConeGeometry(40, 60, 8);
  const mtMat = new THREE.MeshBasicMaterial({ color: 0x0a0510 });
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const r = 200 + Math.random() * 30;
    const m = new THREE.Mesh(mtGeo, mtMat);
    m.position.set(Math.cos(a) * r, 5 + Math.random()*8, Math.sin(a) * r);
    m.scale.set(1 + Math.random()*0.6, 0.8 + Math.random()*1.2, 1 + Math.random()*0.6);
    m.rotation.y = Math.random() * Math.PI;
    scene.add(m);
  }
}

// ---- solid obstacles (trees, gravestones) — list used for player & goblin collision
const obstacles = [];

// ---- gravestones (decoration) ----
{
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0x3a3540, roughness: 1.0 });
  for (let i = 0; i < 22; i++) {
    const ang = Math.random() * Math.PI * 2;
    const rad = 14 + Math.random() * 50;
    const x = Math.cos(ang) * rad;
    const z = Math.sin(ang) * rad;
    if (Math.hypot(x - HILL_CENTER.x, z - HILL_CENTER.z) < HILL_BASE_R + 4) continue;
    const g = new THREE.Group();
    const slab = new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.6 + Math.random()*0.8, 0.25), stoneMat);
    slab.castShadow = true; slab.receiveShadow = true;
    slab.position.y = slab.geometry.parameters.height/2;
    g.add(slab);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.65, 0.25, 12, 1, false, 0, Math.PI), stoneMat);
    cap.rotation.x = Math.PI/2; cap.rotation.z = Math.PI/2;
    cap.position.y = slab.geometry.parameters.height;
    cap.position.z = 0.0;
    g.add(cap);
    g.position.set(x, hillY(x, z), z);
    g.rotation.y = ang + Math.PI/2 + (Math.random()-0.5) * 0.4;
    g.rotation.z = (Math.random()-0.5) * 0.15;
    scene.add(g);
    obstacles.push({ x, z, r: 0.7 });
  }
}

// ---- dead trees ----
{
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x1a0e0a, roughness: 1.0 });
  const barkMat  = new THREE.MeshStandardMaterial({ color: 0x2a1810, roughness: 1.0 });
  const leafMats = [
    new THREE.MeshStandardMaterial({ color: 0x2a4418, roughness: 1.0 }),
    new THREE.MeshStandardMaterial({ color: 0x355020, roughness: 1.0 }),
    new THREE.MeshStandardMaterial({ color: 0x1f3614, roughness: 1.0 }),
  ];
  for (let i = 0; i < 110; i++) {
    const ang = Math.random() * Math.PI * 2;
    const rad = 14 + Math.random() * 62;
    const x = Math.cos(ang) * rad;
    const z = Math.sin(ang) * rad;
    if (Math.hypot(x - HILL_CENTER.x, z - HILL_CENTER.z) < HILL_BASE_R + 3) continue;
    if (Math.hypot(x - (-22), z - 12) < 9) continue;
    if (Math.hypot(x - 0, z - 18) < 5) continue;
    // skip if too close to an existing tree
    let tooClose = false;
    for (const o of obstacles) { if (Math.hypot(o.x - x, o.z - z) < 2.5) { tooClose = true; break; } }
    if (tooClose) continue;
    const g = new THREE.Group();
    const h = 5 + Math.random()*3;
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.55, h, 8), trunkMat);
    trunk.position.y = h/2; trunk.castShadow = true; trunk.receiveShadow = true;
    g.add(trunk);
    // a couple of bark ridges to break the shape
    for (let r = 0; r < 3; r++) {
      const ridge = new THREE.Mesh(new THREE.BoxGeometry(0.12, h*0.7, 0.12), barkMat);
      const a = (r/3)*Math.PI*2;
      ridge.position.set(Math.cos(a)*0.42, h*0.45, Math.sin(a)*0.42);
      g.add(ridge);
    }
    // crooked branches
    for (let b = 0; b < 6; b++) {
      const len = 1.4 + Math.random()*1.6;
      const branch = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.14, len, 5), barkMat);
      const ang2 = Math.random()*Math.PI*2;
      branch.position.y = h*0.55 + Math.random()*h*0.4;
      branch.position.x = Math.cos(ang2) * 0.4;
      branch.position.z = Math.sin(ang2) * 0.4;
      branch.rotation.z = Math.cos(ang2) * (0.6 + Math.random()*0.5);
      branch.rotation.x = Math.sin(ang2) * (0.6 + Math.random()*0.5);
      branch.castShadow = true;
      g.add(branch);
      // sub-twigs
      if (Math.random() < 0.6) {
        const twig = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.06, 0.7, 4), barkMat);
        twig.position.copy(branch.position);
        twig.position.y += 0.4;
        twig.rotation.z = (Math.random()-0.5) * 1.4;
        twig.rotation.x = (Math.random()-0.5) * 1.4;
        g.add(twig);
      }
    }
    g.position.set(x, hillY(x, z), z);
    g.rotation.y = Math.random() * Math.PI;
    g.rotation.z = (Math.random()-0.5) * 0.08;
    // ---- foliage: 3-5 overlapping leaf clusters near the top ----
    const leafMat = leafMats[Math.floor(Math.random() * leafMats.length)];
    const clusters = 3 + Math.floor(Math.random() * 3);
    for (let c = 0; c < clusters; c++) {
      const rad = 1.4 + Math.random() * 1.2;
      const cluster = new THREE.Mesh(new THREE.IcosahedronGeometry(rad, 0), leafMat);
      const ax = (Math.random()-0.5) * 1.6;
      const az = (Math.random()-0.5) * 1.6;
      cluster.position.set(ax, h * (0.85 + Math.random()*0.15) + Math.random()*0.6, az);
      cluster.rotation.set(Math.random()*Math.PI, Math.random()*Math.PI, Math.random()*Math.PI);
      cluster.castShadow = true;
      cluster.receiveShadow = true;
      g.add(cluster);
    }
    scene.add(g);
    obstacles.push({ x, z, r: 0.7 });
  }
}

// ---- grass blades (custom shader, instanced, sways with time) ----
const grassUniforms = { uTime: { value: 0 } };
{
  // a single tall thin blade with a few segments so it can bend
  const bladeGeom = new THREE.PlaneGeometry(0.13, 0.7, 1, 4);
  bladeGeom.translate(0, 0.35, 0);
  const igeom = new THREE.InstancedBufferGeometry();
  igeom.index = bladeGeom.index;
  igeom.attributes.position = bladeGeom.attributes.position;
  igeom.attributes.uv = bladeGeom.attributes.uv;

  const grassMat = new THREE.ShaderMaterial({
    uniforms: grassUniforms,
    side: THREE.DoubleSide,
    vertexShader: `
      uniform float uTime;
      attribute vec3 iOffset;
      attribute float iScale;
      attribute float iRot;
      attribute vec3 iColor;
      varying vec3 vColor;
      varying float vH;
      void main() {
        vColor = iColor;
        vH = position.y;
        float c = cos(iRot), s = sin(iRot);
        vec3 p = vec3(c * position.x - s * position.z, position.y, s * position.x + c * position.z);
        // bend top — quadratic falloff so the base stays planted
        float bendAmt = pow(clamp(p.y / 0.7, 0.0, 1.0), 2.0);
        float windA = sin(uTime * 1.6 + iOffset.x * 0.45 + iOffset.z * 0.6);
        float windB = sin(uTime * 3.2 + iOffset.x * 0.21 - iOffset.z * 0.33);
        p.x += (windA * 0.22 + windB * 0.05) * bendAmt;
        p.z += (windA * 0.12 + windB * 0.07) * bendAmt;
        p *= iScale;
        p += iOffset;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 vColor;
      varying float vH;
      void main() {
        vec3 base = vColor * 0.35;
        vec3 tip  = vColor * 1.15;
        vec3 c = mix(base, tip, clamp(vH / 0.7, 0.0, 1.0));
        gl_FragColor = vec4(c, 1.0);
      }
    `,
  });

  // build instance attribute arrays — clustered patches scattered across the arena
  const offsets = [];
  const scales  = [];
  const rots    = [];
  const colors  = [];
  let placed = 0;
  const TARGET = 3200;
  function withinFreeArea(x, z) {
    if (Math.hypot(x - HILL_CENTER.x, z - HILL_CENTER.z) < HILL_BASE_R + 1) return false;
    if (Math.hypot(x - (-22), z - 12) < 7) return false;     // shop area
    if (Math.hypot(x - 0,   z - 18) < 4) return false;       // spawn ring
    if (Math.hypot(x, z) > ARENA_R - 1) return false;        // arena bounds
    return true;
  }
  // ~140 patch centers, 18–30 blades each
  for (let p = 0; p < 140 && placed < TARGET; p++) {
    const cang = Math.random() * Math.PI * 2;
    const crad = 6 + Math.random() * (ARENA_R - 8);
    const cx = Math.cos(cang) * crad;
    const cz = Math.sin(cang) * crad;
    if (!withinFreeArea(cx, cz)) continue;
    const tint = 0.75 + Math.random() * 0.5;
    const r0 = 0.18 * tint;
    const g0 = 0.36 * tint;
    const b0 = 0.10 * tint;
    const blades = 18 + Math.floor(Math.random() * 14);
    for (let i = 0; i < blades && placed < TARGET; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * 1.6;
      const x = cx + Math.cos(a) * r;
      const z = cz + Math.sin(a) * r;
      if (!withinFreeArea(x, z)) continue;
      offsets.push(x, 0, z);
      scales.push(0.6 + Math.random() * 0.7);
      rots.push(Math.random() * Math.PI * 2);
      // gentle per-blade variation around patch tint
      const v = 0.85 + Math.random() * 0.3;
      colors.push(r0 * v, g0 * v, b0 * v);
      placed++;
    }
  }
  igeom.setAttribute('iOffset', new THREE.InstancedBufferAttribute(new Float32Array(offsets), 3));
  igeom.setAttribute('iScale',  new THREE.InstancedBufferAttribute(new Float32Array(scales),  1));
  igeom.setAttribute('iRot',    new THREE.InstancedBufferAttribute(new Float32Array(rots),    1));
  igeom.setAttribute('iColor',  new THREE.InstancedBufferAttribute(new Float32Array(colors),  3));
  igeom.instanceCount = placed;

  const grassMesh = new THREE.Mesh(igeom, grassMat);
  // very large bounding sphere so it never gets frustum-culled mid-arena
  grassMesh.frustumCulled = false;
  scene.add(grassMesh);
}
const SPAWN_POS = new THREE.Vector3(0, 0, 18);
{
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0x968878, roughness: 0.9 });
  const g = new THREE.Group();
  const vert = new THREE.Mesh(new THREE.BoxGeometry(0.5, 4.0, 0.5), stoneMat);
  vert.castShadow = true; vert.receiveShadow = true;
  vert.position.y = 2;
  g.add(vert);
  const horiz = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.5, 0.5), stoneMat);
  horiz.castShadow = true; horiz.receiveShadow = true;
  horiz.position.y = 3.0;
  g.add(horiz);
  g.position.copy(SPAWN_POS);
  g.rotation.z = -0.32;
  g.rotation.y = 0.2;
  scene.add(g);

  // ground rune ring (point light + emissive disc)
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(2.0, 2.4, 32),
    new THREE.MeshBasicMaterial({ color: 0x88aaff, transparent: true, opacity: 0.55, side: THREE.DoubleSide })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.copy(SPAWN_POS); ring.position.y = 0.05;
  scene.add(ring);
  const innerRing = new THREE.Mesh(
    new THREE.RingGeometry(1.0, 1.2, 24),
    new THREE.MeshBasicMaterial({ color: 0xa8c8ff, transparent: true, opacity: 0.7, side: THREE.DoubleSide })
  );
  innerRing.rotation.x = -Math.PI / 2;
  innerRing.position.copy(SPAWN_POS); innerRing.position.y = 0.06;
  scene.add(innerRing);
  const spawnLight = new THREE.PointLight(0xa8c8ff, 1.6, 18, 2);
  spawnLight.position.copy(SPAWN_POS); spawnLight.position.y = 1.5;
  scene.add(spawnLight);

  // pulse + ring
  scene.userData.spawnRing = ring;
  scene.userData.spawnInnerRing = innerRing;
  scene.userData.spawnLight = spawnLight;
}

// ---- shop building ----
const SHOP_POS = new THREE.Vector3(-22, 0, 12);
const SHOP_ROT = 0.45;
// shop is built in LOCAL space (rotated by SHOP_ROT around y, translated to SHOP_POS).
// box dimensions: 8 wide (x), 7 deep (z), wall thickness 0.3, doorway 2.4 wide centered on +z.
// Walls used for player + goblin collision (in local coords):
const SHOP_WALLS = [
  // back wall: full
  { x: 0, z: -3.4, w: 8.0, d: 0.3 },
  // left wall: full
  { x: -3.85, z: 0, w: 0.3, d: 7.0 },
  // right wall: full
  { x: 3.85, z: 0, w: 0.3, d: 7.0 },
  // front wall left chunk
  { x: -2.6, z: 3.4, w: 2.8, d: 0.3 },
  // front wall right chunk
  { x: 2.6, z: 3.4, w: 2.8, d: 0.3 },
];
// the doorway itself acts as a wall when the door is closed.
const SHOP_DOOR_WALL = { x: 0, z: 3.4, w: 2.4, d: 0.3 };
const shopDoorState = { open: 0, target: 0, hold: 0 }; // hold = seconds to keep open after click
const SHOP_INTERIOR = { halfW: 3.7, halfD: 3.25 };

let shopkeeperMesh, shopkeeperBob = 0;

{
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x4a2820, roughness: 1.0 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x2a0e0e, roughness: 1.0 });
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x5a2f1c, roughness: 1.0 });
  const floorMat = new THREE.MeshStandardMaterial({ color: 0x3a2418, roughness: 1.0 });

  const g = new THREE.Group();

  // floor
  const floor = new THREE.Mesh(new THREE.BoxGeometry(8.0, 0.2, 7.0), floorMat);
  floor.position.y = 0.1; floor.receiveShadow = true;
  g.add(floor);

  // back wall
  const back = new THREE.Mesh(new THREE.BoxGeometry(8.0, 5.5, 0.3), wallMat);
  back.position.set(0, 2.75, -3.4); back.castShadow = back.receiveShadow = true;
  g.add(back);
  // left & right walls
  const left = new THREE.Mesh(new THREE.BoxGeometry(0.3, 5.5, 7.0), wallMat);
  left.position.set(-3.85, 2.75, 0); left.castShadow = left.receiveShadow = true;
  g.add(left);
  const right = left.clone(); right.position.x = 3.85;
  g.add(right);
  // front wall: two segments leaving a 2.4-wide doorway centered
  const fl = new THREE.Mesh(new THREE.BoxGeometry(2.8, 5.5, 0.3), wallMat);
  fl.position.set(-2.6, 2.75, 3.4); fl.castShadow = fl.receiveShadow = true;
  g.add(fl);
  const fr = fl.clone(); fr.position.x = 2.6;
  g.add(fr);
  // lintel above doorway
  const lintel = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.2, 0.3), woodMat);
  lintel.position.set(0, 4.9, 3.4);
  g.add(lintel);

  // ---- swinging door in the doorway ----
  // hinge group sits at the LEFT side of the doorway; door panel hangs to the right of the hinge.
  const doorHinge = new THREE.Group();
  doorHinge.position.set(-1.2, 2.05, 3.4);
  const doorMat = new THREE.MeshStandardMaterial({ color: 0x4a2410, roughness: 1.0 });
  const doorPanel = new THREE.Mesh(new THREE.BoxGeometry(2.35, 3.7, 0.18), doorMat);
  doorPanel.position.set(1.175, 0, 0);
  doorPanel.castShadow = doorPanel.receiveShadow = true;
  doorPanel.userData.isShopDoor = true;
  window._shopDoorPanel = doorPanel;
  doorHinge.add(doorPanel);
  // plank seams
  const seamMat = new THREE.MeshStandardMaterial({ color: 0x2a1408, roughness: 1.0 });
  for (let i = 1; i < 4; i++) {
    const seam = new THREE.Mesh(new THREE.BoxGeometry(0.05, 3.7, 0.2), seamMat);
    seam.position.set(0.59 * i, 0, 0);
    doorHinge.add(seam);
  }
  // iron bands
  const bandMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.6, metalness: 0.7 });
  for (const yy of [-1.4, 1.4]) {
    const band = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.18, 0.22), bandMat);
    band.position.set(1.175, yy, 0);
    doorHinge.add(band);
  }
  // ring handle on the right side
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.035, 8, 16), bandMat);
  handle.position.set(2.15, 0, 0.12);
  handle.rotation.y = Math.PI / 2;
  doorHinge.add(handle);
  g.add(doorHinge);
  // expose for animation
  window._shopDoor = doorHinge;

  // skewed roof slabs
  const r1 = new THREE.Mesh(new THREE.BoxGeometry(9, 0.3, 5), roofMat);
  r1.castShadow = true;
  r1.position.set(0.6, 6.2, -1.6); r1.rotation.z = -0.28; r1.rotation.x = -0.36;
  g.add(r1);
  const r2 = new THREE.Mesh(new THREE.BoxGeometry(9, 0.3, 5), roofMat);
  r2.castShadow = true;
  r2.position.set(-0.4, 6.2, 1.6); r2.rotation.z = 0.24; r2.rotation.x = 0.36;
  g.add(r2);

  // counter inside (back of shop)
  const counter = new THREE.Mesh(new THREE.BoxGeometry(5.0, 1.1, 0.9), woodMat);
  counter.position.set(0, 0.75, -2.5); counter.castShadow = counter.receiveShadow = true;
  g.add(counter);
  // counter top trim
  const top = new THREE.Mesh(
    new THREE.BoxGeometry(5.2, 0.1, 1.05),
    new THREE.MeshStandardMaterial({ color: 0x8a5a3a, roughness: 1.0 })
  );
  top.position.set(0, 1.35, -2.5);
  g.add(top);

  // shelves on back wall
  for (let i = 0; i < 2; i++) {
    const shelf = new THREE.Mesh(new THREE.BoxGeometry(5.5, 0.12, 0.5), woodMat);
    shelf.position.set(0, 2.4 + i*1.0, -3.0);
    g.add(shelf);
    // potion bottles on shelf
    for (let j = 0; j < 5; j++) {
      const colors = [0xff3a3a, 0x3a8aff, 0x6aff3a, 0xff6aff, 0xffaa20];
      const bottle = new THREE.Mesh(
        new THREE.CylinderGeometry(0.12, 0.14, 0.42, 6),
        new THREE.MeshStandardMaterial({ color: colors[j % colors.length], emissive: colors[j%colors.length], emissiveIntensity: 0.4, roughness: 0.4 })
      );
      bottle.position.set(-2 + j*1.0, 2.4 + i*1.0 + 0.27, -3.0);
      g.add(bottle);
    }
  }

  // rug on the floor
  const rug = new THREE.Mesh(
    new THREE.BoxGeometry(3.5, 0.05, 4.0),
    new THREE.MeshStandardMaterial({ color: 0x6a1a1a, roughness: 1.0 })
  );
  rug.position.set(0, 0.21, 0.5);
  g.add(rug);

  // windows on side walls (cutout glow)
  const winMat = new THREE.MeshBasicMaterial({ color: 0xffb070 });
  for (const sx of [-1, 1]) {
    const w = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.1, 1.4), winMat);
    w.position.set(sx * 3.85, 3.4, 0);
    g.add(w);
  }

  // chimney
  const chim = new THREE.Mesh(new THREE.BoxGeometry(0.9, 2.2, 0.9), wallMat);
  chim.position.set(2.2, 6.8, -1.4);
  chim.castShadow = true; g.add(chim);

  // hanging sign over door
  const sign = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1, 0.15), woodMat);
  sign.position.set(0, 5.6, 4.0);
  g.add(sign);
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const cctx = c.getContext('2d');
  cctx.fillStyle = '#5a2f1c'; cctx.fillRect(0,0,256,128);
  cctx.fillStyle = '#ffd070';
  cctx.font = 'bold 56px monospace';
  cctx.textAlign = 'center'; cctx.textBaseline = 'middle';
  cctx.fillText('SHOP', 128, 64);
  cctx.strokeStyle = '#000'; cctx.lineWidth = 4;
  cctx.strokeText('SHOP', 128, 64);
  const tex = new THREE.CanvasTexture(c);
  const signFront = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 0.9),
    new THREE.MeshBasicMaterial({ map: tex }));
  signFront.position.set(0, 5.6, 4.09);
  g.add(signFront);

  // interior fireplace light
  const interiorLight = new THREE.PointLight(0xffaa60, 2.4, 18, 2);
  interiorLight.position.set(0, 3.2, 0);
  g.add(interiorLight);
  const doorwayLight = new THREE.PointLight(0xffb060, 1.4, 10, 2);
  doorwayLight.position.set(0, 3.5, 4.0);
  g.add(doorwayLight);

  // ----- shopkeeper (behind counter) -----
  const sk = new THREE.Group();
  // robe (dark green)
  const robe = new THREE.Mesh(
    new THREE.CylinderGeometry(0.55, 0.7, 1.6, 8),
    new THREE.MeshStandardMaterial({ color: 0x2a4030, roughness: 1.0 })
  );
  robe.position.y = 0.8; robe.castShadow = true;
  sk.add(robe);
  // belt
  const belt = new THREE.Mesh(
    new THREE.CylinderGeometry(0.6, 0.6, 0.15, 8),
    new THREE.MeshStandardMaterial({ color: 0x3a1f12, roughness: 1.0 })
  );
  belt.position.y = 1.0;
  sk.add(belt);
  // head (greenish, hooded)
  const head = new THREE.Mesh(
    new THREE.SphereGeometry(0.32, 10, 8),
    new THREE.MeshStandardMaterial({ color: 0xa8b88a, roughness: 0.9 })
  );
  head.position.y = 1.85; head.castShadow = true;
  sk.add(head);
  // hood
  const hood = new THREE.Mesh(
    new THREE.ConeGeometry(0.45, 0.8, 8, 1, true),
    new THREE.MeshStandardMaterial({ color: 0x2a4030, roughness: 1.0, side: THREE.DoubleSide })
  );
  hood.position.y = 2.05;
  sk.add(hood);
  // glowing eyes
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0xffea60 });
  for (const sx of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 4), eyeMat);
    eye.position.set(sx * 0.1, 1.85, 0.30);
    sk.add(eye);
  }
  // arms
  for (const sx of [-1, 1]) {
    const arm = new THREE.Mesh(
      new THREE.CylinderGeometry(0.1, 0.1, 0.9, 6),
      new THREE.MeshStandardMaterial({ color: 0x2a4030, roughness: 1.0 })
    );
    arm.position.set(sx * 0.55, 1.2, 0.1);
    arm.rotation.z = sx * -0.25;
    sk.add(arm);
  }
  // staff in left hand
  const staff = new THREE.Mesh(
    new THREE.CylinderGeometry(0.05, 0.05, 1.8, 6),
    new THREE.MeshStandardMaterial({ color: 0x3a1f12, roughness: 1.0 })
  );
  staff.position.set(-0.7, 1.5, 0.3);
  staff.rotation.z = 0.1;
  sk.add(staff);
  const orb = new THREE.Mesh(
    new THREE.SphereGeometry(0.14, 12, 8),
    new THREE.MeshBasicMaterial({ color: 0xa8c8ff })
  );
  orb.position.set(-0.7, 2.4, 0.3);
  sk.add(orb);
  const orbLight = new THREE.PointLight(0xa8c8ff, 1.2, 6, 2);
  orbLight.position.copy(orb.position);
  sk.add(orbLight);

  sk.position.set(0, 0, -2.2);
  g.add(sk);
  shopkeeperMesh = sk;

  g.position.copy(SHOP_POS);
  g.rotation.y = SHOP_ROT;
  scene.add(g);
}

// Convert a world (x, z) into the shop's LOCAL space (origin at SHOP_POS, axes aligned with the shop).
function shopLocal(x, z) {
  const dx = x - SHOP_POS.x;
  const dz = z - SHOP_POS.z;
  const c = Math.cos(-SHOP_ROT), s = Math.sin(-SHOP_ROT);
  return { x: dx * c - dz * s, z: dx * s + dz * c };
}
function shopWorld(lx, lz) {
  const c = Math.cos(SHOP_ROT), s = Math.sin(SHOP_ROT);
  return { x: SHOP_POS.x + lx * c - lz * s, z: SHOP_POS.z + lx * s + lz * c };
}

// resolve actor (radius r) collision against shop walls in world space.
function resolveShopCollision(pos, r) {
  const L = shopLocal(pos.x, pos.z);
  let lx = L.x, lz = L.z;
  const walls = SHOP_WALLS;
  for (const w of walls) {
    const halfW = w.w / 2 + r;
    const halfD = w.d / 2 + r;
    const dx = lx - w.x, dz = lz - w.z;
    if (Math.abs(dx) < halfW && Math.abs(dz) < halfD) {
      // push out along smaller penetration
      const penX = halfW - Math.abs(dx);
      const penZ = halfD - Math.abs(dz);
      if (penX < penZ) lx += Math.sign(dx || 1) * penX;
      else            lz += Math.sign(dz || 1) * penZ;
    }
  }
  // door wall is solid when door is mostly closed (open<0.4)
  if (shopDoorState.open < 0.4) {
    const w = SHOP_DOOR_WALL;
    const halfW = w.w / 2 + r;
    const halfD = w.d / 2 + r;
    const dx = lx - w.x, dz = lz - w.z;
    if (Math.abs(dx) < halfW && Math.abs(dz) < halfD) {
      const penX = halfW - Math.abs(dx);
      const penZ = halfD - Math.abs(dz);
      if (penX < penZ) lx += Math.sign(dx || 1) * penX;
      else            lz += Math.sign(dz || 1) * penZ;
    }
  }
  const W = shopWorld(lx, lz);
  pos.x = W.x; pos.z = W.z;
}

// player is "near shopkeeper" -> can open shop
function nearShopkeeper() {
  const L = shopLocal(player.pos.x, player.pos.z);
  // shopkeeper local pos = (0, 0, -2.2); allow the front side of the counter
  return L.z < -1.0 + 1.5 && L.z > -3.0 && Math.abs(L.x) < 2.5
      || (Math.hypot(L.x, L.z + 2.2) < 2.0);
}

// ---- hill-top zone ----
{
  const top = new THREE.Vector3(HILL_CENTER.x, HILL_HEIGHT, HILL_CENTER.z);
  // glowing rune ring
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(HILL_TOP_R - 4, HILL_TOP_R - 3.4, 48),
    new THREE.MeshBasicMaterial({ color: 0xffd070, transparent: true, opacity: 0.7, side: THREE.DoubleSide })
  );
  ring.rotation.x = -Math.PI/2;
  ring.position.copy(top); ring.position.y += 0.05;
  scene.add(ring);
  scene.userData.hillRing = ring;
  // inner ring
  const ring2 = new THREE.Mesh(
    new THREE.RingGeometry(2.0, 2.3, 32),
    new THREE.MeshBasicMaterial({ color: 0xffd070, transparent: true, opacity: 0.8, side: THREE.DoubleSide })
  );
  ring2.rotation.x = -Math.PI/2;
  ring2.position.copy(top); ring2.position.y += 0.06;
  scene.add(ring2);
  scene.userData.hillRing2 = ring2;
  // beacon obelisk in the middle
  const obelisk = new THREE.Mesh(
    new THREE.ConeGeometry(0.6, 4, 4),
    new THREE.MeshStandardMaterial({ color: 0x2a1410, roughness: 1.0 })
  );
  obelisk.position.copy(top); obelisk.position.y += 2;
  obelisk.castShadow = true;
  scene.add(obelisk);
  // floating gem
  const gem = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.4),
    new THREE.MeshBasicMaterial({ color: 0xffd070 })
  );
  gem.position.copy(top); gem.position.y += 5;
  scene.add(gem);
  scene.userData.hillGem = gem;
  // beacon light
  const beacon = new THREE.PointLight(0xffd070, 4.0, 50, 2);
  beacon.position.copy(top); beacon.position.y += 6;
  scene.add(beacon);
  // four torches around the rim of the plateau
  for (let i = 0; i < 4; i++) {
    const ang = (i / 4) * Math.PI * 2 + Math.PI/4;
    const tx = top.x + Math.cos(ang) * (HILL_TOP_R - 2);
    const tz = top.z + Math.sin(ang) * (HILL_TOP_R - 2);
    const ty = hillY(tx, tz);
    const post = new THREE.Mesh(
      new THREE.CylinderGeometry(0.12, 0.12, 2.4, 6),
      new THREE.MeshStandardMaterial({ color: 0x140a08 })
    );
    post.position.set(tx, ty + 1.2, tz); post.castShadow = true;
    scene.add(post);
    const flame = new THREE.Mesh(
      new THREE.SphereGeometry(0.3, 8, 6),
      new THREE.MeshBasicMaterial({ color: 0xffaa30 })
    );
    flame.position.set(tx, ty + 2.6, tz); flame.scale.y = 1.5;
    scene.add(flame);
    const torchLight = new THREE.PointLight(0xff8030, 2.0, 16, 2);
    torchLight.position.set(tx, ty + 2.6, tz);
    scene.add(torchLight);
  }
  // store top for reward logic
  scene.userData.hillTop = top;
}

// ---- lanterns scattered around the map ----
const lanternLights = [];
{
  const postMat = new THREE.MeshStandardMaterial({ color: 0x140a08, roughness: 1.0 });
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xffd070 });
  const capMat  = new THREE.MeshStandardMaterial({ color: 0x2a1810, roughness: 1.0 });

  function makeLantern(x, z, intensity = 1.6, range = 18) {
    const g = new THREE.Group();
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 3.6, 6), postMat);
    post.position.y = 1.8; post.castShadow = true;
    g.add(post);
    // crossbar
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.1, 0.1), postMat);
    arm.position.set(0, 3.5, 0);
    g.add(arm);
    // lamp body (glowing box)
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.55, 0.55), lampMat);
    lamp.position.y = 3.15;
    g.add(lamp);
    // cap
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.45, 0.35, 6), capMat);
    cap.position.y = 3.6;
    g.add(cap);
    // light
    const light = new THREE.PointLight(0xffb060, intensity, range, 2);
    light.position.y = 3.15;
    g.add(light);
    g.position.set(x, 0, z);
    scene.add(g);
    lanternLights.push(light);
  }

  // path spawn -> shop
  const a = SPAWN_POS, b = SHOP_POS;
  for (let i = 1; i <= 4; i++) {
    const t = i / 5;
    const x = THREE.MathUtils.lerp(a.x, b.x, t) + (Math.random()-0.5)*1.5;
    const z = THREE.MathUtils.lerp(a.z, b.z, t) + (Math.random()-0.5)*1.5;
    makeLantern(x, z, 1.4, 14);
  }

  // ring of lanterns around the arena perimeter
  for (let i = 0; i < 12; i++) {
    const ang = (i / 12) * Math.PI * 2;
    const r = ARENA_R - 6;
    const x = Math.cos(ang) * r;
    const z = Math.sin(ang) * r;
    if (Math.hypot(x - HILL_CENTER.x, z - HILL_CENTER.z) < HILL_BASE_R + 2) continue;
    makeLantern(x, z, 1.8, 22);
  }

  // a few near the spawn
  for (let i = 0; i < 4; i++) {
    const ang = (i / 4) * Math.PI * 2;
    makeLantern(
      SPAWN_POS.x + Math.cos(ang) * 5,
      SPAWN_POS.z + Math.sin(ang) * 5,
      1.6, 16
    );
  }

  // ~14 lanterns scattered randomly around the map
  for (let i = 0; i < 14; i++) {
    const ang = Math.random() * Math.PI * 2;
    const rad = 16 + Math.random() * 58;
    const x = Math.cos(ang) * rad;
    const z = Math.sin(ang) * rad;
    if (Math.hypot(x - HILL_CENTER.x, z - HILL_CENTER.z) < HILL_BASE_R + 2) continue;
    if (Math.hypot(x - (-22), z - 12) < 7) continue;
    if (Math.hypot(x, z - 18) < 6) continue;
    makeLantern(x, z, 1.3 + Math.random()*0.4, 14 + Math.random()*4);
  }

  // a couple on the hill slope as torches
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI * 2 + 0.3;
    const r = (HILL_BASE_R + HILL_TOP_R) / 2;
    const x = HILL_CENTER.x + Math.cos(ang) * r;
    const z = HILL_CENTER.z + Math.sin(ang) * r;
    const g = new THREE.Group();
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 2.4, 6), postMat);
    post.position.y = 1.2; post.castShadow = true;
    g.add(post);
    const flame = new THREE.Mesh(
      new THREE.SphereGeometry(0.28, 8, 6),
      new THREE.MeshBasicMaterial({ color: 0xffaa30 })
    );
    flame.position.y = 2.5; flame.scale.y = 1.5;
    g.add(flame);
    const light = new THREE.PointLight(0xff8030, 2.0, 18, 2);
    light.position.y = 2.5;
    g.add(light);
    g.position.set(x, hillY(x, z), z);
    scene.add(g);
    lanternLights.push(light);
  }
}

// ===========================================================================
// PLAYER (first person)
// ===========================================================================

const player = {
  pos: new THREE.Vector3(SPAWN_POS.x, 1.7, SPAWN_POS.z),
  vel: new THREE.Vector3(),
  yaw: Math.PI,   // looking toward hill (-z)
  pitch: 0,
  onGround: true,
  height: 1.7,    // eye height
  radius: 0.4,
  invuln: 0,
  swingT: 0,      // sword swing 0..1
  blocking: false,
  equipped: 'none',  // 'sword' | 'shield' | 'none'
};

const state = {
  coins: 0,
  dodged: 0,
  best: Number(localStorage.getItem('bd3d_best') || 0),
  hp: 10, maxHp: 10,
  upgrades: { jump: 0, speed: 0, tiny: 0, sword: 0, shield: 0 },
  inShop: false,
  running: false,
  dead: false,
  boulders: [],
  goblins: [],
  bloodSplats: [],
  ghosts: [],
  spawnTimer: 0,
  spawnInterval: 2.5,    // seconds — regulated by dodged
  goblinTimer: 40,       // seconds until next goblin raid
  raidCount: 0,
  time: 0,
  cameraShake: 0,
};

document.getElementById('best').textContent = state.best;

// ---- hearts UI ----
const heartsEl = document.getElementById('hearts');
function renderHearts(){
  heartsEl.innerHTML = '';
  for (let i = 0; i < state.maxHp; i++){
    const h = document.createElement('span');
    h.className = 'heart' + (i >= state.hp ? ' empty' : '');
    heartsEl.appendChild(h);
  }
}
renderHearts();

const coinsEl = document.getElementById('coins');
const dodgedEl = document.getElementById('dodged');
const hintEl = document.getElementById('hint');
const dmgVig = document.getElementById('dmg-vig');
const popsLayer = document.getElementById('pops');

function flashDamage() {
  dmgVig.classList.add('show');
  setTimeout(() => dmgVig.classList.remove('show'), 280);
}
function flashGold() {
  popText(player.pos.clone().add(new THREE.Vector3(0, 0.3, 0)), '+10', false);
}

function popText(worldPos, text, bad){
  const v = worldPos.clone().project(camera);
  if (v.z > 1) return;
  const x = (v.x*0.5 + 0.5) * innerWidth;
  const y = (-v.y*0.5 + 0.5) * innerHeight;
  const el = document.createElement('div');
  el.className = 'pop' + (bad ? ' bad' : '');
  el.style.left = x + 'px';
  el.style.top = y + 'px';
  el.textContent = text;
  popsLayer.appendChild(el);
  setTimeout(() => el.remove(), 1300);
}

// ===========================================================================
// INPUT
// ===========================================================================

const keys = {};
let mouseLocked = false;

addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  keys[k] = true;
  // arrow keys = look
  if (k === 'arrowleft' || k === 'arrowright' || k === 'arrowup' || k === 'arrowdown') {
    e.preventDefault();
  }
  if (k === 'e') tryToggleShop();
  if (k === 'escape' && state.inShop) closeShop();
  if (k === '1' && state.upgrades.sword > 0) {
    player.equipped = (player.equipped === 'sword') ? 'none' : 'sword';
    refreshHotbar();
  }
  if (k === '2' && state.upgrades.shield > 0) {
    player.equipped = (player.equipped === 'shield') ? 'none' : 'shield';
    refreshHotbar();
  }
});
addEventListener('keyup', e => { keys[e.key.toLowerCase()] = false; });
// clear all held keys when the window loses focus / pointer-lock state changes —
// otherwise WASD/arrows can get "stuck on" and the player keeps drifting.
function clearKeys() {
  for (const k in keys) keys[k] = false;
}
addEventListener('blur', clearKeys);
document.addEventListener('visibilitychange', () => { if (document.hidden) clearKeys(); });
document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement !== renderer.domElement) clearKeys();
});

addEventListener('mousemove', e => {
  if (!mouseLocked) return;
  const sens = 0.0024;
  player.yaw   -= e.movementX * sens;
  player.pitch -= e.movementY * sens;
  player.pitch = THREE.MathUtils.clamp(player.pitch, -Math.PI/2 + 0.01, Math.PI/2 - 0.01);
});

addEventListener('mousedown', e => {
  if (!mouseLocked || state.inShop) return;
  // try to open the shop door if pointed at it — only check when actually near the shop
  if (e.button === 0 && window._shopDoorPanel) {
    const SLp = shopLocal(player.pos.x, player.pos.z);
    if (Math.abs(SLp.x) < 6 && SLp.z > 0 && SLp.z < 8) {
      window._shopDoorPanel.updateMatrixWorld(true);
      const ray = new THREE.Raycaster();
      ray.setFromCamera({ x: 0, y: 0 }, camera);
      ray.far = 4.5;
      const hits = ray.intersectObject(window._shopDoorPanel, false);
      if (hits.length > 0) {
        shopDoorState.target = 1;
        shopDoorState.hold = 4.0;
        return;
      }
    }
  }
  if (e.button === 0 && player.equipped === 'sword' && player.swingT <= 0) {
    player.swingT = 1.0;
  }
  if (e.button === 2 && player.equipped === 'shield') {
    player.blocking = true;
  }
});
addEventListener('mouseup', e => {
  if (e.button === 2) player.blocking = false;
});
addEventListener('contextmenu', e => e.preventDefault());

canvas.addEventListener('click', () => {
  if (!state.running || state.inShop) return;
  if (!mouseLocked) canvas.requestPointerLock();
});
document.addEventListener('pointerlockchange', () => {
  mouseLocked = (document.pointerLockElement === canvas);
});

// ===========================================================================
// PLAYER PHYSICS
// ===========================================================================

function jumpStrength() { return 7.5 + state.upgrades.jump * 1.5; }
function moveSpeed()    { return 6.0 + state.upgrades.speed * 1.5; }
function sizeMul()      { return 1.0 - state.upgrades.tiny * 0.20; }   // 1, 0.8, 0.6, 0.4
function swordReach()   { return 2.5 + state.upgrades.sword * 0.6; }
function swordDmg()     { return 1 + state.upgrades.sword; }

function updatePlayer(dt) {
  if (!state.running || state.dead) return;

  // arrow-key look
  const lookRate = 2.4;
  if (keys['arrowleft'])  player.yaw   += lookRate * dt;
  if (keys['arrowright']) player.yaw   -= lookRate * dt;
  if (keys['arrowup'])    player.pitch += lookRate * dt;
  if (keys['arrowdown'])  player.pitch -= lookRate * dt;
  player.pitch = THREE.MathUtils.clamp(player.pitch, -Math.PI/2 + 0.01, Math.PI/2 - 0.01);
  const sm = sizeMul();
  const eyeH = player.height * (0.7 + sm*0.3);

  // input
  let mx = 0, mz = 0;
  if (keys['w']) mz -= 1;
  if (keys['s']) mz += 1;
  if (keys['a']) mx -= 1;
  if (keys['d']) mx += 1;
  // forward/right vectors based on yaw
  const fwd = new THREE.Vector3(-Math.sin(player.yaw), 0, -Math.cos(player.yaw));
  const right = new THREE.Vector3(Math.cos(player.yaw), 0, -Math.sin(player.yaw));
  const wantDir = new THREE.Vector3()
    .addScaledVector(fwd, -mz)
    .addScaledVector(right, mx);
  if (wantDir.lengthSq() > 0) wantDir.normalize();

  // horizontal velocity: snappy on ground, looser in air
  const want = wantDir.clone().multiplyScalar(moveSpeed() * (player.blocking ? 0.4 : 1));
  const accel = player.onGround ? 16 : 6;
  const lerp = 1 - Math.exp(-accel * dt);
  player.vel.x = THREE.MathUtils.lerp(player.vel.x, want.x, lerp);
  player.vel.z = THREE.MathUtils.lerp(player.vel.z, want.z, lerp);
  // hard snap to zero so the player doesn't drift forever from the lerp asymptote
  if (mx === 0 && mz === 0) {
    if (Math.abs(player.vel.x) < 0.08) player.vel.x = 0;
    if (Math.abs(player.vel.z) < 0.08) player.vel.z = 0;
  }

  // gravity
  player.vel.y -= 22 * dt;

  // jump
  if (keys[' '] && player.onGround) {
    player.vel.y = jumpStrength();
    player.onGround = false;
  }

  // integrate
  player.pos.addScaledVector(player.vel, dt);

  // ground = max(world hill height + eye, base) ; outside hill -> ground 0
  const groundY = hillY(player.pos.x, player.pos.z) + eyeH;
  if (player.pos.y <= groundY) {
    player.pos.y = groundY;
    player.vel.y = 0;
    player.onGround = true;
  } else player.onGround = false;

  // arena walls
  const r = Math.hypot(player.pos.x, player.pos.z);
  if (r > ARENA_R) {
    const k = ARENA_R / r;
    player.pos.x *= k; player.pos.z *= k;
  }

  // shop walls collision (player can walk in through doorway)
  resolveShopCollision(player.pos, player.radius * sm);

  // obstacle collision (trees, gravestones)
  for (const o of obstacles) {
    const dx = player.pos.x - o.x;
    const dz = player.pos.z - o.z;
    const r = o.r + player.radius * sm;
    const dd = Math.hypot(dx, dz);
    if (dd < r && dd > 0.001) {
      const k = r / dd;
      player.pos.x = o.x + dx * k;
      player.pos.z = o.z + dz * k;
    }
  }

  // sword swing decay
  if (player.swingT > 0) {
    player.swingT -= dt * 3.0;
    if (player.swingT < 0) player.swingT = 0;
  }
  if (player.invuln > 0) player.invuln -= dt;

  // shop entry — opens automatically when you walk through the doorway
  const SL = shopLocal(player.pos.x, player.pos.z);
  const isInside = Math.abs(SL.x) < SHOP_INTERIOR.halfW && Math.abs(SL.z) < SHOP_INTERIOR.halfD;
  if (isInside && !state.inShop) openShop();
  else if (!isInside && state.inShop) closeShop();
  // hint near doorway
  const nearDoorway = Math.abs(SL.x) < 2.0 && SL.z > 2.0 && SL.z < 5.0;
  if (nearDoorway && !state.inShop) hintEl.classList.add('show');
  else hintEl.classList.remove('show');

  // ---- shop door: click to open; auto-closes after a few seconds when far ----
  shopDoorState.hold = Math.max(0, shopDoorState.hold - dt);
  const ddx = SL.x;
  const ddz = SL.z - 3.4;
  const distDoor = Math.hypot(ddx, ddz);
  // keep open while in shop, while click hold timer is active, or while standing right in the doorway
  if (state.inShop || shopDoorState.hold > 0 || distDoor < 1.4) shopDoorState.target = 1;
  else if (distDoor > 4.0) shopDoorState.target = 0;
  shopDoorState.open += (shopDoorState.target - shopDoorState.open) * Math.min(1, dt * 6);
  if (window._shopDoor) {
    window._shopDoor.rotation.y = -shopDoorState.open * (Math.PI * 0.55);
  }

  // ---- hilltop money zone: enter -> +10 coins -> teleport to spawn ----
  const hdx = player.pos.x - HILL_CENTER.x;
  const hdz = player.pos.z - HILL_CENTER.z;
  const onTop = Math.hypot(hdx, hdz) < HILL_TOP_R - 1.0
             && player.pos.y > HILL_HEIGHT - 1.0;
  if (onTop && !state.dead) {
    state.coins += 10;
    coinsEl.textContent = state.coins;
    state.cameraShake = 0.4;
    flashGold();
    // teleport back to spawn
    player.pos.set(SPAWN_POS.x, hillY(SPAWN_POS.x, SPAWN_POS.z) + player.height, SPAWN_POS.z);
    player.vel.set(0, 0, 0);
    player.invuln = 1.5;
  }
}

function nearShop() { return nearShopkeeper(); }

// ===========================================================================
// BOULDERS
// ===========================================================================

function spawnBoulder() {
  // pick a launch angle from above the top, around the hill
  const ang = Math.random() * Math.PI * 2;
  // launch radius — between top and slope mid
  const r = HILL_TOP_R - 1;
  const x = HILL_CENTER.x + Math.cos(ang) * r;
  const z = HILL_CENTER.z + Math.sin(ang) * r;
  const y = hillY(x, z) + 0.5;
  const radius = 0.9 + Math.random() * 0.7;
  const mesh = new THREE.Mesh(
    new THREE.IcosahedronGeometry(radius, 1),
    new THREE.MeshStandardMaterial({ color: 0x2e1814, roughness: 1.0, flatShading: true })
  );
  mesh.castShadow = true; mesh.receiveShadow = true;
  mesh.position.set(x, y, z);
  scene.add(mesh);
  // small initial outward push
  const outward = new THREE.Vector3(x - HILL_CENTER.x, 0, z - HILL_CENTER.z).normalize();
  state.boulders.push({
    mesh, radius,
    vel: outward.multiplyScalar(2 + Math.random()*2),
    spin: new THREE.Vector3(Math.random()-0.5, Math.random()-0.5, Math.random()-0.5).normalize(),
    rolling: 0,
    life: 12,
    counted: false,
  });
}

function updateBoulders(dt) {
  for (let i = state.boulders.length - 1; i >= 0; i--) {
    const b = state.boulders[i];
    // gravity
    b.vel.y -= 22 * dt;
    b.mesh.position.addScaledVector(b.vel, dt);

    // ground / slope contact
    const groundY = hillY(b.mesh.position.x, b.mesh.position.z) + b.radius * 0.95;
    if (b.mesh.position.y <= groundY) {
      b.mesh.position.y = groundY;
      const n = hillNormal(b.mesh.position.x, b.mesh.position.z);
      // reflect velocity onto slope, with damping + downhill bias
      const dot = b.vel.dot(n);
      if (dot < 0) b.vel.addScaledVector(n, -dot * 1.2);
      // friction
      b.vel.x *= 0.985; b.vel.z *= 0.985; b.vel.y *= 0.5;
      // gravity tangent push (downhill component)
      const grav = new THREE.Vector3(0, -1, 0);
      const tang = grav.clone().addScaledVector(n, -grav.dot(n));
      b.vel.addScaledVector(tang, 24 * dt);
    }

    // visual rolling
    const speed = Math.hypot(b.vel.x, b.vel.z);
    b.rolling += speed * dt / b.radius;
    b.mesh.rotation.x += b.spin.x * speed * dt * 0.6;
    b.mesh.rotation.z += b.spin.z * speed * dt * 0.6;

    // lifetime / out of arena removal
    b.life -= dt;
    const off = Math.hypot(b.mesh.position.x, b.mesh.position.z) > ARENA_R + 4;
    if (b.life <= 0 || off || b.mesh.position.y < -3) {
      // counted as dodged when it leaves the hill base & lived long enough
      if (!b.counted) {
        state.dodged++;
        dodgedEl.textContent = state.dodged;
        b.counted = true;
      }
      scene.remove(b.mesh);
      b.mesh.geometry.dispose(); b.mesh.material.dispose();
      state.boulders.splice(i, 1);
      continue;
    }

    // count once it leaves the slope onto flat ground
    if (!b.counted) {
      const r = Math.hypot(
        b.mesh.position.x - HILL_CENTER.x,
        b.mesh.position.z - HILL_CENTER.z
      );
      if (r > HILL_BASE_R) {
        state.dodged++;
        dodgedEl.textContent = state.dodged;
        b.counted = true;
        // boulder explodes at the bottom of the hill
        explodeBoulder(b);
        scene.remove(b.mesh);
        b.mesh.geometry.dispose(); b.mesh.material.dispose();
        state.boulders.splice(i, 1);
        continue;
      }
    }

    // hit player? — instant kill
    if (!state.dead && player.invuln <= 0) {
      const sm = sizeMul();
      const dx = b.mesh.position.x - player.pos.x;
      const dz = b.mesh.position.z - player.pos.z;
      const dy = b.mesh.position.y - (player.pos.y - player.height*0.5); // rough body center
      const distSq = dx*dx + dy*dy + dz*dz;
      const minR = b.radius + player.radius * sm + 0.1;
      if (distSq < minR*minR) {
        state.hp = 0;
        die();
      }
    }
  }

  // spawn cadence
  state.spawnTimer -= dt;
  if (state.spawnTimer <= 0 && state.boulders.length < 18) {
    // burst-spawn 1–3 at a time so the hill feels alive
    const burst = 1 + Math.floor(Math.random() * 3);
    for (let i = 0; i < burst && state.boulders.length < 18; i++) spawnBoulder();
    state.spawnInterval = Math.max(0.35, 1.4 - state.dodged * 0.03);
    state.spawnTimer = state.spawnInterval * (0.6 + Math.random() * 0.6);
  }
}

// ===========================================================================
// GOBLINS
// ===========================================================================

function makeGoblin(kind) {
  const isBrute = kind === 'brute';
  const isKing  = kind === 'king';
  const isBoss  = kind === 'boss';
  const scale = isBoss ? 4.5 : (isKing ? 2.4 : (isBrute ? 1.5 : 1.0));
  const g = new THREE.Group();

  // skin colors per kind
  const skinHex = isBoss ? 0x3a1a1a : (isKing ? 0x4a3a2a : (isBrute ? 0x3c5a24 : 0x4a7a30));
  const skinDarkHex = isBoss ? 0x1a0a0a : (isKing ? 0x2a1f18 : (isBrute ? 0x244018 : 0x2a4a1c));
  const skinMat = new THREE.MeshStandardMaterial({ color: skinHex, roughness: 0.95 });
  const skinDark = new THREE.MeshStandardMaterial({ color: skinDarkHex, roughness: 0.95 });
  const clothMat = new THREE.MeshStandardMaterial({ color: 0x2a1410, roughness: 1.0 });
  const leatherMat = new THREE.MeshStandardMaterial({ color: 0x3a1f12, roughness: 1.0 });
  const metalMat  = new THREE.MeshStandardMaterial({ color: 0x9a9a9a, roughness: 0.4, metalness: 0.7 });
  const rustMat   = new THREE.MeshStandardMaterial({ color: 0x6a4a30, roughness: 0.7, metalness: 0.3 });

  const S = scale;

  // ---- legs ----
  const legGroup = new THREE.Group();
  for (const sx of [-1, 1]) {
    const leg = new THREE.Group();
    const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.16*S, 0.18*S, 0.55*S, 6), skinMat);
    thigh.position.y = -0.275*S; thigh.castShadow = true;
    leg.add(thigh);
    const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.13*S, 0.16*S, 0.5*S, 6), skinMat);
    shin.position.y = -0.8*S; shin.castShadow = true;
    leg.add(shin);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.32*S, 0.18*S, 0.5*S), skinDark);
    foot.position.set(0, -1.10*S, 0.1*S); foot.castShadow = true;
    leg.add(foot);
    leg.position.x = sx * 0.22*S;
    leg.userData.swing = sx;
    legGroup.add(leg);
  }
  legGroup.position.y = 1.15*S;
  g.add(legGroup);

  // ---- torso ----
  const torsoGroup = new THREE.Group();
  // chest
  const chest = new THREE.Mesh(
    new THREE.BoxGeometry(0.85*S, 0.7*S, 0.55*S),
    skinMat
  );
  chest.castShadow = true;
  torsoGroup.add(chest);
  // belly tapers
  const belly = new THREE.Mesh(
    new THREE.BoxGeometry(0.7*S, 0.4*S, 0.5*S),
    skinMat
  );
  belly.position.y = -0.5*S; belly.castShadow = true;
  torsoGroup.add(belly);
  // armor / loincloth
  if (isBrute || isKing) {
    const plate = new THREE.Mesh(
      new THREE.BoxGeometry(0.95*S, 0.55*S, 0.18*S),
      isKing ? metalMat : rustMat
    );
    plate.position.set(0, -0.05*S, 0.32*S);
    torsoGroup.add(plate);
    // shoulder pads
    for (const sx of [-1, 1]) {
      const pad = new THREE.Mesh(
        new THREE.SphereGeometry(0.22*S, 8, 6, 0, Math.PI*2, 0, Math.PI/2),
        isKing ? metalMat : rustMat
      );
      pad.position.set(sx * 0.45*S, 0.35*S, 0);
      pad.castShadow = true;
      torsoGroup.add(pad);
    }
  }
  const cloth = new THREE.Mesh(new THREE.BoxGeometry(0.85*S, 0.5*S, 0.55*S), clothMat);
  cloth.position.y = -0.9*S;
  torsoGroup.add(cloth);
  // belt
  const belt = new THREE.Mesh(new THREE.BoxGeometry(0.9*S, 0.12*S, 0.6*S), leatherMat);
  belt.position.y = -0.7*S;
  torsoGroup.add(belt);
  torsoGroup.position.y = 1.55*S;
  g.add(torsoGroup);

  // ---- head ----
  const headGroup = new THREE.Group();
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.55*S, 0.55*S, 0.55*S), skinMat);
  head.castShadow = true;
  headGroup.add(head);
  // big nose
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.10*S, 0.32*S, 5), skinMat);
  nose.rotation.x = Math.PI/2;
  nose.position.set(0, -0.05*S, 0.32*S);
  headGroup.add(nose);
  // ears
  for (const sx of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.12*S, 0.4*S, 4), skinMat);
    ear.position.set(sx * 0.32*S, 0.1*S, 0);
    ear.rotation.z = sx * -1.0;
    headGroup.add(ear);
  }
  // eyes
  for (const sx of [-1, 1]) {
    const sock = new THREE.Mesh(new THREE.BoxGeometry(0.18*S, 0.1*S, 0.05*S),
      new THREE.MeshBasicMaterial({ color: 0x000000 }));
    sock.position.set(sx * 0.13*S, 0.08*S, 0.28*S);
    headGroup.add(sock);
    const eye = new THREE.Mesh(new THREE.BoxGeometry(0.08*S, 0.06*S, 0.04*S),
      new THREE.MeshBasicMaterial({ color: 0xffea50 }));
    eye.position.set(sx * 0.13*S, 0.08*S, 0.31*S);
    headGroup.add(eye);
  }
  // mouth + tusks
  const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.28*S, 0.05*S, 0.04*S),
    new THREE.MeshBasicMaterial({ color: 0x1a0606 }));
  mouth.position.set(0, -0.18*S, 0.30*S);
  headGroup.add(mouth);
  for (const sx of [-1, 1]) {
    const tusk = new THREE.Mesh(new THREE.ConeGeometry(0.04*S, 0.18*S, 4),
      new THREE.MeshStandardMaterial({ color: 0xece2c8 }));
    tusk.position.set(sx * 0.10*S, -0.12*S, 0.31*S);
    headGroup.add(tusk);
  }
  // crown for king
  if (isKing) {
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.32*S, 0.32*S, 0.18*S, 8),
      new THREE.MeshStandardMaterial({ color: 0xffd048, metalness: 0.7, roughness: 0.3 }));
    crown.position.y = 0.36*S; crown.castShadow = true;
    headGroup.add(crown);
    for (let k = 0; k < 5; k++) {
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.06*S, 0.22*S, 4),
        new THREE.MeshStandardMaterial({ color: 0xffd048, metalness: 0.7, roughness: 0.3 }));
      const a = (k/5) * Math.PI*2;
      spike.position.set(Math.cos(a)*0.32*S, 0.50*S, Math.sin(a)*0.32*S);
      headGroup.add(spike);
    }
  } else if (isBrute) {
    // skull helmet
    const helm = new THREE.Mesh(
      new THREE.SphereGeometry(0.32*S, 10, 6, 0, Math.PI*2, 0, Math.PI/2),
      rustMat
    );
    helm.position.y = 0.18*S;
    helm.castShadow = true;
    headGroup.add(helm);
    const horn1 = new THREE.Mesh(new THREE.ConeGeometry(0.06*S, 0.3*S, 5),
      new THREE.MeshStandardMaterial({ color: 0x2a1810, roughness: 1.0 }));
    horn1.position.set(0.22*S, 0.34*S, 0); horn1.rotation.z = -0.5;
    headGroup.add(horn1);
    const horn2 = horn1.clone(); horn2.position.x = -0.22*S; horn2.rotation.z = 0.5;
    headGroup.add(horn2);
  }
  headGroup.position.y = 2.20*S;
  g.add(headGroup);

  // ---- arms (each holds something) ----
  const armGroups = [];
  for (const sx of [-1, 1]) {
    const arm = new THREE.Group();
    const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.13*S, 0.14*S, 0.5*S, 6), skinMat);
    upper.position.y = -0.25*S; upper.castShadow = true;
    arm.add(upper);
    const lower = new THREE.Mesh(new THREE.CylinderGeometry(0.11*S, 0.13*S, 0.45*S, 6), skinMat);
    lower.position.y = -0.7*S;
    arm.add(lower);
    const hand = new THREE.Mesh(new THREE.BoxGeometry(0.18*S, 0.18*S, 0.18*S), skinDark);
    hand.position.y = -0.95*S;
    arm.add(hand);
    arm.position.set(sx * 0.55*S, 0.25*S, 0);
    arm.rotation.z = sx * -0.15;
    arm.userData.side = sx;
    torsoGroup.add(arm);
    armGroups.push(arm);
  }

  // ---- weapons ----
  // weapon goes in right hand (sx = 1, armGroups[1])
  const rightArm = armGroups[1];
  const leftArm  = armGroups[0];
  if (kind === 'normal') {
    // crude rusty cleaver: short blade + leather grip
    const w = new THREE.Group();
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.06*S, 0.06*S, 0.35*S, 6), leatherMat);
    w.add(grip);
    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.22*S, 0.05*S, 0.1*S), rustMat);
    guard.position.y = 0.18*S;
    w.add(guard);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.06*S, 0.7*S, 0.22*S),
      new THREE.MeshStandardMaterial({ color: 0xb09080, roughness: 0.5, metalness: 0.5 }));
    blade.position.y = 0.55*S;
    // jagged: a small notch
    w.add(blade);
    const notch = new THREE.Mesh(new THREE.BoxGeometry(0.07*S, 0.12*S, 0.08*S),
      new THREE.MeshStandardMaterial({ color: 0x2a1810 }));
    notch.position.set(0, 0.45*S, 0.13*S);
    w.add(notch);
    w.position.set(0, -1.05*S, 0.05*S);
    w.rotation.x = -0.4;
    rightArm.add(w);
  } else if (kind === 'brute') {
    // big two-handed mace: thick wooden haft + spiked iron head
    const w = new THREE.Group();
    const haft = new THREE.Mesh(new THREE.CylinderGeometry(0.08*S, 0.10*S, 1.6*S, 8), leatherMat);
    w.add(haft);
    // wraps
    for (let i = 0; i < 3; i++) {
      const wrap = new THREE.Mesh(new THREE.CylinderGeometry(0.105*S, 0.105*S, 0.06*S, 8),
        new THREE.MeshStandardMaterial({ color: 0x1a0a06 }));
      wrap.position.y = -0.6*S + i*0.15*S;
      w.add(wrap);
    }
    // head
    const headMace = new THREE.Mesh(new THREE.BoxGeometry(0.5*S, 0.55*S, 0.5*S), rustMat);
    headMace.position.y = 1.05*S; headMace.castShadow = true;
    w.add(headMace);
    // spikes on the head
    for (let i = 0; i < 6; i++) {
      const a = (i/6)*Math.PI*2;
      const sp = new THREE.Mesh(new THREE.ConeGeometry(0.08*S, 0.25*S, 5), rustMat);
      sp.position.set(Math.cos(a)*0.3*S, 1.05*S, Math.sin(a)*0.3*S);
      sp.rotation.z = -Math.cos(a) * Math.PI/2;
      sp.rotation.x =  Math.sin(a) * Math.PI/2;
      w.add(sp);
    }
    // top spike
    const topSp = new THREE.Mesh(new THREE.ConeGeometry(0.12*S, 0.32*S, 5), rustMat);
    topSp.position.y = 1.4*S;
    w.add(topSp);
    w.position.set(0.1*S, -1.0*S, 0.1*S);
    w.rotation.x = -0.5; w.rotation.z = 0.2;
    rightArm.add(w);
    // brute also carries a tattered shield in left hand
    const sh = new THREE.Group();
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.7*S, 0.9*S, 0.1*S), leatherMat);
    sh.add(plate);
    for (let i = 0; i < 4; i++) {
      const stud = new THREE.Mesh(new THREE.SphereGeometry(0.06*S, 6, 4), rustMat);
      stud.position.set((Math.random()-0.5)*0.5*S, (Math.random()-0.5)*0.7*S, 0.07*S);
      sh.add(stud);
    }
    sh.position.set(-0.05*S, -0.95*S, 0.15*S);
    sh.rotation.x = -0.3; sh.rotation.z = 0.1;
    leftArm.add(sh);
  } else if (kind === 'king') {
    // ornate jagged greatsword
    const w = new THREE.Group();
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.09*S, 0.09*S, 0.6*S, 8),
      new THREE.MeshStandardMaterial({ color: 0x3a1010 }));
    w.add(grip);
    const pommel = new THREE.Mesh(new THREE.SphereGeometry(0.14*S, 10, 8),
      new THREE.MeshStandardMaterial({ color: 0xffd048, metalness: 0.7, roughness: 0.2 }));
    pommel.position.y = -0.35*S;
    w.add(pommel);
    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.7*S, 0.10*S, 0.18*S),
      new THREE.MeshStandardMaterial({ color: 0xffd048, metalness: 0.7, roughness: 0.2 }));
    guard.position.y = 0.32*S;
    w.add(guard);
    // long blade with a wave shape — stack thin slabs each shifted slightly
    for (let i = 0; i < 6; i++) {
      const slab = new THREE.Mesh(
        new THREE.BoxGeometry(0.08*S, 0.32*S, 0.16*S - i*0.012*S),
        new THREE.MeshStandardMaterial({ color: 0xddd5c0, metalness: 0.6, roughness: 0.3 })
      );
      slab.position.set(((i%2)*2 - 1) * 0.04*S, 0.55*S + i*0.32*S, 0);
      w.add(slab);
    }
    // bloody tip
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.06*S, 0.25*S, 4),
      new THREE.MeshStandardMaterial({ color: 0x8a0a0a }));
    tip.position.y = 0.55*S + 6*0.32*S + 0.1*S;
    w.add(tip);
    w.position.set(0.08*S, -1.0*S, 0.0);
    w.rotation.x = -0.55; w.rotation.z = 0.15;
    rightArm.add(w);
  }

  // store animatable parts
  g.userData.parts = { legGroup, torsoGroup, headGroup, armGroups };

  // spawn at edge of arena
  const ang = Math.random() * Math.PI * 2;
  g.position.set(Math.cos(ang) * (ARENA_R - 4), 0, Math.sin(ang) * (ARENA_R - 4));
  scene.add(g);
  state.goblins.push({
    mesh: g, kind,
    hp: isBoss ? 30 : (isKing ? 10 : (isBrute ? 6 : 2)),
    speed: isBoss ? 2.0 : (isKing ? 2.6 : (isBrute ? 2.2 : 3.4)),
    damage: (isBoss || isKing) ? 999 : (isBrute ? 5 : 2),
    radius: 0.5*scale, scale,
    walkPhase: Math.random()*Math.PI*2,
    hitFlash: 0,
    parts: g.userData.parts,
  });
}

function startRaid() {
  state.raidCount++;
  const n = Math.min(8, 2 + Math.floor(state.dodged / 10));
  for (let i = 0; i < n; i++) setTimeout(() => makeGoblin('normal'), i*350);
  for (let i = 0; i < 2; i++) setTimeout(() => makeGoblin('brute'), 800 + i*500);
  if (state.raidCount % 3 === 0) {
    setTimeout(() => makeGoblin('king'), 1500);
  }
  if (state.raidCount % 5 === 0) {
    setTimeout(() => makeGoblin('boss'), 2500);
  }
}

function updateGoblins(dt) {
  state.goblinTimer -= dt;
  if (state.goblinTimer <= 0) {
    state.goblinTimer = 40;
    if (state.goblins.length < 15) startRaid();
  }
  for (let i = state.goblins.length - 1; i >= 0; i--) {
    const g = state.goblins[i];
    // chase player
    const dx = player.pos.x - g.mesh.position.x;
    const dz = player.pos.z - g.mesh.position.z;
    const d = Math.hypot(dx, dz) || 1;
    g.mesh.position.x += (dx/d) * g.speed * dt;
    g.mesh.position.z += (dz/d) * g.speed * dt;

    // collide with hill base — push out
    const hdx = g.mesh.position.x - HILL_CENTER.x;
    const hdz = g.mesh.position.z - HILL_CENTER.z;
    const hd = Math.hypot(hdx, hdz);
    if (hd < HILL_BASE_R + 0.5) {
      const k = (HILL_BASE_R + 0.5) / (hd || 1);
      g.mesh.position.x = HILL_CENTER.x + hdx * k;
      g.mesh.position.z = HILL_CENTER.z + hdz * k;
    }
    // collide with shop walls + obstacles
    resolveShopCollision(g.mesh.position, g.radius);
    for (const o of obstacles) {
      const ox = g.mesh.position.x - o.x;
      const oz = g.mesh.position.z - o.z;
      const r = o.r + g.radius;
      const dd = Math.hypot(ox, oz);
      if (dd < r && dd > 0.001) {
        const kk = r / dd;
        g.mesh.position.x = o.x + ox * kk;
        g.mesh.position.z = o.z + oz * kk;
      }
    }

    g.mesh.rotation.y = Math.atan2(dx, dz);
    g.walkPhase += dt * 6;
    g.mesh.position.y = 0;
    // animate body parts
    if (g.parts) {
      const sw = Math.sin(g.walkPhase) * 0.6;
      g.parts.legGroup.children[0].rotation.x =  sw;
      g.parts.legGroup.children[1].rotation.x = -sw;
      g.parts.armGroups[0].rotation.x = -sw * 0.5;
      g.parts.armGroups[1].rotation.x =  sw * 0.5 - 0.3; // weapon arm forward
      g.parts.torsoGroup.position.y = 1.55*g.scale + Math.abs(Math.sin(g.walkPhase)) * 0.05;
      g.parts.headGroup.rotation.y = Math.sin(g.walkPhase*0.5) * 0.1;
    }
    if (g.hitFlash > 0) g.hitFlash -= dt;

    // sword hit?
    if (player.swingT > 0.5 && player.equipped === 'sword') {
      const fwd = new THREE.Vector3(-Math.sin(player.yaw), 0, -Math.cos(player.yaw));
      const offset = new THREE.Vector3()
        .copy(player.pos)
        .addScaledVector(fwd, swordReach()*0.5);
      const hbDx = g.mesh.position.x - offset.x;
      const hbDz = g.mesh.position.z - offset.z;
      const hbD = Math.hypot(hbDx, hbDz);
      if (hbD < swordReach() && Math.abs(g.mesh.position.y - (player.pos.y - player.height*0.5)) < 2) {
        if (g.hitFlash <= 0) {
          g.hp -= swordDmg();
          g.hitFlash = 0.25;
          // knockback
          g.mesh.position.x += (hbDx/(hbD||1)) * 0.4;
          g.mesh.position.z += (hbDz/(hbD||1)) * 0.4;
        }
      }
    }

    // touch player
    if (!state.dead && player.invuln <= 0) {
      const sm = sizeMul();
      const dxp = g.mesh.position.x - player.pos.x;
      const dzp = g.mesh.position.z - player.pos.z;
      const dyp = (g.mesh.position.y + g.scale*0.8) - (player.pos.y - player.height*0.5);
      const dd = Math.sqrt(dxp*dxp + dzp*dzp);
      if (dd < g.radius + 0.5*sm && Math.abs(dyp) < 1.5) {
        // shield block?
        const facingAngle = Math.atan2(dxp, dzp);
        const angDiff = Math.abs(((facingAngle - player.yaw + Math.PI) % (Math.PI*2)) - Math.PI);
        if (player.blocking && player.equipped === 'shield' && angDiff < 1.0) {
          // block — knock goblin back a bit
          g.mesh.position.x += (dxp/(dd||1)) * 1.0;
          g.mesh.position.z += (dzp/(dd||1)) * 1.0;
          player.invuln = 0.5;
        } else {
          if (g.kind === 'king' || g.kind === 'boss') {
            state.hp = 0; die('goblin');
          } else {
            damagePlayer(g.damage, 'goblin');
            // knockback
            const back = new THREE.Vector3(-dxp/(dd||1), 0, -dzp/(dd||1));
            player.vel.addScaledVector(back, 8);
            player.vel.y = 5;
            player.invuln = 1.0;
          }
        }
      }
    }

    // dead?
    if (g.hp <= 0) {
      // small blood burst
      spawnBloodAt(g.mesh.position, 12);
      scene.remove(g.mesh);
      state.goblins.splice(i, 1);
      continue;
    }

    // hit flash recolor
    g.mesh.children.forEach(c => {
      if (c.material && c.material.color) {
        // don't tint the eyes / cloth / weapon — only top-level skin (first 2)
      }
    });
  }
}

// ===========================================================================
// BLOOD / GHOST FX
// ===========================================================================

const bloodGroup = new THREE.Group();
scene.add(bloodGroup);

function spawnBloodAt(pos, count) {
  // ground splat (decals = flat circles slightly above ground)
  for (let i = 0; i < 4; i++) {
    const r = 0.4 + Math.random() * 0.6;
    const m = new THREE.Mesh(
      new THREE.CircleGeometry(r, 16),
      new THREE.MeshBasicMaterial({ color: 0x6a0a0a, transparent: true, opacity: 0.9 })
    );
    m.rotation.x = -Math.PI/2;
    m.position.set(
      pos.x + (Math.random()-0.5)*1.2,
      0.05,
      pos.z + (Math.random()-0.5)*1.2
    );
    m.userData = { life: 4.0, max: 4.0, kind: 'pool' };
    bloodGroup.add(m);
  }
  // droplets
  for (let i = 0; i < count; i++) {
    const m = new THREE.Mesh(
      new THREE.SphereGeometry(0.08 + Math.random()*0.08, 6, 4),
      new THREE.MeshBasicMaterial({ color: 0x8a0a0a })
    );
    m.position.copy(pos);
    m.userData = {
      kind: 'drop',
      vel: new THREE.Vector3(
        (Math.random()-0.5)*4,
        2 + Math.random()*5,
        (Math.random()-0.5)*4
      ),
      life: 4.0, max: 4.0,
    };
    bloodGroup.add(m);
  }
}

// boulder explosion: rocky shards + dust puff
function explodeBoulder(b) {
  const pos = b.mesh.position;
  const radius = b.radius;
  state.cameraShake = Math.max(state.cameraShake, 0.25);
  // rocky shards
  const shardCount = 12 + Math.floor(Math.random()*8);
  for (let i = 0; i < shardCount; i++) {
    const s = 0.18 + Math.random() * 0.35;
    const m = new THREE.Mesh(
      new THREE.BoxGeometry(s, s*0.7, s*0.9),
      new THREE.MeshStandardMaterial({ color: b.mesh.material.color.getHex(), roughness: 1.0 })
    );
    m.castShadow = true;
    m.position.copy(pos);
    m.rotation.set(Math.random()*Math.PI, Math.random()*Math.PI, Math.random()*Math.PI);
    const ang = Math.random() * Math.PI * 2;
    const sp  = 4 + Math.random() * 8;
    m.userData = {
      kind: 'shard',
      vel: new THREE.Vector3(
        Math.cos(ang) * sp,
        3 + Math.random() * 6,
        Math.sin(ang) * sp
      ),
      angVel: new THREE.Vector3(
        (Math.random()-0.5)*8,
        (Math.random()-0.5)*8,
        (Math.random()-0.5)*8
      ),
      life: 2.5, max: 2.5,
    };
    bloodGroup.add(m);
  }
  // dust puff (flat plumes that fade)
  for (let i = 0; i < 10; i++) {
    const r = 0.4 + Math.random() * 0.7;
    const m = new THREE.Mesh(
      new THREE.SphereGeometry(r, 8, 6),
      new THREE.MeshBasicMaterial({ color: 0x9c8b78, transparent: true, opacity: 0.55 })
    );
    m.position.copy(pos);
    m.position.y = Math.max(0.3, pos.y * 0.5);
    const ang = Math.random() * Math.PI * 2;
    const sp  = 1.5 + Math.random() * 2.5;
    m.userData = {
      kind: 'dust',
      vel: new THREE.Vector3(Math.cos(ang)*sp, 1 + Math.random()*1.5, Math.sin(ang)*sp),
      grow: 1.5 + Math.random()*1.5,
      life: 1.4, max: 1.4,
    };
    bloodGroup.add(m);
  }
}

function spawnGhost() {
  const m = new THREE.Mesh(
    new THREE.SphereGeometry(0.5, 12, 8),
    new THREE.MeshBasicMaterial({ color: 0xe8eaff, transparent: true, opacity: 0.85 })
  );
  m.position.copy(player.pos);
  m.userData = { life: 4.0, max: 4.0, sway: Math.random()*Math.PI*2, kind: 'ghost' };
  // eyes
  const eye = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 4),
    new THREE.MeshBasicMaterial({ color: 0x000000 }));
  eye.position.set(-0.15, 0.1, 0.4); m.add(eye);
  const eye2 = eye.clone(); eye2.position.x = 0.15; m.add(eye2);
  bloodGroup.add(m);
}

function updateBlood(dt) {
  for (let i = bloodGroup.children.length - 1; i >= 0; i--) {
    const c = bloodGroup.children[i];
    const u = c.userData;
    u.life -= dt;
    if (u.kind === 'drop') {
      u.vel.y -= 18 * dt;
      c.position.addScaledVector(u.vel, dt);
      if (c.position.y <= 0.05) {
        c.position.y = 0.05;
        // turn into a small pool
        c.geometry.dispose();
        c.geometry = new THREE.CircleGeometry(0.15 + Math.random()*0.15, 8);
        c.rotation.x = -Math.PI/2;
        c.material.color.setHex(0x4a0606);
        u.kind = 'pool';
      }
    } else if (u.kind === 'ghost') {
      u.sway += dt * 2;
      c.position.y += dt * 0.8;
      c.position.x += Math.sin(u.sway) * dt * 0.4;
      c.material.opacity = THREE.MathUtils.clamp(u.life / 1.5, 0, 0.85);
    }
    // fade out near end
    if (u.kind === 'pool' && c.material.opacity !== undefined) {
      c.material.opacity = THREE.MathUtils.clamp(u.life, 0, 0.9);
    }
    if (u.life <= 0) {
      c.geometry.dispose(); c.material.dispose();
      bloodGroup.remove(c);
    }
  }
}

// ===========================================================================
// DEATH / RESPAWN
// ===========================================================================

function damagePlayer(hpLoss, cause) {
  if (state.dead || player.invuln > 0) return;
  state.hp = Math.max(0, state.hp - hpLoss);
  state.coins = Math.max(0, state.coins - 2);
  coinsEl.textContent = state.coins;
  flashDamage();
  state.cameraShake = 0.3;
  renderHearts();
  if (state.hp <= 0) die(cause);
}

const deathOverlay = document.getElementById('death');
function die(cause) {
  if (state.dead) return;
  state.dead = true;
  // change death message based on cause
  const msg = deathOverlay.querySelector('.msg');
  msg.firstChild.textContent = (cause === 'goblin') ? 'DEAD' : 'CRUSHED';
  spawnBloodAt(player.pos, 30);
  spawnGhost();
  state.coins = Math.max(0, state.coins - 5);
  coinsEl.textContent = state.coins;
  state.cameraShake = 1.0;
  if (state.dodged > state.best) {
    state.best = state.dodged;
    localStorage.setItem('bd3d_best', String(state.best));
    document.getElementById('best').textContent = state.best;
  }
  deathOverlay.classList.add('show');
  setTimeout(() => {
    state.dead = false;
    state.hp = state.maxHp;
    renderHearts();
    player.pos.set(SPAWN_POS.x, hillY(SPAWN_POS.x, SPAWN_POS.z) + player.height, SPAWN_POS.z);
    player.vel.set(0,0,0);
    player.invuln = 2.0;
    // clear boulders + goblins so the player is safe on respawn
    for (const b of state.boulders) {
      scene.remove(b.mesh); b.mesh.geometry.dispose(); b.mesh.material.dispose();
    }
    state.boulders = [];
    for (const g of state.goblins) scene.remove(g.mesh);
    state.goblins = [];
    state.spawnTimer = 1.5;
    deathOverlay.classList.remove('show');
  }, 6000);
}

// ===========================================================================
// VIEWMODEL (sword / shield in front of camera)
// ===========================================================================

const viewmodel = new THREE.Group();
camera.add(viewmodel);
scene.add(camera);

// sword
const swordGroup = new THREE.Group();
{
  const blade = new THREE.Mesh(
    new THREE.BoxGeometry(0.07, 1.0, 0.02),
    new THREE.MeshStandardMaterial({ color: 0xdcdce0, metalness: 0.6, roughness: 0.3 })
  );
  blade.position.y = 0.5;
  swordGroup.add(blade);
  const guard = new THREE.Mesh(
    new THREE.BoxGeometry(0.32, 0.06, 0.06),
    new THREE.MeshStandardMaterial({ color: 0x8a4a1a })
  );
  guard.position.y = 0;
  swordGroup.add(guard);
  const grip = new THREE.Mesh(
    new THREE.BoxGeometry(0.08, 0.32, 0.08),
    new THREE.MeshStandardMaterial({ color: 0x4a2810 })
  );
  grip.position.y = -0.18;
  swordGroup.add(grip);
}
swordGroup.position.set(0.45, -0.42, -0.85);
swordGroup.rotation.set(-0.2, -0.4, 0.4);
swordGroup.visible = false;
viewmodel.add(swordGroup);

// shield
const shieldGroup = new THREE.Group();
{
  const plate = new THREE.Mesh(
    new THREE.BoxGeometry(0.55, 0.7, 0.07),
    new THREE.MeshStandardMaterial({ color: 0x7a5a3a, roughness: 0.9 })
  );
  shieldGroup.add(plate);
  const inner = new THREE.Mesh(
    new THREE.BoxGeometry(0.4, 0.5, 0.08),
    new THREE.MeshStandardMaterial({ color: 0xa8895a, roughness: 0.9 })
  );
  inner.position.z = 0.005;
  shieldGroup.add(inner);
  const boss = new THREE.Mesh(
    new THREE.SphereGeometry(0.08, 10, 8),
    new THREE.MeshStandardMaterial({ color: 0xd0d0d0, metalness: 0.6, roughness: 0.4 })
  );
  boss.position.z = 0.05;
  shieldGroup.add(boss);
}
shieldGroup.position.set(-0.45, -0.35, -0.7);
shieldGroup.rotation.set(0.0, 0.3, 0.0);
shieldGroup.visible = false;
viewmodel.add(shieldGroup);

function refreshHotbar(){
  document.getElementById('slot-sword').classList.toggle('on', state.upgrades.sword > 0);
  document.getElementById('slot-shield').classList.toggle('on', state.upgrades.shield > 0);
  document.getElementById('slot-sword').classList.toggle('equipped', player.equipped === 'sword');
  document.getElementById('slot-shield').classList.toggle('equipped', player.equipped === 'shield');
  swordGroup.visible = player.equipped === 'sword';
  shieldGroup.visible = player.equipped === 'shield';
}

// ===========================================================================
// SHOP UI
// ===========================================================================

const shopEl = document.getElementById('shop');
const shopCoinsEl = document.getElementById('shop-coins');

const UPGRADE_DEFS = {
  jump:   { max: 5, cost: lvl => [5,10,18,30,45][lvl] },
  speed:  { max: 5, cost: lvl => [5,10,18,30,45][lvl] },
  tiny:   { max: 3, cost: lvl => [12,28,55][lvl] },
  sword:  { max: 3, cost: lvl => [8,20,42][lvl] },
  shield: { max: 3, cost: lvl => [10,24,50][lvl] },
};

function tryToggleShop() {
  if (!state.running) return;
  if (state.inShop) { closeShop(); return; }
  if (nearShop()) openShop();
}
function openShop() {
  state.inShop = true;
  shopEl.classList.add('open');
  // releasing keys when shop opens prevents the player from drifting after re-entering the world
  for (const k in keys) keys[k] = false;
  player.vel.set(0, 0, 0);
  renderShop();
}
function closeShop() {
  state.inShop = false;
  shopEl.classList.remove('open');
  // teleport player just outside the doorway so they don't immediately re-enter
  const out = shopWorld(0, SHOP_INTERIOR.halfD + 1.2);
  player.pos.x = out.x; player.pos.z = out.z;
  player.vel.set(0, 0, 0);
}
function buy(key) {
  const def = UPGRADE_DEFS[key];
  const lvl = state.upgrades[key];
  if (lvl >= def.max) return;
  const cost = def.cost(lvl);
  if (state.coins < cost) return;
  state.coins -= cost;
  state.upgrades[key]++;
  coinsEl.textContent = state.coins;
  if ((key === 'sword' || key === 'shield') && state.upgrades[key] === 1) {
    player.equipped = key;
  }
  refreshHotbar();
  renderShop();
}
function renderShop() {
  shopCoinsEl.textContent = state.coins;
  document.querySelectorAll('.upgrade').forEach(card => {
    const key = card.dataset.key;
    const def = UPGRADE_DEFS[key];
    const lvl = state.upgrades[key];
    const lvlEl = card.querySelector('[data-lvl]');
    lvlEl.innerHTML = '';
    for (let i = 0; i < def.max; i++) {
      const p = document.createElement('span');
      p.className = 'pip' + (i < lvl ? ' on' : '');
      lvlEl.appendChild(p);
    }
    const buyBtn = card.querySelector('[data-buy]');
    if (lvl >= def.max) {
      buyBtn.textContent = 'MAXED';
      buyBtn.classList.add('maxed');
      buyBtn.disabled = true;
    } else {
      const cost = def.cost(lvl);
      buyBtn.classList.remove('maxed');
      buyBtn.innerHTML = `<span class="coin-icon"></span> ${cost}`;
      buyBtn.disabled = state.coins < cost;
    }
  });
}
document.querySelectorAll('[data-buy]').forEach(b => {
  b.addEventListener('click', () => buy(b.dataset.buy));
});
document.getElementById('shop-leave').addEventListener('click', () => closeShop());

// ===========================================================================
// START / MAIN LOOP
// ===========================================================================

document.getElementById('begin').addEventListener('click', () => {
  document.getElementById('start').classList.add('hide');
  state.running = true;
  state.coins = 0; state.dodged = 0; state.hp = state.maxHp;
  state.upgrades = { jump:0, speed:0, tiny:0, sword:0, shield:0 };
  state.boulders = []; state.goblins = [];
  player.pos.set(SPAWN_POS.x, hillY(SPAWN_POS.x, SPAWN_POS.z) + player.height, SPAWN_POS.z);
  player.vel.set(0,0,0); player.invuln = 2.0;
  player.equipped = 'none';
  refreshHotbar();
  coinsEl.textContent = 0; dodgedEl.textContent = 0;
  renderHearts();
  // request lock after a small delay so the click finishes
  setTimeout(() => canvas.requestPointerLock(), 60);
});

let last = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  state.time += dt;
  grassUniforms.uTime.value = state.time;

  // pulse spawn ring + lanterns
  if (scene.userData.spawnRing) {
    const p = 0.6 + 0.4 * Math.sin(state.time * 2);
    scene.userData.spawnRing.material.opacity = 0.35 + p*0.3;
    scene.userData.spawnInnerRing.material.opacity = 0.4 + p*0.4;
    scene.userData.spawnLight.intensity = 1.0 + p*1.0;
  }
  for (let i = 0; i < lanternLights.length; i++) {
    lanternLights[i].intensity = 0.85 + 0.25 * Math.sin(state.time * 6 + i);
  }

  if (state.running) {
    updatePlayer(dt);
    if (!state.inShop && !state.dead) {
      updateBoulders(dt);
      updateGoblins(dt);
    }
    updateBlood(dt);
  }

  // camera position + look
  camera.position.copy(player.pos);
  camera.rotation.order = 'YXZ';
  camera.rotation.set(player.pitch, player.yaw, 0);
  // shake
  if (state.cameraShake > 0) {
    camera.position.x += (Math.random()-0.5) * state.cameraShake * 0.2;
    camera.position.y += (Math.random()-0.5) * state.cameraShake * 0.2;
    state.cameraShake = Math.max(0, state.cameraShake - dt * 2);
  }

  // sword swing animation
  if (player.swingT > 0) {
    const t = 1 - player.swingT;
    swordGroup.rotation.z = 0.4 - Math.sin(t * Math.PI) * 1.6;
    swordGroup.rotation.x = -0.2 - Math.sin(t * Math.PI) * 0.4;
    swordGroup.position.set(0.45 - t * 0.2, -0.42, -0.85 - t * 0.1);
  } else {
    // idle bob
    const bob = Math.sin(state.time * 6) * 0.01;
    swordGroup.rotation.z = 0.4 + bob;
    swordGroup.rotation.x = -0.2;
    swordGroup.position.set(0.45, -0.42 + bob, -0.85);
  }
  // shield block animation
  if (player.blocking) {
    shieldGroup.position.lerp(new THREE.Vector3(-0.1, -0.15, -0.55), 0.25);
    shieldGroup.rotation.x = THREE.MathUtils.lerp(shieldGroup.rotation.x, 0.2, 0.25);
  } else {
    const bob = Math.sin(state.time * 4) * 0.01;
    shieldGroup.position.lerp(new THREE.Vector3(-0.45, -0.35 + bob, -0.7), 0.2);
    shieldGroup.rotation.x = THREE.MathUtils.lerp(shieldGroup.rotation.x, 0, 0.2);
  }

  renderer.render(scene, camera);
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
