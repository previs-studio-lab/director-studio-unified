import * as THREE from 'three';
import { store, genId } from './state.js';
import { MANNEQUIN_POSES } from './mannequin.js';
import { CINEMATIC_SINGLE_POSES, ensureMotionClips } from './proceduralActions.js';

const DEG = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

/**
 * Permanent Custom Pose, Dynamic Action & Multi-Character Group Action Library Manager (v2.0)
 * Persists to `library/custom_library.json` (or user-chosen path) via server.py `/api/library`
 * so static poses, single-actor dynamic actions, and anchor-relative multi-actor group actions
 * are reusable across ALL projects and directly callable by AI models (Ollama & online LLMs).
 */

const LOCAL_LIBRARY_STORAGE_KEY = 'director_studio_custom_library_v1';

const customLibraryState = {
  loaded: false,
  libraryPath: '',
  storageMode: 'server', // 'server' | 'localStorage'
  staticPoses: {},
  dynamicActions: {},
  groupActions: {},
  lastAppliedGroup: null,
};

function readLocalStorageLibrary() {
  try {
    const raw = localStorage.getItem(LOCAL_LIBRARY_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') return parsed;
  } catch {
    // Ignore parse / privacy errors
  }
  return null;
}

function writeLocalStorageLibrary(payload) {
  try {
    localStorage.setItem(LOCAL_LIBRARY_STORAGE_KEY, JSON.stringify(payload));
    return true;
  } catch (err) {
    console.warn('localStorage 動作庫寫入失敗（可能容量已滿）：', err);
    return false;
  }
}

const syncedCustomPoseKeys = new Set();

function syncStaticPosesIntoRegistries() {
  // Purge stale keys from previous library before syncing current poses
  for (const oldKey of syncedCustomPoseKeys) {
    if (!customLibraryState.staticPoses[oldKey]) {
      delete MANNEQUIN_POSES[oldKey];
      delete CINEMATIC_SINGLE_POSES[oldKey];
      syncedCustomPoseKeys.delete(oldKey);
    }
  }
  for (const [key, pose] of Object.entries(customLibraryState.staticPoses)) {
    if (!pose || !pose.joints) continue;
    MANNEQUIN_POSES[key] = pose;
    CINEMATIC_SINGLE_POSES[key] = pose;
    syncedCustomPoseKeys.add(key);
  }
}

export function getCustomLibrary() {
  return customLibraryState;
}

export async function loadCustomLibrary() {
  try {
    const resp = await fetch('/api/library', { cache: 'no-store' });
    if (resp.ok) {
      const data = await resp.json();
      if (data?.ok && data.library) {
        customLibraryState.storageMode = 'server';
        customLibraryState.libraryPath = data.path || '';
        customLibraryState.staticPoses = data.library.staticPoses || {};
        customLibraryState.dynamicActions = data.library.dynamicActions || {};
        customLibraryState.groupActions = data.library.groupActions || {};
        customLibraryState.loaded = true;
        syncStaticPosesIntoRegistries();
        store.emit('library:changed');
        store.emit('inspector:refresh');
        return customLibraryState;
      }
    }
  } catch {
    // Static / GitHub Pages mode: fall back to browser localStorage
  }

  customLibraryState.storageMode = 'localStorage';
  customLibraryState.libraryPath = '瀏覽器本機儲存 (localStorage · 可點「另存整個動作庫」匯出 .json 備份)';
  const localLib = readLocalStorageLibrary();
  if (localLib) {
    customLibraryState.staticPoses = localLib.staticPoses || {};
    customLibraryState.dynamicActions = localLib.dynamicActions || {};
    customLibraryState.groupActions = localLib.groupActions || {};
  }
  customLibraryState.loaded = true;
  syncStaticPosesIntoRegistries();
  store.emit('library:changed');
  store.emit('inspector:refresh');
  return customLibraryState;
}

async function persistCustomLibrary() {
  const payload = {
    version: 2,
    staticPoses: customLibraryState.staticPoses,
    dynamicActions: customLibraryState.dynamicActions,
    groupActions: customLibraryState.groupActions,
  };

  if (customLibraryState.storageMode === 'server') {
    try {
      const resp = await fetch('/api/library', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      let data = null;
      try {
        data = await resp.json();
      } catch {
        data = null;
      }
      if (resp.ok && data?.ok) {
        if (data.path) customLibraryState.libraryPath = data.path;
        store.emit('library:changed');
        store.emit('inspector:refresh');
        return data.library;
      }
      if (resp.status !== 404 && resp.status !== 405) {
        throw new Error(data?.error || '儲存自訂動作庫失敗');
      }
    } catch (err) {
      // Network error or static hosting (404/405): seamlessly fall back to localStorage
      if (err && err.message === '儲存自訂動作庫失敗') throw err;
    }
  }

  customLibraryState.storageMode = 'localStorage';
  customLibraryState.libraryPath = '瀏覽器本機儲存 (localStorage · 可點「另存整個動作庫」匯出 .json 備份)';
  const ok = writeLocalStorageLibrary(payload);
  if (!ok) {
    throw new Error('瀏覽器本機儲存空間不足，請改用「另存整個動作庫」匯出 .json 備份');
  }
  store.emit('library:changed');
  store.emit('inspector:refresh');
  return payload;
}

/**
 * Open native OS Save/Select dialog via server.py to change the permanent library JSON location.
 */
export async function pickLibrarySavePath() {
  if (customLibraryState.storageMode === 'localStorage') {
    throw new Error('純網頁 / iPad 模式自動存於瀏覽器本機空間，請改用「另存整個動作庫」下載 .json 備份');
  }
  const resp = await fetch('/api/library/pick-path', { method: 'POST' });
  let data = null;
  try {
    data = await resp.json();
  } catch {
    data = null;
  }
  if (resp.status === 404 || resp.status === 405 || data?.error === 'Unknown API endpoint') {
    throw new Error('純網頁模式不支援本機資料夾視窗，請改用「另存整個動作庫」匯出 .json');
  }
  if (!resp.ok || !data?.ok) {
    throw new Error(data?.error || '無法開啟儲存位置視窗');
  }
  if (data.cancelled) return { cancelled: true, path: data.path || customLibraryState.libraryPath };
  customLibraryState.libraryPath = data.path || '';
  if (data.library) {
    customLibraryState.staticPoses = data.library.staticPoses || {};
    customLibraryState.dynamicActions = data.library.dynamicActions || {};
    customLibraryState.groupActions = data.library.groupActions || {};
    syncStaticPosesIntoRegistries();
  }
  store.emit('library:changed');
  store.emit('inspector:refresh');
  return { cancelled: false, path: customLibraryState.libraryPath };
}

/**
 * Save any single pose, dynamic action, or full library JSON to a user-chosen folder & filename.
 * Uses Chrome/Edge native showSaveFilePicker when available, falling back to browser download.
 */
export async function saveJsonFileAs(suggestedName, obj) {
  const safeName = String(suggestedName || 'pose')
    .replace(/[\\/:*?"<>|]+/g, '_')
    .trim() || 'pose';
  const fileName = safeName.toLowerCase().endsWith('.json') ? safeName : `${safeName}.json`;
  const text = JSON.stringify(obj, null, 2);

  if (typeof window.showSaveFilePicker === 'function') {
    try {
      const handle = await window.showSaveFilePicker({
        suggestedName: fileName,
        types: [
          {
            description: 'JSON 動作檔',
            accept: { 'application/json': ['.json'] },
          },
        ],
      });
      const writable = await handle.createWritable();
      await writable.write(text);
      await writable.close();
      return { saved: true, name: handle.name || fileName };
    } catch (err) {
      if (err?.name === 'AbortError') return { saved: false, cancelled: true };
      throw err;
    }
  }

  const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { saved: true, name: fileName };
}

function slugifyId(name, prefix) {
  const ascii = String(name || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (ascii.length >= 2) return ascii;
  return `${prefix}_${Date.now().toString(36).slice(-5)}`;
}

/**
 * Save current mannequin pose permanently into the Static Pose Library.
 */
export async function saveCustomStaticPose(label, poseData, opts = {}) {
  const cleanLabel = String(label || '').trim();
  if (!cleanLabel) throw new Error('請輸入動作名稱');
  const key = opts.key || slugifyId(cleanLabel, 'pose');
  const roundedJoints = {};
  for (const [jName, deg] of Object.entries(poseData.joints || {})) {
    roundedJoints[jName] = [
      Math.round(deg[0] || 0),
      Math.round(deg[1] || 0),
      Math.round(deg[2] || 0),
    ];
  }
  const entry = {
    category: opts.category || 'custom',
    label: cleanLabel,
    en: opts.en || cleanLabel,
    zh: opts.zh || cleanLabel,
    hipsY: Number((poseData.hipsY ?? 0.96).toFixed(2)),
    joints: roundedJoints,
  };
  const prev = customLibraryState.staticPoses[key];
  customLibraryState.staticPoses[key] = entry;
  syncStaticPosesIntoRegistries();
  try {
    await persistCustomLibrary();
  } catch (err) {
    if (prev) customLibraryState.staticPoses[key] = prev;
    else delete customLibraryState.staticPoses[key];
    syncStaticPosesIntoRegistries();
    throw err;
  }
  return { key, entry };
}

export async function saveImportedDynamicAction(actionObj) {
  if (!actionObj || !Array.isArray(actionObj.frames) || !actionObj.frames.length) {
    throw new Error('動態動作資料無效（缺少影格）');
  }
  const label = String(actionObj.label || '匯入動態動作').trim();
  const key = slugifyId(actionObj.key || label, 'mocap');
  const entry = {
    label,
    en: actionObj.en || label,
    zh: actionObj.zh || label,
    duration: Number((actionObj.duration || actionObj.frames[actionObj.frames.length - 1]?.t || 1).toFixed(2)),
    frames: actionObj.frames,
  };
  const prev = customLibraryState.dynamicActions[key];
  customLibraryState.dynamicActions[key] = entry;
  try {
    await persistCustomLibrary();
  } catch (err) {
    if (prev) customLibraryState.dynamicActions[key] = prev;
    else delete customLibraryState.dynamicActions[key];
    throw err;
  }
  return { key, entry };
}

export async function saveImportedStaticPose(poseObj) {
  if (!poseObj || !poseObj.joints) {
    throw new Error('姿勢資料無效');
  }
  const label = String(poseObj.label || '擷取姿勢').trim();
  const key = slugifyId(poseObj.key || label, 'pose');
  const entry = {
    category: 'custom',
    label,
    en: poseObj.en || label,
    zh: poseObj.zh || label,
    hipsY: typeof poseObj.hipsY === 'number' ? poseObj.hipsY : 0.96,
    joints: poseObj.joints,
  };
  const prev = customLibraryState.staticPoses[key];
  customLibraryState.staticPoses[key] = entry;
  syncStaticPosesIntoRegistries();
  try {
    await persistCustomLibrary();
  } catch (err) {
    if (prev) customLibraryState.staticPoses[key] = prev;
    else delete customLibraryState.staticPoses[key];
    syncStaticPosesIntoRegistries();
    throw err;
  }
  return { key, entry };
}

export async function deleteCustomStaticPose(key) {
  const prev = customLibraryState.staticPoses[key];
  if (!prev) return;
  delete customLibraryState.staticPoses[key];
  syncStaticPosesIntoRegistries();
  try {
    await persistCustomLibrary();
  } catch (err) {
    customLibraryState.staticPoses[key] = prev;
    syncStaticPosesIntoRegistries();
    throw err;
  }
}

/**
 * Batch-import Grok-generated or exported JSON poses into Static Pose Library.
 */
export async function importCustomPosesJSON(jsonStr, fallbackName = '') {
  const parsed = JSON.parse(jsonStr);
  let count = 0;
  const usedKeys = new Set();

  const makeUniqueKey = (rawKey, prefix, idx = 0) => {
    let k = rawKey || slugifyId('', prefix);
    if (usedKeys.has(k)) {
      let n = idx + 2;
      while (usedKeys.has(`${k}_${n}`)) n++;
      k = `${k}_${n}`;
    }
    usedKeys.add(k);
    return k;
  };

  const ingestSingleItem = (item, explicitKey = '', idx = 0) => {
    if (!item || typeof item !== 'object') return false;
    let added = false;

    // Static pose: { label?, hipsY?, joints: {...} }
    if (item.joints && typeof item.joints === 'object' && !Array.isArray(item.frames) && !Array.isArray(item.roles)) {
      const label = item.label || item.zh || item.en || explicitKey || fallbackName || '匯入動作';
      const baseKey = explicitKey || item.key || item.id || slugifyId(item.en || label, 'pose');
      const key = makeUniqueKey(baseKey, 'pose', idx);
      customLibraryState.staticPoses[key] = {
        category: item.category || 'custom',
        label,
        en: item.en || label,
        zh: item.zh || label,
        hipsY: typeof item.hipsY === 'number' ? item.hipsY : 0.96,
        joints: item.joints,
      };
      count += 1;
      added = true;
    }

    // Single-character dynamic action: { label?, duration?, frames: [...] }
    if (Array.isArray(item.frames) && item.frames.length) {
      const label = item.label || item.zh || item.en || explicitKey || fallbackName || '匯入動態動作';
      const baseKey = explicitKey || item.key || item.id || slugifyId(item.en || label, 'act');
      const key = makeUniqueKey(baseKey, 'act', idx);
      customLibraryState.dynamicActions[key] = {
        label,
        en: item.en || label,
        zh: item.zh || label,
        duration: typeof item.duration === 'number' ? item.duration : (item.frames[item.frames.length - 1]?.t || 1),
        frames: item.frames,
      };
      count += 1;
      added = true;
    }

    // Multi-character group action: { label?, roles: [...] }
    if (Array.isArray(item.roles) && item.roles.length >= 2) {
      const label = item.label || item.zh || item.en || explicitKey || fallbackName || '匯入多人動作';
      const baseKey = explicitKey || item.key || item.id || slugifyId(item.en || label, 'grp_act');
      const key = makeUniqueKey(baseKey, 'grp_act', idx);
      const maxT = item.roles.reduce((mx, r) => {
        const last = r?.frames?.[r.frames.length - 1]?.t || 0;
        return Math.max(mx, last);
      }, 0);
      customLibraryState.groupActions[key] = {
        label,
        en: item.en || label,
        zh: item.zh || label,
        roleCount: item.roleCount || item.roles.length,
        duration: typeof item.duration === 'number' ? item.duration : Math.max(0.5, maxT),
        roles: item.roles,
      };
      count += 1;
      added = true;
    }

    return added;
  };

  // Case 0: Root is a JSON Array of static poses, dynamic actions, and/or group actions
  if (Array.isArray(parsed)) {
    parsed.forEach((item, idx) => ingestSingleItem(item, '', idx));
  } else if (parsed && typeof parsed === 'object') {
    // Case 1 / 2 / 2b: Root object itself is a single pose, dynamic action, or group action
    const consumedRoot = ingestSingleItem(parsed, '', 0);

    // Case 3: Dictionary of static poses (either top-level or inside parsed.staticPoses)
    const source = parsed.staticPoses && typeof parsed.staticPoses === 'object' ? parsed.staticPoses : parsed;
    if (!consumedRoot && source && typeof source === 'object') {
      let idx = 0;
      for (const [k, v] of Object.entries(source)) {
        if (k === 'staticPoses' || k === 'dynamicActions' || k === 'groupActions') continue;
        if (v && typeof v === 'object') {
          ingestSingleItem(v, k, idx++);
        }
      }
    }

    // Case 4: Also import dynamicActions dictionary if present
    if (parsed.dynamicActions && typeof parsed.dynamicActions === 'object') {
      let idx = 0;
      for (const [k, v] of Object.entries(parsed.dynamicActions)) {
        if (!v || !Array.isArray(v.frames) || !v.frames.length) continue;
        const key = makeUniqueKey(k, 'act', idx++);
        customLibraryState.dynamicActions[key] = v;
        count += 1;
      }
    }

    // Case 5: Also import groupActions dictionary if present
    if (parsed.groupActions && typeof parsed.groupActions === 'object') {
      let idx = 0;
      for (const [k, v] of Object.entries(parsed.groupActions)) {
        if (!v || !Array.isArray(v.roles) || v.roles.length < 2) continue;
        const key = makeUniqueKey(k, 'grp_act', idx++);
        customLibraryState.groupActions[key] = v;
        count += 1;
      }
    }
  }
  if (count === 0) throw new Error('JSON 內沒有找到有效的 joints / frames / roles 動作資料');
  syncStaticPosesIntoRegistries();
  await persistCustomLibrary();
  return count;
}

/**
 * Capture all pose keyframes currently on `objId` (normalized to start at t=0)
 * and save permanently into the Dynamic Action Library.
 */
export async function saveCustomDynamicActionFromObject(objId, label, opts = {}) {
  const cleanLabel = String(label || '').trim();
  if (!cleanLabel) throw new Error('請輸入動態動作名稱');

  const kfs = (store.state.timeline.keyframes || [])
    .filter((k) => k.targetType === 'object' && k.targetId === objId && k.poseData)
    .sort((a, b) => a.time - b.time);

  if (kfs.length < 2) {
    throw new Error('此人偶在時間軸上至少需要 2 個姿勢關鍵影格才能存成動態動作');
  }

  const t0 = kfs[0].time;
  const frames = kfs.map((k) => {
    const roundedJoints = {};
    for (const [jName, deg] of Object.entries(k.poseData.joints || {})) {
      roundedJoints[jName] = [
        Math.round(deg[0] || 0),
        Math.round(deg[1] || 0),
        Math.round(deg[2] || 0),
      ];
    }
    return {
      t: Number(Math.max(0, k.time - t0).toFixed(2)),
      poseData: {
        hipsY: Number((k.poseData.hipsY ?? 0.96).toFixed(2)),
        joints: roundedJoints,
      },
    };
  });

  const duration = Math.max(0.2, Number(frames[frames.length - 1].t.toFixed(2)));
  const key = opts.key || slugifyId(cleanLabel, 'act');
  const entry = {
    label: cleanLabel,
    en: opts.en || cleanLabel,
    zh: opts.zh || cleanLabel,
    duration,
    frames,
  };
  customLibraryState.dynamicActions[key] = entry;
  await persistCustomLibrary();
  return { key, entry };
}

export async function deleteCustomDynamicAction(key) {
  const prev = customLibraryState.dynamicActions[key];
  if (!prev) return;
  delete customLibraryState.dynamicActions[key];
  try {
    await persistCustomLibrary();
  } catch (err) {
    customLibraryState.dynamicActions[key] = prev;
    throw err;
  }
}

/**
 * Stamp a saved Dynamic Action template onto `objId`'s timeline starting at `startTime`,
 * keeping the mannequin's current world position/rotation/scale!
 */
export function applyDynamicActionToMannequin(objId, actionKey, startTime, speed = 1.0, engine = null) {
  const action = customLibraryState.dynamicActions[actionKey];
  const objMeta = store.state.objects.find((o) => o.id === objId);
  const rt = store.runtime.objects.get(objId);
  if (!action || !objMeta || !rt?.mesh || !rt.mannequin) return false;

  const spd = Math.max(0.2, Math.min(4.0, Number(speed) || 1.0));
  const baseStart = Math.max(0, Number((startTime ?? store.state.timeline.currentTime).toFixed(2)));
  const dur = store.state.timeline.duration || 8;
  const pos = [
    Number(rt.mesh.position.x.toFixed(4)),
    Number(rt.mesh.position.y.toFixed(4)),
    Number(rt.mesh.position.z.toFixed(4)),
  ];
  const rot = [
    Number(rt.mesh.rotation.x.toFixed(4)),
    Number(rt.mesh.rotation.y.toFixed(4)),
    Number(rt.mesh.rotation.z.toFixed(4)),
  ];
  const scl = [
    Number(rt.mesh.scale.x.toFixed(4)),
    Number(rt.mesh.scale.y.toFixed(4)),
    Number(rt.mesh.scale.z.toFixed(4)),
  ];

  const kfs = store.state.timeline.keyframes;
  let maxEnd = baseStart;
  for (const frame of action.frames || []) {
    const t = Number((baseStart + (frame.t || 0) / spd).toFixed(2));
    if (t > maxEnd) maxEnd = t;
    const payload = {
      id: genId('kf'),
      time: t,
      targetType: 'object',
      targetId: objId,
      color: objMeta.color || '#ef4444',
      position: [...pos],
      rotation: [...rot],
      scale: [...scl],
      poseData: structuredClone(frame.poseData),
      poseLabel: action.label || actionKey,
    };
    const existingIdx = kfs.findIndex(
      (k) => k.targetType === 'object' && k.targetId === objId && Math.abs(k.time - t) < 0.06
    );
    if (existingIdx >= 0) {
      kfs[existingIdx] = { ...payload, id: kfs[existingIdx].id };
    } else {
      kfs.push(payload);
    }
  }

  // Auto-expand timeline duration if the stamped action goes beyond current duration
  if (maxEnd > dur) {
    store.state.timeline.duration = Math.ceil(maxEnd);
  }

  kfs.sort((a, b) => a.time - b.time);
  if (action.frames?.[0]?.poseData) {
    rt.mannequin.loadPoseData(action.frames[0].poseData);
  }
  if (engine) {
    engine.evaluateAtTime(baseStart, 0, false, true);
    engine.commitHistory();
  }
  store.emit('timeline:changed');
  return true;
}

/**
 * Capture 2+ selected mannequins' coordinated positions, rotations, and joint poses
 * in Anchor-Relative coordinates (relative to Role 1's initial position & Y-yaw),
 * and save permanently into the Multi-Character Group Action Library.
 */
export async function saveCustomGroupActionFromSelection(objIds, label, opts = {}) {
  const cleanLabel = String(label || '').trim();
  if (!cleanLabel) throw new Error('請輸入多人動作名稱');

  const mannequinIds = (objIds || []).filter((id) => {
    const o = store.state.objects.find((x) => x.id === id);
    return o && o.type === 'mannequin' && store.runtime.objects.has(id);
  });
  if (mannequinIds.length < 2) {
    throw new Error('請至少按住 Ctrl/Shift 選取 2 隻以上的人偶，再儲存為多人互動動作');
  }

  // Collect keyframes for each selected mannequin
  const allKfsByActor = mannequinIds.map((id) =>
    (store.state.timeline.keyframes || [])
      .filter((k) => k.targetType === 'object' && k.targetId === id)
      .sort((a, b) => a.time - b.time)
  );

  // Earliest timestamp across all selected mannequins (0 if none have keyframes yet)
  let t0 = Infinity;
  for (const list of allKfsByActor) {
    if (list.length > 0 && list[0].time < t0) t0 = list[0].time;
  }
  if (!Number.isFinite(t0)) t0 = 0;

  // Build Anchor Frame from Role 1's first keyframe (or current transform)
  const anchorRt = store.runtime.objects.get(mannequinIds[0]);
  const anchorFirstKf = allKfsByActor[0][0];
  const anchorPosArr = anchorFirstKf?.position || [
    anchorRt.mesh.position.x,
    anchorRt.mesh.position.y,
    anchorRt.mesh.position.z,
  ];
  const anchorRotArr = anchorFirstKf?.rotation || [
    anchorRt.mesh.rotation.x,
    anchorRt.mesh.rotation.y,
    anchorRt.mesh.rotation.z,
  ];
  const anchorYaw = anchorRotArr[1] || 0;
  const anchorPos = new THREE.Vector3(anchorPosArr[0] || 0, anchorPosArr[1] || 0, anchorPosArr[2] || 0);
  const anchorQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, anchorYaw, 0, 'XYZ'));
  const invAnchorQuat = anchorQuat.clone().invert();

  const roundPose = (poseData) => {
    const roundedJoints = {};
    for (const [jName, deg] of Object.entries(poseData?.joints || {})) {
      roundedJoints[jName] = [
        Math.round(deg[0] || 0),
        Math.round(deg[1] || 0),
        Math.round(deg[2] || 0),
      ];
    }
    return {
      hipsY: Number((poseData?.hipsY ?? 0.96).toFixed(2)),
      joints: roundedJoints,
    };
  };

  let maxDur = 0;
  const roles = mannequinIds.map((id, idx) => {
    const meta = store.state.objects.find((o) => o.id === id);
    const rt = store.runtime.objects.get(id);
    const kfs = allKfsByActor[idx];
    const sourceFrames = kfs.length
      ? kfs
      : [
          {
            time: t0,
            position: [rt.mesh.position.x, rt.mesh.position.y, rt.mesh.position.z],
            rotation: [rt.mesh.rotation.x, rt.mesh.rotation.y, rt.mesh.rotation.z],
            poseData: rt.mannequin.serializePose(),
          },
        ];

    const frames = sourceFrames.map((k) => {
      const relT = Number(Math.max(0, k.time - t0).toFixed(2));
      if (relT > maxDur) maxDur = relT;
      const pVec = new THREE.Vector3(...(k.position || [0, 0, 0]))
        .sub(anchorPos)
        .applyQuaternion(invAnchorQuat);
      const qWorld = new THREE.Quaternion().setFromEuler(
        new THREE.Euler(...(k.rotation || [0, 0, 0]), 'XYZ')
      );
      const qRel = invAnchorQuat.clone().multiply(qWorld);
      const eRel = new THREE.Euler().setFromQuaternion(qRel, 'XYZ');
      return {
        t: relT,
        relPos: [Number(pVec.x.toFixed(3)), Number(pVec.y.toFixed(3)), Number(pVec.z.toFixed(3))],
        relRot: [
          Math.round(eRel.x * RAD2DEG),
          Math.round(eRel.y * RAD2DEG),
          Math.round(eRel.z * RAD2DEG),
        ],
        poseData: roundPose(k.poseData || rt.mannequin.serializePose()),
      };
    });

    return {
      roleName: meta?.name || `角色 ${idx + 1}`,
      frames,
    };
  });

  const duration = Math.max(0.5, Number(maxDur.toFixed(2)));
  const key = opts.key || slugifyId(cleanLabel, 'grp_act');
  const entry = {
    label: cleanLabel,
    en: opts.en || cleanLabel,
    zh: opts.zh || cleanLabel,
    roleCount: roles.length,
    duration,
    roles,
  };
  const prev = customLibraryState.groupActions[key];
  customLibraryState.groupActions[key] = entry;
  try {
    await persistCustomLibrary();
  } catch (err) {
    if (prev) customLibraryState.groupActions[key] = prev;
    else delete customLibraryState.groupActions[key];
    throw err;
  }
  return { key, entry };
}

export async function saveImportedGroupAction(groupObj) {
  if (!groupObj || !Array.isArray(groupObj.roles) || groupObj.roles.length < 2) {
    throw new Error('多人動作資料無效（至少需要 2 名角色）');
  }
  const label = String(groupObj.label || '匯入多人動作').trim();
  const key = slugifyId(groupObj.key || label, 'grp_mocap');
  const entry = {
    label,
    en: groupObj.en || label,
    zh: groupObj.zh || label,
    roleCount: groupObj.roles.length,
    duration: Number((groupObj.duration || 2.0).toFixed(2)),
    roles: groupObj.roles,
  };
  const prev = customLibraryState.groupActions[key];
  customLibraryState.groupActions[key] = entry;
  try {
    await persistCustomLibrary();
  } catch (err) {
    if (prev) customLibraryState.groupActions[key] = prev;
    else delete customLibraryState.groupActions[key];
    throw err;
  }
  return { key, entry };
}

export async function deleteCustomGroupAction(key) {
  const prev = customLibraryState.groupActions[key];
  if (!prev) return;
  delete customLibraryState.groupActions[key];
  try {
    await persistCustomLibrary();
  } catch (err) {
    customLibraryState.groupActions[key] = prev;
    throw err;
  }
}

/**
 * Stamp a Multi-Character Group Action onto selected mannequins at `startTime` (with `speed`).
 * - Anchor is Role 1's current position & Y-yaw (or scene origin if 0 mannequins selected).
 * - Automatically spawns missing mannequins if fewer than `action.roles.length` are selected!
 */
export function applyGroupActionToSelection(
  actionKey,
  selectedObjIds = [],
  startTime = null,
  speed = 1.0,
  engine = null,
  opts = {}
) {
  const action = customLibraryState.groupActions[actionKey];
  if (!action || !Array.isArray(action.roles) || action.roles.length < 2 || !engine) {
    return null;
  }

  const spd = Math.max(0.2, Math.min(4.0, Number(speed) || 1.0));
  const baseStart = Math.max(0, Number((startTime ?? store.state.timeline.currentTime).toFixed(2)));
  const dur = store.state.timeline.duration || 8;

  // Filter selected IDs to valid mannequins in exact user-selected order
  const actorIds = [];
  for (const id of selectedObjIds || []) {
    const o = store.state.objects.find((x) => x.id === id);
    if (o && o.type === 'mannequin' && store.runtime.objects.has(id) && !actorIds.includes(id)) {
      actorIds.push(id);
    }
  }

  // Determine Anchor position & Y-yaw
  let anchorPos = new THREE.Vector3(0, 0, 0);
  let anchorYawRad = 0;
  if (Array.isArray(opts.anchorPos) && opts.anchorPos.length >= 3) {
    anchorPos.set(opts.anchorPos[0] || 0, opts.anchorPos[1] || 0, opts.anchorPos[2] || 0);
    anchorYawRad = ((opts.anchorYawDeg || 0) * DEG);
  } else if (actorIds.length > 0) {
    const firstRt = store.runtime.objects.get(actorIds[0]);
    if (firstRt?.mesh) {
      firstRt.mesh.updateWorldMatrix(true, false);
      firstRt.mesh.getWorldPosition(anchorPos);
      const qW = new THREE.Quaternion();
      firstRt.mesh.getWorldQuaternion(qW);
      const eW = new THREE.Euler().setFromQuaternion(qW, 'YXZ');
      anchorYawRad = eW.y || 0;
    }
  }

  const anchorQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, anchorYawRad, 0, 'XYZ'));

  // Smart Auto-Spawn: automatically add missing mannequins if user selected fewer than needed!
  let spawnedCount = 0;
  while (actorIds.length < action.roles.length) {
    const roleIdx = actorIds.length;
    const roleSpec = action.roles[roleIdx];
    const newId = engine.addMannequin({
      name: `${roleSpec?.roleName || `角色 ${roleIdx + 1}`}`,
      pose: 'stand',
      silent: true,
    });
    actorIds.push(newId);
    spawnedCount += 1;
  }

  const assignedIds = actorIds.slice(0, action.roles.length);
  const kfs = store.state.timeline.keyframes;
  let maxEnd = baseStart;
  const enableAutoWalk = opts.autoWalk !== undefined ? Boolean(opts.autoWalk) : true;
  const enableFaceActor = opts.enableFaceActor !== undefined ? Boolean(opts.enableFaceActor) : true;

  // Pass 1: Precompute world positions & orientations for every role's frames
  const roleWorldFrames = action.roles.map((role) =>
    (role.frames || []).map((frame) => {
      const t = Number((baseStart + (frame.t || 0) / spd).toFixed(2));
      if (t > maxEnd) maxEnd = t;
      const relP = frame.relPos || [0, 0, 0];
      const relR = frame.relRot || [0, 0, 0];
      const worldP = new THREE.Vector3(relP[0] || 0, relP[1] || 0, relP[2] || 0)
        .applyQuaternion(anchorQuat)
        .add(anchorPos);
      const qRel = new THREE.Quaternion().setFromEuler(
        new THREE.Euler((relR[0] || 0) * DEG, (relR[1] || 0) * DEG, (relR[2] || 0) * DEG, 'XYZ')
      );
      const qWorld = anchorQuat.clone().multiply(qRel);
      const eWorld = new THREE.Euler().setFromQuaternion(qWorld, 'XYZ');
      return { t, worldP, eWorld, frame };
    })
  );

  // Helper to resolve `faceActor` reference (roleName, index, "A"/"B"/"C", or "role1"/"role2")
  const resolveRoleIndex = (ref, selfIdx) => {
    if (ref === null || ref === undefined || ref === '') return -1;
    if (typeof ref === 'number' && ref >= 0 && ref < action.roles.length && ref !== selfIdx) return ref;
    const s = String(ref).trim().toLowerCase();
    const byName = action.roles.findIndex((r, idx) => idx !== selfIdx && String(r.roleName || '').trim().toLowerCase() === s);
    if (byName >= 0) return byName;
    if (/^[a-z]$/.test(s)) {
      const idx = s.charCodeAt(0) - 97;
      if (idx >= 0 && idx < action.roles.length && idx !== selfIdx) return idx;
    }
    const m = s.match(/(\d+)/);
    if (m) {
      const idx = parseInt(m[1], 10) - 1;
      if (idx >= 0 && idx < action.roles.length && idx !== selfIdx) return idx;
    }
    return -1;
  };

  const sampleRolePosAt = (targetRoleIdx, t) => {
    const list = roleWorldFrames[targetRoleIdx];
    if (!list || !list.length) return null;
    if (t <= list[0].t) return list[0].worldP;
    if (t >= list[list.length - 1].t) return list[list.length - 1].worldP;
    for (let i = 0; i < list.length - 1; i++) {
      if (t >= list[i].t && t <= list[i + 1].t) {
        const span = Math.max(1e-4, list[i + 1].t - list[i].t);
        const a = (t - list[i].t) / span;
        return list[i].worldP.clone().lerp(list[i + 1].worldP, a);
      }
    }
    return list[0].worldP;
  };

  // Pass 2: Stamp keyframes (with optional faceActor yaw override) & optional autoWalk motion clips
  for (let rIdx = 0; rIdx < action.roles.length; rIdx++) {
    const role = action.roles[rIdx];
    const actorId = assignedIds[rIdx];
    const objMeta = store.state.objects.find((o) => o.id === actorId);
    const rt = store.runtime.objects.get(actorId);
    if (!objMeta || !rt?.mesh || !rt.mannequin) continue;

    const scl = [
      Number(rt.mesh.scale.x.toFixed(4)),
      Number(rt.mesh.scale.y.toFixed(4)),
      Number(rt.mesh.scale.z.toFixed(4)),
    ];

    const wFrames = roleWorldFrames[rIdx];
    for (const wf of wFrames) {
      const { t, worldP, eWorld, frame } = wf;

      if (enableFaceActor) {
        const faceSpec = frame.faceActor !== undefined ? frame.faceActor : role.faceActor;
        const targetIdx = resolveRoleIndex(faceSpec, rIdx);
        if (targetIdx >= 0) {
          const targetP = sampleRolePosAt(targetIdx, t);
          if (targetP) {
            const dx = targetP.x - worldP.x;
            const dz = targetP.z - worldP.z;
            if (dx * dx + dz * dz > 1e-4) {
              eWorld.y = Math.atan2(dx, dz);
            }
          }
        }
      }

      const payload = {
        id: genId('kf'),
        time: t,
        targetType: 'object',
        targetId: actorId,
        color: objMeta.color || '#ef4444',
        position: [Number(worldP.x.toFixed(4)), Number(worldP.y.toFixed(4)), Number(worldP.z.toFixed(4))],
        rotation: [Number(eWorld.x.toFixed(4)), Number(eWorld.y.toFixed(4)), Number(eWorld.z.toFixed(4))],
        scale: [...scl],
        poseData: frame.poseData ? structuredClone(frame.poseData) : rt.mannequin.serializePose(),
        poseLabel: `${action.label || actionKey} (${role.roleName || `R${rIdx + 1}`})`,
      };

      const existingIdx = kfs.findIndex(
        (k) => k.targetType === 'object' && k.targetId === actorId && Math.abs(k.time - t) < 0.06
      );
      if (existingIdx >= 0) {
        kfs[existingIdx] = { ...payload, id: kfs[existingIdx].id };
      } else {
        kfs.push(payload);
      }
    }

    // Optional Auto-Walk: add walk/run motionClip on moving segments (unless disabled globally or per-role)
    if (enableAutoWalk && role.autoWalk !== false && wFrames.length >= 2) {
      const clips = ensureMotionClips(objMeta);
      for (let i = 0; i < wFrames.length - 1; i++) {
        const a = wFrames[i];
        const b = wFrames[i + 1];
        if (b.frame?.autoWalk === false) continue;
        const dtSeg = Number((b.t - a.t).toFixed(2));
        const distXZ = Math.hypot(b.worldP.x - a.worldP.x, b.worldP.z - a.worldP.z);
        if (distXZ >= 0.35 && dtSeg >= 0.25) {
          const speedMps = distXZ / dtSeg;
          const clipType = speedMps >= 2.2 ? 'run' : 'walk';
          clips.push({
            id: genId('mc'),
            type: clipType,
            startTime: a.t,
            duration: dtSeg,
            cycleDuration: clipType === 'run' ? 0.55 : 0.9,
            stride: 1.0,
            armSwing: 1.0,
            syncWithPaths: false,
          });
        }
      }
    }
  }

  if (maxEnd > dur) {
    store.state.timeline.duration = Math.ceil(maxEnd);
  }
  kfs.sort((a, b) => a.time - b.time);

  customLibraryState.lastAppliedGroup = {
    actionKey,
    actorIds: [...assignedIds],
    startTime: baseStart,
    speed: spd,
    anchorPos: [anchorPos.x, anchorPos.y, anchorPos.z],
    anchorYawDeg: anchorYawRad * RAD2DEG,
  };

  if (!opts.silent) {
    store.state.selectedObjectIds = [...assignedIds];
    engine.evaluateAtTime(baseStart, 0, false, true);
    engine.commitHistory();
    store.emit('objects:changed');
    store.emit('timeline:changed');
    store.emit('inspector:refresh');
  }
  return { actorIds: assignedIds, spawnedCount, startTime: baseStart, endTime: maxEnd };
}

/**
 * Rotate role assignment [A, B, C] -> [B, C, A] on the most recently applied Group Action!
 */
export function rotateLastGroupActionRoles(engine) {
  const last = customLibraryState.lastAppliedGroup;
  if (!last || !Array.isArray(last.actorIds) || last.actorIds.length < 2) return null;
  const rotated = [...last.actorIds.slice(1), last.actorIds[0]];
  return applyGroupActionToSelection(last.actionKey, rotated, last.startTime, last.speed, engine, {
    anchorPos: last.anchorPos,
    anchorYawDeg: last.anchorYawDeg,
  });
}

/**
 * Build a clean copy-pasteable prompt snippet listing all custom poses, dynamic & group actions
 * so online models (Gemini / Claude / GPT / Grok) can call them directly in JSON!
 */
export function buildCustomLibraryPromptSnippet() {
  const lines = ['【我的個人永久動作庫（可在 JSON 中直接呼叫）】'];
  const statics = Object.entries(customLibraryState.staticPoses);
  if (statics.length) {
    lines.push('1. 自訂靜態動作（寫在人偶的 `"pose"` 欄位）：');
    for (const [k, v] of statics) {
      lines.push(`   - "${k}"：${v.label}（${v.en || v.zh || ''}）`);
    }
  }
  const dynamics = Object.entries(customLibraryState.dynamicActions);
  if (dynamics.length) {
    lines.push('2. 自訂單人動態動作（寫在人偶的 `"actionSequence"` 陣列：`[{ "actionId": "代號", "startTime": 2.0, "speed": 1.0 }]`）：');
    for (const [k, v] of dynamics) {
      lines.push(`   - "${k}"：${v.label}（時長 ${v.duration}s｜${v.en || v.zh || ''}）`);
    }
  }
  const groups = Object.entries(customLibraryState.groupActions);
  if (groups.length) {
    lines.push('3. 自訂多人互動動作（寫在根物件的 `"groupActionSequence"` 陣列：`[{ "actionId": "代號", "startTime": 4.0, "actors": ["id1", "id2", "id3"], "anchorPos": [0,0,0], "anchorYawDeg": 0, "speed": 1.0 }]`）：');
    for (const [k, v] of groups) {
      lines.push(`   - "${k}"：${v.label}（${v.roleCount || (v.roles || []).length}人 · 時長 ${v.duration}s｜${v.en || v.zh || ''}）`);
    }
  }
  if (!statics.length && !dynamics.length && !groups.length) {
    lines.push('（目前尚未建立任何自訂動作）');
  }
  return lines.join('\n');
}
