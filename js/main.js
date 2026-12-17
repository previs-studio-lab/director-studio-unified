import { store } from './state.js';
import { SceneEngine } from './sceneEngine.js';
import { HistoryManager } from './history.js';
import {
  loadGLBFile,
  loadVRMFile,
  loadImageBackdrop,
  loadImagePlaneFile,
  loadHDRIFile,
} from './loaders.js';
import {
  exportPNG,
  exportAIMultiPassPNG,
  exportTimelineMP4,
  LiveDirectorRecorder,
  triggerDownload,
} from './exporter.js';
import { buildGLBBlob, buildOBJBlob } from './meshExporter.js';
import { AI_MODELING_PROMPT_TEMPLATE, CODE_MODEL_SAMPLES } from './codeModeler.js';
import { createPoseStudio } from './poseStudio.js';
import { StudioUI } from './ui.js';
import { initAIDirector } from './aiDirector.js';
import { loadCustomLibrary, importCustomPosesJSON, saveImportedDynamicAction } from './customLibrary.js';
import { importMixamoAnimationFile } from './mixamoImporter.js';
import { decodeGifFile } from './vfxEngine.js';
import { showToast } from './uiHelpers.js';
import { initI18n } from './i18n.js';

function initStudio() {
  const canvas = document.getElementById('viewport-canvas');
  const viewportWrap = document.getElementById('viewport-wrap');

  const engine = new SceneEngine(canvas, viewportWrap);
  const history = new HistoryManager(engine);
  history.init();
  engine.setHistory(history);
  const recorder = new LiveDirectorRecorder(engine);

  // Hidden file inputs
  const fileModel = document.getElementById('file-model');
  const fileImagePlane = document.getElementById('file-image-plane');
  const fileBackdropImg = document.getElementById('file-backdrop-img');
  const fileHdri = document.getElementById('file-hdri');
  const fileProject = document.getElementById('file-project');

  // Export progress modal
  const exportModal = document.getElementById('export-modal');
  const exportStatusText = document.getElementById('export-status-text');
  const exportProgressFill = document.getElementById('export-progress-fill');
  const exportFrameText = document.getElementById('export-frame-text');
  const exportPctText = document.getElementById('export-pct-text');
  const btnExportCancel = document.getElementById('btn-export-cancel');

  let exportAbortController = null;

  async function ingestFile(file) {
    if (!file) return;
    const lower = file.name.toLowerCase();
    try {
      if (lower.endsWith('.vrm')) {
        showToast(`正在載入 VRM 角色：${file.name}...`);
        const res = await loadVRMFile(file, store.state.importScaleMode);
        const id = engine.addImportedVRM(file.name, res);
        const dims = engine.getObjectDimensions(id);
        const hStr = dims ? `（高 ${dims.height.toFixed(2)}m）` : '';
        showToast(`已載入 VRM 角色「${file.name}」${hStr}`, 'success');
      } else if (lower.endsWith('.fbx')) {
        showToast(`正在轉換 Mixamo 動捕動畫：${file.name}...`);
        const act = await importMixamoAnimationFile(file);
        const saved = await saveImportedDynamicAction(act);
        showToast(
          `已轉換 Mixamo 動作「${saved.entry.label}」（${saved.entry.duration}s · ${saved.entry.frames.length} 幀）並存進永久動態動作庫！`,
          'success'
        );
      } else if (lower.endsWith('.glb') || lower.endsWith('.gltf')) {
        showToast(`正在載入 3D 模型：${file.name}...`);
        const res = await loadGLBFile(file, store.state.importScaleMode);
        const id = engine.addImportedGLB(file.name, res);
        const dims = engine.getObjectDimensions(id);
        const hStr = dims ? `，高 ${dims.height.toFixed(2)}m` : '';
        const clipMsg = res.clips.length ? `，含 ${res.clips.length} 段動畫` : '';
        showToast(`已載入模型「${file.name}」（基準縮放${hStr}${clipMsg}）`, 'success');
      } else if (lower.endsWith('.hdr')) {
        showToast(`正在編譯 HDRI 環境光：${file.name}...`);
        const pack = await loadHDRIFile(file, engine.renderer);
        engine.setHDRI(pack, file.name);
        showToast(`已套用 HDRI 環境光「${file.name}」`, 'success');
      } else if (lower.endsWith('.gif')) {
        showToast(`正在解碼動畫 GIF：${file.name}...`);
        const gifRes = await decodeGifFile(file);
        engine.addGifPlane(file.name, gifRes, { position: [0, 0, 0] });
        const curT = (store.state.timeline.currentTime || 0).toFixed(2);
        showToast(
          `已匯入動畫 GIF「${file.name}」（共 ${gifRes.frames.length} 幀 · ${gifRes.totalDurationSec.toFixed(2)}s，從 ${curT}s 開始播放）`,
          'success'
        );
      } else if (/\.(png|jpe?g|webp)$/i.test(lower)) {
        const imgRes = await loadImagePlaneFile(file);
        engine.addImagePlane(file.name, imgRes, { position: [0, 0, 0] });
        showToast(`已匯入 3D 圖片立牌「${file.name}」（支援 PNG 透明去背）`, 'success');
      } else if (lower.endsWith('.json')) {
        const text = await file.text();
        const parsed = JSON.parse(text);
        const isSceneDoc = Array.isArray(parsed?.objects) || Array.isArray(parsed?.cameras);
        const looksLikeAction =
          !isSceneDoc &&
          parsed &&
          typeof parsed === 'object' &&
          (Boolean(parsed.joints) ||
            Array.isArray(parsed.frames) ||
            Array.isArray(parsed.roles) ||
            Boolean(parsed.staticPoses) ||
            Boolean(parsed.dynamicActions) ||
            Boolean(parsed.groupActions) ||
            Object.values(parsed).some((v) => v && typeof v === 'object' && (v.joints || Array.isArray(v.frames) || Array.isArray(v.roles))));
        if (looksLikeAction) {
          const baseName = file.name.replace(/\.json$/i, '');
          const n = await importCustomPosesJSON(text, baseName);
          showToast(`偵測到動作檔，已自動匯入 ${n} 個動作到永久動作庫（目前場景不受影響）！`, 'success');
        } else {
          engine.importProjectJSON(text);
          showToast(`已載入場景專案「${file.name}」`, 'success');
        }
      } else {
        showToast(`不支援的檔案格式：${file.name}`, 'error');
      }
    } catch (err) {
      console.error(err);
      showToast(`載入失敗：${err.message || err}`, 'error', 4500);
    }
  }

  const actions = {
    openModelPicker: () => fileModel.click(),
    openImagePlanePicker: () => fileImagePlane?.click(),
    openBackdropImagePicker: () => fileBackdropImg.click(),
    openHdriPicker: () => fileHdri.click(),
    openProjectPicker: () => fileProject.click(),

    undo: () => {
      if (history.undo()) {
        showToast('已還原上一步 (Undo)');
      } else {
        showToast('已回到最初狀態，無法再還原');
      }
    },

    redo: () => {
      if (history.redo()) {
        showToast('已重做下一步 (Redo)');
      } else {
        showToast('沒有可重做的動作');
      }
    },

    groupSelected: () => {
      const grpId = engine.groupSelectedObjects();
      if (grpId) {
        showToast('已將選取物件合併為群組', 'success');
      } else {
        showToast('請先勾選或按住 Ctrl/Shift 多選至少 2 個物件', 'error');
      }
    },

    ungroupSelected: () => {
      const sel = store.getSelectedObjectMeta();
      if (sel?.type === 'group') {
        const released = engine.ungroupObject(sel.id);
        showToast(`已解除群組（釋放 ${released.length} 個子物件）`, 'success');
      } else {
        showToast('請先選取一個群組再執行解除群組', 'error');
      }
    },

    duplicateSelected: () => {
      const created = engine.duplicateSelectedObjects();
      if (created.length) {
        showToast(`已複製 ${created.length} 個物件`, 'success');
      } else {
        showToast('請先選取要複製的物件或群組', 'error');
      }
    },

    saveProject: () => {
      const json = engine.exportProjectJSON();
      const blob = new Blob([json], { type: 'application/json' });
      triggerDownload(blob, '3d-director-project.json');
      showToast('已儲存場景專案檔 (JSON)', 'success');
    },

    exportSelected3D: (format = 'glb') => {
      try {
        const selectedIds = engine._filterTopLevelIds(store.getSelectedObjectIds());
        if (!selectedIds.length) {
          showToast('請先選取要匯出的物件或群組', 'error');
          return;
        }
        const roots = selectedIds
          .map((id) => store.runtime.objects.get(id)?.mesh)
          .filter(Boolean);
        const primary = store.state.objects.find((o) => o.id === selectedIds[0]);
        const safeName = (primary?.name || 'selected-objects')
          .replace(/[\\/:*?"<>|\s]+/g, '_')
          .slice(0, 36);
        const ext = format === 'obj' ? 'obj' : 'glb';
        const blob = ext === 'obj' ? buildOBJBlob(roots) : buildGLBBlob(roots);
        triggerDownload(blob, `${safeName}.${ext}`);
        showToast(`已匯出選取物件：${safeName}.${ext}（可直接匯入 Blender）`, 'success');
      } catch (err) {
        console.error(err);
        showToast(`3D 模型匯出失敗：${err.message}`, 'error');
      }
    },

    exportScene3D: (format = 'glb') => {
      try {
        const roots = store.state.objects
          .filter((o) => !o.parentId && o.visible !== false)
          .map((o) => store.runtime.objects.get(o.id)?.mesh)
          .filter(Boolean);
        if (!roots.length) {
          showToast('場景中沒有可匯出的 3D 物件', 'error');
          return;
        }
        const ext = format === 'obj' ? 'obj' : 'glb';
        const blob = ext === 'obj' ? buildOBJBlob(roots) : buildGLBBlob(roots);
        triggerDownload(blob, `director-studio-scene.${ext}`);
        showToast(`已匯出整個場景：director-studio-scene.${ext}（可直接匯入 Blender）`, 'success');
      } catch (err) {
        console.error(err);
        showToast(`3D 場景匯出失敗：${err.message}`, 'error');
      }
    },

    exportPNG: async () => {
      try {
        const filename = await exportPNG(engine);
        showToast(`已匯出 PNG：${filename}`, 'success');
      } catch (err) {
        console.error(err);
        showToast(`PNG 匯出失敗：${err.message}`, 'error');
      }
    },

    exportAIMultiPass: async () => {
      try {
        showToast('正在產生 AI 三通道組圖 (Beauty / Depth / Normal)...');
        await exportAIMultiPassPNG(engine);
        showToast('已完成 3 張 AI 參考通道 PNG 下載', 'success');
      } catch (err) {
        console.error(err);
        showToast(`多通道匯出失敗：${err.message}`, 'error');
      }
    },

    exportTimelineMP4: async () => {
      if (recorder.isRecording) {
        showToast('請先停止即時錄影再進行逐幀算圖', 'error');
        return;
      }
      exportAbortController = new AbortController();
      exportModal.classList.remove('hidden');
      exportStatusText.textContent = '初始化 H.264 編碼器與場景狀態...';
      exportProgressFill.style.width = '0%';
      exportFrameText.textContent = '0 / 0 幀';
      exportPctText.textContent = '0%';

      try {
        const res = await exportTimelineMP4(engine, {
          abortSignal: exportAbortController.signal,
          onProgress: (done, total) => {
            const pct = Math.round((done / total) * 100);
            exportStatusText.textContent = '正在逐幀算圖並寫入 MP4...';
            exportProgressFill.style.width = `${pct}%`;
            exportFrameText.textContent = `${done} / ${total} 幀`;
            exportPctText.textContent = `${pct}%`;
          },
        });
        if (res.cancelled) {
          showToast('已取消 MP4 算圖');
        } else {
          const mb = (res.sizeBytes / (1024 * 1024)).toFixed(2);
          showToast(`MP4 算圖完成：${res.filename} (${mb} MB)`, 'success', 4200);
        }
      } catch (err) {
        console.error(err);
        showToast(`MP4 匯出失敗：${err.message || err}`, 'error', 5000);
      } finally {
        exportModal.classList.add('hidden');
        exportAbortController = null;
      }
    },

    toggleLiveRecord: async () => {
      try {
        if (!recorder.isRecording) {
          await recorder.start();
          showToast('已開始即時導播錄影，可按 1-9 切換機位！', 'success');
        } else {
          const res = await recorder.stop();
          if (res) {
            const mb = (res.sizeBytes / (1024 * 1024)).toFixed(2);
            showToast(`即時錄影已下載：${res.filename} (${mb} MB)`, 'success', 4200);
          }
        }
      } catch (err) {
        console.error(err);
        showToast(`錄影錯誤：${err.message || err}`, 'error', 4500);
      }
    },
  };

  btnExportCancel.addEventListener('click', () => {
    if (exportAbortController) exportAbortController.abort();
  });

  // File input bindings
  fileModel.addEventListener('change', async () => {
    for (const f of fileModel.files) await ingestFile(f);
    fileModel.value = '';
  });
  fileImagePlane?.addEventListener('change', async () => {
    if (fileImagePlane.files[0]) await ingestFile(fileImagePlane.files[0]);
    fileImagePlane.value = '';
  });
  fileBackdropImg.addEventListener('change', async () => {
    if (fileBackdropImg.files[0]) {
      try {
        const tex = await loadImageBackdrop(fileBackdropImg.files[0]);
        engine.setBackdropImage(tex, fileBackdropImg.files[0].name);
        showToast(`已套用背景圖片「${fileBackdropImg.files[0].name}」`, 'success');
      } catch (err) {
        showToast(`背景圖載入失敗：${err.message || err}`, 'error');
      }
    }
    fileBackdropImg.value = '';
  });
  fileHdri.addEventListener('change', async () => {
    if (fileHdri.files[0]) await ingestFile(fileHdri.files[0]);
    fileHdri.value = '';
  });
  fileProject.addEventListener('change', async () => {
    if (fileProject.files[0]) await ingestFile(fileProject.files[0]);
    fileProject.value = '';
  });

  // Drag & Drop support on viewport
  const dropOverlay = document.getElementById('drop-overlay');
  let dragDepth = 0;

  window.addEventListener('dragenter', (e) => {
    e.preventDefault();
    dragDepth += 1;
    dropOverlay.classList.remove('hidden');
  });
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('dragleave', (e) => {
    e.preventDefault();
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) dropOverlay.classList.add('hidden');
  });
  window.addEventListener('drop', async (e) => {
    e.preventDefault();
    dragDepth = 0;
    dropOverlay.classList.add('hidden');
    const files = e.dataTransfer?.files;
    if (files?.length) {
      for (const f of files) await ingestFile(f);
    }
  });

  const ui = new StudioUI(engine, actions);
  initAIDirector(engine);
  loadCustomLibrary();

  // Keyboard shortcuts
  window.addEventListener('keydown', (e) => {
    const elFocus = document.activeElement;
    const tag = elFocus?.tagName;
    const isTextTyping =
      tag === 'TEXTAREA' ||
      (tag === 'INPUT' &&
        !['range', 'checkbox', 'radio', 'color', 'button', 'submit'].includes((elFocus.type || '').toLowerCase()));

    const mod = e.ctrlKey || e.metaKey;
    const key = (e.key || '').toLowerCase();
    const code = e.code || '';

    // Always allow Ctrl+Z / Ctrl+Y even with Chinese IME (e.code === 'KeyZ') or when focused on sliders/selects!
    if (mod && (code === 'KeyZ' || key === 'z') && !e.shiftKey) {
      if (isTextTyping) return;
      e.preventDefault();
      actions.undo();
      return;
    }
    if ((mod && (code === 'KeyY' || key === 'y')) || (mod && (code === 'KeyZ' || key === 'z') && e.shiftKey)) {
      if (isTextTyping) return;
      e.preventDefault();
      actions.redo();
      return;
    }

    if (isTextTyping || tag === 'SELECT') return;

    if (mod && (code === 'KeyA' || key === 'a')) {
      e.preventDefault();
      ui.openApplyTransformMenu();
      return;
    }
    if (mod && (code === 'KeyD' || key === 'd')) {
      e.preventDefault();
      actions.duplicateSelected();
      return;
    }
    if (mod && (code === 'KeyG' || key === 'g') && !e.shiftKey) {
      e.preventDefault();
      actions.groupSelected();
      return;
    }
    if (mod && (code === 'KeyG' || key === 'g') && e.shiftKey) {
      e.preventDefault();
      actions.ungroupSelected();
      return;
    }
    if (mod) return;

    if (e.code === 'Space') {
      e.preventDefault();
      ui.togglePlay();
      return;
    }

    // Numpad quick 3D viewport view snapping (does NOT conflict with top-row 1-9 camera switching)
    const numpadViews = {
      Numpad4: 'left',     // -X
      Numpad6: 'right',    // +X
      Numpad2: 'back',     // -Y
      Numpad8: 'front',    // +Y
      Numpad0: 'top',      // +Z
      NumpadDecimal: 'bottom', // -Z
      Numpad5: 'iso',      // 透視重置
    };
    if (numpadViews[code]) {
      e.preventDefault();
      engine.snapDirectorView(numpadViews[code]);
      return;
    }

    if (key >= '1' && key <= '9') {
      const idx = parseInt(key, 10) - 1;
      const cam = store.state.cameras[idx];
      if (cam) engine.setActiveCamera(cam.id);
      return;
    }

    if (key === 'v') {
      ui.setViewMode(store.state.viewMode === 'director' ? 'program' : 'director');
    } else if (key === 'w') {
      engine.setTransformMode('translate');
    } else if (key === 'e') {
      engine.setTransformMode('rotate');
    } else if (key === 'r') {
      engine.setTransformMode('scale');
    } else if (key === 'k') {
      engine.syncCameraFromViewport();
      const cam = store.getActiveCamera();
      if (cam) showToast(`已同步導演視角至 ${cam.name}`, 'success');
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      const removed = engine.removeSelectedObjects();
      if (removed > 0) {
        showToast(`已刪除 ${removed} 個物件`);
      }
    } else if (e.key === 'Escape') {
      engine.clearSelection();
    }
  });

  // ---------- AI Code Modeling Modal (Three.js — No Blender Required) ----------
  const codeModelModal = document.getElementById('code-model-modal');
  const codeModelName = document.getElementById('code-model-name');
  const codeModelInput = document.getElementById('code-model-input');
  const codeModelError = document.getElementById('code-model-error');

  document.getElementById('btn-open-code-model')?.addEventListener('click', () => {
    if (codeModelError) codeModelError.textContent = '';
    if (codeModelInput && !codeModelInput.value.trim()) {
      codeModelInput.value = CODE_MODEL_SAMPLES.armchair.code;
      if (codeModelName) codeModelName.value = CODE_MODEL_SAMPLES.armchair.name;
    }
    codeModelModal?.classList.remove('hidden');
  });
  document.getElementById('btn-code-model-close')?.addEventListener('click', () => {
    codeModelModal?.classList.add('hidden');
  });
  document.getElementById('btn-code-model-clear')?.addEventListener('click', () => {
    if (codeModelInput) codeModelInput.value = '';
    if (codeModelError) codeModelError.textContent = '';
  });
  document.getElementById('btn-sample-armchair')?.addEventListener('click', () => {
    if (codeModelName) codeModelName.value = CODE_MODEL_SAMPLES.armchair.name;
    if (codeModelInput) codeModelInput.value = CODE_MODEL_SAMPLES.armchair.code;
    if (codeModelError) codeModelError.textContent = '';
  });
  document.getElementById('btn-sample-lamp')?.addEventListener('click', () => {
    if (codeModelName) codeModelName.value = CODE_MODEL_SAMPLES.deskLamp.name;
    if (codeModelInput) codeModelInput.value = CODE_MODEL_SAMPLES.deskLamp.code;
    if (codeModelError) codeModelError.textContent = '';
  });
  document.getElementById('btn-copy-ai-model-prompt')?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(AI_MODELING_PROMPT_TEMPLATE);
      showToast('已複製「AI 建模提示詞」，直接貼給 DeepSeek / Grok 並附上參考圖即可！', 'success');
    } catch {
      showToast('複製失敗，請確認瀏覽器剪貼簿權限', 'error');
    }
  });
  document.getElementById('btn-code-model-run')?.addEventListener('click', () => {
    if (codeModelError) codeModelError.textContent = '';
    try {
      const name = (codeModelName?.value || '').trim() || 'AI 白模道具';
      const code = codeModelInput?.value || '';
      const id = engine.addCodeModel(code, { name });
      const dims = engine.getObjectDimensions(id);
      const dimTxt = dims ? `（高 ${dims.height.toFixed(2)}m）` : '';
      codeModelModal?.classList.add('hidden');
      showToast(`已生成 3D 模型「${name}」${dimTxt}！`, 'success');
    } catch (err) {
      if (codeModelError) codeModelError.textContent = `執行錯誤：${err.message}`;
      showToast(`代碼執行失敗：${err.message}`, 'error');
    }
  });

  // ---------- Standalone Mannequin Pose Studio (with Onion Skin) ----------
  const poseStudio = createPoseStudio(engine);
  engine.openPoseStudio = (objId) => poseStudio.open(objId);

  // ---------- Lightweight Bilingual UI (Traditional Chinese <-> English) ----------
  initI18n();

  // Expose for quick console inspection/debugging if desired
  window.__DIRECTOR_STUDIO__ = { engine, store, ui, recorder, history };
}

initStudio();
