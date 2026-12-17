import * as THREE from 'three';
import {
  CAMERA_MODIFIER_CATALOG,
  LIGHT_MODIFIER_CATALOG,
  MODEL_PRESETS,
} from './state.js';
import { analyzeCamera } from './promptCamera.js';
import { analyzeLighting } from './promptLighting.js';
import { sampleTargetKeyframes, evaluateCameraPose } from './timeline.js';
import { describePathForPrompt, ensureOwnerPaths } from './pathEngine.js';
import { CINEMATIC_SINGLE_POSES } from './proceduralActions.js';

export function describeCameraMotion(camMeta) {
  const m = camMeta.motion || 'static';
  const spd = camMeta.motionSpeed ?? 0.3;
  const speedEn = spd < 0.3 ? 'slow, steady' : spd < 0.65 ? 'smooth, moderate' : 'brisk, dynamic';
  const speedZh = spd < 0.3 ? '緩慢平穩地' : spd < 0.65 ? '流暢中速地' : '快速俐落地';

  const map = {
    static: {
      en: 'locked-off static tripod camera with natural subject presence',
      zh: '固定三腳架靜止機位，穩定呈現畫面細節',
    },
    'dolly-in': {
      en: `${speedEn} cinematic dolly push-in moving closer toward the subject`,
      zh: `${speedZh}向前推進（Dolly-in）貼近主體`,
    },
    'dolly-out': {
      en: `${speedEn} dolly pull-back gradually revealing the surrounding space`,
      zh: `${speedZh}向後拉遠（Dolly-out）逐步展現周圍空間`,
    },
    orbit: {
      en: `${speedEn} 360-degree arc orbit circling around the subject`,
      zh: `${speedZh}環繞運鏡（Arc Orbit）繞行主體`,
    },
    pan: {
      en: `${speedEn} horizontal pan sweeping across the scene`,
      zh: `${speedZh}水平搖鏡（Pan）掃過畫面`,
    },
    crane: {
      en: `${speedEn} vertical crane-up / jib lift gliding smoothly in elevation`,
      zh: `${speedZh}升降臂運鏡（Crane / Jib）流暢抬升視角`,
    },
    handheld: {
      en: `subtle organic handheld camera breathing with realistic micro-motion`,
      zh: '自然細微的手持呼吸感運鏡（Handheld）',
    },
  };
  return map[m] || map.static;
}

function collectModifiers(ids, catalog) {
  const set = new Set(ids || []);
  const hits = catalog.filter((c) => set.has(c.id));
  return {
    en: hits.map((h) => h.en),
    zh: hits.map((h) => h.zh),
  };
}

export function buildShotPrompt(camMeta, state, runtime, opts = {}) {
  const ps = state.promptSettings || {};
  const inc = ps.include || {};
  const model = opts.model || ps.model || 'flux';
  const lang = opts.lang || ps.lang || 'bilingual';

  const cam = analyzeCamera(camMeta, state, runtime, opts.camPos, opts.camTarget);
  const light = analyzeLighting(camMeta, state, cam.subject);
  const motion = describeCameraMotion(camMeta);
  const camMods = collectModifiers(ps.cameraModifiers, CAMERA_MODIFIER_CATALOG);
  const lightMods = collectModifiers(ps.lightModifiers, LIGHT_MODIFIER_CATALOG);

  const subjectPrefix = (ps.subjectText || '').trim();
  const isVideoModel = MODEL_PRESETS[model]?.mode === 'i2v';

  // Assemble EN clauses
  const enCamera = [];
  if (inc.shotAndAngle !== false) {
    let baseShot = cam.shotEn;
    if (cam.isOTS) baseShot = `over-the-shoulder (OTS) ${baseShot}`;
    else if (cam.isTwoShot) baseShot = `two-shot ${baseShot}`;
    enCamera.push(`${baseShot}, ${cam.angleEn}`);
    if (cam.hasDutch) enCamera.push(cam.dutchEn);
    enCamera.push(cam.facingEn);
    if (camMods.en.length) enCamera.push(...camMods.en);
  }
  const enSpatial = inc.spatialRelations !== false ? cam.spatialRelations.map((r) => r.en) : [];
  // Append 3D path & procedural action descriptions for visible scene objects
  if (inc.spatialRelations !== false && Array.isArray(state.objects)) {
    for (const o of state.objects) {
      if (!o.visible) continue;
      const oPaths = ensureOwnerPaths(o).filter((p) => p.enabled);
      if (oPaths.length > 0) {
        for (const p of oPaths) {
          const pd = describePathForPrompt(
            o.name,
            p,
            opts.camPos || camMeta.position,
            opts.camTarget || camMeta.target,
            o.motion?.type || 'none'
          );
          if (pd) enSpatial.push(pd.en);
        }
      } else if (o.type === 'mannequin' && o.pose && CINEMATIC_SINGLE_POSES[o.pose]) {
        enSpatial.push(`${o.name} ${CINEMATIC_SINGLE_POSES[o.pose].en}`);
      }
    }
  }
  const enComp = inc.composition !== false ? [cam.compEn, cam.aspectEn] : [];
  const enLens = inc.lensAndDof !== false ? [`shot on ${cam.optics.lensEn}`, cam.optics.dofEn] : [];
  const enLight = inc.lighting !== false ? [light.summaryEn, ...lightMods.en] : [];
  const enMotion = (isVideoModel && inc.motion !== false) ? [opts.motionOverrideEn || motion.en] : [];

  // Assemble ZH clauses
  const zhCamera = [];
  if (inc.shotAndAngle !== false) {
    let baseShotZh = cam.shotZh;
    if (cam.isOTS) baseShotZh = `過肩鏡頭（OTS）${baseShotZh}`;
    else if (cam.isTwoShot) baseShotZh = `雙人鏡頭（Two-Shot）${baseShotZh}`;
    zhCamera.push(`${baseShotZh}，${cam.angleZh}`);
    if (cam.hasDutch) zhCamera.push(cam.dutchZh);
    zhCamera.push(cam.facingZh);
    if (camMods.zh.length) zhCamera.push(...camMods.zh);
  }
  const zhSpatial = inc.spatialRelations !== false ? cam.spatialRelations.map((r) => r.zh) : [];
  if (inc.spatialRelations !== false && Array.isArray(state.objects)) {
    for (const o of state.objects) {
      if (!o.visible) continue;
      const oPaths = ensureOwnerPaths(o).filter((p) => p.enabled);
      if (oPaths.length > 0) {
        for (const p of oPaths) {
          const pd = describePathForPrompt(
            o.name,
            p,
            opts.camPos || camMeta.position,
            opts.camTarget || camMeta.target,
            o.motion?.type || 'none'
          );
          if (pd) zhSpatial.push(pd.zh);
        }
      } else if (o.type === 'mannequin' && o.pose && CINEMATIC_SINGLE_POSES[o.pose]) {
        zhSpatial.push(`${o.name}${CINEMATIC_SINGLE_POSES[o.pose].zh}`);
      }
    }
  }
  const zhComp = inc.composition !== false ? [cam.compZh, cam.aspectZh] : [];
  const zhLens = inc.lensAndDof !== false ? [`使用 ${cam.optics.lensZh}`, cam.optics.dofZh] : [];
  const zhLight = inc.lighting !== false ? [light.summaryZh, ...lightMods.zh] : [];
  const zhMotion = (isVideoModel && inc.motion !== false) ? [opts.motionOverrideZh || motion.zh] : [];

  let enText = '';
  let zhText = '';

  if (model === 'llm-spec') {
    const enLines = [
      `[Focus Subject]: ${subjectPrefix || cam.subjectName}`,
      enCamera.length ? `[Camera & Framing]: ${enCamera.join(', ')}` : '',
      enSpatial.length ? `[Scene Spatial Relations]: ${enSpatial.join('; ')}` : '',
      enComp.length ? `[Composition]: ${enComp.join(', ')}` : '',
      enLens.length ? `[Lens & Optics]: ${enLens.join(', ')}` : '',
      enLight.length ? `[Lighting & Shadows]: ${enLight.join(', ')}` : '',
      enMotion.length ? `[Camera Movement]: ${enMotion.join('; ')}` : '',
    ].filter(Boolean);
    const zhLines = [
      `【焦點主體】：${subjectPrefix || cam.subjectName}`,
      zhCamera.length ? `【機位與景別】：${zhCamera.join('，')}` : '',
      zhSpatial.length ? `【場景物件空間關係】：${zhSpatial.join('；')}` : '',
      zhComp.length ? `【構圖與畫幅】：${zhComp.join('，')}` : '',
      zhLens.length ? `【鏡頭光學與景深】：${zhLens.join('，')}` : '',
      zhLight.length ? `【燈光與陰影】：${zhLight.join('，')}` : '',
      zhMotion.length ? `【運鏡與動態】：${zhMotion.join('；')}` : '',
    ].filter(Boolean);
    enText = enLines.join('\n');
    zhText = zhLines.join('\n');
  } else if (model === 'ltx' || model === 'veo' || model === 'wan') {
    // Cinematic single-paragraph flow tailored for LTX-2.3, Wan 2.2, Gemini Flow / Veo
    const sentencesEn = [];
    const leadEn = [enCamera.join(', '), subjectPrefix ? `of ${subjectPrefix}` : ''].filter(Boolean).join(' ');
    if (leadEn) sentencesEn.push(capitalize(leadEn) + '.');
    if (enMotion.length) sentencesEn.push(`Camera movement: ${enMotion.join(', ')}.`);
    if (enSpatial.length) sentencesEn.push(`Spatial layout: ${enSpatial.join('; ')}.`);
    if (enComp.length || enLens.length) {
      sentencesEn.push(capitalize([...enComp, ...enLens].join(', ')) + '.');
    }
    if (enLight.length) sentencesEn.push(`Lighting: ${enLight.join(', ')}.`);
    enText = sentencesEn.join(' ');

    const sentencesZh = [];
    const leadZh = [subjectPrefix ? `畫面主體為${subjectPrefix}，` : '', zhCamera.join('，')].join('');
    if (leadZh) sentencesZh.push(leadZh + '。');
    if (zhMotion.length) sentencesZh.push(`運鏡方式：${zhMotion.join('，')}。`);
    if (zhSpatial.length) sentencesZh.push(`物件空間關係：${zhSpatial.join('；')}。`);
    if (zhComp.length || zhLens.length) {
      sentencesZh.push(`${[...zhComp, ...zhLens].join('，')}。`);
    }
    if (zhLight.length) sentencesZh.push(`燈光與陰影：${zhLight.join('，')}。`);
    zhText = sentencesZh.join('');
  } else {
    // Flux / Qwen photographic natural language
    const blocksEn = [];
    if (subjectPrefix) blocksEn.push(subjectPrefix);
    if (enCamera.length) blocksEn.push(enCamera.join(', '));
    if (enSpatial.length) blocksEn.push(enSpatial.join(', '));
    if (enComp.length) blocksEn.push(enComp.join(', '));
    if (enLens.length) blocksEn.push(enLens.join(', '));
    if (enLight.length) blocksEn.push(enLight.join(', '));
    enText = capitalize(blocksEn.join('. ')) + '.';

    const blocksZh = [];
    if (subjectPrefix) blocksZh.push(subjectPrefix);
    if (zhCamera.length) blocksZh.push(zhCamera.join('，'));
    if (zhSpatial.length) blocksZh.push(zhSpatial.join('；'));
    if (zhComp.length) blocksZh.push(zhComp.join('，'));
    if (zhLens.length) blocksZh.push(zhLens.join('，'));
    if (zhLight.length) blocksZh.push(zhLight.join('，'));
    zhText = blocksZh.join('。') + '。';
  }

  let output = enText;
  if (lang === 'zh') output = zhText;
  else if (lang === 'bilingual') {
    output = `${enText}\n\n---\n【中文對照】\n${zhText}`;
  }

  return { cam, light, motion, enText, zhText, output };
}

function capitalize(str) {
  if (!str) return '';
  return str.charAt(0).toUpperCase() + str.slice(1);
}

/**
 * Export All-Cameras Storyboard Prompt Sheet (CAM 1 ~ CAM N).
 */
export function buildAllCamerasStoryboard(state, runtime) {
  const modelLabel = MODEL_PRESETS[state.promptSettings?.model]?.label || 'Flux';
  const lines = [
    `# 分鏡提示詞表 — 全機位總覽 (${modelLabel})`,
    `> 畫面比例：${state.aspect} ｜ 機位總數：${state.cameras.length}`,
    '',
  ];

  state.cameras.forEach((camMeta, idx) => {
    const res = buildShotPrompt(camMeta, state, runtime);
    lines.push(`## Shot ${idx + 1}：${camMeta.name}`);
    lines.push(`- **景別 / 角度**：${res.cam.shotZh} ｜ ${res.cam.angleZh}`);
    lines.push(`- **鏡頭光學**：${res.cam.optics.focalMm}mm ｜ f/${res.cam.optics.aperture} ｜ 距離 ${res.cam.distanceM}m`);
    lines.push(`- **布光判斷**：${res.light.styleZh}（光比 ${res.light.ratioLabel}）`);
    lines.push('');
    lines.push('```text');
    lines.push(res.output);
    lines.push('```');
    lines.push('');
  });

  return lines.join('\n');
}

/**
 * Analyze dynamic object movements & camera cuts across old JSON timeline.
 */
export function buildTimelineSequenceStoryboard(engine, state, runtime) {
  const tl = state.timeline;
  const duration = tl?.duration || 8.0;
  const cuts = [...(tl?.cuts || [])].sort((a, b) => a.time - b.time);

  // Build shot intervals from cuts
  const intervals = [];
  if (cuts.length === 0) {
    intervals.push({ start: 0, end: duration, cameraId: state.activeCameraId });
  } else {
    if (cuts[0].time > 0.05) {
      intervals.push({ start: 0, end: cuts[0].time, cameraId: cuts[0].cameraId });
    }
    for (let i = 0; i < cuts.length; i++) {
      const start = cuts[i].time;
      const end = i + 1 < cuts.length ? cuts[i + 1].time : duration;
      if (end > start + 0.05) {
        intervals.push({ start, end, cameraId: cuts[i].cameraId });
      }
    }
  }

  const prevTime = tl.currentTime;
  const modelLabel = MODEL_PRESETS[state.promptSettings?.model]?.label || 'LTX-2.3';
  const lines = [
    `# 動態時間軸分鏡劇本提示詞表 (${modelLabel})`,
    `> 總時長：${duration.toFixed(1)}s ｜ 切鏡段數：${intervals.length} ｜ 畫面比例：${state.aspect}`,
    '',
  ];

  intervals.forEach((seg, idx) => {
    const camMeta = state.cameras.find((c) => c.id === seg.cameraId) || state.cameras[0];
    const midTime = (seg.start + seg.end) * 0.5;

    // Sample object movement from start to end of this cut interval
    const objMovesEn = [];
    const objMovesZh = [];
    for (const obj of state.objects) {
      if (obj.type === 'group' || obj.visible === false) continue;
      const startSample = sampleTargetKeyframes('object', obj.id, seg.start);
      const endSample = sampleTargetKeyframes('object', obj.id, seg.end);
      if (!startSample?.position || !endSample?.position) continue;

      const p0 = new THREE.Vector3(...startSample.position);
      const p1 = new THREE.Vector3(...endSample.position);
      const delta = new THREE.Vector3().subVectors(p1, p0);
      const distMoved = delta.length();

      const poseChangesEn = [];
      const poseChangesZh = [];
      if (startSample.poseLabel && endSample.poseLabel && startSample.poseLabel !== endSample.poseLabel) {
        const labelMap = { stand: '站立', sit: '坐下', wave: '揮手', think: '思考', run: '奔跑' };
        poseChangesEn.push(`transitions from ${startSample.poseLabel} to ${endSample.poseLabel}`);
        poseChangesZh.push(`姿勢從${labelMap[startSample.poseLabel] || startSample.poseLabel}切換為${labelMap[endSample.poseLabel] || endSample.poseLabel}`);
      } else if (startSample.poseData?.joints?.head && endSample.poseData?.joints?.head) {
        const headYawDiff = Math.abs((endSample.poseData.joints.head[1] || 0) - (startSample.poseData.joints.head[1] || 0));
        if (headYawDiff >= 15) {
          poseChangesEn.push('turns head noticeably');
          poseChangesZh.push('轉頭看往一側');
        }
      }

      if (distMoved < 0.06) {
        if (poseChangesEn.length) {
          objMovesEn.push(`"${obj.name}" ${poseChangesEn.join(' and ')}`);
          objMovesZh.push(`「${obj.name}」${poseChangesZh.join('並')}`);
        } else {
          objMovesEn.push(`"${obj.name}" remains stationary`);
          objMovesZh.push(`「${obj.name}」保持靜止`);
        }
      } else if (delta.y < -0.25) {
        const landed = p1.y <= 0.18;
        objMovesEn.push(
          landed
            ? `"${obj.name}" drops downward onto the floor and comes to a stop`
            : `"${obj.name}" falls downward through the air`
        );
        objMovesZh.push(
          landed
            ? `「${obj.name}」向下掉落至地板並靜止`
            : `「${obj.name}」持續向下墜落`
        );
      } else if (delta.y > 0.25) {
        objMovesEn.push(`"${obj.name}" rises upward`);
        objMovesZh.push(`「${obj.name}」向上升起`);
      } else {
        const dirEn = Math.abs(delta.x) > Math.abs(delta.z)
          ? (delta.x > 0 ? 'to the right' : 'to the left')
          : (delta.z > 0 ? 'closer toward the foreground' : 'further into the background');
        const dirZh = Math.abs(delta.x) > Math.abs(delta.z)
          ? (delta.x > 0 ? '向右移動' : '向左移動')
          : (delta.z > 0 ? '朝前景靠近' : '朝後景遠離');
        const extraEn = poseChangesEn.length ? ` and ${poseChangesEn.join(', ')}` : '';
        const extraZh = poseChangesZh.length ? `並${poseChangesZh.join('、')}` : '';
        objMovesEn.push(`"${obj.name}" moves ${dirEn} (${distMoved.toFixed(1)}m)${extraEn}`);
        objMovesZh.push(`「${obj.name}」${dirZh}（移動約 ${distMoved.toFixed(1)}m）${extraZh}`);
      }
    }

    // Apply mid-shot state in engine to get accurate spatial snapshot
    engine.applyTimelineAt(midTime);
    const pose = evaluateCameraPose(camMeta, midTime);
    const motionOverrideEn = objMovesEn.length
      ? `${describeCameraMotion(camMeta).en}; object action: ${objMovesEn.join(', ')}`
      : null;
    const motionOverrideZh = objMovesZh.length
      ? `${describeCameraMotion(camMeta).zh}；物件動態：${objMovesZh.join('，')}`
      : null;

    const res = buildShotPrompt(camMeta, state, runtime, {
      camPos: new THREE.Vector3(...pose.position),
      camTarget: new THREE.Vector3(...pose.target),
      motionOverrideEn,
      motionOverrideZh,
    });

    lines.push(`## Shot ${idx + 1} (${seg.start.toFixed(1)}s – ${seg.end.toFixed(1)}s) — ${camMeta.name}`);
    lines.push(`- **景別 / 角度**：${res.cam.shotZh} ｜ ${res.cam.angleZh} ｜ ${res.cam.optics.focalMm}mm`);
    if (objMovesZh.length) {
      lines.push(`- **偵測到物件動態**：${objMovesZh.join('；')}`);
    }
    lines.push('');
    lines.push('```text');
    lines.push(res.output);
    lines.push('```');
    lines.push('');
  });

  // Restore original playhead time
  engine.applyTimelineAt(prevTime);
  return lines.join('\n');
}
