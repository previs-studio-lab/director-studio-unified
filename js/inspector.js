import {
  store,
  LIGHT_PRESETS,
  RESOLUTION_PRESETS,
  isZUp,
  toDisplayVec3,
  fromDisplayVec3,
} from './state.js';
import { JOINT_LABELS, IK_LIMB_LABELS, HAND_GESTURES, MANNEQUIN_REF_HEIGHT } from './mannequin.js';
import { VRM_POSE_PRESETS, VRM_BONE_LABELS } from './loaders.js';
import { importMixamoAnimationFile } from './mixamoImporter.js';
import {
  capturePoseFromImageFile,
  captureActionFromVideoFile,
  captureMultiPosesFromImageFile,
  captureMultiActionFromVideoFile,
} from './mediaMocap.js';
import { addCameraCut, addKeyframeForSelection, addKeyframeForObject } from './timeline.js';
import { renderPromptTab, copyTextToClipboard } from './panelPrompt.js';
import {
  getCustomLibrary,
  saveCustomStaticPose,
  deleteCustomStaticPose,
  importCustomPosesJSON,
  saveCustomDynamicActionFromObject,
  saveImportedDynamicAction,
  saveImportedStaticPose,
  deleteCustomDynamicAction,
  applyDynamicActionToMannequin,
  saveCustomGroupActionFromSelection,
  saveImportedGroupAction,
  deleteCustomGroupAction,
  applyGroupActionToSelection,
  rotateLastGroupActionRoles,
  buildCustomLibraryPromptSnippet,
  pickLibrarySavePath,
  saveJsonFileAs,
} from './customLibrary.js';
import {
  buildParentChildCard,
  buildPathCard,
  buildProceduralMotionCard,
  buildOpacityCard,
} from './panelHierarchyPath.js';
import {
  el,
  makeCard,
  makeRangeField,
  makeVec3Field,
  makeColorRow,
  fovToFocalMm,
  showToast,
} from './uiHelpers.js';

const RAD2DEG = 180 / Math.PI;
const DEG2RAD = Math.PI / 180;
let keepDimAspect = true;

const CAMERA_MOTIONS = [
  { value: 'none', label: '靜止機位 (Static)' },
  { value: 'dolly-in', label: '緩慢推進 (Dolly In)' },
  { value: 'dolly-out', label: '緩慢拉遠 (Dolly Out)' },
  { value: 'orbit', label: '360° 環繞展示 (Orbit)' },
  { value: 'pan', label: '水平左右搖鏡 (Pan)' },
  { value: 'crane', label: '升降臂運鏡 (Crane)' },
  { value: 'handheld', label: '手持呼吸感 (Handheld)' },
];

const BACKDROP_MODES = [
  { value: 'studio', label: '攝影棚深色背景' },
  { value: 'color', label: '自訂純色背景' },
  { value: 'greenscreen', label: '綠幕去背 (Chroma Green)' },
  { value: 'transparent', label: '透明背景 (PNG Alpha)' },
  { value: 'image', label: '自訂背景圖' },
  { value: 'hdri', label: 'HDRI 360° 環境光' },
];

export function renderInspector(container, engine, actions) {
  const tab = store.state.inspectorTab;
  container.innerHTML = '';

  try {
    if (tab === 'stage') renderStageTab(container, engine, actions);
    else if (tab === 'pose') renderPoseTab(container, engine);
    else if (tab === 'camera') renderCameraTab(container, engine);
    else if (tab === 'light') renderLightTab(container, engine, actions);
    else if (tab === 'prompt') renderPromptTab(container, engine, () => store.emit('inspector:refresh'));
    else if (tab === 'export') renderExportTab(container, engine, actions);
  } catch (err) {
    console.error('renderInspector error:', err);
    container.appendChild(
      makeCard('⚠️ 面板渲染發生錯誤', [
        el('div', {
          className: 'card-hint',
          text: `錯誤訊息：${err?.message || err}`,
        }),
      ])
    );
  }
}

// ---------- Tab 1: Stage / Object ----------

function renderStageTab(container, engine, actions) {
  const selectedIds = store.getSelectedObjectIds();
  const objMeta = store.getSelectedObjectMeta();
  const rt = objMeta ? store.runtime.objects.get(objMeta.id) : null;

  if (!objMeta || !rt) {
    container.appendChild(
      makeCard('物件屬性', [
        el('div', {
          className: 'card-hint',
          text: '請在 3D 畫面或左側「場景大綱」點選任一物件或角色（勾選或按住 Ctrl/Shift 可多選合併群組），即可調整位置、旋轉、縮放、材質與動畫。',
        }),
      ])
    );
    return;
  }

  // Multi-selection quick action card
  if (selectedIds.length > 1) {
    const topCount = engine._filterTopLevelIds(selectedIds).length;
    container.appendChild(
      makeCard(`多選操作（已選取 ${selectedIds.length} 個物件）`, [
        el('div', {
          className: 'card-hint',
          text: '可將多個物件合併成群組一起移動、旋轉、縮放，或一次批次複製／刪除。',
        }),
        el('div', { className: 'btn-row', style: { flexWrap: 'wrap' } }, [
          topCount >= 2 &&
            el('button', {
              className: 'btn btn-xs btn-accent',
              text: '📦 合併群組 (Ctrl+G)',
              onClick: () => actions.groupSelected(),
            }),
          selectedIds.length >= 2 &&
            el('button', {
              className: 'btn btn-xs btn-accent',
              text: '🧬 永久合併',
              title: '把已選物件永久烘焙合併成單一物件（保留各部位顏色，支援 Ctrl+Z 復原）',
              onClick: () => {
                const newId = engine.mergeObjectsPermanently(selectedIds);
                if (newId) {
                  showToast('已永久合併為單一物件（保留各部位原本顏色）！', 'success');
                } else {
                  showToast('沒有找到可合併的 3D 網格', 'error');
                }
              },
            }),
          el('button', {
            className: 'btn btn-xs btn-soft',
            text: '❐ 複製全部',
            onClick: () => actions.duplicateSelected(),
          }),
          el('button', {
            className: 'btn btn-xs btn-danger',
            text: '刪除全部',
            onClick: () => {
              const n = engine.removeSelectedObjects();
              if (n) showToast(`已刪除 ${n} 個物件`);
            },
          }),
        ]),
      ])
    );
  }

  const mesh = rt.mesh;

  // Name & Visibility
  const nameInput = el('input', {
    className: 'text-input',
    type: 'text',
    value: objMeta.name,
  });
  nameInput.addEventListener('change', () => {
    objMeta.name = nameInput.value.trim() || objMeta.name;
    store.emit('objects:changed');
    engine.commitHistory();
  });

  const visCheck = el('input', { type: 'checkbox', checked: objMeta.visible });
  visCheck.addEventListener('change', () => {
    objMeta.visible = visCheck.checked;
    mesh.visible = objMeta.visible;
    store.emit('objects:changed');
    engine.commitHistory();
  });

  const groupChildren = objMeta.type === 'group' ? store.getObjectChildren(objMeta.id) : [];

  container.appendChild(
    makeCard('基本資訊', [
      el('div', { className: 'field' }, [
        el('div', { className: 'field-label', text: '名稱' }),
        nameInput,
      ]),
      el('div', { className: 'field-row' }, [
        el('label', { className: 'inline-check' }, [visCheck, el('span', { text: '顯示於場景中' })]),
        el('span', {
          className: 'outliner-badge',
          text: objMeta.type === 'group' ? `GROUP (${groupChildren.length})` : objMeta.type.toUpperCase(),
        }),
      ]),
      objMeta.type === 'group' &&
        el('div', {
          className: 'card-hint',
          text: `群組內含 ${groupChildren.length} 個子項目。調整下方變換或拖曳 3D 操縱桿會同步帶動整個群組（按住 Alt 點擊畫面可單獨選取子物件）。`,
        }),
      el('div', { className: 'btn-row' }, [
        el('button', {
          className: 'btn btn-xs btn-accent',
          text: '◆ 記錄關鍵影格',
          onClick: () => {
            if (addKeyframeForSelection()) showToast(`已為「${objMeta.name}」記錄關鍵影格`, 'success');
          },
        }),
        objMeta.type === 'group' &&
          el('button', {
            className: 'btn btn-xs btn-soft',
            text: '🔓 解群組',
            onClick: () => actions.ungroupSelected(),
          }),
        el('button', {
          className: 'btn btn-xs btn-soft',
          text: '❐ 複製',
          onClick: () => {
            const newId = engine.duplicateObject(objMeta.id);
            if (newId) showToast(`已複製「${objMeta.name}」`, 'success');
          },
        }),
        el('button', {
          className: 'btn btn-xs btn-danger',
          text: '刪除',
          onClick: () => engine.removeObject(objMeta.id),
        }),
      ]),
    ])
  );

  // Real-World Dimensions & 1.70m Mannequin Scale Reference Card
  const dims = engine.getObjectDimensions(objMeta.id);
  if (dims) {
    const ratio = dims.height > 0 ? dims.height / MANNEQUIN_REF_HEIGHT : 0;
    const zUp = isZUp();

    const aspectCheck = el('input', {
      type: 'checkbox',
      checked: keepDimAspect,
    });
    aspectCheck.addEventListener('change', () => {
      keepDimAspect = aspectCheck.checked;
    });

    const makeDimInput = (label, axisKey, valueMeters) => {
      const inp = el('input', {
        type: 'number',
        step: '0.05',
        min: '0.01',
        value: valueMeters.toFixed(2),
        title: `輸入目標${label}（單位：公尺 m）`,
      });
      inp.addEventListener('change', (e) => {
        e.stopPropagation();
        const v = parseFloat(inp.value);
        if (Number.isFinite(v) && v >= 0.005) {
          engine.setObjectDimension(objMeta.id, axisKey, v, keepDimAspect);
        } else {
          inp.value = valueMeters.toFixed(2);
        }
      });
      return el('div', { className: 'dim-cell' }, [
        el('label', { text: label }),
        inp,
      ]);
    };

    const dimFields = zUp
      ? [
          makeDimInput('寬 X (m)', 'width', dims.width),
          makeDimInput('深 Y (m)', 'depth', dims.depth),
          makeDimInput('高 Z (m)', 'height', dims.height),
        ]
      : [
          makeDimInput('寬 X (m)', 'width', dims.width),
          makeDimInput('高 Y (m)', 'height', dims.height),
          makeDimInput('深 Z (m)', 'depth', dims.depth),
        ];

    const presetButtons = [
      { label: '🧍 1.70m 人偶', h: MANNEQUIN_REF_HEIGHT },
      { label: '🪑 0.90m 家具', h: 0.9 },
      { label: '📦 0.35m 小物', h: 0.35 },
      { label: '🏛 3.40m (2×)', h: MANNEQUIN_REF_HEIGHT * 2 },
    ].map((p) =>
      el('button', {
        className: 'btn btn-xs btn-soft',
        text: p.label,
        title: `等比例將物件高度縮放為 ${p.h.toFixed(2)} 公尺`,
        onClick: () => {
          engine.setObjectTargetHeight(objMeta.id, p.h);
          showToast(`已將「${objMeta.name}」高度對齊為 ${p.h.toFixed(2)}m`, 'success');
        },
      })
    );

    const floorBtn = el('button', {
      className: 'btn btn-xs btn-ghost',
      text: '⬇ 貼地',
      title: '將物件底部精準貼齊舞台地板 (0.00m)',
      onClick: () => {
        engine.snapObjectToFloor(objMeta.id);
        showToast(`已將「${objMeta.name}」貼齊地板`, 'success');
      },
    });

    const cardChildren = [
      el('div', { className: 'dim-summary' }, [
        el('span', {
          text: `高 ${dims.height.toFixed(2)} m（${Math.round(dims.height * 100)} cm）`,
        }),
        el('span', {
          className: 'dim-ratio-pill',
          text: `${ratio.toFixed(2)}× 人偶身高`,
        }),
      ]),
      el('div', { className: 'dim-inputs-grid' }, dimFields),
      el('div', { className: 'field-row' }, [
        el('label', { className: 'inline-check' }, [
          aspectCheck,
          el('span', { text: '🔒 等比例鎖定' }),
        ]),
        floorBtn,
      ]),
      el('div', { className: 'dim-presets' }, presetButtons),
    ];

    // Imported GLB/VRM raw unit calibration controls
    if (objMeta.rawSize && Array.isArray(objMeta.rawSize)) {
      const [rx, ry, rz] = objMeta.rawSize;
      cardChildren.push(
        el('div', { className: 'dim-raw-note' }, [
          el('span', {
            text: `原始模型數值：寬 ${rx.toFixed(2)} × 深 ${rz.toFixed(2)} × 高 ${ry.toFixed(2)}`,
          }),
          el('div', { className: 'dim-presets' }, [
            el('button', {
              className: 'btn btn-xs btn-ghost',
              text: '1:1 原公尺',
              title: '直接使用檔案原始數值為公尺',
              onClick: () => {
                engine.applyImportedUnitScale(objMeta.id, 1);
                showToast('已套用檔案 1:1 原始公尺比例');
              },
            }),
            el('button', {
              className: 'btn btn-xs btn-ghost',
              text: 'cm→m (÷100)',
              title: '若模型原始單位為公分 (cm)，除以 100 換算成公尺',
              onClick: () => {
                engine.applyImportedUnitScale(objMeta.id, 0.01);
                showToast('已套用 cm → m 單位換算');
              },
            }),
            el('button', {
              className: 'btn btn-xs btn-ghost',
              text: 'mm→m (÷1000)',
              title: '若模型原始單位為公釐 (mm)，除以 1000 換算成公尺',
              onClick: () => {
                engine.applyImportedUnitScale(objMeta.id, 0.001);
                showToast('已套用 mm → m 單位換算');
              },
            }),
          ]),
        ])
      );
    }

    container.appendChild(makeCard('📏 實際尺寸（人偶 1.70m 基準）', cardChildren));
  }

  // Transform
  const resetBtn = el('button', {
    className: 'btn btn-xs btn-ghost',
    text: '重置',
    onClick: () => {
      mesh.position.set(0, 0, 0);
      mesh.rotation.set(0, 0, 0);
      mesh.scale.set(1, 1, 1);
      store.emit('inspector:refresh');
      engine.commitHistory();
    },
  });

  container.appendChild(
    makeCard(
      '空間變換 (Transform)',
      [
        makeVec3Field({
          label: isZUp() ? '位置 Position (m) · X左右 Y前後 Z上下' : '位置 Position (m) · X左右 Y上下 Z前後',
          values: toDisplayVec3([mesh.position.x, mesh.position.y, mesh.position.z]),
          step: 0.05,
          onChange: (disp) => {
            const [x, y, z] = fromDisplayVec3(disp);
            mesh.position.set(x, y, z);
          },
        }),
        makeVec3Field({
          label: '旋轉 Rotation (°)',
          values: toDisplayVec3([mesh.rotation.x * RAD2DEG, mesh.rotation.y * RAD2DEG, mesh.rotation.z * RAD2DEG]),
          step: 2,
          decimals: 1,
          onChange: (disp) => {
            const [x, y, z] = fromDisplayVec3(disp);
            mesh.rotation.set(x * DEG2RAD, y * DEG2RAD, z * DEG2RAD);
            engine.syncPathYawOffsetFromMesh(objMeta.id);
          },
        }),
        makeVec3Field({
          label: '縮放 Scale',
          values: toDisplayVec3([mesh.scale.x, mesh.scale.y, mesh.scale.z]),
          step: 0.05,
          onChange: (disp) => {
            const [x, y, z] = fromDisplayVec3(disp);
            mesh.scale.set(Math.max(0.05, x), Math.max(0.05, y), Math.max(0.05, z));
          },
        }),
        el('div', { style: { display: 'flex', gap: '4px', marginTop: '4px', flexWrap: 'wrap' } }, [
          el('button', {
            className: 'btn btn-xs btn-accent',
            style: { flex: 1 },
            text: '✅ 套用旋轉+縮放',
            title: 'Blender Ctrl+A（推薦）：保留外觀與原點位置，將旋轉歸 0、縮放歸 1',
            onClick: () => {
              if (engine.applyObjectTransform(objMeta.id, 'rotScale')) {
                showToast(`已套用「${objMeta.name}」的旋轉與縮放（原點保留在物件上）`, 'success');
              }
            },
          }),
          el('button', {
            className: `btn btn-xs ${store.state.selection.type === 'pivot' && store.state.selection.id === objMeta.id ? 'btn-accent' : 'btn-soft'}`,
            text: store.state.selection.type === 'pivot' && store.state.selection.id === objMeta.id ? '✅ 完成調整重心' : '🎯 自由調重心',
            title: '開啟後拖動黃色球體與 3D 箭頭，只移動旋轉重心而不動物件本體！',
            onClick: () => {
              const editing = store.state.selection.type === 'pivot' && store.state.selection.id === objMeta.id;
              engine.setPivotEditMode(objMeta.id, !editing);
              if (!editing) {
                showToast('已進入重心編輯模式：拖動 3D 箭頭移動黃球重心，完成後再點一次退出', 'success');
              }
            },
          }),
        ]),
        el('div', { style: { display: 'flex', gap: '4px', marginTop: '4px' } }, [
          ['bottom', '底中'],
          ['center', '幾何中心'],
          ['left', '左軸(門)'],
          ['right', '右軸'],
        ].map(([preset, lbl]) =>
          el('button', {
            className: 'btn btn-xs btn-ghost',
            style: { flex: 1, fontSize: '10px' },
            text: `重心:${lbl}`,
            title: `一鍵將重心對齊到物件的「${lbl}」`,
            onClick: () => {
              if (engine.setOriginToGeometry(objMeta.id, preset)) {
                showToast(`已將「${objMeta.name}」重心移至${lbl}`, 'success');
              }
            },
          })
        )),
        (objMeta.type === 'group' || selectedIds.length >= 2)
          ? el('button', {
              className: 'btn btn-xs btn-accent btn-full',
              style: { marginTop: '6px' },
              text: objMeta.type === 'group'
                ? '🧬 永久合併此群組為單一物件（保留多色）'
                : `🧬 永久合併已選 ${selectedIds.length} 件物件為單一物件`,
              title: '把所有零件烘焙合併成單一物件（保留原本不同顏色，大綱縮成 1 行，支援 Ctrl+Z 復原）',
              onClick: () => {
                const targets = selectedIds.length >= 2 ? selectedIds : [objMeta.id];
                const newId = engine.mergeObjectsPermanently(targets);
                if (newId) {
                  showToast('已永久合併為單一物件（保留各部位原本顏色）！', 'success');
                } else {
                  showToast('沒有找到可合併的 3D 網格', 'error');
                }
              },
            })
          : null,
      ],
      resetBtn
    )
  );

  // v2.0: Animated GIF timeline control card
  if (objMeta.type === 'gif') {
    const durMax = Math.max(2, store.state.timeline.duration || 8);
    const totalDur = Number(objMeta.gifTotalDuration || 2.0);
    container.appendChild(
      makeCard('🎞️ GIF 動畫時間控制', [
        el('div', {
          className: 'card-hint',
          text: `GIF 原始長度 ${totalDur.toFixed(2)}s；系統會精確鎖定時間軸秒數播放（播完自動隱藏），匯出 MP4 100% 同步！`,
        }),
        makeRangeField({
          label: '開始出現秒數',
          min: 0,
          max: durMax,
          step: 0.05,
          value: objMeta.gifStartTime ?? 0,
          format: (v) => `${v.toFixed(2)}s`,
          onInput: (v) => {
            objMeta.gifStartTime = v;
            engine.evaluateAtTime(store.state.timeline.currentTime, 0, false, true);
          },
        }),
        makeRangeField({
          label: '播放倍速',
          min: 0.25,
          max: 3.0,
          step: 0.05,
          value: objMeta.gifSpeed ?? 1.0,
          format: (v) => `${v.toFixed(2)}x`,
          onInput: (v) => {
            objMeta.gifSpeed = v;
            engine.evaluateAtTime(store.state.timeline.currentTime, 0, false, true);
          },
        }),
        el('div', { style: { display: 'flex', gap: '10px', flexWrap: 'wrap', margin: '4px 0' } }, [
          el('label', { className: 'inline-check', style: { fontSize: '11px' } }, [
            el('input', {
              type: 'checkbox',
              checked: objMeta.billboard !== false,
              onChange: (e) => {
                objMeta.billboard = e.target.checked;
                engine.commitHistory();
              },
            }),
            el('span', { text: '永遠面向鏡頭 (Billboard)' }),
          ]),
          el('label', { className: 'inline-check', style: { fontSize: '11px' } }, [
            el('input', {
              type: 'checkbox',
              checked: Boolean(objMeta.gifLoop),
              onChange: (e) => {
                objMeta.gifLoop = e.target.checked;
                engine.evaluateAtTime(store.state.timeline.currentTime, 0, false, true);
                store.emit('inspector:refresh');
                engine.commitHistory();
              },
            }),
            el('span', { text: '循環播放' }),
          ]),
        ]),
        objMeta.gifLoop
          ? makeRangeField({
              label: '循環持續時長',
              min: 0.2,
              max: durMax,
              step: 0.1,
              value: objMeta.gifDuration ?? totalDur,
              format: (v) => `${v.toFixed(1)}s`,
              onInput: (v) => {
                objMeta.gifDuration = v;
                engine.evaluateAtTime(store.state.timeline.currentTime, 0, false, true);
              },
            })
          : null,
        el('button', {
          className: 'btn btn-xs btn-soft btn-full',
          text: '⏱ 設為從目前時間軸秒數開始播放',
          onClick: () => {
            objMeta.gifStartTime = Number((store.state.timeline.currentTime || 0).toFixed(2));
            engine.evaluateAtTime(store.state.timeline.currentTime, 0, false, true);
            store.emit('inspector:refresh');
            engine.commitHistory();
            showToast(`已設定 GIF 從 ${objMeta.gifStartTime.toFixed(2)}s 開始出現`, 'success');
          },
        }),
      ])
    );
  }

  // v2.0: Built-in 3D Volumetric VFX control card
  if (objMeta.type === 'vfx') {
    const durMax = Math.max(2, store.state.timeline.duration || 8);
    container.appendChild(
      makeCard('💨 3D 氣體 / 特效時間控制', [
        el('div', {
          className: 'card-hint',
          text: '真 3D 體積粒子特效，支援從任意角度拍攝與 MP4 逐幀算圖；可在下方「表面材質 → 主色調」自由改色！',
        }),
        makeRangeField({
          label: '開始出現秒數',
          min: 0,
          max: durMax,
          step: 0.05,
          value: objMeta.vfxStartTime ?? 0,
          format: (v) => `${v.toFixed(2)}s`,
          onInput: (v) => {
            objMeta.vfxStartTime = v;
            engine.evaluateAtTime(store.state.timeline.currentTime, 0, false, true);
          },
        }),
        makeRangeField({
          label: '持續時長（播完自動消失）',
          min: 0.3,
          max: durMax,
          step: 0.1,
          value: objMeta.vfxDuration ?? 2.5,
          format: (v) => `${v.toFixed(1)}s`,
          onInput: (v) => {
            objMeta.vfxDuration = v;
            engine.evaluateAtTime(store.state.timeline.currentTime, 0, false, true);
          },
        }),
        makeRangeField({
          label: '擴散範圍 / 大小',
          min: 0.3,
          max: 4.0,
          step: 0.1,
          value: objMeta.vfxSpread ?? 1.0,
          format: (v) => `${v.toFixed(1)}x`,
          onInput: (v) => {
            objMeta.vfxSpread = v;
            engine.evaluateAtTime(store.state.timeline.currentTime, 0, false, true);
          },
        }),
        el('label', { className: 'inline-check', style: { fontSize: '11px', margin: '4px 0' } }, [
          el('input', {
            type: 'checkbox',
            checked: Boolean(objMeta.vfxLoop),
            onChange: (e) => {
              objMeta.vfxLoop = e.target.checked;
              engine.evaluateAtTime(store.state.timeline.currentTime, 0, false, true);
              engine.commitHistory();
            },
          }),
          el('span', { text: '持續循環不消失' }),
        ]),
        el('button', {
          className: 'btn btn-xs btn-soft btn-full',
          text: '⏱ 設為從目前時間軸秒數開始播放',
          onClick: () => {
            objMeta.vfxStartTime = Number((store.state.timeline.currentTime || 0).toFixed(2));
            engine.evaluateAtTime(store.state.timeline.currentTime, 0, false, true);
            store.emit('inspector:refresh');
            engine.commitHistory();
            showToast(`已設定 3D 特效從 ${objMeta.vfxStartTime.toFixed(2)}s 開始出現`, 'success');
          },
        }),
      ])
    );
  }

  // v2.0: Surface Brush Stroke timed visibility card
  if (objMeta.type === 'stroke') {
    const durMax = Math.max(2, store.state.timeline.duration || 8);
    container.appendChild(
      makeCard('✏️ 畫筆記號顯示時間', [
        el('div', { className: 'card-hint', text: '設定這筆畫記號在時間軸上出現與消失的秒數（會自動跟著所屬物件移動）。' }),
        makeRangeField({
          label: '顯示開始',
          min: 0,
          max: durMax,
          step: 0.05,
          value: objMeta.showStart ?? 0,
          format: (v) => `${v.toFixed(2)}s`,
          onInput: (v) => {
            objMeta.showStart = v;
            engine.evaluateAtTime(store.state.timeline.currentTime, 0, false, true);
          },
        }),
        makeRangeField({
          label: '顯示結束（之後自動隱藏）',
          min: 0,
          max: durMax,
          step: 0.05,
          value: objMeta.showEnd ?? durMax,
          format: (v) => `${v.toFixed(2)}s`,
          onInput: (v) => {
            objMeta.showEnd = v;
            engine.evaluateAtTime(store.state.timeline.currentTime, 0, false, true);
          },
        }),
        el('div', { style: { display: 'flex', gap: '4px', marginTop: '4px' } }, [
          el('button', {
            className: 'btn btn-xs btn-soft',
            style: { flex: 1 },
            text: '⏱ 從目前秒數開始顯示',
            onClick: () => {
              objMeta.showStart = Number((store.state.timeline.currentTime || 0).toFixed(2));
              engine.evaluateAtTime(store.state.timeline.currentTime, 0, false, true);
              store.emit('inspector:refresh');
              engine.commitHistory();
            },
          }),
          el('button', {
            className: 'btn btn-xs btn-danger',
            style: { flex: 1 },
            text: '👻 在此秒數隱藏',
            onClick: () => {
              const tNow = Number(Math.max(0, (store.state.timeline.currentTime || 0) - 0.02).toFixed(2));
              objMeta.showEnd = tNow;
              engine.evaluateAtTime(store.state.timeline.currentTime, 0, false, true);
              store.emit('inspector:refresh');
              engine.commitHistory();
              showToast(`已設定於 ${store.state.timeline.currentTime.toFixed(2)}s 隱藏此筆畫記號`, 'success');
            },
          }),
        ]),
      ])
    );
  }

  // Blender-style Parent-Child Hierarchy, Independent 3D Spatial Path & Timed Opacity
  container.appendChild(buildParentChildCard(objMeta, engine));
  container.appendChild(buildPathCard('object', objMeta, engine));
  container.appendChild(buildOpacityCard(objMeta, engine));

  // Export selected object / group to Blender (.glb / .obj)
  container.appendChild(
    makeCard('📦 匯出 3D 模型（Blender 適用）', [
      el('div', {
        className: 'card-hint',
        text: '將目前選取的物件（含底下所有子物件／群組）匯出為標準 3D 檔，可直接匯入 Blender、Unity 等軟體繼續編輯。',
      }),
      el('div', { className: 'btn-row' }, [
        el('button', {
          className: 'btn btn-xs btn-accent',
          style: { flex: 1 },
          text: '⬇ 匯出 .GLB (推薦 Blender)',
          onClick: () => actions.exportSelected3D('glb'),
        }),
        el('button', {
          className: 'btn btn-xs btn-soft',
          style: { flex: 1 },
          text: '⬇ 匯出 .OBJ',
          onClick: () => actions.exportSelected3D('obj'),
        }),
      ]),
    ])
  );

  // Material (Mannequin / Prop)
  const primaryMat = mesh.userData.primaryMaterial;
  if (primaryMat) {
    container.appendChild(
      makeCard('表面材質', [
        makeColorRow('主色調', objMeta.color || '#cccccc', (hex) => {
          objMeta.color = hex;
          primaryMat.color.set(hex);
          if (primaryMat.emissive && objMeta.propKey === 'torus') {
            primaryMat.emissive.set(hex);
          }
          if (objMeta.paths?.length || objMeta.path) engine.rebuildAllPaths();
          store.emit('outliner:refresh');
          store.emit('timeline:changed');
        }),
        makeRangeField({
          label: '粗糙度 Roughness',
          min: 0,
          max: 1,
          step: 0.02,
          value: objMeta.roughness ?? primaryMat.roughness ?? 0.45,
          format: (v) => v.toFixed(2),
          onInput: (v) => {
            objMeta.roughness = v;
            primaryMat.roughness = v;
          },
        }),
        makeRangeField({
          label: '金屬感 Metalness',
          min: 0,
          max: 1,
          step: 0.02,
          value: objMeta.metalness ?? primaryMat.metalness ?? 0.2,
          format: (v) => v.toFixed(2),
          onInput: (v) => {
            objMeta.metalness = v;
            primaryMat.metalness = v;
          },
        }),
      ])
    );
  }

  // GLB Animation Clips
  if (objMeta.type === 'glb' && rt.actions?.length) {
    const clipSelect = el(
      'select',
      { className: 'select-input' },
      objMeta.clipNames.map((name, idx) =>
        el('option', { value: idx, text: name, selected: idx === objMeta.activeClipIndex })
      )
    );
    clipSelect.addEventListener('change', () => {
      const idx = parseInt(clipSelect.value, 10);
      rt.actions.forEach((a) => a.stop());
      if (rt.actions[idx]) {
        rt.actions[idx].reset().play();
        objMeta.activeClipIndex = idx;
      }
    });

    const playToggle = el('button', {
      className: 'btn btn-xs btn-soft',
      text: objMeta.animPlaying ? '⏸ 暫停動畫' : '▶ 播放動畫',
      onClick: () => {
        objMeta.animPlaying = !objMeta.animPlaying;
        playToggle.textContent = objMeta.animPlaying ? '⏸ 暫停動畫' : '▶ 播放動畫';
      },
    });

    container.appendChild(
      makeCard('內建模型動畫 (GLB)', [
        el('div', { className: 'field' }, [
          el('div', { className: 'field-label', text: '動畫片段' }),
          clipSelect,
        ]),
        makeRangeField({
          label: '播放速度',
          min: 0.1,
          max: 2.5,
          step: 0.05,
          value: objMeta.animSpeed ?? 1.0,
          format: (v) => `${v.toFixed(2)}x`,
          onInput: (v) => {
            objMeta.animSpeed = v;
          },
        }),
        playToggle,
      ])
    );
  }
}

// ---------- Tab 2: Pose (Mannequin & VRM) ----------

function renderPoseTab(container, engine) {
  let objMeta = store.getSelectedObjectMeta();
  if (!objMeta || (objMeta.type !== 'mannequin' && objMeta.type !== 'vrm')) {
    objMeta = store.state.objects.find((o) => o.type === 'mannequin' || o.type === 'vrm') || null;
  }

  if (!objMeta) {
    container.appendChild(
      makeCard('角色姿勢控制', [
        el('div', {
          className: 'card-hint',
          text: '場景中尚無可調姿勢的角色。請點擊左側「新增可調姿勢人偶」或匯入 `.vrm` 角色模型。',
        }),
        el('button', {
          className: 'btn btn-accent btn-full',
          text: '🧍 新增可調姿勢人偶',
          onClick: () => {
            const id = engine.addMannequin();
            engine.selectEntity('object', id);
          },
        }),
      ])
    );
    return;
  }

  const rt = store.runtime.objects.get(objMeta.id);
  if (!rt) return;

  if (objMeta.type === 'mannequin' && rt.mannequin) {
    renderMannequinPoseUI(container, engine, objMeta, rt.mannequin);
  } else if (objMeta.type === 'vrm' && rt.vrmController) {
    renderVRMPoseUI(container, objMeta, rt.vrmController);
  }
}

function renderMannequinPoseUI(container, engine, objMeta, mannequin) {
  const sel = store.state.selection;
  const activeIkLimb = sel.type === 'ik' && sel.id === objMeta.id ? sel.jointName : null;
  const isEditingBodyPart = (sel.type === 'ik' || sel.type === 'joint') && sel.id === objMeta.id;

  const backToWholeBtn = isEditingBodyPart
    ? el('button', {
        className: 'btn btn-xs btn-ghost',
        text: '↩ 選回整個人偶',
        title: '返回移動整個人偶位置',
        onClick: () => engine.selectEntity('object', objMeta.id),
      })
    : null;

  const ikButtons = el('div', { className: 'preset-grid' }, [
    ...Object.entries(IK_LIMB_LABELS).map(([limbKey, label]) =>
      el('button', {
        className: `preset-chip ${activeIkLimb === limbKey ? 'active' : ''}`,
        text: `🎯 ${label}`,
        title: `直接用 3D 箭頭拖曳${label}位置，手臂/腿部會自動彎曲跟隨`,
        onClick: () => engine.selectEntity('ik', objMeta.id, limbKey),
      })
    ),
    el('button', {
      className: `preset-chip ${sel.type === 'joint' && sel.id === objMeta.id && sel.jointName === 'hips' ? 'active' : ''}`,
      text: '🎯 骨盆重心 (移動)',
      title: '用 3D 箭頭上下/前後移動骨盆（蹲低、跳躍）',
      onClick: () => engine.selectEntity('joint', objMeta.id, 'hips'),
    }),
    el('button', {
      className: `preset-chip ${sel.type === 'joint' && sel.id === objMeta.id && sel.jointName === 'head' ? 'active' : ''}`,
      text: '🔄 頭部 (轉向)',
      title: '直接用旋轉環調整頭部方向',
      onClick: () => engine.selectEntity('joint', objMeta.id, 'head'),
    }),
  ]);

  container.appendChild(
    makeCard(
      '🎯 直接拖曳肢體擺姿勢 (IK)',
      [
        el('div', { style: { display: 'flex', gap: '6px', alignItems: 'center', marginBottom: '6px', flexWrap: 'wrap' } }, [
          el('button', {
            className: 'btn btn-xs btn-primary',
            style: { flex: '1' },
            text: '🧍 開啟獨立調動作視窗（含洋蔥皮殘影）',
            title: '把這隻人偶獨立出來調動作，並將上一時間點姿勢顯示為半透明殘影對照，支援墊參考圖！',
            onClick: () => engine.openPoseStudio?.(objMeta.id),
          }),
          el('label', {
            style: { display: 'flex', alignItems: 'center', gap: '4px', fontSize: '11px', color: '#7dd3fc', cursor: 'pointer' },
            title: '在主場景直接顯示上一關鍵影格的半透明藍色殘影（匯出影片時會自動隱藏）',
          }, [
            (() => {
              const cb = el('input', { type: 'checkbox' });
              cb.checked = Boolean(engine.onionSkinEnabled);
              cb.onchange = () => {
                engine.setOnionSkinEnabled(cb.checked);
                showToast(cb.checked ? '已開啟主場景上一幀半透明殘影（匯出時自動隱藏）' : '已關閉主場景殘影');
              };
              return cb;
            })(),
            el('span', { text: '👻 主場景殘影' }),
          ]),
        ]),
        el('div', { style: { display: 'flex', gap: '4px', marginBottom: '6px' } }, [
          ...[
            { key: 'both', label: '🔵 IK + 🟢 關節', title: '同時顯示 5 顆藍色 IK 拖曳球 + 10 顆綠色關節點（肩/肘/腰/骨盆/髖/膝）' },
            { key: 'joints', label: '🟢 全 15 關節', title: '隱藏藍色 IK 球，全部 15 個關節（含頭/手腕/腳踝）都顯示綠色旋轉點可直接點選！' },
            { key: 'ik', label: '🔵 僅 IK 球', title: '只顯示 5 顆藍色皮影戲拖曳球' },
          ].map((m) =>
            el('button', {
              className: `btn btn-xs ${(store.state.mannequinControlMode || 'both') === m.key ? 'btn-primary' : 'btn-soft'}`,
              style: { flex: '1' },
              text: m.label,
              title: m.title,
              onClick: () => {
                store.state.mannequinControlMode = m.key;
                engine.updateIKHandles();
                store.emit('inspector:refresh');
              },
            })
          ),
        ]),
        el('div', {
          className: 'card-hint',
          text: '✨ 藍球＝直接拖拉手腳位置 (IK)；綠球＝點選該關節直接用旋轉環微調（肩/肘/腰/髖/膝/手腕/腳踝皆可點選）！',
        }),
        ikButtons,
      ],
      backToWholeBtn
    )
  );

  // Quick Intuitive Pose Helpers: Head Look-At, Mirror Left/Right, Upper Body Sliders
  const lookTargets = store.state.objects.filter((o) => o.id !== objMeta.id);
  const lookSel = el(
    'select',
    {
      className: 'compact-select',
      style: { flex: '1' },
    },
    [
      el('option', { value: '__active_camera__', text: '📷 目前機位 (鏡頭)' }),
      el('option', { value: '__director_camera__', text: '👁️ 導演視角 (畫面)' }),
      ...lookTargets.map((t) => el('option', { value: t.id, text: `🎯 ${t.name}` })),
    ]
  );

  const spineDeg = mannequin.getJointDegrees('spine');
  const headDeg = mannequin.getJointDegrees('head');

  const quickPoseCardBody = [
    el('div', { style: { display: 'flex', gap: '4px', alignItems: 'center', marginBottom: '6px' } }, [
      lookSel,
      el('button', {
        className: 'btn btn-xs btn-primary',
        text: '👁️ 轉頭看向',
        title: '讓頭部自然轉向目標（角色頭部、道具或鏡頭）',
        onClick: () => {
          const ok = engine.lookMannequinHeadAt(objMeta.id, lookSel.value);
          if (ok) showToast('已自動將頭部轉向目標！', 'success');
        },
      }),
    ]),
    el('div', { style: { display: 'flex', gap: '4px', marginBottom: '6px' } }, [
      el('button', {
        className: 'btn btn-xs btn-soft',
        style: { flex: '1' },
        text: '🪞 左右互換',
        onClick: () => {
          engine.mirrorMannequinPose(objMeta.id, 'swap');
          showToast('已左右鏡像互換姿勢', 'success');
        },
      }),
      el('button', {
        className: 'btn btn-xs btn-soft',
        style: { flex: '1' },
        text: '左 → 右',
        onClick: () => {
          engine.mirrorMannequinPose(objMeta.id, 'leftToRight');
          showToast('已將左手腳姿勢鏡像複製到右側', 'success');
        },
      }),
      el('button', {
        className: 'btn btn-xs btn-soft',
        style: { flex: '1' },
        text: '右 → 左',
        onClick: () => {
          engine.mirrorMannequinPose(objMeta.id, 'rightToLeft');
          showToast('已將右手腳姿勢鏡像複製到左側', 'success');
        },
      }),
    ]),
    makeRangeField({
      label: '身體前傾 / 後仰',
      value: spineDeg[0],
      min: -50,
      max: 75,
      step: 1,
      format: (v) => `${Math.round(v)}°`,
      onInput: (v) => {
        const cur = mannequin.getJointDegrees('spine');
        mannequin.setJointDegrees('spine', v, cur[1], cur[2]);
        engine.updateIKHandles();
      },
    }),
    makeRangeField({
      label: '上半身扭轉',
      value: spineDeg[1],
      min: -70,
      max: 70,
      step: 1,
      format: (v) => `${Math.round(v)}°`,
      onInput: (v) => {
        const cur = mannequin.getJointDegrees('spine');
        mannequin.setJointDegrees('spine', cur[0], v, cur[2]);
        engine.updateIKHandles();
      },
    }),
    makeRangeField({
      label: '低頭 / 抬頭',
      value: headDeg[0],
      min: -45,
      max: 45,
      step: 1,
      format: (v) => `${Math.round(v)}°`,
      onInput: (v) => {
        const cur = mannequin.getJointDegrees('head');
        mannequin.setJointDegrees('head', v, cur[1], cur[2]);
        engine.updateIKHandles();
      },
    }),
    makeRangeField({
      label: '頭部左看 / 右看',
      value: headDeg[1],
      min: -70,
      max: 70,
      step: 1,
      format: (v) => `${Math.round(v)}°`,
      onInput: (v) => {
        const cur = mannequin.getJointDegrees('head');
        mannequin.setJointDegrees('head', cur[0], v, cur[2]);
        engine.updateIKHandles();
      },
    }),
  ];
  container.appendChild(makeCard('⚡ 直覺調姿勢快手工具', quickPoseCardBody));

  // 5-Finger Hand Gestures Card (only for 5-finger mannequins)
  if (mannequin.hasFingers) {
    const buildGestureRow = (side, title) => {
      const curG = mannequin.handGestures?.[side] || 'relax';
      const grid = el(
        'div',
        { className: 'preset-grid' },
        Object.entries(HAND_GESTURES).map(([gKey, gMeta]) =>
          el('button', {
            className: `preset-chip ${curG === gKey ? 'active' : ''}`,
            text: gMeta.label,
            onClick: (ev) => {
              engine.setMannequinHandGesture(objMeta.id, side, gKey);
              const rowBtns = ev.currentTarget.parentElement?.querySelectorAll('.preset-chip');
              rowBtns?.forEach((b) => b.classList.remove('active'));
              ev.currentTarget.classList.add('active');
              showToast(`已切換${side === 'left' ? '左手' : '右手'}手勢：${gMeta.label}`, 'success');
            },
          })
        )
      );
      return el('div', { style: { marginBottom: '6px' } }, [
        el('div', { style: { fontSize: '11px', color: '#94a3b8', marginBottom: '4px' }, text: title }),
        grid,
      ]);
    };
    container.appendChild(
      makeCard('🖐️ 五指一鍵手勢（會隨姿勢關鍵影格記錄）', [
        buildGestureRow('left', '✋ 左手手勢'),
        buildGestureRow('right', '🤚 右手手勢'),
      ])
    );
  }

  // Parametric Procedural Actions (Walk / Run / Talk / Idle) + 3D Path shortcut
  container.appendChild(buildProceduralMotionCard(objMeta, engine));

  // Streamlined Core Base Poses (默認站立，僅保留：站立 / 坐下 / 走路)
  const corePoses = [
    { key: 'stand', label: '站立', title: '預設自然站立姿勢' },
    { key: 'sit', label: '坐下', title: '自然坐姿' },
    { key: 'walk', label: '走路', title: '自然邁步走路姿勢' },
  ];

  const presetGrid = el(
    'div',
    {
      className: 'preset-grid',
      style: { gridTemplateColumns: 'repeat(3, 1fr)' },
    },
    corePoses.map((item) =>
      el('button', {
        className: `preset-chip ${mannequin.currentPose === item.key ? 'active' : ''}`,
        text: item.label,
        title: item.title,
        onClick: () => {
          objMeta.motion = null;
          if (item.key === 'walk') {
            mannequin.loadPoseData({
              hipsY: 0.94,
              joints: {
                hips: [2, 5, 1],
                spine: [4, -6, -1],
                head: [-2, 2, 0],
                leftUpperArm: [24, 0, 10],
                leftForearm: [-22, 0, -4],
                rightUpperArm: [-24, 0, -10],
                rightForearm: [-30, 0, 4],
                leftThigh: [-24, 2, -2],
                leftShin: [12, 0, 0],
                rightThigh: [22, -2, 2],
                rightShin: [34, 0, 0],
              },
            });
            mannequin.currentPose = 'walk';
            objMeta.pose = 'walk';
          } else {
            mannequin.applyPose(item.key);
            objMeta.pose = item.key;
          }
          engine.updateIKHandles();
          store.emit('inspector:refresh');
          engine.commitHistory();
          if (engine.isObjectInPathFreeze?.(objMeta.id)) {
            showToast('目前位於 3D 路徑定格區間，請按「◆ 姿勢影格」覆寫定格動作，否則移動時間軸會彈回', 'info', 4200);
          }
        },
      })
    )
  );

  const poseKfBtn = el('button', {
    className: 'btn btn-xs btn-accent',
    text: '◆ 記錄姿勢關鍵影格',
    title: '將目前時間點的角色姿勢（含所有關節角度與位置）記錄到時間軸',
    onClick: () => {
      if (addKeyframeForObject(objMeta.id)) {
        const t = store.state.timeline.currentTime.toFixed(2);
        showToast(`已於 ${t}s 記錄「${objMeta.name}」的姿勢關鍵影格`, 'success');
      }
    },
  });

  container.appendChild(
    makeCard(
      `🧍 基礎姿勢 — ${objMeta.name}`,
      [
        presetGrid,
        makeRangeField({
          label: isZUp() ? '重心高度 (Hips Z)' : '重心高度 (Hips Y)',
          min: 0.4,
          max: 1.25,
          step: 0.01,
          value: mannequin.joints.hips.position.y,
          format: (v) => `${v.toFixed(2)} m`,
          onInput: (v) => {
            mannequin.joints.hips.position.y = v;
          },
        }),
      ],
      poseKfBtn
    )
  );

  // Permanent Custom Static Pose & Dynamic Action Library Card
  const customLib = getCustomLibrary();
  const staticEntries = Object.entries(customLib.staticPoses || {});
  const dynamicEntries = Object.entries(customLib.dynamicActions || {});
  const groupEntries = Object.entries(customLib.groupActions || {});
  const selectedMannequinIds = store
    .getSelectedObjectIds()
    .filter((id) => store.state.objects.some((o) => o.id === id && o.type === 'mannequin'));
  if (!selectedMannequinIds.includes(objMeta.id) && objMeta.type === 'mannequin') {
    selectedMannequinIds.unshift(objMeta.id);
  }

  const speedSel = el(
    'select',
    { className: 'compact-select', style: { width: '76px', padding: '2px 4px', fontSize: '11px' }, title: '套用動態動作的播放倍速' },
    [
      el('option', { value: '0.5', text: '0.5x 慢' }),
      el('option', { value: '0.75', text: '0.75x' }),
      el('option', { value: '1', text: '1.0x 原速', selected: true }),
      el('option', { value: '1.5', text: '1.5x 快' }),
      el('option', { value: '2', text: '2.0x' }),
    ]
  );

  const customStaticList = staticEntries.length
    ? el(
        'div',
        { className: 'preset-grid' },
        staticEntries.map(([pKey, pVal]) =>
          el('div', { style: { display: 'flex', gap: '2px', alignItems: 'center' } }, [
            el('button', {
              className: `preset-chip ${mannequin.currentPose === pKey ? 'active' : ''}`,
              style: { flex: 1 },
              text: pVal.label || pKey,
              title: `套用自訂靜態動作：${pVal.label || pKey}（代號：${pKey}）`,
              onClick: () => {
                mannequin.applyPose(pKey);
                objMeta.pose = pKey;
                engine.updateIKHandles();
                store.emit('inspector:refresh');
                engine.commitHistory();
              },
            }),
            el('button', {
              className: 'mini-icon-btn',
              text: '💾',
              title: '另存此姿勢為 .json 檔（可自選儲存資料夾）',
              onClick: async () => {
                try {
                  const res = await saveJsonFileAs(pVal.label || pKey, { [pKey]: pVal });
                  if (res.saved) showToast(`已另存姿勢「${res.name}」`, 'success');
                } catch (err) {
                  showToast(`另存失敗：${err.message}`, 'error');
                }
              },
            }),
            el('button', {
              className: 'mini-icon-btn',
              text: '✕',
              title: '從永久動作庫刪除此姿勢',
              onClick: async () => {
                try {
                  await deleteCustomStaticPose(pKey);
                  showToast(`已刪除自訂姿勢「${pVal.label || pKey}」`);
                } catch (err) {
                  showToast(`刪除失敗：${err.message}`, 'error');
                }
              },
            }),
          ])
        )
      )
    : el('div', { className: 'card-hint', text: '尚無自訂靜態動作。擺好姿勢後點上方「存目前姿勢」即可永久保存。' });

  const customDynamicList = dynamicEntries.length
    ? el(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: '4px' } },
        dynamicEntries.map(([aKey, aVal]) =>
          el(
            'div',
            {
              style: {
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '4px',
                padding: '4px 6px',
                borderRadius: '6px',
                background: 'rgba(15, 23, 42, 0.55)',
                border: '1px solid rgba(148, 163, 184, 0.2)',
              },
            },
            [
              el('span', {
                style: { fontSize: '11px', color: '#e2e8f0', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 },
                text: `🎬 ${aVal.label || aKey} (${Number(aVal.duration || 1).toFixed(1)}s)`,
                title: `動態模板代號：${aKey}｜含 ${(aVal.frames || []).length} 個姿勢影格`,
              }),
              el('button', {
                className: 'btn btn-xs btn-accent',
                text: '▶ 套用到目前時間',
                title: '把整段動態動作從目前時間軸紅線位置貼上到這個人偶',
                onClick: () => {
                  const spd = parseFloat(speedSel.value) || 1.0;
                  const tNow = store.state.timeline.currentTime;
                  if (applyDynamicActionToMannequin(objMeta.id, aKey, tNow, spd, engine)) {
                    showToast(`已於 ${tNow.toFixed(2)}s 套用動態動作「${aVal.label || aKey}」(${spd}x)`, 'success');
                  }
                },
              }),
              el('button', {
                className: 'mini-icon-btn',
                text: '💾',
                title: '另存此動態動作為 .json 檔（可自選儲存資料夾）',
                onClick: async () => {
                  try {
                    const res = await saveJsonFileAs(aVal.label || aKey, {
                      version: 1,
                      dynamicActions: { [aKey]: aVal },
                    });
                    if (res.saved) showToast(`已另存動態動作「${res.name}」`, 'success');
                  } catch (err) {
                    showToast(`另存失敗：${err.message}`, 'error');
                  }
                },
              }),
              el('button', {
                className: 'mini-icon-btn',
                text: '✕',
                title: '刪除此動態動作模板',
                onClick: async () => {
                  try {
                    await deleteCustomDynamicAction(aKey);
                    showToast(`已刪除動態動作「${aVal.label || aKey}」`);
                  } catch (err) {
                    showToast(`刪除失敗：${err.message}`, 'error');
                  }
                },
              }),
            ]
          )
        )
      )
    : el('div', { className: 'card-hint', text: '尚無動態動作模板。在時間軸記好 2 個以上姿勢影格後即可存成可重用模板。' });

  const currentLibPath = customLib.libraryPath || 'library/custom_library.json';
  const shortLibPath = currentLibPath.length > 36 ? `...${currentLibPath.slice(-34)}` : currentLibPath;

  container.appendChild(
    makeCard('📚 我的永久動作庫（靜態 ＋ 動態）', [
      el(
        'div',
        {
          style: {
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '6px',
            padding: '4px 6px',
            borderRadius: '6px',
            background: 'rgba(15, 23, 42, 0.5)',
            border: '1px solid rgba(148, 163, 184, 0.2)',
          },
        },
        [
          el('span', {
            style: { fontSize: '10px', color: '#94a3b8', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 },
            text: `📍 ${shortLibPath}`,
            title: `目前永久動作庫儲存位置：\n${currentLibPath}`,
          }),
          el('button', {
            className: 'btn btn-xs btn-soft',
            text: '📁 更改儲存位置',
            title: '自選本機任意資料夾與檔名作為永久動作庫的儲存位置',
            onClick: async () => {
              try {
                const res = await pickLibrarySavePath();
                if (!res.cancelled) {
                  showToast(`已更改動作庫儲存位置：${res.path}`, 'success');
                }
              } catch (err) {
                showToast(err.message, 'error');
              }
            },
          }),
        ]
      ),
      el('div', { style: { fontSize: '11px', fontWeight: '700', color: '#7dd3fc', marginTop: '2px' }, text: '🧍 靜態動作庫 (Static Poses)' }),
      el('div', { style: { display: 'flex', gap: '4px' } }, [
        el('button', {
          className: 'btn btn-xs btn-accent',
          style: { flex: 1 },
          text: '💾 存目前姿勢',
          onClick: async () => {
            const name = window.prompt('請輸入靜態姿勢名稱（例如：單膝跪地、舉槍瞄準）：');
            if (!name || !name.trim()) return;
            try {
              const res = await saveCustomStaticPose(name.trim(), mannequin.serializePose());
              showToast(`已永久儲存靜態動作「${res.entry.label}」`, 'success');
            } catch (err) {
              showToast(err.message, 'error');
            }
          },
        }),
        el('button', {
          className: 'btn btn-xs btn-soft',
          style: { flex: 1 },
          text: '📂 匯入動作檔 (.json)',
          title: '從電腦任意資料夾選取 Grok 或其他 AI 產出的動作庫 .json 檔（可一次多選）',
          onClick: () => {
            const inp = document.createElement('input');
            inp.type = 'file';
            inp.accept = '.json,application/json';
            inp.multiple = true;
            inp.onchange = async () => {
              const files = Array.from(inp.files || []);
              if (!files.length) return;
              let total = 0;
              for (const f of files) {
                try {
                  const text = await f.text();
                  const baseName = f.name.replace(/\.json$/i, '');
                  total += await importCustomPosesJSON(text, baseName);
                } catch (err) {
                  showToast(`匯入「${f.name}」失敗：${err.message}`, 'error');
                }
              }
              if (total > 0) {
                showToast(`成功匯入 ${total} 個自訂動作到永久動作庫！`, 'success');
              }
            };
            inp.click();
          },
        }),
      ]),
      customStaticList,
      el('div', {
        style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: '8px' },
      }, [
        el('span', { style: { fontSize: '11px', fontWeight: '700', color: '#facc15' }, text: '🎬 動態動作庫 (Dynamic Actions)' }),
        speedSel,
      ]),
      el('button', {
        className: 'btn btn-xs btn-soft btn-full',
        text: '💾 將目前人偶的時間軸姿勢存成動態模板',
        title: '把這個人偶在時間軸上已記錄的所有姿勢關鍵影格打包成可重複套用的動態模板',
        onClick: async () => {
          const name = window.prompt('請輸入動態動作模板名稱（例如：起身站立、揮拳出擊）：');
          if (!name || !name.trim()) return;
          try {
            const res = await saveCustomDynamicActionFromObject(objMeta.id, name.trim());
            showToast(`已永久儲存動態動作「${res.entry.label}」(${res.entry.duration}s)`, 'success');
          } catch (err) {
            showToast(err.message, 'error');
          }
        },
      }),
      el('div', { style: { display: 'flex', gap: '4px', marginTop: '4px', flexWrap: 'wrap' } }, [
        el('button', {
          className: 'btn btn-xs btn-accent',
          style: { flex: '1', minWidth: '110px' },
          text: '🕺 匯入 Mixamo (.fbx)',
          title: '直接載入 Adobe Mixamo 下載的 .fbx（或 .glb）真人動捕檔，自動轉成永久動態動作並套用！',
          onClick: () => {
            const inp = document.createElement('input');
            inp.type = 'file';
            inp.accept = '.fbx,.glb,.gltf';
            inp.onchange = async () => {
              const file = inp.files?.[0];
              if (!file) return;
              showToast(`正在轉換 Mixamo 動捕：${file.name}...`);
              try {
                const act = await importMixamoAnimationFile(file);
                const saved = await saveImportedDynamicAction(act);
                applyDynamicActionToMannequin(
                  objMeta.id,
                  saved.key,
                  store.state.timeline.currentTime || 0,
                  Number(speedSel.value) || 1.0,
                  engine
                );
                showToast(
                  `已匯入並套用 Mixamo 動作「${saved.entry.label}」（${saved.entry.duration}s）！`,
                  'success'
                );
              } catch (err) {
                showToast(`Mixamo 轉換失敗：${err.message}`, 'error');
              }
            };
            inp.click();
          },
        }),
        el('select', {
          className: 'compact-select',
          style: { width: '74px', flex: '0 0 auto' },
          title: '圖片／影片抓動作的偵測人數（選 2人/3人 時，人數不足會自動補齊人偶，短片直接存進多人動作庫！）',
          onChange: (e) => {
            store.state._mocapPersonCount = parseInt(e.target.value, 10) || 1;
          },
        }, [
          el('option', { value: '1', text: '👤 1人', selected: (store.state._mocapPersonCount || 1) === 1 }),
          el('option', { value: '2', text: '👥 2人', selected: store.state._mocapPersonCount === 2 }),
          el('option', { value: '3', text: '👥 3人', selected: store.state._mocapPersonCount === 3 }),
        ]),
        el('button', {
          className: 'btn btn-xs btn-soft',
          style: { flex: '1', minWidth: '88px' },
          text: '📷 圖片抓姿勢',
          title: '上傳人物參考照（支援 1-3 人），自動抓 3D 骨架姿勢套到人偶（多人時人數不足會自動補齊人偶！）',
          onClick: () => {
            const inp = document.createElement('input');
            inp.type = 'file';
            inp.accept = 'image/png,image/jpeg,image/webp';
            inp.onchange = async () => {
              const file = inp.files?.[0];
              if (!file) return;
              const nPeople = store.state._mocapPersonCount || 1;
              showToast(`正在偵測圖片 ${nPeople} 人 3D 骨架（首次約需 2-3 秒）...`);
              try {
                if (nPeople <= 1) {
                  const cap = await capturePoseFromImageFile(file);
                  mannequin.loadPoseData(cap.poseData);
                  engine.updateIKHandles();
                  await saveImportedStaticPose(cap);
                  engine.commitHistory();
                  store.emit('selection:changed', store.state.selection);
                  showToast(`已從圖片擷取姿勢「${cap.label}」並套用至人偶！`, 'success');
                } else {
                  const cap = await captureMultiPosesFromImageFile(file, nPeople);
                  const actorIds = [...selectedMannequinIds];
                  const anchorRt = store.runtime.objects.get(actorIds[0] || objMeta.id);
                  const anchorPos = anchorRt?.mesh ? anchorRt.mesh.position.clone() : { x: 0, y: 0, z: 0 };
                  let spawned = 0;
                  while (actorIds.length < cap.actors.length) {
                    const idx = actorIds.length;
                    const newId = engine.addMannequin({
                      name: `${cap.actors[idx].roleName}`,
                      withFingers: Boolean(objMeta.withFingers),
                      silent: true,
                    });
                    actorIds.push(newId);
                    spawned++;
                  }
                  for (let i = 0; i < cap.actors.length; i++) {
                    const aRt = store.runtime.objects.get(actorIds[i]);
                    if (!aRt?.mannequin) continue;
                    aRt.mannequin.loadPoseData(cap.actors[i].poseData);
                    if (i > 0 && aRt.mesh) {
                      const rp = cap.actors[i].relPos || [i * 0.9, 0, 0];
                      aRt.mesh.position.set(anchorPos.x + rp[0], anchorPos.y + rp[1], anchorPos.z + rp[2]);
                    }
                  }
                  engine.updateIKHandles();
                  engine.commitHistory();
                  store.emit('objects:changed');
                  store.emit('selection:changed', store.state.selection);
                  const spawnTxt = spawned > 0 ? `（自動補齊 ${spawned} 隻人偶）` : '';
                  showToast(`已從圖片擷取 ${cap.actors.length} 人姿勢並套用${spawnTxt}！`, 'success');
                }
              } catch (err) {
                showToast(`圖片抓姿勢失敗：${err.message}`, 'error');
              }
            };
            inp.click();
          },
        }),
        el('button', {
          className: 'btn btn-xs btn-soft',
          style: { flex: '1', minWidth: '88px' },
          text: '🎬 影片抓動作',
          title: '上傳 2-10 秒短片（支援 1-3 人），單人存動態動作庫、多人自動存進多人互動動作庫並套用！',
          onClick: () => {
            const inp = document.createElement('input');
            inp.type = 'file';
            inp.accept = 'video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov';
            inp.onchange = async () => {
              const file = inp.files?.[0];
              if (!file) return;
              const nPeople = store.state._mocapPersonCount || 1;
              showToast(`正在逐格掃描影片 ${nPeople} 人 3D 動作：${file.name}...`);
              try {
                if (nPeople <= 1) {
                  const act = await captureActionFromVideoFile(file, { maxSeconds: 10, fps: 10 });
                  const saved = await saveImportedDynamicAction(act);
                  applyDynamicActionToMannequin(
                    objMeta.id,
                    saved.key,
                    store.state.timeline.currentTime || 0,
                    Number(speedSel.value) || 1.0,
                    engine
                  );
                  showToast(
                    `已從影片擷取並套用動作「${saved.entry.label}」（${saved.entry.duration}s · ${saved.entry.frames.length} 幀）！`,
                    'success'
                  );
                } else {
                  const grp = await captureMultiActionFromVideoFile(file, {
                    numPoses: nPeople,
                    maxSeconds: 10,
                    fps: 10,
                  });
                  const saved = await saveImportedGroupAction(grp);
                  const res = applyGroupActionToSelection(
                    saved.key,
                    selectedMannequinIds,
                    store.state.timeline.currentTime || 0,
                    Number(speedSel.value) || 1.0,
                    engine,
                    {
                      autoWalk: store.state._grpAutoWalk !== false,
                      enableFaceActor: store.state._grpFaceActor !== false,
                    }
                  );
                  const spawnTxt = res?.spawnedCount > 0 ? `（自動補齊 ${res.spawnedCount} 隻人偶）` : '';
                  showToast(
                    `已從影片擷取 ${saved.entry.roleCount} 人互動動作「${saved.entry.label}」（${saved.entry.duration}s）並套用${spawnTxt}！`,
                    'success'
                  );
                }
              } catch (err) {
                showToast(`影片抓動作失敗：${err.message}`, 'error');
              }
            };
            inp.click();
          },
        }),
      ]),
      customDynamicList,
      el('div', {
        style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: '10px' },
      }, [
        el('span', { style: { fontSize: '11px', fontWeight: '700', color: '#34d399' }, text: '👥 多人互動動作庫 (Group Actions)' }),
        el('span', {
          style: { fontSize: '10px', color: '#94a3b8' },
          text: `已選 ${selectedMannequinIds.length} 隻人偶`,
          title: '在 3D 畫面或左側清單按住 Ctrl/Shift 依序點選多人，選不足人數時套用會自動補齊人偶！',
        }),
      ]),
      el('div', {
        style: { display: 'flex', gap: '10px', flexWrap: 'wrap', marginTop: '4px', fontSize: '11px', color: '#cbd5e1' },
      }, [
        el('label', { style: { display: 'flex', alignItems: 'center', gap: '4px', cursor: 'pointer' } }, [
          (() => {
            const cb = el('input', { type: 'checkbox', id: 'grp-opt-autowalk' });
            cb.checked = store.state._grpAutoWalk !== false;
            cb.onchange = () => { store.state._grpAutoWalk = cb.checked; };
            return cb;
          })(),
          el('span', { text: '位移自動補走路' }),
        ]),
        el('label', { style: { display: 'flex', alignItems: 'center', gap: '4px', cursor: 'pointer' } }, [
          (() => {
            const cb = el('input', { type: 'checkbox', id: 'grp-opt-faceactor' });
            cb.checked = store.state._grpFaceActor !== false;
            cb.onchange = () => { store.state._grpFaceActor = cb.checked; };
            return cb;
          })(),
          el('span', { text: '自動面向目標 (faceActor)' }),
        ]),
      ]),
      el('button', {
        className: 'btn btn-xs btn-soft btn-full',
        disabled: selectedMannequinIds.length < 2,
        text:
          selectedMannequinIds.length < 2
            ? `💾 存成多人動作（需先多選 2 人以上，目前 ${selectedMannequinIds.length} 人）`
            : `💾 將多選的人偶存成多人動作 (${selectedMannequinIds.length} 人)`,
        title: '以第 1 隻人偶為錨點，將目前多選的 2 隻以上人偶的相對走位與姿勢存成可重複套用的多人動作檔',
        onClick: async () => {
          if (selectedMannequinIds.length < 2) {
            showToast('請先按住 Ctrl/Shift 選取至少 2 隻人偶，再儲存為多人動作', 'error');
            return;
          }
          const name = window.prompt(`請輸入 ${selectedMannequinIds.length} 人互動動作名稱（例如：三人衝突拉架、雙人交談）：`);
          if (!name || !name.trim()) return;
          try {
            const res = await saveCustomGroupActionFromSelection(selectedMannequinIds, name.trim());
            showToast(`已永久儲存多人動作「${res.entry.label}」(${res.entry.roleCount}人 · ${res.entry.duration}s)`, 'success');
          } catch (err) {
            showToast(err.message, 'error');
          }
        },
      }),
      groupEntries.length
        ? el(
            'div',
            { style: { display: 'flex', flexDirection: 'column', gap: '4px' } },
            groupEntries.map(([gKey, gVal]) => {
              const roleCnt = gVal.roleCount || (gVal.roles || []).length;
              return el(
                'div',
                {
                  style: {
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '4px',
                    padding: '4px 6px',
                    borderRadius: '6px',
                    background: 'rgba(6, 78, 59, 0.35)',
                    border: '1px solid rgba(52, 211, 153, 0.28)',
                  },
                },
                [
                  el('span', {
                    style: { fontSize: '11px', color: '#ecfdf5', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 },
                    text: `👥 ${gVal.label || gKey} (${roleCnt}人·${Number(gVal.duration || 2).toFixed(1)}s)`,
                    title: `多人互動模板代號：${gKey}｜需 ${roleCnt} 人（若只選 1 人將自動補齊其餘 ${Math.max(0, roleCnt - 1)} 人）`,
                  }),
                  el('button', {
                    className: 'btn btn-xs btn-accent',
                    text: '▶ 套用',
                    title: `於目前時間軸位置套用到已選的 ${selectedMannequinIds.length} 隻人偶（人數不足會自動新增人偶補齊！）`,
                    onClick: () => {
                      const spd = parseFloat(speedSel.value) || 1.0;
                      const tNow = store.state.timeline.currentTime;
                      const res = applyGroupActionToSelection(gKey, selectedMannequinIds, tNow, spd, engine, {
                        autoWalk: store.state._grpAutoWalk !== false,
                        enableFaceActor: store.state._grpFaceActor !== false,
                      });
                      if (res) {
                        const spawnMsg = res.spawnedCount > 0 ? `（已自動補齊 ${res.spawnedCount} 隻人偶）` : '';
                        showToast(`已於 ${tNow.toFixed(2)}s 套用多人動作「${gVal.label || gKey}」${spawnMsg}`, 'success');
                      }
                    },
                  }),
                  el('button', {
                    className: 'mini-icon-btn',
                    text: '💾',
                    title: '另存此多人動作為獨立 .json 檔（可自選儲存資料夾）',
                    onClick: async () => {
                      try {
                        const res = await saveJsonFileAs(gVal.label || gKey, {
                          key: gKey,
                          ...gVal,
                        });
                        if (res.saved) showToast(`已另存多人動作「${res.name}」`, 'success');
                      } catch (err) {
                        showToast(`另存失敗：${err.message}`, 'error');
                      }
                    },
                  }),
                  el('button', {
                    className: 'mini-icon-btn',
                    text: '✕',
                    title: '刪除此多人互動動作模板',
                    onClick: async () => {
                      try {
                        await deleteCustomGroupAction(gKey);
                        showToast(`已刪除多人動作「${gVal.label || gKey}」`);
                      } catch (err) {
                        showToast(`刪除失敗：${err.message}`, 'error');
                      }
                    },
                  }),
                ]
              );
            })
          )
        : el('div', { className: 'card-hint', text: '尚無多人互動模板。按住 Ctrl/Shift 多選人偶即可存檔，或直接匯入多人動作 .json。' }),
      customLib.lastAppliedGroup
        ? el('button', {
            className: 'btn btn-xs btn-ghost btn-full',
            text: '🔄 輪換剛套用的角色順序（A→B→C 互換）',
            title: '把剛套用的多人動作角色對調順序並重新套用',
            onClick: () => {
              const res = rotateLastGroupActionRoles(engine);
              if (res) {
                showToast('已輪換角色順序並重新套用！', 'success');
              }
            },
          })
        : null,
      el('div', { style: { display: 'flex', gap: '4px', marginTop: '4px' } }, [
        el('button', {
          className: 'btn btn-xs btn-soft',
          style: { flex: 1 },
          text: '📤 另存整個動作庫',
          title: '自選電腦資料夾，將全部靜態、動態與多人互動動作匯出為 .json 備份檔',
          onClick: async () => {
            try {
              const res = await saveJsonFileAs('my_pose_library_v2', {
                version: 2,
                staticPoses: customLib.staticPoses || {},
                dynamicActions: customLib.dynamicActions || {},
                groupActions: customLib.groupActions || {},
              });
              if (res.saved) showToast(`已另存整個動作庫至「${res.name}」`, 'success');
            } catch (err) {
              showToast(`另存失敗：${err.message}`, 'error');
            }
          },
        }),
        el('button', {
          className: 'btn btn-xs btn-ghost',
          style: { flex: 1 },
          text: '📋 複製 AI 代號清單',
          title: '複製動作庫代號清單，貼給 Gemini / Claude / GPT / Grok 使用',
          onClick: () => {
            copyTextToClipboard(buildCustomLibraryPromptSnippet(), '已複製動作庫代號清單，可直接貼給 Gemini / Claude / GPT / Grok！');
          },
        }),
      ]),
    ])
  );

  // Joint chips & rotation sliders
  const activeJoint =
    store.state.selection.type === 'joint' && store.state.selection.id === objMeta.id
      ? store.state.selection.jointName
      : 'rightUpperArm';

  // Interactive Humanoid Body-Map Joint Picker
  const mkBodyPart = (jKey, shortLabel, extraClass) =>
    el('button', {
      className: `bm-part ${extraClass} ${activeJoint === jKey ? 'active' : ''}`,
      text: shortLabel,
      title: `選取：${JOINT_LABELS[jKey] || shortLabel}`,
      onClick: () => {
        engine.selectEntity('joint', objMeta.id, jKey);
      },
    });

  const jointChips = el('div', { className: 'body-map-picker' }, [
    el('div', { className: 'bm-head-row' }, [
      mkBodyPart('head', '頭', 'bm-head'),
    ]),
    el('div', { className: 'bm-upper-row' }, [
      el('div', { className: 'bm-arm-col' }, [
        mkBodyPart('rightUpperArm', '右大臂', 'bm-arm'),
        mkBodyPart('rightForearm', '右小臂', 'bm-forearm'),
        mkBodyPart('rightHand', '右手掌', 'bm-forearm'),
      ]),
      el('div', { className: 'bm-torso-col' }, [
        mkBodyPart('spine', '胸腔', 'bm-chest'),
        mkBodyPart('hips', '骨盆', 'bm-hips'),
      ]),
      el('div', { className: 'bm-arm-col' }, [
        mkBodyPart('leftUpperArm', '左大臂', 'bm-arm'),
        mkBodyPart('leftForearm', '左小臂', 'bm-forearm'),
        mkBodyPart('leftHand', '左手掌', 'bm-forearm'),
      ]),
    ]),
    el('div', { className: 'bm-legs-row' }, [
      el('div', { className: 'bm-leg-col' }, [
        mkBodyPart('rightThigh', '右大腿', 'bm-thigh'),
        mkBodyPart('rightShin', '右小腿', 'bm-shin'),
        mkBodyPart('rightFoot', '右腳掌', 'bm-shin'),
      ]),
      el('div', { className: 'bm-leg-col' }, [
        mkBodyPart('leftThigh', '左大腿', 'bm-thigh'),
        mkBodyPart('leftShin', '左小腿', 'bm-shin'),
        mkBodyPart('leftFoot', '左腳掌', 'bm-shin'),
      ]),
    ]),
  ]);

  const deg = mannequin.getJointDegrees(activeJoint);
  const currentDeg = [...deg];

  const resetJointBtn = el('button', {
    className: 'btn btn-xs btn-ghost',
    text: '歸零關節',
    onClick: () => {
      mannequin.setJointDegrees(activeJoint, 0, 0, 0);
      store.emit('inspector:refresh');
      engine.commitHistory();
    },
  });

  container.appendChild(
    makeCard(
      `關節微調 (${JOINT_LABELS[activeJoint] || activeJoint})`,
      [
        el('div', {
          className: 'card-hint',
          text: '提示：在此分頁點擊 3D 人偶的肢體，或點下方關節按鈕，即可直接用 3D 旋轉環擺姿勢。',
        }),
        jointChips,
        makeRangeField({
          label: 'X 軸俯仰 (Pitch)',
          min: -160,
          max: 160,
          step: 1,
          value: currentDeg[0],
          format: (v) => `${Math.round(v)}°`,
          onInput: (v) => {
            currentDeg[0] = v;
            mannequin.setJointDegrees(activeJoint, currentDeg[0], currentDeg[1], currentDeg[2]);
          },
        }),
        makeRangeField({
          label: isZUp() ? 'Y 軸側傾 (Roll)' : 'Y 軸轉向 (Yaw)',
          min: -160,
          max: 160,
          step: 1,
          value: isZUp() ? currentDeg[2] : currentDeg[1],
          format: (v) => `${Math.round(v)}°`,
          onInput: (v) => {
            if (isZUp()) currentDeg[2] = v;
            else currentDeg[1] = v;
            mannequin.setJointDegrees(activeJoint, currentDeg[0], currentDeg[1], currentDeg[2]);
          },
        }),
        makeRangeField({
          label: isZUp() ? 'Z 軸轉向 (Yaw)' : 'Z 軸側傾 (Roll)',
          min: -160,
          max: 160,
          step: 1,
          value: isZUp() ? currentDeg[1] : currentDeg[2],
          format: (v) => `${Math.round(v)}°`,
          onInput: (v) => {
            if (isZUp()) currentDeg[1] = v;
            else currentDeg[2] = v;
            mannequin.setJointDegrees(activeJoint, currentDeg[0], currentDeg[1], currentDeg[2]);
          },
        }),
      ],
      resetJointBtn
    )
  );
}

function renderVRMPoseUI(container, objMeta, vrmCtrl) {
  const presetGrid = el(
    'div',
    { className: 'preset-grid' },
    Object.entries(VRM_POSE_PRESETS).map(([key, preset]) =>
      el('button', {
        className: `preset-chip ${objMeta.pose === key ? 'active' : ''}`,
        text: preset.label,
        onClick: () => {
          vrmCtrl.applyPose(key);
          objMeta.pose = key;
          store.emit('inspector:refresh');
        },
      })
    )
  );
  const vrmKfBtn = el('button', {
    className: 'btn btn-xs btn-accent',
    text: '◆ 記錄姿勢關鍵影格',
    title: '將目前時間點的 VRM 骨骼動作與表情記錄到時間軸',
    onClick: () => {
      if (addKeyframeForObject(objMeta.id)) {
        const t = store.state.timeline.currentTime.toFixed(2);
        showToast(`已於 ${t}s 記錄「${objMeta.name}」的姿勢與表情關鍵影格`, 'success');
      }
    },
  });
  container.appendChild(
    makeCard(
      `VRM 角色姿勢 — ${objMeta.name}`,
      [
        el('div', {
          className: 'card-hint',
          text: '在不同時間點切換姿勢／表情並點「記錄姿勢關鍵影格」，播放與匯出 MP4 時就會自動平滑補間動作。',
        }),
        presetGrid,
      ],
      vrmKfBtn
    )
  );

  const boneKey = objMeta._selectedBone || 'head';
  const boneChips = el(
    'div',
    { className: 'joint-list' },
    Object.entries(VRM_BONE_LABELS).map(([bKey, bLabel]) =>
      el('button', {
        className: `joint-chip ${boneKey === bKey ? 'active' : ''}`,
        text: bLabel,
        onClick: () => {
          objMeta._selectedBone = bKey;
          store.emit('inspector:refresh');
        },
      })
    )
  );
  const deg = [...vrmCtrl.getBoneDegrees(boneKey)];
  container.appendChild(
    makeCard(`骨架旋轉 (${VRM_BONE_LABELS[boneKey] || boneKey})`, [
      boneChips,
      makeRangeField({
        label: 'X 軸',
        min: -150,
        max: 150,
        step: 1,
        value: deg[0],
        format: (v) => `${Math.round(v)}°`,
        onInput: (v) => {
          deg[0] = v;
          vrmCtrl.setBoneDegrees(boneKey, deg[0], deg[1], deg[2]);
        },
      }),
      makeRangeField({
        label: 'Y 軸',
        min: -150,
        max: 150,
        step: 1,
        value: isZUp() ? deg[2] : deg[1],
        format: (v) => `${Math.round(v)}°`,
        onInput: (v) => {
          if (isZUp()) deg[2] = v;
          else deg[1] = v;
          vrmCtrl.setBoneDegrees(boneKey, deg[0], deg[1], deg[2]);
        },
      }),
      makeRangeField({
        label: 'Z 軸',
        min: -150,
        max: 150,
        step: 1,
        value: isZUp() ? deg[1] : deg[2],
        format: (v) => `${Math.round(v)}°`,
        onInput: (v) => {
          if (isZUp()) deg[1] = v;
          else deg[2] = v;
          vrmCtrl.setBoneDegrees(boneKey, deg[0], deg[1], deg[2]);
        },
      }),
    ])
  );

  if (vrmCtrl.expressions?.length) {
    const exprFields = vrmCtrl.expressions.slice(0, 14).map((expName) =>
      makeRangeField({
        label: expName,
        min: 0,
        max: 1,
        step: 0.02,
        value: vrmCtrl.getExpression(expName),
        format: (v) => `${Math.round(v * 100)}%`,
        onInput: (v) => vrmCtrl.setExpression(expName, v),
      })
    );
    container.appendChild(makeCard('VRM 表情控制 (BlendShapes)', exprFields));
  }
}

// ---------- Tab 3: Camera ----------

function renderCameraTab(container, engine) {
  const cam = store.getSelectedCameraMeta() || store.getActiveCamera();
  if (!cam) return;

  const nameInput = el('input', { className: 'text-input', type: 'text', value: cam.name });
  nameInput.addEventListener('change', () => {
    cam.name = nameInput.value.trim() || cam.name;
    store.emit('cameras:changed');
  });

  const isActive = cam.id === store.state.activeCameraId;

  container.appendChild(
    makeCard(
      '虛擬機位設定',
      [
        el('div', { className: 'field' }, [
          el('div', { className: 'field-label', text: '機位名稱' }),
          nameInput,
        ]),
        el('div', { className: 'btn-row' }, [
          el('button', {
            className: `btn btn-xs ${isActive ? 'btn-primary' : 'btn-soft'}`,
            text: isActive ? '● 目前成片機位' : '設為成片機位',
            onClick: () => engine.setActiveCamera(cam.id),
          }),
          el('button', {
            className: 'btn btn-xs btn-soft',
            text: '📍 套用目前視角',
            onClick: () => {
              engine.syncCameraFromViewport(cam.id);
              showToast(`已將導演視角套用至 ${cam.name}`, 'success');
            },
          }),
        ]),
        el('div', { className: 'btn-row' }, [
          el('button', {
            className: 'btn btn-xs btn-accent',
            text: '◆ 記錄機位關鍵影格',
            onClick: () => {
              engine.selectEntity('camera', cam.id);
              if (addKeyframeForSelection()) showToast(`已記錄 ${cam.name} 關鍵影格`, 'success');
            },
          }),
          el('button', {
            className: 'btn btn-xs btn-soft',
            text: '✂️ 插入切鏡點',
            onClick: () => {
              addCameraCut(store.state.timeline.currentTime, cam.id);
              showToast(`已在時間軸插入 ${cam.name} 切鏡`, 'success');
            },
          }),
        ]),
      ],
      store.state.cameras.length > 1
        ? el('button', {
            className: 'btn btn-xs btn-danger',
            text: '刪除機位',
            onClick: () => engine.removeCamera(cam.id),
          })
        : null
    )
  );

  // Optics & Transform
  container.appendChild(
    makeCard('鏡頭光學與座標', [
      makeRangeField({
        label: '視角 FOV / 等效焦距',
        min: 15,
        max: 95,
        step: 1,
        value: cam.fov,
        format: (v) => `${Math.round(v)}° (~${fovToFocalMm(v)}mm)`,
        onInput: (v) => {
          cam.fov = v;
          engine.markCameraEdited(cam.id);
        },
      }),
      makeRangeField({
        label: '荷蘭角傾斜 Roll',
        min: -45,
        max: 45,
        step: 0.5,
        value: cam.roll || 0,
        format: (v) => `${v.toFixed(1)}°`,
        onInput: (v) => {
          cam.roll = v;
          engine.markCameraEdited(cam.id);
        },
      }),
      makeRangeField({
        label: '光圈景深 Aperture (DoF)',
        min: 1.4,
        max: 16,
        step: 0.2,
        value: cam.aperture ?? 2.8,
        format: (v) => `f/${v.toFixed(1)}`,
        onInput: (v) => {
          cam.aperture = v;
        },
      }),
      makeVec3Field({
        label: '機位座標 Position',
        values: toDisplayVec3(cam.position),
        step: 0.1,
        onChange: (pos) => {
          cam.position = fromDisplayVec3(pos);
          engine.markCameraEdited(cam.id);
          engine.updateCameraHelpers(store.state.timeline.currentTime);
        },
      }),
      makeVec3Field({
        label: '注視點 Target',
        values: toDisplayVec3(cam.target),
        step: 0.1,
        onChange: (tgt) => {
          cam.target = fromDisplayVec3(tgt);
          engine.markCameraEdited(cam.id);
          engine.updateCameraHelpers(store.state.timeline.currentTime);
        },
      }),
      el('div', { className: 'field' }, [
        el('div', { className: 'field-label', text: '🎯 持續注視追蹤 (鎖定移動人物/物件)' }),
        el(
          'select',
          {
            className: 'select-input',
            onChange: (e) => {
              const targetId = e.target.value || null;
              cam.trackTargetId = targetId;
              if (targetId && typeof cam.trackOffsetY !== 'number') {
                const obj = store.state.objects.find((o) => o.id === targetId);
                cam.trackOffsetY = obj?.type === 'mannequin' ? 1.25 : 0.6;
              }
              engine.updateCameraHelpers(store.state.timeline.currentTime);
              store.emit('inspector:refresh');
              engine.commitHistory();
              if (targetId) {
                const obj = store.state.objects.find((o) => o.id === targetId);
                showToast(`鏡頭已鎖定持續追蹤「${obj?.name || '物件'}」`, 'success');
              } else {
                showToast('已解除持續追蹤，恢復手動注視點');
              }
            },
          },
          [
            el('option', { value: '', text: '— 手動固定注視點 (Target 座標) —', selected: !cam.trackTargetId }),
            ...store.state.objects.map((o) =>
              el('option', { value: o.id, text: `🎯 追蹤：${o.name}`, selected: cam.trackTargetId === o.id })
            ),
          ]
        ),
      ]),
      cam.trackTargetId &&
        makeRangeField({
          label: '追蹤高度偏移 (頭 1.5m / 胸 1.2m / 腳 0m)',
          min: 0,
          max: 2.4,
          step: 0.05,
          value: cam.trackOffsetY ?? 1.25,
          format: (v) => `${v.toFixed(2)} m`,
          onInput: (v) => {
            cam.trackOffsetY = v;
            engine.updateCameraHelpers(store.state.timeline.currentTime);
          },
        }),
      el('button', {
        className: 'btn btn-xs btn-soft btn-full',
        text: '🎯 單次對準目前選取物件',
        onClick: () => {
          cam.trackTargetId = null;
          engine.aimCameraAtSelection(cam.id);
          showToast('鏡頭已單次對準選取物件', 'success');
        },
      }),
    ])
  );

  // Quick cinematic shot angle presets + independent 3D Path for camera
  container.appendChild(
    makeCard('📐 經典機位快速擺拍', [
      el(
        'div',
        { className: 'preset-grid' },
        [
          ['cu', '特寫 CU (85mm)'],
          ['mcu', '近景 MCU (50mm)'],
          ['ms', '中景 MS (35mm)'],
          ['fs', '全身全景 (35mm)'],
          ['low', '低角仰拍 (24mm)'],
          ['high', '高角俯拍 (35mm)'],
          ['ground', '貼地仰拍 (20mm)'],
          ['dutch', '荷蘭斜角 (28mm)'],
        ].map(([k, lbl]) =>
          el('button', {
            className: 'preset-chip',
            text: lbl,
            onClick: () => engine.applyCameraPreset(k),
          })
        )
      ),
    ])
  );

  container.appendChild(buildPathCard('camera', cam, engine));

  // Motion Preset
  const motionSelect = el(
    'select',
    { className: 'select-input' },
    CAMERA_MOTIONS.map((m) =>
      el('option', { value: m.value, text: m.label, selected: (cam.motion || 'none') === m.value })
    )
  );
  motionSelect.addEventListener('change', () => {
    cam.motion = motionSelect.value;
  });

  container.appendChild(
    makeCard('自動運鏡軌跡 (Motion)', [
      el('div', { className: 'field' }, [
        el('div', { className: 'field-label', text: '運鏡模式' }),
        motionSelect,
      ]),
      makeRangeField({
        label: '運鏡速度 Speed',
        min: 0.05,
        max: 2.0,
        step: 0.05,
        value: cam.motionSpeed ?? 0.4,
        format: (v) => `${v.toFixed(2)}x`,
        onInput: (v) => {
          cam.motionSpeed = v;
        },
      }),
      makeRangeField({
        label: '運鏡幅度 Amplitude',
        min: 0.1,
        max: 2.0,
        step: 0.05,
        value: cam.motionAmp ?? 1.0,
        format: (v) => v.toFixed(2),
        onInput: (v) => {
          cam.motionAmp = v;
        },
      }),
    ])
  );
}

// ---------- Tab 4: Lighting & Backdrop ----------

function renderLightTab(container, engine, actions) {
  // Light presets
  const presetGrid = el(
    'div',
    { className: 'preset-grid' },
    Object.entries(LIGHT_PRESETS).map(([key, preset]) =>
      el('button', {
        className: `preset-chip ${store.state.lightPreset === key ? 'active' : ''}`,
        text: preset.name,
        onClick: () => {
          engine.applyLightPreset(key);
          showToast(`已套用「${preset.name}」打光預設`);
        },
      })
    )
  );

  container.appendChild(
    makeCard('燈光氛圍預設', [
      presetGrid,
      makeColorRow('環境光色溫', store.state.ambientLight.color, (hex) => {
        store.state.ambientLight.color = hex;
        engine.syncLightsFromState();
      }),
      makeRangeField({
        label: '環境補光強度',
        min: 0,
        max: 2.5,
        step: 0.05,
        value: store.state.ambientLight.intensity,
        format: (v) => v.toFixed(2),
        onInput: (v) => {
          store.state.ambientLight.intensity = v;
          engine.syncLightsFromState();
        },
      }),
      makeRangeField({
        label: '環境反射 IBL 強度',
        min: 0,
        max: 2.0,
        step: 0.05,
        value: store.state.envIntensity,
        format: (v) => v.toFixed(2),
        onInput: (v) => {
          store.state.envIntensity = v;
          engine.syncLightsFromState();
        },
      }),
    ])
  );

  // Individual 3-point lights
  for (const light of store.state.lights) {
    const enCheck = el('input', { type: 'checkbox', checked: light.enabled });
    enCheck.addEventListener('change', () => {
      light.enabled = enCheck.checked;
      engine.syncLightsFromState();
      store.emit('lights:changed');
    });

    const pickBtn = el('button', {
      className: 'btn btn-xs btn-ghost',
      text: '3D 移動',
      onClick: () => engine.selectEntity('light', light.id),
    });

    const qualSel = el(
      'select',
      {
        className: 'compact-select',
        onChange: (e) => {
          light.quality = e.target.value;
          engine.syncLightsFromState();
        },
      },
      [
        el('option', { value: 'soft', text: '柔光 (Soft)', selected: (light.quality || 'soft') === 'soft' }),
        el('option', { value: 'medium', text: '中柔 (Med)', selected: light.quality === 'medium' }),
        el('option', { value: 'hard', text: '硬光 (Hard)', selected: light.quality === 'hard' }),
      ]
    );
    const typeSel = el(
      'select',
      {
        className: 'compact-select',
        onChange: (e) => {
          light.lightType = e.target.value;
          engine.syncLightsFromState();
        },
      },
      [
        el('option', { value: 'directional', text: '平行光', selected: (light.lightType || 'directional') === 'directional' }),
        el('option', { value: 'spot', text: '聚光燈 Spot', selected: light.lightType === 'spot' }),
      ]
    );

    container.appendChild(
      makeCard(
        light.name,
        [
          makeColorRow('燈光顏色', light.color, (hex) => {
            light.color = hex;
            engine.syncLightsFromState();
          }),
          el('div', { style: { display: 'flex', gap: '6px', margin: '4px 0' } }, [qualSel, typeSel]),
          makeRangeField({
            label: '亮度 Intensity',
            min: 0,
            max: 7,
            step: 0.1,
            value: light.intensity,
            format: (v) => v.toFixed(1),
            onInput: (v) => {
              light.intensity = v;
              engine.syncLightsFromState();
            },
          }),
          makeVec3Field({
            label: '燈架位置',
            values: toDisplayVec3(light.position),
            step: 0.2,
            onChange: (pos) => {
              light.position = fromDisplayVec3(pos);
              engine.syncLightsFromState();
            },
          }),
        ],
        el('div', { style: { display: 'flex', alignItems: 'center', gap: '6px' } }, [
          pickBtn,
          enCheck,
          store.state.lights.length > 1 &&
            el('button', {
              className: 'mini-icon-btn',
              title: '刪除此燈光',
              text: '✕',
              onClick: () => {
                if (engine.removeLight(light.id)) {
                  showToast(`已刪除「${light.name}」`);
                }
              },
            }),
        ])
      )
    );
    if (store.state.selection.type === 'light' && store.state.selection.id === light.id) {
      container.appendChild(buildPathCard('light', light, engine));
    }
  }

  // Backdrop & Atmosphere
  const bd = store.state.backdrop;
  const bdSelect = el(
    'select',
    { className: 'select-input' },
    BACKDROP_MODES.map((m) => el('option', { value: m.value, text: m.label, selected: bd.mode === m.value }))
  );
  bdSelect.addEventListener('change', () => {
    bd.mode = bdSelect.value;
    engine.applyBackdrop();
    store.emit('backdrop:changed');
  });

  const fogCheck = el('input', { type: 'checkbox', checked: bd.fogEnabled });
  fogCheck.addEventListener('change', () => {
    bd.fogEnabled = fogCheck.checked;
    engine.applyBackdrop();
  });

  container.appendChild(
    makeCard('背景與大氣霧', [
      el('div', { className: 'field' }, [
        el('div', { className: 'field-label', text: '背景模式' }),
        bdSelect,
      ]),
      makeColorRow('純色 / 攝影棚背景色', bd.color, (hex) => {
        bd.color = hex;
        if (bd.mode !== 'studio' && bd.mode !== 'color') bd.mode = 'color';
        engine.applyBackdrop();
      }),
      el('div', { className: 'btn-row' }, [
        el('button', {
          className: 'btn btn-xs btn-soft',
          text: bd.imageName ? `🖼 ${bd.imageName.slice(0, 10)}` : '🖼 上傳背景圖',
          onClick: () => actions.openBackdropImagePicker(),
        }),
        el('button', {
          className: 'btn btn-xs btn-soft',
          text: bd.hdriName ? `🌐 ${bd.hdriName.slice(0, 10)}` : '🌐 上傳 HDRI (.hdr)',
          onClick: () => actions.openHdriPicker(),
        }),
      ]),
      el('label', { className: 'inline-check' }, [fogCheck, el('span', { text: '開啟景深大氣霧 (Fog)' })]),
      makeRangeField({
        label: '霧氣濃度',
        min: 0.005,
        max: 0.16,
        step: 0.005,
        value: bd.fogDensity,
        format: (v) => v.toFixed(3),
        onInput: (v) => {
          bd.fogDensity = v;
          engine.applyBackdrop();
        },
      }),
    ])
  );
}

// ---------- Tab 5: Export ----------

function renderExportTab(container, engine, actions) {
  const es = store.state.exportSettings;

  const resSelect = el(
    'select',
    { className: 'select-input' },
    Object.entries(RESOLUTION_PRESETS).map(([key, item]) =>
      el('option', { value: key, text: item.label, selected: es.resolution === key })
    )
  );
  resSelect.addEventListener('change', () => {
    es.resolution = resSelect.value;
  });

  const fpsSelect = el(
    'select',
    { className: 'select-input' },
    [24, 30, 60].map((fps) =>
      el('option', { value: fps, text: `${fps} FPS`, selected: es.fps === fps })
    )
  );
  fpsSelect.addEventListener('change', () => {
    es.fps = parseInt(fpsSelect.value, 10);
    store.state.timeline.fps = es.fps;
  });

  container.appendChild(
    makeCard('輸出畫質設定', [
      el('div', { className: 'field' }, [
        el('div', { className: 'field-label', text: '解析度' }),
        resSelect,
      ]),
      el('div', { className: 'field' }, [
        el('div', { className: 'field-label', text: '影格率 (FPS)' }),
        fpsSelect,
      ]),
      makeRangeField({
        label: 'MP4 位元率 (畫質)',
        min: 4,
        max: 30,
        step: 1,
        value: es.bitrateMbps,
        format: (v) => `${Math.round(v)} Mbps`,
        onInput: (v) => {
          es.bitrateMbps = v;
        },
      }),
    ])
  );

  // PNG Export
  const alphaCheck = el('input', { type: 'checkbox', checked: es.transparentPng });
  alphaCheck.addEventListener('change', () => {
    es.transparentPng = alphaCheck.checked;
  });

  const hideFloorCheck = el('input', { type: 'checkbox', checked: es.hideFloorOnPng });
  hideFloorCheck.addEventListener('change', () => {
    es.hideFloorOnPng = hideFloorCheck.checked;
  });

  container.appendChild(
    makeCard('靜態畫面 PNG 匯出', [
      el('label', { className: 'inline-check' }, [alphaCheck, el('span', { text: '透明去背 PNG (Alpha)' })]),
      el('label', { className: 'inline-check' }, [hideFloorCheck, el('span', { text: '輸出時隱藏攝影棚地板' })]),
      el('button', {
        className: 'btn btn-secondary btn-full',
        text: '📷 匯出單張高畫質 PNG',
        onClick: () => actions.exportPNG(),
      }),
      el('button', {
        className: 'btn btn-accent btn-full',
        text: '✨ 匯出 AI 三通道組圖 (成片 + 深度 + 法線)',
        onClick: () => actions.exportAIMultiPass(),
      }),
    ])
  );

  // Depth map tuning
  container.appendChild(
    makeCard('深度圖 (Depth) 範圍微調', [
      makeRangeField({
        label: '近裁面 Near (純白)',
        min: 0.1,
        max: 5.0,
        step: 0.1,
        value: store.state.depthRange.near,
        format: (v) => `${v.toFixed(1)} m`,
        onInput: (v) => {
          store.state.depthRange.near = v;
        },
      }),
      makeRangeField({
        label: '遠裁面 Far (純黑)',
        min: 3.0,
        max: 25.0,
        step: 0.5,
        value: store.state.depthRange.far,
        format: (v) => `${v.toFixed(1)} m`,
        onInput: (v) => {
          store.state.depthRange.far = v;
        },
      }),
    ])
  );

  // MP4 Dual-Mode Export
  const isRec = store.state.recording.isRecording;
  container.appendChild(
    makeCard('MP4 影片雙模式匯出', [
      el('div', {
        className: 'card-hint',
        text: '「逐幀算圖」依照下方時間軸切鏡與運鏡精準算圖、絕不掉幀；「即時導播錄影」則支援你邊按 1–9 切換機位邊錄製。',
      }),
      el('button', {
        className: 'btn btn-primary btn-full',
        text: `🎬 時間軸逐幀算圖 MP4 (${store.state.timeline.duration}s)`,
        onClick: () => actions.exportTimelineMP4(),
      }),
      el('button', {
        className: `btn btn-record btn-full ${isRec ? 'recording' : ''}`,
        text: isRec ? '⏹ 停止即時錄影並下載 MP4' : '● 開始即時導播切鏡錄影',
        onClick: () => actions.toggleLiveRecord(),
      }),
    ])
  );

  // 3D Model Export (Blender / DCC)
  container.appendChild(
    makeCard('📦 匯出 3D 模型給 Blender 等軟體', [
      el('div', {
        className: 'card-hint',
        text: '.GLB（glTF 2.0）會完整保留子母層級、顏色與材質，在 Blender 選 File → Import → glTF 2.0 即可直接開啟。',
      }),
      el('div', { className: 'btn-row' }, [
        el('button', {
          className: 'btn btn-xs btn-accent',
          style: { flex: 1 },
          text: '⬇ 選取物件 (.GLB)',
          onClick: () => actions.exportSelected3D('glb'),
        }),
        el('button', {
          className: 'btn btn-xs btn-soft',
          style: { flex: 1 },
          text: '⬇ 選取物件 (.OBJ)',
          onClick: () => actions.exportSelected3D('obj'),
        }),
      ]),
      el('div', { className: 'btn-row' }, [
        el('button', {
          className: 'btn btn-xs btn-secondary',
          style: { flex: 1 },
          text: '🌐 整個場景 (.GLB)',
          onClick: () => actions.exportScene3D('glb'),
        }),
        el('button', {
          className: 'btn btn-xs btn-soft',
          style: { flex: 1 },
          text: '🌐 整個場景 (.OBJ)',
          onClick: () => actions.exportScene3D('obj'),
        }),
      ]),
    ])
  );
}
