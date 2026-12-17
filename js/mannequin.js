import * as THREE from 'three';
import { CINEMATIC_SINGLE_POSES } from './proceduralActions.js';

/**
 * Articulated Studio Mannequin with 12 poseable joints and built-in director pose presets.
 */

export const IK_LIMB_LABELS = {
  head: '頭部 (拖曳)',
  leftHand: '左手 (拖曳)',
  rightHand: '右手 (拖曳)',
  leftFoot: '左腳 (拖曳)',
  rightFoot: '右腳 (拖曳)',
};

export const JOINT_LABELS = {
  hips: '骨盆 / 重心',
  spine: '胸腔 / 上身',
  head: '頭部',
  leftUpperArm: '左大臂',
  leftForearm: '左小臂',
  leftHand: '左手掌（手腕）',
  rightUpperArm: '右大臂',
  rightForearm: '右小臂',
  rightHand: '右手掌（手腕）',
  leftThigh: '左大腿',
  leftShin: '左小腿',
  leftFoot: '左腳掌（腳踝）',
  rightThigh: '右大腿',
  rightShin: '右小腿',
  rightFoot: '右腳掌（腳踝）',
};

export const HAND_GESTURES = {
  relax: { label: '自然放鬆', curls: { thumb: 0.22, index: 0.25, middle: 0.30, ring: 0.35, pinky: 0.40 } },
  open: { label: '張開手掌', curls: { thumb: 0.02, index: 0.02, middle: 0.02, ring: 0.02, pinky: 0.02 } },
  fist: { label: '握拳', curls: { thumb: 0.85, index: 0.95, middle: 0.98, ring: 0.98, pinky: 0.98 } },
  grip: { label: '握持拿物', curls: { thumb: 0.55, index: 0.72, middle: 0.76, ring: 0.78, pinky: 0.80 } },
  point: { label: '食指指人', curls: { thumb: 0.72, index: 0.02, middle: 0.92, ring: 0.95, pinky: 0.95 } },
  thumbsUp: { label: '比讚', curls: { thumb: -0.25, index: 0.95, middle: 0.98, ring: 0.98, pinky: 0.98 } },
};

// Rotations in degrees [x, y, z] + optional hipsY offset
export const MANNEQUIN_POSES = {
  hero: {
    label: '時尚站姿',
    hipsY: 0.95,
    joints: {
      hips: [0, -14, 2],
      spine: [-4, 16, -3],
      head: [4, -4, 4],
      leftUpperArm: [10, 0, 18],
      leftForearm: [-28, 0, -12],
      rightUpperArm: [-8, 0, -28],
      rightForearm: [-52, 0, 26],
      leftThigh: [-6, 8, -5],
      leftShin: [8, 0, 0],
      rightThigh: [8, -10, 7],
      rightShin: [6, 0, 0],
    },
  },
  stand: {
    label: '自然站立',
    hipsY: 0.96,
    joints: {
      hips: [0, 0, 0],
      spine: [0, 0, 0],
      head: [2, 0, 0],
      leftUpperArm: [4, 0, 10],
      leftForearm: [-12, 0, 0],
      rightUpperArm: [4, 0, -10],
      rightForearm: [-12, 0, 0],
      leftThigh: [0, 3, -2],
      leftShin: [2, 0, 0],
      rightThigh: [0, -3, 2],
      rightShin: [2, 0, 0],
    },
  },
  wave: {
    label: '揮手致意',
    hipsY: 0.96,
    joints: {
      hips: [0, 8, -2],
      spine: [-3, -8, 4],
      head: [-4, 6, -6],
      leftUpperArm: [8, 0, 16],
      leftForearm: [-18, 0, 0],
      rightUpperArm: [-18, 0, -138],
      rightForearm: [-22, 0, -38],
      leftThigh: [-4, 4, -3],
      leftShin: [4, 0, 0],
      rightThigh: [4, -6, 4],
      rightShin: [6, 0, 0],
    },
  },
  think: {
    label: '托腮思考',
    hipsY: 0.95,
    joints: {
      hips: [0, -10, 0],
      spine: [6, 8, 2],
      head: [10, -6, 8],
      leftUpperArm: [-24, 18, 26],
      leftForearm: [-85, 0, -45],
      rightUpperArm: [-62, -20, -16],
      rightForearm: [-115, 0, 22],
      leftThigh: [-4, 6, -3],
      leftShin: [4, 0, 0],
      rightThigh: [6, -6, 4],
      rightShin: [8, 0, 0],
    },
  },
  action: {
    label: '動感衝刺',
    hipsY: 0.84,
    joints: {
      hips: [16, -20, 0],
      spine: [18, 24, -4],
      head: [-18, -6, 0],
      leftUpperArm: [-55, 0, 26],
      leftForearm: [-75, 0, 0],
      rightUpperArm: [48, 0, -24],
      rightForearm: [-68, 0, 0],
      leftThigh: [-48, 0, -4],
      leftShin: [64, 0, 0],
      rightThigh: [34, 0, 6],
      rightShin: [44, 0, 0],
    },
  },
  sit: {
    label: '自然坐姿',
    hipsY: 0.56,
    joints: {
      hips: [-6, 0, 0],
      spine: [8, 0, 0],
      head: [2, 8, 0],
      leftUpperArm: [-12, 0, 14],
      leftForearm: [-52, 0, -8],
      rightUpperArm: [-12, 0, -14],
      rightForearm: [-52, 0, 8],
      leftThigh: [-84, 6, -5],
      leftShin: [84, 0, 0],
      rightThigh: [-84, -6, 5],
      rightShin: [84, 0, 0],
    },
  },
  tpose: {
    label: 'T-Pose',
    hipsY: 0.96,
    joints: {
      hips: [0, 0, 0],
      spine: [0, 0, 0],
      head: [0, 0, 0],
      leftUpperArm: [0, 0, 85],
      leftForearm: [0, 0, 0],
      rightUpperArm: [0, 0, -85],
      rightForearm: [0, 0, 0],
      leftThigh: [0, 0, 0],
      leftShin: [0, 0, 0],
      rightThigh: [0, 0, 0],
      rightShin: [0, 0, 0],
    },
  },
  ...CINEMATIC_SINGLE_POSES,
};

const DEG = Math.PI / 180;

export const MANNEQUIN_REF_HEIGHT = 1.70;
// Standing height of raw mannequin geometry (hips 0.96 + spine 0.12 + head 0.45 + center 0.175 + 0.115*1.12 = 1.8338)
const MANNEQUIN_RAW_STAND_HEIGHT = 1.8338;
const MANNEQUIN_CALIBRATION_SCALE = MANNEQUIN_REF_HEIGHT / MANNEQUIN_RAW_STAND_HEIGHT;

export function createMannequin(bodyColor = '#d8dee9', opts = {}) {
  const withFingers = Boolean(opts.withFingers);
  const root = new THREE.Group();
  root.name = 'DirectorMannequin';

  // Inner calibrated rig so standing height is exactly 1.70m at root.scale = (1, 1, 1)
  const rig = new THREE.Group();
  rig.name = 'MannequinCalibratedRig';
  rig.scale.setScalar(MANNEQUIN_CALIBRATION_SCALE);
  root.add(rig);

  const bodyMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(bodyColor),
    roughness: 0.38,
    metalness: 0.14,
  });

  const jointMat = new THREE.MeshStandardMaterial({
    color: '#334155',
    roughness: 0.3,
    metalness: 0.65,
  });

  const visorMat = new THREE.MeshStandardMaterial({
    color: '#38bdf8',
    emissive: '#0284c7',
    emissiveIntensity: 0.8,
    roughness: 0.15,
    metalness: 0.8,
  });

  const makeMesh = (geo, mat, yOffset = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.y = yOffset;
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  };

  const joints = {};

  // Hips / Pelvis
  const hips = new THREE.Group();
  hips.position.set(0, 0.96, 0);
  hips.add(makeMesh(new THREE.CapsuleGeometry(0.115, 0.06, 12, 20), bodyMat, 0));
  rig.add(hips);
  joints.hips = hips;

  // Spine / Chest
  const spine = new THREE.Group();
  spine.position.set(0, 0.12, 0);
  const waistBall = makeMesh(new THREE.SphereGeometry(0.085, 16, 16), jointMat, 0.02);
  const chest = makeMesh(new THREE.CapsuleGeometry(0.145, 0.22, 12, 24), bodyMat, 0.24);
  chest.scale.set(1.12, 1.0, 0.78);
  spine.add(waistBall, chest);
  hips.add(spine);
  joints.spine = spine;

  // Neck + Head
  const head = new THREE.Group();
  head.position.set(0, 0.45, 0);
  const neckMesh = makeMesh(new THREE.CylinderGeometry(0.048, 0.055, 0.09, 16), jointMat, 0.04);
  const headMesh = makeMesh(new THREE.SphereGeometry(0.115, 24, 24), bodyMat, 0.175);
  headMesh.scale.set(0.92, 1.12, 0.98);
  // Subtle sleek face visor so facing direction is unmistakable
  const visor = makeMesh(new THREE.BoxGeometry(0.14, 0.036, 0.05), visorMat, 0.19);
  visor.position.z = 0.095;
  head.add(neckMesh, headMesh, visor);
  const headTip = new THREE.Object3D();
  headTip.position.set(0, 0.21, 0.02);
  head.add(headTip);
  spine.add(head);
  joints.head = head;

  // Helper to build an arm
  const effectors = {
    head: {
      type: 'head',
      parent: hips,
      spine,
      head,
      tip: headTip,
    },
  };

  const fingerRigs = { left: null, right: null };
  const handGestures = { left: 'relax', right: 'relax' };
  const customFingerCurls = { left: null, right: null };

  function buildArticulatedHand(sideSign, handGroup) {
    // Sculpted palm block (palm faces inward toward body center: -sideSign * X)
    const palm = makeMesh(new THREE.BoxGeometry(0.032, 0.082, 0.072), bodyMat, -0.042);
    handGroup.add(palm);

    const fingerSpecs = [
      { key: 'index', z: 0.026, len1: 0.036, len2: 0.028, r: 0.0085 },
      { key: 'middle', z: 0.008, len1: 0.040, len2: 0.032, r: 0.0085 },
      { key: 'ring', z: -0.010, len1: 0.036, len2: 0.028, r: 0.008 },
      { key: 'pinky', z: -0.027, len1: 0.028, len2: 0.022, r: 0.0072 },
    ];
    const rigMap = {};

    for (const f of fingerSpecs) {
      const seg1 = new THREE.Group();
      seg1.position.set(0, -0.082, f.z);
      seg1.add(makeMesh(new THREE.CapsuleGeometry(f.r, Math.max(0.006, f.len1 - f.r * 1.4), 6, 10), bodyMat, -f.len1 * 0.5));

      const seg2 = new THREE.Group();
      seg2.position.set(0, -f.len1, 0);
      seg2.add(makeMesh(new THREE.CapsuleGeometry(f.r * 0.88, Math.max(0.005, f.len2 - f.r * 1.2), 6, 10), bodyMat, -f.len2 * 0.5));

      seg1.add(seg2);
      handGroup.add(seg1);
      rigMap[f.key] = { seg1, seg2, isThumb: false, sideSign };
    }

    // Thumb positioned on front-inner edge of palm
    const thumb1 = new THREE.Group();
    thumb1.position.set(-sideSign * 0.012, -0.036, 0.038);
    thumb1.rotation.set(0.35, 0, -sideSign * 0.35);
    thumb1.add(makeMesh(new THREE.CapsuleGeometry(0.0095, 0.018, 6, 10), bodyMat, -0.017));

    const thumb2 = new THREE.Group();
    thumb2.position.set(0, -0.034, 0);
    thumb2.add(makeMesh(new THREE.CapsuleGeometry(0.0085, 0.014, 6, 10), bodyMat, -0.014));

    thumb1.add(thumb2);
    handGroup.add(thumb1);
    rigMap.thumb = { seg1: thumb1, seg2: thumb2, isThumb: true, sideSign };

    return rigMap;
  }

  function applyFingerCurlsInternal(side, curls) {
    const fRig = fingerRigs[side];
    if (!fRig || !curls) return;
    for (const [fKey, fObj] of Object.entries(fRig)) {
      const raw = typeof curls[fKey] === 'number' ? curls[fKey] : 0.25;
      const c = Math.max(-0.35, Math.min(1.0, raw));
      const s = fObj.sideSign;
      if (fObj.isThumb) {
        fObj.seg1.rotation.set(0.35 - c * 0.45, 0, -s * (0.35 + c * 0.72));
        fObj.seg2.rotation.set(0, 0, -s * Math.max(0, c) * 0.85);
      } else {
        fObj.seg1.rotation.set(0, 0, -s * c * 1.38);
        fObj.seg2.rotation.set(0, 0, -s * Math.max(0, c) * 1.45);
      }
    }
  }

  function buildArm(sideSign, upperKey, foreKey, handKey, effectorKey, sideName) {
    const upper = new THREE.Group();
    upper.position.set(sideSign * 0.21, 0.37, 0);
    upper.add(makeMesh(new THREE.SphereGeometry(0.058, 16, 16), jointMat, 0));
    upper.add(makeMesh(new THREE.CapsuleGeometry(0.046, 0.21, 10, 16), bodyMat, -0.15));

    const fore = new THREE.Group();
    fore.position.set(0, -0.3, 0);
    fore.add(makeMesh(new THREE.SphereGeometry(0.045, 14, 14), jointMat, 0));
    fore.add(makeMesh(new THREE.CapsuleGeometry(0.038, 0.2, 10, 16), bodyMat, -0.14));

    const handGroup = new THREE.Group();
    handGroup.position.set(0, -0.29, 0);
    if (withFingers) {
      const wristBall = makeMesh(new THREE.SphereGeometry(0.028, 12, 12), jointMat, 0);
      handGroup.add(wristBall);
      fingerRigs[sideName] = buildArticulatedHand(sideSign, handGroup);
      applyFingerCurlsInternal(sideName, HAND_GESTURES.relax.curls);
    } else {
      const hand = makeMesh(new THREE.SphereGeometry(0.044, 14, 14), jointMat, 0);
      hand.scale.set(0.85, 1.15, 0.65);
      handGroup.add(hand);
    }
    fore.add(handGroup);

    upper.add(fore);
    spine.add(upper);
    joints[upperKey] = upper;
    joints[foreKey] = fore;
    joints[handKey] = handGroup;
    effectors[effectorKey] = {
      parent: spine,
      upper,
      fore,
      tip: handGroup,
      L1: 0.3,
      L2: 0.29,
      sideSign,
      bendSign: -1, // Elbows bend forward (-X rotation)
      poleHint: new THREE.Vector3(sideSign * 0.45, -0.15, -0.85),
    };
  }

  buildArm(1, 'leftUpperArm', 'leftForearm', 'leftHand', 'leftHand', 'left');
  buildArm(-1, 'rightUpperArm', 'rightForearm', 'rightHand', 'rightHand', 'right');

  // Helper to build a leg
  function buildLeg(sideSign, thighKey, shinKey, footKey, effectorKey) {
    const thigh = new THREE.Group();
    thigh.position.set(sideSign * 0.105, -0.05, 0);
    thigh.add(makeMesh(new THREE.SphereGeometry(0.068, 16, 16), jointMat, 0));
    thigh.add(makeMesh(new THREE.CapsuleGeometry(0.064, 0.3, 10, 18), bodyMat, -0.22));

    const shin = new THREE.Group();
    shin.position.set(0, -0.44, 0);
    shin.add(makeMesh(new THREE.SphereGeometry(0.054, 14, 14), jointMat, 0));
    shin.add(makeMesh(new THREE.CapsuleGeometry(0.05, 0.31, 10, 18), bodyMat, -0.22));

    const footGroup = new THREE.Group();
    footGroup.position.set(0, -0.44, 0);
    const footMesh = makeMesh(new THREE.BoxGeometry(0.095, 0.06, 0.21), jointMat, 0);
    footMesh.position.z = 0.05;
    footGroup.add(footMesh);
    shin.add(footGroup);

    thigh.add(shin);
    hips.add(thigh);
    joints[thighKey] = thigh;
    joints[shinKey] = shin;
    joints[footKey] = footGroup;
    effectors[effectorKey] = {
      parent: hips,
      upper: thigh,
      fore: shin,
      tip: footGroup,
      L1: 0.44,
      L2: 0.44,
      sideSign,
      bendSign: 1, // Knees bend backward (+X rotation)
      poleHint: new THREE.Vector3(sideSign * 0.12, 0.08, 0.96),
    };
  }

  buildLeg(1, 'leftThigh', 'leftShin', 'leftFoot', 'leftFoot');
  buildLeg(-1, 'rightThigh', 'rightShin', 'rightFoot', 'rightFoot');

  // Tag every mesh with its closest joint (leaf-first so hands/feet get their own jointName instead of forearm/shin!)
  const jointTagOrder = [
    'head',
    'leftHand',
    'rightHand',
    'leftForearm',
    'rightForearm',
    'leftUpperArm',
    'rightUpperArm',
    'leftFoot',
    'rightFoot',
    'leftShin',
    'rightShin',
    'leftThigh',
    'rightThigh',
    'spine',
    'hips',
  ];
  for (const jName of jointTagOrder) {
    const jGroup = joints[jName];
    if (!jGroup) continue;
    jGroup.userData.jointName = jName;
    jGroup.traverse((child) => {
      if (child.isMesh && !child.userData.jointName) {
        child.userData.jointName = jName;
      }
    });
  }

  const updateHierarchyWorld = () => {
    if (root.parent) root.parent.updateWorldMatrix(true, false);
    root.updateMatrixWorld(true);
  };

  const controller = {
    root,
    joints,
    effectors,
    bodyMat,
    hasFingers: withFingers,
    handGestures,
    currentPose: 'stand',
    setHandGesture(side, gestureKey) {
      if (side !== 'left' && side !== 'right') return;
      const g = HAND_GESTURES[gestureKey] || HAND_GESTURES.relax;
      handGestures[side] = HAND_GESTURES[gestureKey] ? gestureKey : 'relax';
      customFingerCurls[side] = null;
      if (withFingers) {
        applyFingerCurlsInternal(side, g.curls);
      }
    },
    setFingerCurls(side, curls) {
      if (side !== 'left' && side !== 'right') return;
      customFingerCurls[side] = curls ? { ...curls } : null;
      if (withFingers && curls) {
        applyFingerCurlsInternal(side, curls);
      }
    },
    mirrorPose(mode = 'swap') {
      const pairs = [
        ['leftUpperArm', 'rightUpperArm'],
        ['leftForearm', 'rightForearm'],
        ['leftHand', 'rightHand'],
        ['leftThigh', 'rightThigh'],
        ['leftShin', 'rightShin'],
      ];
      const flip = (rot) => [rot[0], -rot[1], -rot[2]];
      for (const [lKey, rKey] of pairs) {
        const lDeg = this.getJointDegrees(lKey);
        const rDeg = this.getJointDegrees(rKey);
        if (mode === 'leftToRight') {
          this.setJointDegrees(rKey, ...flip(lDeg));
        } else if (mode === 'rightToLeft') {
          this.setJointDegrees(lKey, ...flip(rDeg));
        } else {
          this.setJointDegrees(lKey, ...flip(rDeg));
          this.setJointDegrees(rKey, ...flip(lDeg));
        }
      }
      if (mode === 'swap') {
        for (const cKey of ['hips', 'spine', 'head']) {
          const d = this.getJointDegrees(cKey);
          this.setJointDegrees(cKey, d[0], -d[1], -d[2]);
        }
        const prevL = handGestures.left;
        this.setHandGesture('left', handGestures.right);
        this.setHandGesture('right', prevL);
      } else if (mode === 'leftToRight') {
        this.setHandGesture('right', handGestures.left);
      } else if (mode === 'rightToLeft') {
        this.setHandGesture('left', handGestures.right);
      }
      this.currentPose = 'custom';
    },
    lookAtWorldPoint(worldTarget) {
      if (!worldTarget) return false;
      updateHierarchyWorld();
      const headWorld = head.getWorldPosition(new THREE.Vector3());
      const localTarget = spine.worldToLocal(worldTarget.clone());
      const localHead = head.position;
      const v = localTarget.sub(localHead);
      if (v.lengthSq() < 1e-6) return false;
      const yaw = Math.atan2(v.x, v.z);
      const horiz = Math.hypot(v.x, v.z);
      const pitch = -Math.atan2(v.y - 0.16, Math.max(0.05, horiz));
      const clampedYaw = Math.max(-115 * DEG, Math.min(115 * DEG, yaw));
      if (Math.abs(clampedYaw) > 65 * DEG) {
        const excess = clampedYaw - Math.sign(clampedYaw) * 65 * DEG;
        spine.rotation.y = Math.max(-55 * DEG, Math.min(55 * DEG, spine.rotation.y + excess * 0.7));
        head.rotation.y = Math.sign(clampedYaw) * 65 * DEG;
      } else {
        head.rotation.y = clampedYaw;
      }
      head.rotation.x = Math.max(-45 * DEG, Math.min(45 * DEG, pitch));
      head.rotation.z = 0;
      this.currentPose = 'custom';
      return Boolean(headWorld);
    },
    getEndEffectorWorldPos(limbKey, out = new THREE.Vector3()) {
      const ef = effectors[limbKey];
      if (!ef) return out;
      updateHierarchyWorld();
      return ef.tip.getWorldPosition(out);
    },
    /**
     * Direct puppet-style drag for ANY of the 15 joints (elbows, knees, hips, spine, shoulders, tips).
     * Dragging an elbow aims the upper arm; dragging a knee aims the thigh; dragging hips moves pelvis!
     */
    solveJointDrag(jointName, targetWorldPos) {
      if (!targetWorldPos) return false;
      if (effectors[jointName]) {
        return this.solveLimbIK(jointName, targetWorldPos);
      }
      updateHierarchyWorld();

      const aimBoneDownToward = (boneGroup, worldTarget) => {
        if (!boneGroup || !boneGroup.parent) return false;
        const localTarget = boneGroup.parent.worldToLocal(worldTarget.clone());
        const dir = localTarget.sub(boneGroup.position);
        if (dir.lengthSq() < 1e-6) return false;
        dir.normalize();
        const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir);
        boneGroup.quaternion.copy(q);
        this.currentPose = 'custom';
        return true;
      };

      if (jointName === 'hips') {
        if (!hips.parent) return false;
        const localTarget = hips.parent.worldToLocal(targetWorldPos.clone());
        hips.position.set(
          Math.max(-3, Math.min(3, localTarget.x)),
          Math.max(0.2, Math.min(2.2, localTarget.y)),
          Math.max(-3, Math.min(3, localTarget.z))
        );
        this.currentPose = 'custom';
        return true;
      }
      if (jointName === 'spine') {
        const localTarget = hips.worldToLocal(targetWorldPos.clone());
        const v = localTarget.sub(spine.position);
        const ySafe = Math.max(0.08, v.y);
        spine.rotation.x = Math.max(-65 * DEG, Math.min(80 * DEG, Math.atan2(v.z, ySafe)));
        spine.rotation.z = Math.max(-45 * DEG, Math.min(45 * DEG, -Math.atan2(v.x, ySafe)));
        this.currentPose = 'custom';
        return true;
      }
      if (jointName === 'leftForearm') return aimBoneDownToward(joints.leftUpperArm, targetWorldPos);
      if (jointName === 'rightForearm') return aimBoneDownToward(joints.rightUpperArm, targetWorldPos);
      if (jointName === 'leftShin') return aimBoneDownToward(joints.leftThigh, targetWorldPos);
      if (jointName === 'rightShin') return aimBoneDownToward(joints.rightThigh, targetWorldPos);
      if (jointName === 'leftUpperArm' || jointName === 'rightUpperArm') {
        // Pulling a shoulder smoothly twists & leans the chest toward the drag target
        const localTarget = hips.worldToLocal(targetWorldPos.clone());
        const sideSign = jointName === 'leftUpperArm' ? 1 : -1;
        const yaw = Math.max(-65 * DEG, Math.min(65 * DEG, -sideSign * Math.atan2(localTarget.z, Math.max(0.15, Math.abs(localTarget.x)))));
        const roll = Math.max(-40 * DEG, Math.min(40 * DEG, -sideSign * (localTarget.y - 0.49) * 1.4));
        spine.rotation.y = yaw;
        spine.rotation.z = roll;
        this.currentPose = 'custom';
        return true;
      }
      if (jointName === 'leftThigh' || jointName === 'rightThigh') {
        const localTarget = hips.parent.worldToLocal(targetWorldPos.clone());
        hips.position.y = Math.max(0.2, Math.min(2.2, localTarget.y + 0.05));
        this.currentPose = 'custom';
        return true;
      }
      return false;
    },
    /**
     * Exact 2-bone analytical IK solver: moves shoulder/elbow or thigh/knee so the hand/foot
     * reaches `targetWorldPos` naturally while keeping joint angles clean for keyframes & undo.
     */
    solveLimbIK(limbKey, targetWorldPos) {
      const ef = effectors[limbKey];
      if (!ef) return false;

      // Head / Upper-body IK drag: pulling the head orb smoothly bends spine + head toward target
      if (ef.type === 'head') {
        updateHierarchyWorld();
        const localTarget = ef.parent.worldToLocal(targetWorldPos.clone());
        const v = localTarget.sub(ef.spine.position);
        const ySafe = Math.max(0.08, v.y);
        const pitch = Math.max(-65 * DEG, Math.min(80 * DEG, Math.atan2(v.z, ySafe)));
        const roll = Math.max(-45 * DEG, Math.min(45 * DEG, -Math.atan2(v.x, ySafe)));
        ef.spine.rotation.x = pitch * 0.65;
        ef.spine.rotation.z = roll * 0.6;
        ef.head.rotation.x = pitch * 0.35;
        ef.head.rotation.z = roll * 0.4;
        this.currentPose = 'custom';
        return true;
      }

      const { parent, upper, fore, L1, L2, bendSign, poleHint } = ef;

      updateHierarchyWorld();
      const localTarget = parent.worldToLocal(targetWorldPos.clone());
      const start = upper.position;
      const toTarget = localTarget.clone().sub(start);
      const rawDist = toTarget.length();
      if (rawDist < 1e-5) return false;

      const minDist = Math.abs(L1 - L2) + 0.02;
      const maxDist = L1 + L2 - 0.002;
      const d = Math.max(minDist, Math.min(maxDist, rawDist));
      const dirV = toTarget.clone().divideScalar(rawDist);

      // Law of cosines for shoulder/hip angle A and elbow/knee bend angle
      const cosA = Math.max(-1, Math.min(1, (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d)));
      const angleA = Math.acos(cosA);
      const cosB = Math.max(-1, Math.min(1, (L1 * L1 + L2 * L2 - d * d) / (2 * L1 * L2)));
      const bendAngle = Math.max(0, Math.min(2.65, Math.PI - Math.acos(cosB)));

      // Project anatomical pole hint perpendicular to shoulder->target direction
      let bendDir = poleHint.clone().addScaledVector(dirV, -poleHint.dot(dirV));
      if (bendDir.lengthSq() < 1e-5) {
        const fallback = Math.abs(dirV.x) < 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
        bendDir = fallback.addScaledVector(dirV, -fallback.dot(dirV));
      }
      bendDir.normalize();

      // Upper limb direction (bone points along local -Y)
      const dirUpper = dirV
        .clone()
        .multiplyScalar(Math.cos(angleA))
        .addScaledVector(bendDir, Math.sin(angleA))
        .normalize();

      const yAxis = dirUpper.clone().negate();

      // Forearm bends toward local +Z if bendSign === -1 (arm), or local -Z if bendSign === +1 (leg)
      let toTargetPerp = dirV.clone().addScaledVector(dirUpper, -dirV.dot(dirUpper));
      if (toTargetPerp.lengthSq() < 1e-6) {
        toTargetPerp = bendDir.clone().negate();
      } else {
        toTargetPerp.normalize();
      }

      const zAxis = bendSign < 0 ? toTargetPerp.clone() : toTargetPerp.clone().negate();
      const xAxis = new THREE.Vector3().crossVectors(yAxis, zAxis).normalize();
      zAxis.crossVectors(xAxis, yAxis).normalize();

      const rotMat = new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis);
      upper.quaternion.setFromRotationMatrix(rotMat);
      fore.rotation.set(bendSign * bendAngle, 0, 0);
      this.currentPose = 'custom';
      return true;
    },
    applyPose(poseKey) {
      const preset = MANNEQUIN_POSES[poseKey] || MANNEQUIN_POSES.stand;
      this.currentPose = poseKey;
      hips.position.set(0, preset.hipsY ?? 0.96, 0);
      for (const [jName, rotDeg] of Object.entries(preset.joints)) {
        const j = joints[jName];
        if (j) {
          j.rotation.set(rotDeg[0] * DEG, rotDeg[1] * DEG, rotDeg[2] * DEG);
        }
      }
      if (!preset.joints.leftHand && joints.leftHand) joints.leftHand.rotation.set(0, 0, 0);
      if (!preset.joints.rightHand && joints.rightHand) joints.rightHand.rotation.set(0, 0, 0);
      if (!preset.joints.leftFoot && joints.leftFoot) joints.leftFoot.rotation.set(0, 0, 0);
      if (!preset.joints.rightFoot && joints.rightFoot) joints.rightFoot.rotation.set(0, 0, 0);
    },
    getJointDegrees(jName) {
      const j = joints[jName];
      if (!j) return [0, 0, 0];
      return [
        Math.round(j.rotation.x / DEG),
        Math.round(j.rotation.y / DEG),
        Math.round(j.rotation.z / DEG),
      ];
    },
    setJointDegrees(jName, x, y, z) {
      const j = joints[jName];
      if (!j) return;
      j.rotation.set(x * DEG, y * DEG, z * DEG);
    },
    serializePose() {
      const data = {
        hipsY: hips.position.y,
        hipsPos: [hips.position.x, hips.position.y, hips.position.z],
        joints: {},
        handGestures: { ...handGestures },
      };
      if (customFingerCurls.left || customFingerCurls.right) {
        data.fingerCurls = {
          left: customFingerCurls.left ? { ...customFingerCurls.left } : null,
          right: customFingerCurls.right ? { ...customFingerCurls.right } : null,
        };
      }
      for (const [jName, j] of Object.entries(joints)) {
        data.joints[jName] = [j.rotation.x / DEG, j.rotation.y / DEG, j.rotation.z / DEG];
      }
      return data;
    },
    loadPoseData(data) {
      if (!data) return;
      if (Array.isArray(data.hipsPos) && data.hipsPos.length >= 3) {
        hips.position.set(data.hipsPos[0] || 0, data.hipsPos[1] ?? 0.96, data.hipsPos[2] || 0);
      } else if (typeof data.hipsY === 'number') {
        hips.position.set(0, data.hipsY, 0);
      }
      if (data.joints) {
        for (const [jName, deg] of Object.entries(data.joints)) {
          this.setJointDegrees(jName, deg[0], deg[1], deg[2]);
        }
      }
      if (data.handGestures) {
        if (data.handGestures.left) this.setHandGesture('left', data.handGestures.left);
        if (data.handGestures.right) this.setHandGesture('right', data.handGestures.right);
      }
      if (data.fingerCurls) {
        if (data.fingerCurls.left) this.setFingerCurls('left', data.fingerCurls.left);
        if (data.fingerCurls.right) this.setFingerCurls('right', data.fingerCurls.right);
      }
    },
  };

  controller.applyPose('stand');
  root.userData.primaryMaterial = bodyMat;
  return controller;
}
