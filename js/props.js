import * as THREE from 'three';

/**
 * Built-in studio props and stage geometry generators
 */

export const PROP_CATALOG = [
  { key: 'empty', label: '空物件 (Empty)', icon: 'empty', color: '#facc15' },
  { key: 'pedestal', label: '展示圓台', icon: 'pedestal', color: '#2b3245' },
  { key: 'box', label: '方塊道具', icon: 'box', color: '#4f6d9a' },
  { key: 'sphere', label: '高光球體', icon: 'sphere', color: '#e2a354' },
  { key: 'cylinder', label: '圓柱', icon: 'cylinder', color: '#64748b' },
  { key: 'scene-light', label: '燈光', icon: 'light', color: '#fbbf24' },
  { key: 'chair', label: '導演椅/坐凳', icon: 'chair', color: '#475569' },
  { key: 'backdrop', label: '弧形背景板', icon: 'backdrop', color: '#242b3d' },
];

export const SILHOUETTE_PROP_CATALOG = [
  { key: 'car', label: '🚗 跑車白模', color: '#ef4444' },
  { key: 'motorcycle', label: '🏍️ 機車白模', color: '#38bdf8' },
  { key: 'guitar', label: '🎸 吉他', color: '#d97706' },
  { key: 'pistol', label: '🔫 手槍', color: '#334155' },
  { key: 'sword', label: '⚔️ 長刀 / 劍', color: '#cbd5e1' },
  { key: 'sofa', label: '🛋️ 沙發', color: '#64748b' },
  { key: 'door', label: '🚪 門片 (門框)', color: '#92400e' },
  { key: 'stairs', label: '🪜 樓梯', color: '#94a3b8' },
  { key: 'wedge', label: '📐 斜坡 / 楔形', color: '#64748b' },
  { key: 'cone', label: '🔺 圓錐', color: '#f97316' },
  { key: 'ring', label: '⭕ 圓環', color: '#a855f7' },
];

export function createPropMesh(propKey, colorHex) {
  const group = new THREE.Group();
  const catalog =
    PROP_CATALOG.find((p) => p.key === propKey) ||
    SILHOUETTE_PROP_CATALOG.find((p) => p.key === propKey) ||
    PROP_CATALOG[0];
  const baseColor = colorHex || catalog.color;

  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(baseColor),
    roughness: propKey === 'sphere' ? 0.15 : 0.45,
    metalness: propKey === 'sphere' ? 0.85 : 0.2,
  });

  if (propKey === 'pedestal') {
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.05, 0.18, 48), mat);
    base.position.y = 0.09;
    base.castShadow = true;
    base.receiveShadow = true;

    const rimMat = new THREE.MeshStandardMaterial({
      color: '#38bdf8',
      emissive: '#0ea5e9',
      emissiveIntensity: 0.75,
      roughness: 0.2,
      metalness: 0.6,
    });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.96, 0.014, 16, 64), rimMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.18;

    group.add(base, ring);
    group.userData.primaryMaterial = mat;
  } else if (propKey === 'box') {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.75, 0.75), mat);
    mesh.position.y = 0.375;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    group.userData.primaryMaterial = mat;
  } else if (propKey === 'sphere') {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.42, 40, 32), mat);
    mesh.position.y = 0.42;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    group.userData.primaryMaterial = mat;
  } else if (propKey === 'cylinder') {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.9, 36), mat);
    mesh.position.y = 0.45;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    group.userData.primaryMaterial = mat;
  } else if (propKey === 'torus') {
    const neonMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(baseColor),
      emissive: new THREE.Color(baseColor),
      emissiveIntensity: 1.2,
      roughness: 0.2,
      metalness: 0.3,
    });
    const mesh = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.045, 24, 72), neonMat);
    mesh.position.y = 1.25;
    mesh.castShadow = true;
    group.add(mesh);
    group.userData.primaryMaterial = neonMat;
  } else if (propKey === 'pillar') {
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.27, 2.2, 24), mat);
    shaft.position.y = 1.15;
    shaft.castShadow = true;
    shaft.receiveShadow = true;

    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.14, 0.66), mat);
    foot.position.y = 0.07;
    foot.castShadow = true;
    foot.receiveShadow = true;

    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.14, 0.64), mat);
    cap.position.y = 2.3;
    cap.castShadow = true;
    cap.receiveShadow = true;

    group.add(shaft, foot, cap);
    group.userData.primaryMaterial = mat;
  } else if (propKey === 'chair') {
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.07, 0.52), mat);
    seat.position.y = 0.48;
    seat.castShadow = true;
    seat.receiveShadow = true;

    const back = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.46, 0.06), mat);
    back.position.set(0, 0.74, -0.23);
    back.castShadow = true;
    back.receiveShadow = true;

    const legGeo = new THREE.CylinderGeometry(0.025, 0.02, 0.48, 12);
    const legMat = new THREE.MeshStandardMaterial({ color: '#1e293b', metalness: 0.7, roughness: 0.3 });
    const legCoords = [
      [-0.22, 0.24, -0.21],
      [0.22, 0.24, -0.21],
      [-0.22, 0.24, 0.21],
      [0.22, 0.24, 0.21],
    ];
    for (const [x, y, z] of legCoords) {
      const leg = new THREE.Mesh(legGeo, legMat);
      leg.position.set(x, y, z);
      leg.castShadow = true;
      group.add(leg);
    }
    group.add(seat, back);
    group.userData.primaryMaterial = mat;
  } else if (propKey === 'empty') {
    // Blender-style Empty / Null axis controller (ideal for Parent-Child & shared 3D paths)
    const armLen = 0.42;
    const thick = 0.018;
    const xMat = new THREE.MeshBasicMaterial({ color: '#ef4444' });
    const yMat = new THREE.MeshBasicMaterial({ color: '#22c55e' });
    const zMat = new THREE.MeshBasicMaterial({ color: '#3b82f6' });
    const coreMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(baseColor) });

    const axX = new THREE.Mesh(new THREE.BoxGeometry(armLen * 2, thick, thick), xMat);
    const axY = new THREE.Mesh(new THREE.BoxGeometry(thick, armLen * 2, thick), yMat);
    const axZ = new THREE.Mesh(new THREE.BoxGeometry(thick, thick, armLen * 2), zMat);
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.085, 0), coreMat);
    [axX, axY, axZ, core].forEach((m) => {
      m.position.y = 0.5;
      m.userData.isEmptyVisual = true;
    });
    group.add(axX, axY, axZ, core);
    group.userData.primaryMaterial = coreMat;
    group.userData.isEmptyProp = true;
  } else if (propKey === 'backdrop') {
    // Curved studio cyclorama wall segment
    const geo = new THREE.CylinderGeometry(4.2, 4.2, 3.6, 40, 1, true, Math.PI * 0.72, Math.PI * 0.56);
    const wallMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(baseColor),
      roughness: 0.85,
      metalness: 0.05,
      side: THREE.DoubleSide,
    });
    const wall = new THREE.Mesh(geo, wallMat);
    wall.position.set(0, 1.8, 1.5);
    wall.receiveShadow = true;
    group.add(wall);
    group.userData.primaryMaterial = wallMat;
  } else if (propKey === 'car') {
    // Low-poly recognizable sports car silhouette facing +Z (length ~4.2m, width ~1.8m, height ~1.35m)
    const darkMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.65, metalness: 0.25 });
    const glassMat = new THREE.MeshStandardMaterial({ color: '#38bdf8', roughness: 0.15, metalness: 0.7 });
    const addPart = (geo, m, x, y, z, rx = 0, ry = 0, rz = 0) => {
      const p = new THREE.Mesh(geo, m);
      p.position.set(x, y, z);
      p.rotation.set(rx, ry, rz);
      p.castShadow = true;
      p.receiveShadow = true;
      group.add(p);
    };
    addPart(new THREE.BoxGeometry(1.78, 0.52, 4.15), mat, 0, 0.56, 0);
    addPart(new THREE.BoxGeometry(1.52, 0.46, 2.05), glassMat, 0, 1.02, -0.2);
    const wheelGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.24, 18);
    for (const [wx, wz] of [[-0.86, 1.28], [0.86, 1.28], [-0.86, -1.28], [0.86, -1.28]]) {
      addPart(wheelGeo, darkMat, wx, 0.34, wz, 0, 0, Math.PI / 2);
    }
    group.userData.primaryMaterial = mat;
  } else if (propKey === 'motorcycle') {
    // Low-poly motorcycle silhouette facing +Z (length ~2.1m, height ~1.1m)
    const darkMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.6, metalness: 0.3 });
    const addPart = (geo, m, x, y, z, rx = 0, ry = 0, rz = 0) => {
      const p = new THREE.Mesh(geo, m);
      p.position.set(x, y, z);
      p.rotation.set(rx, ry, rz);
      p.castShadow = true;
      p.receiveShadow = true;
      group.add(p);
    };
    const wGeo = new THREE.TorusGeometry(0.31, 0.085, 12, 24);
    addPart(wGeo, darkMat, 0, 0.36, 0.68, 0, Math.PI / 2, 0);
    addPart(wGeo, darkMat, 0, 0.36, -0.68, 0, Math.PI / 2, 0);
    addPart(new THREE.BoxGeometry(0.34, 0.34, 1.15), mat, 0, 0.66, 0.0);
    addPart(new THREE.BoxGeometry(0.28, 0.14, 0.55), darkMat, 0, 0.84, -0.22);
    addPart(new THREE.CylinderGeometry(0.03, 0.03, 0.62, 10), darkMat, 0, 0.72, 0.54, -0.35, 0, 0);
    addPart(new THREE.CylinderGeometry(0.022, 0.022, 0.74, 10), darkMat, 0, 1.0, 0.44, 0, 0, Math.PI / 2);
    group.userData.primaryMaterial = mat;
  } else if (propKey === 'guitar') {
    // Guitar silhouette standing upright (total height ~1.05m)
    const neckMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.5, metalness: 0.1 });
    const addPart = (geo, m, x, y, z, rx = 0) => {
      const p = new THREE.Mesh(geo, m);
      p.position.set(x, y, z);
      p.rotation.x = rx;
      p.castShadow = true;
      group.add(p);
    };
    addPart(new THREE.CylinderGeometry(0.20, 0.20, 0.10, 24), mat, 0, 0.20, 0, Math.PI / 2);
    addPart(new THREE.CylinderGeometry(0.14, 0.14, 0.10, 24), mat, 0, 0.42, 0, Math.PI / 2);
    addPart(new THREE.BoxGeometry(0.055, 0.50, 0.035), neckMat, 0, 0.74, 0);
    addPart(new THREE.BoxGeometry(0.08, 0.13, 0.03), mat, 0, 1.03, 0);
    group.userData.primaryMaterial = mat;
  } else if (propKey === 'pistol') {
    const addPart = (geo, x, y, z, rx = 0) => {
      const p = new THREE.Mesh(geo, mat);
      p.position.set(x, y, z);
      p.rotation.x = rx;
      p.castShadow = true;
      group.add(p);
    };
    addPart(new THREE.BoxGeometry(0.036, 0.045, 0.22), 0, 0.13, 0.05);
    addPart(new THREE.BoxGeometry(0.032, 0.12, 0.048), 0, 0.06, -0.035, 0.22);
    group.userData.primaryMaterial = mat;
  } else if (propKey === 'sword') {
    const hiltMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.5, metalness: 0.4 });
    const addPart = (geo, m, x, y, z) => {
      const p = new THREE.Mesh(geo, m);
      p.position.set(x, y, z);
      p.castShadow = true;
      group.add(p);
    };
    addPart(new THREE.CylinderGeometry(0.018, 0.018, 0.22, 10), hiltMat, 0, 0.11, 0);
    addPart(new THREE.BoxGeometry(0.16, 0.025, 0.04), hiltMat, 0, 0.23, 0);
    addPart(new THREE.BoxGeometry(0.045, 0.88, 0.014), mat, 0, 0.68, 0);
    group.userData.primaryMaterial = mat;
  } else if (propKey === 'sofa') {
    const addPart = (geo, x, y, z) => {
      const p = new THREE.Mesh(geo, mat);
      p.position.set(x, y, z);
      p.castShadow = true;
      p.receiveShadow = true;
      group.add(p);
    };
    addPart(new THREE.BoxGeometry(2.0, 0.42, 0.85), 0, 0.21, 0);
    addPart(new THREE.BoxGeometry(2.0, 0.48, 0.18), 0, 0.66, -0.335);
    addPart(new THREE.BoxGeometry(0.18, 0.26, 0.85), -0.91, 0.55, 0);
    addPart(new THREE.BoxGeometry(0.18, 0.26, 0.85), 0.91, 0.55, 0);
    group.userData.primaryMaterial = mat;
  } else if (propKey === 'door') {
    const handleMat = new THREE.MeshStandardMaterial({ color: '#facc15', roughness: 0.25, metalness: 0.8 });
    const panel = new THREE.Mesh(new THREE.BoxGeometry(0.92, 2.08, 0.06), mat);
    panel.position.set(0.46, 1.04, 0); // Hinge on left edge x=0!
    panel.castShadow = true;
    panel.receiveShadow = true;
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.04, 12, 12), handleMat);
    knob.position.set(0.82, 0.98, 0.05);
    group.add(panel, knob);
    group.userData.primaryMaterial = mat;
  } else if (propKey === 'stairs') {
    const steps = 6;
    for (let i = 0; i < steps; i++) {
      const h = (i + 1) * 0.22;
      const m = new THREE.Mesh(new THREE.BoxGeometry(1.2, h, 0.30), mat);
      m.position.set(0, h / 2, -0.75 + i * 0.30);
      m.castShadow = true;
      m.receiveShadow = true;
      group.add(m);
    }
    group.userData.primaryMaterial = mat;
  } else if (propKey === 'wedge') {
    const shape = new THREE.Shape();
    shape.moveTo(-0.5, 0);
    shape.lineTo(0.5, 0);
    shape.lineTo(0.5, 0.75);
    shape.closePath();
    const geom = new THREE.ExtrudeGeometry(shape, { depth: 1.0, bevelEnabled: false });
    geom.translate(0, 0, -0.5);
    const mesh = new THREE.Mesh(geom, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    group.userData.primaryMaterial = mat;
  } else if (propKey === 'cone') {
    const mesh = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.95, 24), mat);
    mesh.position.y = 0.475;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    group.userData.primaryMaterial = mat;
  } else if (propKey === 'ring') {
    const mesh = new THREE.Mesh(new THREE.TorusGeometry(0.48, 0.11, 18, 42), mat);
    mesh.position.y = 0.59;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    group.userData.primaryMaterial = mat;
  }

  return group;
}

/**
 * Create a 3D double-sided image card / cutout mesh (supports transparent PNG & JPG).
 */
export function createImagePlaneMesh(texture, imgWidth = 1000, imgHeight = 1000, targetHeight = 1.7) {
  const group = new THREE.Group();
  const aspect = Math.max(0.1, imgWidth / Math.max(1, imgHeight));
  const h = targetHeight;
  const w = h * aspect;

  const mat = new THREE.MeshStandardMaterial({
    map: texture,
    transparent: true,
    alphaTest: 0.05,
    roughness: 0.65,
    metalness: 0.05,
    side: THREE.DoubleSide,
  });

  const geo = new THREE.PlaneGeometry(w, h);
  const plane = new THREE.Mesh(geo, mat);
  plane.position.y = h / 2;
  plane.castShadow = true;
  plane.receiveShadow = true;
  group.add(plane);
  group.userData.primaryMaterial = mat;
  group.userData.imagePlaneSize = [w, h];
  return group;
}

/**
 * Create the main studio floor stage with subtle circular studio markers
 */
export function createStudioStage() {
  const stageGroup = new THREE.Group();
  stageGroup.name = '__studio_stage__';

  const floorGeo = new THREE.CircleGeometry(14, 72);
  const floorMat = new THREE.MeshStandardMaterial({
    color: '#1b202e',
    roughness: 0.72,
    metalness: 0.12,
  });
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.002;
  floor.receiveShadow = true;
  stageGroup.add(floor);

  // Subtle concentric director mark rings
  const ringMat = new THREE.MeshBasicMaterial({
    color: '#3b82f6',
    transparent: true,
    opacity: 0.16,
  });
  for (const radius of [1.2, 2.5, 4.2]) {
    const ringGeo = new THREE.RingGeometry(radius - 0.012, radius + 0.012, 72);
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.001;
    stageGroup.add(ring);
  }

  const grid = new THREE.GridHelper(18, 36, '#334155', '#1e293b');
  grid.position.y = 0.002;
  grid.material.transparent = true;
  grid.material.opacity = 0.45;

  // Floor cardinal direction markers (attached to grid so they show in Director View and hide in clean exports!)
  const makeFloorLabel = (text, colorHex, x, z, rotZ = 0) => {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 96;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
    ctx.strokeStyle = colorHex;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(12, 12, 232, 72, 14);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = colorHex;
    ctx.font = 'bold 34px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 128, 49);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 0.43), mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.rotation.z = rotZ;
    mesh.position.set(x, 0.006, z);
    mesh.raycast = () => {};
    return mesh;
  };

  grid.add(
    makeFloorLabel('Y', '#22c55e', 0, 4.75, 0),
    makeFloorLabel('-Y', '#64748b', 0, -4.75, Math.PI),
    makeFloorLabel('-X', '#f87171', -4.75, 0, Math.PI / 2),
    makeFloorLabel('X', '#ef4444', 4.75, 0, -Math.PI / 2)
  );

  stageGroup.add(grid);

  return {
    group: stageGroup,
    floor,
    grid,
    setTheme(isLight) {
      floorMat.color.set(isLight ? '#dde3ee' : '#1b202e');
      floorMat.roughness = isLight ? 0.85 : 0.72;
    },
  };
}

/**
 * Create a 3D vertical studio height reference ruler anchored at floor y = 0,
 * highlighting the 1.70m mannequin reference height.
 */
export function createHeightRulerHelper(refHeight = 1.70) {
  const group = new THREE.Group();
  group.name = '__scale_ruler__';
  group.position.set(-1.55, 0, 0);

  const maxH = 2.5;

  // Vertical spine line
  const spineGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, maxH, 0),
  ]);
  const spineMat = new THREE.LineBasicMaterial({
    color: '#64748b',
    transparent: true,
    opacity: 0.8,
  });
  group.add(new THREE.Line(spineGeo, spineMat));

  // Tick marks every 0.1m (major every 0.5m)
  const tickPts = [];
  for (let cm = 0; cm <= 250; cm += 10) {
    const y = cm / 100;
    const isMajor = cm % 50 === 0;
    const len = isMajor ? 0.16 : 0.07;
    tickPts.push(new THREE.Vector3(0, y, 0), new THREE.Vector3(len, y, 0));
  }
  const tickGeo = new THREE.BufferGeometry().setFromPoints(tickPts);
  group.add(
    new THREE.LineSegments(
      tickGeo,
      new THREE.LineBasicMaterial({ color: '#94a3b8', transparent: true, opacity: 0.75 })
    )
  );

  // Highlighted 1.70m mannequin reference line reaching toward center stage
  const refPts = [
    new THREE.Vector3(-0.08, refHeight, 0),
    new THREE.Vector3(3.1, refHeight, 0),
  ];
  const refGeo = new THREE.BufferGeometry().setFromPoints(refPts);
  const refMat = new THREE.LineDashedMaterial({
    color: '#38bdf8',
    dashSize: 0.12,
    gapSize: 0.07,
    transparent: true,
    opacity: 0.9,
  });
  const refLine = new THREE.Line(refGeo, refMat);
  refLine.computeLineDistances();
  group.add(refLine);

  // Helper to create crisp canvas text sprite labels
  const makeLabel = (text, color = '#cbd5e1', bg = 'rgba(15,23,42,0.78)', scaleW = 0.42) => {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.roundRect(4, 8, 248, 48, 12);
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.font = 'bold 26px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 128, 33);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(scaleW, scaleW * 0.25, 1);
    return sprite;
  };

  for (const h of [0.5, 1.0, 1.5, 2.0, 2.5]) {
    const sp = makeLabel(`${h.toFixed(1)}m`, '#cbd5e1', 'rgba(15,23,42,0.72)', 0.34);
    sp.position.set(-0.24, h, 0);
    group.add(sp);
  }

  const refBadge = makeLabel(`${refHeight.toFixed(2)}m 人偶基準`, '#38bdf8', 'rgba(7,16,32,0.9)', 0.68);
  refBadge.position.set(-0.42, refHeight, 0);
  group.add(refBadge);

  return group;
}
