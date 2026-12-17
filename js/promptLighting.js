import * as THREE from 'three';

const RAD2DEG = 180 / Math.PI;

function hexToRgb(hex) {
  const clean = (hex || '#ffffff').replace('#', '');
  const full = clean.length === 3
    ? clean.split('').map((c) => c + c).join('')
    : clean.padEnd(6, 'f');
  return {
    r: parseInt(full.slice(0, 2), 16) / 255,
    g: parseInt(full.slice(2, 4), 16) / 255,
    b: parseInt(full.slice(4, 6), 16) / 255,
  };
}

export function describeLightColor(hex) {
  const { r, g, b } = hexToRgb(hex);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const sat = max === 0 ? 0 : (max - min) / max;

  if (sat < 0.16) {
    return { en: 'neutral 5600K daylight white', zh: '中性 5600K 日光白', tag: 'neutral', sat };
  }
  // High saturation stylized colors
  if (sat > 0.55) {
    if (r > 0.7 && b > 0.45 && g < 0.4) return { en: 'vibrant neon magenta-pink', zh: '霓虹洋紅光', tag: 'neon-pink', sat };
    if (r > 0.75 && g < 0.3 && b < 0.3) return { en: 'deep monochrome crimson red', zh: '濃烈單色紅光', tag: 'red', sat };
    if (b > 0.7 && g > 0.65 && r < 0.35) return { en: 'electric cyan-teal', zh: '青藍色霓虹光', tag: 'cyan', sat };
    if (b > 0.65 && r > 0.45 && g < 0.45) return { en: 'ultraviolet purple', zh: '紫羅蘭霓虹光', tag: 'purple', sat };
    if (r > 0.75 && g > 0.35 && b < 0.35) return { en: 'rich golden-hour amber-orange', zh: '濃郁黃金琥珀暖橙光', tag: 'warm-orange', sat };
    if (b > 0.65 && r < 0.45) return { en: 'cool cobalt blue', zh: '冷冽鈷藍光', tag: 'blue', sat };
    if (g > 0.65 && r < 0.45 && b < 0.45) return { en: 'emerald green', zh: '翠綠光', tag: 'green', sat };
  }
  // Natural color temperature range
  const warmth = r - b;
  if (warmth > 0.24) return { en: 'warm 3000K tungsten golden', zh: '溫暖 3000K 鎢絲暖光', tag: 'warm', sat };
  if (warmth > 0.08) return { en: 'soft warm 4000K', zh: '柔和 4000K 暖白光', tag: 'warm-soft', sat };
  if (warmth < -0.18) return { en: 'cool 7000K moonlight blue', zh: '清冷 7000K 月光冷藍', tag: 'cool', sat };
  return { en: 'slightly cool 6200K crisp', zh: '微冷 6200K 冷白光', tag: 'cool-soft', sat };
}

function describeLightDirection(lightPos, subjectCenter, camPos) {
  const camToSub = new THREE.Vector3(subjectCenter.x - camPos.x, 0, subjectCenter.z - camPos.z);
  if (camToSub.lengthSq() < 1e-4) camToSub.set(0, 0, -1);
  else camToSub.normalize();
  const camRight = new THREE.Vector3().crossVectors(camToSub, new THREE.Vector3(0, 1, 0)).normalize();
  const camBack = camToSub.clone().negate(); // direction from subject toward camera

  const subToLight = new THREE.Vector3().subVectors(lightPos, subjectCenter);
  const horizLen = Math.max(0.05, Math.hypot(subToLight.x, subToLight.z));
  const elevDeg = Math.atan2(subToLight.y, horizLen) * RAD2DEG;

  const subToLightXZ = new THREE.Vector3(subToLight.x, 0, subToLight.z);
  if (subToLightXZ.lengthSq() < 1e-4) subToLightXZ.copy(camBack);
  else subToLightXZ.normalize();

  const frontDot = subToLightXZ.dot(camBack); // +1 = from camera front, -1 = behind subject
  const rightDot = subToLightXZ.dot(camRight); // +1 = camera-right, -1 = camera-left
  const azDeg = Math.atan2(rightDot, frontDot) * RAD2DEG; // 0 = front, +90 = right, -90 = left, +-180 = behind
  const absAz = Math.abs(azDeg);

  const sideEn = azDeg >= 0 ? 'camera-right' : 'camera-left';
  const sideZh = azDeg >= 0 ? '鏡頭右側' : '鏡頭左側';

  let dirEn, dirZh;
  if (elevDeg >= 62) {
    dirEn = 'overhead top-down';
    dirZh = '正上方頂光';
  } else if (elevDeg <= -12) {
    dirEn = `low underlight from ${absAz < 25 ? 'front-below' : `${sideEn} below`}`;
    dirZh = `下方仰打底光（${absAz < 25 ? '正下方' : `${sideZh}下方`}）`;
  } else if (absAz < 20) {
    dirEn = elevDeg > 25 ? 'high front-on' : 'frontal eye-level';
    dirZh = elevDeg > 25 ? '正面高位' : '正面平打';
  } else if (absAz < 68) {
    dirEn = `${sideEn} 45° ${elevDeg > 20 ? 'elevated' : 'level'}`;
    dirZh = `${sideZh} 45° ${elevDeg > 20 ? '斜上方' : '平角'}`;
  } else if (absAz <= 115) {
    dirEn = `90° side-lighting from ${sideEn}`;
    dirZh = `${sideZh} 90° 正側光`;
  } else if (absAz <= 155) {
    dirEn = `three-quarter backlight from ${sideEn} behind`;
    dirZh = `${sideZh}斜後方逆光`;
  } else {
    dirEn = 'directly behind the subject (backlight)';
    dirZh = '正後方強逆光';
  }

  // Shadow direction (opposite of light in camera horizontal view)
  const shadowSideEn = azDeg >= 0 ? 'to the left' : 'to the right';
  const shadowSideZh = azDeg >= 0 ? '向左側延伸' : '向右側延伸';
  const shadowLenEn = elevDeg < 28 ? 'long dramatic' : elevDeg < 52 ? 'angled natural' : 'short tight';
  const shadowLenZh = elevDeg < 28 ? '修長戲劇性' : elevDeg < 52 ? '自然斜角' : '短促緊湊';

  return { azDeg: Math.round(azDeg), absAz: Math.round(absAz), elevDeg: Math.round(elevDeg), dirEn, dirZh, shadowSideEn, shadowSideZh, shadowLenEn, shadowLenZh };
}

export function analyzeLighting(camMeta, state, subject) {
  const camPos = new THREE.Vector3(...(camMeta.position || [0, 1.5, 4]));
  const enabledLights = (state.lights || []).filter((l) => l.enabled !== false && (l.intensity || 0) > 0.05);

  const keyLight = enabledLights.find((l) => l.id === 'light-key') || enabledLights[0] || null;
  const fillLight = enabledLights.find((l) => l.id === 'light-fill' && l !== keyLight) || null;
  const rimLight = enabledLights.find((l) => l.id === 'light-rim' && l !== keyLight && l !== fillLight) || null;

  const ambInt = state.ambientLight?.intensity ?? 0.4;
  const keyInt = keyLight?.intensity || 0;
  const fillInt = fillLight?.intensity || 0;
  const rimInt = rimLight?.intensity || 0;

  const effectiveFill = Math.max(0.12, fillInt + ambInt * 0.95);
  const ratioNum = keyInt > 0 ? Math.max(1, Number((keyInt / effectiveFill).toFixed(1))) : 1;
  const ratioLabel = `${Math.round(ratioNum)}:1`;

  if (!keyLight) {
    return {
      styleEn: 'ambient flat low-contrast lighting',
      styleZh: '均勻環境平光（Flat Light）',
      keyDir: null,
      ratioLabel: '1:1',
      summaryEn: 'soft even ambient flat lighting with minimal shadows',
      summaryZh: '柔和均勻的環境平光，陰影極淡',
    };
  }

  const keyPos = new THREE.Vector3(...(keyLight.position || [3, 4, 3]));
  const keyDir = describeLightDirection(keyPos, subject.center, camPos);
  const keyCol = describeLightColor(keyLight.color);
  const fillCol = fillLight ? describeLightColor(fillLight.color) : null;
  const rimCol = rimLight ? describeLightColor(rimLight.color) : null;

  const quality = keyLight.quality || 'soft';
  const qualEn = quality === 'hard'
    ? 'hard crisp directional light casting sharp-edged shadows'
    : quality === 'medium'
      ? 'sculpted directional light with defined soft-edged shadows'
      : 'soft diffused light with gentle shadow falloff';
  const qualZh = quality === 'hard'
    ? '硬光（Hard Light），陰影邊緣銳利分明'
    : quality === 'medium'
      ? '中柔塑形光，陰影層次清晰自然'
      : '柔光（Soft Light），陰影過渡柔和細膩';

  // Classify classic lighting style from 3D geometry & color
  let styleEn = 'classic three-point cinematic lighting';
  let styleZh = '經典三點式電影布光';

  const isSpot = keyLight.lightType === 'spot';
  const isTealOrange =
    (keyCol.tag === 'warm-orange' || keyCol.tag === 'warm') &&
    (fillCol?.tag === 'cyan' || rimCol?.tag === 'cyan' || fillCol?.tag === 'blue');
  const isNeon = keyCol.tag === 'neon-pink' || fillCol?.tag === 'cyan' && keyCol.sat > 0.55;

  if (isSpot && ambInt <= 0.2) {
    styleEn = 'theatrical spotlight chiaroscuro lighting in a dark void';
    styleZh = '舞台聚光燈（Theatrical Spotlight）高反差明暗對照';
  } else if (keyDir.absAz >= 130 && fillInt < 0.6 && ambInt < 0.3) {
    styleEn = 'dramatic backlit silhouette lighting';
    styleZh = '強烈逆光剪影布光（Silhouette）';
  } else if (keyCol.tag === 'red') {
    styleEn = 'monochrome red dramatic lighting';
    styleZh = '單色紅戲劇氛圍光（Monochrome Red）';
  } else if (isNeon) {
    styleEn = 'cyberpunk dual-tone neon lighting';
    styleZh = '賽博雙色霓虹布光（Neon Light）';
  } else if (isTealOrange && (fillCol?.tag === 'cyan' || rimCol?.tag === 'cyan')) {
    styleEn = 'cinematic teal-and-orange color-contrast lighting';
    styleZh = '青橙電影對比布光（Teal & Orange）';
  } else if (keyDir.elevDeg >= 62) {
    styleEn = 'dramatic overhead top lighting';
    styleZh = '戲劇性頂光（Top Light）';
  } else if (keyDir.elevDeg <= -12) {
    styleEn = 'eerie dramatic underlighting from below';
    styleZh = '戲劇性底光（Underlight）';
  } else if (ambInt >= 0.85 && ratioNum <= 1.8) {
    styleEn = 'bright high-key studio lighting';
    styleZh = '高調明亮棚拍光（High Key）';
  } else if (keyDir.absAz >= 72 && keyDir.absAz <= 115 && ratioNum >= 2.2) {
    styleEn = 'dramatic split side lighting';
    styleZh = '陰陽臉正側光（Split Light）';
  } else if (keyDir.absAz <= 20 && keyDir.elevDeg >= 28) {
    styleEn = 'glamour butterfly (Paramount) lighting';
    styleZh = '蝴蝶光（Butterfly Light）';
  } else if (keyDir.absAz >= 32 && keyDir.absAz <= 72 && keyDir.elevDeg >= 20 && keyDir.elevDeg <= 60 && ratioNum >= 2.2) {
    styleEn = ratioNum >= 4.2 ? 'low-key chiaroscuro Rembrandt lighting' : 'Rembrandt dramatic key lighting';
    styleZh = ratioNum >= 4.2 ? '低調高反差倫勃朗光（Chiaroscuro / Rembrandt）' : '倫勃朗經典三角光（Rembrandt）';
  } else if (keyDir.absAz >= 20 && keyDir.absAz < 38 && keyDir.elevDeg >= 15 && keyDir.elevDeg <= 45) {
    styleEn = 'natural loop portrait lighting';
    styleZh = '環形人像光（Loop Light）';
  } else if (keyCol.tag === 'warm-orange' && keyDir.elevDeg <= 26) {
    styleEn = 'golden-hour warm directional sunlight';
    styleZh = '黃金時刻低角度暖陽（Golden Hour）';
  } else if (keyCol.tag === 'blue' || keyCol.tag === 'cool') {
    styleEn = ambInt <= 0.22 ? 'low-key cool moonlight noir lighting' : 'blue-hour cool twilight lighting';
    styleZh = ambInt <= 0.22 ? '低調冷月光黑色電影布光（Moonlight / Low Key）' : '藍調時刻冷色氛圍光（Blue Hour）';
  } else if (ratioNum >= 4.5 && ambInt <= 0.25) {
    styleEn = 'low-key high-contrast chiaroscuro lighting';
    styleZh = '低調高反差明暗對照（Low Key / Chiaroscuro）';
  } else if (ratioNum <= 1.5 && ambInt >= 0.5) {
    styleEn = 'soft even flat lighting';
    styleZh = '柔和均勻平光（Flat Light）';
  }

  // Broad vs Short light nuance (when subject is angled > 20° and key is on side)
  let broadShortEn = '';
  let broadShortZh = '';
  if (keyDir.absAz >= 25 && keyDir.absAz <= 105 && subject.meta.type === 'mannequin') {
    const toCamXZ = new THREE.Vector3(camPos.x - subject.center.x, 0, camPos.z - subject.center.z).normalize();
    const toKeyXZ = new THREE.Vector3(keyPos.x - subject.center.x, 0, keyPos.z - subject.center.z).normalize();
    const faceCrossCam = subject.forward.x * toCamXZ.z - subject.forward.z * toCamXZ.x;
    const faceCrossKey = subject.forward.x * toKeyXZ.z - subject.forward.z * toKeyXZ.x;
    if (Math.abs(faceCrossCam) > 0.35) {
      if (faceCrossCam * faceCrossKey > 0) {
        broadShortEn = 'broad lighting illuminating the camera-facing side';
        broadShortZh = '寬面光（Broad Light）';
      } else {
        broadShortEn = 'short lighting sculpting the shadow-side cheek';
        broadShortZh = '窄面光（Short Light）';
      }
    }
  }

  const partsEn = [
    styleEn,
    `${keyCol.en} key light from ${keyDir.dirEn}`,
    qualEn,
    `casting ${keyDir.shadowLenEn} shadows ${keyDir.shadowSideEn}`,
  ];
  const partsZh = [
    styleZh,
    `主光為${keyCol.zh}自${keyDir.dirZh}照射`,
    qualZh,
    `地面投射出${keyDir.shadowLenZh}陰影（${keyDir.shadowSideZh}）`,
  ];

  if (broadShortEn) {
    partsEn.push(broadShortEn);
    partsZh.push(broadShortZh);
  }
  if (fillLight && fillInt >= 0.35) {
    partsEn.push(`balanced with subtle ${fillCol.en} fill light (${ratioLabel} contrast ratio)`);
    partsZh.push(`搭配${fillCol.zh}補光（光比約 ${ratioLabel}）`);
  } else {
    partsEn.push(`deep unlit shadows (${ratioLabel} high contrast)`);
    partsZh.push(`暗部深沉少補光（高反差光比 ${ratioLabel}）`);
  }
  if (rimLight && rimInt >= 0.8) {
    partsEn.push(`crisp ${rimCol.en} rim light separating subject edges from the background`);
    partsZh.push(`後方${rimCol.zh}輪廓光（Rim Light）勾勒主體邊緣`);
  }

  return {
    styleEn,
    styleZh,
    keyDir,
    keyCol,
    quality,
    ratioNum,
    ratioLabel,
    summaryEn: partsEn.join(', '),
    summaryZh: partsZh.join('，'),
  };
}
