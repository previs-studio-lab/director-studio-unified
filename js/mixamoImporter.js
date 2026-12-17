import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { solveMannequinPoseFromLandmarks } from './poseRetargeter.js';

let _cachedFBXLoaderClass = null;

async function getFBXLoaderClass() {
  if (_cachedFBXLoaderClass) return _cachedFBXLoaderClass;
  const mod = await import('three/addons/loaders/FBXLoader.js');
  _cachedFBXLoaderClass = mod.FBXLoader;
  return _cachedFBXLoaderClass;
}

function normBoneName(name) {
  return String(name || '')
    .replace(/^mixamorig\d*:?/i, '')
    .replace(/^.+[:|/]/, '')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toLowerCase();
}

function findMixamoBones(root) {
  const byNorm = new Map();
  root.traverse((obj) => {
    if (obj.isBone || obj.type === 'Bone' || obj.name) {
      const k = normBoneName(obj.name);
      if (k && !byNorm.has(k)) {
        byNorm.set(k, obj);
      }
    }
  });

  const pick = (...candidates) => {
    for (const c of candidates) {
      const k = normBoneName(c);
      if (byNorm.has(k)) return byNorm.get(k);
    }
    return null;
  };

  return {
    hips: pick('hips', 'pelvis', 'root'),
    spine: pick('spine1', 'spine', 'chest', 'spine2'),
    neck: pick('neck', 'spine2', 'upperchest'),
    head: pick('head', 'headtopend'),
    leftShoulder: pick('leftarm', 'leftupperarm', 'upperarml'),
    leftElbow: pick('leftforearm', 'leftlowerarm', 'lowerarml'),
    leftWrist: pick('lefthand', 'handl'),
    rightShoulder: pick('rightarm', 'rightupperarm', 'upperarmr'),
    rightElbow: pick('rightforearm', 'rightlowerarm', 'lowerarmr'),
    rightWrist: pick('righthand', 'handr'),
    leftHip: pick('leftupleg', 'leftthigh', 'thighl'),
    leftKnee: pick('leftleg', 'leftshin', 'shinl'),
    leftAnkle: pick('leftfoot', 'footl'),
    rightHip: pick('rightupleg', 'rightthigh', 'thighr'),
    rightKnee: pick('rightleg', 'rightshin', 'shinr'),
    rightAnkle: pick('rightfoot', 'footr'),
    // Optional finger curl bones
    fingers: {
      left: {
        thumb: [pick('lefthandthumb1'), pick('lefthandthumb2'), pick('lefthandthumb3')],
        index: [pick('lefthandindex1'), pick('lefthandindex2'), pick('lefthandindex3')],
        middle: [pick('lefthandmiddle1'), pick('lefthandmiddle2'), pick('lefthandmiddle3')],
        ring: [pick('lefthandring1'), pick('lefthandring2'), pick('lefthandring3')],
        pinky: [pick('lefthandpinky1'), pick('lefthandpinky2'), pick('lefthandpinky3')],
      },
      right: {
        thumb: [pick('righthandthumb1'), pick('righthandthumb2'), pick('righthandthumb3')],
        index: [pick('righthandindex1'), pick('righthandindex2'), pick('righthandindex3')],
        middle: [pick('righthandmiddle1'), pick('righthandmiddle2'), pick('righthandmiddle3')],
        ring: [pick('righthandring1'), pick('righthandring2'), pick('righthandring3')],
        pinky: [pick('righthandpinky1'), pick('righthandpinky2'), pick('righthandpinky3')],
      },
    },
  };
}

function estimateFingerCurls(fingerSide) {
  if (!fingerSide) return null;
  let foundAny = false;
  const curls = {};
  for (const [fKey, bones] of Object.entries(fingerSide)) {
    const [b1, b2, b3] = bones || [];
    if (b1 && b2 && b3) {
      foundAny = true;
      const p1 = b1.getWorldPosition(new THREE.Vector3());
      const p2 = b2.getWorldPosition(new THREE.Vector3());
      const p3 = b3.getWorldPosition(new THREE.Vector3());
      const v1 = p2.clone().sub(p1);
      const v2 = p3.clone().sub(p2);
      if (v1.lengthSq() > 1e-8 && v2.lengthSq() > 1e-8) {
        const ang = Math.acos(Math.max(-1, Math.min(1, v1.normalize().dot(v2.normalize()))));
        curls[fKey] = Number(Math.max(0, Math.min(1, ang / 1.35)).toFixed(2));
      } else {
        curls[fKey] = 0.25;
      }
    }
  }
  return foundAny ? curls : null;
}

/**
 * Import an Adobe Mixamo .fbx (or .glb/.gltf) animation file and convert it into
 * a Director Studio dynamic action template ({ label, duration, frames: [{ t, poseData }] }).
 */
export async function importMixamoAnimationFile(file, opts = {}) {
  if (!file) throw new Error('未選擇動畫檔案');
  const lower = file.name.toLowerCase();
  const url = URL.createObjectURL(file);

  try {
    let root = null;
    let clips = [];
    if (lower.endsWith('.fbx')) {
      const FBXLoader = await getFBXLoaderClass();
      const loader = new FBXLoader();
      root = await loader.loadAsync(url);
      clips = root.animations || [];
    } else if (lower.endsWith('.glb') || lower.endsWith('.gltf')) {
      const loader = new GLTFLoader();
      const gltf = await loader.loadAsync(url);
      root = gltf.scene;
      clips = gltf.animations || [];
    } else {
      throw new Error('請選擇 Adobe Mixamo 下載的 .fbx（或 .glb）動畫檔');
    }

    if (!clips.length) {
      throw new Error('檔案內沒有找到動畫軌道（請確認 Mixamo 下載時有包含動畫）');
    }

    const bones = findMixamoBones(root);
    const required = [
      'hips',
      'leftShoulder',
      'leftElbow',
      'leftWrist',
      'rightShoulder',
      'rightElbow',
      'rightWrist',
      'leftHip',
      'leftKnee',
      'leftAnkle',
      'rightHip',
      'rightKnee',
      'rightAnkle',
    ];
    const missing = required.filter((k) => !bones[k]);
    if (missing.length > 0) {
      throw new Error(`找不到標準 Mixamo 人體骨骼（缺少：${missing.slice(0, 4).join(', ')}）`);
    }

    const clip = clips[0];
    const duration = Math.max(0.2, Number((clip.duration || 1.5).toFixed(2)));
    const targetFps = opts.fps || 12;
    const rawCount = Math.max(4, Math.min(90, Math.round(duration * targetFps) + 1));

    const mixer = new THREE.AnimationMixer(root);
    const action = mixer.clipAction(clip);
    action.play();

    // Measure reference leg length & frame-0 root orientation so character stays facing +Z cleanly
    mixer.setTime(0);
    root.updateMatrixWorld(true);
    const wp = (b) => b.getWorldPosition(new THREE.Vector3());
    const lLegLen = wp(bones.leftHip).distanceTo(wp(bones.leftKnee)) + wp(bones.leftKnee).distanceTo(wp(bones.leftAnkle));
    const rLegLen = wp(bones.rightHip).distanceTo(wp(bones.rightKnee)) + wp(bones.rightKnee).distanceTo(wp(bones.rightAnkle));
    const refLegLen = Math.max(0.1, (lLegLen + rLegLen) * 0.5);

    const frames = [];
    for (let i = 0; i < rawCount; i++) {
      const t = i === rawCount - 1 ? duration : Number(((i / (rawCount - 1)) * duration).toFixed(3));
      mixer.setTime(t);
      root.updateMatrixWorld(true);

      const pHead = bones.head ? wp(bones.head) : null;
      const headForward = bones.head
        ? new THREE.Vector3(0, 0, 1).applyQuaternion(bones.head.getWorldQuaternion(new THREE.Quaternion()))
        : null;

      const leftCurls = estimateFingerCurls(bones.fingers.left);
      const rightCurls = estimateFingerCurls(bones.fingers.right);

      const lm = {
        hips: wp(bones.hips),
        spine: bones.spine ? wp(bones.spine) : null,
        neck: bones.neck ? wp(bones.neck) : null,
        head: pHead,
        headForward,
        leftShoulder: wp(bones.leftShoulder),
        leftElbow: wp(bones.leftElbow),
        leftWrist: wp(bones.leftWrist),
        rightShoulder: wp(bones.rightShoulder),
        rightElbow: wp(bones.rightElbow),
        rightWrist: wp(bones.rightWrist),
        leftHip: wp(bones.leftHip),
        leftKnee: wp(bones.leftKnee),
        leftAnkle: wp(bones.leftAnkle),
        rightHip: wp(bones.rightHip),
        rightKnee: wp(bones.rightKnee),
        rightAnkle: wp(bones.rightAnkle),
        fingerCurls: leftCurls || rightCurls ? { left: leftCurls, right: rightCurls } : null,
      };

      const poseData = solveMannequinPoseFromLandmarks(lm, { refLegLen });
      frames.push({ t, poseData });
    }

    const baseName = file.name.replace(/\.(fbx|glb|gltf)$/i, '').trim() || 'Mixamo 動作';
    return {
      label: `🕺 ${baseName}`,
      en: `Mixamo mocap animation: ${baseName}`,
      zh: `Mixamo 真人動捕：${baseName}`,
      duration,
      frames,
      hasFingers: Boolean(frames[0]?.poseData?.fingerCurls),
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}
