import * as THREE from 'three';

/**
 * Pure Three.js RoundedBoxGeometry (no external addon required).
 * Produces clean beveled/rounded furniture cushions, frames, devices, etc.
 */
export function createRoundedBoxGeometry(width = 1, height = 1, depth = 1, segments = 4, radius = 0.05) {
  const seg = Math.max(1, Math.min(10, Math.floor(segments || 4)));
  const maxR = Math.min(width, height, depth) * 0.49;
  const r = Math.max(0.0001, Math.min(Number(radius) || 0.05, maxR));
  const geo = new THREE.BoxGeometry(width, height, depth, seg * 2, seg * 2, seg * 2);
  const pos = geo.attributes.position;
  const hx = width * 0.5 - r;
  const hy = height * 0.5 - r;
  const hz = depth * 0.5 - r;
  const v = new THREE.Vector3();
  const c = new THREE.Vector3();

  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    c.set(
      Math.max(-hx, Math.min(hx, v.x)),
      Math.max(-hy, Math.min(hy, v.y)),
      Math.max(-hz, Math.min(hz, v.z))
    );
    v.sub(c);
    const len = v.length();
    if (len > 1e-6) {
      v.multiplyScalar(r / len);
    }
    v.add(c);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Ready-to-copy prompt for DeepSeek / Grok / Claude / ChatGPT.
 */
export const AI_MODELING_PROMPT_TEMPLATE = `請根據我提供的圖片（或描述），寫一段「Three.js 純幾何白模建模」JavaScript 代碼，讓我直接貼進 3D 導演台生成 3D 物件。

【嚴格規則】
1. 不要寫 import、scene、camera、renderer 或動畫迴圈。
2. 系統已提供變數：
   - THREE（完整 Three.js 物件）
   - group（空的 THREE.Group，把所有 Mesh 加到 group 裡即可：group.add(mesh)）
   - RoundedBoxGeometry(width, height, depth, segments, radius)（圓角方塊，做椅墊、靠背、機身超好用）
3. 座標與單位：
   - Y 軸朝上（+Y = 上），地板在 y = 0，正面朝 +Z。
   - 使用真實公尺尺寸（例如：椅子高約 0.80m、桌子高 0.75m、汽車長 4.2m、手機長 0.16m）。
4. 材質請用 THREE.MeshStandardMaterial({ color: 0x..., roughness: 0.5, metalness: 0.1 })，用簡潔乾淨的配色（白模或低飽和配色）區分結構。
5. 只輸出純 JavaScript 代碼塊，不要額外解說。`;

export const CODE_MODEL_SAMPLES = {
  armchair: {
    name: '現代扶手椅',
    code: `// 現代極簡扶手椅（真實尺寸：寬 0.56m × 深 0.54m × 高 0.80m）
const frameMat = new THREE.MeshStandardMaterial({ color: 0x26292e, roughness: 0.55, metalness: 0.15 });
const cushionMat = new THREE.MeshStandardMaterial({ color: 0x7b6d5e, roughness: 0.72, metalness: 0.05 });

const W = 0.52, D = 0.48, seatY = 0.45, armY = 0.66, legR = 0.018;

// 四支椅腳（前腳延伸到扶手高，後腳延伸到椅背）
const makeTube = (x, y1, z1, y2, z2, r = legR) => {
  const len = Math.hypot(y2 - y1, z2 - z1);
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 14), frameMat);
  m.position.set(x, (y1 + y2) / 2, (z1 + z2) / 2);
  m.rotation.x = Math.atan2(z2 - z1, y2 - y1);
  group.add(m);
};
for (const sx of [-1, 1]) {
  const x = sx * (W / 2);
  makeTube(x, 0, D / 2, armY, D / 2);            // 前腳到扶手
  makeTube(x, 0, -D / 2, 0.72, -D / 2 - 0.03);   // 後腳微傾到椅背
  // 側邊橫桿 + 扶手
  const rail = new THREE.Mesh(new RoundedBoxGeometry(0.034, 0.034, D + 0.02, 3, 0.012), frameMat);
  rail.position.set(x, seatY - 0.04, 0);
  group.add(rail);
  const arm = new THREE.Mesh(new RoundedBoxGeometry(0.036, 0.032, D + 0.04, 3, 0.012), frameMat);
  arm.position.set(x, armY, -0.005);
  group.add(arm);
}
// 前後座框橫桿
for (const sz of [-1, 1]) {
  const bar = new THREE.Mesh(new RoundedBoxGeometry(W + 0.02, 0.034, 0.034, 3, 0.012), frameMat);
  bar.position.set(0, seatY - 0.04, sz * (D / 2));
  group.add(bar);
}

// 圓角坐墊
const seat = new THREE.Mesh(new RoundedBoxGeometry(W - 0.02, 0.075, D - 0.02, 5, 0.032), cushionMat);
seat.position.set(0, seatY + 0.01, 0.01);
group.add(seat);

// 圓角靠背（微傾 8 度）
const back = new THREE.Mesh(new RoundedBoxGeometry(W - 0.03, 0.27, 0.075, 5, 0.032), cushionMat);
back.position.set(0, 0.67, -D / 2 + 0.01);
back.rotation.x = -0.14;
group.add(back);`,
  },
  deskLamp: {
    name: '現代檯燈',
    code: `// 現代極簡檯燈（高 0.44m）
const metalMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.35, metalness: 0.65 });
const shadeMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.4, metalness: 0.1 });

const base = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.095, 0.022, 24), metalMat);
base.position.y = 0.011;
group.add(base);

const stem1 = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.26, 12), metalMat);
stem1.position.set(0, 0.14, -0.02);
stem1.rotation.x = -0.18;
group.add(stem1);

const stem2 = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.22, 12), metalMat);
stem2.position.set(0, 0.33, 0.02);
stem2.rotation.x = 0.55;
group.add(stem2);

const shade = new THREE.Mesh(new THREE.ConeGeometry(0.095, 0.13, 24, 1, true), shadeMat);
shade.material.side = THREE.DoubleSide;
shade.position.set(0, 0.36, 0.11);
shade.rotation.x = 0.28;
group.add(shade);`,
  },
};

/**
 * Clean pasted code (extract <script> from full HTML, strip markdown fences, ES imports/exports).
 */
export function sanitizeModelCode(rawCode) {
  let code = String(rawCode || '').trim();
  // Extract first fenced block if present
  const fenceMatch = code.match(/```(?:html|js|javascript|ts)?\s*([\s\S]*?)```/i);
  if (fenceMatch) {
    code = fenceMatch[1].trim();
  }
  // If user pasted a full HTML page (e.g. from DeepSeek/ChatGPT), extract the main <script> body!
  if (/<script[\s>]/i.test(code)) {
    const scripts = [];
    const re = /<script([^>]*)>([\s\S]*?)<\/script>/gi;
    let m;
    while ((m = re.exec(code)) !== null) {
      const attrs = (m[1] || '').toLowerCase();
      if (attrs.includes('importmap')) continue;
      const body = (m[2] || '').trim();
      if (body.length > 0) scripts.push(body);
    }
    if (scripts.length) {
      scripts.sort((a, b) => b.length - a.length);
      code = scripts[0];
    }
  }
  // Remove top-level import/export lines that AI might include
  code = code
    .replace(/^\s*import\s+[\s\S]*?from\s+['"][^'"]+['"]\s*;?\s*$/gm, '')
    .replace(/^\s*import\s+['"][^'"]+['"]\s*;?\s*$/gm, '')
    .replace(/^\s*export\s+default\s+/gm, '')
    .replace(/^\s*export\s+/gm, '');
  return code.trim();
}

/**
 * Execute user/AI Three.js modeling code (supports BOTH clean `group.add(...)` snippets
 * AND full standalone Three.js HTML demos from DeepSeek/ChatGPT/Claude!).
 */
export function buildCodeModelGroup(rawCode) {
  const code = sanitizeModelCode(rawCode);
  if (!code) {
    throw new Error('請先貼上 Three.js 建模代碼');
  }

  function RoundedBoxGeometry(w, h, d, seg, r) {
    return createRoundedBoxGeometry(w, h, d, seg, r);
  }

  // Capture meshes added to any `new THREE.Scene()` in standalone HTML demos
  const capturedScenes = [];
  class MockScene extends THREE.Scene {
    constructor() {
      super();
      capturedScenes.push(this);
    }
  }
  class MockWebGLRenderer {
    constructor() {
      this.domElement = document.createElement('canvas');
      this.shadowMap = { enabled: false, type: 0 };
      this.toneMapping = 0;
      this.toneMappingExposure = 1;
    }
    setSize() {}
    setPixelRatio() {}
    setClearColor() {}
    render() {}
    dispose() {}
  }
  class MockOrbitControls {
    constructor() {
      this.target = new THREE.Vector3();
      this.enableDamping = false;
    }
    update() {}
    dispose() {}
  }

  // Plain extensible shallow copy of THREE (never mutate frozen ES Module Namespace!)
  const THREEWithExtras = {
    ...THREE,
    RoundedBoxGeometry,
    Scene: MockScene,
    WebGLRenderer: MockWebGLRenderer,
  };

  const group = new THREE.Group();
  const helpers = {
    mat: (color = 0xd1d5db, roughness = 0.5, metalness = 0.1) =>
      new THREE.MeshStandardMaterial({ color, roughness, metalness }),
    roundedBox: (w = 1, h = 1, d = 1, r = 0.05, color = 0xd1d5db) =>
      new THREE.Mesh(
        createRoundedBoxGeometry(w, h, d, 4, r),
        new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.1 })
      ),
    box: (w = 1, h = 1, d = 1, color = 0xd1d5db) =>
      new THREE.Mesh(
        new THREE.BoxGeometry(w, h, d),
        new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.1 })
      ),
    cyl: (rt = 0.1, rb = 0.1, h = 1, color = 0xd1d5db) =>
      new THREE.Mesh(
        new THREE.CylinderGeometry(rt, rb, h, 20),
        new THREE.MeshStandardMaterial({ color, roughness: 0.5, metalness: 0.15 })
      ),
    sphere: (r = 0.2, color = 0xd1d5db) =>
      new THREE.Mesh(
        new THREE.SphereGeometry(r, 20, 16),
        new THREE.MeshStandardMaterial({ color, roughness: 0.5, metalness: 0.1 })
      ),
  };

  // Safe no-op shims for standalone HTML demos (prevent animate() loops & DOM side effects)
  const mockWindow = {
    innerWidth: 1280,
    innerHeight: 720,
    devicePixelRatio: 1,
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  const makeMockEl = () => ({
    appendChild: () => {},
    removeChild: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    setAttribute: () => {},
    getAttribute: () => null,
    querySelector: () => makeMockEl(),
    querySelectorAll: () => [],
    classList: { add: () => {}, remove: () => {}, toggle: () => {}, contains: () => false },
    style: {},
    value: '',
    checked: false,
    textContent: '',
    innerHTML: '',
    clientWidth: 1280,
    clientHeight: 720,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 720 }),
  });
  const mockDocument = {
    body: makeMockEl(),
    documentElement: makeMockEl(),
    addEventListener: () => {},
    removeEventListener: () => {},
    getElementById: () => makeMockEl(),
    querySelector: () => makeMockEl(),
    querySelectorAll: () => [],
    getElementsByClassName: () => [],
    getElementsByTagName: () => [],
    createElement: (tag) => document.createElement(tag),
  };
  const noopRAF = () => 0;

  let returned = null;
  const fn = new Function(
    'THREE',
    'group',
    'RoundedBoxGeometry',
    'OrbitControls',
    'helpers',
    'window',
    'document',
    'requestAnimationFrame',
    `"use strict";\n${code}`
  );
  returned = fn(
    THREEWithExtras,
    group,
    RoundedBoxGeometry,
    MockOrbitControls,
    helpers,
    mockWindow,
    mockDocument,
    noopRAF
  );

  if (returned && returned.isObject3D && returned !== group) {
    group.add(returned);
  }

  // If user pasted a full scene demo (added meshes to `scene` instead of `group`), harvest model objects!
  const countMeshes = (root) => {
    let n = 0;
    root.traverse((o) => { if (o.isMesh) n++; });
    return n;
  };
  if (countMeshes(group) === 0 && capturedScenes.length > 0) {
    const isDemoBackdropHelper = (obj) => {
      if (obj.isLight || obj.isCamera || obj.isGridHelper || obj.isAxesHelper || obj.isPolarGridHelper) {
        return true;
      }
      // Skip giant demo floor planes (PlaneGeometry > 4m wide)
      if (obj.isMesh && obj.geometry?.type === 'PlaneGeometry') {
        const p = obj.geometry.parameters || {};
        if ((p.width || 0) >= 4 || (p.height || 0) >= 4) return true;
      }
      return false;
    };
    for (const sc of capturedScenes) {
      const children = [...sc.children];
      for (const child of children) {
        if (isDemoBackdropHelper(child)) continue;
        if (countMeshes(child) > 0) {
          group.add(child);
        }
      }
    }
  }

  let meshCount = 0;
  group.traverse((obj) => {
    if (obj.isMesh) {
      meshCount++;
      obj.castShadow = true;
      obj.receiveShadow = true;
      if (!obj.material) {
        obj.material = new THREE.MeshStandardMaterial({ color: 0xd1d5db, roughness: 0.5, metalness: 0.1 });
      }
    }
  });

  if (meshCount === 0) {
    throw new Error('代碼執行完成，但沒有加入任何 3D Mesh 到 group 裡（請確認有呼叫 group.add(mesh)）');
  }

  // Auto-ground bottom to y=0 & center X/Z unless code opts out
  if (!group.userData.keepOrigin) {
    const inner = new THREE.Group();
    while (group.children.length) {
      inner.add(group.children[0]);
    }
    group.add(inner);
    inner.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(inner);
    if (!box.isEmpty()) {
      const center = box.getCenter(new THREE.Vector3());
      inner.position.set(-center.x, -box.min.y, -center.z);
    }
  }

  return group;
}
