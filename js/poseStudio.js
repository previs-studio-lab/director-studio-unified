import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { store } from './state.js';
import { createMannequin, HAND_GESTURES } from './mannequin.js';
import { addKeyframeForObject, sampleTargetKeyframes } from './timeline.js';
import { saveCustomStaticPose, saveCustomDynamicActionFromObject } from './customLibrary.js';
import { showToast } from './uiHelpers.js';

/**
 * Standalone Isolated Mannequin Pose Studio (v2.0)
 * - Clean isolated 3D viewport for one mannequin (no walls/furniture blocking clicks)
 * - Onion Skin (半透明洋蔥皮殘影) for previous & next keyframes, with Option C real-position offset toggle
 * - Reference image underlay (file upload or Ctrl+V paste) with opacity slider
 * - Puppet-style direct screen-plane IK blue orb dragging (Shift = depth)
 * - Quick front/side/back/top camera presets, mirror, hips height, 5-finger gestures
 */
export function createPoseStudio(engine) {
  const modal = document.getElementById('pose-studio-modal');
  const card = document.getElementById('pose-studio-card');
  const canvasWrap = document.getElementById('ps-canvas-wrap');
  const canvas = document.getElementById('ps-canvas');
  const bgImg = document.getElementById('ps-bg-img');
  const titleSpan = document.getElementById('ps-title');
  const timeInfo = document.getElementById('ps-time-info');

  const onionPrevCb = document.getElementById('ps-onion-prev');
  const onionNextCb = document.getElementById('ps-onion-next');
  const onionOffsetCb = document.getElementById('ps-onion-offset');
  const onionOpacityInp = document.getElementById('ps-onion-opacity');
  const onionOpacityVal = document.getElementById('ps-onion-opacity-val');

  const bgOpacityInp = document.getElementById('ps-bg-opacity');
  const bgOpacityVal = document.getElementById('ps-bg-opacity-val');
  const bgFileInp = document.getElementById('ps-bg-file');
  const bgClearBtn = document.getElementById('ps-bg-clear');

  const hipsInp = document.getElementById('ps-hips-y');
  const hipsVal = document.getElementById('ps-hips-y-val');
  const fingerBar = document.getElementById('ps-finger-bar');
  const leftGestureSel = document.getElementById('ps-gesture-left');
  const rightGestureSel = document.getElementById('ps-gesture-right');

  const playBtn = document.getElementById('btn-ps-play');
  const prevKfBtn = document.getElementById('btn-ps-prev-kf');
  const nextKfBtn = document.getElementById('btn-ps-next-kf');
  const recKfBtn = document.getElementById('btn-ps-rec-kf');
  const delKfBtn = document.getElementById('btn-ps-del-kf');
  const tlTimeLabel = document.getElementById('ps-tl-time');
  const tlSlider = document.getElementById('ps-tl-slider');
  const tlMarkers = document.getElementById('ps-tl-markers');
  const touchIkBtn = document.getElementById('btn-ps-touch-ik');

  if (!modal || !canvas || !canvasWrap) {
    return { open: () => {} };
  }

  let touchIkMode = Boolean(window.matchMedia?.('(pointer: coarse)')?.matches);
  const syncTouchIkBtn = () => {
    if (!touchIkBtn) return;
    touchIkBtn.classList.toggle('btn-accent', touchIkMode);
    touchIkBtn.classList.toggle('btn-soft', !touchIkMode);
    touchIkBtn.setAttribute('aria-pressed', touchIkMode ? 'true' : 'false');
  };
  syncTouchIkBtn();
  touchIkBtn?.addEventListener('click', () => {
    touchIkMode = !touchIkMode;
    syncTouchIkBtn();
    showToast(
      touchIkMode
        ? '已開啟「單指觸控拉關節」：直接拖藍球／綠球調姿勢，空白處可轉視角'
        : '已關閉觸控拉關節（恢復右鍵拖關節、左鍵旋轉視角）'
    );
  });

  // Populate gesture selects
  if (leftGestureSel && rightGestureSel) {
    for (const sel of [leftGestureSel, rightGestureSel]) {
      sel.innerHTML = '';
      for (const [k, g] of Object.entries(HAND_GESTURES)) {
        const opt = document.createElement('option');
        opt.value = k;
        opt.textContent = g.label;
        sel.appendChild(opt);
      }
    }
  }

  let renderer = null;
  let scene = null;
  let camera = null;
  let orbit = null;
  let rafId = 0;
  let isOpen = false;
  let isMaximized = false;
  let isPlaying = false;
  let lastFrameMs = 0;

  let activeObjId = null;
  let activeMannequin = null;
  let prevGhost = null;
  let nextGhost = null;
  let prevKfData = null;
  let nextKfData = null;

  let ikGroup = null;
  const ikMeshes = {};
  const jointMeshes = {};
  const raycaster = new THREE.Raycaster();
  let dragState = null;

  function makeGhostMaterial(hexColor, opacity) {
    return new THREE.MeshStandardMaterial({
      color: new THREE.Color(hexColor),
      emissive: new THREE.Color(hexColor),
      emissiveIntensity: 0.25,
      transparent: true,
      opacity,
      roughness: 0.5,
      metalness: 0.05,
      depthWrite: false,
    });
  }

  function applyGhostMaterial(mannequinCtrl, hexColor, opacity) {
    const gMat = makeGhostMaterial(hexColor, opacity);
    mannequinCtrl.root.traverse((obj) => {
      if (obj.isMesh) {
        obj.material = gMat;
        obj.castShadow = false;
        obj.receiveShadow = false;
        obj.renderOrder = 1;
      }
    });
    return gMat;
  }

  function ensureRenderer() {
    if (renderer) return;
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0x000000, 0);

    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(38, 1, 0.05, 50);
    camera.position.set(0, 1.15, 3.55);

    orbit = new OrbitControls(camera, canvas);
    orbit.target.set(0, 0.92, 0);
    orbit.enableDamping = true;
    orbit.dampingFactor = 0.08;
    orbit.update();

    const hemi = new THREE.HemisphereLight(0xf1f5f9, 0x1e293b, 1.15);
    scene.add(hemi);
    const key = new THREE.DirectionalLight(0xffffff, 1.1);
    key.position.set(2.5, 4.5, 3.5);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0x93c5fd, 0.55);
    rim.position.set(-2.5, 2.5, -3.0);
    scene.add(rim);

    const grid = new THREE.GridHelper(4, 16, 0x475569, 0x1e293b);
    grid.position.y = 0;
    scene.add(grid);

    // Build 5 blue IK drag orbs (tips) + 10 emerald draggable joint balls (shoulders, elbows, hips, chest, thighs, knees)
    ikGroup = new THREE.Group();
    const orbGeo = new THREE.SphereGeometry(0.068, 16, 16);
    const ringGeo = new THREE.RingGeometry(0.082, 0.102, 24);
    for (const limbKey of ['head', 'leftHand', 'rightHand', 'leftFoot', 'rightFoot']) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.72,
        depthTest: false,
      });
      const sphere = new THREE.Mesh(orbGeo, mat);
      sphere.renderOrder = 999;
      sphere.userData = { handleKind: 'ik', limbKey };

      const ringMat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
        depthTest: false,
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.renderOrder = 1000;
      sphere.add(ring);

      ikGroup.add(sphere);
      ikMeshes[limbKey] = { sphere, ring, mat };
    }

    const jOrbGeo = new THREE.SphereGeometry(0.048, 16, 16);
    const jRingGeo = new THREE.RingGeometry(0.058, 0.072, 20);
    for (const jKey of [
      'hips', 'spine',
      'leftUpperArm', 'leftForearm',
      'rightUpperArm', 'rightForearm',
      'leftThigh', 'leftShin',
      'rightThigh', 'rightShin',
    ]) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x10b981,
        transparent: true,
        opacity: 0.78,
        depthTest: false,
      });
      const sphere = new THREE.Mesh(jOrbGeo, mat);
      sphere.renderOrder = 997;
      sphere.userData = { handleKind: 'joint', jointName: jKey };

      const ringMat = new THREE.MeshBasicMaterial({
        color: 0xd1fae5,
        transparent: true,
        opacity: 0.82,
        side: THREE.DoubleSide,
        depthTest: false,
      });
      const ring = new THREE.Mesh(jRingGeo, ringMat);
      ring.renderOrder = 998;
      sphere.add(ring);

      ikGroup.add(sphere);
      jointMeshes[jKey] = { sphere, ring, mat };
    }
    scene.add(ikGroup);

    // Prevent browser context menu on Pose Studio canvas so right-click dragging joints works smoothly
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    // Bind RIGHT-CLICK (button === 2) or Touch IK Mode (left/single-finger) direct puppet dragging
    // Capture phase ensures OrbitControls does not steal touch/left-click when hitting an orb
    canvas.addEventListener('pointerdown', (e) => {
      const allowDrag = e.button === 2 || (touchIkMode && e.button === 0 && e.isPrimary !== false);
      if (!allowDrag || !activeMannequin) return;
      const rect = canvas.getBoundingClientRect();
      const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera({ x: nx, y: ny }, camera);
      const hits = raycaster.intersectObjects(ikGroup.children, true);
      if (hits.length > 0) {
        let obj = hits[0].object;
        while (obj && !obj.userData.handleKind) obj = obj.parent;
        const kind = obj?.userData?.handleKind;
        if (kind === 'ik' || kind === 'joint') {
          const isIk = kind === 'ik';
          const key = isIk ? obj.userData.limbKey : obj.userData.jointName;
          const startPos = new THREE.Vector3();
          if (isIk) {
            activeMannequin.getEndEffectorWorldPos(key, startPos);
          } else {
            activeMannequin.root.updateMatrixWorld(true);
            activeMannequin.joints[key]?.getWorldPosition(startPos);
          }
          const camDir = new THREE.Vector3();
          camera.getWorldDirection(camDir);
          const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(camDir, startPos);
          dragState = {
            isIk,
            limbKey: key,
            plane,
            camDir,
            currentPos: startPos.clone(),
            lastY: e.clientY,
          };
          orbit.enabled = false;
          for (const [k, entry] of Object.entries(ikMeshes)) {
            entry.mat.color.setHex(isIk && k === key ? 0xfacc15 : 0x38bdf8);
          }
          for (const [k, entry] of Object.entries(jointMeshes)) {
            entry.mat.color.setHex(!isIk && k === key ? 0xfacc15 : 0x10b981);
          }
          e.preventDefault();
          e.stopImmediatePropagation();
        }
      }
    }, { capture: true });

    canvas.addEventListener('pointermove', (e) => {
      if (!dragState || !activeMannequin) return;
      if (e.shiftKey) {
        const dy = (dragState.lastY - e.clientY) * 0.008;
        dragState.currentPos.addScaledVector(dragState.camDir, dy);
        dragState.plane.setFromNormalAndCoplanarPoint(dragState.camDir, dragState.currentPos);
      } else {
        const rect = canvas.getBoundingClientRect();
        const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        const ny = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        raycaster.setFromCamera({ x: nx, y: ny }, camera);
        const hitPt = new THREE.Vector3();
        if (raycaster.ray.intersectPlane(dragState.plane, hitPt)) {
          dragState.currentPos.copy(hitPt);
        }
      }
      dragState.lastY = e.clientY;
      if (dragState.isIk) {
        activeMannequin.solveLimbIK(dragState.limbKey, dragState.currentPos);
      } else {
        activeMannequin.solveJointDrag(dragState.limbKey, dragState.currentPos);
        if (dragState.limbKey === 'hips') syncSlidersFromActive();
      }
      syncIKOrbs();
    });

    const endPoseDrag = () => {
      if (dragState) {
        dragState = null;
        if (orbit) orbit.enabled = true;
        for (const entry of Object.values(ikMeshes)) {
          entry.mat.color.setHex(0x38bdf8);
        }
        for (const entry of Object.values(jointMeshes)) {
          entry.mat.color.setHex(0x10b981);
        }
      }
    };
    window.addEventListener('pointerup', endPoseDrag);
    window.addEventListener('pointercancel', endPoseDrag);
    window.addEventListener('blur', endPoseDrag);
  }

  function resizeViewport() {
    if (!renderer || !camera || !canvasWrap) return;
    const w = Math.max(240, canvasWrap.clientWidth || 640);
    const h = Math.max(240, canvasWrap.clientHeight || 420);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  function syncIKOrbs() {
    if (!activeMannequin) return;
    const p = new THREE.Vector3();
    for (const [limbKey, entry] of Object.entries(ikMeshes)) {
      activeMannequin.getEndEffectorWorldPos(limbKey, p);
      entry.sphere.position.copy(p);
      entry.ring.lookAt(camera.position);
    }
    activeMannequin.root.updateMatrixWorld(true);
    for (const [jKey, entry] of Object.entries(jointMeshes)) {
      const jObj = activeMannequin.joints?.[jKey];
      if (!jObj) continue;
      jObj.getWorldPosition(p);
      entry.sphere.position.copy(p);
      entry.ring.lookAt(camera.position);
    }
  }

  function clearMannequins() {
    for (const m of [activeMannequin, prevGhost, nextGhost]) {
      if (m?.root?.parent) m.root.parent.remove(m.root);
    }
    activeMannequin = null;
    prevGhost = null;
    nextGhost = null;
  }

  function updateOnionSkins() {
    const op = Math.max(0, Math.min(0.85, (Number(onionOpacityInp?.value) || 35) / 100));
    if (onionOpacityVal) onionOpacityVal.textContent = `${Math.round(op * 100)}%`;

    const useRealOffset = Boolean(onionOffsetCb?.checked);
    const mainRt = activeObjId ? store.runtime.objects.get(activeObjId) : null;
    const curPos = mainRt?.mesh ? mainRt.mesh.position : new THREE.Vector3();
    const curYaw = mainRt?.mesh ? mainRt.mesh.rotation.y : 0;
    const invCurQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -curYaw, 0, 'XYZ'));

    const applyGhostTransform = (ghostCtrl, kf, visible, colorHex) => {
      if (!ghostCtrl) return;
      ghostCtrl.root.visible = Boolean(visible && kf && op > 0.01);
      if (!ghostCtrl.root.visible) return;
      ghostCtrl.root.traverse((o) => {
        if (o.isMesh && o.material) {
          o.material.opacity = op;
          o.material.color.set(colorHex);
        }
      });
      if (useRealOffset && Array.isArray(kf.position)) {
        const diff = new THREE.Vector3(
          (kf.position[0] || 0) - curPos.x,
          (kf.position[1] || 0) - curPos.y,
          (kf.position[2] || 0) - curPos.z
        ).applyQuaternion(invCurQuat);
        ghostCtrl.root.position.copy(diff);
        const kfYaw = Array.isArray(kf.rotation) ? (kf.rotation[1] || 0) : curYaw;
        ghostCtrl.root.rotation.set(0, kfYaw - curYaw, 0);
      } else {
        ghostCtrl.root.position.set(0, 0, 0);
        ghostCtrl.root.rotation.set(0, 0, 0);
      }
    };

    applyGhostTransform(prevGhost, prevKfData, onionPrevCb?.checked, '#38bdf8');
    applyGhostTransform(nextGhost, nextKfData, onionNextCb?.checked, '#34d399');
  }

  function getObjectPoseKeyframes(objId) {
    return (store.state.timeline.keyframes || [])
      .filter((k) => k.targetType === 'object' && k.targetId === objId && k.poseData)
      .sort((a, b) => a.time - b.time);
  }

  function renderMiniTimelineUI() {
    if (!activeObjId) return;
    const dur = Math.max(1, Number(store.state.timeline.duration) || 8);
    const curT = Math.max(0, Math.min(dur, Number(store.state.timeline.currentTime) || 0));
    if (tlSlider) {
      tlSlider.max = String(dur);
      tlSlider.value = curT.toFixed(2);
    }
    if (tlTimeLabel) {
      tlTimeLabel.textContent = `${curT.toFixed(2)}s / ${dur.toFixed(2)}s`;
    }
    if (playBtn) {
      const nextState = isPlaying ? '1' : '0';
      if (playBtn.dataset.playState !== nextState) {
        playBtn.dataset.playState = nextState;
        playBtn.textContent = isPlaying ? '⏸ 暫停' : '▶ 播放';
      }
    }
    if (tlMarkers) {
      tlMarkers.innerHTML = '';
      const kfs = getObjectPoseKeyframes(activeObjId);
      for (const k of kfs) {
        const pct = Math.max(0, Math.min(100, (k.time / dur) * 100));
        const dot = document.createElement('span');
        const isNear = Math.abs(k.time - curT) < 0.06;
        dot.style.position = 'absolute';
        dot.style.left = `${pct}%`;
        dot.style.top = '50%';
        dot.style.transform = 'translate(-50%, -50%) rotate(45deg)';
        dot.style.width = isNear ? '9px' : '7px';
        dot.style.height = isNear ? '9px' : '7px';
        dot.style.background = isNear ? '#fde047' : '#f59e0b';
        dot.style.border = '1px solid #0f172a';
        dot.style.cursor = 'pointer';
        dot.style.pointerEvents = 'auto';
        dot.title = `關鍵影格 ${k.time.toFixed(2)}s（點擊跳轉）`;
        dot.addEventListener('click', (e) => {
          e.stopPropagation();
          seekStudioTime(k.time);
        });
        tlMarkers.appendChild(dot);
      }
    }
  }

  function refreshGhostNeighbors() {
    if (!activeObjId) return;
    const objMeta = store.state.objects.find((o) => o.id === activeObjId);
    const curT = Number((store.state.timeline.currentTime || 0).toFixed(2));
    const kfs = getObjectPoseKeyframes(activeObjId);

    prevKfData = null;
    nextKfData = null;
    for (const k of kfs) {
      if (k.time < curT - 0.04) prevKfData = k;
      if (k.time > curT + 0.04 && !nextKfData) nextKfData = k;
    }

    const prevTxt = prevKfData ? `上一幀 ${prevKfData.time.toFixed(2)}s (藍影)` : '無上一幀';
    const nextTxt = nextKfData ? `下一幀 ${nextKfData.time.toFixed(2)}s (綠影)` : '無下一幀';
    if (timeInfo) timeInfo.textContent = `目前時間：${curT.toFixed(2)}s ｜ ${prevTxt} ｜ ${nextTxt}`;

    if (prevKfData) {
      if (!prevGhost) {
        prevGhost = createMannequin('#38bdf8', { withFingers: Boolean(objMeta?.withFingers) });
        applyGhostMaterial(prevGhost, '#38bdf8', 0.35);
        scene.add(prevGhost.root);
      }
      prevGhost.loadPoseData(prevKfData.poseData);
    } else if (prevGhost?.root) {
      prevGhost.root.visible = false;
    }

    if (nextKfData) {
      if (!nextGhost) {
        nextGhost = createMannequin('#34d399', { withFingers: Boolean(objMeta?.withFingers) });
        applyGhostMaterial(nextGhost, '#34d399', 0.25);
        scene.add(nextGhost.root);
      }
      nextGhost.loadPoseData(nextKfData.poseData);
    } else if (nextGhost?.root) {
      nextGhost.root.visible = false;
    }

    updateOnionSkins();
  }

  function syncSlidersFromActive() {
    if (!activeMannequin) return;
    const hy = activeMannequin.joints.hips.position.y;
    if (hipsInp) hipsInp.value = hy.toFixed(2);
    if (hipsVal) hipsVal.textContent = `${hy.toFixed(2)} m`;
    if (fingerBar) {
      fingerBar.classList.toggle('hidden', !activeMannequin.hasFingers);
      if (leftGestureSel) leftGestureSel.value = activeMannequin.handGestures?.left || 'relax';
      if (rightGestureSel) rightGestureSel.value = activeMannequin.handGestures?.right || 'relax';
    }
  }

  function centerActiveMannequin() {
    if (!activeMannequin?.root || !activeMannequin?.joints?.hips) return;
    const hp = activeMannequin.joints.hips.position;
    activeMannequin.root.position.set(-(hp.x || 0), 0, -(hp.z || 0));
    activeMannequin.root.rotation.set(0, 0, 0);
    activeMannequin.root.updateMatrixWorld(true);
  }

  function seekStudioTime(newTime) {
    if (!activeObjId || !activeMannequin) return;
    const dur = Math.max(1, Number(store.state.timeline.duration) || 8);
    const clamped = Math.max(0, Math.min(dur, Number(newTime) || 0));
    store.state.timeline.currentTime = Number(clamped.toFixed(2));
    engine.evaluateAtTime(store.state.timeline.currentTime, 0, false, true);

    const sampled = sampleTargetKeyframes('object', activeObjId, store.state.timeline.currentTime);
    const mainRt = store.runtime.objects.get(activeObjId);
    if (sampled?.poseData) {
      activeMannequin.loadPoseData(sampled.poseData);
    } else if (mainRt?.mannequin) {
      activeMannequin.loadPoseData(mainRt.mannequin.serializePose());
    }
    centerActiveMannequin();
    syncSlidersFromActive();
    refreshGhostNeighbors();
    syncIKOrbs();
    renderMiniTimelineUI();
    store.emit('timeline:time', store.state.timeline.currentTime);
  }

  function loadTargetMannequin(objId) {
    clearMannequins();
    activeObjId = objId;
    isPlaying = false;
    const objMeta = store.state.objects.find((o) => o.id === objId);
    const rt = store.runtime.objects.get(objId);
    if (!objMeta || !rt?.mannequin) return false;

    if (titleSpan) titleSpan.textContent = `🧍 獨立人偶動作工作室 — ${objMeta.name}`;

    // Build editable clone
    activeMannequin = createMannequin(objMeta.color || '#d8dee9', { withFingers: Boolean(objMeta.withFingers) });
    activeMannequin.loadPoseData(rt.mannequin.serializePose());
    scene.add(activeMannequin.root);
    centerActiveMannequin();

    syncSlidersFromActive();
    refreshGhostNeighbors();
    syncIKOrbs();
    renderMiniTimelineUI();
    return true;
  }

  function setViewPreset(view) {
    if (!camera || !orbit) return;
    const t = new THREE.Vector3(0, 0.92, 0);
    const map = {
      front: [0, 1.15, 3.55],
      back: [0, 1.15, -3.55],
      left: [3.55, 1.15, 0],
      right: [-3.55, 1.15, 0],
      top: [0, 4.1, 0.12],
      iso: [2.1, 1.65, 2.95],
    };
    const pos = map[view] || map.front;
    camera.position.set(...pos);
    orbit.target.copy(t);
    orbit.update();
  }

  function animateLoop(nowMs = performance.now()) {
    if (!isOpen) return;
    rafId = requestAnimationFrame(animateLoop);
    const dt = lastFrameMs ? Math.min(0.1, (nowMs - lastFrameMs) / 1000) : 0;
    lastFrameMs = nowMs;

    if (isPlaying && activeObjId && dt > 0) {
      const dur = Math.max(1, Number(store.state.timeline.duration) || 8);
      let nextT = (store.state.timeline.currentTime || 0) + dt;
      if (nextT > dur) nextT = 0;
      seekStudioTime(nextT);
    }

    orbit?.update();
    syncIKOrbs();
    if (renderer && scene && camera) {
      renderer.render(scene, camera);
    }
  }

  function open(objId) {
    ensureRenderer();
    if (!loadTargetMannequin(objId)) {
      showToast('請先選取一隻人偶', 'error');
      return;
    }
    isOpen = true;
    engine.setPausedByModal?.(true);
    modal.classList.remove('hidden');
    requestAnimationFrame(() => {
      resizeViewport();
      setViewPreset('front');
      animateLoop();
    });
  }

  function close() {
    isOpen = false;
    isPlaying = false;
    lastFrameMs = 0;
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    modal.classList.add('hidden');
    engine.setPausedByModal?.(false);
  }

  function applyToMain(recordKeyframe = false) {
    if (!activeObjId || !activeMannequin) return;
    const rt = store.runtime.objects.get(activeObjId);
    if (!rt?.mannequin) return;
    const poseData = activeMannequin.serializePose();
    rt.mannequin.loadPoseData(poseData);
    engine.updateIKHandles();
    if (recordKeyframe) {
      addKeyframeForObject(activeObjId, store.state.timeline.currentTime);
      store.emit('timeline:changed');
    }
    engine.commitHistory();
    store.emit('selection:changed', store.state.selection);
    showToast(
      recordKeyframe
        ? `已套用姿勢並記錄於 ${(store.state.timeline.currentTime || 0).toFixed(2)}s！`
        : '已將動作套用回主場景人偶！',
      'success'
    );
  }

  // Bind UI controls
  document.getElementById('btn-ps-close')?.addEventListener('click', close);
  document.getElementById('btn-ps-max')?.addEventListener('click', () => {
    isMaximized = !isMaximized;
    if (card) {
      card.style.width = isMaximized ? '96vw' : 'min(920px, 94vw)';
      card.style.height = isMaximized ? '92vh' : 'min(760px, 90vh)';
    }
    requestAnimationFrame(resizeViewport);
  });

  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => {
      if (isOpen) resizeViewport();
    });
    ro.observe(canvasWrap);
  }

  modal.querySelectorAll('[data-ps-view]').forEach((btn) => {
    btn.addEventListener('click', () => setViewPreset(btn.dataset.psView));
  });

  onionPrevCb?.addEventListener('change', updateOnionSkins);
  onionNextCb?.addEventListener('change', updateOnionSkins);
  onionOffsetCb?.addEventListener('change', updateOnionSkins);
  onionOpacityInp?.addEventListener('input', updateOnionSkins);

  hipsInp?.addEventListener('input', () => {
    if (!activeMannequin) return;
    const v = Number(hipsInp.value);
    activeMannequin.joints.hips.position.y = v;
    if (hipsVal) hipsVal.textContent = `${v.toFixed(2)} m`;
    syncIKOrbs();
  });

  leftGestureSel?.addEventListener('change', () => {
    activeMannequin?.setHandGesture('left', leftGestureSel.value);
  });
  rightGestureSel?.addEventListener('change', () => {
    activeMannequin?.setHandGesture('right', rightGestureSel.value);
  });

  document.getElementById('btn-ps-mirror-swap')?.addEventListener('click', () => {
    activeMannequin?.mirrorPose('swap');
    syncIKOrbs();
  });
  document.getElementById('btn-ps-mirror-lr')?.addEventListener('click', () => {
    activeMannequin?.mirrorPose('leftToRight');
    syncIKOrbs();
  });
  document.getElementById('btn-ps-mirror-rl')?.addEventListener('click', () => {
    activeMannequin?.mirrorPose('rightToLeft');
    syncIKOrbs();
  });
  document.getElementById('btn-ps-reset')?.addEventListener('click', () => {
    activeMannequin?.applyPose('stand');
    if (hipsInp) hipsInp.value = '0.96';
    if (hipsVal) hipsVal.textContent = '0.96 m';
    syncIKOrbs();
  });

  // Reference image underlay (upload or Ctrl+V paste)
  const setBgBlob = (blob) => {
    if (!blob || !bgImg) return;
    const url = URL.createObjectURL(blob);
    bgImg.src = url;
    bgImg.classList.remove('hidden');
    bgClearBtn?.classList.remove('hidden');
    bgImg.style.opacity = String((Number(bgOpacityInp?.value) || 40) / 100);
  };
  bgFileInp?.addEventListener('change', () => {
    if (bgFileInp.files?.[0]) setBgBlob(bgFileInp.files[0]);
    bgFileInp.value = '';
  });
  bgClearBtn?.addEventListener('click', () => {
    if (bgImg) {
      bgImg.src = '';
      bgImg.classList.add('hidden');
    }
    bgClearBtn.classList.add('hidden');
  });
  bgOpacityInp?.addEventListener('input', () => {
    const v = Number(bgOpacityInp.value) || 40;
    if (bgOpacityVal) bgOpacityVal.textContent = `${v}%`;
    if (bgImg) bgImg.style.opacity = String(v / 100);
  });
  window.addEventListener('paste', (e) => {
    if (!isOpen) return;
    const items = e.clipboardData?.items || [];
    for (const it of items) {
      if (it.type?.startsWith('image/')) {
        setBgBlob(it.getAsFile());
        showToast('已貼上動作參考底圖！', 'success');
        break;
      }
    }
  });

  // Mini-timeline controls inside Pose Studio
  playBtn?.addEventListener('click', () => {
    isPlaying = !isPlaying;
    lastFrameMs = performance.now();
    renderMiniTimelineUI();
  });

  tlSlider?.addEventListener('input', () => {
    isPlaying = false;
    seekStudioTime(Number(tlSlider.value));
  });

  prevKfBtn?.addEventListener('click', () => {
    if (!activeObjId) return;
    isPlaying = false;
    const curT = store.state.timeline.currentTime || 0;
    const prevs = getObjectPoseKeyframes(activeObjId).filter((k) => k.time < curT - 0.04);
    if (prevs.length) {
      seekStudioTime(prevs[prevs.length - 1].time);
    } else {
      showToast('前面沒有更早的關鍵影格');
    }
  });

  nextKfBtn?.addEventListener('click', () => {
    if (!activeObjId) return;
    isPlaying = false;
    const curT = store.state.timeline.currentTime || 0;
    const nexts = getObjectPoseKeyframes(activeObjId).filter((k) => k.time > curT + 0.04);
    if (nexts.length) {
      seekStudioTime(nexts[0].time);
    } else {
      showToast('後面沒有更晚的關鍵影格');
    }
  });

  recKfBtn?.addEventListener('click', () => {
    isPlaying = false;
    applyToMain(true);
    refreshGhostNeighbors();
    renderMiniTimelineUI();
  });

  delKfBtn?.addEventListener('click', () => {
    if (!activeObjId) return;
    isPlaying = false;
    const curT = store.state.timeline.currentTime || 0;
    const kfs = store.state.timeline.keyframes || [];
    const idx = kfs.findIndex(
      (k) => k.targetType === 'object' && k.targetId === activeObjId && Math.abs(k.time - curT) < 0.08
    );
    if (idx >= 0) {
      kfs.splice(idx, 1);
      engine.commitHistory();
      store.emit('timeline:changed');
      refreshGhostNeighbors();
      renderMiniTimelineUI();
      showToast(`已刪除 ${curT.toFixed(2)}s 附近的關鍵影格`);
    } else {
      showToast('目前時間點附近沒有可刪除的關鍵影格');
    }
  });

  document.getElementById('btn-ps-save-dyn')?.addEventListener('click', async () => {
    if (!activeObjId) return;
    const name = window.prompt('請輸入動態動作模板名稱（會打包此人偶在時間軸上的所有姿勢影格）：');
    if (!name || !name.trim()) return;
    try {
      const res = await saveCustomDynamicActionFromObject(activeObjId, name.trim());
      showToast(`已永久儲存動態動作「${res.entry.label}」(${res.entry.duration}s)`, 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('btn-ps-apply')?.addEventListener('click', () => {
    applyToMain(false);
    close();
  });
  document.getElementById('btn-ps-apply-kf')?.addEventListener('click', () => {
    applyToMain(true);
    close();
  });
  document.getElementById('btn-ps-save-lib')?.addEventListener('click', async () => {
    if (!activeMannequin) return;
    const name = window.prompt('請輸入靜態姿勢名稱（例如：拔槍姿勢、回頭驚嚇）：');
    if (!name || !name.trim()) return;
    try {
      const res = await saveCustomStaticPose(name.trim(), activeMannequin.serializePose());
      showToast(`已永久儲存姿勢「${res.entry.label}」`, 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  return { open, close };
}
