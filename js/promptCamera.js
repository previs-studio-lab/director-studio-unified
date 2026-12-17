import * as THREE from 'three';
import { ASPECT_PRESETS } from './state.js';

const RAD2DEG = 180 / Math.PI;
const DEG2RAD = Math.PI / 180;

export function fovToFocalMm(fovDeg) {
  const rad = Math.max(8, Math.min(120, fovDeg || 38)) * DEG2RAD;
  return Math.round(24 / (2 * Math.tan(rad / 2)));
}

export function focalMmToFov(focalMm) {
  const mm = Math.max(12, Math.min(250, focalMm || 35));
  return Number((2 * Math.atan(24 / (2 * mm)) * RAD2DEG).toFixed(1));
}

export function describeLensOptics(fovDeg, aperture = 2.8) {
  const mm = fovToFocalMm(fovDeg);
  let lensEn, lensZh;
  if (mm <= 20) {
    lensEn = `${mm}mm ultra-wide-angle lens with dramatic perspective depth`;
    lensZh = `${mm}mm 超廣角鏡頭（強烈透視張力與空間感）`;
  } else if (mm <= 30) {
    lensEn = `${mm}mm wide-angle lens capturing rich environmental context`;
    lensZh = `${mm}mm 廣角鏡頭（豐富環境交代）`;
  } else if (mm <= 44) {
    lensEn = `${mm}mm classic cinema lens with natural storytelling perspective`;
    lensZh = `${mm}mm 經典電影焦段（自然敘事透視）`;
  } else if (mm <= 64) {
    lensEn = `${mm}mm standard prime lens with natural human-eye perspective`;
    lensZh = `${mm}mm 標準定焦鏡頭（接近人眼自然透視）`;
  } else if (mm <= 105) {
    lensEn = `${mm}mm portrait telephoto lens with flattering facial compression`;
    lensZh = `${mm}mm 人像中長焦鏡頭（柔和背景壓縮）`;
  } else {
    lensEn = `${mm}mm telephoto lens with strong background compression`;
    lensZh = `${mm}mm 長焦遠攝鏡頭（強烈空間壓縮感）`;
  }

  const ap = Number(aperture || 2.8);
  let dofEn, dofZh;
  if (ap <= 1.8) {
    dofEn = `f/${ap} ultra-shallow depth of field, creamy bokeh background`;
    dofZh = `f/${ap} 極淺景深、奶油般柔和散景`;
  } else if (ap <= 3.2) {
    dofEn = `f/${ap} shallow depth of field with softly blurred background`;
    dofZh = `f/${ap} 淺景深、背景自然虛化`;
  } else if (ap <= 6.3) {
    dofEn = `f/${ap} balanced medium depth of field`;
    dofZh = `f/${ap} 適中景深、前後景自然分離`;
  } else {
    dofEn = `f/${ap} deep focus keeping foreground and background crisp`;
    dofZh = `f/${ap} 深景深、前後景皆清晰銳利`;
  }

  return { focalMm: mm, aperture: ap, lensEn, lensZh, dofEn, dofZh };
}

export function getVisibleSceneObjects(state, runtime) {
  const list = [];
  for (const meta of state.objects) {
    if (meta.type === 'group' || meta.visible === false) continue;
    const rt = runtime.objects.get(meta.id);
    if (!rt?.mesh) continue;
    rt.mesh.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(rt.mesh);
    if (box.isEmpty()) continue;
    const center = new THREE.Vector3();
    const size = new THREE.Vector3();
    box.getCenter(center);
    box.getSize(size);
    const worldQuat = new THREE.Quaternion();
    rt.mesh.getWorldQuaternion(worldQuat);
    const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(worldQuat);
    forward.y = 0;
    if (forward.lengthSq() < 1e-4) forward.set(0, 0, 1);
    else forward.normalize();

    list.push({
      meta,
      rt,
      box,
      center,
      size,
      height: Math.max(0.1, size.y),
      eyeY: box.min.y + size.y * (meta.type === 'mannequin' ? 0.88 : 0.55),
      forward,
    });
  }
  return list;
}

export function resolveFocusSubject(visibleObjs, state) {
  const focusId = state.promptSettings?.focusObjectId;
  if (focusId) {
    const found = visibleObjs.find((o) => o.meta.id === focusId);
    if (found) return found;
  }
  const mannequin = visibleObjs.find((o) => o.meta.type === 'mannequin' || o.meta.type === 'vrm');
  if (mannequin) return mannequin;
  if (visibleObjs.length > 0) return visibleObjs[0];
  return {
    meta: { id: 'default', name: '主體', type: 'mannequin' },
    box: new THREE.Box3(new THREE.Vector3(-0.3, 0, -0.3), new THREE.Vector3(0.3, 1.7, 0.3)),
    center: new THREE.Vector3(0, 0.85, 0),
    size: new THREE.Vector3(0.6, 1.7, 0.6),
    height: 1.7,
    eyeY: 1.5,
    forward: new THREE.Vector3(0, 0, 1),
  };
}

export function analyzeCamera(camMeta, state, runtime, camPosOverride = null, camTargetOverride = null) {
  const visibleObjs = getVisibleSceneObjects(state, runtime);
  const subject = resolveFocusSubject(visibleObjs, state);

  const camPos = camPosOverride
    ? camPosOverride.clone()
    : new THREE.Vector3(...(camMeta.position || [0, 1.5, 4]));
  const camTarget = camTargetOverride
    ? camTargetOverride.clone()
    : new THREE.Vector3(...(camMeta.target || [0, 1.0, 0]));

  const aspectInfo = ASPECT_PRESETS[state.aspect] || ASPECT_PRESETS['16:9'];
  const fov = camMeta.fov || 38;
  const roll = camMeta.roll || 0;

  // Build temporary perspective camera for accurate NDC projection
  const tempCam = new THREE.PerspectiveCamera(fov, aspectInfo.ratio, 0.05, 200);
  tempCam.position.copy(camPos);
  tempCam.lookAt(camTarget);
  if (Math.abs(roll) > 0.01) tempCam.rotateZ(roll * DEG2RAD);
  tempCam.updateMatrixWorld(true);
  tempCam.updateProjectionMatrix();

  const dist = Math.max(0.1, camPos.distanceTo(subject.center));
  const visHeight = 2 * dist * Math.tan((fov * DEG2RAD) / 2);
  const coverage = subject.height / Math.max(0.05, visHeight);

  // 1. Shot size (1-9 + Insert)
  let shotEn, shotZh, shotCode;
  const isSmallProp = subject.meta.type === 'prop' && subject.height < 0.7;
  if (isSmallProp && coverage >= 0.45) {
    shotCode = 'INSERT';
    shotEn = 'insert close-up detail shot';
    shotZh = '物件特寫（Insert Shot）';
  } else if (coverage >= 4.0) {
    shotCode = 'ECU';
    shotEn = 'extreme close-up shot';
    shotZh = '大特寫（Extreme Close-Up）';
  } else if (coverage >= 2.5) {
    shotCode = 'CU';
    shotEn = 'close-up shot';
    shotZh = '特寫（Close-Up）';
  } else if (coverage >= 1.6) {
    shotCode = 'MCU';
    shotEn = 'medium close-up shot (chest up)';
    shotZh = '近景・胸上（Medium Close-Up）';
  } else if (coverage >= 1.12) {
    shotCode = 'MS';
    shotEn = 'medium shot (waist up)';
    shotZh = '中景・腰上（Medium Shot）';
  } else if (coverage >= 0.82) {
    shotCode = 'CS';
    shotEn = 'cowboy three-quarter shot (mid-thigh up)';
    shotZh = '牛仔鏡・膝上（Cowboy Shot）';
  } else if (coverage >= 0.5) {
    shotCode = 'FS';
    shotEn = 'full-body shot';
    shotZh = '全景・全身（Full Shot）';
  } else if (coverage >= 0.25) {
    shotCode = 'WS';
    shotEn = 'wide shot';
    shotZh = '遠景（Wide Shot）';
  } else if (coverage >= 0.14) {
    shotCode = 'EWS';
    shotEn = 'extreme wide shot';
    shotZh = '大遠景（Extreme Wide）';
  } else {
    shotCode = 'EST';
    shotEn = 'establishing wide shot';
    shotZh = '定場大遠景（Establishing Shot）';
  }

  // 2. Vertical angle & camera height (14-18, 21-22)
  const dx = camPos.x - subject.center.x;
  const dz = camPos.z - subject.center.z;
  const horizDist = Math.max(0.05, Math.hypot(dx, dz));
  const pitchDeg = Math.atan2(camPos.y - subject.eyeY, horizDist) * RAD2DEG;

  let angleEn, angleZh;
  if (pitchDeg >= 55) {
    angleEn = "bird's-eye top-down overhead angle";
    angleZh = "上帝視角垂直俯拍（Bird's-Eye）";
  } else if (pitchDeg >= 24) {
    angleEn = 'high-angle shot looking down';
    angleZh = '高角度俯拍（High Angle）';
  } else if (pitchDeg >= 10) {
    angleEn = 'slightly high-angle perspective';
    angleZh = '微俯拍視角';
  } else if (pitchDeg > -10) {
    if (camPos.y < 0.35) {
      angleEn = 'ground-level camera placement';
      angleZh = '貼地機位（Ground Level）';
    } else if (camPos.y < 1.05 && subject.height > 1.3) {
      angleEn = 'hip-level camera perspective';
      angleZh = '腰際機位（Hip Level）';
    } else {
      angleEn = 'eye-level perspective';
      angleZh = '平視機位（Eye Level）';
    }
  } else if (pitchDeg > -28) {
    angleEn = camPos.y < 0.35 ? 'ground-level low-angle shot looking up' : 'low-angle shot looking up';
    angleZh = camPos.y < 0.35 ? '貼地低角仰拍（Ground + Low Angle）' : '低角度仰拍（Low Angle）';
  } else {
    angleEn = "dramatic worm's-eye extreme low-angle shot looking steeply up";
    angleZh = "極低角大仰拍（Worm's-Eye）";
  }

  // 3. Dutch Roll (19)
  const dutchDeg = Math.round(roll);
  const hasDutch = Math.abs(dutchDeg) >= 4;
  const dutchEn = hasDutch
    ? `Dutch angle canted horizon (${Math.abs(dutchDeg)}° tilt ${dutchDeg > 0 ? 'counter-clockwise' : 'clockwise'})`
    : '';
  const dutchZh = hasDutch ? `荷蘭角傾斜構圖（傾斜 ${Math.abs(dutchDeg)}°）` : '';

  // 4. Subject Facing Orientation (20 Profile + Front/3-4/Back)
  const toCamXZ = new THREE.Vector3(camPos.x - subject.center.x, 0, camPos.z - subject.center.z);
  if (toCamXZ.lengthSq() < 1e-4) toCamXZ.set(0, 0, 1);
  else toCamXZ.normalize();
  const dot = THREE.MathUtils.clamp(subject.forward.dot(toCamXZ), -1, 1);
  const crossY = subject.forward.x * toCamXZ.z - subject.forward.z * toCamXZ.x;
  const faceDeg = Math.acos(dot) * RAD2DEG;
  const sideLabelEn = crossY >= 0 ? 'left' : 'right';
  const sideLabelZh = crossY >= 0 ? '左側' : '右側';

  let facingEn, facingZh;
  if (faceDeg <= 22) {
    facingEn = 'facing directly toward the camera (front view)';
    facingZh = '正面朝向鏡頭';
  } else if (faceDeg <= 66) {
    facingEn = `front three-quarter view angled slightly to the ${sideLabelEn}`;
    facingZh = `前 3/4 側面視角（偏${sideLabelZh}）`;
  } else if (faceDeg <= 114) {
    facingEn = `side profile view (${sideLabelEn} profile)`;
    facingZh = `正側面輪廓視角（${sideLabelZh} Profile）`;
  } else if (faceDeg <= 156) {
    facingEn = `rear three-quarter view from behind`;
    facingZh = `後 3/4 背側視角`;
  } else {
    facingEn = 'rear back view seen from behind';
    facingZh = '正背影視角';
  }

  // 5. Composition via NDC projection
  const refPt = coverage > 1.8
    ? new THREE.Vector3(subject.center.x, subject.eyeY, subject.center.z)
    : subject.center.clone();
  const ndc = refPt.clone().project(tempCam);
  let compEn, compZh;
  if (Math.abs(ndc.x) <= 0.14) {
    compEn = 'centered symmetrical framing';
    compZh = '中心對稱構圖';
  } else if (ndc.x > 0.14 && ndc.x <= 0.56) {
    compEn = 'rule-of-thirds composition with subject on the right third and negative space on the left';
    compZh = '右側三分線構圖（左側留白）';
  } else if (ndc.x < -0.14 && ndc.x >= -0.56) {
    compEn = 'rule-of-thirds composition with subject on the left third and negative space on the right';
    compZh = '左側三分線構圖（右側留白）';
  } else if (ndc.x > 0.56) {
    compEn = 'asymmetrical off-center framing placing subject near the right edge';
    compZh = '右側邊緣不對稱留白構圖';
  } else {
    compEn = 'asymmetrical off-center framing placing subject near the left edge';
    compZh = '左側邊緣不對稱留白構圖';
  }

  // 6. Multi-object Spatial Relations + OTS / Two-Shot detection
  const spatialRelations = [];
  let isOTS = false;
  let isTwoShot = false;
  let inFrameHumanCount = subject.meta.type === 'mannequin' || subject.meta.type === 'vrm' ? 1 : 0;

  for (const obj of visibleObjs) {
    if (obj.meta.id === subject.meta.id) continue;
    const objNdc = obj.center.clone().project(tempCam);
    const inFrontOfCam = objNdc.z >= -1 && objNdc.z <= 1.05;
    const inFrame = inFrontOfCam && Math.abs(objNdc.x) <= 1.15 && Math.abs(objNdc.y) <= 1.15;
    if (!inFrame) continue;

    const objDist = camPos.distanceTo(obj.center);
    const isHuman = obj.meta.type === 'mannequin' || obj.meta.type === 'vrm';
    if (isHuman) inFrameHumanCount += 1;

    // Depth layer relative to primary subject
    const depthDiff = objDist - dist;
    let depthEn, depthZh;
    if (depthDiff < -0.45) {
      depthEn = 'in the foreground';
      depthZh = '位於前景';
    } else if (depthDiff > 0.55) {
      depthEn = 'in the background';
      depthZh = '位於後景';
    } else {
      depthEn = 'at the same depth plane';
      depthZh = '位於同一景深平面';
    }

    // Horizontal screen placement
    const hPosEn = objNdc.x < -0.18 ? 'on the left' : objNdc.x > 0.18 ? 'on the right' : 'near center';
    const hPosZh = objNdc.x < -0.18 ? '畫面左側' : objNdc.x > 0.18 ? '畫面右側' : '畫面中央';

    // Check vertical contact (on top of / underneath)
    const horizGap = Math.hypot(subject.center.x - obj.center.x, subject.center.z - obj.center.z);
    const maxFootprint = Math.max(subject.size.x, subject.size.z, obj.size.x, obj.size.z) * 0.75 + 0.15;
    let contactEn = '';
    let contactZh = '';
    if (horizGap <= maxFootprint) {
      if (Math.abs(subject.box.min.y - obj.box.max.y) < 0.12) {
        contactEn = `with "${subject.meta.name}" resting on top of "${obj.meta.name}"`;
        contactZh = `「${subject.meta.name}」置於「${obj.meta.name}」上方`;
      } else if (Math.abs(obj.box.min.y - subject.box.max.y) < 0.12) {
        contactEn = `"${obj.meta.name}" resting on top of "${subject.meta.name}"`;
        contactZh = `「${obj.meta.name}」置於「${subject.meta.name}」上方`;
      }
    }

    // OTS detection
    if (isHuman && objDist < dist * 0.82 && Math.abs(objNdc.x) > 0.2) {
      isOTS = true;
    }

    spatialRelations.push({
      name: obj.meta.name,
      en: contactEn || `"${obj.meta.name}" positioned ${depthEn} ${hPosEn}`,
      zh: contactZh || `「${obj.meta.name}」${depthZh}、${hPosZh}`,
    });
  }

  if (!isOTS && inFrameHumanCount === 2) {
    isTwoShot = true;
  }

  const optics = describeLensOptics(fov, camMeta.aperture ?? 2.8);

  return {
    subjectName: subject.meta.name,
    subject,
    distanceM: Number(dist.toFixed(2)),
    coverage: Number(coverage.toFixed(2)),
    pitchDeg: Math.round(pitchDeg),
    faceDeg: Math.round(faceDeg),
    shotCode,
    shotEn,
    shotZh,
    angleEn,
    angleZh,
    dutchDeg,
    hasDutch,
    dutchEn,
    dutchZh,
    facingEn,
    facingZh,
    compEn,
    compZh,
    aspectEn: aspectInfo.en,
    aspectZh: aspectInfo.zh,
    isOTS,
    isTwoShot,
    spatialRelations,
    optics,
  };
}
