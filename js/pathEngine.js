import * as THREE from 'three';

/**
 * 3D Spatial Movement Path Engine (v2 — Per-Segment Timing + Hold & Freeze Markers)
 *
 * Symbols matching user's diagram:
 * - ○ Start (hollow ring/torus)
 * - ● Node / Waypoint (solid sphere — default 1 middle node, right-click segment to add more)
 * - ▶ End (solid 3D arrowhead cone)
 * - ▮ Hold (solid dark bar — object pauses movement, action/animation continues)
 * - ▯ Freeze (hollow/light framed bar — movement AND all actions freeze)
 *
 * Interactions:
 * - Single-click any segment -> move entire path together
 * - Double-click any segment -> enter duration (seconds) for that segment
 * - Click any symbol -> move ONLY that symbol (nodes in 3D XYZ; hold/freeze along curve)
 * - Right-click any segment -> add Node ●, Hold ▮, or Freeze ▯ at that point
 * - Double-click Hold/Freeze marker -> enter pause/freeze duration (seconds)
 * - Line color matches owner object color automatically
 */

let markerUid = 1;
export function genMarkerId() {
  markerUid += 1;
  return `pm-${markerUid}`;
}

let pathUid = 1;
export function genPathId() {
  pathUid += 1;
  return `path-${pathUid}`;
}

export function createDefaultPathForPosition(pos = [0, 0, 0], color = '#ef4444', opts = {}) {
  const [x, y, z] = pos;
  const startTime = Number((opts.startTime ?? 0).toFixed(2));
  return {
    id: opts.id || genPathId(),
    name: opts.name || '路徑 1',
    enabled: true,
    smooth: true,
    startTime,
    easing: 'linear',
    followCurve: true,
    showArrow: true,
    color,
    // Default: Start ○ -> 1 middle Node ● -> End ▶ (3 points, 2 segments)
    points: [
      [Number(x.toFixed(2)), Number(y.toFixed(2)), Number(z.toFixed(2))],
      [Number((x + 1.4).toFixed(2)), Number(y.toFixed(2)), Number((z + 0.6).toFixed(2))],
      [Number((x + 2.8).toFixed(2)), Number(y.toFixed(2)), Number((z).toFixed(2))],
    ],
    segmentDurations: [2.0, 2.0],
    markers: [],
  };
}

/**
 * Normalize an owner's paths array (migrating legacy single `ownerMeta.path` seamlessly).
 */
export function ensureOwnerPaths(ownerMeta) {
  if (!ownerMeta) return [];
  if (!Array.isArray(ownerMeta.paths)) {
    ownerMeta.paths = [];
    if (ownerMeta.path && Array.isArray(ownerMeta.path.points) && ownerMeta.path.points.length >= 2) {
      const p = ownerMeta.path;
      if (!p.id) p.id = genPathId();
      if (!p.name) p.name = '路徑 1';
      normalizePathConfig(p);
      ownerMeta.paths.push(p);
    }
    ownerMeta.path = null;
  } else {
    ownerMeta.paths.forEach((p, idx) => {
      if (!p.id) p.id = genPathId();
      if (!p.name) p.name = `路徑 ${idx + 1}`;
      normalizePathConfig(p);
    });
  }
  return ownerMeta.paths;
}

/**
 * Ensure backward compatibility with any old path JSON that didn't have segmentDurations / markers.
 */
export function normalizePathConfig(pathCfg) {
  if (!pathCfg || !Array.isArray(pathCfg.points) || pathCfg.points.length < 2) return pathCfg;
  const segCount = pathCfg.points.length - 1;
  if (!Array.isArray(pathCfg.segmentDurations) || pathCfg.segmentDurations.length !== segCount) {
    const total = Math.max(0.4, (pathCfg.endTime ?? 4.0) - (pathCfg.startTime ?? 0.0));
    const perSeg = Number((total / segCount).toFixed(2));
    pathCfg.segmentDurations = Array.from({ length: segCount }, () => perSeg);
  }
  if (!Array.isArray(pathCfg.markers)) {
    pathCfg.markers = [];
  }
  // Clamp markers to valid segment indices
  pathCfg.markers = pathCfg.markers.filter(
    (m) => m && typeof m.segIndex === 'number' && m.segIndex >= 0 && m.segIndex < segCount
  );
  return pathCfg;
}

/**
 * Compute total duration of the path (sum of all segment durations + all hold/freeze marker durations).
 */
export function getPathTotalDuration(pathCfg) {
  normalizePathConfig(pathCfg);
  if (!pathCfg || !pathCfg.segmentDurations) return 0;
  const segSum = pathCfg.segmentDurations.reduce((acc, d) => acc + Math.max(0.05, Number(d) || 0.1), 0);
  const markerSum = (pathCfg.markers || []).reduce((acc, m) => acc + Math.max(0.05, Number(m.duration) || 0.1), 0);
  return Number((segSum + markerSum).toFixed(3));
}

const _segCurveCache = new WeakMap();

/**
 * Build per-segment 3D curves (each segment i goes smoothly from points[i] to points[i+1]).
 * Uses Catmull-Rom spline sampling when smooth=true, or exact LineCurve3 when smooth=false.
 * Cached per pathCfg (invalidated automatically whenever points or smooth flag change).
 */
export function buildSegmentCurves(pathCfg) {
  normalizePathConfig(pathCfg);
  if (!pathCfg || !pathCfg.points || pathCfg.points.length < 2) return [];

  let sig = pathCfg.smooth ? '1|' : '0|';
  for (let i = 0; i < pathCfg.points.length; i++) {
    const p = pathCfg.points[i];
    sig += `${p[0]},${p[1]},${p[2]};`;
  }
  const cached = _segCurveCache.get(pathCfg);
  if (cached && cached.sig === sig) {
    return cached.curves;
  }

  const vecs = pathCfg.points.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
  const segCount = vecs.length - 1;

  if (!pathCfg.smooth || vecs.length < 3) {
    const out = [];
    for (let i = 0; i < segCount; i++) {
      out.push(new THREE.LineCurve3(vecs[i], vecs[i + 1]));
    }
    _segCurveCache.set(pathCfg, { sig, curves: out });
    return out;
  }

  // Smooth Catmull-Rom: build a sub-curve per segment using exact Catmull-Rom interpolation between P[i] and P[i+1]
  // using neighboring control points P[i-1], P[i], P[i+1], P[i+2] so every control point is interpolated exactly!
  const out = [];
  const samplesPerSeg = 20;
  for (let i = 0; i < segCount; i++) {
    const p0 = vecs[Math.max(0, i - 1)];
    const p1 = vecs[i];
    const p2 = vecs[i + 1];
    const p3 = vecs[Math.min(vecs.length - 1, i + 2)];
    const subPts = [];
    for (let s = 0; s <= samplesPerSeg; s++) {
      const t = s / samplesPerSeg;
      const t2 = t * t;
      const t3 = t2 * t;
      // Standard centripetal-like Catmull-Rom basis (tension 0.5)
      const pt = new THREE.Vector3(
        0.5 * ((2 * p1.x) + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
        0.5 * ((2 * p1.y) + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
        0.5 * ((2 * p1.z) + (-p0.z + p2.z) * t + (2 * p0.z - 5 * p1.z + 4 * p2.z - p3.z) * t2 + (-p0.z + 3 * p1.z - 3 * p2.z + p3.z) * t3)
      );
      subPts.push(pt);
    }
    out.push(new THREE.CatmullRomCurve3(subPts, false));
  }
  _segCurveCache.set(pathCfg, { sig, curves: out });
  return out;
}

/**
 * Safe point & tangent sampling (guards against duplicate/overlapping control points causing NaN).
 */
function safeSampleCurve(curve, u) {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(u) ? u : 0));
  const pos = curve.getPointAt(clamped);
  const tan = curve.getTangentAt(clamped);
  if (!Number.isFinite(pos.x) || !Number.isFinite(pos.y) || !Number.isFinite(pos.z)) {
    pos.set(0, 0, 0);
  }
  if (!Number.isFinite(tan.x) || !Number.isFinite(tan.y) || !Number.isFinite(tan.z) || tan.lengthSq() < 1e-8) {
    tan.set(0, 0, 1);
  } else {
    tan.normalize();
  }
  return { position: pos, tangent: tan };
}

/**
 * Evaluate exact 3D position, tangent, and freeze/hold state at timeline `time`.
 * Returns:
 *   { position, tangent, frozen, frozenAnimTime, pausedMove, activeSegIndex }
 */
export function evaluatePathAtTime(pathCfg, time) {
  normalizePathConfig(pathCfg);
  if (!pathCfg || !pathCfg.enabled || !pathCfg.points || pathCfg.points.length < 2) return null;

  const segCurves = buildSegmentCurves(pathCfg);
  if (!segCurves.length) return null;

  const start = pathCfg.startTime ?? 0;
  if (time <= start) {
    const s = safeSampleCurve(segCurves[0], 0);
    return {
      position: s.position,
      tangent: s.tangent,
      frozen: false,
      frozenAnimTime: time,
      pausedMove: false,
      activeSegIndex: 0,
    };
  }

  let cursor = start;
  let accumulatedFreeze = 0;

  for (let i = 0; i < segCurves.length; i++) {
    const curve = segCurves[i];
    const segDur = Math.max(0.05, Number(pathCfg.segmentDurations[i]) || 1.0);
    const segMarkers = (pathCfg.markers || [])
      .filter((m) => m.segIndex === i)
      .sort((a, b) => a.tInSeg - b.tInSeg);

    let prevT = 0;
    for (const mk of segMarkers) {
      const mT = Math.max(prevT, Math.min(1, mk.tInSeg));
      const travelDur = (mT - prevT) * segDur;
      if (time < cursor + travelDur) {
        const localAlpha = travelDur > 1e-5 ? (time - cursor) / travelDur : 0;
        const u = Math.max(0, Math.min(1, prevT + (mT - prevT) * localAlpha));
        const s = safeSampleCurve(curve, u);
        return {
          position: s.position,
          tangent: s.tangent,
          frozen: false,
          frozenAnimTime: time - accumulatedFreeze,
          pausedMove: false,
          activeSegIndex: i,
        };
      }
      cursor += travelDur;

      const mkDur = Math.max(0.05, Number(mk.duration) || 0.5);
      if (time < cursor + mkDur) {
        const isFreeze = mk.type === 'freeze';
        const s = safeSampleCurve(curve, mT);
        return {
          position: s.position,
          tangent: s.tangent,
          frozen: isFreeze,
          frozenAnimTime: isFreeze ? cursor - accumulatedFreeze : time - accumulatedFreeze,
          pausedMove: true,
          activeSegIndex: i,
          markerStartTime: cursor,
          markerEndTime: cursor + mkDur,
        };
      }
      if (mk.type === 'freeze') {
        accumulatedFreeze += mkDur;
      }
      cursor += mkDur;
      prevT = mT;
    }

    const remDur = (1 - prevT) * segDur;
    if (time <= cursor + remDur) {
      const localAlpha = remDur > 1e-5 ? (time - cursor) / remDur : 1;
      const u = Math.max(0, Math.min(1, prevT + (1 - prevT) * localAlpha));
      const s = safeSampleCurve(curve, u);
      return {
        position: s.position,
        tangent: s.tangent,
        frozen: false,
        frozenAnimTime: time - accumulatedFreeze,
        pausedMove: false,
        activeSegIndex: i,
      };
    }
    cursor += remDur;
  }

  const lastCurve = segCurves[segCurves.length - 1];
  const s = safeSampleCurve(lastCurve, 1);
  return {
    position: s.position,
    tangent: s.tangent,
    frozen: false,
    frozenAnimTime: time - accumulatedFreeze,
    pausedMove: true,
    activeSegIndex: segCurves.length - 1,
  };
}

/**
 * Evaluate gap fallback between/after multiple paths when the user has NOT placed manual keyframes in the gap.
 * - 'hold' (default): stays steadily at the end of the previous path (perfect for walk-in -> complex action at table -> walk-out!)
 * - 'bridge': smoothly interpolates from previous path's end to next path's start
 * - 'free': returns null (leaves mesh untouched)
 */
export function evaluatePathsGapFallback(paths, time, gapMode = 'hold') {
  if (gapMode === 'free' || !Array.isArray(paths) || paths.length === 0) return null;
  const enabled = paths
    .filter((p) => p && p.enabled && p.points && p.points.length >= 2)
    .map((p) => {
      const start = p.startTime ?? 0;
      const dur = getPathTotalDuration(p);
      return { p, start, end: start + dur };
    })
    .sort((a, b) => a.start - b.start);

  if (!enabled.length) return null;

  let prev = null;
  let next = null;
  for (const item of enabled) {
    if (item.end <= time + 1e-4) prev = item;
    else if (!next && item.start >= time - 1e-4) next = item;
  }

  if (gapMode === 'bridge' && prev && next) {
    const pEnd = new THREE.Vector3(...prev.p.points[prev.p.points.length - 1]);
    const nStart = new THREE.Vector3(...next.p.points[0]);
    const span = Math.max(0.05, next.start - prev.end);
    const alpha = Math.max(0, Math.min(1, (time - prev.end) / span));
    const smoothA = alpha < 0.5 ? 2 * alpha * alpha : 1 - Math.pow(-2 * alpha + 2, 2) / 2;
    const pos = pEnd.clone().lerp(nStart, smoothA);
    const tan = nStart.clone().sub(pEnd);
    return {
      kind: 'bridge',
      boundaryStart: prev.end,
      boundaryEnd: next.start,
      position: pos,
      tangent: tan.lengthSq() > 1e-6 ? tan.normalize() : new THREE.Vector3(0, 0, 1),
      followCurve: prev.p.followCurve,
      yawOffsetDeg: prev.p.yawOffsetDeg || 0,
    };
  }

  // 'hold': stay steadily at the end of the most recently finished path (preserving final heading!)
  if (prev) {
    const endSample = evaluatePathAtTime(prev.p, prev.end);
    const endPt = prev.p.points[prev.p.points.length - 1];
    return {
      kind: 'after',
      boundaryTime: prev.end,
      position: endSample ? endSample.position : new THREE.Vector3(endPt[0], endPt[1], endPt[2]),
      tangent: endSample ? endSample.tangent : null,
      followCurve: Boolean(prev.p.followCurve),
      yawOffsetDeg: prev.p.yawOffsetDeg || 0,
    };
  }

  // Before the very first path starts: hold at first path's start point (preserving initial heading!)
  if (next) {
    const startSample = evaluatePathAtTime(next.p, next.start);
    const startPt = next.p.points[0];
    return {
      kind: 'before',
      boundaryTime: next.start,
      position: startSample ? startSample.position : new THREE.Vector3(startPt[0], startPt[1], startPt[2]),
      tangent: startSample ? startSample.tangent : null,
      followCurve: Boolean(next.p.followCurve),
      yawOffsetDeg: next.p.yawOffsetDeg || 0,
    };
  }
  return null;
}

/**
 * Evaluate multiple timed 3D paths for an object at timeline `time`.
 * CRITICAL RULE:
 * - Only applies when `time` is STRICTLY within an enabled path's [startTime, startTime + totalDuration].
 * - Outside all path intervals (gaps before, between, or after paths), returns `null` so the user
 *   can freely move / keyframe the object anywhere!
 */
export function evaluatePathsAtTime(paths, time) {
  if (!Array.isArray(paths) || paths.length === 0) return null;
  for (const p of paths) {
    if (!p || !p.enabled || !p.points || p.points.length < 2) continue;
    const start = p.startTime ?? 0;
    const dur = getPathTotalDuration(p);
    const end = start + dur;
    if (time >= start - 1e-4 && time <= end + 1e-4) {
      const res = evaluatePathAtTime(p, time);
      if (res) return { ...res, pathId: p.id, path: p };
    }
  }
  return null;
}

/**
 * Project a 3D world point onto a specific segment curve to find closest tInSeg (0..1).
 */
export function projectPointOntoSegment(pathCfg, segIndex, worldPt) {
  const segCurves = buildSegmentCurves(pathCfg);
  const curve = segCurves[segIndex];
  if (!curve) return 0.5;
  let bestT = 0.5;
  let bestDistSq = Infinity;
  const steps = 40;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const p = curve.getPointAt(t);
    const dSq = p.distanceToSquared(worldPt);
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestT = t;
    }
  }
  return Math.max(0.03, Math.min(0.97, Number(bestT.toFixed(3))));
}

/**
 * Create a crisp floating canvas sprite badge (e.g., "2.0s" or "停 1.0s" or "定 1.0s").
 */
function createDurationSprite(text, bgColor = 'rgba(15,23,42,0.88)', borderColor = '#ef4444') {
  const canvas = document.createElement('canvas');
  canvas.width = 160;
  canvas.height = 56;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // Pill background
  ctx.fillStyle = bgColor;
  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(6, 6, 148, 44, 10);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 24px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 80, 29);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(0.46, 0.16, 1);
  sprite.renderOrder = 950;
  sprite.raycast = () => {};
  return sprite;
}

/**
 * Build full 3D Path Visual Group with all 5 diagram symbols + clickable per-segment tubes + duration labels!
 */
export function buildPathVisualGroup(ownerType, ownerId, pathCfg, selectionState = null) {
  normalizePathConfig(pathCfg);
  const pathId = pathCfg.id || 'path-1';
  const group = new THREE.Group();
  group.name = `path_${ownerType}_${ownerId}_${pathId}`;
  const pointMeshes = [];
  const markerMeshes = new Map();
  const segmentMeshes = [];

  if (!pathCfg || !pathCfg.points || pathCfg.points.length < 2) {
    return { group, pointMeshes, markerMeshes, segmentMeshes };
  }

  const segCurves = buildSegmentCurves(pathCfg);
  const col = new THREE.Color(pathCfg.color || '#ef4444');
  const sel = selectionState || {};
  const isSamePath = !sel.pathId || sel.pathId === pathId;

  // 1. Per-segment clickable 3D Tubes + duration label sprites
  segCurves.forEach((curve, segIdx) => {
    const isSegSelected =
      sel.type === 'pathSegment' &&
      sel.ownerType === ownerType &&
      sel.id === ownerId &&
      isSamePath &&
      sel.segIndex === segIdx;

    const tubeGeo = new THREE.TubeGeometry(curve, 24, isSegSelected ? 0.032 : 0.022, 8, false);
    const tubeMat = new THREE.MeshBasicMaterial({
      color: isSegSelected ? '#ffffff' : col,
      transparent: true,
      opacity: pathCfg.enabled ? 0.92 : 0.35,
    });
    const tubeMesh = new THREE.Mesh(tubeGeo, tubeMat);
    tubeMesh.userData = {
      entityType: 'pathSegment',
      ownerType,
      entityId: ownerId,
      pathId,
      segIndex: segIdx,
      isPathArrowVisual: true,
    };
    group.add(tubeMesh);
    segmentMeshes.push(tubeMesh);

    // Segment duration badge at midpoint (Director view only)
    const midPt = curve.getPointAt(0.5);
    const durVal = Number(pathCfg.segmentDurations[segIdx] ?? 2.0);
    const badge = createDurationSprite(`${durVal.toFixed(1)}s`, 'rgba(15,23,42,0.85)', pathCfg.color || '#ef4444');
    badge.position.copy(midPt).add(new THREE.Vector3(0, 0.24, 0));
    badge.userData.isControlHandle = true;
    group.add(badge);
  });

  // 2. Symbols for Points:
  //    - Index 0: ○ Start (hollow ring/torus)
  //    - Middle indices: ● Solid Sphere
  //    - Last index: ▶ Solid 3D Arrowhead Cone pointing along end tangent!
  const lastIdx = pathCfg.points.length - 1;
  pathCfg.points.forEach((p, idx) => {
    const isSel =
      sel.type === 'pathPoint' &&
      sel.ownerType === ownerType &&
      sel.id === ownerId &&
      isSamePath &&
      sel.pointIndex === idx;

    let symbolMesh;
    if (idx === 0) {
      // ○ Hollow Start Ring (with invisible small hit core for effortless clicking)
      symbolMesh = new THREE.Group();
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.095, 0.024, 12, 24),
        new THREE.MeshBasicMaterial({ color: isSel ? '#ffffff' : col })
      );
      ring.rotation.x = Math.PI / 2;
      const core = new THREE.Mesh(
        new THREE.SphereGeometry(0.085, 10, 10),
        new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.12 })
      );
      symbolMesh.add(ring, core);
    } else if (idx === lastIdx) {
      // ▶ Solid End Arrowhead Cone pointing along final segment tangent + Total Duration Badge!
      const coneGeo = new THREE.ConeGeometry(0.11, 0.28, 14);
      coneGeo.rotateX(Math.PI / 2);
      symbolMesh = new THREE.Mesh(
        coneGeo,
        new THREE.MeshBasicMaterial({ color: isSel ? '#ffffff' : col })
      );
      const lastCurve = segCurves[segCurves.length - 1];
      const endTan = lastCurve.getTangentAt(1).normalize();
      symbolMesh.position.set(p[0], p[1], p[2]);
      symbolMesh.lookAt(p[0] + endTan.x, p[1] + endTan.y, p[2] + endTan.z);

      const totalDur = getPathTotalDuration(pathCfg);
      const totalBadge = createDurationSprite(`總 ${totalDur.toFixed(1)}s`, 'rgba(15,23,42,0.92)', '#facc15');
      totalBadge.scale.set(0.56, 0.2, 1);
      totalBadge.position.set(p[0], p[1] + 0.34, p[2]);
      totalBadge.userData.isControlHandle = true;
      group.add(totalBadge);
    } else {
      // ● Solid Middle Node Sphere
      symbolMesh = new THREE.Mesh(
        new THREE.SphereGeometry(0.082, 16, 16),
        new THREE.MeshBasicMaterial({ color: isSel ? '#ffffff' : col })
      );
    }

    symbolMesh.position.set(p[0], p[1], p[2]);
    const markUserData = (node) => {
      node.userData = {
        ...node.userData,
        entityType: 'pathPoint',
        ownerType,
        entityId: ownerId,
        pathId,
        pointIndex: idx,
        isPathArrowVisual: idx === lastIdx,
        isControlHandle: idx !== lastIdx,
      };
    };
    markUserData(symbolMesh);
    symbolMesh.traverse((c) => markUserData(c));
    group.add(symbolMesh);
    pointMeshes.push(symbolMesh);
  });

  // 3. Hold ▮ & Freeze ▯ Markers along segments
  for (const mk of pathCfg.markers || []) {
    const curve = segCurves[mk.segIndex];
    if (!curve) continue;
    const u = Math.max(0.02, Math.min(0.98, mk.tInSeg));
    const pt = curve.getPointAt(u);
    const tan = curve.getTangentAt(u).normalize();

    const isSel =
      sel.type === 'pathMarker' &&
      sel.ownerType === ownerType &&
      sel.id === ownerId &&
      isSamePath &&
      sel.markerId === mk.id;

    const mkGroup = new THREE.Group();
    mkGroup.position.copy(pt);
    mkGroup.lookAt(pt.clone().add(tan));

    if (mk.type === 'hold') {
      // ▮ Solid dark bar (object stops, action continues)
      const bar = new THREE.Mesh(
        new THREE.BoxGeometry(0.24, 0.24, 0.065),
        new THREE.MeshBasicMaterial({ color: isSel ? '#facc15' : '#0f172a' })
      );
      const border = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.BoxGeometry(0.25, 0.25, 0.07)),
        new THREE.LineBasicMaterial({ color: isSel ? '#ffffff' : col })
      );
      border.raycast = () => {};
      mkGroup.add(bar, border);
    } else {
      // ▯ Hollow / light framed bar (everything freezes)
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(0.24, 0.24, 0.065),
        new THREE.MeshBasicMaterial({ color: isSel ? '#facc15' : '#e2e8f0', transparent: true, opacity: 0.9 })
      );
      const border = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.BoxGeometry(0.25, 0.25, 0.07)),
        new THREE.LineBasicMaterial({ color: '#0f172a' })
      );
      border.raycast = () => {};
      mkGroup.add(box, border);
    }

    const labelText = `${mk.type === 'hold' ? '停' : '定'} ${Number(mk.duration || 1).toFixed(1)}s`;
    const sprite = createDurationSprite(
      labelText,
      mk.type === 'hold' ? 'rgba(15,23,42,0.92)' : 'rgba(226,232,240,0.95)',
      mk.type === 'hold' ? '#f59e0b' : '#38bdf8'
    );
    if (mk.type === 'freeze') {
      // Dark text on light freeze pill for contrast
      const c = document.createElement('canvas');
      c.width = 160;
      c.height = 56;
      const ctx = c.getContext('2d');
      ctx.fillStyle = 'rgba(241,245,249,0.95)';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.roundRect(6, 6, 148, 44, 10);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 24px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(labelText, 80, 29);
      sprite.material.map.dispose();
      sprite.material.map = new THREE.CanvasTexture(c);
      sprite.material.map.colorSpace = THREE.SRGBColorSpace;
      sprite.material.needsUpdate = true;
    }
    sprite.position.set(0, 0.28, 0);
    mkGroup.add(sprite);

    const tagMk = (node) => {
      node.userData = {
        ...node.userData,
        entityType: 'pathMarker',
        ownerType,
        entityId: ownerId,
        pathId,
        markerId: mk.id,
        segIndex: mk.segIndex,
        isControlHandle: true,
      };
    };
    tagMk(mkGroup);
    mkGroup.traverse((c) => {
      if (c !== sprite) tagMk(c);
    });

    group.add(mkGroup);
    markerMeshes.set(mk.id, mkGroup);
  }

  return { group, pointMeshes, markerMeshes, segmentMeshes };
}

/**
 * Translate a 3D path's start->end displacement into camera-relative movement prompt phrases.
 */
export function describePathForPrompt(objName, pathCfg, camPosArr, camTargetArr, motionType = 'none') {
  if (!pathCfg || !pathCfg.enabled || !pathCfg.points || pathCfg.points.length < 2) return null;
  const p0 = new THREE.Vector3(...pathCfg.points[0]);
  const p1 = new THREE.Vector3(...pathCfg.points[pathCfg.points.length - 1]);
  const delta = p1.clone().sub(p0);
  const dist = delta.length();
  if (dist < 0.15) return null;

  const camPos = new THREE.Vector3(...camPosArr);
  const camTarget = new THREE.Vector3(...camTargetArr);
  const forward = camTarget.clone().sub(camPos).normalize();
  const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();
  const up = new THREE.Vector3(0, 1, 0);

  const dir = delta.clone().normalize();
  const dRight = dir.dot(right);
  const dFwd = dir.dot(forward);
  const dUp = dir.dot(up);

  const totalDur = Math.max(0.1, getPathTotalDuration(pathCfg));
  const speed = dist / totalDur;
  const paceEn = motionType === 'run' || speed > 2.2 ? 'briskly' : speed < 0.7 ? 'slowly' : 'steadily';
  const paceZh = motionType === 'run' || speed > 2.2 ? '快速' : speed < 0.7 ? '緩慢' : '平穩';
  const verbEn = motionType === 'run' ? 'running' : motionType === 'walk' ? 'walking' : 'moving';
  const verbZh = motionType === 'run' ? '奔跑' : motionType === 'walk' ? '行走' : '移動';

  let dirEn = 'across the frame';
  let dirZh = '在畫面中移動';
  if (Math.abs(dUp) > 0.6) {
    dirEn = dUp > 0 ? 'ascending upward through the frame' : 'descending downward through the frame';
    dirZh = dUp > 0 ? '向上方空間移動' : '向下方空間移動';
  } else if (Math.abs(dFwd) > Math.abs(dRight) * 1.25) {
    dirEn = dFwd < 0 ? 'toward the camera' : 'away from the camera into the depth';
    dirZh = dFwd < 0 ? '朝鏡頭方向前進' : '遠離鏡頭向畫面深處前進';
  } else if (dRight > 0.25) {
    dirEn = dFwd < -0.25 ? 'diagonally from back-left toward front-right' : 'from left to right across the frame';
    dirZh = dFwd < -0.25 ? '從畫面左後方斜向右前方移動' : '從畫面左側向右側移動';
  } else if (dRight < -0.25) {
    dirEn = dFwd < -0.25 ? 'diagonally from back-right toward front-left' : 'from right to left across the frame';
    dirZh = dFwd < -0.25 ? '從畫面右後方斜向左前方移動' : '從畫面右側向左側移動';
  }

  return {
    en: `${objName} ${verbEn} ${paceEn} ${dirEn}`,
    zh: `${objName}${paceZh}${verbZh}（${dirZh}）`,
  };
}
