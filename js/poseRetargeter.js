import * as THREE from 'three';

const RAD2DEG = 180 / Math.PI;

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function makeOrthonormalQuat(xHint, yHint) {
  const y = yHint.clone();
  if (y.lengthSq() < 1e-8) y.set(0, 1, 0);
  else y.normalize();

  const xRaw = xHint.clone();
  if (xRaw.lengthSq() < 1e-8) xRaw.set(1, 0, 0);
  else xRaw.normalize();

  const z = new THREE.Vector3().crossVectors(xRaw, y);
  if (z.lengthSq() < 1e-8) {
    z.set(0, 0, 1);
  } else {
    z.normalize();
  }
  const x = new THREE.Vector3().crossVectors(y, z).normalize();
  const m = new THREE.Matrix4().makeBasis(x, y, z);
  return new THREE.Quaternion().setFromRotationMatrix(m);
}

function quatToDegArray(q) {
  const e = new THREE.Euler().setFromQuaternion(q, 'XYZ');
  return [
    Number((e.x * RAD2DEG).toFixed(1)),
    Number((e.y * RAD2DEG).toFixed(1)),
    Number((e.z * RAD2DEG).toFixed(1)),
  ];
}

function solveTwoBoneLocal(pStart, pMid, pEnd, parentWorldQuatInv, bendSign, fallbackZ) {
  const v1 = pMid.clone().sub(pStart).applyQuaternion(parentWorldQuatInv);
  const v2 = pEnd.clone().sub(pMid).applyQuaternion(parentWorldQuatInv);
  if (v1.lengthSq() < 1e-8 || v2.lengthSq() < 1e-8) {
    return { upperDeg: [0, 0, 0], foreDeg: [0, 0, 0] };
  }
  const dir1 = v1.normalize();
  const dir2 = v2.normalize();

  const cosBend = clamp(dir1.dot(dir2), -1, 1);
  const bendAngle = clamp(Math.acos(cosBend), 0, 2.55); // radians

  // Bone points along local -Y
  const yAxis = dir1.clone().negate();

  // Projection of dir2 perpendicular to dir1 gives the bend direction
  let perp = dir2.clone().addScaledVector(dir1, -dir2.dot(dir1));
  if (perp.lengthSq() < 0.008) {
    // Limb is nearly straight: use anatomical fallback hint
    perp = fallbackZ.clone().addScaledVector(dir1, -fallbackZ.dot(dir1));
    if (perp.lengthSq() < 1e-6) {
      perp.set(0, 0, bendSign < 0 ? 1 : -1);
    }
  }
  perp.normalize();

  // For arms (bendSign = -1): forearm bends toward +Z (negative X rot)
  // For legs (bendSign = +1): shin bends toward -Z (positive X rot)
  const zAxis = bendSign < 0 ? perp.clone() : perp.clone().negate();
  const xAxis = new THREE.Vector3().crossVectors(yAxis, zAxis);
  if (xAxis.lengthSq() < 1e-6) {
    xAxis.set(1, 0, 0);
  } else {
    xAxis.normalize();
  }
  zAxis.crossVectors(xAxis, yAxis).normalize();

  const rotMat = new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis);
  const qUpper = new THREE.Quaternion().setFromRotationMatrix(rotMat);
  const upperDeg = quatToDegArray(qUpper);
  const foreDeg = [Number((bendSign * bendAngle * RAD2DEG).toFixed(1)), 0, 0];
  return { upperDeg, foreDeg };
}

/**
 * Solve a complete Mannequin poseData ({ hipsY, joints, fingerCurls? }) from 3D world landmarks.
 * Works identically for BOTH Mixamo FBX/GLB skeletons and MediaPipe 3D Pose Landmarks!
 *
 * Expected landmarks (THREE.Vector3, Y-up):
 *   hips, spine, neck, head, (optional headForward),
 *   leftShoulder, leftElbow, leftWrist,
 *   rightShoulder, rightElbow, rightWrist,
 *   leftHip, leftKnee, leftAnkle,
 *   rightHip, rightKnee, rightAnkle
 */
export function solveMannequinPoseFromLandmarks(lm, opts = {}) {
  const hipsPos = lm.hips || lm.leftHip.clone().add(lm.rightHip).multiplyScalar(0.5);
  const neckPos = lm.neck || lm.leftShoulder.clone().add(lm.rightShoulder).multiplyScalar(0.5);
  const spinePos = lm.spine || hipsPos.clone().lerp(neckPos, 0.45);
  const headPos = lm.head || neckPos.clone().add(new THREE.Vector3(0, 0.2, 0));

  // 1. Hips basis (+X = left, +Y = up toward spine, +Z = forward)
  const hipLeft = lm.leftHip.clone().sub(lm.rightHip);
  const hipUp = spinePos.clone().sub(hipsPos);
  const qHipsWorld = makeOrthonormalQuat(hipLeft, hipUp);

  // Optionally zero out root yaw if caller wants character facing +Z (e.g. In-Place mocap)
  let qHips = qHipsWorld.clone();
  if (opts.baseRootQuatInv) {
    qHips.premultiply(opts.baseRootQuatInv);
  }
  const qHipsWorldInv = qHipsWorld.clone().invert();

  // 2. Spine / Chest basis
  const shLeft = lm.leftShoulder.clone().sub(lm.rightShoulder);
  const shUp = neckPos.clone().sub(spinePos);
  const qSpineWorld = makeOrthonormalQuat(shLeft, shUp);
  const qSpineLocal = qHipsWorldInv.clone().multiply(qSpineWorld);
  const qSpineWorldInv = qSpineWorld.clone().invert();

  // 3. Head orientation
  let headDeg = [0, 0, 0];
  const headUp = headPos.clone().sub(neckPos);
  if (headUp.lengthSq() > 1e-6) {
    const localHeadUp = headUp.clone().normalize().applyQuaternion(qSpineWorldInv);
    const pitch = clamp(Math.atan2(localHeadUp.z, Math.max(0.1, localHeadUp.y)), -0.75, 0.75);
    const roll = clamp(-Math.atan2(localHeadUp.x, Math.max(0.1, localHeadUp.y)), -0.6, 0.6);
    let yaw = 0;
    if (lm.headForward && lm.headForward.lengthSq() > 1e-6) {
      const localFwd = lm.headForward.clone().normalize().applyQuaternion(qSpineWorldInv);
      yaw = clamp(Math.atan2(localFwd.x, Math.max(-0.99, localFwd.z)), -1.2, 1.2);
    }
    headDeg = [
      Number((pitch * RAD2DEG).toFixed(1)),
      Number((yaw * RAD2DEG).toFixed(1)),
      Number((roll * RAD2DEG).toFixed(1)),
    ];
  }

  // 4. Arms (bendSign = -1, forearm bends toward +Z)
  const leftArm = solveTwoBoneLocal(
    lm.leftShoulder,
    lm.leftElbow,
    lm.leftWrist,
    qSpineWorldInv,
    -1,
    new THREE.Vector3(-0.2, 0, 1)
  );
  const rightArm = solveTwoBoneLocal(
    lm.rightShoulder,
    lm.rightElbow,
    lm.rightWrist,
    qSpineWorldInv,
    -1,
    new THREE.Vector3(0.2, 0, 1)
  );

  // 5. Legs (bendSign = +1, shin bends toward -Z)
  const leftLeg = solveTwoBoneLocal(
    lm.leftHip,
    lm.leftKnee,
    lm.leftAnkle,
    qHipsWorldInv,
    1,
    new THREE.Vector3(0, 0, -1)
  );
  const rightLeg = solveTwoBoneLocal(
    lm.rightHip,
    lm.rightKnee,
    lm.rightAnkle,
    qHipsWorldInv,
    1,
    new THREE.Vector3(0, 0, -1)
  );

  // 6. Hips height (calibrated to mannequin's 0.96m standing hipsY)
  const lLegLen = lm.leftHip.distanceTo(lm.leftKnee) + lm.leftKnee.distanceTo(lm.leftAnkle);
  const rLegLen = lm.rightHip.distanceTo(lm.rightKnee) + lm.rightKnee.distanceTo(lm.rightAnkle);
  const refLegLen = opts.refLegLen || Math.max(0.1, (lLegLen + rLegLen) * 0.5);
  const lowestFootY = Math.min(lm.leftAnkle.y, lm.rightAnkle.y);
  const rawHipsAboveGround = hipsPos.y - lowestFootY;
  const hipsY = Number(clamp((rawHipsAboveGround / Math.max(0.1, refLegLen)) * 0.96, 0.32, 1.38).toFixed(3));

  const poseData = {
    hipsY,
    joints: {
      hips: quatToDegArray(qHips),
      spine: quatToDegArray(qSpineLocal),
      head: headDeg,
      leftUpperArm: leftArm.upperDeg,
      leftForearm: leftArm.foreDeg,
      leftHand: [0, 0, 0],
      rightUpperArm: rightArm.upperDeg,
      rightForearm: rightArm.foreDeg,
      rightHand: [0, 0, 0],
      leftThigh: leftLeg.upperDeg,
      leftShin: leftLeg.foreDeg,
      rightThigh: rightLeg.upperDeg,
      rightShin: rightLeg.foreDeg,
    },
  };

  if (lm.fingerCurls) {
    poseData.fingerCurls = lm.fingerCurls;
  }

  return poseData;
}

/**
 * Light temporal smoothing over a sequence of frames ([{ t, poseData }]) to remove jitter from video mocap.
 */
export function smoothActionFrames(frames, passes = 1) {
  if (!Array.isArray(frames) || frames.length < 3) return frames;
  let cur = frames.map((f) => ({
    t: f.t,
    poseData: structuredClone(f.poseData),
  }));
  for (let p = 0; p < passes; p++) {
    const next = cur.map((f) => ({ t: f.t, poseData: structuredClone(f.poseData) }));
    for (let i = 1; i < cur.length - 1; i++) {
      const a = cur[i - 1].poseData;
      const b = cur[i].poseData;
      const c = cur[i + 1].poseData;
      next[i].poseData.hipsY = Number(((a.hipsY + b.hipsY * 2 + c.hipsY) / 4).toFixed(3));
      for (const jKey of Object.keys(b.joints || {})) {
        const ja = a.joints?.[jKey] || b.joints[jKey];
        const jb = b.joints[jKey];
        const jc = c.joints?.[jKey] || b.joints[jKey];
        next[i].poseData.joints[jKey] = [0, 1, 2].map((ax) =>
          Number(((ja[ax] + jb[ax] * 2 + jc[ax]) / 4).toFixed(1))
        );
      }
    }
    cur = next;
  }
  return cur;
}
