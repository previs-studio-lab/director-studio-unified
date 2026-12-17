import * as THREE from 'three';
import { store, KEYFRAME_COLOR_PALETTE } from './state.js';
import { PROP_CATALOG, SILHOUETTE_PROP_CATALOG } from './props.js';
import { VFX_CATALOG } from './vfxEngine.js';
import { CINEMATIC_PAIR_PRESETS, ensureMotionClips } from './proceduralActions.js';
import { ensureOwnerPaths, getPathTotalDuration } from './pathEngine.js';
import { buildAllCamerasStoryboard, buildTimelineSequenceStoryboard } from './promptFormatter.js';
import { copyTextToClipboard } from './panelPrompt.js';
import {
  addCameraCut,
  removeCameraCut,
  moveCameraCut,
  addKeyframeForActiveCamera,
  addKeyframeForObject,
  removeKeyframe,
  moveKeyframe,
  setKeyframeColor,
  pasteKeyframeAtTime,
  cloneKeyframe,
} from './timeline.js';
import { renderInspector } from './inspector.js';
import {
  el,
  formatTimecode,
  formatRecTimer,
  showToast,
} from './uiHelpers.js';

export class StudioUI {
  constructor(engine, actions) {
    this.engine = engine;
    this.actions = actions;
    this._scrubbing = false;
    this._copiedKeyframe = null;

    this._cacheDom();
    this._renderPropCatalog();
    this._bindStaticControls();
    this._bindTimelineScrubbing();
    this._bindStoreEvents();

    this.refreshAll();
    this._syncOverlaysLoop();
  }

  _cacheDom() {
    this.dom = {
      workspaceModeSwitch: document.getElementById('workspace-mode-switch'),
      viewModeSwitch: document.getElementById('view-mode-switch'),
      aspectSelect: document.getElementById('aspect-select'),
      passSelect: document.getElementById('pass-select'),
      stageScaleSelect: document.getElementById('stage-scale-select'),
      coordSelect: document.getElementById('coord-select'),
      axisLegend: document.getElementById('axis-legend'),
      axisLegendY: document.getElementById('axis-legend-y'),
      axisLegendZ: document.getElementById('axis-legend-z'),
      viewCompassWrap: document.getElementById('view-compass-wrap'),
      viewCompassCanvas: document.getElementById('view-compass-canvas'),
      compassDirLabel: document.getElementById('compass-dir-label'),
      compassQuickBtns: document.getElementById('compass-quick-btns'),
      btnUndo: document.getElementById('btn-undo'),
      btnRedo: document.getElementById('btn-redo'),
      btnSaveProject: document.getElementById('btn-save-project'),
      btnLoadProject: document.getElementById('btn-load-project'),
      btnStoryboard: document.getElementById('btn-storyboard'),
      btnQuickPng: document.getElementById('btn-quick-png'),
      btnLiveRecord: document.getElementById('btn-live-record'),
      liveRecLabel: document.getElementById('live-rec-label'),
      btnQuickMp4: document.getElementById('btn-quick-mp4'),

      btnImportModel: document.getElementById('btn-import-model'),
      btnImportImage: document.getElementById('btn-import-image'),
      btnAddMannequin: document.getElementById('btn-add-mannequin'),
      pairPresetSelect: document.getElementById('pair-preset-select'),
      importScaleSelect: document.getElementById('import-scale-select'),
      propGrid: document.getElementById('prop-grid'),
      btnToggleOutlinerList: document.getElementById('btn-toggle-outliner-list'),
      outlinerToggleIcon: document.getElementById('outliner-toggle-icon'),
      btnCollapseAllObj: document.getElementById('btn-collapse-all-obj'),
      outlinerObjectsWrap: document.getElementById('outliner-objects-wrap'),
      outlinerSelHint: document.getElementById('outliner-sel-hint'),
      btnGroupObj: document.getElementById('btn-group-obj'),
      btnUngroupObj: document.getElementById('btn-ungroup-obj'),
      btnDupObj: document.getElementById('btn-dup-obj'),
      outlinerObjects: document.getElementById('outliner-objects'),
      outlinerCameras: document.getElementById('outliner-cameras'),
      outlinerLights: document.getElementById('outliner-lights'),

      gizmoModeGroup: document.getElementById('gizmo-mode-group'),
      ovThirds: document.getElementById('ov-thirds'),
      ovSafe: document.getElementById('ov-safe'),
      ovGrid: document.getElementById('ov-grid'),
      ovRuler: document.getElementById('ov-ruler'),
      ovHelpers: document.getElementById('ov-helpers'),
      ovFloor: document.getElementById('ov-floor'),
      ovWalls: document.getElementById('ov-walls'),
      ovDof: document.getElementById('ov-dof'),
      ovPaths: document.getElementById('ov-paths'),
      ovExportPaths: document.getElementById('ov-export-paths'),
      ovPip: document.getElementById('ov-pip'),

      pipOverlay: document.getElementById('pip-overlay'),
      pipCamName: document.getElementById('pip-cam-name'),
      btnAddPip: document.getElementById('btn-add-pip'),
      extraPipsContainer: document.getElementById('extra-pips-container'),
      programOverlay: document.getElementById('program-frame-overlay'),
      frameThirds: document.getElementById('frame-thirds'),
      frameSafe: document.getElementById('frame-safe'),
      programCamBadge: document.getElementById('program-cam-badge'),

      recHud: document.getElementById('rec-hud'),
      recTimer: document.getElementById('rec-timer'),

      switcherCams: document.getElementById('switcher-cams'),
      transitionSwitch: document.getElementById('transition-switch'),
      btnSyncCam: document.getElementById('btn-sync-cam'),
      btnAimCam: document.getElementById('btn-aim-cam'),
      btnAddCam: document.getElementById('btn-add-cam'),

      btnTlStart: document.getElementById('btn-tl-start'),
      btnTlPlay: document.getElementById('btn-tl-play'),
      btnTlLoop: document.getElementById('btn-tl-loop'),
      tlTimecode: document.getElementById('tl-timecode'),
      chkKfFilter: document.getElementById('chk-kf-filter'),
      chkUseCuts: document.getElementById('chk-use-cuts'),
      kfColorPopover: document.getElementById('kf-color-popover'),
      pathContextMenu: document.getElementById('path-context-menu'),
      storyboardModal: document.getElementById('storyboard-modal'),
      btnSbClose: document.getElementById('btn-sb-close'),
      sbModeSwitch: document.getElementById('sb-mode-switch'),
      btnSbCopy: document.getElementById('btn-sb-copy'),
      btnSbDownload: document.getElementById('btn-sb-download'),
      sbOutput: document.getElementById('sb-output'),
      inpDuration: document.getElementById('inp-duration'),
      btnAddCut: document.getElementById('btn-add-cut'),
      btnAddKf: document.getElementById('btn-add-kf'),
      btnAddPoseKf: document.getElementById('btn-add-pose-kf'),
      btnPasteKf: document.getElementById('btn-paste-kf'),
      timelineTracks: document.getElementById('timeline-tracks'),
      tlRuler: document.getElementById('tl-ruler'),
      tlCutsLane: document.getElementById('tl-cuts-lane'),
      tlKfLane: document.getElementById('tl-kf-lane'),
      tlMotionRow: document.getElementById('tl-motion-row'),
      tlMotionLane: document.getElementById('tl-motion-lane'),
      tlPathsRow: document.getElementById('tl-paths-row'),
      tlPathsLane: document.getElementById('tl-paths-lane'),
      tlOpacityRow: document.getElementById('tl-opacity-row'),
      tlOpacityLane: document.getElementById('tl-opacity-lane'),
      tlPlayhead: document.getElementById('tl-playhead'),

      inspectorTabs: document.getElementById('inspector-tabs'),
      inspectorBody: document.getElementById('inspector-body'),
    };
  }

  _renderPropCatalog() {
    this.dom.propGrid.innerHTML = '';
    for (const prop of PROP_CATALOG) {
      const btn = el('button', {
        className: 'prop-btn',
        onClick: () => {
          if (prop.key === 'scene-light') {
            this.engine.addLight();
            showToast('已新增場景燈光（可在 3D 拖曳位置，右側「燈光」可調亮度與顏色）', 'success');
            return;
          }
          const offset = (store.state.objects.length % 5) * 0.35 - 0.7;
          const id = this.engine.addProp(prop.key, {
            position: [Number(offset.toFixed(2)), 0, 0],
          });
          this.engine.selectEntity('object', id);
          showToast(`已加入「${prop.label}」`);
        },
      }, [
        el('span', { className: 'prop-swatch', style: { background: prop.color } }),
        el('span', { text: prop.label }),
      ]);
      this.dom.propGrid.appendChild(btn);
    }
  }

  _bindStaticControls() {
    const d = this.dom;

    // Topbar workspace mode (排戲匯出 vs 光影提示詞)
    d.workspaceModeSwitch?.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-wmode]');
      if (!btn) return;
      const mode = btn.dataset.wmode;
      store.state.workspaceMode = mode;
      d.workspaceModeSwitch.querySelectorAll('button').forEach((b) =>
        b.classList.toggle('active', b === btn)
      );
      if (mode === 'prompt') {
        store.state.inspectorTab = 'prompt';
        store.state.overlays.studioWalls = true;
        store.state.overlays.dofPreview = true;
        d.ovWalls?.classList.add('active');
        d.ovDof?.classList.add('active');
        this.engine.syncLightsFromState();
        this.syncInspectorTabs();
        this.refreshInspector();
        showToast('已切至「光影與提示詞模式」（可隨時自由調整所有物件）', 'success');
      } else {
        store.state.inspectorTab = 'stage';
        this.syncInspectorTabs();
        this.refreshInspector();
        showToast('已切至「排戲與匯出模式」');
      }
    });

    // Topbar view mode
    d.viewModeSwitch.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-mode]');
      if (!btn) return;
      this.setViewMode(btn.dataset.mode);
    });

    // Aspect & Render Pass
    d.aspectSelect.addEventListener('change', () => {
      store.state.aspect = d.aspectSelect.value;
      this.engine._updateProgramAspect();
      this.syncViewportOverlays();
    });

    d.passSelect.addEventListener('change', () => {
      store.state.renderPass = d.passSelect.value;
    });

    d.stageScaleSelect?.addEventListener('change', () => {
      const s = parseInt(d.stageScaleSelect.value, 10) || 1;
      this.engine.setStageScale(s);
      const label = s === 100 ? '1:100 城市大場景' : s === 10 ? '1:10 街道公路' : '1:1 室內';
      showToast(`已切換空間規模：${label}`, 'success');
    });

    d.coordSelect?.addEventListener('change', () => {
      this.engine.setCoordSystem(d.coordSelect.value);
      showToast(
        d.coordSelect.value === 'z-up'
          ? '已切換為 Z-Up（Y 前後 / Z 上下）'
          : '已切換為 Y-Up（Y 上下 / Z 前後）'
      );
    });

    // Undo / Redo / Save / Load / Export buttons
    d.btnUndo.addEventListener('click', () => this.actions.undo());
    d.btnRedo.addEventListener('click', () => this.actions.redo());
    d.btnSaveProject.addEventListener('click', () => this.actions.saveProject());
    d.btnLoadProject.addEventListener('click', () => this.actions.openProjectPicker());
    d.btnStoryboard?.addEventListener('click', () => this.openStoryboardModal());
    d.btnQuickPng.addEventListener('click', () => this.actions.exportPNG());
    d.btnLiveRecord.addEventListener('click', () => this.actions.toggleLiveRecord());
    d.btnQuickMp4.addEventListener('click', () => this.actions.exportTimelineMP4());

    // Outliner group / ungroup / duplicate / collapse toolbar
    d.btnGroupObj.addEventListener('click', () => this.actions.groupSelected());
    d.btnUngroupObj.addEventListener('click', () => this.actions.ungroupSelected());
    d.btnDupObj.addEventListener('click', () => this.actions.duplicateSelected());

    d.btnToggleOutlinerList?.addEventListener('click', () => {
      const wrap = d.outlinerObjectsWrap;
      if (!wrap) return;
      const isHidden = wrap.classList.toggle('hidden');
      if (d.outlinerToggleIcon) d.outlinerToggleIcon.textContent = isHidden ? '▸' : '▾';
    });

    d.btnCollapseAllObj?.addEventListener('click', () => {
      const parents = store.state.objects.filter(
        (o) => o.type === 'group' || store.getObjectChildren(o.id).length > 0
      );
      if (!parents.length) return;
      const anyExpanded = parents.some((o) => !o.collapsed);
      for (const p of parents) {
        p.collapsed = anyExpanded;
      }
      this.renderOutliner();
    });

    // Left panel actions
    d.btnImportModel.addEventListener('click', () => this.actions.openModelPicker());
    d.btnImportImage?.addEventListener('click', () => this.actions.openImagePlanePicker());
    d.btnAddMannequin.addEventListener('click', () => {
      const pos = this.engine.findFreeSpawnPosition([0, 0, 0], 0.95);
      const id = this.engine.addMannequin({ position: pos, withFingers: false });
      this.engine.selectEntity('object', id);
      const meta = store.state.objects.find((o) => o.id === id);
      showToast(`已新增 ${meta?.name || '簡約人偶'}（自動循環七色）`, 'success');
    });
    document.getElementById('btn-add-mannequin-fingers')?.addEventListener('click', () => {
      const pos = this.engine.findFreeSpawnPosition([0, 0, 0], 0.95);
      const id = this.engine.addMannequin({ position: pos, withFingers: true });
      this.engine.selectEntity('object', id);
      const meta = store.state.objects.find((o) => o.id === id);
      showToast(`已新增 ${meta?.name || '五指人偶'}（支援一鍵手勢與手掌綁物）`, 'success');
    });

    // Populate v2.0 silhouette white-model presets dropdown
    const silSel = document.getElementById('silhouette-prop-select');
    if (silSel) {
      for (const s of SILHOUETTE_PROP_CATALOG) {
        silSel.appendChild(el('option', { value: s.key, text: s.label }));
      }
      silSel.addEventListener('change', () => {
        const val = silSel.value;
        if (!val) return;
        const id = this.engine.addProp(val);
        this.engine.selectEntity('object', id);
        silSel.value = '';
        const item = SILHOUETTE_PROP_CATALOG.find((x) => x.key === val);
        showToast(`已新增白模道具「${item?.label || val}」`, 'success');
      });
    }

    // Populate v2.0 deterministic 3D VFX presets dropdown
    const vfxSel = document.getElementById('vfx-preset-select');
    if (vfxSel) {
      for (const v of VFX_CATALOG) {
        vfxSel.appendChild(el('option', { value: v.key, text: v.label }));
      }
      vfxSel.addEventListener('change', () => {
        const val = vfxSel.value;
        if (!val) return;
        this.engine.addVfxEffect(val);
        vfxSel.value = '';
        const item = VFX_CATALOG.find((x) => x.key === val);
        showToast(`已於 ${(store.state.timeline.currentTime || 0).toFixed(2)}s 加入 3D 特效「${item?.label || val}」`, 'success');
      });
    }

    // v2.0: Adobe-style 2D Pen Tool (Anchor Nodes + Cubic Bezier Handles) -> 3D Extrude Modal
    const extrudeModal = document.getElementById('extrude-modal');
    const extrudeModalCard = document.getElementById('extrude-modal-card');
    const extrudeCanvas = document.getElementById('extrude-canvas');
    const extrudeDepthInp = document.getElementById('extrude-depth');
    const extrudeDepthVal = document.getElementById('extrude-depth-val');
    const extrudeColorInp = document.getElementById('extrude-color');
    const extrudeBgFile = document.getElementById('extrude-bg-file');
    const extrudeBgOpacityInp = document.getElementById('extrude-bg-opacity');
    const extrudeBgOpacityVal = document.getElementById('extrude-bg-opacity-val');
    // Each node: { x, y, inX, inY, outX, outY } (in/out are offsets relative to x,y)
    let penNodes = [];
    let selectedNodeIdx = -1;
    let penDrag = null; // { kind: 'new' | 'node' | 'in' | 'out', idx }
    let extrudeBgImg = null;
    let extrudeBgOpacity = 0.45;
    let extrudeMaximized = false;

    const syncExtrudeCanvasSize = () => {
      if (!extrudeCanvas || extrudeModal?.classList.contains('hidden')) return;
      const r = extrudeCanvas.getBoundingClientRect();
      const nw = Math.max(200, Math.round(r.width));
      const nh = Math.max(160, Math.round(r.height));
      if (nw === extrudeCanvas.width && nh === extrudeCanvas.height) return;
      const sx = nw / Math.max(1, extrudeCanvas.width);
      const sy = nh / Math.max(1, extrudeCanvas.height);
      for (const n of penNodes) {
        n.x *= sx; n.y *= sy;
        n.inX *= sx; n.inY *= sy;
        n.outX *= sx; n.outY *= sy;
      }
      extrudeCanvas.width = nw;
      extrudeCanvas.height = nh;
      redrawExtrudeCanvas();
    };
    if (extrudeCanvas && typeof ResizeObserver !== 'undefined') {
      new ResizeObserver(() => syncExtrudeCanvasSize()).observe(extrudeCanvas);
    }
    document.getElementById('btn-extrude-maximize')?.addEventListener('click', () => {
      if (!extrudeModalCard) return;
      extrudeMaximized = !extrudeMaximized;
      if (extrudeMaximized) {
        extrudeModalCard.style.width = '92vw';
        extrudeModalCard.style.height = '90vh';
      } else {
        extrudeModalCard.style.width = 'min(540px,94vw)';
        extrudeModalCard.style.height = 'min(480px,88vh)';
      }
      requestAnimationFrame(syncExtrudeCanvasSize);
    });

    const redrawExtrudeCanvas = () => {
      if (!extrudeCanvas) return;
      const ctx = extrudeCanvas.getContext('2d');
      const w = extrudeCanvas.width;
      const h = extrudeCanvas.height;
      ctx.clearRect(0, 0, w, h);

      // Draw optional reference tracing image (aspect-fit centered with adjustable opacity)
      if (extrudeBgImg && extrudeBgImg.naturalWidth > 0 && extrudeBgOpacity > 0) {
        const iw = extrudeBgImg.naturalWidth;
        const ih = extrudeBgImg.naturalHeight;
        const scale = Math.min((w - 16) / iw, (h - 16) / ih);
        const dw = iw * scale;
        const dh = ih * scale;
        ctx.save();
        ctx.globalAlpha = extrudeBgOpacity;
        ctx.drawImage(extrudeBgImg, (w - dw) / 2, (h - dh) / 2, dw, dh);
        ctx.restore();
      }

      // Subtle guide grid + center crosshair
      ctx.strokeStyle = 'rgba(148,163,184,0.12)';
      ctx.lineWidth = 1;
      for (let gx = 30; gx < w; gx += 30) {
        ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, h); ctx.stroke();
      }
      for (let gy = 30; gy < h; gy += 30) {
        ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(w, gy); ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(56,189,248,0.18)';
      ctx.beginPath(); ctx.moveTo(w / 2, 0); ctx.lineTo(w / 2, h); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2); ctx.stroke();

      if (penNodes.length >= 2) {
        ctx.beginPath();
        ctx.moveTo(penNodes[0].x, penNodes[0].y);
        const segCount = penNodes.length >= 3 ? penNodes.length : penNodes.length - 1;
        for (let i = 0; i < segCount; i++) {
          const a = penNodes[i];
          const b = penNodes[(i + 1) % penNodes.length];
          ctx.bezierCurveTo(
            a.x + a.outX,
            a.y + a.outY,
            b.x + b.inX,
            b.y + b.inY,
            b.x,
            b.y
          );
        }
        if (penNodes.length >= 3) {
          ctx.closePath();
          ctx.fillStyle = `${extrudeColorInp?.value || '#cbd5e1'}55`;
          ctx.fill();
        }
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 2.2;
        ctx.stroke();
      }

      // Draw handles & anchor nodes
      for (let i = 0; i < penNodes.length; i++) {
        const n = penNodes[i];
        const hasIn = Math.hypot(n.inX, n.inY) > 2;
        const hasOut = Math.hypot(n.outX, n.outY) > 2;
        if (hasIn || hasOut) {
          ctx.strokeStyle = 'rgba(251, 146, 60, 0.8)';
          ctx.lineWidth = 1.2;
          if (hasIn) {
            ctx.beginPath(); ctx.moveTo(n.x, n.y); ctx.lineTo(n.x + n.inX, n.y + n.inY); ctx.stroke();
            ctx.fillStyle = '#fb923c';
            ctx.beginPath(); ctx.arc(n.x + n.inX, n.y + n.inY, 4.5, 0, Math.PI * 2); ctx.fill();
          }
          if (hasOut) {
            ctx.beginPath(); ctx.moveTo(n.x, n.y); ctx.lineTo(n.x + n.outX, n.y + n.outY); ctx.stroke();
            ctx.fillStyle = '#fb923c';
            ctx.beginPath(); ctx.arc(n.x + n.outX, n.y + n.outY, 4.5, 0, Math.PI * 2); ctx.fill();
          }
        }
        const isSel = i === selectedNodeIdx;
        ctx.fillStyle = isSel ? '#facc15' : '#38bdf8';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.fillRect(n.x - 4.5, n.y - 4.5, 9, 9);
        ctx.strokeRect(n.x - 4.5, n.y - 4.5, 9, 9);
      }
    };

    const hitTestPen = (x, y) => {
      // Check handles first so they are easy to grab
      for (let i = penNodes.length - 1; i >= 0; i--) {
        const n = penNodes[i];
        if (Math.hypot(n.inX, n.inY) > 2 && Math.hypot(x - (n.x + n.inX), y - (n.y + n.inY)) <= 9) {
          return { kind: 'in', idx: i };
        }
        if (Math.hypot(n.outX, n.outY) > 2 && Math.hypot(x - (n.x + n.outX), y - (n.y + n.outY)) <= 9) {
          return { kind: 'out', idx: i };
        }
      }
      for (let i = penNodes.length - 1; i >= 0; i--) {
        const n = penNodes[i];
        if (Math.hypot(x - n.x, y - n.y) <= 10) {
          return { kind: 'node', idx: i };
        }
      }
      return null;
    };

    document.getElementById('btn-open-extrude')?.addEventListener('click', () => {
      penNodes = [];
      selectedNodeIdx = -1;
      extrudeModal?.classList.remove('hidden');
      requestAnimationFrame(() => {
        syncExtrudeCanvasSize();
        redrawExtrudeCanvas();
      });
    });
    document.getElementById('btn-close-extrude')?.addEventListener('click', () => {
      extrudeModal?.classList.add('hidden');
    });
    document.getElementById('btn-extrude-undo')?.addEventListener('click', () => {
      penNodes.pop();
      selectedNodeIdx = penNodes.length - 1;
      redrawExtrudeCanvas();
    });
    document.getElementById('btn-extrude-clear')?.addEventListener('click', () => {
      penNodes = [];
      selectedNodeIdx = -1;
      redrawExtrudeCanvas();
    });
    extrudeDepthInp?.addEventListener('input', () => {
      if (extrudeDepthVal) extrudeDepthVal.textContent = `${Number(extrudeDepthInp.value).toFixed(2)}m`;
    });
    extrudeColorInp?.addEventListener('input', redrawExtrudeCanvas);

    const loadExtrudeBgBlob = (blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => {
        extrudeBgImg = img;
        URL.revokeObjectURL(url);
        redrawExtrudeCanvas();
        showToast('已載入參考底圖，可直接沿著輪廓點出鋼筆節點！', 'success');
      };
      img.src = url;
    };
    document.getElementById('btn-extrude-bg')?.addEventListener('click', () => extrudeBgFile?.click());
    extrudeBgFile?.addEventListener('change', () => {
      const f = extrudeBgFile.files?.[0];
      if (f) loadExtrudeBgBlob(f);
      extrudeBgFile.value = '';
    });
    document.getElementById('btn-extrude-bg-clear')?.addEventListener('click', () => {
      extrudeBgImg = null;
      redrawExtrudeCanvas();
    });
    extrudeBgOpacityInp?.addEventListener('input', () => {
      const pct = Number(extrudeBgOpacityInp.value);
      extrudeBgOpacity = Math.max(0, Math.min(1, pct / 100));
      if (extrudeBgOpacityVal) extrudeBgOpacityVal.textContent = `${pct}%`;
      redrawExtrudeCanvas();
    });
    window.addEventListener('paste', (e) => {
      if (!extrudeModal || extrudeModal.classList.contains('hidden')) return;
      const items = e.clipboardData?.items || [];
      for (const it of items) {
        if (it.type && it.type.startsWith('image/')) {
          loadExtrudeBgBlob(it.getAsFile());
          break;
        }
      }
    });

    if (extrudeCanvas) {
      const getCanvasXY = (e) => {
        const r = extrudeCanvas.getBoundingClientRect();
        return [
          ((e.clientX - r.left) / r.width) * extrudeCanvas.width,
          ((e.clientY - r.top) / r.height) * extrudeCanvas.height,
        ];
      };

      extrudeCanvas.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        const [x, y] = getCanvasXY(e);
        const hit = hitTestPen(x, y);
        if (hit && hit.kind === 'node') {
          penNodes.splice(hit.idx, 1);
          selectedNodeIdx = Math.min(selectedNodeIdx, penNodes.length - 1);
          redrawExtrudeCanvas();
        }
      });

      extrudeCanvas.addEventListener('dblclick', (e) => {
        const [x, y] = getCanvasXY(e);
        const hit = hitTestPen(x, y);
        if (hit && hit.kind === 'node') {
          const n = penNodes[hit.idx];
          const hasHandle = Math.hypot(n.inX, n.inY) > 2 || Math.hypot(n.outX, n.outY) > 2;
          if (hasHandle) {
            n.inX = 0; n.inY = 0; n.outX = 0; n.outY = 0;
          } else {
            // Auto smooth tangent from neighboring nodes
            const prev = penNodes[(hit.idx - 1 + penNodes.length) % penNodes.length];
            const next = penNodes[(hit.idx + 1) % penNodes.length];
            const dx = (next.x - prev.x) * 0.22;
            const dy = (next.y - prev.y) * 0.22;
            n.outX = dx; n.outY = dy;
            n.inX = -dx; n.inY = -dy;
          }
          redrawExtrudeCanvas();
        }
      });

      extrudeCanvas.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        const [x, y] = getCanvasXY(e);
        const hit = hitTestPen(x, y);
        if (hit) {
          selectedNodeIdx = hit.idx;
          penDrag = hit;
        } else {
          const newNode = { x, y, inX: 0, inY: 0, outX: 0, outY: 0 };
          penNodes.push(newNode);
          selectedNodeIdx = penNodes.length - 1;
          penDrag = { kind: 'new', idx: selectedNodeIdx };
        }
        extrudeCanvas.setPointerCapture(e.pointerId);
        redrawExtrudeCanvas();
      });

      extrudeCanvas.addEventListener('pointermove', (e) => {
        if (!penDrag) return;
        const [x, y] = getCanvasXY(e);
        const n = penNodes[penDrag.idx];
        if (!n) return;
        if (penDrag.kind === 'node') {
          n.x = Math.max(4, Math.min(extrudeCanvas.width - 4, x));
          n.y = Math.max(4, Math.min(extrudeCanvas.height - 4, y));
        } else if (penDrag.kind === 'new') {
          const dx = x - n.x;
          const dy = y - n.y;
          if (Math.hypot(dx, dy) > 4) {
            n.outX = dx; n.outY = dy;
            n.inX = -dx; n.inY = -dy;
          }
        } else if (penDrag.kind === 'out') {
          n.outX = x - n.x;
          n.outY = y - n.y;
          if (!e.altKey) {
            n.inX = -n.outX;
            n.inY = -n.outY;
          }
        } else if (penDrag.kind === 'in') {
          n.inX = x - n.x;
          n.inY = y - n.y;
          if (!e.altKey) {
            n.outX = -n.inX;
            n.outY = -n.inY;
          }
        }
        redrawExtrudeCanvas();
      });

      const finishPenDrag = () => {
        penDrag = null;
      };
      extrudeCanvas.addEventListener('pointerup', finishPenDrag);
      extrudeCanvas.addEventListener('pointercancel', finishPenDrag);
    }

    document.getElementById('btn-extrude-create')?.addEventListener('click', () => {
      if (penNodes.length < 3) {
        showToast('請至少點出 3 個節點圍成封閉形狀', 'error');
        return;
      }
      // Tessellate cubic bezier segments into smooth 2D polygon points in meters
      const w = extrudeCanvas.width;
      const h = extrudeCanvas.height;
      const scale = 1.0 / Math.max(160, Math.min(w, h) * 0.65);
      const pts2D = [];
      for (let i = 0; i < penNodes.length; i++) {
        const a = penNodes[i];
        const b = penNodes[(i + 1) % penNodes.length];
        const isCurved =
          Math.hypot(a.outX, a.outY) > 2 || Math.hypot(b.inX, b.inY) > 2;
        const steps = isCurved ? 16 : 1;
        const p0x = a.x, p0y = a.y;
        const p1x = a.x + a.outX, p1y = a.y + a.outY;
        const p2x = b.x + b.inX, p2y = b.y + b.inY;
        const p3x = b.x, p3y = b.y;
        for (let s = 0; s < steps; s++) {
          const t = s / steps;
          const mt = 1 - t;
          const cx = mt * mt * mt * p0x + 3 * mt * mt * t * p1x + 3 * mt * t * t * p2x + t * t * t * p3x;
          const cy = mt * mt * mt * p0y + 3 * mt * mt * t * p1y + 3 * mt * t * t * p2y + t * t * t * p3y;
          pts2D.push([
            Number(((cx - w / 2) * scale).toFixed(3)),
            Number(((h - cy) * scale).toFixed(3)),
          ]);
        }
      }
      const depth = parseFloat(extrudeDepthInp?.value) || 0.16;
      const color = extrudeColorInp?.value || '#cbd5e1';
      this.engine.addExtrudedObject(pts2D, depth, { color });
      extrudeModal?.classList.add('hidden');
      showToast('已從鋼筆曲線生成平滑 3D 白模！', 'success');
    });

    // v2.0: iPad / Touch Direct IK Joint Drag toggle
    const btnTouchIk = document.getElementById('btn-touch-ik-mode');
    const syncTouchIkUI = () => {
      const on = Boolean(this.engine.touchIKMode);
      btnTouchIk?.classList.toggle('active', on);
      btnTouchIk?.setAttribute('aria-pressed', on ? 'true' : 'false');
    };
    syncTouchIkUI();
    btnTouchIk?.addEventListener('click', () => {
      this.engine.touchIKMode = !this.engine.touchIKMode;
      syncTouchIkUI();
      showToast(
        this.engine.touchIKMode
          ? '已開啟「觸控拉關節」：單指／Apple Pencil／左鍵直接拖藍球或綠球調姿勢，空白處可轉視角'
          : '已關閉「觸控拉關節」（恢復右鍵拉關節、左鍵選取與移動）',
        'success'
      );
    });

    // v2.0: Collapsible Left / Right Sidebars (great for iPad & smaller viewports)
    const workspaceEl = document.querySelector('.workspace');
    const btnToggleLeft = document.getElementById('btn-toggle-left-panel');
    const btnToggleRight = document.getElementById('btn-toggle-right-panel');
    const triggerViewportResize = () => {
      requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
    };
    btnToggleLeft?.addEventListener('click', () => {
      if (!workspaceEl) return;
      const collapsed = workspaceEl.classList.toggle('left-collapsed');
      btnToggleLeft.textContent = collapsed ? '▶' : '◀';
      triggerViewportResize();
    });
    btnToggleRight?.addEventListener('click', () => {
      if (!workspaceEl) return;
      const collapsed = workspaceEl.classList.toggle('right-collapsed');
      btnToggleRight.textContent = collapsed ? '◀' : '▶';
      triggerViewportResize();
    });

    // v2.0: 3D Surface Brush toolbar controls
    const btnBrushMode = document.getElementById('btn-brush-mode');
    const brushToolbar = document.getElementById('brush-toolbar');
    const brushColor = document.getElementById('brush-color');
    const brushRadius = document.getElementById('brush-radius');
    const brushFromNow = document.getElementById('brush-from-now');
    const syncBrushUI = () => {
      const on = Boolean(this.engine.brush?.enabled);
      btnBrushMode?.classList.toggle('active', on);
      brushToolbar?.classList.toggle('hidden', !on);
    };
    btnBrushMode?.addEventListener('click', () => {
      this.engine.setBrushMode(!this.engine.brush?.enabled);
      syncBrushUI();
      if (this.engine.brush?.enabled) {
        showToast('已開啟 3D 表面畫筆：左鍵在物件／圖片表面拖曳即可畫記號，右鍵可轉視角', 'success');
      }
    });
    document.getElementById('btn-brush-exit')?.addEventListener('click', () => {
      this.engine.setBrushMode(false);
      syncBrushUI();
    });
    brushColor?.addEventListener('input', () => {
      this.engine.brush.color = brushColor.value;
    });
    document.getElementById('brush-quick-colors')?.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-bcol]');
      if (!btn) return;
      this.engine.brush.color = btn.dataset.bcol;
      if (brushColor) brushColor.value = btn.dataset.bcol;
    });
    brushRadius?.addEventListener('input', () => {
      this.engine.brush.radius = parseFloat(brushRadius.value) || 0.015;
    });
    brushFromNow?.addEventListener('change', () => {
      this.engine.brush.fromCurrentTime = brushFromNow.checked;
    });
    store.on('brush:changed', syncBrushUI);

    // Populate two-person cinematic pair presets dropdown
    if (d.pairPresetSelect) {
      for (const p of CINEMATIC_PAIR_PRESETS) {
        d.pairPresetSelect.appendChild(el('option', { value: p.id, text: p.label }));
      }
      d.pairPresetSelect.addEventListener('change', () => {
        const val = d.pairPresetSelect.value;
        if (!val) return;
        this.engine.addPairPreset(val);
        d.pairPresetSelect.value = '';
        showToast('已加入雙人互動套組（已綁定共用控制點 Empty，可直接拖曳整組移動或上 3D 路徑）', 'success');
      });
    }

    d.importScaleSelect.addEventListener('change', () => {
      store.state.importScaleMode = d.importScaleSelect.value;
      const text = d.importScaleSelect.options[d.importScaleSelect.selectedIndex]?.text || '';
      showToast(`模型匯入尺寸基準已設為：${text}`);
    });

    // Gizmo modes
    d.gizmoModeGroup.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-gizmo]');
      if (!btn) return;
      if (this.engine.brush?.enabled) this.engine.setBrushMode(false);
      this.engine.setTransformMode(btn.dataset.gizmo);
    });

    // Overlay toggles
    const bindOverlayToggle = (btn, key) => {
      btn.addEventListener('click', () => {
        store.state.overlays[key] = !store.state.overlays[key];
        btn.classList.toggle('active', store.state.overlays[key]);
        this.syncViewportOverlays();
      });
    };
    bindOverlayToggle(d.ovThirds, 'thirds');
    bindOverlayToggle(d.ovSafe, 'safeFrame');
    bindOverlayToggle(d.ovGrid, 'grid');
    bindOverlayToggle(d.ovRuler, 'scaleRuler');
    bindOverlayToggle(d.ovHelpers, 'helpers');
    bindOverlayToggle(d.ovFloor, 'stageFloor');
    if (d.ovWalls) bindOverlayToggle(d.ovWalls, 'studioWalls');
    if (d.ovDof) bindOverlayToggle(d.ovDof, 'dofPreview');
    if (d.ovPaths) bindOverlayToggle(d.ovPaths, 'showPaths');
    if (d.ovExportPaths) bindOverlayToggle(d.ovExportPaths, 'exportPaths');
    bindOverlayToggle(d.ovPip, 'pipMonitor');

    // Quick cardinal view snap buttons on 3D orientation compass
    d.compassQuickBtns?.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-snap]');
      if (!btn) return;
      this.engine.snapDirectorView(btn.dataset.snap);
    });

    // Click PiP overlay to switch to Program View
    d.pipOverlay.addEventListener('click', () => {
      this.setViewMode('program');
    });

    // Switcher tools
    d.transitionSwitch.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-trans]');
      if (!btn) return;
      store.state.cameraTransition = btn.dataset.trans;
      d.transitionSwitch.querySelectorAll('button').forEach((b) =>
        b.classList.toggle('active', b === btn)
      );
    });

    d.btnSyncCam.addEventListener('click', () => {
      this.engine.syncCameraFromViewport();
      const cam = store.getActiveCamera();
      if (cam) showToast(`已將導演視角套用至 ${cam.name}`, 'success');
    });

    d.btnAimCam.addEventListener('click', () => {
      if (!store.getSelectedObjectMeta()) {
        showToast('請先點選一個場景物件或角色', 'error');
        return;
      }
      this.engine.aimCameraAtSelection();
      showToast('已讓目前機位對準選取物件', 'success');
    });

    d.btnAddCam.addEventListener('click', () => {
      this.engine.addCamera();
      showToast('已依目前視角新增虛擬機位', 'success');
    });

    // Timeline transport
    d.btnTlStart.addEventListener('click', () => this.seekTime(0));
    d.btnTlPlay.addEventListener('click', () => this.togglePlay());
    d.btnTlLoop.addEventListener('click', () => {
      store.state.timeline.loop = !store.state.timeline.loop;
      d.btnTlLoop.classList.toggle('active', store.state.timeline.loop);
    });

    d.chkKfFilter?.addEventListener('change', () => {
      store.state.timeline.filterSelectedOnly = d.chkKfFilter.checked;
      this.renderTimeline();
    });

    d.chkUseCuts.addEventListener('change', () => {
      store.state.timeline.useCuts = d.chkUseCuts.checked;
    });

    d.btnPasteKf?.addEventListener('click', () => {
      if (!this._copiedKeyframe) {
        showToast('請先點選任一關鍵影格並按「複製」', 'error');
        return;
      }
      const t = store.state.timeline.currentTime;
      const pasted = pasteKeyframeAtTime(this._copiedKeyframe, t);
      if (pasted) {
        this.engine.evaluateAtTime(t, 0, false, true);
        const ownerName = store.getEntityName(pasted.targetType, pasted.targetId);
        showToast(`已於 ${t.toFixed(2)}s 貼上「${ownerName}」關鍵影格`, 'success');
      }
    });

    // Close keyframe color popover & path context menu on outside click
    document.addEventListener('pointerdown', (e) => {
      if (
        d.kfColorPopover &&
        !d.kfColorPopover.classList.contains('hidden') &&
        !d.kfColorPopover.contains(e.target) &&
        !e.target.closest('.kf-diamond')
      ) {
        d.kfColorPopover.classList.add('hidden');
      }
      if (
        d.pathContextMenu &&
        !d.pathContextMenu.classList.contains('hidden') &&
        !d.pathContextMenu.contains(e.target)
      ) {
        d.pathContextMenu.classList.add('hidden');
      }
    });

    // Storyboard modal bindings
    let sbMode = 'cameras';
    const refreshSb = () => {
      if (!d.sbOutput) return;
      d.sbOutput.value =
        sbMode === 'timeline'
          ? buildTimelineSequenceStoryboard(this.engine, store.state, store.runtime)
          : buildAllCamerasStoryboard(store.state, store.runtime);
    };
    this._refreshStoryboard = refreshSb;
    d.btnSbClose?.addEventListener('click', () => d.storyboardModal?.classList.add('hidden'));
    d.sbModeSwitch?.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-sbmode]');
      if (!btn) return;
      sbMode = btn.dataset.sbmode;
      d.sbModeSwitch.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b === btn));
      refreshSb();
    });
    d.btnSbCopy?.addEventListener('click', () => copyTextToClipboard(d.sbOutput.value, '已複製分鏡表'));
    d.btnSbDownload?.addEventListener('click', () => {
      const blob = new Blob([d.sbOutput.value], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `storyboard-${sbMode}.md`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('已下載分鏡表 .md', 'success');
    });

    d.inpDuration.addEventListener('change', () => {
      const val = Math.max(1, Math.min(120, parseFloat(d.inpDuration.value) || 8));
      store.state.timeline.duration = val;
      d.inpDuration.value = String(val);
      if (store.state.timeline.currentTime > val) {
        this.seekTime(val);
      }
      this.renderTimeline();
      this.refreshInspector();
    });

    d.btnAddCut.addEventListener('click', () => {
      const cam = store.getActiveCamera();
      if (!cam) return;
      addCameraCut(store.state.timeline.currentTime, cam.id);
      showToast(`已於 ${store.state.timeline.currentTime.toFixed(2)}s 插入 ${cam.name} 切鏡`, 'success');
    });

    d.btnAddKf.addEventListener('click', () => {
      if (addKeyframeForActiveCamera()) {
        const cam = store.getActiveCamera();
        showToast(`已於 ${store.state.timeline.currentTime.toFixed(2)}s 記錄「${cam?.name || '鏡頭'}」▲ 鏡頭影格`, 'success');
      }
    });

    d.btnAddPoseKf?.addEventListener('click', () => {
      const sel = store.state.selection;
      let targetId = null;
      if (sel && (sel.type === 'object' || sel.type === 'joint' || sel.type === 'ik') && sel.id) {
        targetId = sel.id;
      } else {
        const mannequins = store.state.objects.filter((o) => o.type === 'mannequin');
        if (mannequins.length === 1) targetId = mannequins[0].id;
      }
      if (!targetId) {
        showToast('請先點選場景中的人偶或物件，再記錄姿勢關鍵影格', 'error');
        return;
      }
      if (addKeyframeForObject(targetId)) {
        const obj = store.state.objects.find((o) => o.id === targetId);
        const t = store.state.timeline.currentTime.toFixed(2);
        showToast(`已於 ${t}s 記錄「${obj?.name || '物件'}」◆ 姿勢關鍵影格`, 'success');
      }
    });

    // Main PiP "+" button: add up to 3 extra independent camera preview monitors stacked below
    d.btnAddPip?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!Array.isArray(store.state.extraPips)) store.state.extraPips = [];
      if (store.state.extraPips.length >= 3) {
        showToast('最多可新增 3 個額外預覽畫面', 'error');
        return;
      }
      const usedIds = new Set([
        store.state.activeCameraId,
        ...store.state.extraPips.map((p) => p.cameraId),
      ]);
      const nextCam =
        store.state.cameras.find((c) => !usedIds.has(c.id)) ||
        store.state.cameras[0];
      store.state.extraPips.push({
        id: `pip-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        cameraId: nextCam ? nextCam.id : 'cam-1',
      });
      this.renderExtraPips();
      this.syncViewportOverlays();
    });

    // Inspector Tabs
    d.inspectorTabs.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-tab]');
      if (!btn) return;
      this.setInspectorTab(btn.dataset.tab);
    });

    // Capture any Inspector input/slider/select edit into Undo/Redo history
    d.inspectorBody.addEventListener('change', () => {
      this.engine.commitHistoryDebounced(150);
    });

    // Close topbar view-settings popover when clicking outside
    const topbarSettings = document.getElementById('topbar-view-settings');
    if (topbarSettings) {
      document.addEventListener('pointerdown', (e) => {
        if (topbarSettings.open && !topbarSettings.contains(e.target)) {
          topbarSettings.open = false;
        }
      });
    }

    // Laptop lightweight performance mode toggle
    const laptopToggle = document.getElementById('laptop-mode-toggle');
    if (laptopToggle) {
      laptopToggle.checked = Boolean(this.engine.isLaptopMode?.());
      laptopToggle.addEventListener('change', () => {
        this.engine.setLaptopMode?.(laptopToggle.checked);
        showToast(
          laptopToggle.checked
            ? '💻 已開啟筆電輕量模式（陰影 1024 / 1x 解析度 / 強化閒置節能）'
            : '✨ 已切換回標準高畫質模式（陰影 2048 / Retina 解析度）',
          'info'
        );
      });
    }

    // Warn before accidental F5 / tab close when scene has unsaved edits
    window.addEventListener('beforeunload', (e) => {
      const hasEdits =
        (this.engine.history?.undoStack?.length || 0) > 0 ||
        (store.state.timeline?.keyframes?.length || 0) > 0;
      if (hasEdits) {
        e.preventDefault();
        e.returnValue = '';
      }
    });
  }

  _clientXToTime(clientX, snapStep = 0) {
    const tracks = this.dom.timelineTracks;
    const labelOffset = 76;
    const rect = tracks.getBoundingClientRect();
    const laneW = Math.max(1, rect.width - labelOffset);
    const x = Math.max(0, Math.min(laneW, clientX - rect.left - labelOffset));
    let t = (x / laneW) * store.state.timeline.duration;
    if (snapStep > 0) {
      t = Math.round(t / snapStep) * snapStep;
    }
    return Math.max(0, Math.min(store.state.timeline.duration, t));
  }

  _bindTimelineScrubbing() {
    const tracks = this.dom.timelineTracks;
    const labelOffset = 76;

    tracks.addEventListener('pointerdown', (e) => {
      if (
        e.target.closest('.cut-del') ||
        e.target.closest('.cut-handle') ||
        e.target.closest('.kf-diamond') ||
        e.target.closest('.motion-tl-clip') ||
        e.target.closest('.path-tl-clip') ||
        e.target.closest('.opacity-tl-clip') ||
        e.target.closest('.path-tl-clip-del')
      ) {
        return;
      }
      const rect = tracks.getBoundingClientRect();
      if (e.clientX - rect.left < labelOffset) return;
      this._scrubbing = true;
      tracks.setPointerCapture(e.pointerId);
      this.seekTime(this._clientXToTime(e.clientX), true);
    });

    tracks.addEventListener('pointermove', (e) => {
      if (!this._scrubbing) return;
      this.seekTime(this._clientXToTime(e.clientX), true);
    });

    const stopScrub = () => {
      if (!this._scrubbing) return;
      this._scrubbing = false;
      if (store.state.inspectorTab === 'stage' || store.state.inspectorTab === 'pose') {
        this.refreshInspector();
      }
    };
    tracks.addEventListener('pointerup', stopScrub);
    tracks.addEventListener('pointercancel', stopScrub);
  }

  _bindStoreEvents() {
    store.on('objects:changed', () => {
      this.renderOutliner();
      this.refreshInspector();
    });
    store.on('outliner:refresh', () => {
      this.renderOutliner();
    });

    store.on('cameras:changed', () => {
      this.renderOutliner();
      this.renderSwitcher();
      this.renderTimeline();
      this.refreshInspector();
      this.renderExtraPips();
      this.syncViewportOverlays();
    });

    store.on('camera:active', () => {
      this.renderOutliner();
      this.renderSwitcher();
      this.syncViewportOverlays();
      if (store.state.inspectorTab === 'camera') this.refreshInspector();
    });

    store.on('lights:changed', () => {
      this.renderOutliner();
      if (store.state.inspectorTab === 'light') this.refreshInspector();
    });

    store.on('backdrop:changed', () => {
      if (store.state.inspectorTab === 'light') this.refreshInspector();
    });

    // 3D Path double-click duration editor & right-click context menu
    store.on('path:editDuration', (info) => this._openPathDurationPopover(info, 'segment'));
    store.on('path:editMarkerDuration', (info) => this._openPathDurationPopover(info, 'marker'));
    store.on('path:contextMenu', (info) => this._openPathContextMenu(info));

    store.on('selection:changed', (sel) => {
      if (store.state.inspectorTab !== 'prompt' && store.state.inspectorTab !== 'export') {
        if (sel.type === 'joint' || sel.type === 'ik') {
          this._setTabSilent('pose');
        } else if (sel.type === 'camera') {
          this._setTabSilent('camera');
        } else if (sel.type === 'light') {
          this._setTabSilent('light');
        } else if (sel.type === 'object' && (store.state.inspectorTab === 'camera' || store.state.inspectorTab === 'light')) {
          this._setTabSilent('stage');
        }
      }
      this.renderOutliner();
      this.renderTimeline();
      this.refreshInspector();
    });

    store.on('transformMode:changed', (mode) => {
      this.dom.gizmoModeGroup.querySelectorAll('button').forEach((b) =>
        b.classList.toggle('active', b.dataset.gizmo === mode)
      );
    });

    store.on('transform:end', () => this.refreshInspector());
    store.on('inspector:refresh', () => this.refreshInspector());

    store.on('timeline:changed', () => this.renderTimeline());
    store.on('timeline:time', () => this.updatePlayheadUI());
    store.on('timeline:playstate', () => this.updatePlayButtonUI());

    store.on('recording:changed', () => this.updateRecordingUI());
    store.on('recording:tick', () => {
      this.dom.recTimer.textContent = formatRecTimer(store.state.recording.elapsed);
    });

    store.on('coordSystem:changed', () => {
      this.updateCoordSystemUI();
      this.refreshInspector();
    });

    store.on('history:changed', (status) => {
      this.updateHistoryUI(status);
    });

    store.on('stageScale:changed', (s) => {
      if (this.dom.stageScaleSelect) this.dom.stageScaleSelect.value = String(s || 1);
    });

    store.on('project:loaded', () => {
      this.dom.aspectSelect.value = store.state.aspect;
      this.dom.passSelect.value = store.state.renderPass;
      if (this.dom.stageScaleSelect) this.dom.stageScaleSelect.value = String(store.state.stageScale || 1);
      if (this.dom.coordSelect) this.dom.coordSelect.value = store.state.coordSystem;
      this.dom.chkUseCuts.checked = store.state.timeline.useCuts;
      this.dom.inpDuration.value = String(store.state.timeline.duration);
      this.refreshAll();
    });
  }

  _setTabSilent(tab) {
    store.state.inspectorTab = tab;
    this.dom.inspectorTabs.querySelectorAll('button').forEach((b) =>
      b.classList.toggle('active', b.dataset.tab === tab)
    );
  }

  setInspectorTab(tab) {
    this._setTabSilent(tab);
    this.refreshInspector();
  }

  setViewMode(mode) {
    store.state.viewMode = mode;
    this.dom.viewModeSwitch.querySelectorAll('button').forEach((b) =>
      b.classList.toggle('active', b.dataset.mode === mode)
    );
    if (mode === 'director' && store.state.selection.type) {
      this.engine.selectEntity(
        store.state.selection.type,
        store.state.selection.id,
        store.state.selection.jointName
      );
    } else if (mode === 'program') {
      this.engine.transform.detach();
    }
    this.syncViewportOverlays();
  }

  togglePlay() {
    const tl = store.state.timeline;
    if (!tl.playing && tl.currentTime >= tl.duration - 0.02) {
      tl.currentTime = 0;
    }
    tl.playing = !tl.playing;
    this.updatePlayButtonUI();
  }

  seekTime(t, deferInspector = false) {
    const clamped = Math.max(0, Math.min(store.state.timeline.duration, t));
    store.state.timeline.currentTime = clamped;
    this.engine.evaluateAtTime(clamped, 0, false, true);
    this.updatePlayheadUI();
    if (!deferInspector && (store.state.inspectorTab === 'stage' || store.state.inspectorTab === 'pose')) {
      this.refreshInspector();
    }
  }

  refreshAll() {
    this.renderOutliner();
    this.renderSwitcher();
    this.renderTimeline();
    this.refreshInspector();
    this.updatePlayButtonUI();
    this.updatePlayheadUI();
    this.updateRecordingUI();
    this.updateCoordSystemUI();
    this.updateHistoryUI(this.engine.history?.getStatus());
    this.renderExtraPips();
    this.syncViewportOverlays();
  }

  updateHistoryUI(status) {
    if (!status) return;
    this.dom.btnUndo.disabled = !status.canUndo;
    this.dom.btnRedo.disabled = !status.canRedo;
    this.dom.btnUndo.title = status.canUndo
      ? `還原上一步 (Ctrl+Z · 可還原 ${status.undoCount} 步)`
      : '還原上一步 (Ctrl+Z)';
    this.dom.btnRedo.title = status.canRedo
      ? `重做下一步 (Ctrl+Y · 可重做 ${status.redoCount} 步)`
      : '重做下一步 (Ctrl+Y)';
  }

  updateCoordSystemUI() {
    const zUp = store.state.coordSystem === 'z-up';
    if (this.dom.coordSelect) this.dom.coordSelect.value = store.state.coordSystem;
    if (this.dom.stageScaleSelect) this.dom.stageScaleSelect.value = String(store.state.stageScale || 1);
    if (this.dom.axisLegendY) this.dom.axisLegendY.textContent = zUp ? 'Y 前後' : 'Y 上下';
    if (this.dom.axisLegendZ) this.dom.axisLegendZ.textContent = zUp ? 'Z 上下' : 'Z 前後';
  }

  refreshInspector() {
    if (this._inspectorRafPending) return;
    this._inspectorRafPending = true;
    requestAnimationFrame(() => {
      this._inspectorRafPending = false;
      const prevScroll = this.dom.inspectorBody?.scrollTop || 0;
      renderInspector(this.dom.inspectorBody, this.engine, this.actions);
      if (this.dom.inspectorBody) {
        this.dom.inspectorBody.scrollTop = prevScroll;
      }
    });
  }

  renderOutliner() {
    const sel = store.state.selection;
    const selectedIds = store.getSelectedObjectIds();
    const selectedSet = new Set(selectedIds);
    const primaryMeta = store.getSelectedObjectMeta();

    // Sync outliner toolbar states
    const topSelectedCount = this.engine._filterTopLevelIds(selectedIds).length;
    this.dom.btnGroupObj.disabled = topSelectedCount < 2;
    this.dom.btnUngroupObj.disabled = !(primaryMeta?.type === 'group');
    this.dom.btnDupObj.disabled = selectedIds.length === 0;
    this.dom.outlinerSelHint.textContent =
      selectedIds.length > 1 ? `已多選 ${selectedIds.length} 項` : '';

    const parentNodes = store.state.objects.filter(
      (o) => o.type === 'group' || store.getObjectChildren(o.id).length > 0
    );
    if (this.dom.btnCollapseAllObj) {
      this.dom.btnCollapseAllObj.disabled = parentNodes.length === 0;
      const anyExpanded = parentNodes.some((o) => !o.collapsed);
      this.dom.btnCollapseAllObj.textContent = anyExpanded ? '📁 全收合' : '📂 全展開';
    }

    const countDescendants = (id) => {
      let total = 0;
      const direct = store.getObjectChildren(id);
      for (const ch of direct) {
        total += 1 + countDescendants(ch.id);
      }
      return total;
    };

    // Objects (Blender-style hierarchical tree supporting drag reorder + drag-to-parent!)
    this.dom.outlinerObjects.innerHTML = '';
    let draggedObjId = null;

    const renderObjectBranch = (parentId, depth) => {
      const children = store.state.objects.filter((o) => (o.parentId || null) === parentId);
      for (const obj of children) {
        const isSelected = selectedSet.has(obj.id);
        const isGroup = obj.type === 'group';
        const subChildren = store.getObjectChildren(obj.id);
        const hasChildren = subChildren.length > 0;
        const totalDescendants = hasChildren ? countDescendants(obj.id) : 0;
        const dotColor = obj.color || (obj.type === 'vrm' ? '#ec4899' : '#38bdf8');

        const checkbox = el('input', {
          type: 'checkbox',
          className: 'outliner-check',
          checked: isSelected,
          title: '勾選以多選物件（可合併群組 / 批次複製）',
          onClick: (e) => {
            e.stopPropagation();
            this.engine.toggleObjectSelection(obj.id);
          },
        });

        const leftChildren = [checkbox];
        if (isGroup || hasChildren) {
          leftChildren.push(
            el('button', {
              className: 'outliner-expand',
              text: obj.collapsed ? '▸' : '▾',
              title: obj.collapsed ? `展開子物件（共 ${totalDescendants} 項）` : '摺疊子物件',
              onClick: (e) => {
                e.stopPropagation();
                obj.collapsed = !obj.collapsed;
                this.renderOutliner();
              },
            })
          );
        }
        if (isGroup) {
          leftChildren.push(el('span', { text: '📦', style: { fontSize: '11px', flexShrink: 0 } }));
        } else {
          leftChildren.push(el('span', { className: 'outliner-color-dot', style: { background: dotColor } }));
        }
        leftChildren.push(el('span', { className: 'outliner-name', text: obj.name }));
        if (ensureOwnerPaths(obj).some((p) => p.enabled)) {
          leftChildren.push(el('span', { className: 'outliner-parent-tag', text: `3D線×${ensureOwnerPaths(obj).length}`, title: '已啟用 3D 空間移動路徑' }));
        }
        if (hasChildren) {
          leftChildren.push(
            el('span', {
              className: `outliner-group-count ${obj.collapsed ? 'is-collapsed' : ''}`,
              text: obj.collapsed ? `+${totalDescendants}` : String(totalDescendants),
              title: obj.collapsed ? `已摺疊 ${totalDescendants} 個子物件（點擊 ▸ 或雙擊展開）` : `包含 ${totalDescendants} 個子物件`,
            })
          );
        }

        const item = el('div', {
          className: `outliner-item ${isGroup ? 'is-group' : ''} ${hasChildren ? 'has-children' : ''} ${obj.locked ? 'is-locked' : ''} ${isSelected ? 'selected' : ''}`,
          style: depth > 0 ? { marginLeft: `${depth * 14}px` } : null,
          draggable: true,
          title: hasChildren
            ? '雙擊或點 ▸ 可摺疊子物件；拖曳可調整順序或設為子物件'
            : '拖曳可上下調整順序；拖到另一個物件中間可設為子物件 (Parent-Child)',
          onDblclick: (e) => {
            if (!hasChildren && !isGroup) return;
            e.stopPropagation();
            obj.collapsed = !obj.collapsed;
            this.renderOutliner();
          },
          onClick: (e) => {
            if (e.ctrlKey || e.metaKey || e.shiftKey) {
              this.engine.toggleObjectSelection(obj.id);
            } else {
              this.engine.selectEntity('object', obj.id);
            }
          },
        }, [
          el('div', { className: 'outliner-item-left' }, leftChildren),
          el('div', { className: 'outliner-actions' }, [
            obj.parentId &&
              el('button', {
                className: 'mini-icon-btn',
                title: '解除母物件綁定（保持世界位置）',
                text: '🔓',
                onClick: (e) => {
                  e.stopPropagation();
                  this.engine.setObjectParent(obj.id, null, null);
                  showToast(`已解除「${obj.name}」的母物件綁定`);
                },
              }),
            el('button', {
              className: 'mini-icon-btn',
              title: '複製 (Ctrl+D)',
              text: '❐',
              onClick: (e) => {
                e.stopPropagation();
                const newId = this.engine.duplicateObject(obj.id);
                if (newId) showToast(`已複製「${obj.name}」`, 'success');
              },
            }),
            el('button', {
              className: `mini-icon-btn ${obj.locked ? 'is-locked-btn' : ''}`,
              title: obj.locked ? '解除鎖定（允許 3D 選取與移動）' : '鎖定物件（防止在 3D 畫面誤點、移動或誤刪）',
              text: obj.locked ? '🔒' : '🔓',
              onClick: (e) => {
                e.stopPropagation();
                obj.locked = !obj.locked;
                if (obj.locked && store.state.selection.id === obj.id) {
                  this.engine.transform.detach();
                } else if (!obj.locked && store.state.selection.type === 'object' && store.state.selection.id === obj.id) {
                  this.engine.selectEntity('object', obj.id);
                }
                this.renderOutliner();
                this.engine.commitHistory();
                showToast(obj.locked ? `已鎖定「${obj.name}」` : `已解除鎖定「${obj.name}」`);
              },
            }),
            el('button', {
              className: 'mini-icon-btn',
              title: obj.visible ? '隱藏' : '顯示',
              text: obj.visible ? '👁' : '🚫',
              onClick: (e) => {
                e.stopPropagation();
                obj.visible = !obj.visible;
                const rt = store.runtime.objects.get(obj.id);
                if (rt) rt.mesh.visible = obj.visible;
                this.renderOutliner();
                this.engine.commitHistory();
              },
            }),
            el('button', {
              className: 'mini-icon-btn',
              title: '刪除',
              text: '✕',
              onClick: (e) => {
                e.stopPropagation();
                this.engine.removeObject(obj.id);
              },
            }),
          ]),
        ]);

        // Drag-and-drop: top 25% = reorder before, bottom 25% = reorder after, middle 50% = set as child (Parent-Child)!
        item.addEventListener('dragstart', (e) => {
          draggedObjId = obj.id;
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', obj.id);
        });
        item.addEventListener('dragover', (e) => {
          if (!draggedObjId || draggedObjId === obj.id) return;
          e.preventDefault();
          const rect = item.getBoundingClientRect();
          const relY = (e.clientY - rect.top) / Math.max(1, rect.height);
          item.classList.remove('drag-over-before', 'drag-over-after', 'drag-over-parent');
          if (relY < 0.25) item.classList.add('drag-over-before');
          else if (relY > 0.75) item.classList.add('drag-over-after');
          else item.classList.add('drag-over-parent');
        });
        item.addEventListener('dragleave', () => {
          item.classList.remove('drag-over-before', 'drag-over-after', 'drag-over-parent');
        });
        item.addEventListener('drop', (e) => {
          e.preventDefault();
          const mode = item.classList.contains('drag-over-before')
            ? 'before'
            : item.classList.contains('drag-over-after')
            ? 'after'
            : 'parent';
          item.classList.remove('drag-over-before', 'drag-over-after', 'drag-over-parent');
          if (!draggedObjId || draggedObjId === obj.id) return;

          if (mode === 'parent') {
            if (this.engine.setObjectParent(draggedObjId, obj.id, null)) {
              showToast(`已設為「${obj.name}」的子物件（保持位置）`, 'success');
            }
          } else {
            // If reordering onto a sibling with different parent, adopt target's parent too
            const dragMeta = store.state.objects.find((x) => x.id === draggedObjId);
            if (dragMeta && (dragMeta.parentId || null) !== (obj.parentId || null)) {
              this.engine.setObjectParent(draggedObjId, obj.parentId || null, null);
            }
            this.engine.reorderObject(draggedObjId, obj.id, mode);
          }
          draggedObjId = null;
        });

        this.dom.outlinerObjects.appendChild(item);
        if (hasChildren && !obj.collapsed) {
          renderObjectBranch(obj.id, depth + 1);
        }
      }
    };

    renderObjectBranch(null, 0);

    // Cameras (optional if removed from left sidebar)
    if (this.dom.outlinerCameras) {
      this.dom.outlinerCameras.innerHTML = '';
      store.state.cameras.forEach((cam, idx) => {
        const isSelected = sel.type === 'camera' && sel.id === cam.id;
        const isLive = cam.id === store.state.activeCameraId;
        const item = el('div', {
          className: `outliner-item ${isSelected ? 'selected' : ''}`,
          onClick: () => {
            this.engine.setActiveCamera(cam.id);
            this.engine.selectEntity('camera', cam.id);
          },
        }, [
          el('div', { className: 'outliner-item-left' }, [
            el('span', { className: 'outliner-dot', style: { background: cam.color } }),
            el('span', { className: 'outliner-name', text: cam.name }),
          ]),
          el('span', {
            className: `outliner-badge ${isLive ? 'live' : ''}`,
            text: isLive ? 'PGM' : `${idx + 1}`,
          }),
        ]);
        this.dom.outlinerCameras.appendChild(item);
      });
    }

    // Lights (optional if removed from left sidebar)
    if (this.dom.outlinerLights) {
      this.dom.outlinerLights.innerHTML = '';
      for (const light of store.state.lights) {
        const isSelected = sel.type === 'light' && sel.id === light.id;
        const item = el('div', {
          className: `outliner-item ${isSelected ? 'selected' : ''}`,
          onClick: () => this.engine.selectEntity('light', light.id),
        }, [
          el('div', { className: 'outliner-item-left' }, [
            el('span', { className: 'outliner-dot', style: { background: light.color } }),
            el('span', { className: 'outliner-name', text: light.name }),
          ]),
          el('span', {
            className: 'outliner-badge',
            text: light.enabled ? `${light.intensity.toFixed(1)}` : 'OFF',
          }),
        ]);
        this.dom.outlinerLights.appendChild(item);
      }
    }
  }

  renderSwitcher() {
    this.dom.switcherCams.innerHTML = '';
    store.state.cameras.forEach((cam, idx) => {
      const isActive = cam.id === store.state.activeCameraId;
      const btn = el('button', {
        className: `cam-switch-btn ${isActive ? 'active' : ''}`,
        title: `切換至 ${cam.name} (快捷鍵 ${idx + 1})`,
        onClick: () => this.engine.setActiveCamera(cam.id),
      }, [
        el('span', { className: 'cam-keycap', text: String(idx + 1) }),
        el('span', { text: cam.name }),
      ]);
      this.dom.switcherCams.appendChild(btn);
    });
  }

  renderTimeline() {
    const dur = Math.max(1, store.state.timeline.duration);
    if (this.dom.inpDuration && document.activeElement !== this.dom.inpDuration) {
      this.dom.inpDuration.value = String(dur);
    }

    // Ruler ticks
    this.dom.tlRuler.innerHTML = '';
    const step = dur <= 12 ? 1 : dur <= 30 ? 2 : 5;
    for (let t = 0; t <= dur; t += step) {
      const pct = (t / dur) * 100;
      this.dom.tlRuler.appendChild(
        el('div', {
          className: 'tl-tick',
          style: { left: `${pct}%` },
          text: `${t}s`,
        })
      );
    }

    // Camera cut segments
    this.dom.tlCutsLane.innerHTML = '';
    const cuts = [...store.state.timeline.cuts].sort((a, b) => a.time - b.time);
    cuts.forEach((cut, i) => {
      const cam = store.state.cameras.find((c) => c.id === cut.cameraId);
      const startPct = (Math.min(dur, cut.time) / dur) * 100;
      const endTime = i < cuts.length - 1 ? Math.min(dur, cuts[i + 1].time) : dur;
      const widthPct = Math.max(2, ((endTime - cut.time) / dur) * 100);
      const handle =
        i > 0
          ? el('div', {
              className: 'cut-handle',
              title: '左右拖曳調整切鏡時間點（按住 Shift 微調）',
            })
          : null;

      if (handle) {
        let draggingCut = false;
        handle.addEventListener('pointerdown', (e) => {
          if (e.button !== 0) return;
          e.stopPropagation();
          draggingCut = true;
          handle.classList.add('dragging');
          handle.setPointerCapture(e.pointerId);
        });
        handle.addEventListener('pointermove', (e) => {
          if (!draggingCut) return;
          const t = this._clientXToTime(e.clientX, e.shiftKey ? 0.01 : 0.05);
          moveCameraCut(cut.id, t, false);
          this.seekTime(cut.time, true);
          // Live update current & previous cut segment positions
          const sortedCuts = [...store.state.timeline.cuts].sort((a, b) => a.time - b.time);
          const idxNow = sortedCuts.findIndex((c) => c.id === cut.id);
          const endT = idxNow < sortedCuts.length - 1 ? Math.min(dur, sortedCuts[idxNow + 1].time) : dur;
          seg.style.left = `${(Math.min(dur, cut.time) / dur) * 100}%`;
          seg.style.width = `${Math.max(2, ((endT - cut.time) / dur) * 100)}%`;
          if (idxNow > 0 && seg.previousElementSibling) {
            const prevCut = sortedCuts[idxNow - 1];
            seg.previousElementSibling.style.width = `${Math.max(2, ((cut.time - prevCut.time) / dur) * 100)}%`;
          }
        });
        const endCutDrag = () => {
          if (!draggingCut) return;
          draggingCut = false;
          handle.classList.remove('dragging');
          this.engine.commitHistory();
          store.emit('timeline:changed');
          this.refreshInspector();
        };
        handle.addEventListener('pointerup', endCutDrag);
        handle.addEventListener('pointercancel', endCutDrag);
      }

      const seg = el('div', {
        className: 'cut-segment',
        style: {
          left: `${startPct}%`,
          width: `${widthPct}%`,
          background: cam ? `${cam.color}cc` : '#3b82f6cc',
          paddingLeft: i > 0 ? '11px' : '7px',
        },
        title: `${cam ? cam.name : cut.cameraId} (${cut.time.toFixed(2)}s)`,
      }, [
        handle,
        el('span', { text: cam ? cam.name : cut.cameraId }),
        cuts.length > 1 &&
          el('button', {
            className: 'cut-del',
            text: '✕',
            title: '移除此切鏡點',
            onClick: (e) => {
              e.stopPropagation();
              removeCameraCut(cut.id);
              this.engine.commitHistory();
            },
          }),
      ]);
      this.dom.tlCutsLane.appendChild(seg);
    });

    // Keyframe diamonds (inherits entity color, customizable color popover, filterable by selection!)
    this.dom.tlKfLane.innerHTML = '';
    const filterOnly = Boolean(store.state.timeline.filterSelectedOnly);
    const sel = store.state.selection;
    const selObjId =
      sel.type === 'object' || sel.type === 'joint' || sel.type === 'ik' ? sel.id : null;
    const selCamId = sel.type === 'camera' ? sel.id : store.state.activeCameraId;

    for (const kf of store.state.timeline.keyframes) {
      if (filterOnly) {
        if (kf.targetType === 'object' && selObjId && kf.targetId !== selObjId) continue;
        if (kf.targetType === 'camera' && selObjId) continue;
        if (kf.targetType === 'object' && !selObjId) continue;
        if (kf.targetType === 'camera' && !selObjId && kf.targetId !== selCamId) continue;
      }

      const pct = (Math.min(dur, kf.time) / dur) * 100;
      const isCam = kf.targetType === 'camera';
      const hasPose = Boolean(kf.poseData || kf.vrmPoseData);
      const labelType = isCam ? '機位' : hasPose ? '角色姿勢' : '物件';
      const ownerName = store.getEntityName(kf.targetType, kf.targetId);
      const kfColor = kf.color || store.getEntityColor(kf.targetType, kf.targetId);
      const isKfSelected = store.state.timeline.selectedKeyframeId === kf.id;

      const diamond = el('div', {
        className: `kf-diamond ${isCam ? 'cam-kf' : ''} ${isKfSelected ? 'kf-selected' : ''}`,
        style: { left: `${pct}%`, background: kfColor },
        title: `${ownerName}（${labelType}）@ ${kf.time.toFixed(2)}s\n點擊跳轉＋自訂顏色 / 拖曳移動 / 右鍵刪除`,
        onContextmenu: (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.dom.kfColorPopover?.classList.add('hidden');
          removeKeyframe(kf.id);
          this.engine.commitHistory();
          showToast(`已刪除「${ownerName}」關鍵影格`);
        },
      });

      let draggingKf = false;
      let startX = 0;
      let moved = false;
      let activeKf = kf;
      let wasAltClone = false;

      diamond.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.stopPropagation();
        draggingKf = true;
        moved = false;
        startX = e.clientX;
        activeKf = kf;
        wasAltClone = false;
        if (e.altKey) {
          const cloned = cloneKeyframe(kf.id);
          if (cloned) {
            activeKf = cloned;
            wasAltClone = true;
          }
        }
        diamond.classList.add('dragging');
        diamond.setPointerCapture(e.pointerId);
      });

      diamond.addEventListener('pointermove', (e) => {
        if (!draggingKf) return;
        if (Math.abs(e.clientX - startX) > 3) moved = true;
        if (!moved) return;
        const t = this._clientXToTime(e.clientX, e.shiftKey ? 0.01 : 0.05);
        moveKeyframe(activeKf.id, t, false);
        diamond.style.left = `${(Math.min(dur, activeKf.time) / dur) * 100}%`;
        diamond.title = `${ownerName}（${labelType}）@ ${activeKf.time.toFixed(2)}s`;
        this.seekTime(activeKf.time, true);
      });

      const endKfDrag = (e) => {
        if (!draggingKf) return;
        draggingKf = false;
        diamond.classList.remove('dragging');
        if (wasAltClone) {
          if (!moved) {
            const origT = activeKf.time ?? 0;
            const nextT = origT >= dur - 0.05
              ? Math.max(0, Number((origT - 0.3).toFixed(2)))
              : Math.min(dur, Number((origT + 0.3).toFixed(2)));
            moveKeyframe(activeKf.id, nextT, false);
          }
          store.state.timeline.selectedKeyframeId = activeKf.id;
          this.seekTime(activeKf.time);
          this.engine.commitHistory();
          store.emit('timeline:changed');
          showToast(`已 Alt 複製「${ownerName}」關鍵影格至 ${activeKf.time.toFixed(2)}s`, 'success');
          return;
        }
        if (moved) {
          this.engine.commitHistory();
          store.emit('timeline:changed');
          this.refreshInspector();
          showToast(`「${ownerName}」關鍵影格已移至 ${kf.time.toFixed(2)}s`);
        } else {
          store.state.timeline.selectedKeyframeId = kf.id;
          this.seekTime(kf.time);
          this._openKeyframeColorPopover(kf, ownerName, labelType, diamond);
        }
      };

      diamond.addEventListener('pointerup', endKfDrag);
      diamond.addEventListener('pointercancel', endKfDrag);

      (isCam ? this.dom.tlCutsLane : this.dom.tlKfLane).appendChild(diamond);
    }

    // Conditional 3D Spatial Path track: ONLY visible when the currently selected entity has >= 1 path!
    // Conditional Procedural Motion track: draggable duration & reusable clips right below Keyframes!
    this._renderMotionTimelineTrack(dur);
    this._renderPathTimelineTrack(dur);
    // Conditional Opacity track: ONLY visible when the currently selected object/group has opacity clips!
    this._renderOpacityTimelineTrack(dur);

    this.updatePlayheadUI();
  }

  _getSelectedPathOwner() {
    const sel = store.state.selection;
    if (sel.type === 'object' || sel.type === 'joint' || sel.type === 'ik') {
      const m = store.state.objects.find((o) => o.id === sel.id);
      return m ? { ownerType: 'object', meta: m } : null;
    }
    if (sel.type === 'camera') {
      const m = store.state.cameras.find((c) => c.id === sel.id);
      return m ? { ownerType: 'camera', meta: m } : null;
    }
    if (sel.type === 'light') {
      const m = store.state.lights.find((l) => l.id === sel.id);
      return m ? { ownerType: 'light', meta: m } : null;
    }
    if (sel.type === 'pathPoint' || sel.type === 'pathSegment' || sel.type === 'pathMarker') {
      const ownerType = sel.ownerType || 'object';
      const m = this.engine._getPathOwnerMeta(ownerType, sel.id);
      return m ? { ownerType, meta: m } : null;
    }
    return null;
  }

  _renderMotionTimelineTrack(dur) {
    const row = this.dom.tlMotionRow;
    const lane = this.dom.tlMotionLane;
    if (!row || !lane) return;

    const sel = store.state.selection;
    const isObjSel = sel.type === 'object' || sel.type === 'joint' || sel.type === 'ik';
    let objMeta = isObjSel ? store.state.objects.find((o) => o.id === sel.id && o.type === 'mannequin') : null;
    if (!objMeta) {
      const withClips = store.state.objects.filter(
        (o) => o.type === 'mannequin' && ensureMotionClips(o).length > 0
      );
      if (withClips.length === 1) objMeta = withClips[0];
    }
    const clips = objMeta ? ensureMotionClips(objMeta) : [];

    if (!objMeta || clips.length === 0) {
      row.classList.add('hidden');
      lane.innerHTML = '';
      return;
    }

    row.classList.remove('hidden');
    lane.innerHTML = '';

    const labelMap = {
      walk: '🚶 走路',
      run: '🏃 跑步',
      talk: '🗣️ 交談',
      idle: '🧍 待機',
    };

    for (const clip of clips) {
      const start = Math.max(0, clip.startTime ?? 0);
      const cDur = Math.max(0.2, clip.duration ?? 3.0);
      const leftPct = (Math.min(dur, start) / dur) * 100;
      const widthPct = Math.max(2.5, (Math.min(dur - start, cDur) / dur) * 100);
      const typeLabel = labelMap[clip.type] || clip.type;
      const isSelected = objMeta.selectedMotionClipId === clip.id;

      const labelSpan = el('span', {
        text: `${typeLabel} (${cDur.toFixed(1)}s)`,
        style: { overflow: 'hidden', textOverflow: 'ellipsis' },
      });

      const delBtn = el('button', {
        className: 'path-tl-clip-del',
        text: '✕',
        title: '刪除此循環動作段落',
        onClick: (e) => {
          e.stopPropagation();
          this.engine.removeMotionClip(objMeta.id, clip.id);
          showToast(`已刪除「${typeLabel}」段落`);
        },
      });

      const resizeHandle = el('div', {
        className: 'motion-tl-resize',
        title: '左右拖曳調整動作持續時長（秒數）',
      });

      const bar = el(
        'div',
        {
          className: `motion-tl-clip ${isSelected ? 'active' : ''}`,
          style: { left: `${leftPct}%`, width: `${widthPct}%` },
          title: `${objMeta.name} ${typeLabel}\n起點 ${start.toFixed(2)}s，持續 ${cDur.toFixed(2)}s\n（拖曳移動起點｜拉右邊界改時長｜Alt＋左鍵複製到其他時間點）`,
        },
        [labelSpan, delBtn, resizeHandle]
      );

      let dragMode = null; // 'move' | 'resize'
      let startX = 0;
      let origStart = start;
      let origDur = cDur;
      let moved = false;
      let activeClip = clip;
      let wasAltClone = false;

      bar.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || e.target.closest('.path-tl-clip-del')) return;
        e.stopPropagation();
        dragMode = e.target.closest('.motion-tl-resize') ? 'resize' : 'move';
        startX = e.clientX;
        origStart = clip.startTime ?? 0;
        origDur = clip.duration ?? 3.0;
        moved = false;
        activeClip = clip;
        wasAltClone = false;
        if (e.altKey && dragMode === 'move') {
          const cloned = this.engine.cloneMotionClip(objMeta.id, clip.id);
          if (cloned) {
            activeClip = cloned;
            wasAltClone = true;
          }
        }
        bar.classList.add('dragging');
        bar.setPointerCapture(e.pointerId);
      });

      bar.addEventListener('pointermove', (e) => {
        if (!dragMode) return;
        const laneRect = lane.getBoundingClientRect();
        const laneW = Math.max(1, laneRect.width);
        const dx = e.clientX - startX;
        if (Math.abs(dx) > 2) moved = true;
        if (!moved) return;
        const dtSec = (dx / laneW) * dur;
        const step = e.shiftKey ? 0.01 : 0.05;

        if (dragMode === 'move') {
          const raw = Math.round((origStart + dtSec) / step) * step;
          const nextStart = Math.max(0, Math.min(Math.max(0, dur - 0.2), Number(raw.toFixed(2))));
          activeClip.startTime = nextStart;
          bar.style.left = `${(nextStart / dur) * 100}%`;
          bar.style.width = `${Math.max(2.5, (Math.min(dur - nextStart, activeClip.duration) / dur) * 100)}%`;
        } else {
          const raw = Math.round((origDur + dtSec) / step) * step;
          const maxLen = Math.max(0.2, dur - (activeClip.startTime ?? 0));
          const nextDur = Math.max(0.2, Math.min(maxLen, Number(raw.toFixed(2))));
          activeClip.duration = nextDur;
          bar.style.width = `${Math.max(2.5, (nextDur / dur) * 100)}%`;
          labelSpan.textContent = `${typeLabel} (${nextDur.toFixed(1)}s)`;
        }
        this.engine.evaluateAtTime(store.state.timeline.currentTime, 0, false, true);
      });

      const endDrag = () => {
        if (!dragMode) return;
        dragMode = null;
        bar.classList.remove('dragging');
        objMeta.selectedMotionClipId = activeClip.id;
        if (wasAltClone) {
          if (!moved) {
            const curS = activeClip.startTime ?? 0;
            const offset = Math.min(dur - 0.2, Number((curS + activeClip.duration + 0.2).toFixed(2)));
            activeClip.startTime = offset > curS + 0.05 ? offset : Math.max(0, Number((curS + 0.5).toFixed(2)));
          }
          this.engine.evaluateAtTime(store.state.timeline.currentTime, 0, false, true);
          this.engine.commitHistory();
          store.emit('timeline:changed');
          store.emit('inspector:refresh');
          showToast(`已 Alt 複製「${typeLabel}」段落至 ${activeClip.startTime.toFixed(2)}s`, 'success');
          return;
        }
        if (moved) {
          this.engine.commitHistory();
          store.emit('timeline:changed');
          store.emit('inspector:refresh');
        } else {
          store.emit('inspector:refresh');
        }
      };

      bar.addEventListener('pointerup', endDrag);
      bar.addEventListener('pointercancel', endDrag);

      lane.appendChild(bar);
    }
  }

  _renderOpacityTimelineTrack(dur) {
    const row = this.dom.tlOpacityRow;
    const lane = this.dom.tlOpacityLane;
    if (!row || !lane) return;

    const sel = store.state.selection;
    const isObjSel = sel.type === 'object' || sel.type === 'joint' || sel.type === 'ik';
    const objMeta = isObjSel ? store.state.objects.find((o) => o.id === sel.id) : null;
    const clips = Array.isArray(objMeta?.opacityClips) ? objMeta.opacityClips : [];

    if (!objMeta || clips.length === 0) {
      row.classList.add('hidden');
      lane.innerHTML = '';
      return;
    }

    row.classList.remove('hidden');
    lane.innerHTML = '';

    for (const clip of clips) {
      const start = Math.max(0, clip.startTime ?? 0);
      const cDur = Math.max(0.05, clip.duration ?? 2.0);
      const leftPct = (Math.min(dur, start) / dur) * 100;
      const widthPct = Math.max(2.5, (Math.min(dur - start, cDur) / dur) * 100);

      const labelSpan = el('span', {
        text: `👻 ${clip.startOpacity}%→${clip.endOpacity}% (${cDur.toFixed(1)}s)`,
        style: { overflow: 'hidden', textOverflow: 'ellipsis' },
      });

      const delBtn = el('button', {
        className: 'path-tl-clip-del',
        text: '✕',
        title: '刪除此透明度片段',
        onClick: (e) => {
          e.stopPropagation();
          this.engine.removeOpacityClip(objMeta.id, clip.id);
          showToast('已刪除透明度片段');
        },
      });

      const resizeHandle = el('div', {
        className: 'opacity-tl-resize',
        title: '左右拖曳調整持續長度（秒數）',
      });

      const bar = el(
        'div',
        {
          className: `opacity-tl-clip ${clip.enabled === false ? 'disabled' : ''}`,
          style: { left: `${leftPct}%`, width: `${widthPct}%` },
          title: `${objMeta.name} 透明度 ${clip.startOpacity}% → ${clip.endOpacity}%\n起點 ${start.toFixed(2)}s，持續 ${cDur.toFixed(2)}s\n（拖曳移動起點｜拉右邊界調整長度）`,
        },
        [labelSpan, delBtn, resizeHandle]
      );

      // Drag bar body horizontally to move startTime (Alt + Left-Click/Drag duplicates clip!)
      let dragMode = null; // 'move' | 'resize'
      let startX = 0;
      let origStart = start;
      let origDur = cDur;
      let moved = false;
      let activeClip = clip;
      let wasAltClone = false;

      bar.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || e.target.closest('.path-tl-clip-del')) return;
        e.stopPropagation();
        dragMode = e.target.closest('.opacity-tl-resize') ? 'resize' : 'move';
        startX = e.clientX;
        origStart = clip.startTime ?? 0;
        origDur = clip.duration ?? 2.0;
        moved = false;
        activeClip = clip;
        wasAltClone = false;
        if (e.altKey && dragMode === 'move') {
          const cloned = this.engine.cloneOpacityClip(objMeta.id, clip.id);
          if (cloned) {
            activeClip = cloned;
            wasAltClone = true;
          }
        }
        bar.classList.add('dragging');
        bar.setPointerCapture(e.pointerId);
      });

      bar.addEventListener('pointermove', (e) => {
        if (!dragMode) return;
        const dx = e.clientX - startX;
        if (Math.abs(dx) > 3) moved = true;
        const laneW = Math.max(1, lane.clientWidth);
        const dtSec = (dx / laneW) * dur;
        const snap = e.shiftKey ? 0.01 : 0.05;
        if (dragMode === 'move') {
          const nextStart = Math.max(0, Math.min(dur - 0.1, Math.round((origStart + dtSec) / snap) * snap));
          this.engine.updateOpacityClip(objMeta.id, activeClip.id, { startTime: nextStart }, false);
          bar.style.left = `${(Math.min(dur, activeClip.startTime) / dur) * 100}%`;
          bar.style.width = `${Math.max(2.5, (Math.min(dur - activeClip.startTime, activeClip.duration) / dur) * 100)}%`;
        } else {
          const nextDur = Math.max(0.1, Math.min(dur - origStart, Math.round((origDur + dtSec) / snap) * snap));
          this.engine.updateOpacityClip(objMeta.id, activeClip.id, { duration: nextDur }, false);
          bar.style.width = `${Math.max(2.5, (Math.min(dur - activeClip.startTime, activeClip.duration) / dur) * 100)}%`;
          labelSpan.textContent = `👻 ${activeClip.startOpacity}%→${activeClip.endOpacity}% (${activeClip.duration.toFixed(1)}s)`;
        }
      });

      const endDrag = () => {
        if (!dragMode) return;
        dragMode = null;
        bar.classList.remove('dragging');
        if (wasAltClone) {
          if (!moved) {
            const nextStart = Math.max(0, Math.min(dur - 0.1, Number((origStart + origDur).toFixed(2))));
            this.engine.updateOpacityClip(objMeta.id, activeClip.id, { startTime: nextStart }, false);
          }
          showToast(`已 Alt 複製透明度片段至 ${activeClip.startTime.toFixed(2)}s`, 'success');
        }
        store.emit('timeline:changed');
        store.emit('inspector:refresh');
        this.engine.commitHistory();
      };
      bar.addEventListener('pointerup', endDrag);
      bar.addEventListener('pointercancel', endDrag);

      lane.appendChild(bar);
    }
  }

  _renderPathTimelineTrack(dur) {
    const row = this.dom.tlPathsRow;
    const lane = this.dom.tlPathsLane;
    if (!row || !lane) return;

    const owner = this._getSelectedPathOwner();
    const paths = owner ? ensureOwnerPaths(owner.meta) : [];

    // ONLY show the 空間路徑線 track when the selected object actually has 3D paths!
    if (!owner || paths.length === 0) {
      row.classList.add('hidden');
      lane.innerHTML = '';
      return;
    }

    row.classList.remove('hidden');
    lane.innerHTML = '';
    const ownerColor = store.getEntityColor(owner.ownerType, owner.meta.id);
    const activePathId = store.state.selection.pathId || null;

    for (const p of paths) {
      const start = Math.max(0, p.startTime ?? 0);
      const totalDur = Math.max(0.1, getPathTotalDuration(p));
      const leftPct = (Math.min(dur, start) / dur) * 100;
      const widthPct = Math.max(2.5, (Math.min(dur - start, totalDur) / dur) * 100);

      const delBtn = el('button', {
        className: 'path-tl-clip-del',
        text: '✕',
        title: `刪除 ${p.name}`,
        onClick: (e) => {
          e.stopPropagation();
          this.engine.removePathFor(owner.ownerType, owner.meta.id, p.id);
          showToast(`已刪除「${p.name}」`);
        },
      });

      const clip = el(
        'div',
        {
          className: `path-tl-clip ${activePathId === p.id ? 'active-path' : ''}`,
          style: {
            left: `${leftPct}%`,
            width: `${widthPct}%`,
            background: p.enabled ? `${ownerColor}cc` : 'rgba(71,85,105,0.65)',
          },
          title: `${p.name}｜${start.toFixed(1)}s ~ ${(start + totalDur).toFixed(1)}s（總 ${totalDur.toFixed(1)}s）\n左右拖曳可調整出發時間｜空白時間段物件可自由移動`,
        },
        [
          el('span', { text: `${p.name} (${totalDur.toFixed(1)}s)` }),
          delBtn,
        ]
      );

      let draggingClip = false;
      let startClientX = 0;
      let origStart = start;
      let moved = false;
      let activePath = p;
      let wasAltClone = false;

      clip.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || e.target === delBtn) return;
        e.stopPropagation();
        draggingClip = true;
        moved = false;
        startClientX = e.clientX;
        origStart = p.startTime ?? 0;
        activePath = p;
        wasAltClone = false;
        if (e.altKey) {
          const cloned = this.engine.clonePathFor(owner.ownerType, owner.meta.id, p.id);
          if (cloned) {
            activePath = cloned;
            wasAltClone = true;
          }
        }
        clip.classList.add('dragging');
        clip.setPointerCapture(e.pointerId);
      });

      clip.addEventListener('pointermove', (e) => {
        if (!draggingClip) return;
        const dx = e.clientX - startClientX;
        if (Math.abs(dx) > 3) moved = true;
        if (!moved) return;
        const laneW = Math.max(1, lane.clientWidth);
        const dt = (dx / laneW) * dur;
        const nextStart = Math.max(0, Math.min(dur - 0.1, Number((origStart + dt).toFixed(2))));
        this.engine.movePathStartTime(owner.ownerType, owner.meta.id, activePath.id, nextStart, false);
        clip.style.left = `${(Math.min(dur, activePath.startTime) / dur) * 100}%`;
        clip.style.width = `${Math.max(2.5, (Math.min(dur - activePath.startTime, totalDur) / dur) * 100)}%`;
      });

      const endClipDrag = () => {
        if (!draggingClip) return;
        draggingClip = false;
        clip.classList.remove('dragging');
        if (wasAltClone) {
          const finalStart = moved
            ? activePath.startTime
            : Math.max(0, Math.min(dur - 0.1, Number((origStart + totalDur).toFixed(2))));
          this.engine.movePathStartTime(owner.ownerType, owner.meta.id, activePath.id, finalStart, true);
          showToast(`已 Alt 複製 3D 路徑「${activePath.name}」至 ${finalStart.toFixed(2)}s`, 'success');
          return;
        }
        if (moved) {
          this.engine.movePathStartTime(owner.ownerType, owner.meta.id, p.id, p.startTime, true);
          showToast(`${p.name} 出發時間已移至 ${p.startTime.toFixed(2)}s`);
        } else {
          this.engine.selectEntity('pathSegment', owner.meta.id, null, {
            ownerType: owner.ownerType,
            pathId: p.id,
            segIndex: 0,
          });
          this.seekTime(p.startTime ?? 0);
        }
      };

      clip.addEventListener('pointerup', endClipDrag);
      clip.addEventListener('pointercancel', endClipDrag);

      lane.appendChild(clip);
    }
  }

  _openKeyframeColorPopover(kf, ownerName, labelType, anchorEl) {
    const pop = this.dom.kfColorPopover;
    if (!pop) return;
    pop.innerHTML = '';

    const rect = anchorEl.getBoundingClientRect();
    pop.style.left = `${Math.max(12, Math.min(window.innerWidth - 220, rect.left - 80))}px`;
    pop.style.top = `${Math.max(12, rect.top - 96)}px`;

    const titleRow = el('div', { className: 'kf-popover-title' }, [
      el('span', { text: `${ownerName} · ${kf.time.toFixed(2)}s` }),
      el('button', {
        className: 'btn btn-xs btn-ghost',
        text: '選取',
        onClick: () => {
          this.engine.selectEntity(kf.targetType, kf.targetId);
          pop.classList.add('hidden');
        },
      }),
    ]);

    const swatchRow = el(
      'div',
      { className: 'kf-swatch-row' },
      KEYFRAME_COLOR_PALETTE.map((hex) =>
        el('button', {
          className: 'kf-swatch-btn',
          style: { background: hex },
          title: `設為 ${hex}`,
          onClick: () => {
            setKeyframeColor(kf.id, hex);
            pop.classList.add('hidden');
          },
        })
      )
    );

    const customPicker = el('input', {
      type: 'color',
      value: kf.color || '#f59e0b',
      title: '自訂任意顏色',
      style: { width: '24px', height: '20px', border: 'none', background: 'transparent', cursor: 'pointer' },
      onInput: (e) => {
        setKeyframeColor(kf.id, e.target.value);
      },
    });
    swatchRow.appendChild(customPicker);

    const actionRow = el('div', { style: { display: 'flex', gap: '6px', marginTop: '4px' } }, [
      el('button', {
        className: 'btn btn-xs btn-accent',
        style: { flex: 1 },
        text: '📋 複製此關鍵影格',
        onClick: () => {
          this._copiedKeyframe = structuredClone(kf);
          if (this.dom.btnPasteKf) {
            this.dom.btnPasteKf.disabled = false;
            this.dom.btnPasteKf.title = `將「${ownerName}」關鍵影格貼上到目前時間點`;
          }
          pop.classList.add('hidden');
          showToast(`已複製「${ownerName}」@ ${kf.time.toFixed(2)}s，拖到目標時間按「📌 貼上關鍵影格」即可`, 'success');
        },
      }),
      el('button', {
        className: 'btn btn-xs btn-danger',
        text: '🗑 刪除',
        onClick: () => {
          pop.classList.add('hidden');
          removeKeyframe(kf.id);
          showToast(`已刪除「${ownerName}」關鍵影格`);
        },
      }),
    ]);

    const hint = el('div', {
      style: { fontSize: '10px', color: '#94a3b8' },
      text: `${labelType}關鍵影格｜可改色、複製貼上或右鍵刪除`,
    });

    pop.append(titleRow, swatchRow, actionRow, hint);
    pop.classList.remove('hidden');
  }

  _openPathDurationPopover(info, kind) {
    const pop = this.dom.pathContextMenu;
    if (!pop) return;
    pop.innerHTML = '';

    const p = this.engine._getPathById(info.ownerType, info.ownerId, info.pathId);
    if (!p) return;
    let curVal = 1.0;
    let title = '';
    if (kind === 'segment') {
      curVal = Number(p.segmentDurations?.[info.segIndex] ?? 2.0);
      title = `⏱ ${p.name} · 線段 ${info.segIndex + 1} 秒數 (s)`;
    } else {
      const mk = p.markers?.find((m) => m.id === info.markerId);
      if (!mk) return;
      curVal = Number(mk.duration ?? 1.0);
      title = mk.type === 'hold' ? '▮ 停留秒數（動作持續）' : '▯ 定格秒數（全定格）';
    }

    pop.style.left = `${Math.max(12, Math.min(window.innerWidth - 230, info.clientX + 8))}px`;
    pop.style.top = `${Math.max(12, Math.min(window.innerHeight - 130, info.clientY - 24))}px`;

    const numInput = el('input', {
      type: 'number',
      min: '0.05',
      max: '60',
      step: '0.1',
      value: String(curVal),
      className: 'prompt-subject-input',
      style: { width: '90px', padding: '4px 6px' },
    });

    const apply = () => {
      const sec = Math.max(0.05, parseFloat(numInput.value) || 0.1);
      if (kind === 'segment') {
        this.engine.setPathSegmentDuration(info.ownerType, info.ownerId, p.id, info.segIndex, sec);
        showToast(`線段 ${info.segIndex + 1} 已設為 ${sec.toFixed(2)}s`, 'success');
      } else {
        this.engine.setPathMarkerDuration(info.ownerType, info.ownerId, p.id, info.markerId, sec);
        showToast(`已設定符號秒數為 ${sec.toFixed(2)}s`, 'success');
      }
      pop.classList.add('hidden');
    };

    numInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') apply();
      if (e.key === 'Escape') pop.classList.add('hidden');
    });

    pop.append(
      el('div', { className: 'kf-popover-title', text: title }),
      el('div', { style: { display: 'flex', gap: '6px', alignItems: 'center' } }, [
        numInput,
        el('button', { className: 'btn btn-xs btn-primary', text: '確定', onClick: apply }),
      ])
    );
    pop.classList.remove('hidden');
    setTimeout(() => {
      numInput.focus();
      numInput.select();
    }, 10);
  }

  _openPathContextMenu(info) {
    const pop = this.dom.pathContextMenu;
    if (!pop) return;
    pop.innerHTML = '';

    pop.style.left = `${Math.max(12, Math.min(window.innerWidth - 230, info.clientX + 6))}px`;
    pop.style.top = `${Math.max(12, Math.min(window.innerHeight - 180, info.clientY + 6))}px`;

    const mkBtn = (label, onClick, cls = 'btn-soft') =>
      el('button', {
        className: `btn btn-xs ${cls}`,
        style: { width: '100%', textAlign: 'left', justifyContent: 'flex-start' },
        text: label,
        onClick: () => {
          pop.classList.add('hidden');
          onClick();
        },
      });

    const items = [];
    if (info.hitType === 'pathSegment') {
      items.push(
        el('div', { className: 'kf-popover-title', text: `🧭 線段 ${info.segIndex + 1} 選項` }),
        mkBtn('● 在此新增節點 (Node)', () => {
          this.engine.insertPathNodeAt(info.ownerType, info.ownerId, info.pathId, info.segIndex, info.hitPoint);
          showToast('已於此線段新增節點 ●', 'success');
        }),
        mkBtn('▮ 在此新增「停留」(動作持續)', () => {
          this.engine.addPathMarkerAt(info.ownerType, info.ownerId, info.pathId, info.segIndex, info.hitPoint, 'hold', 1.0);
          showToast('已新增「停留 ▮」(1.0s，雙擊可改秒數)', 'success');
        }),
        mkBtn('▯ 在此新增「定格」(全定格)', () => {
          this.engine.addPathMarkerAt(info.ownerType, info.ownerId, info.pathId, info.segIndex, info.hitPoint, 'freeze', 1.0);
          showToast('已新增「定格 ▯」(1.0s，雙擊可改秒數)', 'success');
        }),
        mkBtn('⏱ 修改此段秒數...', () => {
          this._openPathDurationPopover(info, 'segment');
        })
      );
    } else if (info.hitType === 'pathMarker') {
      items.push(
        el('div', { className: 'kf-popover-title', text: '符號選項' }),
        mkBtn('⏱ 修改停留／定格秒數...', () => {
          this._openPathDurationPopover(info, 'marker');
        }),
        mkBtn(
          '✕ 刪除此符號',
          () => {
            this.engine.removePathMarker(info.ownerType, info.ownerId, info.pathId, info.markerId);
            showToast('已刪除符號');
          },
          'btn-danger'
        )
      );
    } else if (info.hitType === 'pathPoint') {
      const p = this.engine._getPathById(info.ownerType, info.ownerId, info.pathId);
      const ptsLen = p?.points?.length || 0;
      items.push(el('div', { className: 'kf-popover-title', text: `節點 ${info.pointIndex + 1}` }));
      if (ptsLen > 2) {
        items.push(
          mkBtn(
            '✕ 刪除此節點',
            () => {
              this.engine.removePathPoint(info.ownerType, info.ownerId, info.pathId, info.pointIndex);
              showToast('已刪除路徑節點');
            },
            'btn-danger'
          )
        );
      } else {
        items.push(el('div', { style: { fontSize: '11px', color: '#94a3b8' }, text: '至少需保留起點與終點' }));
      }
    }

    pop.append(...items);
    pop.classList.remove('hidden');
  }

  openApplyTransformMenu() {
    const objMeta = store.getSelectedObjectMeta();
    if (!objMeta) {
      showToast('請先選取一個物件或角色再按 Ctrl+A', 'error');
      return;
    }
    const pop = this.dom.pathContextMenu;
    if (!pop) return;
    pop.innerHTML = '';

    const vw = this.engine.viewportWrap.getBoundingClientRect();
    pop.style.left = `${Math.round(vw.left + vw.width / 2 - 110)}px`;
    pop.style.top = `${Math.round(vw.top + vw.height / 2 - 90)}px`;

    const mkBtn = (label, onClick, cls = 'btn-soft') =>
      el('button', {
        className: `btn btn-xs ${cls}`,
        style: { width: '100%', justifyContent: 'flex-start' },
        text: label,
        onClick: () => {
          pop.classList.add('hidden');
          onClick();
        },
      });

    pop.append(
      el('div', { className: 'kf-popover-title', text: `Apply Transform (Ctrl+A) · ${objMeta.name}` }),
      mkBtn(
        '✅ 旋轉與縮放 (Rotation & Scale · 推薦)',
        () => {
          if (this.engine.applyObjectTransform(objMeta.id, 'rotScale')) {
            showToast(`已套用「${objMeta.name}」的旋轉與縮放`, 'success');
          }
        },
        'btn-accent'
      ),
      mkBtn('✅ 僅旋轉 (Rotation)', () => {
        if (this.engine.applyObjectTransform(objMeta.id, 'rotation')) {
          showToast(`已套用「${objMeta.name}」的旋轉`, 'success');
        }
      }),
      mkBtn('✅ 僅縮放 (Scale)', () => {
        if (this.engine.applyObjectTransform(objMeta.id, 'scale')) {
          showToast(`已套用「${objMeta.name}」的縮放`, 'success');
        }
      }),
      mkBtn('🌐 全部套用 (含位置，原點歸世界中心)', () => {
        if (this.engine.applyObjectTransform(objMeta.id, 'all')) {
          showToast(`已套用「${objMeta.name}」全部變換（原點歸至中心）`, 'success');
        }
      }),
      mkBtn('🎯 原點歸回物件本體 (Set Origin)', () => {
        if (this.engine.setOriginToGeometry(objMeta.id)) {
          showToast(`已將「${objMeta.name}」移動重心移回物件本體`, 'success');
        }
      })
    );
    pop.classList.remove('hidden');
  }

  openStoryboardModal() {
    if (!this.dom.storyboardModal) return;
    this._refreshStoryboard?.();
    this.dom.storyboardModal.classList.remove('hidden');
  }

  syncInspectorTabs() {
    this.dom.inspectorTabs?.querySelectorAll('button').forEach((b) =>
      b.classList.toggle('active', b.dataset.tab === store.state.inspectorTab)
    );
  }

  updatePlayheadUI() {
    const tl = store.state.timeline;
    this.dom.tlTimecode.textContent = `${formatTimecode(tl.currentTime)} / ${formatTimecode(tl.duration)}`;
    const laneW = Math.max(1, this.dom.timelineTracks.clientWidth - 76);
    const ratio = Math.max(0, Math.min(1, tl.currentTime / Math.max(0.1, tl.duration)));
    this.dom.tlPlayhead.style.left = `${76 + ratio * laneW}px`;
  }

  updatePlayButtonUI() {
    const playing = Boolean(store.state.timeline.playing);
    const nextState = playing ? '1' : '0';
    if (this.dom.btnTlPlay.dataset.playState !== nextState) {
      this.dom.btnTlPlay.dataset.playState = nextState;
      this.dom.btnTlPlay.textContent = playing ? '⏸ 暫停' : '▶ 播放';
    }
  }

  updateRecordingUI() {
    const rec = store.state.recording.isRecording;
    this.dom.btnLiveRecord.classList.toggle('recording', rec);
    this.dom.liveRecLabel.textContent = rec ? '停止錄影' : '即時錄影';
    this.dom.recHud.classList.toggle('hidden', !rec);
    if (store.state.inspectorTab === 'export') this.refreshInspector();
  }

  renderExtraPips() {
    const container = this.dom.extraPipsContainer;
    if (!container) return;
    if (!Array.isArray(store.state.extraPips)) store.state.extraPips = [];

    // Prune invalid camera references to fallback camera
    const fallbackId = store.state.cameras[0]?.id || 'cam-1';
    for (const p of store.state.extraPips) {
      if (!store.state.cameras.some((c) => c.id === p.cameraId)) {
        p.cameraId = fallbackId;
      }
    }

    // Update main PiP "+" button state (max 3 extra monitors)
    if (this.dom.btnAddPip) {
      const full = store.state.extraPips.length >= 3;
      this.dom.btnAddPip.disabled = full;
      this.dom.btnAddPip.title = full
        ? '已達上限（最多新增 3 個額外預覽畫面）'
        : `在下方新增預覽畫面（目前 ${store.state.extraPips.length}/3）`;
    }

    container.innerHTML = '';
    for (const pipCfg of store.state.extraPips.slice(0, 3)) {
      const sel = el(
        'select',
        {
          className: 'pip-cam-select',
          title: '選擇此預覽畫面要監看的機位',
          onClick: (e) => e.stopPropagation(),
          onChange: (e) => {
            e.stopPropagation();
            pipCfg.cameraId = e.target.value;
            this.syncViewportOverlays();
          },
        },
        store.state.cameras.map((c) =>
          el('option', { value: c.id, text: c.name, selected: c.id === pipCfg.cameraId })
        )
      );

      const closeBtn = el('button', {
        className: 'pip-close-btn',
        text: '✕',
        title: '關閉此預覽畫面',
        onClick: (e) => {
          e.stopPropagation();
          store.state.extraPips = store.state.extraPips.filter((p) => p.id !== pipCfg.id);
          this.renderExtraPips();
          this.syncViewportOverlays();
        },
      });

      const card = el(
        'div',
        {
          className: 'pip-overlay pip-extra',
          dataset: { pipId: pipCfg.id },
          title: '點擊切換主成片機位至本畫面鏡頭',
          onClick: () => {
            this.engine.setActiveCamera(pipCfg.cameraId);
          },
        },
        [
          el('div', { className: 'pip-header' }, [sel, closeBtn]),
          el('div', { className: 'pip-footer', text: '點擊設為主機位' }),
        ]
      );

      container.appendChild(card);
    }
  }

  syncViewportOverlays() {
    const pgmId = this.engine.currentProgramCamId || store.state.activeCameraId;
    const cam = store.state.cameras.find((c) => c.id === pgmId) || store.getActiveCamera();
    const camName = cam ? cam.name : 'CAM 1';
    const isDirector = store.state.viewMode === 'director';
    const w = this.engine.viewportWrap.clientWidth;
    const h = this.engine.viewportWrap.clientHeight;

    // PiP Overlay (Director mode only)
    const showPip = isDirector && store.state.overlays.pipMonitor && w > 520 && h > 320;
    this.dom.pipOverlay.classList.toggle('hidden', !showPip);
    if (showPip) {
      const pip = this.engine.getPipRect();
      Object.assign(this.dom.pipOverlay.style, {
        left: `${pip.left}px`,
        top: `${pip.top}px`,
        width: `${pip.width}px`,
        height: `${pip.height}px`,
      });
      this.dom.pipCamName.textContent = camName;
    }

    // Extra stacked PiP Overlays (up to 3)
    if (this.dom.extraPipsContainer) {
      this.dom.extraPipsContainer.classList.toggle('hidden', !showPip);
      if (showPip) {
        const rects = this.engine.getExtraPipRects();
        const rectById = new Map(rects.map((r) => [r.id, r]));
        this.dom.extraPipsContainer.querySelectorAll('.pip-extra').forEach((node) => {
          const r = rectById.get(node.dataset.pipId);
          if (!r) {
            node.classList.add('hidden');
            return;
          }
          node.classList.remove('hidden');
          Object.assign(node.style, {
            left: `${r.left}px`,
            top: `${r.top}px`,
            width: `${r.width}px`,
            height: `${r.height}px`,
          });
        });
      }
    }

    // Axis legend & 3D orientation compass only in Director View
    this.dom.axisLegend.classList.toggle('hidden', !isDirector);
    this.dom.viewCompassWrap?.classList.toggle('hidden', !isDirector);

    // Program Frame Overlay (Program mode only)
    const showProgram = !isDirector;
    this.dom.programOverlay.classList.toggle('hidden', !showProgram);
    if (showProgram) {
      const rect = this.engine.getProgramViewportRect();
      Object.assign(this.dom.programOverlay.style, {
        left: `${rect.x}px`,
        top: `${rect.y}px`,
        width: `${rect.width}px`,
        height: `${rect.height}px`,
      });
      this.dom.programCamBadge.textContent = `PGM • ${camName}`;
      this.dom.frameThirds.classList.toggle('hidden', !store.state.overlays.thirds);
      this.dom.frameSafe.classList.toggle('hidden', !store.state.overlays.safeFrame);
    }

    this.updatePlayheadUI();
  }

  _syncOverlaysLoop() {
    const ro = new ResizeObserver(() => this.syncViewportOverlays());
    ro.observe(this.engine.viewportWrap);

    // Live 3D Orientation Compass render loop (synced with Director Camera quaternion)
    const invQ = new THREE.Quaternion();
    const tmpV = new THREE.Vector3();
    let compassCtx = null;
    let lastCompassKey = '';
    const drawCompass = () => {
      requestAnimationFrame(drawCompass);
      const canvas = this.dom.viewCompassCanvas;
      if (!canvas || store.state.viewMode !== 'director') return;
      const q = this.engine.directorCamera.quaternion;
      const key = `${q.x.toFixed(3)},${q.y.toFixed(3)},${q.z.toFixed(3)},${q.w.toFixed(3)}|${store.state.coordSystem}`;
      if (key === lastCompassKey) return;
      lastCompassKey = key;
      if (!compassCtx) compassCtx = canvas.getContext('2d');
      const ctx = compassCtx;
      const w = canvas.width;
      const h = canvas.height;
      const cx = w / 2;
      const cy = h / 2;
      const r = 30;

      ctx.clearRect(0, 0, w, h);

      // Transparent background with ultra-subtle outer ring
      ctx.beginPath();
      ctx.arc(cx, cy, r + 9, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
      ctx.lineWidth = 1;
      ctx.stroke();

      invQ.copy(this.engine.directorCamera.quaternion).invert();
      const zUp = store.state.coordSystem === 'z-up';
      // Axes using -Y, Y, -X, X, -Z, Z labels
      const axes = [
        { vec: [1, 0, 0], label: 'X', color: '#ef4444', pos: true },
        { vec: [-1, 0, 0], label: '-X', color: '#7f1d1d', pos: false },
        { vec: [0, 1, 0], label: zUp ? 'Z' : 'Y', color: zUp ? '#3b82f6' : '#22c55e', pos: true },
        { vec: [0, -1, 0], label: zUp ? '-Z' : '-Y', color: '#1e3a8a', pos: false },
        { vec: [0, 0, 1], label: zUp ? 'Y' : 'Z', color: zUp ? '#22c55e' : '#3b82f6', pos: true },
        { vec: [0, 0, -1], label: zUp ? '-Y' : '-Z', color: '#14532d', pos: false },
      ];

      const projected = axes.map((ax) => {
        tmpV.set(ax.vec[0], ax.vec[1], ax.vec[2]).applyQuaternion(invQ);
        return {
          ...ax,
          px: cx + tmpV.x * r,
          py: cy - tmpV.y * r,
          pz: tmpV.z,
        };
      });

      // Depth-sort back to front
      projected.sort((a, b) => a.pz - b.pz);

      for (const a of projected) {
        if (a.pos) {
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.lineTo(a.px, a.py);
          ctx.strokeStyle = a.color;
          ctx.lineWidth = 2.2;
          ctx.stroke();
        }
        const dotR = a.pos ? 10 : 8;
        ctx.beginPath();
        ctx.arc(a.px, a.py, dotR, 0, Math.PI * 2);
        ctx.fillStyle = a.color;
        ctx.fill();
        if (a.pos) {
          ctx.strokeStyle = 'rgba(255,255,255,0.65)';
          ctx.lineWidth = 1;
          ctx.stroke();
        }
        ctx.fillStyle = '#ffffff';
        ctx.font = a.pos ? 'bold 10px sans-serif' : '9px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(a.label, a.px, a.py + 0.5);
      }

      // Live camera viewing direction label using X / -X / Y / -Y / Z / -Z
      if (this.dom.compassDirLabel) {
        const camPos = this.engine.directorCamera.position;
        const tgt = this.engine.orbit.target;
        const dx = camPos.x - tgt.x;
        const dy = camPos.y - tgt.y;
        const dz = camPos.z - tgt.z;
        const horiz = Math.hypot(dx, dz) || 0.001;
        let dirLabel = 'Y';
        if (dy / horiz > 1.7) dirLabel = zUp ? '+Z (頂)' : '+Y (頂)';
        else if (dy / horiz < -1.2) dirLabel = zUp ? '-Z (底)' : '-Y (底)';
        else {
          const deg = ((Math.atan2(dx, dz) * 180) / Math.PI + 360) % 360;
          if (deg < 25 || deg >= 335) dirLabel = 'Y';
          else if (deg < 65) dirLabel = 'X / Y';
          else if (deg < 115) dirLabel = 'X';
          else if (deg < 155) dirLabel = 'X / -Y';
          else if (deg < 205) dirLabel = '-Y';
          else if (deg < 245) dirLabel = '-X / -Y';
          else if (deg < 295) dirLabel = '-X';
          else dirLabel = '-X / Y';
        }
        this.dom.compassDirLabel.textContent = dirLabel;
      }
    };
    drawCompass();
  }
}
