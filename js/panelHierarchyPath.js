import { store, isZUp, toDisplayVec3, fromDisplayVec3 } from './state.js';
import { JOINT_LABELS } from './mannequin.js';
import { PROCEDURAL_ACTION_CATALOG, createDefaultMotion, ensureMotionClips } from './proceduralActions.js';
import { normalizePathConfig, ensureOwnerPaths, getPathTotalDuration } from './pathEngine.js';
import { el, makeCard, makeRangeField, makeVec3Field, showToast } from './uiHelpers.js';

/**
 * Blender-style Parent-Child Hierarchy Card for any Object
 */
export function buildParentChildCard(objMeta, engine) {
  const candidates = store.state.objects.filter(
    (o) => o.id !== objMeta.id && !store.isDescendant(o.id, objMeta.id)
  );

  const parentSelect = el(
    'select',
    {
      className: 'compact-select',
      style: { width: '100%' },
      onChange: (e) => {
        const nextParent = e.target.value || null;
        engine.setObjectParent(objMeta.id, nextParent, null);
        showToast(nextParent ? '已綁定母物件（保持世界位置）' : '已解除母物件綁定', 'success');
      },
    },
    [
      el('option', { value: '', text: '— 無母物件（獨立世界座標）—' }),
      ...candidates.map((c) => {
        const opt = el('option', { value: c.id, text: c.name });
        if (objMeta.parentId === c.id) opt.selected = true;
        return opt;
      }),
    ]
  );

  const rows = [
    el('div', {
      className: 'card-hint',
      text: '參考 Blender 子母控制（Keep Transform）：移動或讓母物件走 3D 路徑時，子物件會自動跟隨。也可在左側大綱直接拖曳建立。',
    }),
    el('div', { className: 'field-row' }, [
      el('label', { text: '母物件 (Parent)', style: { minWidth: '88px' } }),
      parentSelect,
    ]),
  ];

  // If parent is a Mannequin, offer Blender-style Bone / Joint Parent!
  const parentMeta = objMeta.parentId
    ? store.state.objects.find((o) => o.id === objMeta.parentId)
    : null;
  if (parentMeta?.type === 'mannequin') {
    const boneSel = el(
      'select',
      {
        className: 'compact-select',
        style: { width: '100%' },
        onChange: (e) => {
          const bone = e.target.value || null;
          engine.setObjectParent(objMeta.id, objMeta.parentId, bone);
          showToast(bone ? `已綁定至「${parentMeta.name}」的${JOINT_LABELS[bone] || bone}` : '已切換為綁定整個人偶', 'success');
        },
      },
      [
        el('option', { value: '', text: '整個人偶（根節點）' }),
        ...Object.entries(JOINT_LABELS).map(([bKey, bLabel]) => {
          const opt = el('option', { value: bKey, text: `🦴 ${bLabel}` });
          if (objMeta.parentBone === bKey) opt.selected = true;
          return opt;
        }),
      ]
    );
    rows.push(
      el('div', { className: 'field-row', style: { marginTop: '6px' } }, [
        el('label', { text: '綁定關節', style: { minWidth: '88px' } }),
        boneSel,
      ])
    );
  }

  const children = store.getObjectChildren(objMeta.id);
  if (children.length > 0) {
    rows.push(
      el('div', {
        className: 'card-hint',
        style: { marginTop: '6px', color: '#facc15' },
        text: `子物件 (${children.length})：${children.map((c) => c.name).join('、')}`,
      })
    );
  }

  const unlinkBtn = objMeta.parentId
    ? el('button', {
        className: 'btn btn-xs btn-ghost',
        text: '🔓 解除綁定',
        onClick: () => {
          engine.setObjectParent(objMeta.id, null, null);
          showToast('已解除母物件綁定');
        },
      })
    : null;

  return makeCard('🔗 子母層級控制 (Parent-Child)', rows, unlinkBtn);
}

/**
 * 3D Spatial Path & Directional Arrow Card (works for ANY Object, Camera, or Light!)
 */
export function buildPathCard(ownerType, ownerMeta, engine) {
  const paths = ensureOwnerPaths(ownerMeta);

  if (paths.length === 0) {
    return makeCard('🧭 3D 空間移動路徑線', [
      el('div', {
        className: 'card-hint',
        text: '可為同一個物件在不同時間建立多條 3D 空間路徑；沒有路徑的時間段，人物位置可完全自由移動！',
      }),
      el('button', {
        className: 'btn btn-full btn-accent',
        text: '➕ 建立第 1 條 3D 路徑',
        onClick: () => {
          const p = engine.enablePathFor(ownerType, ownerMeta.id);
          if (p) showToast(`已為「${ownerMeta.name}」建立 ${p.name}`, 'success');
        },
      }),
    ]);
  }

  const sel = store.state.selection;
  const activePath =
    (sel.pathId && paths.find((p) => p.id === sel.pathId)) || paths[0];
  const path = activePath;
  normalizePathConfig(path);

  const activePtIdx =
    sel.type === 'pathPoint' &&
    sel.ownerType === ownerType &&
    sel.id === ownerMeta.id &&
    (!sel.pathId || sel.pathId === path.id)
      ? sel.pointIndex
      : null;

  const addAnotherBtn = el('button', {
    className: 'btn btn-xs btn-accent',
    text: '＋ 新增路徑',
    title: '在不同時間點再新增一條 3D 空間路徑',
    onClick: () => {
      const p = engine.enablePathFor(ownerType, ownerMeta.id);
      if (p) {
        engine.selectEntity('pathSegment', ownerMeta.id, null, {
          ownerType,
          pathId: p.id,
          segIndex: 0,
        });
        showToast(`已新增「${p.name}」（出發 ${p.startTime.toFixed(1)}s）`, 'success');
      }
    },
  });

  const rows = [];

  // Multi-path switcher chips
  const pathChips = el(
    'div',
    { className: 'pose-cat-tabs', style: { marginBottom: '6px' } },
    paths.map((p) => {
      const dur = getPathTotalDuration(p);
      return el('button', {
        className: p.id === path.id ? 'active' : '',
        text: `${p.name} (${(p.startTime ?? 0).toFixed(1)}~${((p.startTime ?? 0) + dur).toFixed(1)}s)`,
        onClick: () => {
          engine.selectEntity('pathSegment', ownerMeta.id, null, {
            ownerType,
            pathId: p.id,
            segIndex: 0,
          });
        },
      });
    })
  );
  rows.push(pathChips);

  // Gap behavior between multiple paths + One-click stamp boundary keyframes
  if (ownerType === 'object') {
    const gapSel = el(
      'select',
      {
        className: 'compact-select',
        style: { flex: '1' },
        title: '設定兩條路徑之間的空檔（還沒打關鍵影格時）人物要怎麼銜接',
        onChange: (e) => {
          ownerMeta.pathGapMode = e.target.value;
          engine.evaluateAtTime(store.state.timeline.currentTime, 0, false, true);
          engine.commitHistory();
        },
      },
      [
        el('option', {
          value: 'hold',
          text: '⏸ 停留在前段終點（適合定點做動作）',
          selected: (ownerMeta.pathGapMode || 'hold') === 'hold',
        }),
        el('option', {
          value: 'bridge',
          text: '🔗 自動平滑過渡到下段起點',
          selected: ownerMeta.pathGapMode === 'bridge',
        }),
        el('option', {
          value: 'free',
          text: '🖐 完全自由（僅跟隨關鍵影格）',
          selected: ownerMeta.pathGapMode === 'free',
        }),
      ]
    );
    rows.push(
      el('div', { className: 'field-row', style: { marginBottom: '6px', gap: '6px' } }, [
        el('label', { text: '空檔銜接', style: { fontSize: '11px', minWidth: '56px' } }),
        gapSel,
      ]),
      el('button', {
        className: 'btn btn-xs btn-soft btn-full',
        style: { marginBottom: '6px' },
        text: '◆ 在路徑首尾自動補關鍵影格（方便空檔手動調複雜動作）',
        onClick: () => {
          const n = engine.stampPathBoundaryKeyframes(ownerMeta.id);
          if (n > 0) showToast(`已在路徑首尾自動補上 ${n} 顆關鍵影格！`, 'success');
        },
      })
    );
  }

  // Enable / Smooth / FollowCurve / ShowArrow toggles
  const makeChk = (label, checked, onChange) =>
    el('label', { className: 'inline-check', style: { fontSize: '11px' } }, [
      el('input', {
        type: 'checkbox',
        checked: Boolean(checked),
        onChange: (e) => onChange(e.target.checked),
      }),
      el('span', { text: label }),
    ]);

  rows.push(
    el('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '6px' } }, [
      makeChk('啟用此路徑', path.enabled, (v) => {
        path.enabled = v;
        engine.rebuildAllPaths();
        store.emit('timeline:changed');
        engine.commitHistory();
      }),
      makeChk('平滑曲線', path.smooth, (v) => {
        path.smooth = v;
        engine.rebuildAllPaths();
        engine.commitHistory();
      }),
      makeChk('朝向移動方向', path.followCurve, (v) => {
        path.followCurve = v;
        engine.evaluateAtTime(store.state.timeline.currentTime, 0, false, true);
        store.emit('inspector:refresh');
        engine.commitHistory();
      }),
      makeChk('3D 箭頭', path.showArrow !== false, (v) => {
        path.showArrow = v;
        engine.rebuildAllPaths();
        engine.commitHistory();
      }),
    ])
  );

  // Facing yaw offset controls when followCurve is enabled (so vehicles/groups never get locked sideways!)
  if (path.followCurve) {
    rows.push(
      makeRangeField({
        label: '朝向修正角度（可直接用 E 旋轉環調整）',
        min: -180,
        max: 180,
        step: 5,
        value: path.yawOffsetDeg ?? 0,
        format: (v) => `${Math.round(v)}°`,
        onInput: (v) => {
          path.yawOffsetDeg = v;
          engine.evaluateAtTime(store.state.timeline.currentTime, 0, false, true);
        },
      }),
      el(
        'div',
        { style: { display: 'flex', gap: '4px', marginBottom: '6px' } },
        [0, 90, -90, 180].map((deg) =>
          el('button', {
            className: `btn btn-xs ${Math.round(path.yawOffsetDeg || 0) === deg ? 'btn-accent' : 'btn-soft'}`,
            style: { flex: 1 },
            text: deg > 0 ? `+${deg}°` : `${deg}°`,
            title: `將沿路徑前進的朝向偏移設為 ${deg}°`,
            onClick: () => {
              path.yawOffsetDeg = deg;
              engine.evaluateAtTime(store.state.timeline.currentTime, 0, false, true);
              store.emit('inspector:refresh');
              engine.commitHistory();
            },
          })
        )
      )
    );
  }

  const totalDur = getPathTotalDuration(path);
  const durMax = Math.max(2, store.state.timeline.duration || 8);

  rows.push(
    el('div', {
      className: 'card-hint',
      text: '單點線段＝移整條線｜雙點線段或符號＝改秒數｜右鍵線段＝加節點●/停留▮/定格▯｜下方時間軸可拖曳出發時間',
    }),
    makeRangeField({
      label: `${path.name} 出發時間 (總 ${totalDur.toFixed(1)}s)`,
      min: 0,
      max: durMax,
      step: 0.1,
      value: path.startTime ?? 0,
      format: (v) => `${v.toFixed(1)}s`,
      onInput: (v) => {
        engine.movePathStartTime(ownerType, ownerMeta.id, path.id, v, false);
        store.emit('timeline:changed');
      },
    })
  );

  // Per-segment duration controls
  const segList = el(
    'div',
    { style: { display: 'flex', flexDirection: 'column', gap: '4px', marginTop: '6px' } },
    path.segmentDurations.map((sec, segIdx) =>
      el('div', { className: 'field-row', style: { gap: '6px' } }, [
        el('label', { text: `線段 ${segIdx + 1} 秒數`, style: { fontSize: '11px', flex: '1' } }),
        el('input', {
          type: 'number',
          min: '0.05',
          max: '60',
          step: '0.1',
          value: String(Number(sec).toFixed(2)),
          className: 'compact-select',
          style: { width: '74px' },
          onChange: (e) => {
            engine.setPathSegmentDuration(ownerType, ownerMeta.id, path.id, segIdx, parseFloat(e.target.value));
          },
        }),
      ])
    )
  );
  rows.push(segList);

  // Hold ▮ / Freeze ▯ markers list
  if (path.markers?.length) {
    const mkRows = path.markers.map((mk) =>
      el('div', { className: 'field-row', style: { gap: '5px', marginTop: '4px' } }, [
        el('span', {
          text: `${mk.type === 'hold' ? '▮ 停留' : '▯ 定格'} (段${mk.segIndex + 1})`,
          style: { fontSize: '11px', flex: '1', color: mk.type === 'hold' ? '#fbbf24' : '#38bdf8' },
        }),
        el('input', {
          type: 'number',
          min: '0.05',
          max: '60',
          step: '0.1',
          value: String(Number(mk.duration).toFixed(2)),
          className: 'compact-select',
          style: { width: '64px' },
          onChange: (e) => {
            engine.setPathMarkerDuration(ownerType, ownerMeta.id, path.id, mk.id, parseFloat(e.target.value));
          },
        }),
        el('button', {
          className: 'btn btn-xs btn-danger',
          text: '✕',
          onClick: () => engine.removePathMarker(ownerType, ownerMeta.id, path.id, mk.id),
        }),
      ])
    );
    rows.push(...mkRows);
  }

  // Waypoints toolbar
  rows.push(
    el('div', { style: { display: 'flex', gap: '5px', marginTop: '8px' } }, [
      el('button', {
        className: 'btn btn-xs btn-accent',
        style: { flex: '1' },
        text: '＋ 新增 3D 節點',
        onClick: () => engine.addPathPoint(ownerType, ownerMeta.id, path.id),
      }),
      el('button', {
        className: 'btn btn-xs btn-soft',
        text: '⇄ 反轉',
        onClick: () => {
          engine.reversePath(ownerType, ownerMeta.id, path.id);
          showToast('已反轉 3D 路徑方向');
        },
      }),
      el('button', {
        className: 'btn btn-xs btn-danger',
        text: '刪此路',
        onClick: () => {
          engine.removePathFor(ownerType, ownerMeta.id, path.id);
          showToast(`已刪除「${path.name}」`);
        },
      }),
    ])
  );

  // Waypoint chips
  const ptChips = el(
    'div',
    { className: 'joint-list', style: { marginTop: '6px' } },
    path.points.map((pt, idx) => {
      const tag = idx === 0 ? '○ 起點' : idx === path.points.length - 1 ? '▶ 終點' : `● 點${idx}`;
      return el('button', {
        className: `joint-chip ${activePtIdx === idx ? 'active' : ''}`,
        text: tag,
        title: '點擊後可直接用 3D 操縱桿拖曳此節點的 X / Y / Z 空間座標',
        onClick: () => {
          engine.selectEntity('pathPoint', ownerMeta.id, null, {
            ownerType,
            pathId: path.id,
            pointIndex: idx,
          });
        },
      });
    })
  );
  rows.push(ptChips);

  if (activePtIdx !== null && path.points[activePtIdx]) {
    const pt = path.points[activePtIdx];
    rows.push(
      makeVec3Field({
        label: isZUp()
          ? `節點 ${activePtIdx + 1} 座標 (X左右 Y前後 Z高度)`
          : `節點 ${activePtIdx + 1} 座標 (X左右 Y高度 Z前後)`,
        values: toDisplayVec3(pt),
        step: 0.1,
        onChange: (disp) => {
          path.points[activePtIdx] = fromDisplayVec3(disp);
          engine.rebuildAllPaths();
          engine.evaluateAtTime(store.state.timeline.currentTime, 0, false, true);
        },
      })
    );
    if (path.points.length > 2) {
      rows.push(
        el('button', {
          className: 'btn btn-xs btn-danger',
          style: { marginTop: '4px' },
          text: `🗑 刪除節點 ${activePtIdx + 1}`,
          onClick: () => engine.removePathPoint(ownerType, ownerMeta.id, path.id, activePtIdx),
        })
      );
    }
  }

  return makeCard(`🧭 3D 空間路徑 (${paths.length})`, rows, addAnotherBtn);
}

/**
 * Parametric Procedural Action Card for Mannequins (Walk / Run / Talk / Idle)
 * Supports multiple reusable timed clips managed directly on the bottom timeline track!
 */
export function buildProceduralMotionCard(objMeta, engine) {
  const clips = ensureMotionClips(objMeta);
  const activeClip =
    clips.find((c) => c.id === objMeta.selectedMotionClipId) ||
    clips[0] ||
    null;
  if (activeClip && objMeta.selectedMotionClipId !== activeClip.id) {
    objMeta.selectedMotionClipId = activeClip.id;
  }

  const labelMap = {
    walk: '🚶 走路',
    run: '🏃 跑步',
    talk: '🗣️ 交談',
    idle: '🧍 待機',
  };

  const addClipBtn = el('button', {
    className: 'btn btn-xs btn-accent',
    text: '＋ 新增段落',
    title: '在目前時間軸位置新增一段循環動作（可在不同時間點重複使用）',
    onClick: () => {
      const nextType = activeClip?.type && activeClip.type !== 'none' ? activeClip.type : 'walk';
      const created = engine.addMotionClip(objMeta.id, nextType);
      if (created) {
        showToast(`已於 ${created.startTime.toFixed(1)}s 新增「${labelMap[nextType] || nextType}」段落`, 'success');
      }
    },
  });

  const typeSel = el(
    'select',
    {
      className: 'compact-select',
      style: { width: '100%' },
      onChange: (e) => {
        const nextType = e.target.value;
        if (nextType === 'none') {
          if (activeClip) {
            engine.removeMotionClip(objMeta.id, activeClip.id);
          }
          return;
        }
        if (!activeClip) {
          const existingPaths = ensureOwnerPaths(objMeta);
          const opts = {};
          if (existingPaths.length > 0) {
            opts.startTime = existingPaths[0].startTime ?? 0;
            opts.duration = getPathTotalDuration(existingPaths[0]);
          }
          engine.addMotionClip(objMeta.id, nextType, opts);
        } else {
          const defaults = createDefaultMotion(nextType);
          activeClip.type = nextType;
          activeClip.cycleDuration = defaults.cycleDuration;
          activeClip.stride = defaults.stride;
          activeClip.armSwing = defaults.armSwing;
          activeClip.lean = defaults.lean;
          activeClip.bounce = defaults.bounce;
          engine.evaluateAtTime(store.state.timeline.currentTime, 0, false, true);
          store.emit('timeline:changed');
          store.emit('inspector:refresh');
          engine.commitHistory();
        }
      },
    },
    PROCEDURAL_ACTION_CATALOG.map((item) => {
      const opt = el('option', { value: item.key, text: item.label });
      if ((activeClip?.type || 'none') === item.key) opt.selected = true;
      return opt;
    })
  );

  const rows = [
    el('div', {
      className: 'card-hint',
      text: '在下方時間軸「循環動作」軌道可左右拖曳起點、拉右邊界改時長，按 Alt＋左鍵可重複複製到其他時間點！',
    }),
  ];

  // Multi-clip selector bar when 1+ clips exist
  if (clips.length > 0) {
    rows.push(
      el(
        'div',
        { style: { display: 'flex', flexWrap: 'wrap', gap: '4px', marginBottom: '4px' } },
        clips.map((c, idx) => {
          const isSel = activeClip && c.id === activeClip.id;
          const endT = (c.startTime + c.duration).toFixed(1);
          return el('div', { style: { display: 'inline-flex', alignItems: 'center', gap: '2px' } }, [
            el('button', {
              className: `btn btn-xs ${isSel ? 'btn-accent' : 'btn-soft'}`,
              text: `#${idx + 1} ${labelMap[c.type] || c.type} ${c.startTime.toFixed(1)}-${endT}s`,
              title: '點選此段落以調整步頻與幅度',
              onClick: () => {
                objMeta.selectedMotionClipId = c.id;
                store.emit('inspector:refresh');
              },
            }),
            el('button', {
              className: 'mini-icon-btn',
              text: '✕',
              title: '刪除此循環動作段落',
              onClick: () => {
                engine.removeMotionClip(objMeta.id, c.id);
              },
            }),
          ]);
        })
      )
    );
  }

  rows.push(
    el('div', { className: 'field-row' }, [
      el('label', { text: '程序動作', style: { minWidth: '66px' } }),
      typeSel,
    ])
  );

  if (activeClip && activeClip.type !== 'none') {
    const m = activeClip;

    if (m.type === 'walk' || m.type === 'run') {
      rows.push(
        el('label', { className: 'inline-check', style: { fontSize: '11px', margin: '4px 0 6px' } }, [
          el('input', {
            type: 'checkbox',
            checked: m.syncWithPaths !== false,
            onChange: (e) => {
              m.syncWithPaths = e.target.checked;
              engine.evaluateAtTime(store.state.timeline.currentTime, 0, false, true);
              engine.commitHistory();
            },
          }),
          el('span', { text: '僅在 3D 路徑移動時走路（空檔自動交給手動姿勢）' }),
        ])
      );
    }

    rows.push(
      makeRangeField({
        label: '動作週期時長（越大越慢）',
        min: 0.3,
        max: 2.6,
        step: 0.05,
        value: m.cycleDuration ?? 0.95,
        format: (v) => `${v.toFixed(2)}s/週期`,
        onInput: (v) => {
          m.cycleDuration = v;
        },
      }),
      makeRangeField({
        label: '步幅 / 動作幅度',
        min: 0.2,
        max: 1.8,
        step: 0.05,
        value: m.stride ?? 1.0,
        format: (v) => `${Math.round(v * 100)}%`,
        onInput: (v) => {
          m.stride = v;
        },
      }),
      makeRangeField({
        label: '擺臂 / 手勢幅度',
        min: 0.0,
        max: 1.8,
        step: 0.05,
        value: m.armSwing ?? 1.0,
        format: (v) => `${Math.round(v * 100)}%`,
        onInput: (v) => {
          m.armSwing = v;
        },
      }),
      makeRangeField({
        label: '上身前傾體態',
        min: -12,
        max: 28,
        step: 1,
        value: m.lean ?? 4,
        format: (v) => `${v}°`,
        onInput: (v) => {
          m.lean = v;
        },
      })
    );

    const existingPaths = ensureOwnerPaths(objMeta);
    if (existingPaths.length === 0 && (m.type === 'walk' || m.type === 'run')) {
      rows.push(
        el('button', {
          className: 'btn btn-xs btn-accent',
          style: { marginTop: '6px', width: '100%' },
          text: '🧭 一鍵加上 3D 行走路徑與箭頭',
          onClick: () => {
            const created = engine.enablePathFor('object', objMeta.id, {
              startTime: m.startTime ?? 0,
            });
            if (created) {
              created.startTime = m.startTime ?? 0;
              store.emit('timeline:changed');
            }
            showToast('已加上 3D 路徑線，按播放即可沿線行走！', 'success');
          },
        })
      );
    }
  }

  return makeCard(
    `🚶 參數化循環動作${clips.length ? ` (${clips.length})` : ''}`,
    rows,
    addClipBtn
  );
}

/**
 * Timed Opacity / Transparency Animation Card (0% Transparent -> 100% Visible)
 * Works on any Object or Group (cascades to children), with bottom timeline track clips!
 */
export function buildOpacityCard(objMeta, engine) {
  const clips = Array.isArray(objMeta.opacityClips) ? objMeta.opacityClips : [];
  const rows = [
    el('div', {
      className: 'card-hint',
      text: '可套用到物件或整個群組（0% 全透明隱藏 → 100% 完全可見）。套用後會在底部時間軸出現「透明度」軌道，可直接拖曳時間點與拉長持續秒數。',
    }),
    el('div', { style: { display: 'flex', gap: '4px', flexWrap: 'wrap' } }, [
      el('button', {
        className: 'btn btn-xs btn-accent',
        style: { flex: 1 },
        text: '＋ 淡出 100→0%',
        onClick: () => {
          engine.addOpacityClip(objMeta.id, 'fade-out');
          showToast('已加入淡出透明度片段', 'success');
        },
      }),
      el('button', {
        className: 'btn btn-xs btn-soft',
        style: { flex: 1 },
        text: '＋ 淡入 0→100%',
        onClick: () => {
          engine.addOpacityClip(objMeta.id, 'fade-in');
          showToast('已加入淡入透明度片段', 'success');
        },
      }),
      el('button', {
        className: 'btn btn-xs btn-soft',
        text: '＋ 半透明 50%',
        onClick: () => {
          engine.addOpacityClip(objMeta.id, 'ghost');
          showToast('已加入半透明片段', 'success');
        },
      }),
    ]),
  ];

  clips.forEach((clip, idx) => {
    const enChk = el('input', {
      type: 'checkbox',
      checked: clip.enabled !== false,
      onChange: (e) => {
        engine.updateOpacityClip(objMeta.id, clip.id, { enabled: e.target.checked }, true);
      },
    });

    const startInp = el('input', {
      type: 'number',
      min: '0',
      max: '120',
      step: '0.1',
      value: String(Number(clip.startTime ?? 0).toFixed(2)),
      className: 'prompt-subject-input',
      style: { width: '60px', padding: '2px 4px', fontSize: '11px' },
      onChange: (e) => {
        const v = Math.max(0, parseFloat(e.target.value) || 0);
        engine.updateOpacityClip(objMeta.id, clip.id, { startTime: v }, true);
      },
    });

    const durInp = el('input', {
      type: 'number',
      min: '0.05',
      max: '120',
      step: '0.1',
      value: String(Number(clip.duration ?? 2).toFixed(2)),
      className: 'prompt-subject-input',
      style: { width: '60px', padding: '2px 4px', fontSize: '11px' },
      onChange: (e) => {
        const v = Math.max(0.05, parseFloat(e.target.value) || 0.5);
        engine.updateOpacityClip(objMeta.id, clip.id, { duration: v }, true);
      },
    });

    const clipBox = el(
      'div',
      {
        style: {
          marginTop: '6px',
          padding: '7px',
          borderRadius: '6px',
          background: 'rgba(15, 23, 42, 0.55)',
          border: '1px solid rgba(148, 163, 184, 0.22)',
          display: 'flex',
          flexDirection: 'column',
          gap: '5px',
        },
      },
      [
        el('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' } }, [
          el('label', { className: 'inline-check', style: { fontWeight: '600', color: '#e2e8f0' } }, [
            enChk,
            el('span', { text: `片段 ${idx + 1}（${clip.startOpacity}% → ${clip.endOpacity}%）` }),
          ]),
          el('button', {
            className: 'mini-icon-btn',
            title: '刪除此透明度片段',
            text: '✕',
            onClick: () => {
              engine.removeOpacityClip(objMeta.id, clip.id);
              showToast('已刪除透明度片段');
            },
          }),
        ]),
        el('div', { style: { display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', color: '#cbd5e1' } }, [
          el('span', { text: '起點(s)' }),
          startInp,
          el('span', { text: '持續(s)' }),
          durInp,
        ]),
        makeRangeField({
          label: '起始可見度 (0% 透明 → 100% 可見)',
          min: 0,
          max: 100,
          step: 1,
          value: clip.startOpacity ?? 100,
          format: (v) => `${Math.round(v)}%`,
          onInput: (v) => {
            engine.updateOpacityClip(objMeta.id, clip.id, { startOpacity: v }, false);
            store.emit('timeline:changed');
          },
        }),
        makeRangeField({
          label: '結束可見度 (0% 透明 → 100% 可見)',
          min: 0,
          max: 100,
          step: 1,
          value: clip.endOpacity ?? 0,
          format: (v) => `${Math.round(v)}%`,
          onInput: (v) => {
            engine.updateOpacityClip(objMeta.id, clip.id, { endOpacity: v }, false);
            store.emit('timeline:changed');
          },
        }),
      ]
    );

    rows.push(clipBox);
  });

  return makeCard('👻 透明度動畫 (0–100%)', rows);
}
