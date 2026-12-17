import * as THREE from 'three';
import { store, genId } from './state.js';

/**
 * Deterministic Timeline & Keyframe Engine
 * Handles camera cuts, object/camera keyframe interpolation, and playback state.
 */

const _ea = new THREE.Euler(0, 0, 0, 'XYZ');
const _eb = new THREE.Euler(0, 0, 0, 'XYZ');
const _eOut = new THREE.Euler(0, 0, 0, 'XYZ');
const _qa = new THREE.Quaternion();
const _qb = new THREE.Quaternion();
const _qOut = new THREE.Quaternion();

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

function slerpEuler(a, b, t) {
  if (!a || !b) return b || a || [0, 0, 0];
  _ea.set(a[0] || 0, a[1] || 0, a[2] || 0, 'XYZ');
  _eb.set(b[0] || 0, b[1] || 0, b[2] || 0, 'XYZ');
  _qa.setFromEuler(_ea);
  _qb.setFromEuler(_eb);
  _qOut.slerpQuaternions(_qa, _qb, t);
  _eOut.setFromQuaternion(_qOut, 'XYZ');
  return [_eOut.x, _eOut.y, _eOut.z];
}

function slerpEulerDeg(a, b, t) {
  if (!a || !b) return b || a || [0, 0, 0];
  _ea.set((a[0] || 0) * DEG2RAD, (a[1] || 0) * DEG2RAD, (a[2] || 0) * DEG2RAD, 'XYZ');
  _eb.set((b[0] || 0) * DEG2RAD, (b[1] || 0) * DEG2RAD, (b[2] || 0) * DEG2RAD, 'XYZ');
  _qa.setFromEuler(_ea);
  _qb.setFromEuler(_eb);
  _qOut.slerpQuaternions(_qa, _qb, t);
  _eOut.setFromQuaternion(_qOut, 'XYZ');
  return [_eOut.x * RAD2DEG, _eOut.y * RAD2DEG, _eOut.z * RAD2DEG];
}

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function lerpVec3(a, b, t) {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}

function lerpPoseData(a, b, t) {
  if (!a && !b) return null;
  if (!a) return b;
  if (!b) return a;
  const joints = {};
  const keys = new Set([...Object.keys(a.joints || {}), ...Object.keys(b.joints || {})]);
  for (const k of keys) {
    const ja = a.joints?.[k] || [0, 0, 0];
    const jb = b.joints?.[k] || [0, 0, 0];
    joints[k] = slerpEulerDeg(ja, jb, t);
  }
  const hipsPosA = Array.isArray(a.hipsPos) ? a.hipsPos : [0, a.hipsY ?? 0.96, 0];
  const hipsPosB = Array.isArray(b.hipsPos) ? b.hipsPos : [0, b.hipsY ?? 0.96, 0];
  const hipsPos = lerpVec3(hipsPosA, hipsPosB, t);
  const out = {
    hipsY: hipsPos[1],
    hipsPos,
    joints,
  };
  if (a.handGestures || b.handGestures) {
    out.handGestures = t < 0.5 ? (a.handGestures || b.handGestures) : (b.handGestures || a.handGestures);
  }
  if (a.fingerCurls || b.fingerCurls) {
    const lerpCurls = (ca, cb) => {
      if (!ca && !cb) return null;
      if (!ca) return cb;
      if (!cb) return ca;
      const res = {};
      for (const fk of ['thumb', 'index', 'middle', 'ring', 'pinky']) {
        res[fk] = lerp(ca[fk] ?? 0.25, cb[fk] ?? 0.25, t);
      }
      return res;
    };
    out.fingerCurls = {
      left: lerpCurls(a.fingerCurls?.left, b.fingerCurls?.left),
      right: lerpCurls(a.fingerCurls?.right, b.fingerCurls?.right),
    };
  }
  return out;
}

function lerpVrmPoseData(a, b, t) {
  if (!a && !b) return null;
  if (!a) return b;
  if (!b) return a;
  const bones = {};
  const bKeys = new Set([...Object.keys(a.bones || {}), ...Object.keys(b.bones || {})]);
  for (const k of bKeys) {
    const ba = a.bones?.[k] || [0, 0, 0];
    const bb = b.bones?.[k] || [0, 0, 0];
    bones[k] = slerpEulerDeg(ba, bb, t);
  }
  const expressions = {};
  const eKeys = new Set([...Object.keys(a.expressions || {}), ...Object.keys(b.expressions || {})]);
  for (const k of eKeys) {
    expressions[k] = lerp(a.expressions?.[k] ?? 0, b.expressions?.[k] ?? 0, t);
  }
  return { bones, expressions };
}

/**
 * Get the active camera ID scheduled at timestamp `time` from timeline cuts.
 */
export function getCameraIdAtTime(time, alwaysFollowCuts = false) {
  const { timeline, activeCameraId, cameras } = store.state;
  if ((!alwaysFollowCuts && !timeline.useCuts) || !timeline.cuts.length) {
    return activeCameraId;
  }
  const sorted = [...timeline.cuts].sort((a, b) => a.time - b.time);
  let chosen = sorted[0].cameraId;
  for (const cut of sorted) {
    if (cut.time <= time + 1e-4) {
      chosen = cut.cameraId;
    } else {
      break;
    }
  }
  // Ensure camera still exists
  if (cameras.some((c) => c.id === chosen)) {
    return chosen;
  }
  return activeCameraId;
}

/**
 * Sample interpolated keyframe values for a given target ('camera' | 'object') and targetId at time `t`.
 * Returns null if no keyframes exist for this target.
 */
export function sampleTargetKeyframes(targetType, targetId, time) {
  const kfs = store.state.timeline.keyframes
    .filter((k) => k.targetType === targetType && k.targetId === targetId)
    .sort((a, b) => a.time - b.time);

  if (kfs.length === 0) return null;
  if (time <= kfs[0].time) return kfs[0];
  if (time >= kfs[kfs.length - 1].time) return kfs[kfs.length - 1];

  let prev = kfs[0];
  let next = kfs[kfs.length - 1];
  for (let i = 0; i < kfs.length - 1; i++) {
    if (time >= kfs[i].time && time <= kfs[i + 1].time) {
      prev = kfs[i];
      next = kfs[i + 1];
      break;
    }
  }

  const span = Math.max(1e-5, next.time - prev.time);
  const alpha = easeInOutCubic((time - prev.time) / span);

  if (targetType === 'camera') {
    return {
      position: lerpVec3(prev.position, next.position, alpha),
      target: lerpVec3(prev.target, next.target, alpha),
      fov: lerp(prev.fov, next.fov, alpha),
      roll: lerp(prev.roll ?? 0, next.roll ?? 0, alpha),
    };
  }
  return {
    position: lerpVec3(prev.position, next.position, alpha),
    rotation: slerpEuler(prev.rotation, next.rotation, alpha),
    scale: lerpVec3(prev.scale, next.scale, alpha),
    poseData: lerpPoseData(prev.poseData, next.poseData, alpha),
    vrmPoseData: lerpVrmPoseData(prev.vrmPoseData, next.vrmPoseData, alpha),
  };
}

/**
 * Evaluate procedural camera motion offset at `time` relative to base camera pose.
 */
export function evaluateCameraPose(camMeta, time, useKeyframes = true) {
  const kf = useKeyframes ? sampleTargetKeyframes('camera', camMeta.id, time) : null;
  const basePos = kf ? [...kf.position] : [...camMeta.position];
  const baseTarget = kf ? [...kf.target] : [...camMeta.target];
  const fov = kf ? kf.fov : camMeta.fov;
  let roll = kf ? kf.roll : (camMeta.roll || 0);

  const motion = camMeta.motion || 'none';
  const speed = camMeta.motionSpeed ?? 0.4;
  const amp = camMeta.motionAmp ?? 1.0;

  if (motion === 'none') {
    return { position: basePos, target: baseTarget, fov, roll };
  }

  const dx = basePos[0] - baseTarget[0];
  const dy = basePos[1] - baseTarget[1];
  const dz = basePos[2] - baseTarget[2];
  const radius = Math.hypot(dx, dz) || 0.001;
  const startAngle = Math.atan2(dx, dz);

  if (motion === 'orbit') {
    const angle = startAngle + time * speed * 1.15 * amp;
    return {
      position: [
        baseTarget[0] + Math.sin(angle) * radius,
        basePos[1],
        baseTarget[2] + Math.cos(angle) * radius,
      ],
      target: baseTarget,
      fov,
      roll,
    };
  }

  if (motion === 'dolly-in' || motion === 'dolly-out') {
    const dir = motion === 'dolly-in' ? -1 : 1;
    const dist = Math.hypot(dx, dy, dz) || 1;
    const shift = dir * Math.min(dist * 0.55, time * speed * 0.65 * amp);
    const factor = Math.max(0.25, (dist + shift) / dist);
    return {
      position: [
        baseTarget[0] + dx * factor,
        baseTarget[1] + dy * factor,
        baseTarget[2] + dz * factor,
      ],
      target: baseTarget,
      fov,
      roll,
    };
  }

  if (motion === 'pan') {
    const panOffset = Math.sin(time * speed * 1.2) * 0.9 * amp;
    return {
      position: basePos,
      target: [baseTarget[0] + panOffset, baseTarget[1], baseTarget[2]],
      fov,
      roll,
    };
  }

  if (motion === 'crane') {
    const lift = Math.sin(time * speed * 0.95) * 0.75 * amp;
    return {
      position: [basePos[0], Math.max(0.25, basePos[1] + lift), basePos[2]],
      target: baseTarget,
      fov,
      roll,
    };
  }

  if (motion === 'handheld') {
    const t = time * (1.2 + speed * 2.0);
    const jx = (Math.sin(t * 1.7) * 0.04 + Math.cos(t * 3.1) * 0.02) * amp;
    const jy = (Math.cos(t * 1.3) * 0.035 + Math.sin(t * 2.7) * 0.015) * amp;
    const jz = Math.sin(t * 0.9) * 0.02 * amp;
    roll += Math.sin(t * 1.1) * 1.1 * amp;
    return {
      position: [basePos[0] + jx, basePos[1] + jy, basePos[2] + jz],
      target: [baseTarget[0] + jx * 0.4, baseTarget[1] + jy * 0.4, baseTarget[2]],
      fov,
      roll,
    };
  }

  return { position: basePos, target: baseTarget, fov, roll };
}

/**
 * Add or update a camera cut at `time`.
 */
export function addCameraCut(time, cameraId) {
  const t = Math.max(0, Math.min(store.state.timeline.duration, Number(time.toFixed(2))));
  const cuts = store.state.timeline.cuts;
  const existing = cuts.find((c) => Math.abs(c.time - t) < 0.08);
  if (existing) {
    existing.cameraId = cameraId;
  } else {
    cuts.push({ id: genId('cut'), time: t, cameraId });
    cuts.sort((a, b) => a.time - b.time);
  }
  store.emit('timeline:changed');
}

export function removeCameraCut(cutId) {
  store.state.timeline.cuts = store.state.timeline.cuts.filter((c) => c.id !== cutId);
  store.emit('timeline:changed');
}

/**
 * Add or update a keyframe for a specific object (including character joint poses & VRM bones/expressions).
 */
export function addKeyframeForObject(objId) {
  const { timeline } = store.state;
  const t = Math.max(0, Math.min(timeline.duration, Number(timeline.currentTime.toFixed(2))));
  const objMeta = store.state.objects.find((o) => o.id === objId);
  const rt = objMeta ? store.runtime.objects.get(objMeta.id) : null;
  if (!objMeta || !rt) return false;
  const m = rt.mesh;
  const payload = {
    id: genId('kf'),
    time: t,
    targetType: 'object',
    targetId: objMeta.id,
    position: [m.position.x, m.position.y, m.position.z],
    rotation: [m.rotation.x, m.rotation.y, m.rotation.z],
    scale: [m.scale.x, m.scale.y, m.scale.z],
  };
  if (rt.mannequin) {
    payload.poseData = rt.mannequin.serializePose();
    payload.poseLabel = objMeta.pose || 'custom';
  }
  if (rt.vrmController) {
    payload.vrmPoseData = rt.vrmController.serializePose();
    payload.poseLabel = objMeta.pose || 'custom';
  }
  upsertKeyframe(payload);
  return true;
}

/**
 * Always record a camera keyframe for the currently active camera at `currentTime`.
 */
export function addKeyframeForActiveCamera() {
  const { timeline } = store.state;
  const cam = store.getActiveCamera();
  if (!cam) return false;
  const t = Math.max(0, Math.min(timeline.duration, Number(timeline.currentTime.toFixed(2))));
  upsertKeyframe({
    id: genId('kf'),
    time: t,
    targetType: 'camera',
    targetId: cam.id,
    position: [...cam.position],
    target: [...cam.target],
    fov: cam.fov,
    roll: cam.roll || 0,
  });
  return true;
}

/**
 * Add or update a keyframe for the currently selected camera or object at `currentTime`.
 */
export function addKeyframeForSelection() {
  const { selection, timeline } = store.state;
  const t = Math.max(0, Math.min(timeline.duration, Number(timeline.currentTime.toFixed(2))));

  if (selection.type === 'camera') {
    const cam = store.getSelectedCameraMeta();
    if (!cam) return false;
    const payload = {
      id: genId('kf'),
      time: t,
      targetType: 'camera',
      targetId: cam.id,
      position: [...cam.position],
      target: [...cam.target],
      fov: cam.fov,
      roll: cam.roll || 0,
    };
    upsertKeyframe(payload);
    return true;
  }

  if (selection.type === 'object' || selection.type === 'joint' || selection.type === 'ik') {
    const objMeta = store.getSelectedObjectMeta();
    if (!objMeta) return false;
    return addKeyframeForObject(objMeta.id);
  }

  // Fallback: keyframe active camera
  const cam = store.getActiveCamera();
  if (cam) {
    upsertKeyframe({
      id: genId('kf'),
      time: t,
      targetType: 'camera',
      targetId: cam.id,
      position: [...cam.position],
      target: [...cam.target],
      fov: cam.fov,
      roll: cam.roll || 0,
    });
    return true;
  }
  return false;
}

function upsertKeyframe(payload) {
  const kfs = store.state.timeline.keyframes;
  const idx = kfs.findIndex(
    (k) =>
      k.targetType === payload.targetType &&
      k.targetId === payload.targetId &&
      Math.abs(k.time - payload.time) < 0.08
  );
  if (idx >= 0) {
    const prevColor = kfs[idx].color;
    kfs[idx] = { ...payload, id: kfs[idx].id, color: payload.color || prevColor || store.getEntityColor(payload.targetType, payload.targetId) };
  } else {
    payload.color = payload.color || store.getEntityColor(payload.targetType, payload.targetId);
    kfs.push(payload);
  }
  kfs.sort((a, b) => a.time - b.time);
  store.emit('timeline:changed');
}

export function setKeyframeColor(kfId, colorHex) {
  const kf = store.state.timeline.keyframes.find((k) => k.id === kfId);
  if (!kf) return;
  kf.color = colorHex;
  store.emit('timeline:changed');
}

export function pasteKeyframeAtTime(copiedKf, targetTime) {
  if (!copiedKf) return null;
  const dur = Math.max(0.1, store.state.timeline.duration);
  const t = Math.max(0, Math.min(dur, Number((targetTime ?? store.state.timeline.currentTime).toFixed(2))));
  const payload = structuredClone(copiedKf);
  payload.id = genId('kf');
  payload.time = t;
  upsertKeyframe(payload);
  return payload;
}

export function cloneKeyframe(kfId) {
  const orig = store.state.timeline.keyframes.find((k) => k.id === kfId);
  if (!orig) return null;
  const copy = structuredClone(orig);
  copy.id = genId('kf');
  store.state.timeline.keyframes.push(copy);
  return copy;
}

export function removeKeyframe(kfId) {
  store.state.timeline.keyframes = store.state.timeline.keyframes.filter((k) => k.id !== kfId);
  store.emit('timeline:changed');
}

export function moveKeyframe(kfId, newTime, emit = true) {
  const kf = store.state.timeline.keyframes.find((k) => k.id === kfId);
  if (!kf) return;
  const dur = Math.max(0.1, store.state.timeline.duration);
  kf.time = Math.max(0, Math.min(dur, Number(newTime.toFixed(2))));
  store.state.timeline.keyframes.sort((a, b) => a.time - b.time);
  if (emit) store.emit('timeline:changed');
}

export function moveCameraCut(cutId, newTime, emit = true) {
  const cut = store.state.timeline.cuts.find((c) => c.id === cutId);
  if (!cut) return;
  const dur = Math.max(0.1, store.state.timeline.duration);
  cut.time = Math.max(0.05, Math.min(dur - 0.05, Number(newTime.toFixed(2))));
  store.state.timeline.cuts.sort((a, b) => a.time - b.time);
  if (emit) store.emit('timeline:changed');
}
