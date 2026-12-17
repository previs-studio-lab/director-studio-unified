import { store, LIGHT_PRESETS } from './state.js';
import { fovToFocalMm, focalMmToFov } from './promptCamera.js';
import { showToast } from './uiHelpers.js';

const PRIME_LENSES = [18, 24, 35, 50, 85, 135, 200];
const APERTURES = [1.4, 1.8, 2.8, 4.0, 5.6, 8.0, 11, 16];

const KELVIN_SWATCHES = [
  { label: '2700K 暖鎢', color: '#ff9d42' },
  { label: '3500K 暖白', color: '#ffd9a8' },
  { label: '5600K 日光', color: '#fff8ef' },
  { label: '6800K 冷白', color: '#cfe0ff' },
  { label: '青藍 Cyan', color: '#22d3ee' },
  { label: '霓虹洋紅', color: '#ff2e93' },
  { label: '單色紅', color: '#ff2424' },
];

export function renderCameraTab(container, engine, onRefresh) {
  const cam = store.getActiveCamera();
  if (!cam) return;
  const focalMm = fovToFocalMm(cam.fov);
  const aperture = cam.aperture ?? 2.8;

  container.innerHTML = '';

  // 1. Lens Focal Length & Aperture
  const cardOptics = document.createElement('div');
  cardOptics.className = 'inspector-card';
  cardOptics.innerHTML = `
    <div class="card-title">🎥 鏡頭光學（${cam.name}）</div>
    <div class="field-row">
      <label>機位名稱</label>
      <input id="cam-name-inp" type="text" class="prompt-subject-input" style="flex:1" value="${cam.name}" />
    </div>
    <div class="slider-row" style="margin-top:8px;">
      <div class="slider-head"><span>等效焦距</span><strong id="cam-mm-val">${focalMm}mm (FOV ${cam.fov}°)</strong></div>
      <input id="cam-mm-slider" type="range" min="14" max="200" step="1" value="${focalMm}" />
      <div class="prime-btn-row">
        ${PRIME_LENSES.map(
          (mm) => `<button class="btn btn-xs ${Math.abs(focalMm - mm) <= 2 ? 'btn-accent' : 'btn-soft'}" data-mm="${mm}">${mm}mm</button>`
        ).join('')}
      </div>
    </div>
    <div class="slider-row" style="margin-top:10px;">
      <div class="slider-head"><span>光圈與景深</span><strong id="cam-ap-val">f/${aperture}</strong></div>
      <div class="prime-btn-row">
        ${APERTURES.map(
          (ap) => `<button class="btn btn-xs ${aperture === ap ? 'btn-accent' : 'btn-soft'}" data-ap="${ap}">f/${ap}</button>`
        ).join('')}
      </div>
    </div>
    <div class="slider-row" style="margin-top:10px;">
      <div class="slider-head"><span>荷蘭角傾斜 (Dutch Roll)</span><strong id="cam-roll-val">${cam.roll || 0}°</strong></div>
      <input id="cam-roll-slider" type="range" min="-35" max="35" step="1" value="${cam.roll || 0}" />
    </div>
  `;
  container.appendChild(cardOptics);

  // 2. Quick Camera Angle Presets
  const cardAngles = document.createElement('div');
  cardAngles.className = 'inspector-card';
  cardAngles.innerHTML = `
    <div class="card-title">📐 經典機位快速擺拍</div>
    <div class="light-preset-grid">
      <button class="light-preset-btn" data-shot="cu">特寫 Close-Up (85mm)</button>
      <button class="light-preset-btn" data-shot="mcu">近景胸上 MCU (50mm)</button>
      <button class="light-preset-btn" data-shot="ms">中景腰上 MS (35mm)</button>
      <button class="light-preset-btn" data-shot="fs">全身全景 Full (35mm)</button>
      <button class="light-preset-btn" data-shot="low">低角仰拍 Low (24mm)</button>
      <button class="light-preset-btn" data-shot="high">高角俯拍 High (35mm)</button>
      <button class="light-preset-btn" data-shot="ground">貼地仰拍 Ground (20mm)</button>
      <button class="light-preset-btn" data-shot="dutch">荷蘭斜角 Dutch (28mm)</button>
    </div>
    <div style="display:flex;gap:6px;margin-top:8px;">
      <button id="cam-drag-btn" class="btn btn-xs btn-soft" style="flex:1">✥ 在 3D 畫面拖曳機位</button>
      <button id="cam-sync-btn" class="btn btn-xs btn-accent" style="flex:1">📍 同步自由視角</button>
    </div>
  `;
  container.appendChild(cardAngles);

  // 3. I2V Camera Motion (for LTX-2.3 / Wan 2.2 / Veo)
  const cardMotion = document.createElement('div');
  cardMotion.className = 'inspector-card';
  const motions = [
    ['none', '靜止固定 (Static)'],
    ['dolly-in', '緩慢推進 (Dolly-In)'],
    ['dolly-out', '向後拉遠 (Dolly-Out)'],
    ['orbit', '環繞運鏡 (Arc Orbit)'],
    ['pan', '水平搖鏡 (Pan)'],
    ['crane', '升降臂 (Crane Up)'],
    ['handheld', '手持呼吸感 (Handheld)'],
  ];
  const curMotion = !cam.motion || cam.motion === 'static' ? 'none' : cam.motion;
  cardMotion.innerHTML = `
    <div class="card-title">🎬 圖生視頻（I2V）運鏡設定</div>
    <div class="field-row">
      <label>運鏡軌跡</label>
      <select id="cam-motion-sel" class="compact-select" style="flex:1">
        ${motions.map(([k, lbl]) => `<option value="${k}" ${curMotion === k ? 'selected' : ''}>${lbl}</option>`).join('')}
      </select>
    </div>
    <div class="slider-row" style="margin-top:8px;">
      <div class="slider-head"><span>運鏡速度</span><strong>${(cam.motionSpeed ?? 0.3).toFixed(2)}</strong></div>
      <input id="cam-speed-slider" type="range" min="0.1" max="1.2" step="0.05" value="${cam.motionSpeed ?? 0.3}" />
    </div>
  `;
  container.appendChild(cardMotion);

  // Event bindings
  cardOptics.querySelector('#cam-name-inp').addEventListener('change', (e) => {
    cam.name = e.target.value.trim() || cam.name;
    store.emit('cameras:changed');
    onRefresh();
  });

  const applyMm = (mm) => {
    cam.fov = focalMmToFov(mm);
    engine.syncCameraHelpers();
    store.emit('cameras:changed');
    store.emit('prompt:changed');
    onRefresh();
  };

  cardOptics.querySelector('#cam-mm-slider').addEventListener('input', (e) => {
    const mm = parseInt(e.target.value, 10);
    cam.fov = focalMmToFov(mm);
    cardOptics.querySelector('#cam-mm-val').textContent = `${mm}mm (FOV ${cam.fov}°)`;
    engine.syncCameraHelpers();
    store.emit('prompt:changed');
  });
  cardOptics.querySelector('#cam-mm-slider').addEventListener('change', () => onRefresh());

  cardOptics.querySelectorAll('[data-mm]').forEach((btn) => {
    btn.addEventListener('click', () => applyMm(parseInt(btn.dataset.mm, 10)));
  });

  cardOptics.querySelectorAll('[data-ap]').forEach((btn) => {
    btn.addEventListener('click', () => {
      cam.aperture = parseFloat(btn.dataset.ap);
      store.emit('prompt:changed');
      onRefresh();
    });
  });

  cardOptics.querySelector('#cam-roll-slider').addEventListener('input', (e) => {
    cam.roll = parseInt(e.target.value, 10);
    cardOptics.querySelector('#cam-roll-val').textContent = `${cam.roll}°`;
    engine.syncCameraHelpers();
    store.emit('prompt:changed');
  });

  cardAngles.querySelectorAll('[data-shot]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const s = btn.dataset.shot;
      const presets = {
        cu: { pos: [0.25, 1.52, 1.55], target: [0, 1.48, 0], mm: 85, roll: 0, ap: 1.8 },
        mcu: { pos: [0.45, 1.46, 1.9], target: [0, 1.35, 0], mm: 50, roll: 0, ap: 2.0 },
        ms: { pos: [0.6, 1.32, 2.6], target: [0, 1.15, 0], mm: 35, roll: 0, ap: 2.8 },
        fs: { pos: [0.4, 1.25, 3.8], target: [0, 0.9, 0], mm: 35, roll: 0, ap: 4.0 },
        low: { pos: [-1.4, 0.45, 2.3], target: [0, 1.15, 0], mm: 24, roll: 0, ap: 2.8 },
        high: { pos: [1.5, 3.1, 2.4], target: [0, 0.95, 0], mm: 35, roll: 0, ap: 4.0 },
        ground: { pos: [-0.9, 0.16, 2.1], target: [0, 1.05, 0], mm: 20, roll: 0, ap: 2.8 },
        dutch: { pos: [-1.3, 1.1, 2.5], target: [0, 1.1, 0], mm: 28, roll: -14, ap: 2.0 },
      };
      const p = presets[s];
      if (!p) return;
      cam.position = [...p.pos];
      cam.target = [...p.target];
      cam.fov = focalMmToFov(p.mm);
      cam.roll = p.roll;
      cam.aperture = p.ap;
      engine.syncCameraHelpers();
      engine.commitHistory();
      store.emit('cameras:changed');
      store.emit('prompt:changed');
      onRefresh();
    });
  });

  cardAngles.querySelector('#cam-drag-btn').addEventListener('click', () => {
    engine.selectEntity('camera', cam.id);
    showToast(`已選取 ${cam.name}，可在 3D 視口直接拖曳移動`);
  });

  cardAngles.querySelector('#cam-sync-btn').addEventListener('click', () => {
    engine.syncCameraFromViewport();
    store.emit('prompt:changed');
    onRefresh();
    showToast(`已將自由視角同步至 ${cam.name}`, 'success');
  });

  cardMotion.querySelector('#cam-motion-sel').addEventListener('change', (e) => {
    cam.motion = e.target.value;
    store.emit('prompt:changed');
    onRefresh();
  });

  cardMotion.querySelector('#cam-speed-slider').addEventListener('input', (e) => {
    cam.motionSpeed = parseFloat(e.target.value);
    store.emit('prompt:changed');
  });
}

export function renderLightTab(container, engine, onRefresh) {
  container.innerHTML = '';

  // 1. Classic Cinema Lighting Presets
  const cardPresets = document.createElement('div');
  cardPresets.className = 'inspector-card';
  cardPresets.innerHTML = `
    <div class="card-title">💡 經典電影布光預設（即時預覽陰影）</div>
    <div class="light-preset-grid">
      ${Object.entries(LIGHT_PRESETS)
        .map(
          ([key, p]) =>
            `<button class="light-preset-btn ${store.state.lightPreset === key ? 'active' : ''}" data-preset="${key}">${p.name}</button>`
        )
        .join('')}
    </div>
    <div class="slider-row" style="margin-top:10px;">
      <div class="slider-head"><span>環境補光 (Ambient)</span><strong>${store.state.ambientLight.intensity.toFixed(2)}</strong></div>
      <input id="amb-int-slider" type="range" min="0" max="1.6" step="0.02" value="${store.state.ambientLight.intensity}" />
    </div>
  `;
  container.appendChild(cardPresets);

  cardPresets.querySelectorAll('[data-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      engine.applyLightPreset(btn.dataset.preset);
      store.emit('prompt:changed');
      onRefresh();
    });
  });

  cardPresets.querySelector('#amb-int-slider').addEventListener('input', (e) => {
    store.state.ambientLight.intensity = parseFloat(e.target.value);
    engine.syncLightsFromState();
    store.emit('prompt:changed');
  });

  // 2. Per-light detailed controls
  store.state.lights.forEach((lMeta) => {
    const card = document.createElement('div');
    card.className = 'inspector-card';
    const q = lMeta.quality || 'soft';
    const lType = lMeta.lightType || 'directional';
    card.innerHTML = `
      <div class="card-title" style="display:flex;justify-content:space-between;align-items:center;">
        <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
          <input type="checkbox" class="l-en" ${lMeta.enabled ? 'checked' : ''} />
          <span>${lMeta.name}</span>
        </label>
        <button class="btn btn-xs btn-soft l-drag">✥ 3D 移動</button>
      </div>
      <div class="field-row" style="margin-top:6px;">
        <label>色溫顏色</label>
        <input type="color" class="l-color" value="${lMeta.color}" />
        <select class="compact-select l-type" style="flex:1">
          <option value="directional" ${lType === 'directional' ? 'selected' : ''}>平行光 Directional</option>
          <option value="spot" ${lType === 'spot' ? 'selected' : ''}>聚光燈 Spotlight</option>
        </select>
      </div>
      <div class="kelvin-row">
        ${KELVIN_SWATCHES.map((k) => `<button class="kelvin-btn" data-col="${k.color}">${k.label}</button>`).join('')}
      </div>
      <div class="slider-row" style="margin-top:8px;">
        <div class="slider-head"><span>強度</span><strong class="l-int-val">${lMeta.intensity.toFixed(1)}</strong></div>
        <input type="range" class="l-int" min="0" max="7" step="0.1" value="${lMeta.intensity}" />
      </div>
      <div class="field-row" style="margin-top:6px;">
        <label>光質陰影</label>
        <div class="segmented segmented-sm l-qual" style="flex:1">
          <button data-q="soft" class="${q === 'soft' ? 'active' : ''}">柔光 Soft</button>
          <button data-q="medium" class="${q === 'medium' ? 'active' : ''}">中柔 Med</button>
          <button data-q="hard" class="${q === 'hard' ? 'active' : ''}">硬光 Hard</button>
        </div>
      </div>
    `;
    container.appendChild(card);

    card.querySelector('.l-en').addEventListener('change', (e) => {
      lMeta.enabled = e.target.checked;
      engine.syncLightsFromState();
      store.emit('lights:changed');
      store.emit('prompt:changed');
    });

    card.querySelector('.l-drag').addEventListener('click', () => {
      engine.selectEntity('light', lMeta.id);
      showToast(`已選取 ${lMeta.name}，可在 3D 視口直接拖曳觀察陰影變化`);
    });

    card.querySelector('.l-color').addEventListener('input', (e) => {
      lMeta.color = e.target.value;
      engine.syncLightsFromState();
      store.emit('prompt:changed');
    });

    card.querySelectorAll('.kelvin-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        lMeta.color = btn.dataset.col;
        card.querySelector('.l-color').value = lMeta.color;
        engine.syncLightsFromState();
        store.emit('prompt:changed');
      });
    });

    card.querySelector('.l-type').addEventListener('change', (e) => {
      lMeta.lightType = e.target.value;
      engine._rebuildLights();
      store.emit('prompt:changed');
    });

    card.querySelector('.l-int').addEventListener('input', (e) => {
      lMeta.intensity = parseFloat(e.target.value);
      card.querySelector('.l-int-val').textContent = lMeta.intensity.toFixed(1);
      engine.syncLightsFromState();
      store.emit('prompt:changed');
    });

    card.querySelectorAll('.l-qual button').forEach((btn) => {
      btn.addEventListener('click', () => {
        lMeta.quality = btn.dataset.q;
        engine.syncLightsFromState();
        store.emit('prompt:changed');
        onRefresh();
      });
    });
  });
}
