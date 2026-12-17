import * as THREE from 'three';
import { solveMannequinPoseFromLandmarks, smoothActionFrames } from './poseRetargeter.js';

/**
 * Local Browser 3D Pose & Short-Video Motion Capture via Google MediaPipe Pose Landmarker.
 * Runs 100% client-side (free, zero API keys, releases memory after capture).
 *
 * MediaPipe Pose World Landmark indices:
 *   0: nose, 7: left_ear, 8: right_ear,
 *   11: left_shoulder, 12: right_shoulder,
 *   13: left_elbow, 14: right_elbow,
 *   15: left_wrist, 16: right_wrist,
 *   23: left_hip, 24: right_hip,
 *   25: left_knee, 26: right_knee,
 *   27: left_ankle, 28: right_ankle
 */

const MEDIAPIPE_VISION_CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const POSE_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';

let _visionMod = null;

async function createPoseLandmarker(runningMode = 'IMAGE', numPoses = 1) {
  try {
    if (!_visionMod) {
      _visionMod = await import(`${MEDIAPIPE_VISION_CDN}/vision_bundle.mjs`);
    }
    const { FilesetResolver, PoseLandmarker } = _visionMod;
    const vision = await FilesetResolver.forVisionTasks(`${MEDIAPIPE_VISION_CDN}/wasm`);
    const n = Math.max(1, Math.min(3, Math.floor(Number(numPoses) || 1)));
    return await PoseLandmarker.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath: POSE_MODEL_URL,
        delegate: 'GPU',
      },
      runningMode,
      numPoses: n,
      minPoseDetectionConfidence: 0.38,
      minPosePresenceConfidence: 0.38,
      minTrackingConfidence: 0.38,
    }).catch(() =>
      PoseLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: POSE_MODEL_URL,
          delegate: 'CPU',
        },
        runningMode,
        numPoses: n,
      })
    );
  } catch (err) {
    const offlineHint = !navigator.onLine
      ? '目前處於離線狀態，圖片／短片抓動作需要連線載入 MediaPipe 姿勢模型。'
      : '無法連線載入 MediaPipe 姿勢模型（CDN 連線逾時或被阻擋），請檢查網路連線後再試。';
    throw new Error(`${offlineHint}（${err?.message || err}）`);
  }
}

/**
 * Compute 2D screen hip center and apparent height from MediaPipe normalized image landmarks (0..1)
 * for sorting people left-to-right, tracking across frames, and estimating relative 3D X/Z spacing.
 */
function extractScreenMetrics(normLms) {
  if (!Array.isArray(normLms) || normLms.length < 29) {
    return { cx: 0.5, cy: 0.5, appH: 0.5 };
  }
  const lh = normLms[23];
  const rh = normLms[24];
  const cx = (lh.x + rh.x) * 0.5;
  const cy = (lh.y + rh.y) * 0.5;
  let minY = 1;
  let maxY = 0;
  for (const idx of [0, 11, 12, 23, 24, 27, 28]) {
    const p = normLms[idx];
    if (p && Number.isFinite(p.y)) {
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
  }
  const appH = Math.max(0.15, maxY - minY);
  return { cx, cy, appH };
}

/**
 * Convert MediaPipe 3D worldLandmarks (Y-down, +Z away from camera)
 * into our Three.js mannequin coordinate space (Y-up, +Z facing forward, +X = character's left).
 */
function mpWorldToMannequinLandmarks(worldLms) {
  if (!Array.isArray(worldLms) || worldLms.length < 29) return null;
  // Flip Y (down->up) and Z (away->toward camera) so a person facing the camera faces +Z!
  const pt = (idx) => {
    const p = worldLms[idx];
    return new THREE.Vector3(p.x, -p.y, -p.z);
  };

  const leftShoulder = pt(11);
  const rightShoulder = pt(12);
  const leftElbow = pt(13);
  const rightElbow = pt(14);
  const leftWrist = pt(15);
  const rightWrist = pt(16);
  const leftHip = pt(23);
  const rightHip = pt(24);
  const leftKnee = pt(25);
  const rightKnee = pt(26);
  const leftAnkle = pt(27);
  const rightAnkle = pt(28);
  const nose = pt(0);
  const leftEar = pt(7);
  const rightEar = pt(8);

  const hips = leftHip.clone().add(rightHip).multiplyScalar(0.5);
  const neck = leftShoulder.clone().add(rightShoulder).multiplyScalar(0.5);
  const spine = hips.clone().lerp(neck, 0.45);
  const earMid = leftEar.clone().add(rightEar).multiplyScalar(0.5);
  const head = earMid.clone().add(new THREE.Vector3(0, 0.06, 0));
  const headForward = nose.clone().sub(earMid);

  return {
    hips,
    spine,
    neck,
    head,
    headForward,
    leftShoulder,
    leftElbow,
    leftWrist,
    rightShoulder,
    rightElbow,
    rightWrist,
    leftHip,
    leftKnee,
    leftAnkle,
    rightHip,
    rightKnee,
    rightAnkle,
  };
}

/**
 * Capture a single static 3D pose from a reference image file (PNG/JPG/WebP).
 */
export async function capturePoseFromImageFile(file) {
  const url = URL.createObjectURL(file);
  let landmarker = null;
  try {
    const img = await new Promise((resolve, reject) => {
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = () => reject(new Error('圖片載入失敗'));
      im.src = url;
    });
    landmarker = await createPoseLandmarker('IMAGE');
    const result = landmarker.detect(img);
    const wlm = result?.worldLandmarks?.[0];
    if (!wlm) {
      throw new Error('圖片中偵測不到清楚的人體骨架（建議使用正面或 45° 全身／半身單人照片）');
    }
    const lm = mpWorldToMannequinLandmarks(wlm);
    const poseData = solveMannequinPoseFromLandmarks(lm);
    const baseName = file.name.replace(/\.[^.]+$/, '').trim() || '圖片姿勢';
    return {
      label: `📷 ${baseName}`,
      en: `Captured pose from image: ${baseName}`,
      zh: `圖片擷取姿勢：${baseName}`,
      hipsY: poseData.hipsY,
      joints: poseData.joints,
      poseData,
    };
  } finally {
    URL.revokeObjectURL(url);
    try {
      landmarker?.close();
    } catch {
      // ignore
    }
  }
}

/**
 * Capture a continuous 3D dynamic action from a short video file (2-10s .mp4/.mov/.webm).
 * Calls optional onProgress(pct) during frame scanning.
 */
export async function captureActionFromVideoFile(file, opts = {}) {
  const maxSeconds = opts.maxSeconds || 10;
  const sampleFps = opts.fps || 10;
  const onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : null;
  const url = URL.createObjectURL(file);
  let landmarker = null;

  try {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.src = url;

    await new Promise((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error('無法解碼影片檔案（建議使用 MP4 / WebM）'));
    });

    const rawDur = Number(video.duration) || 2.0;
    const duration = Math.max(0.4, Math.min(maxSeconds, Number(rawDur.toFixed(2))));
    const frameCount = Math.max(4, Math.min(90, Math.round(duration * sampleFps) + 1));

    const canvas = document.createElement('canvas');
    const maxW = 512;
    const scale = video.videoWidth > maxW ? maxW / video.videoWidth : 1;
    canvas.width = Math.max(64, Math.round((video.videoWidth || 360) * scale));
    canvas.height = Math.max(64, Math.round((video.videoHeight || 640) * scale));
    const ctx = canvas.getContext('2d');

    landmarker = await createPoseLandmarker('IMAGE');

    const frames = [];
    let refLegLen = null;

    for (let i = 0; i < frameCount; i++) {
      const t = i === frameCount - 1 ? Math.max(0, duration - 0.02) : (i / (frameCount - 1)) * duration;
      await new Promise((resolve) => {
        const onSeeked = () => {
          video.removeEventListener('seeked', onSeeked);
          resolve();
        };
        video.addEventListener('seeked', onSeeked);
        video.currentTime = t;
      });

      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const result = landmarker.detect(canvas);
      const wlm = result?.worldLandmarks?.[0];
      if (wlm) {
        const lm = mpWorldToMannequinLandmarks(wlm);
        if (!refLegLen) {
          const lLeg = lm.leftHip.distanceTo(lm.leftKnee) + lm.leftKnee.distanceTo(lm.leftAnkle);
          const rLeg = lm.rightHip.distanceTo(lm.rightKnee) + lm.rightKnee.distanceTo(lm.rightAnkle);
          refLegLen = Math.max(0.2, (lLeg + rLeg) * 0.5);
        }
        const poseData = solveMannequinPoseFromLandmarks(lm, { refLegLen });
        frames.push({
          t: Number(((i / (frameCount - 1)) * duration).toFixed(3)),
          poseData,
        });
      }
      if (onProgress) onProgress(Math.round(((i + 1) / frameCount) * 100));
    }

    if (frames.length < 2) {
      throw new Error('影片中偵測不到足夠的人體骨架畫面（請確認人物清楚入鏡且無嚴重遮擋）');
    }

    // Smooth out single-camera jitter cleanly
    const smoothed = smoothActionFrames(frames, 2);
    const baseName = file.name.replace(/\.[^.]+$/, '').trim() || '影片動作';
    return {
      label: `🎬 ${baseName}`,
      en: `Video mocap action: ${baseName}`,
      zh: `影片擷取動作：${baseName}`,
      duration,
      frames: smoothed,
    };
  } finally {
    URL.revokeObjectURL(url);
    try {
      landmarker?.close();
    } catch {
      // ignore
    }
  }
}

/**
 * Capture 2 or 3 people's 3D poses & relative positions from a single reference image.
 */
export async function captureMultiPosesFromImageFile(file, numPoses = 2) {
  const targetCount = Math.max(2, Math.min(3, Math.floor(Number(numPoses) || 2)));
  const url = URL.createObjectURL(file);
  let landmarker = null;
  try {
    const img = await new Promise((resolve, reject) => {
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = () => reject(new Error('圖片載入失敗'));
      im.src = url;
    });
    const aspect = (img.naturalWidth || 16) / Math.max(1, img.naturalHeight || 9);
    landmarker = await createPoseLandmarker('IMAGE', targetCount);
    const result = landmarker.detect(img);
    const wList = result?.worldLandmarks || [];
    const nList = result?.landmarks || [];
    if (!wList.length) {
      throw new Error('圖片中偵測不到人體骨架（建議人物清楚入鏡、勿嚴重遮擋）');
    }

    const detected = wList.map((wlm, idx) => {
      const metrics = extractScreenMetrics(nList[idx]);
      const lm = mpWorldToMannequinLandmarks(wlm);
      const poseData = solveMannequinPoseFromLandmarks(lm);
      return { metrics, poseData };
    });

    // Sort left-to-right so Role 1 = leftmost, Role 2 = middle/right
    detected.sort((a, b) => a.metrics.cx - b.metrics.cx);

    const anchor = detected[0].metrics;
    const metersPerNormY = 1.7 / Math.max(0.2, anchor.appH);
    const actors = detected.map((d, i) => {
      const dxMeters = (d.metrics.cx - anchor.cx) * aspect * metersPerNormY;
      // Apparent height ratio estimates rough depth offset (smaller = further away -> -Z)
      const depthRatio = anchor.appH / Math.max(0.15, d.metrics.appH);
      const dzMeters = Math.max(-2.5, Math.min(2.5, (1 - depthRatio) * 1.8));
      return {
        roleName: `角色 ${i + 1}`,
        relPos: [Number(dxMeters.toFixed(3)), 0, Number(dzMeters.toFixed(3))],
        poseData: d.poseData,
      };
    });

    const baseName = file.name.replace(/\.[^.]+$/, '').trim() || '多人圖片姿勢';
    return {
      label: `📷 ${baseName}`,
      actors,
    };
  } finally {
    URL.revokeObjectURL(url);
    try {
      landmarker?.close();
    } catch {
      // ignore
    }
  }
}

/**
 * Capture 2 or 3 people's coordinated 3D motion from a short video (2-10s)
 * using nearest-neighbor screen-centroid tracking, returning a permanent Group Action object!
 */
export async function captureMultiActionFromVideoFile(file, opts = {}) {
  const targetCount = Math.max(2, Math.min(3, Math.floor(Number(opts.numPoses) || 2)));
  const maxSeconds = opts.maxSeconds || 10;
  const sampleFps = opts.fps || 10;
  const url = URL.createObjectURL(file);
  let landmarker = null;

  try {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.src = url;

    await new Promise((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error('無法解碼影片檔案（建議使用 MP4 / WebM）'));
    });

    const rawDur = Number(video.duration) || 2.0;
    const duration = Math.max(0.4, Math.min(maxSeconds, Number(rawDur.toFixed(2))));
    const frameCount = Math.max(4, Math.min(80, Math.round(duration * sampleFps) + 1));

    const canvas = document.createElement('canvas');
    const maxW = 512;
    const scale = video.videoWidth > maxW ? maxW / video.videoWidth : 1;
    canvas.width = Math.max(64, Math.round((video.videoWidth || 640) * scale));
    canvas.height = Math.max(64, Math.round((video.videoHeight || 360) * scale));
    const aspect = canvas.width / Math.max(1, canvas.height);
    const ctx = canvas.getContext('2d');

    landmarker = await createPoseLandmarker('IMAGE', targetCount);

    // Track slots initialized from first frame with >= 2 people (or max detected)
    let tracks = null; // Array of { lastCx, lastCy, refLegLen, frames: [{ t, cx, cy, appH, poseData }] }
    let anchorInit = null;

    for (let i = 0; i < frameCount; i++) {
      const tSeek = i === frameCount - 1 ? Math.max(0, duration - 0.02) : (i / (frameCount - 1)) * duration;
      const tStamp = Number(((i / (frameCount - 1)) * duration).toFixed(3));
      await new Promise((resolve) => {
        const onSeeked = () => {
          video.removeEventListener('seeked', onSeeked);
          resolve();
        };
        video.addEventListener('seeked', onSeeked);
        video.currentTime = tSeek;
      });

      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const result = landmarker.detect(canvas);
      const wList = result?.worldLandmarks || [];
      const nList = result?.landmarks || [];
      if (!wList.length) continue;

      const dets = wList.map((wlm, idx) => {
        const metrics = extractScreenMetrics(nList[idx]);
        const lm = mpWorldToMannequinLandmarks(wlm);
        return { metrics, lm };
      });

      if (!tracks) {
        if (dets.length < 2 && i < Math.floor(frameCount * 0.4)) {
          continue; // Wait briefly for 2+ people to appear
        }
        dets.sort((a, b) => a.metrics.cx - b.metrics.cx);
        anchorInit = { ...dets[0].metrics };
        tracks = dets.slice(0, targetCount).map((d) => {
          const lLeg = d.lm.leftHip.distanceTo(d.lm.leftKnee) + d.lm.leftKnee.distanceTo(d.lm.leftAnkle);
          const rLeg = d.lm.rightHip.distanceTo(d.lm.rightKnee) + d.lm.rightKnee.distanceTo(d.lm.rightAnkle);
          const refLegLen = Math.max(0.2, (lLeg + rLeg) * 0.5);
          const poseData = solveMannequinPoseFromLandmarks(d.lm, { refLegLen });
          return {
            lastCx: d.metrics.cx,
            lastCy: d.metrics.cy,
            refLegLen,
            frames: [{ t: tStamp, metrics: d.metrics, poseData }],
          };
        });
      } else {
        // Greedy nearest-neighbor matching to minimize ID swapping
        const usedDets = new Set();
        const pairs = [];
        for (let ti = 0; ti < tracks.length; ti++) {
          for (let di = 0; di < dets.length; di++) {
            const dist = Math.hypot(dets[di].metrics.cx - tracks[ti].lastCx, dets[di].metrics.cy - tracks[ti].lastCy);
            pairs.push({ ti, di, dist });
          }
        }
        pairs.sort((a, b) => a.dist - b.dist);
        const usedTracks = new Set();
        for (const p of pairs) {
          if (usedTracks.has(p.ti) || usedDets.has(p.di)) continue;
          usedTracks.add(p.ti);
          usedDets.add(p.di);
          const tr = tracks[p.ti];
          const det = dets[p.di];
          tr.lastCx = det.metrics.cx;
          tr.lastCy = det.metrics.cy;
          const poseData = solveMannequinPoseFromLandmarks(det.lm, { refLegLen: tr.refLegLen });
          tr.frames.push({ t: tStamp, metrics: det.metrics, poseData });
        }
      }
    }

    if (!tracks || tracks.length < 2) {
      throw new Error('影片中未能同時偵測到 2 位以上清楚的人物（建議雙人並排或對峙入鏡，避免嚴重重疊）');
    }

    const metersPerNormY = 1.7 / Math.max(0.2, anchorInit.appH);
    const roles = tracks.map((tr, rIdx) => {
      const smoothedPoses = smoothActionFrames(
        tr.frames.map((f) => ({ t: f.t, poseData: f.poseData })),
        2
      );
      const frames = tr.frames.map((f, fi) => {
        const dxMeters = (f.metrics.cx - anchorInit.cx) * aspect * metersPerNormY;
        const depthRatio = anchorInit.appH / Math.max(0.15, f.metrics.appH);
        const dzMeters = Math.max(-2.5, Math.min(2.5, (1 - depthRatio) * 1.8));
        return {
          t: f.t,
          relPos: [Number(dxMeters.toFixed(3)), 0, Number(dzMeters.toFixed(3))],
          relRot: [0, 0, 0],
          poseData: smoothedPoses[fi]?.poseData || f.poseData,
        };
      });
      return {
        roleName: `角色 ${rIdx + 1}`,
        frames,
      };
    });

    const baseName = file.name.replace(/\.[^.]+$/, '').trim() || '多人影片動作';
    return {
      label: `🎬👥 ${baseName}`,
      en: `Multi-actor video mocap: ${baseName}`,
      zh: `多人影片擷取動作：${baseName}`,
      roleCount: roles.length,
      duration,
      roles,
    };
  } finally {
    URL.revokeObjectURL(url);
    try {
      landmarker?.close();
    } catch {
      // ignore
    }
  }
}
