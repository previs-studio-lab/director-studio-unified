import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
import { MANNEQUIN_REF_HEIGHT } from './mannequin.js';

export const IMPORT_SCALE_PRESETS = {
  'match-mannequin': { label: '以人偶 1.70m 為基準 (推薦)', targetHeight: MANNEQUIN_REF_HEIGHT },
  'prop-medium': { label: '中型道具 / 家具 (0.90m)', targetHeight: 0.90 },
  'prop-small': { label: '手持小物 (0.35m)', targetHeight: 0.35 },
  'scene-large': { label: '場景建築 (3.40m)', targetHeight: 3.40 },
  original: { label: '保持原始 1:1 單位 (公尺)', targetHeight: null },
};

/**
 * Normalize an imported 3D model against the 1.70m mannequin reference (or chosen preset)
 * and place its bottom cleanly on y = 0. Preserves raw original dimensions in userData
 * so the user can inspect or revert to 1:1 / cm->m / mm->m at any time.
 */
function normalizeImportedRoot(object, scaleMode = 'match-mannequin') {
  const wrapper = new THREE.Group();
  wrapper.add(object);

  object.updateMatrixWorld(true);
  const rawBox = new THREE.Box3().setFromObject(object);
  const rawSize = new THREE.Vector3();
  rawBox.getSize(rawSize);

  const preset = IMPORT_SCALE_PRESETS[scaleMode] || IMPORT_SCALE_PRESETS['match-mannequin'];
  const refDim = rawSize.y > 1e-5 ? rawSize.y : Math.max(rawSize.x, rawSize.y, rawSize.z);

  let normScale = 1;
  if (preset.targetHeight && refDim > 1e-5) {
    normScale = preset.targetHeight / refDim;
    object.scale.multiplyScalar(normScale);
  }

  object.updateMatrixWorld(true);
  const box2 = new THREE.Box3().setFromObject(object);
  const center2 = new THREE.Vector3();
  box2.getCenter(center2);

  if (Number.isFinite(center2.x)) object.position.x -= center2.x;
  if (Number.isFinite(center2.z)) object.position.z -= center2.z;
  if (Number.isFinite(box2.min.y)) object.position.y -= box2.min.y;

  wrapper.userData.rawSize = [
    Number(rawSize.x.toFixed(4)),
    Number(rawSize.y.toFixed(4)),
    Number(rawSize.z.toFixed(4)),
  ];
  wrapper.userData.innerNormScale = normScale;

  wrapper.traverse((node) => {
    if (node.isMesh) {
      node.castShadow = true;
      node.receiveShadow = true;
    }
  });

  return wrapper;
}

const INLINE_MODEL_LIMIT_BYTES = 15 * 1024 * 1024;

async function persistModelBinary(file) {
  if (!file) return { dataUrl: null, assetUrl: null };
  if (file.size <= INLINE_MODEL_LIMIT_BYTES) {
    try {
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
        reader.onerror = () => reject(reader.error || new Error('FileReader failed'));
        reader.readAsDataURL(file);
      });
      return { dataUrl, assetUrl: null };
    } catch {
      // Fallback to local server upload below
    }
  }
  try {
    const resp = await fetch(`/api/assets/upload?name=${encodeURIComponent(file.name || 'model.glb')}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: file,
    });
    if (resp.ok) {
      const json = await resp.json();
      if (json?.ok && json.url) {
        return { dataUrl: null, assetUrl: json.url };
      }
    }
  } catch {
    // Ignore upload error
  }
  return { dataUrl: null, assetUrl: null };
}

/**
 * Load a .glb or .gltf from any URL (blob:, data:, or /api/assets/...).
 */
export async function loadGLBFromUrl(url, scaleMode = 'match-mannequin') {
  const loader = new GLTFLoader();
  const gltf = await loader.loadAsync(url);
  const wrapper = normalizeImportedRoot(gltf.scene, scaleMode);
  const mixer = new THREE.AnimationMixer(gltf.scene);
  const clips = gltf.animations || [];
  const actions = clips.map((clip) => mixer.clipAction(clip));
  if (actions.length > 0) {
    actions[0].play();
  }
  return {
    mesh: wrapper,
    innerScene: gltf.scene,
    rawSize: wrapper.userData.rawSize,
    innerNormScale: wrapper.userData.innerNormScale,
    importScaleMode: scaleMode,
    mixer,
    clips,
    actions,
    activeClipIndex: actions.length > 0 ? 0 : -1,
    animPlaying: actions.length > 0,
    animSpeed: 1.0,
  };
}

/**
 * Load a .glb or .gltf File into Three.js with embedded AnimationClips.
 */
export async function loadGLBFile(file, scaleMode = 'match-mannequin') {
  const url = URL.createObjectURL(file);
  try {
    const [res, persisted] = await Promise.all([
      loadGLBFromUrl(url, scaleMode),
      persistModelBinary(file),
    ]);
    res.glbDataUrl = persisted.dataUrl;
    res.assetUrl = persisted.assetUrl;
    return res;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export const VRM_POSE_PRESETS = {
  stand: {
    label: '自然站立',
    bones: {
      hips: [0, 0, 0],
      spine: [0, 0, 0],
      head: [2, 0, 0],
      leftUpperArm: [0, 0, -68],
      leftLowerArm: [0, 0, -10],
      rightUpperArm: [0, 0, 68],
      rightLowerArm: [0, 0, 10],
      leftUpperLeg: [0, 0, 0],
      rightUpperLeg: [0, 0, 0],
    },
  },
  hero: {
    label: '偶像擺拍',
    bones: {
      hips: [0, -12, 0],
      spine: [0, 14, -4],
      head: [4, -4, 6],
      leftUpperArm: [10, 0, -56],
      leftLowerArm: [0, 20, -24],
      rightUpperArm: [-12, 0, 48],
      rightLowerArm: [0, -35, 65],
      leftUpperLeg: [4, 0, -4],
      rightUpperLeg: [-6, 0, 6],
    },
  },
  wave: {
    label: '舉手打招呼',
    bones: {
      hips: [0, 6, 0],
      spine: [0, -6, 3],
      head: [-4, 6, -6],
      leftUpperArm: [0, 0, -66],
      leftLowerArm: [0, 0, -12],
      rightUpperArm: [-10, 0, -42],
      rightLowerArm: [0, -25, -35],
      leftUpperLeg: [0, 0, 0],
      rightUpperLeg: [0, 0, 0],
    },
  },
  tpose: {
    label: 'T-Pose 重置',
    bones: {
      hips: [0, 0, 0],
      spine: [0, 0, 0],
      head: [0, 0, 0],
      leftUpperArm: [0, 0, 0],
      leftLowerArm: [0, 0, 0],
      rightUpperArm: [0, 0, 0],
      rightLowerArm: [0, 0, 0],
      leftUpperLeg: [0, 0, 0],
      rightUpperLeg: [0, 0, 0],
    },
  },
};

export const VRM_BONE_LABELS = {
  hips: '骨盆',
  spine: '脊椎',
  head: '頭部',
  leftUpperArm: '左大臂',
  leftLowerArm: '左小臂',
  rightUpperArm: '右大臂',
  rightLowerArm: '右小臂',
  leftUpperLeg: '左大腿',
  rightUpperLeg: '右大腿',
};

/**
 * Load a .vrm humanoid character from any URL (blob:, data:, or /api/assets/...).
 */
export async function loadVRMFromUrl(url, scaleMode = 'match-mannequin') {
  const loader = new GLTFLoader();
  loader.register((parser) => new VRMLoaderPlugin(parser));
  const gltf = await loader.loadAsync(url);
  const vrm = gltf.userData.vrm;
  if (!vrm) {
    throw new Error('檔案不包含有效的 VRM 資料');
  }
  VRMUtils.removeUnnecessaryVertices(gltf.scene);
  VRMUtils.combineSkeletons(gltf.scene);
  VRMUtils.rotateVRM0(vrm);

  vrm.scene.traverse((obj) => {
    if (obj.isMesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
      obj.frustumCulled = false;
    }
  });

  const wrapper = normalizeImportedRoot(vrm.scene, scaleMode);

  const DEG = Math.PI / 180;
  const vrmController = {
    vrm,
    expressions: vrm.expressionManager ? Object.keys(vrm.expressionManager.expressionMap) : [],
    applyPose(poseKey) {
      const preset = VRM_POSE_PRESETS[poseKey] || VRM_POSE_PRESETS.stand;
      if (!vrm.humanoid) return;
      for (const [boneName, deg] of Object.entries(preset.bones)) {
        const node = vrm.humanoid.getNormalizedBoneNode(boneName);
        if (node) {
          node.rotation.set(deg[0] * DEG, deg[1] * DEG, deg[2] * DEG);
        }
      }
      vrm.update(0.016);
    },
    setBoneDegrees(boneName, x, y, z) {
      const node = vrm.humanoid?.getNormalizedBoneNode(boneName);
      if (node) {
        node.rotation.set(x * DEG, y * DEG, z * DEG);
      }
    },
    getBoneDegrees(boneName) {
      const node = vrm.humanoid?.getNormalizedBoneNode(boneName);
      if (!node) return [0, 0, 0];
      return [
        Math.round(node.rotation.x / DEG),
        Math.round(node.rotation.y / DEG),
        Math.round(node.rotation.z / DEG),
      ];
    },
    setExpression(name, value) {
      if (vrm.expressionManager) {
        vrm.expressionManager.setValue(name, value);
      }
    },
    getExpression(name) {
      return vrm.expressionManager?.getValue(name) ?? 0;
    },
    serializePose() {
      const bones = {};
      for (const boneName of Object.keys(VRM_BONE_LABELS)) {
        bones[boneName] = this.getBoneDegrees(boneName);
      }
      const exprs = {};
      for (const expName of this.expressions) {
        exprs[expName] = this.getExpression(expName);
      }
      return { bones, expressions: exprs };
    },
    loadPoseData(data) {
      if (!data) return;
      if (data.bones) {
        for (const [boneName, deg] of Object.entries(data.bones)) {
          if (Array.isArray(deg)) this.setBoneDegrees(boneName, deg[0], deg[1], deg[2]);
        }
      }
      if (data.expressions) {
        for (const [expName, val] of Object.entries(data.expressions)) {
          if (typeof val === 'number') this.setExpression(expName, val);
        }
      }
    },
  };

  vrmController.applyPose('stand');

  return {
    mesh: wrapper,
    rawSize: wrapper.userData.rawSize,
    innerNormScale: wrapper.userData.innerNormScale,
    importScaleMode: scaleMode,
    vrm,
    vrmController,
  };
}

/**
 * Load a .vrm humanoid character using @pixiv/three-vrm.
 */
export async function loadVRMFile(file, scaleMode = 'match-mannequin') {
  const url = URL.createObjectURL(file);
  try {
    const [res, persisted] = await Promise.all([
      loadVRMFromUrl(url, scaleMode),
      persistModelBinary(file),
    ]);
    res.vrmDataUrl = persisted.dataUrl;
    res.assetUrl = persisted.assetUrl;
    return res;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Load a custom background image (PNG/JPG/WebP) as a Three.js Texture.
 */
export function loadImageBackdrop(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const loader = new THREE.TextureLoader();
    loader.load(
      url,
      (tex) => {
        URL.revokeObjectURL(url);
        tex.colorSpace = THREE.SRGBColorSpace;
        resolve(tex);
      },
      undefined,
      (err) => {
        URL.revokeObjectURL(url);
        reject(err);
      }
    );
  });
}

/**
 * Load a JPG/PNG (including transparent PNG) as a Three.js Texture + DataURL for 3D Image Plane objects.
 */
export function loadImagePlaneFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('讀取圖片失敗'));
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const img = new Image();
      img.onload = () => {
        const tex = new THREE.Texture(img);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.needsUpdate = true;
        resolve({
          texture: tex,
          width: img.naturalWidth || 1000,
          height: img.naturalHeight || 1000,
          dataUrl,
          fileName: file.name,
        });
      };
      img.onerror = () => reject(new Error('圖片解碼失敗'));
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}

export function loadImagePlaneFromDataUrl(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const tex = new THREE.Texture(img);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.needsUpdate = true;
      resolve({
        texture: tex,
        width: img.naturalWidth || 1000,
        height: img.naturalHeight || 1000,
        dataUrl,
      });
    };
    img.onerror = () => reject(new Error('圖片還原失敗'));
    img.src = dataUrl;
  });
}

/**
 * Load a custom .hdr equirectangular HDRI environment texture.
 */
export async function loadHDRIFile(file, renderer) {
  const url = URL.createObjectURL(file);
  const loader = new RGBELoader();
  try {
    const tex = await loader.loadAsync(url);
    tex.mapping = THREE.EquirectangularReflectionMapping;
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    const envRT = pmrem.fromEquirectangular(tex);
    pmrem.dispose();
    return {
      backgroundTexture: tex,
      environmentTexture: envRT.texture,
      dispose() {
        tex.dispose();
        envRT.dispose();
      },
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}
