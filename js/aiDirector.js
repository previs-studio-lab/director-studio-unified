import { store } from './state.js';
import { showToast } from './uiHelpers.js';

/**
 * Local Ollama AI Director Controller
 * Connects to /api/ollama/* proxy in server.py to generate or augment 3D scenes
 * directly from natural-language scripts and optional floorplan/blocking images.
 */
export function initAIDirector(engine) {
  const btnOpen = document.getElementById('btn-ai-director');
  const modal = document.getElementById('ai-director-modal');
  const btnClose = document.getElementById('btn-ai-close');
  const statusBadge = document.getElementById('ai-ollama-status');
  const btnStartOllama = document.getElementById('btn-ai-start-ollama');
  const modelSelect = document.getElementById('ai-model-select');
  const chkKeepRoom = document.getElementById('ai-keep-room');
  const promptInput = document.getElementById('ai-prompt-input');
  const imgInput = document.getElementById('ai-image-input');
  const imgPreview = document.getElementById('ai-image-preview');
  const btnClearImg = document.getElementById('btn-ai-clear-img');
  const btnGenerate = document.getElementById('btn-ai-generate');
  const statusMsg = document.getElementById('ai-gen-status');
  const sampleRow = document.getElementById('ai-sample-prompts');

  if (!btnOpen || !modal) return;

  let uploadedImageDataUrl = null;
  let timerId = null;

  async function refreshOllamaStatus() {
    if (statusBadge) {
      statusBadge.textContent = '偵測本機 Ollama...';
      statusBadge.style.color = '#94a3b8';
    }
    try {
      const resp = await fetch('/api/ollama/tags');
      const data = await resp.json();
      if (data.online) {
        statusBadge.textContent = `🟢 Ollama 已連線 (${data.models.length} 個模型)`;
        statusBadge.style.color = '#4ade80';
        btnStartOllama?.classList.add('hidden');

        if (modelSelect && data.models.length) {
          const prev = modelSelect.value;
          modelSelect.innerHTML = '';
          for (const name of data.models) {
            const opt = document.createElement('option');
            opt.value = name;
            opt.textContent = name;
            modelSelect.appendChild(opt);
          }
          if (data.models.includes(prev)) modelSelect.value = prev;
          else if (data.models.includes('gemma4:26b')) modelSelect.value = 'gemma4:26b';
        }
      } else {
        statusBadge.textContent = '🔴 本機 Ollama 尚未啟動';
        statusBadge.style.color = '#f87171';
        btnStartOllama?.classList.remove('hidden');
      }
    } catch {
      statusBadge.textContent = '🔴 無法連到本機伺服器';
      statusBadge.style.color = '#f87171';
      btnStartOllama?.classList.remove('hidden');
    }
  }

  function buildCompactRoomSummary() {
    const lines = [];
    for (const o of store.state.objects) {
      if (o.type === 'group') continue;
      if (o.name?.includes('段') || o.name?.includes('上楣') || o.name?.includes('地板')) continue;
      const rt = store.runtime.objects.get(o.id);
      if (!rt?.mesh) continue;
      const p = rt.mesh.position;
      lines.push(`- ${o.name} (${o.type}): position [${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)}]`);
      if (lines.length >= 28) break;
    }
    return lines.join('\n');
  }

  function applyGeneratedScene(sceneData, keepRoom) {
    if (!keepRoom) {
      engine.importProjectJSON(JSON.stringify(sceneData));
      return;
    }

    // Keep existing room & furniture objects; merge AI's newly generated objects + cameras + timeline + lighting!
    const currentFull = JSON.parse(engine.exportProjectJSON());
    const existingIds = new Set(currentFull.objects.map((o) => o.id));
    const newObjs = Array.isArray(sceneData.objects) ? sceneData.objects : [];
    const idMap = new Map();

    // Pass 1: assign collision-free IDs and record remapping
    const remappedObjs = newObjs.map((obj) => {
      const origId = obj.id || `ai-${Date.now()}-${Math.floor(Math.random() * 999)}`;
      let cleanId = origId;
      let suffix = 1;
      while (existingIds.has(cleanId)) {
        cleanId = suffix === 1 ? `${origId}-ai` : `${origId}-ai${suffix}`;
        suffix += 1;
      }
      existingIds.add(cleanId);
      if (obj.id) idMap.set(obj.id, cleanId);
      return { ...obj, id: cleanId };
    });

    // Pass 2: rewrite parentId references inside newly added objects
    for (const obj of remappedObjs) {
      if (obj.parentId && idMap.has(obj.parentId)) {
        obj.parentId = idMap.get(obj.parentId);
      }
      currentFull.objects.push(obj);
    }

    if (sceneData.stageScale) {
      currentFull.stageScale = sceneData.stageScale;
    }
    if (Array.isArray(sceneData.cameras) && sceneData.cameras.length) {
      currentFull.cameras = sceneData.cameras.map((cam) => {
        const nextCam = { ...cam };
        if (nextCam.trackTargetId && idMap.has(nextCam.trackTargetId)) {
          nextCam.trackTargetId = idMap.get(nextCam.trackTargetId);
        }
        if (nextCam.parentId && idMap.has(nextCam.parentId)) {
          nextCam.parentId = idMap.get(nextCam.parentId);
        }
        return nextCam;
      });
      currentFull.activeCameraId = sceneData.activeCameraId || currentFull.cameras[0].id;
    }
    if (sceneData.lightPreset) {
      currentFull.lightPreset = sceneData.lightPreset;
      delete currentFull.lights;
    } else if (Array.isArray(sceneData.lights) && sceneData.lights.length) {
      currentFull.lights = sceneData.lights;
    }
    if (sceneData.timeline) {
      const remappedKfs = (sceneData.timeline.keyframes || []).map((kf) => {
        if (kf.targetType === 'object' && kf.targetId && idMap.has(kf.targetId)) {
          return { ...kf, targetId: idMap.get(kf.targetId) };
        }
        return kf;
      });
      currentFull.timeline = {
        ...currentFull.timeline,
        duration: sceneData.timeline.duration ?? currentFull.timeline.duration,
        useCuts: sceneData.timeline.useCuts ?? true,
        cuts: sceneData.timeline.cuts?.length ? sceneData.timeline.cuts : currentFull.timeline.cuts,
        keyframes: [
          ...(currentFull.timeline.keyframes || []),
          ...remappedKfs,
        ],
      };
    }

    engine.importProjectJSON(JSON.stringify(currentFull));
  }

  btnOpen.addEventListener('click', () => {
    modal.classList.remove('hidden');
    refreshOllamaStatus();
  });

  btnClose?.addEventListener('click', () => modal.classList.add('hidden'));

  btnStartOllama?.addEventListener('click', async () => {
    statusBadge.textContent = '⏳ 正在背景啟動 Ollama...';
    try {
      await fetch('/api/ollama/start', { method: 'POST' });
      setTimeout(refreshOllamaStatus, 2000);
      setTimeout(refreshOllamaStatus, 4500);
    } catch {
      showToast('啟動 Ollama 失敗，請手動開啟 Ollama 程式', 'error');
    }
  });

  imgInput?.addEventListener('change', () => {
    const file = imgInput.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      uploadedImageDataUrl = String(reader.result || '');
      if (imgPreview) {
        imgPreview.src = uploadedImageDataUrl;
        imgPreview.classList.remove('hidden');
      }
      btnClearImg?.classList.remove('hidden');
    };
    reader.readAsDataURL(file);
  });

  btnClearImg?.addEventListener('click', () => {
    uploadedImageDataUrl = null;
    if (imgInput) imgInput.value = '';
    imgPreview?.classList.add('hidden');
    btnClearImg.classList.add('hidden');
  });

  sampleRow?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-sample]');
    if (!btn || !promptInput) return;
    promptInput.value = btn.dataset.sample;
  });

  btnGenerate?.addEventListener('click', async () => {
    const rawPrompt = (promptInput?.value || '').trim();
    if (!rawPrompt && !uploadedImageDataUrl) {
      showToast('請先輸入劇情描述，或附上一張平面圖／動線草圖', 'error');
      return;
    }
    const prompt = rawPrompt || '請根據這張附圖（平面圖或動線草圖），建立 1:1 對應的 3D 場景、角色、路徑與機位。';

    const model = modelSelect?.value || 'gemma4:26b';
    const keepRoom = Boolean(chkKeepRoom?.checked);
    const sceneSummary = keepRoom ? buildCompactRoomSummary() : '';

    btnGenerate.disabled = true;
    const t0 = Date.now();
    if (statusMsg) statusMsg.textContent = `⏳ 正在呼叫本機 ${model} 生成 3D 場景... (0s)`;
    timerId = setInterval(() => {
      const sec = Math.floor((Date.now() - t0) / 1000);
      if (statusMsg) statusMsg.textContent = `⏳ 正在呼叫本機 ${model} 生成 3D 場景... (${sec}s)`;
    }, 500);

    try {
      const resp = await fetch('/api/ollama/generate-scene', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          prompt,
          keepRoom,
          sceneSummary,
          imageBase64: uploadedImageDataUrl,
        }),
      });
      const rawText = await resp.text();
      let data;
      try {
        data = JSON.parse(rawText);
      } catch {
        throw new Error('目前連線的仍是舊版伺服器，請先關閉所有黑色命令視窗，再重新雙擊 start.bat 啟動新版伺服器！');
      }
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || `HTTP ${resp.status}`);
      }

      applyGeneratedScene(data.scene, keepRoom);
      const sec = ((Date.now() - t0) / 1000).toFixed(1);
      const speedTxt = data.stats?.tokPerSec ? ` · ${data.stats.tokPerSec} tok/s` : '';
      if (statusMsg) statusMsg.textContent = `✅ 生成完成並已載入！（${sec}s${speedTxt}，不滿意可按 Ctrl+Z 還原）`;
      showToast(`本機 ${model} 排戲完成！（按空白鍵播放，Ctrl+Z 可還原）`, 'success');
      modal.classList.add('hidden');
    } catch (err) {
      console.error(err);
      if (statusMsg) statusMsg.textContent = `❌ 失敗：${err.message}`;
      showToast(`AI 排戲失敗：${err.message}`, 'error', 5000);
    } finally {
      clearInterval(timerId);
      btnGenerate.disabled = false;
    }
  });
}
