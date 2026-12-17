import {
  store,
  MODEL_PRESETS,
  CAMERA_MODIFIER_CATALOG,
  LIGHT_MODIFIER_CATALOG,
} from './state.js';
import { buildShotPrompt } from './promptFormatter.js';
import { showToast } from './uiHelpers.js';

export async function copyTextToClipboard(text, okMsg = '已複製到剪貼簿') {
  try {
    await navigator.clipboard.writeText(text);
    showToast(okMsg, 'success');
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    showToast(okMsg, 'success');
  }
}

export function renderPromptTab(container, engine, onRefresh) {
  const ps = store.state.promptSettings;
  const camMeta = store.getActiveCamera();
  if (!camMeta) {
    container.innerHTML = '<div class="inspector-card">尚未建立機位</div>';
    return;
  }

  const res = buildShotPrompt(camMeta, store.state, store.runtime);
  const modelInfo = MODEL_PRESETS[ps.model] || MODEL_PRESETS.flux;

  container.innerHTML = '';

  // 1. Target AI Model & Language Selector
  const cardModel = document.createElement('div');
  cardModel.className = 'inspector-card';
  cardModel.innerHTML = `
    <div class="card-title">🎯 目標 AI 模型與語言</div>
    <div class="field-row">
      <label>目標模型</label>
      <select id="ps-model-select" class="compact-select" style="flex:1">
        ${Object.values(MODEL_PRESETS)
          .map((m) => `<option value="${m.id}" ${ps.model === m.id ? 'selected' : ''}>${m.label}</option>`)
          .join('')}
      </select>
    </div>
    <div style="font-size:11px;color:#94a3b8;margin:4px 0 8px;">${modelInfo.desc}</div>
    <div class="field-row">
      <label>輸出語言</label>
      <div class="segmented segmented-sm" id="ps-lang-switch" style="flex:1">
        <button data-lang="en" class="${ps.lang === 'en' ? 'active' : ''}">英文 EN</button>
        <button data-lang="zh" class="${ps.lang === 'zh' ? 'active' : ''}">中文 ZH</button>
        <button data-lang="bilingual" class="${ps.lang === 'bilingual' ? 'active' : ''}">中英對照</button>
      </div>
    </div>
  `;
  container.appendChild(cardModel);

  // 2. Live Prompt Output & Subject Prefix
  const cardOut = document.createElement('div');
  cardOut.className = 'inspector-card prompt-box-wrap';
  cardOut.innerHTML = `
    <div class="card-title">✨ 即時提示詞（${camMeta.name}）</div>
    <input
      id="ps-subject-input"
      class="prompt-subject-input"
      type="text"
      placeholder="選填：輸入你的主體與劇情描述（留空則輸出純鏡頭與燈光詞）"
      value="${(ps.subjectText || '').replace(/"/g, '&quot;')}"
    />
    <textarea id="ps-output-area" class="prompt-output" readonly></textarea>
    <div class="prompt-copy-row">
      <button id="ps-copy-full" class="btn btn-xs btn-primary">📋 複製完整 Prompt</button>
      <button id="ps-copy-en" class="btn btn-xs btn-secondary">🔤 只複製英文版</button>
    </div>
  `;
  container.appendChild(cardOut);
  cardOut.querySelector('#ps-output-area').value = res.output;

  // 3. Real-time Spatial & Lighting Analysis Summary
  const cardSummary = document.createElement('div');
  cardSummary.className = 'inspector-card';
  cardSummary.innerHTML = `
    <div class="card-title">📐 3D 空間與光影即時判讀</div>
    <div class="summary-kv">
      <span>焦點主體</span><span>${res.cam.subjectName}（距離 ${res.cam.distanceM}m）</span>
      <span>景別機位</span><span>${res.cam.shotZh}｜${res.cam.angleZh}</span>
      <span>主體朝向</span><span>${res.cam.facingZh}${res.cam.isOTS ? '｜過肩 OTS' : ''}${res.cam.isTwoShot ? '｜雙人 Two-Shot' : ''}</span>
      <span>鏡頭光學</span><span>${res.cam.optics.focalMm}mm｜f/${res.cam.optics.aperture}${res.cam.hasDutch ? `｜荷蘭角 ${res.cam.dutchDeg}°` : ''}</span>
      <span>構圖位置</span><span>${res.cam.compZh}</span>
      <span>布光判讀</span><span>${res.light.styleZh}（光比 ${res.light.ratioLabel}）</span>
      ${res.cam.spatialRelations.length
        ? `<span>物件關係</span><span>${res.cam.spatialRelations.map((r) => r.zh).join('；')}</span>`
        : ''}
    </div>
  `;
  container.appendChild(cardSummary);

  // 4. Include Modules Checkboxes
  const inc = ps.include;
  const cardInc = document.createElement('div');
  cardInc.className = 'inspector-card';
  cardInc.innerHTML = `
    <div class="card-title">🧩 提示詞包含模組</div>
    <div class="include-grid">
      <label><input type="checkbox" data-inc="shotAndAngle" ${inc.shotAndAngle ? 'checked' : ''} /> 景別與機位角度</label>
      <label><input type="checkbox" data-inc="spatialRelations" ${inc.spatialRelations ? 'checked' : ''} /> 物件空間關係</label>
      <label><input type="checkbox" data-inc="lensAndDof" ${inc.lensAndDof ? 'checked' : ''} /> 焦段與景深光學</label>
      <label><input type="checkbox" data-inc="composition" ${inc.composition ? 'checked' : ''} /> 構圖與畫幅比例</label>
      <label><input type="checkbox" data-inc="lighting" ${inc.lighting ? 'checked' : ''} /> 燈光與陰影語言</label>
      <label><input type="checkbox" data-inc="motion" ${inc.motion ? 'checked' : ''} /> I2V 運鏡描述</label>
    </div>
  `;
  container.appendChild(cardInc);

  // 5. Optional Camera & Lighting Modifiers (from user's cheat sheets)
  const cardMods = document.createElement('div');
  cardMods.className = 'inspector-card';
  const camSet = new Set(ps.cameraModifiers || []);
  const lightSet = new Set(ps.lightModifiers || []);
  cardMods.innerHTML = `
    <div class="card-title">🎬 特殊敘事構圖修飾（可複選）</div>
    <div class="chip-grid" id="ps-cam-mods">
      ${CAMERA_MODIFIER_CATALOG.map(
        (m) => `<button class="mod-chip ${camSet.has(m.id) ? 'active' : ''}" data-id="${m.id}">${m.label}</button>`
      ).join('')}
    </div>
    <div class="card-title" style="margin-top:12px;">✨ 特殊光影氛圍修飾（可複選）</div>
    <div class="chip-grid" id="ps-light-mods">
      ${LIGHT_MODIFIER_CATALOG.map(
        (m) => `<button class="mod-chip ${lightSet.has(m.id) ? 'active' : ''}" data-id="${m.id}">${m.label}</button>`
      ).join('')}
    </div>
  `;
  container.appendChild(cardMods);

  // Bindings
  cardModel.querySelector('#ps-model-select').addEventListener('change', (e) => {
    ps.model = e.target.value;
    store.emit('prompt:changed');
    onRefresh();
  });

  cardModel.querySelectorAll('#ps-lang-switch button').forEach((btn) => {
    btn.addEventListener('click', () => {
      ps.lang = btn.dataset.lang;
      store.emit('prompt:changed');
      onRefresh();
    });
  });

  cardOut.querySelector('#ps-subject-input').addEventListener('input', (e) => {
    ps.subjectText = e.target.value;
    const updated = buildShotPrompt(camMeta, store.state, store.runtime);
    cardOut.querySelector('#ps-output-area').value = updated.output;
  });

  cardOut.querySelector('#ps-copy-full').addEventListener('click', () => {
    const cur = buildShotPrompt(camMeta, store.state, store.runtime);
    copyTextToClipboard(cur.output, '已複製完整 Prompt！');
  });

  cardOut.querySelector('#ps-copy-en').addEventListener('click', () => {
    const cur = buildShotPrompt(camMeta, store.state, store.runtime);
    copyTextToClipboard(cur.enText, '已複製英文專業 Prompt！');
  });

  cardInc.querySelectorAll('input[data-inc]').forEach((chk) => {
    chk.addEventListener('change', () => {
      ps.include[chk.dataset.inc] = chk.checked;
      onRefresh();
    });
  });

  cardMods.querySelectorAll('#ps-cam-mods .mod-chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.id;
      const idx = ps.cameraModifiers.indexOf(id);
      if (idx >= 0) ps.cameraModifiers.splice(idx, 1);
      else ps.cameraModifiers.push(id);
      onRefresh();
    });
  });

  cardMods.querySelectorAll('#ps-light-mods .mod-chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.id;
      const idx = ps.lightModifiers.indexOf(id);
      if (idx >= 0) ps.lightModifiers.splice(idx, 1);
      else ps.lightModifiers.push(id);
      onRefresh();
    });
  });
}
