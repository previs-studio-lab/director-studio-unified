import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  store,
  ASPECT_PRESETS,
  LIGHT_PRESETS,
  CAMERA_COLORS,
  genId,
  syncUidCounter,
  nextMannequinColor,
  resetMannequinColorCursor,
} from './state.js';
import { createMannequin, MANNEQUIN_REF_HEIGHT } from './mannequin.js';
import { createPropMesh, createImagePlaneMesh, createStudioStage, createHeightRulerHelper, PROP_CATALOG, SILHOUETTE_PROP_CATALOG } from './props.js';
import { getCameraIdAtTime, sampleTargetKeyframes, evaluateCameraPose, addKeyframeForObject } from './timeline.js';
import { DepthOfFieldPass } from './dofPass.js';
import {
  createDefaultPathForPosition,
  evaluatePathsAtTime,
  evaluatePathsGapFallback,
  buildPathVisualGroup,
  normalizePathConfig,
  ensureOwnerPaths,
  getPathTotalDuration,
  projectPointOntoSegment,
  genMarkerId,
} from './pathEngine.js';
import {
  evaluateProceduralPose,
  ensureMotionClips,
  findActiveMotionClip,
  CINEMATIC_PAIR_PRESETS,
  createDefaultMotion,
} from './proceduralActions.js';
import { loadImagePlaneFromDataUrl, loadGLBFromUrl, loadVRMFromUrl } from './loaders.js';
import { buildCodeModelGroup, sanitizeModelCode } from './codeModeler.js';
import { applyDynamicActionToMannequin, applyGroupActionToSelection } from './customLibrary.js';
import {
  VFX_CATALOG,
  createGifPlaneMesh,
  updateGifPlaneAtTime,
  decodeGifFromDataUrl,
  createVfxMesh,
  updateVfxAtTime,
} from './vfxEngine.js';

const DEG = Math.PI / 180;

/**
 * Custom Linear Depth ShaderMaterial (White = Near, Black = Far) for AI Depth ControlNet export.
 */
function createLinearDepthMaterial(near = 0.8, far = 10.0) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uNear: { value: near },
      uFar: { value: far },
    },
    vertexShader: `
      varying float vViewDepth;
      void main() {
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        vViewDepth = -mvPosition.z;
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      uniform float uNear;
      uniform float uFar;
      varying float vViewDepth;
      void main() {
        float norm = clamp((vViewDepth - uNear) / max(0.001, (uFar - uNear)), 0.0, 1.0);
        float d = 1.0 - norm;
        gl_FragColor = vec4(vec3(d), 1.0);
      }
    `,
  });
}

/**
 * Build a 3D visual proxy mesh for a virtual studio camera (visible in Director View).
 */
function createCameraHelperMesh(colorHex) {
  const group = new THREE.Group();
  const color = new THREE.Color(colorHex);

  const bodyMat = new THREE.MeshStandardMaterial({
    color: '#1e293b',
    roughness: 0.35,
    metalness: 0.65,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: 0.9,
    roughness: 0.2,
  });

  // Camera body
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.18, 0.32), bodyMat);
  group.add(body);

  // Lens hood pointing toward +Z (Object3D.lookAt faces +Z toward target)
  const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.055, 0.14, 20), bodyMat);
  lens.rotation.x = Math.PI / 2;
  lens.position.z = 0.22;
  group.add(lens);

  // Tally light bar on top
  const tally = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.035, 0.06), accentMat);
  tally.position.set(0, 0.115, 0.06);
  group.add(tally);

  // Frustum wireframe pyramid pointing +Z toward target
  const fz = 0.85;
  const fw = 0.45;
  const fh = 0.26;
  const pts = [
    new THREE.Vector3(0, 0, 0.26), new THREE.Vector3(-fw, fh, fz),
    new THREE.Vector3(0, 0, 0.26), new THREE.Vector3(fw, fh, fz),
    new THREE.Vector3(0, 0, 0.26), new THREE.Vector3(-fw, -fh, fz),
    new THREE.Vector3(0, 0, 0.26), new THREE.Vector3(fw, -fh, fz),
    new THREE.Vector3(-fw, fh, fz), new THREE.Vector3(fw, fh, fz),
    new THREE.Vector3(fw, fh, fz), new THREE.Vector3(fw, -fh, fz),
    new THREE.Vector3(fw, -fh, fz), new THREE.Vector3(-fw, -fh, fz),
    new THREE.Vector3(-fw, -fh, fz), new THREE.Vector3(-fw, fh, fz),
  ];
  const frustumGeo = new THREE.BufferGeometry().setFromPoints(pts);
  const frustumLines = new THREE.LineSegments(
    frustumGeo,
    new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.72 })
  );
  // Disable raycasting on wireframe lines so they NEVER steal clicks from scene objects!
  frustumLines.raycast = () => {};
  group.add(frustumLines);

  group.userData.accentMat = accentMat;
  return group;
}

/**
 * Build a 3D visual proxy for a studio directional light.
 */
function createLightHelperMesh(colorHex) {
  const group = new THREE.Group();
  const col = new THREE.Color(colorHex);
  const bulbMat = new THREE.MeshBasicMaterial({ color: col });
  const housingMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.4, metalness: 0.6 });

  // Cone apex at -Z (back), open lamp mouth & bulb facing +Z (Object3D.lookAt target)
  const housing = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.24, 16), housingMat);
  housing.rotation.x = -Math.PI / 2;
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.09, 16, 16), bulbMat);
  bulb.position.z = 0.08;

  // Direction ray pointing +Z toward subject
  const rayGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, 0, 0.14),
    new THREE.Vector3(0, 0, 0.85),
  ]);
  const rayMat = new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: 0.65 });
  const ray = new THREE.Line(rayGeo, rayMat);
  // Disable raycasting on light direction ray line so it never blocks clicking objects
  ray.raycast = () => {};

  group.add(housing, bulb, ray);
  group.userData.bulbMat = bulbMat;
  group.userData.rayMat = rayMat;
  return group;
}

export class SceneEngine {
  constructor(canvas, viewportWrap) {
    this.canvas = canvas;
    this.viewportWrap = viewportWrap;

    this._laptopMode = (() => {
      try {
        return localStorage.getItem('directorStudio.laptopMode') === '1';
      } catch {
        return false;
      }
    })();
    this._pausedByModal = false;
    this._activeUntilMs = performance.now() + 2000;
    this._lastIdleRenderMs = 0;
    this._idleSkipCount = 0;
    this._mergedGeomBank = new Map();

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(this._laptopMode ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();

    // Default studio environment IBL
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envScene = new RoomEnvironment();
    this.defaultEnvRT = pmrem.fromScene(envScene, 0.04);
    envScene.dispose();
    pmrem.dispose();
    this.scene.environment = this.defaultEnvRT.texture;
    this.scene.environmentIntensity = store.state.envIntensity;

    // Scratch vectors to avoid per-frame GC allocations
    this._scratchPos = new THREE.Vector3();
    this._scratchTarget = new THREE.Vector3();
    this._scratchWorldPos = new THREE.Vector3();
    this._scratchLocalTan = new THREE.Vector3();
    this._scratchParentQuat = new THREE.Quaternion();

    // Free Director Camera
    this.directorCamera = new THREE.PerspectiveCamera(45, 16 / 9, 0.05, 120);
    this.directorCamera.position.set(4.4, 2.8, 5.2);

    // Program Camera (what gets rendered as final PGM / PNG / MP4)
    this.programCamera = new THREE.PerspectiveCamera(38, 16 / 9, 0.05, 120);
    // Reusable camera for up to 3 extra multi-cam PiP preview monitors
    this.extraPipCamera = new THREE.PerspectiveCamera(38, 16 / 9, 0.05, 120);
    this._smoothedPos = new THREE.Vector3(0.35, 1.55, 4.35);
    this._smoothedTarget = new THREE.Vector3(0, 1.05, 0);
    this._smoothedFov = 38;
    this._smoothedRoll = 0;
    this._lastProgramCamId = null;
    this._dirtyCameraIds = new Set();

    store.on('timeline:changed', () => {
      this._dirtyCameraIds.clear();
      this.markDirty(900);
      this.commitHistory();
    });
    for (const ev of [
      'objects:changed',
      'cameras:changed',
      'lights:changed',
      'backdrop:changed',
      'timeline:time',
      'timeline:playstate',
      'selection:changed',
      'stageScale:changed',
      'project:loaded',
    ]) {
      store.on(ev, () => this.markDirty(900));
    }

    // OrbitControls for Director Camera
    this.orbit = new OrbitControls(this.directorCamera, canvas);
    this.orbit.enableDamping = true;
    this.orbit.dampingFactor = 0.07;
    this.orbit.target.set(0, 1.05, 0);
    this.orbit.maxDistance = 35;
    this.orbit.minDistance = 0.5;
    this.orbit.update();
    this.orbit.addEventListener('change', () => this.markDirty(500));

    // Wake idle renderer on user interaction
    canvas.addEventListener('pointerdown', () => this.markDirty(900), { passive: true });
    canvas.addEventListener('pointermove', (e) => {
      if (e.buttons > 0 || this._ikDirectDrag) this.markDirty(600);
    }, { passive: true });
    canvas.addEventListener('wheel', () => this.markDirty(700), { passive: true });
    window.addEventListener('keydown', () => this.markDirty(700), { passive: true });
    window.addEventListener('resize', () => this.markDirty(700), { passive: true });

    // TransformControls for manipulating selected objects, cameras, lights, and joints
    this.transform = new TransformControls(this.directorCamera, canvas);
    this.transform.addEventListener('change', () => this.markDirty(500));
    this.transform.setSize(0.75);
    this.transformHelper = this.transform.getHelper();
    this.scene.add(this.transformHelper);
    this._initGizmoAxisMaterials();
    this.applyCoordSystemGizmo();

    this.transform.addEventListener('dragging-changed', (e) => {
      this.orbit.enabled = !e.value;
      if (!e.value) {
        this._syncFromTransformedTarget();
        // Snap IK proxy back to actual reachable end-effector position after drag ends
        const sel = store.state.selection;
        if (sel.type === 'ik' && sel.id && sel.jointName) {
          const rt = store.runtime.objects.get(sel.id);
          if (rt?.mannequin) {
            rt.mannequin.getEndEffectorWorldPos(sel.jointName, this.ikProxy.position);
          }
        } else if (sel.type === 'pivot' && sel.id) {
          this.setOriginToWorldPoint(sel.id, this.pivotProxy.position, { commit: false });
          this.selectEntity('pivot', sel.id, null, { silent: true });
        } else if (sel.type === 'pathMarker' && sel.id && sel.markerId) {
          this.selectEntity('pathMarker', sel.id, null, {
            ownerType: sel.ownerType || 'object',
            pathId: sel.pathId,
            markerId: sel.markerId,
            segIndex: sel.segIndex,
          });
        } else if (sel.type === 'pathSegment' && sel.id) {
          this.selectEntity('pathSegment', sel.id, null, {
            ownerType: sel.ownerType || 'object',
            pathId: sel.pathId,
            segIndex: sel.segIndex,
          });
        }
        store.emit('transform:end');
        this.commitHistory();
      }
    });
    this.transform.addEventListener('objectChange', () => {
      this._syncFromTransformedTarget();
    });

    // Studio stage (floor + rings + grid) + 1.70m height reference ruler
    this.stage = createStudioStage();
    this.scene.add(this.stage.group);

    // Optional corner studio walls for shadow & light-falloff preview (Prompt Mode)
    this.studioWalls = new THREE.Group();
    this.studioWalls.name = '__studio_walls__';
    const wallMat = new THREE.MeshStandardMaterial({
      color: '#5a606c',
      roughness: 0.94,
      metalness: 0.0,
    });
    const backWall = new THREE.Mesh(new THREE.PlaneGeometry(18, 9), wallMat);
    backWall.position.set(0, 4.5, -4.6);
    backWall.receiveShadow = true;
    const leftWall = new THREE.Mesh(new THREE.PlaneGeometry(18, 9), wallMat);
    leftWall.rotation.y = Math.PI / 2;
    leftWall.position.set(-5.2, 4.5, 0);
    leftWall.receiveShadow = true;
    this.studioWalls.add(backWall, leftWall);
    this.studioWalls.visible = Boolean(store.state.overlays.studioWalls);
    this.scene.add(this.studioWalls);

    this.scaleRuler = createHeightRulerHelper(MANNEQUIN_REF_HEIGHT);
    this.scene.add(this.scaleRuler);

    // Director-only IK drag proxy & Path whole-drag proxy
    this.ikProxy = new THREE.Object3D();
    this.ikProxy.name = '__ik_proxy__';
    this.scene.add(this.ikProxy);

    // Director-only Pivot Edit proxy (amber glowing sphere)
    this.pivotProxy = new THREE.Mesh(
      new THREE.SphereGeometry(0.085, 16, 16),
      new THREE.MeshBasicMaterial({ color: 0xfacc15, depthTest: false, transparent: true, opacity: 0.92 })
    );
    this.pivotProxy.name = '__pivot_proxy__';
    this.pivotProxy.renderOrder = 999;
    this.pivotProxy.visible = false;
    this.scene.add(this.pivotProxy);

    this.pathDragProxy = new THREE.Object3D();
    this.pathDragProxy.name = '__path_drag_proxy__';
    this._pathDragStartPos = new THREE.Vector3();
    this._pathDragOrigPoints = null;
    this.scene.add(this.pathDragProxy);

    this.ikHandlesGroup = new THREE.Group();
    this.ikHandlesGroup.name = '__ik_handles__';
    this.ikHandlesGroup.visible = false;
    this.scene.add(this.ikHandlesGroup);
    this._ikHandleMeshes = {};
    this._initIKHandles();

    // Groups for scene entities, 3D paths, and director-only helpers
    this.objectsGroup = new THREE.Group();
    this.objectsGroup.name = '__objects__';
    this.pathsGroup = new THREE.Group();
    this.pathsGroup.name = '__paths__';
    this.helpersGroup = new THREE.Group();
    this.helpersGroup.name = '__helpers__';
    this.scene.add(this.objectsGroup, this.pathsGroup, this.helpersGroup);

    // Main-scene Onion Skin (previous keyframe semi-transparent ghost for selected mannequin)
    this.onionSkinEnabled = false;
    this._onionGhost = null;
    this._onionGhostMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 0.3,
      transparent: true,
      opacity: 0.34,
      roughness: 0.5,
      depthWrite: false,
    });

    // Asset cache for imported GLB/VRM/Images so Undo/Redo can restore them
    this._assetBank = new Map();
    this.history = null;
    this.dofPass = new DepthOfFieldPass();

    // Override materials for render passes
    this.passMaterials = {
      clay: new THREE.MeshStandardMaterial({ color: '#d8dde6', roughness: 0.8, metalness: 0.03 }),
      depth: createLinearDepthMaterial(store.state.depthRange.near, store.state.depthRange.far),
      normal: new THREE.MeshNormalMaterial(),
      wireframe: new THREE.MeshBasicMaterial({ color: '#38bdf8', wireframe: true }),
    };

    // Lights
    this.ambientLight = new THREE.HemisphereLight('#b7c7e8', '#1e2433', store.state.ambientLight.intensity);
    this.scene.add(this.ambientLight);
    this._rebuildLights();

    // Cameras visual proxies
    this._rebuildCameraHelpers();

    // Default Hero Scene: Pedestal + Posable Mannequin + Neon Ring accent
    this._populateDefaultScene();

    // Apply initial backdrop
    this.applyBackdrop();

    // Raycaster for 3D viewport click selection
    this.raycaster = new THREE.Raycaster();
    this.raycaster.params.Line.threshold = 0.08;
    this._pointerDownPos = { x: 0, y: 0 };
    this.brush = {
      enabled: false,
      color: '#ef4444',
      radius: 0.015,
      fromCurrentTime: true,
      drawing: false,
      points: [],
      targetObjId: null,
      previewLine: null,
    };
    this._bindViewportSelection();

    // PiP screen rect (CSS px relative to viewportWrap)
    this.pipRect = null;
    this.onLiveFrameCallback = null;

    // Resize handling
    this.resize();
    this._resizeObserver = new ResizeObserver(() => this.resize());
    this._resizeObserver.observe(viewportWrap);

    // Animation loop
    this._clock = new THREE.Clock();
    this._rafId = null;
    this._isExporting = false;
    this.startLoop();
  }

  _populateDefaultScene() {
    // Default clean startup: ONLY 1 Mannequin (auto rainbow color #1 = Red) + 1 Camera (CAM1)
    const manId = this.addMannequin({ position: [0, 0, 0] });
    this.selectEntity('object', manId);
  }

  // ---------- History Integration ----------

  setHistory(historyManager) {
    this.history = historyManager;
  }

  commitHistory() {
    if (this.history) this.history.commit();
  }

  commitHistoryDebounced(delayMs = 260) {
    if (this.history) this.history.commitDebounced(delayMs);
  }

  // ---------- Scene Object CRUD, Grouping & Duplication ----------

  _getParentThreeNode(parentId, parentBone = null) {
    if (parentId) {
      const parentRt = store.runtime.objects.get(parentId);
      if (parentRt) {
        if (parentBone && parentRt.mannequin?.joints?.[parentBone]) {
          return parentRt.mannequin.joints[parentBone];
        }
        if (parentRt.mesh) return parentRt.mesh;
      }
    }
    return this.objectsGroup;
  }

  _isLockedInTree(objId) {
    let curr = store.state.objects.find((o) => o.id === objId);
    let guard = 0;
    while (curr && guard < 32) {
      if (curr.locked) return true;
      curr = curr.parentId ? store.state.objects.find((o) => o.id === curr.parentId) : null;
      guard += 1;
    }
    return false;
  }

  _collectDescendantIds(id, out = new Set()) {
    if (out.has(id)) return out;
    out.add(id);
    for (const child of store.state.objects) {
      if (child.parentId === id) {
        this._collectDescendantIds(child.id, out);
      }
    }
    return out;
  }

  _isDescendantOf(candidateId, ancestorId) {
    let curr = store.state.objects.find((o) => o.id === candidateId);
    while (curr && curr.parentId) {
      if (curr.parentId === ancestorId) return true;
      curr = store.state.objects.find((o) => o.id === curr.parentId);
    }
    return false;
  }

  _filterTopLevelIds(ids) {
    const valid = [...new Set(ids)].filter((id) => store.state.objects.some((o) => o.id === id));
    return valid.filter((id) => !valid.some((other) => other !== id && this._isDescendantOf(id, other)));
  }

  findFreeSpawnPosition(preferred = [0, 0, 0], minSpacing = 0.95) {
    const px = Number(preferred?.[0]) || 0;
    const py = Number(preferred?.[1]) || 0;
    const pz = Number(preferred?.[2]) || 0;
    const occupied = [];
    for (const o of store.state.objects) {
      if (o.parentId || o.type === 'group' || o.type === 'stroke') continue;
      if (o.type === 'prop' && o.propKey === 'empty') continue;
      const rt = store.runtime.objects.get(o.id);
      if (!rt?.mesh) continue;
      occupied.push([rt.mesh.position.x, rt.mesh.position.z]);
    }
    const minSq = minSpacing * minSpacing;
    const isFree = (x, z) =>
      occupied.every(([ox, oz]) => {
        const dx = x - ox;
        const dz = z - oz;
        return dx * dx + dz * dz >= minSq;
      });
    if (isFree(px, pz)) return [Number(px.toFixed(2)), py, Number(pz.toFixed(2))];
    const step = Math.max(0.95, minSpacing);
    for (let ring = 1; ring <= 8; ring++) {
      const candidates = [
        [px + ring * step, pz],
        [px - ring * step, pz],
        [px, pz + ring * step],
        [px, pz - ring * step],
        [px + ring * step, pz + ring * step],
        [px - ring * step, pz + ring * step],
        [px + ring * step, pz - ring * step],
        [px - ring * step, pz - ring * step],
      ];
      for (const [cx, cz] of candidates) {
        if (isFree(cx, cz)) {
          return [Number(cx.toFixed(2)), py, Number(cz.toFixed(2))];
        }
      }
    }
    return [Number((px + occupied.length * step).toFixed(2)), py, Number(pz.toFixed(2))];
  }

  addMannequin(opts = {}) {
    const id = opts.id || genId('obj');
    syncUidCounter(id);
    const autoCol = opts.color ? null : nextMannequinColor();
    const color = opts.color || autoCol.hex;
    const withFingers = Boolean(opts.withFingers);
    const controller = createMannequin(color, { withFingers });
    const mesh = controller.root;
    const spawnPos = opts.position || (!opts.silent && !opts.parentId ? this.findFreeSpawnPosition([0, 0, 0], 0.95) : null);
    if (spawnPos) mesh.position.set(...spawnPos);
    if (opts.rotation) mesh.rotation.set(...opts.rotation);
    if (opts.scale) mesh.scale.set(...opts.scale);
    const visible = opts.visible !== undefined ? Boolean(opts.visible) : true;
    mesh.visible = visible;
    mesh.userData.entityType = 'object';
    mesh.userData.entityId = id;
    mesh.traverse((c) => {
      c.userData.ownerObjectId = id;
    });

    const primaryMat = mesh.userData.primaryMaterial;
    const roughness = opts.roughness ?? 0.38;
    const metalness = opts.metalness ?? 0.14;
    if (primaryMat) {
      primaryMat.roughness = roughness;
      primaryMat.metalness = metalness;
    }

    this._getParentThreeNode(opts.parentId, opts.parentBone).add(mesh);
    const manCount = store.state.objects.filter((o) => o.type === 'mannequin').length + 1;
    const suffix = withFingers ? ' [五指]' : '';
    const meta = {
      id,
      parentId: opts.parentId || null,
      parentBone: opts.parentBone || null,
      name: opts.name || `人偶 ${manCount}${autoCol ? ` (${autoCol.name})` : ''}${suffix}`,
      type: 'mannequin',
      withFingers,
      visible,
      color,
      roughness,
      metalness,
      pose: opts.pose || 'stand',
      motion: opts.motion ? structuredClone(opts.motion) : null,
      path: opts.path ? structuredClone(opts.path) : null,
    };
    store.state.objects.push(meta);
    store.runtime.objects.set(id, { mesh, mannequin: controller });
    if (opts.pose && opts.pose !== 'stand') {
      controller.applyPose(opts.pose);
    }
    if (meta.path) this.rebuildAllPaths();
    if (!opts.silent) {
      store.emit('objects:changed');
      this.commitHistory();
    }
    return id;
  }

  addImagePlane(fileName, imgRes, opts = {}) {
    const id = opts.id || genId('obj');
    syncUidCounter(id);
    const mesh = createImagePlaneMesh(imgRes.texture, imgRes.width, imgRes.height, opts.targetHeight || 1.7);
    if (opts.position) mesh.position.set(...opts.position);
    if (opts.rotation) mesh.rotation.set(...opts.rotation);
    if (opts.scale) mesh.scale.set(...opts.scale);
    const visible = opts.visible !== undefined ? Boolean(opts.visible) : true;
    mesh.visible = visible;
    mesh.userData.entityType = 'object';
    mesh.userData.entityId = id;
    mesh.traverse((c) => {
      c.userData.ownerObjectId = id;
    });

    this._getParentThreeNode(opts.parentId, opts.parentBone).add(mesh);
    const cleanName = (fileName || '圖片立牌').replace(/\.(png|jpe?g|webp)$/i, '');
    const meta = {
      id,
      parentId: opts.parentId || null,
      parentBone: opts.parentBone || null,
      name: opts.name || `🖼️ ${cleanName}`,
      type: 'image',
      visible,
      color: opts.color || '#38bdf8',
      imageWidth: imgRes.width,
      imageHeight: imgRes.height,
      imageDataUrl: imgRes.dataUrl || null,
      path: opts.path ? structuredClone(opts.path) : null,
    };
    const rt = { mesh, texture: imgRes.texture, imageDataUrl: imgRes.dataUrl };
    store.state.objects.push(meta);
    store.runtime.objects.set(id, rt);
    this._assetBank.set(id, rt);
    if (meta.path) this.rebuildAllPaths();
    if (!opts.silent) {
      store.emit('objects:changed');
      this.selectEntity('object', id);
      this.commitHistory();
    }
    return id;
  }

  /**
   * v2.0: Add a timeline-synchronized transparent animated .GIF plane (auto-shows for GIF duration, optional billboard!).
   */
  addGifPlane(fileName, gifRes, opts = {}) {
    const id = opts.id || genId('obj');
    syncUidCounter(id);
    const { mesh, gifController } = createGifPlaneMesh(gifRes, opts.targetHeight || 1.6);
    if (opts.position) mesh.position.set(...opts.position);
    if (opts.rotation) mesh.rotation.set(...opts.rotation);
    if (opts.scale) mesh.scale.set(...opts.scale);
    const visible = opts.visible !== undefined ? Boolean(opts.visible) : true;
    mesh.visible = visible;
    mesh.userData.entityType = 'object';
    mesh.userData.entityId = id;
    mesh.traverse((c) => {
      c.userData.ownerObjectId = id;
    });

    this._getParentThreeNode(opts.parentId, opts.parentBone).add(mesh);
    const cleanName = (fileName || 'GIF 特效').replace(/\.gif$/i, '');
    const curT = Number((store.state.timeline.currentTime || 0).toFixed(2));
    const totalDur = Number((gifRes.totalDurationSec || 2.0).toFixed(2));
    const meta = {
      id,
      parentId: opts.parentId || null,
      parentBone: opts.parentId ? (opts.parentBone || null) : null,
      name: opts.name || `🎞️ ${cleanName}`,
      type: 'gif',
      visible,
      color: opts.color || '#38bdf8',
      gifWidth: gifRes.width,
      gifHeight: gifRes.height,
      gifTotalDuration: totalDur,
      gifStartTime: opts.gifStartTime !== undefined ? Number(opts.gifStartTime) : curT,
      gifDuration: opts.gifDuration !== undefined ? Number(opts.gifDuration) : totalDur,
      gifSpeed: opts.gifSpeed !== undefined ? Number(opts.gifSpeed) : 1.0,
      gifLoop: Boolean(opts.gifLoop),
      billboard: opts.billboard !== undefined ? Boolean(opts.billboard) : true,
      gifDataUrl: gifRes.dataUrl || null,
      paths: [],
      opacityClips: [],
      locked: Boolean(opts.locked),
    };
    const rt = { mesh, gifController, gifDataUrl: gifRes.dataUrl };
    store.state.objects.push(meta);
    store.runtime.objects.set(id, rt);
    this._assetBank.set(id, rt);
    updateGifPlaneAtTime(rt, meta, store.state.timeline.currentTime || 0);
    if (!opts.silent) {
      store.emit('objects:changed');
      this.selectEntity('object', id);
      this.commitHistory();
    }
    return id;
  }

  /**
   * v2.0: Add a built-in deterministic 3D volumetric VFX (smoke / darkMist / fireExplosion / magicSparks).
   */
  addVfxEffect(vfxType = 'smoke', opts = {}) {
    const id = opts.id || genId('obj');
    syncUidCounter(id);
    const cat = VFX_CATALOG.find((v) => v.key === vfxType) || VFX_CATALOG[0];
    const color = opts.color || cat.color;
    const { mesh, vfxController } = createVfxMesh(vfxType, color);
    if (opts.position) mesh.position.set(...opts.position);
    if (opts.rotation) mesh.rotation.set(...opts.rotation);
    if (opts.scale) mesh.scale.set(...opts.scale);
    const visible = opts.visible !== undefined ? Boolean(opts.visible) : true;
    mesh.visible = visible;
    mesh.userData.entityType = 'object';
    mesh.userData.entityId = id;
    mesh.traverse((c) => {
      c.userData.ownerObjectId = id;
    });

    this._getParentThreeNode(opts.parentId, opts.parentBone).add(mesh);
    const curT = Number((store.state.timeline.currentTime || 0).toFixed(2));
    const meta = {
      id,
      parentId: opts.parentId || null,
      parentBone: opts.parentId ? (opts.parentBone || null) : null,
      name: opts.name || cat.label,
      type: 'vfx',
      vfxType: cat.key,
      visible,
      color,
      vfxStartTime: opts.vfxStartTime !== undefined ? Number(opts.vfxStartTime) : curT,
      vfxDuration: opts.vfxDuration !== undefined ? Number(opts.vfxDuration) : cat.defaultDuration,
      vfxSpread: opts.vfxSpread !== undefined ? Number(opts.vfxSpread) : 1.0,
      vfxLoop: Boolean(opts.vfxLoop),
      paths: [],
      opacityClips: [],
      locked: Boolean(opts.locked),
    };
    const rt = { mesh, vfxController };
    store.state.objects.push(meta);
    store.runtime.objects.set(id, rt);
    updateVfxAtTime(rt, meta, store.state.timeline.currentTime || 0);
    if (!opts.silent) {
      store.emit('objects:changed');
      this.selectEntity('object', id);
      this.commitHistory();
    }
    return id;
  }

  _orientBillboardsToCamera(cam) {
    if (!cam) return;
    const camPos = cam.position;
    for (const o of store.state.objects) {
      if (o.type !== 'gif' || o.billboard === false) continue;
      const rt = store.runtime.objects.get(o.id);
      if (!rt?.mesh || !rt.mesh.visible) continue;
      rt.mesh.lookAt(camPos.x, rt.mesh.getWorldPosition(this._scratchWorldPos).y, camPos.z);
    }
  }

  addPairPreset(pairId) {
    const preset = CINEMATIC_PAIR_PRESETS.find((p) => p.id === pairId);
    if (!preset) return null;

    // Create a Blender-style Empty controller as parent so both actors can move/rotate/follow a 3D path together!
    const rootId = this.addProp('empty', {
      name: `${preset.label} (雙人控制點)`,
      position: [0, 0, 0],
      silent: true,
    });

    const spawnActor = (spec) => {
      const aid = this.addMannequin({
        name: spec.name,
        parentId: rootId,
        position: spec.position,
        rotation: [0, spec.rotationY || 0, 0],
        pose: 'custom',
        motion: preset.withWalkMotion ? createDefaultMotion('walk') : null,
        silent: true,
      });
      const rt = store.runtime.objects.get(aid);
      if (rt?.mannequin && spec.pose) {
        rt.mannequin.loadPoseData(spec.pose);
      }
      return aid;
    };

    spawnActor(preset.actorA);
    spawnActor(preset.actorB);

    store.emit('objects:changed');
    this.selectEntity('object', rootId);
    this.commitHistory();
    return rootId;
  }

  /**
   * Recursively dispose Three.js geometries, materials, textures, and shadow maps to prevent GPU leaks.
   */
  _disposeObject3D(root) {
    if (!root) return;
    const disposedMats = new Set();
    const disposedGeoms = new Set();
    const disposedTex = new Set();
    const disposeMat = (mat) => {
      if (!mat || disposedMats.has(mat)) return;
      disposedMats.add(mat);
      for (const val of Object.values(mat)) {
        if (val && val.isTexture && !disposedTex.has(val)) {
          disposedTex.add(val);
          try { val.dispose(); } catch { /* ignore */ }
        }
      }
      try { mat.dispose(); } catch { /* ignore */ }
    };
    root.traverse((node) => {
      if (node.geometry && !disposedGeoms.has(node.geometry)) {
        disposedGeoms.add(node.geometry);
        try { node.geometry.dispose(); } catch { /* ignore */ }
      }
      if (Array.isArray(node.material)) {
        for (const m of node.material) disposeMat(m);
      } else if (node.material) {
        disposeMat(node.material);
      }
      if (node.shadow?.map) {
        try { node.shadow.map.dispose(); } catch { /* ignore */ }
      }
    });
  }

  /**
   * Blender-style Parent-Child linking with Keep Transform (world position/rotation preserved),
   * plus automatic keyframe space conversion so previously recorded keyframes never jump!
   */
  setObjectParent(childId, newParentId, parentBone = null) {
    const childMeta = store.state.objects.find((o) => o.id === childId);
    const childRt = store.runtime.objects.get(childId);
    if (!childMeta || !childRt) return false;

    const cleanParentId = newParentId || null;
    if (cleanParentId === childId) return false;
    if (cleanParentId && store.isDescendant(cleanParentId, childId)) return false;

    const oldParentNode = childRt.mesh.parent || this.objectsGroup;
    const targetNode = this._getParentThreeNode(cleanParentId, parentBone);
    this.scene.updateMatrixWorld(true);
    oldParentNode.updateMatrixWorld(true);
    targetNode.updateMatrixWorld(true);

    // Transform existing object keyframes from oldParent local space -> targetNode local space
    const oldToNewMat = targetNode.matrixWorld.clone().invert().multiply(oldParentNode.matrixWorld);
    const kfs = store.state.timeline.keyframes || [];
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const euler = new THREE.Euler();
    const scl = new THREE.Vector3();
    const kfMat = new THREE.Matrix4();
    for (const kf of kfs) {
      if (kf.targetType !== 'object' || kf.targetId !== childId) continue;
      pos.set(...(kf.position || [0, 0, 0]));
      euler.set(...(kf.rotation || [0, 0, 0]));
      quat.setFromEuler(euler);
      scl.set(...(kf.scale || [1, 1, 1]));
      kfMat.compose(pos, quat, scl).premultiply(oldToNewMat);
      kfMat.decompose(pos, quat, scl);
      euler.setFromQuaternion(quat, 'XYZ');
      kf.position = [pos.x, pos.y, pos.z];
      kf.rotation = [euler.x, euler.y, euler.z];
      kf.scale = [scl.x, scl.y, scl.z];
    }

    // Keep world transform seamlessly like Blender Ctrl+P (Keep Transform)
    targetNode.attach(childRt.mesh);

    childMeta.parentId = cleanParentId;
    childMeta.parentBone = cleanParentId ? (parentBone || null) : null;

    store.emit('objects:changed');
    store.emit('inspector:refresh');
    this.commitHistory();
    return true;
  }

  /**
   * Reorder object in Outliner list (above or below targetId).
   */
  reorderObject(draggedId, targetId, placement = 'before') {
    if (!draggedId || !targetId || draggedId === targetId) return false;
    const list = store.state.objects;
    const fromIdx = list.findIndex((o) => o.id === draggedId);
    const toIdx = list.findIndex((o) => o.id === targetId);
    if (fromIdx < 0 || toIdx < 0) return false;

    const [moved] = list.splice(fromIdx, 1);
    const newToIdx = list.findIndex((o) => o.id === targetId);
    const insertIdx = placement === 'after' ? newToIdx + 1 : newToIdx;
    list.splice(insertIdx, 0, moved);

    store.emit('objects:changed');
    this.commitHistory();
    return true;
  }

  // ---------- Mannequin Timed Procedural Motion Clips (Walk / Run / Talk / Idle) ----------

  addMotionClip(objId, type = 'walk', opts = {}) {
    const meta = store.state.objects.find((o) => o.id === objId);
    if (!meta || meta.type !== 'mannequin') return null;
    const clips = ensureMotionClips(meta);
    const durMax = store.state.timeline.duration || 8;
    const curT = Number(Math.max(0, opts.startTime ?? (store.state.timeline.currentTime || 0)).toFixed(2));
    const defaultDur = Number(
      Math.max(0.4, Math.min(opts.duration ?? 3.0, Math.max(0.5, durMax - curT))).toFixed(2)
    );
    const base = createDefaultMotion(type || 'walk');
    const clip = {
      ...base,
      id: genId('mot'),
      enabled: true,
      startTime: curT,
      duration: defaultDur,
      syncWithPaths: opts.syncWithPaths !== undefined ? opts.syncWithPaths : true,
    };
    delete clip.endTime;
    clips.push(clip);
    meta.selectedMotionClipId = clip.id;
    this.evaluateAtTime(store.state.timeline.currentTime, 0, false, true);
    store.emit('timeline:changed');
    store.emit('inspector:refresh');
    this.commitHistory();
    return clip;
  }

  removeMotionClip(objId, clipId) {
    const meta = store.state.objects.find((o) => o.id === objId);
    if (!meta) return false;
    const clips = ensureMotionClips(meta);
    const idx = clips.findIndex((c) => c.id === clipId);
    if (idx < 0) return false;
    clips.splice(idx, 1);
    if (meta.selectedMotionClipId === clipId) {
      meta.selectedMotionClipId = clips[0]?.id || null;
    }
    this.evaluateAtTime(store.state.timeline.currentTime, 0, false, true);
    store.emit('timeline:changed');
    store.emit('inspector:refresh');
    this.commitHistory();
    return true;
  }

  cloneMotionClip(objId, clipId) {
    const meta = store.state.objects.find((o) => o.id === objId);
    if (!meta) return null;
    const clips = ensureMotionClips(meta);
    const src = clips.find((c) => c.id === clipId);
    if (!src) return null;
    const copy = structuredClone(src);
    copy.id = genId('mot');
    clips.push(copy);
    meta.selectedMotionClipId = copy.id;
    store.emit('timeline:changed');
    store.emit('inspector:refresh');
    return copy;
  }

  // ---------- Object / Group Timed Opacity Clips (0-100%) ----------

  addOpacityClip(objId, preset = 'fade-out') {
    const meta = store.state.objects.find((o) => o.id === objId);
    if (!meta) return null;
    if (!Array.isArray(meta.opacityClips)) meta.opacityClips = [];
    const curT = Number((store.state.timeline.currentTime || 0).toFixed(2));
    const dur = store.state.timeline.duration || 8;
    const startTime = Math.max(0, Math.min(Math.max(0, dur - 0.5), curT));

    let startOpacity = 100;
    let endOpacity = 0;
    let name = '淡出';
    if (preset === 'fade-in') {
      startOpacity = 0;
      endOpacity = 100;
      name = '淡入';
    } else if (preset === 'ghost') {
      startOpacity = 50;
      endOpacity = 50;
      name = '半透明';
    }

    const clip = {
      id: genId('op'),
      name,
      enabled: true,
      startTime,
      duration: Math.min(2.0, Math.max(0.5, dur - startTime)),
      startOpacity,
      endOpacity,
    };
    meta.opacityClips.push(clip);
    meta.opacityClips.sort((a, b) => a.startTime - b.startTime);
    this.evaluateAtTime(store.state.timeline.currentTime, 0, false, true);
    store.emit('timeline:changed');
    store.emit('inspector:refresh');
    this.commitHistory();
    return clip;
  }

  removeOpacityClip(objId, clipId) {
    const meta = store.state.objects.find((o) => o.id === objId);
    if (!meta || !Array.isArray(meta.opacityClips)) return;
    meta.opacityClips = meta.opacityClips.filter((c) => c.id !== clipId);
    this.evaluateAtTime(store.state.timeline.currentTime, 0, false, true);
    store.emit('timeline:changed');
    store.emit('inspector:refresh');
    this.commitHistory();
  }

  cloneOpacityClip(objId, clipId) {
    const meta = store.state.objects.find((o) => o.id === objId);
    const orig = meta?.opacityClips?.find((c) => c.id === clipId);
    if (!meta || !orig) return null;
    const copy = structuredClone(orig);
    copy.id = genId('op');
    meta.opacityClips.push(copy);
    return copy;
  }

  clonePathFor(ownerType, ownerId, pathId) {
    const meta = this._getPathOwnerMeta(ownerType, ownerId);
    if (!meta) return null;
    const paths = ensureOwnerPaths(meta);
    const orig = paths.find((p) => p.id === pathId);
    if (!orig) return null;
    const copy = structuredClone(orig);
    copy.id = genId('path');
    copy.name = `${orig.name || '路徑'} 副本`;
    if (Array.isArray(copy.markers)) {
      copy.markers = copy.markers.map((mk) => ({ ...mk, id: genId('mk') }));
    }
    paths.push(copy);
    meta.paths = paths;
    this.rebuildAllPaths();
    return copy;
  }

  updateOpacityClip(objId, clipId, patch, emitRefresh = false) {
    const meta = store.state.objects.find((o) => o.id === objId);
    const clip = meta?.opacityClips?.find((c) => c.id === clipId);
    if (!clip) return;
    Object.assign(clip, patch);
    if (typeof clip.startTime === 'number') {
      clip.startTime = Math.max(0, Number(clip.startTime.toFixed(2)));
    }
    if (typeof clip.duration === 'number') {
      clip.duration = Math.max(0.05, Number(clip.duration.toFixed(2)));
    }
    if (typeof clip.startOpacity === 'number') {
      clip.startOpacity = Math.max(0, Math.min(100, Math.round(clip.startOpacity)));
    }
    if (typeof clip.endOpacity === 'number') {
      clip.endOpacity = Math.max(0, Math.min(100, Math.round(clip.endOpacity)));
    }
    this.evaluateAtTime(store.state.timeline.currentTime, 0, false, true);
    if (emitRefresh) {
      store.emit('timeline:changed');
      store.emit('inspector:refresh');
    }
  }

  _evaluateOwnOpacityPct(objMeta, time) {
    const clips = (objMeta?.opacityClips || [])
      .filter((c) => c && c.enabled !== false)
      .sort((a, b) => (a.startTime ?? 0) - (b.startTime ?? 0));
    if (!clips.length) return 100;

    const firstStart = clips[0].startTime ?? 0;
    if (time < firstStart) {
      return clips[0].startOpacity ?? 100;
    }

    let lastEndOpacity = clips[0].startOpacity ?? 100;
    for (const c of clips) {
      const s = c.startTime ?? 0;
      const d = Math.max(0.05, c.duration ?? 1.0);
      const e = s + d;
      if (time >= s && time <= e) {
        const u = Math.max(0, Math.min(1, (time - s) / d));
        const a = c.startOpacity ?? 100;
        const b = c.endOpacity ?? 100;
        return a + (b - a) * u;
      }
      if (time > e) {
        lastEndOpacity = c.endOpacity ?? 100;
      }
    }
    return lastEndOpacity;
  }

  _computeEffectiveOpacityPct(objMeta, time, cache) {
    if (cache.has(objMeta.id)) return cache.get(objMeta.id);
    const own = this._evaluateOwnOpacityPct(objMeta, time);
    let parentPct = 100;
    if (objMeta.parentId) {
      const pMeta = store.state.objects.find((o) => o.id === objMeta.parentId);
      if (pMeta) parentPct = this._computeEffectiveOpacityPct(pMeta, time, cache);
    }
    const eff = (own * parentPct) / 100;
    cache.set(objMeta.id, eff);
    return eff;
  }

  _applyMeshOpacity(objMeta, rt, opacityPct) {
    if (!rt?.mesh) return;
    const factor = Math.max(0, Math.min(1, opacityPct / 100));
    const effectivelyVisible = objMeta.visible && factor > 0.005;
    rt.mesh.visible = effectivelyVisible;
    if (objMeta.type === 'group') return;

    rt.mesh.traverse((node) => {
      if (!node.isMesh || !node.material) return;
      if (node.userData?.ownerObjectId && node.userData.ownerObjectId !== objMeta.id) return;

      const mats = Array.isArray(node.material) ? node.material : [node.material];
      for (const mat of mats) {
        if (mat.userData._origOpacity === undefined) {
          mat.userData._origOpacity = typeof mat.opacity === 'number' ? mat.opacity : 1.0;
          mat.userData._origTransparent = Boolean(mat.transparent);
          mat.userData._origDepthWrite = mat.depthWrite !== false;
        }
        const targetOpacity = mat.userData._origOpacity * factor;
        const needTransparent = mat.userData._origTransparent || factor < 0.999;
        if (mat.transparent !== needTransparent) {
          mat.transparent = needTransparent;
          mat.needsUpdate = true;
        }
        mat.opacity = targetOpacity;
        mat.depthWrite = factor >= 0.999 ? mat.userData._origDepthWrite : factor > 0.85;
      }
    });
  }

  // ---------- 3D Spatial Path CRUD ----------

  _getPathOwnerMeta(ownerType, ownerId) {
    if (ownerType === 'camera') return store.state.cameras.find((c) => c.id === ownerId) || null;
    if (ownerType === 'light') return store.state.lights.find((l) => l.id === ownerId) || null;
    return store.state.objects.find((o) => o.id === ownerId) || null;
  }

  _getPathOwnerCurrentWorldPos(ownerType, ownerId) {
    if (ownerType === 'camera') {
      const c = store.state.cameras.find((x) => x.id === ownerId);
      return c ? [...c.position] : [0, 1.5, 3];
    }
    if (ownerType === 'light') {
      const l = store.state.lights.find((x) => x.id === ownerId);
      return l ? [...l.position] : [2, 3, 2];
    }
    const rt = store.runtime.objects.get(ownerId);
    if (rt?.mesh) {
      rt.mesh.updateWorldMatrix(true, false);
      const wp = rt.mesh.getWorldPosition(this._scratchWorldPos);
      return [wp.x, wp.y, wp.z];
    }
    return [0, 0, 0];
  }

  _getPathById(ownerType, ownerId, pathId = null) {
    const meta = this._getPathOwnerMeta(ownerType, ownerId);
    if (!meta) return null;
    const paths = ensureOwnerPaths(meta);
    if (!paths.length) return null;
    if (pathId) return paths.find((p) => p.id === pathId) || paths[0];
    return paths[0];
  }

  enablePathFor(ownerType, ownerId, opts = {}) {
    const meta = this._getPathOwnerMeta(ownerType, ownerId);
    if (!meta) return null;
    const paths = ensureOwnerPaths(meta);
    const startPos = this._getPathOwnerCurrentWorldPos(ownerType, ownerId);
    const col = store.getEntityColor(ownerType, ownerId);

    let defaultStart = Number((store.state.timeline.currentTime || 0).toFixed(2));
    if (opts.startTime !== undefined) {
      defaultStart = Number(opts.startTime);
    } else if (paths.length > 0) {
      // If playhead overlaps an existing path, place new path neatly after the latest path end
      const overlaps = paths.some((p) => {
        const s = p.startTime ?? 0;
        const e = s + getPathTotalDuration(p);
        return defaultStart >= s - 0.05 && defaultStart <= e + 0.05;
      });
      if (overlaps) {
        const maxEnd = Math.max(...paths.map((p) => (p.startTime ?? 0) + getPathTotalDuration(p)));
        defaultStart = Number(Math.min(store.state.timeline.duration - 0.5, maxEnd + 0.5).toFixed(2));
        if (defaultStart < 0) defaultStart = 0;
      }
    }

    const newPath = createDefaultPathForPosition(startPos, col, {
      name: opts.name || `路徑 ${paths.length + 1}`,
      startTime: Math.max(0, defaultStart),
    });
    paths.push(newPath);
    this.rebuildAllPaths();
    store.emit('timeline:changed');
    store.emit('objects:changed');
    store.emit('inspector:refresh');
    this.commitHistory();
    return newPath;
  }

  removePathFor(ownerType, ownerId, pathId = null) {
    const meta = this._getPathOwnerMeta(ownerType, ownerId);
    if (!meta) return;
    const paths = ensureOwnerPaths(meta);
    if (pathId) {
      meta.paths = paths.filter((p) => p.id !== pathId);
    } else {
      meta.paths = [];
    }
    meta.path = null;
    if (
      (store.state.selection.type === 'pathPoint' ||
        store.state.selection.type === 'pathSegment' ||
        store.state.selection.type === 'pathMarker') &&
      store.state.selection.id === ownerId &&
      (!pathId || store.state.selection.pathId === pathId)
    ) {
      this.selectEntity(ownerType, ownerId);
    }
    this.rebuildAllPaths();
    store.emit('timeline:changed');
    store.emit('objects:changed');
    store.emit('inspector:refresh');
    this.commitHistory();
  }

  movePathStartTime(ownerType, ownerId, pathId, newStartTime, emit = true) {
    const p = this._getPathById(ownerType, ownerId, pathId);
    if (!p) return;
    const dur = Math.max(0.1, store.state.timeline.duration || 8);
    p.startTime = Math.max(0, Math.min(dur - 0.1, Number(newStartTime.toFixed(2))));
    if (emit) {
      store.emit('timeline:changed');
      store.emit('inspector:refresh');
      this.commitHistory();
    }
  }

  /**
   * Stamp exact boundary keyframes at the start and end of every enabled path for an object,
   * making manual keyframes in the gaps between paths blend 100% seamlessly!
   */
  stampPathBoundaryKeyframes(objId) {
    const objMeta = store.state.objects.find((o) => o.id === objId);
    const rt = objMeta ? store.runtime.objects.get(objId) : null;
    if (!objMeta || !rt) return 0;
    const paths = ensureOwnerPaths(objMeta).filter((p) => p.enabled && p.points?.length >= 2);
    if (!paths.length) return 0;

    const prevTime = store.state.timeline.currentTime;
    const prevPos = rt.mesh.position.clone();
    const prevRot = rt.mesh.rotation.clone();
    let count = 0;

    const setMeshWorldPos = (arr) => {
      const wp = this._scratchWorldPos.set(arr[0], arr[1], arr[2]);
      const pNode = rt.mesh.parent;
      if (pNode && pNode !== this.objectsGroup && pNode !== this.scene) {
        pNode.updateWorldMatrix(true, false);
        pNode.worldToLocal(wp);
      }
      rt.mesh.position.copy(wp);
    };

    for (const p of paths) {
      const start = Math.max(0, p.startTime ?? 0);
      const end = Math.min(store.state.timeline.duration, start + getPathTotalDuration(p));

      // Stamp start boundary
      setMeshWorldPos(p.points[0]);
      store.state.timeline.currentTime = Number(start.toFixed(2));
      if (addKeyframeForObject(objId)) count += 1;

      // Stamp end boundary
      setMeshWorldPos(p.points[p.points.length - 1]);
      store.state.timeline.currentTime = Number(end.toFixed(2));
      if (addKeyframeForObject(objId)) count += 1;
    }

    store.state.timeline.currentTime = prevTime;
    rt.mesh.position.copy(prevPos);
    rt.mesh.rotation.copy(prevRot);
    this.evaluateAtTime(prevTime, 0, false, true);
    store.emit('timeline:changed');
    this.commitHistory();
    return count;
  }

  addPathPoint(ownerType, ownerId, pathId = null) {
    const p = this._getPathById(ownerType, ownerId, pathId);
    if (!p?.points?.length) return;
    normalizePathConfig(p);
    const pts = p.points;
    const last = pts[pts.length - 1];
    const prev = pts.length >= 2 ? pts[pts.length - 2] : [last[0] - 1, last[1], last[2]];
    const dx = last[0] - prev[0];
    const dy = last[1] - prev[1];
    const dz = last[2] - prev[2];
    const len = Math.hypot(dx, dy, dz) || 1;
    const step = Math.min(1.5, Math.max(0.8, len));
    pts.push([
      Number((last[0] + (dx / len) * step).toFixed(2)),
      Number((last[1] + (dy / len) * step).toFixed(2)),
      Number((last[2] + (dz / len) * step).toFixed(2)),
    ]);
    p.segmentDurations.push(2.0);
    this.rebuildAllPaths();
    this.selectEntity('pathPoint', ownerId, null, { ownerType, pathId: p.id, pointIndex: pts.length - 1 });
    store.emit('timeline:changed');
    this.commitHistory();
  }

  insertPathNodeAt(ownerType, ownerId, pathId, segIndex, worldPt) {
    const p = this._getPathById(ownerType, ownerId, pathId);
    if (!p?.points) return;
    normalizePathConfig(p);
    const segIdx = Math.max(0, Math.min(p.points.length - 2, segIndex));
    const ptArr = [
      Number(worldPt.x.toFixed(2)),
      Number(worldPt.y.toFixed(2)),
      Number(worldPt.z.toFixed(2)),
    ];
    p.points.splice(segIdx + 1, 0, ptArr);
    const oldDur = Math.max(0.2, Number(p.segmentDurations[segIdx]) || 2.0);
    const half = Number((oldDur / 2).toFixed(2));
    p.segmentDurations.splice(segIdx, 1, half, half);
    for (const mk of p.markers) {
      if (mk.segIndex > segIdx) mk.segIndex += 1;
      else if (mk.segIndex === segIdx && mk.tInSeg > 0.5) {
        mk.segIndex += 1;
        mk.tInSeg = Number(((mk.tInSeg - 0.5) * 2).toFixed(3));
      } else if (mk.segIndex === segIdx) {
        mk.tInSeg = Number((mk.tInSeg * 2).toFixed(3));
      }
    }
    this.rebuildAllPaths();
    this.selectEntity('pathPoint', ownerId, null, { ownerType, pathId: p.id, pointIndex: segIdx + 1 });
    store.emit('timeline:changed');
    this.commitHistory();
  }

  addPathMarkerAt(ownerType, ownerId, pathId, segIndex, worldPt, markerType = 'hold', duration = 1.0) {
    const p = this._getPathById(ownerType, ownerId, pathId);
    if (!p?.points) return null;
    normalizePathConfig(p);
    const tInSeg = projectPointOntoSegment(p, segIndex, worldPt);
    const mk = {
      id: genMarkerId(),
      type: markerType === 'freeze' ? 'freeze' : 'hold',
      segIndex,
      tInSeg,
      duration: Math.max(0.05, Number(duration) || 1.0),
    };
    p.markers.push(mk);
    this.rebuildAllPaths();
    this.selectEntity('pathMarker', ownerId, null, { ownerType, pathId: p.id, markerId: mk.id, segIndex });
    store.emit('timeline:changed');
    this.commitHistory();
    return mk;
  }

  removePathMarker(ownerType, ownerId, pathId, markerId) {
    const p = this._getPathById(ownerType, ownerId, pathId);
    if (!p?.markers) return;
    p.markers = p.markers.filter((m) => m.id !== markerId);
    this.rebuildAllPaths();
    this.selectEntity(ownerType, ownerId);
    store.emit('timeline:changed');
    this.commitHistory();
  }

  setPathSegmentDuration(ownerType, ownerId, pathId, segIndex, seconds) {
    const p = this._getPathById(ownerType, ownerId, pathId);
    if (!p) return;
    normalizePathConfig(p);
    if (segIndex < 0 || segIndex >= p.segmentDurations.length) return;
    p.segmentDurations[segIndex] = Math.max(0.05, Number(seconds) || 0.1);
    this.rebuildAllPaths();
    store.emit('timeline:changed');
    store.emit('inspector:refresh');
    this.commitHistory();
  }

  setPathMarkerDuration(ownerType, ownerId, pathId, markerId, seconds) {
    const p = this._getPathById(ownerType, ownerId, pathId);
    const mk = p?.markers?.find((m) => m.id === markerId);
    if (!mk) return;
    mk.duration = Math.max(0.05, Number(seconds) || 0.1);
    this.rebuildAllPaths();
    store.emit('timeline:changed');
    store.emit('inspector:refresh');
    this.commitHistory();
  }

  removePathPoint(ownerType, ownerId, pathId, pointIndex) {
    const p = this._getPathById(ownerType, ownerId, pathId);
    if (!p?.points || p.points.length <= 2) return;
    normalizePathConfig(p);
    p.points.splice(pointIndex, 1);
    const delSeg = Math.min(pointIndex, p.segmentDurations.length - 1);
    p.segmentDurations.splice(delSeg, 1);
    p.markers = p.markers
      .filter((m) => m.segIndex !== delSeg)
      .map((m) => ({ ...m, segIndex: m.segIndex > delSeg ? m.segIndex - 1 : m.segIndex }));
    this.rebuildAllPaths();
    this.selectEntity(ownerType, ownerId);
    store.emit('timeline:changed');
    this.commitHistory();
  }

  reversePath(ownerType, ownerId, pathId = null) {
    const p = this._getPathById(ownerType, ownerId, pathId);
    if (!p?.points) return;
    normalizePathConfig(p);
    const segCount = p.points.length - 1;
    p.points.reverse();
    p.segmentDurations.reverse();
    p.markers = p.markers.map((m) => ({
      ...m,
      segIndex: segCount - 1 - m.segIndex,
      tInSeg: Number((1 - m.tInSeg).toFixed(3)),
    }));
    this.rebuildAllPaths();
    store.emit('inspector:refresh');
    this.commitHistory();
  }

  rebuildAllPaths() {
    while (this.pathsGroup.children.length > 0) {
      const ch = this.pathsGroup.children[0];
      this.pathsGroup.remove(ch);
      this._disposeObject3D(ch);
    }
    store.runtime.paths.clear();

    const sel = store.state.selection;
    const registerOwner = (ownerType, ownerMeta) => {
      const paths = ensureOwnerPaths(ownerMeta);
      if (!paths.length) return;
      const col = store.getEntityColor(ownerType, ownerMeta.id);
      for (const p of paths) {
        if (!p.points || p.points.length < 2) continue;
        p.color = col;
        const built = buildPathVisualGroup(ownerType, ownerMeta.id, p, sel);
        this.pathsGroup.add(built.group);
        store.runtime.paths.set(`${ownerType}:${ownerMeta.id}:${p.id}`, built);
      }
    };

    for (const o of store.state.objects) registerOwner('object', o);
    for (const c of store.state.cameras) registerOwner('camera', c);
    for (const l of store.state.lights) registerOwner('light', l);
  }

  addProp(propKey, opts = {}) {
    const id = opts.id || genId('obj');
    syncUidCounter(id);
    const cat =
      PROP_CATALOG.find((p) => p.key === propKey) ||
      SILHOUETTE_PROP_CATALOG.find((p) => p.key === propKey) ||
      PROP_CATALOG[0];
    const color = opts.color || cat.color;
    const mesh = createPropMesh(propKey, color);
    if (opts.position) mesh.position.set(...opts.position);
    if (opts.rotation) mesh.rotation.set(...opts.rotation);
    if (opts.scale) mesh.scale.set(...opts.scale);
    const visible = opts.visible !== undefined ? Boolean(opts.visible) : true;
    mesh.visible = visible;
    mesh.userData.entityType = 'object';
    mesh.userData.entityId = id;
    mesh.traverse((c) => {
      c.userData.ownerObjectId = id;
    });

    this._getParentThreeNode(opts.parentId, opts.parentBone).add(mesh);
    const mat = mesh.userData.primaryMaterial;
    const roughness = opts.roughness ?? (mat ? mat.roughness : 0.45);
    const metalness = opts.metalness ?? (mat ? mat.metalness : 0.2);
    if (mat) {
      mat.roughness = roughness;
      mat.metalness = metalness;
    }

    const meta = {
      id,
      parentId: opts.parentId || null,
      parentBone: opts.parentId ? (opts.parentBone || null) : null,
      name: opts.name || `${cat.label} ${store.state.objects.length + 1}`,
      type: 'prop',
      propKey,
      visible,
      color,
      roughness,
      metalness,
    };
    store.state.objects.push(meta);
    store.runtime.objects.set(id, { mesh });
    if (!opts.silent) {
      store.emit('objects:changed');
      this.commitHistory();
    }
    return id;
  }

  addGroup(opts = {}) {
    const id = opts.id || genId('grp');
    syncUidCounter(id);
    const mesh = new THREE.Group();
    if (opts.position) mesh.position.set(...opts.position);
    if (opts.rotation) mesh.rotation.set(...opts.rotation);
    if (opts.scale) mesh.scale.set(...opts.scale);
    const visible = opts.visible !== undefined ? Boolean(opts.visible) : true;
    mesh.visible = visible;
    mesh.userData.entityType = 'object';
    mesh.userData.entityId = id;

    this._getParentThreeNode(opts.parentId).add(mesh);
    const groupCount = store.state.objects.filter((o) => o.type === 'group').length + 1;
    const meta = {
      id,
      parentId: opts.parentId || null,
      name: opts.name || `群組 ${groupCount}`,
      type: 'group',
      visible,
      collapsed: Boolean(opts.collapsed),
      color: opts.color || '#a78bfa',
    };
    store.state.objects.push(meta);
    store.runtime.objects.set(id, { mesh });
    if (!opts.silent) {
      store.emit('objects:changed');
      this.commitHistory();
    }
    return id;
  }

  addImportedGLB(name, glbResult, opts = {}) {
    const id = opts.id || genId('obj');
    syncUidCounter(id);
    const mesh = glbResult.mesh;
    mesh.position.set(0, 0, 0);
    if (opts.position) mesh.position.set(...opts.position);
    if (opts.rotation) mesh.rotation.set(...opts.rotation);
    if (opts.scale) mesh.scale.set(...opts.scale);
    const visible = opts.visible !== undefined ? Boolean(opts.visible) : true;
    mesh.visible = visible;
    mesh.userData.entityType = 'object';
    mesh.userData.entityId = id;
    mesh.traverse((c) => {
      c.userData.ownerObjectId = id;
    });

    this._getParentThreeNode(opts.parentId, opts.parentBone).add(mesh);
    const meta = {
      id,
      parentId: opts.parentId || null,
      parentBone: opts.parentId ? (opts.parentBone || null) : null,
      name: opts.name || name.replace(/\.(glb|gltf)$/i, ''),
      type: 'glb',
      visible,
      locked: Boolean(opts.locked),
      clipNames: (glbResult.clips || []).map((c, i) => c.name || `動畫 ${i + 1}`),
      activeClipIndex: opts.activeClipIndex ?? glbResult.activeClipIndex ?? 0,
      animPlaying: opts.animPlaying ?? glbResult.animPlaying ?? true,
      animSpeed: opts.animSpeed ?? 1.0,
      rawSize: glbResult.rawSize || null,
      innerNormScale: glbResult.innerNormScale ?? 1,
      importScaleMode: opts.importScaleMode || glbResult.importScaleMode || 'match-mannequin',
      glbDataUrl: opts.glbDataUrl || glbResult.glbDataUrl || null,
      assetUrl: opts.assetUrl || glbResult.assetUrl || null,
    };
    if (Array.isArray(opts.paths) && opts.paths.length) {
      meta.paths = structuredClone(opts.paths);
    }
    if (Array.isArray(opts.opacityClips) && opts.opacityClips.length) {
      meta.opacityClips = structuredClone(opts.opacityClips);
    }
    store.state.objects.push(meta);
    store.runtime.objects.set(id, glbResult);
    this._assetBank.set(id, glbResult);
    if (glbResult.actions?.length && meta.activeClipIndex >= 0 && meta.activeClipIndex < glbResult.actions.length) {
      glbResult.actions.forEach((a, idx) => {
        if (idx === meta.activeClipIndex) {
          a.reset().play();
        } else {
          a.stop();
        }
      });
    }
    if (!opts.silent) {
      store.emit('objects:changed');
      this.selectEntity('object', id);
      this.commitHistory();
    }
    return id;
  }

  /**
   * v2.0: Add a timeline-synchronized transparent animated .GIF plane (auto-shows for GIF duration, optional billboard!).
   */
  addGifPlane(fileName, gifRes, opts = {}) {
    const id = opts.id || genId('obj');
    syncUidCounter(id);
    const { mesh, gifController } = createGifPlaneMesh(gifRes, opts.targetHeight || 1.6);
    if (opts.position) mesh.position.set(...opts.position);
    if (opts.rotation) mesh.rotation.set(...opts.rotation);
    if (opts.scale) mesh.scale.set(...opts.scale);
    const visible = opts.visible !== undefined ? Boolean(opts.visible) : true;
    mesh.visible = visible;
    mesh.userData.entityType = 'object';
    mesh.userData.entityId = id;
    mesh.traverse((c) => {
      c.userData.ownerObjectId = id;
    });

    this._getParentThreeNode(opts.parentId, opts.parentBone).add(mesh);
    const cleanName = (fileName || 'GIF 特效').replace(/\.gif$/i, '');
    const curT = Number((store.state.timeline.currentTime || 0).toFixed(2));
    const totalDur = Number((gifRes.totalDurationSec || 2.0).toFixed(2));
    const meta = {
      id,
      parentId: opts.parentId || null,
      parentBone: opts.parentId ? (opts.parentBone || null) : null,
      name: opts.name || `🎞️ ${cleanName}`,
      type: 'gif',
      visible,
      color: opts.color || '#38bdf8',
      gifWidth: gifRes.width,
      gifHeight: gifRes.height,
      gifTotalDuration: totalDur,
      gifStartTime: opts.gifStartTime !== undefined ? Number(opts.gifStartTime) : curT,
      gifDuration: opts.gifDuration !== undefined ? Number(opts.gifDuration) : totalDur,
      gifSpeed: opts.gifSpeed !== undefined ? Number(opts.gifSpeed) : 1.0,
      gifLoop: Boolean(opts.gifLoop),
      billboard: opts.billboard !== undefined ? Boolean(opts.billboard) : true,
      gifDataUrl: gifRes.dataUrl || null,
      paths: [],
      opacityClips: [],
      locked: Boolean(opts.locked),
    };
    const rt = { mesh, gifController, gifDataUrl: gifRes.dataUrl };
    store.state.objects.push(meta);
    store.runtime.objects.set(id, rt);
    this._assetBank.set(id, rt);
    updateGifPlaneAtTime(rt, meta, store.state.timeline.currentTime || 0);
    if (!opts.silent) {
      store.emit('objects:changed');
      this.selectEntity('object', id);
      this.commitHistory();
    }
    return id;
  }

  /**
   * v2.0: Add a built-in deterministic 3D volumetric VFX (smoke / darkMist / fireExplosion / magicSparks).
   */
  addVfxEffect(vfxType = 'smoke', opts = {}) {
    const id = opts.id || genId('obj');
    syncUidCounter(id);
    const cat = VFX_CATALOG.find((v) => v.key === vfxType) || VFX_CATALOG[0];
    const color = opts.color || cat.color;
    const { mesh, vfxController } = createVfxMesh(vfxType, color);
    if (opts.position) mesh.position.set(...opts.position);
    if (opts.rotation) mesh.rotation.set(...opts.rotation);
    if (opts.scale) mesh.scale.set(...opts.scale);
    const visible = opts.visible !== undefined ? Boolean(opts.visible) : true;
    mesh.visible = visible;
    mesh.userData.entityType = 'object';
    mesh.userData.entityId = id;
    mesh.traverse((c) => {
      c.userData.ownerObjectId = id;
    });

    this._getParentThreeNode(opts.parentId, opts.parentBone).add(mesh);
    const curT = Number((store.state.timeline.currentTime || 0).toFixed(2));
    const meta = {
      id,
      parentId: opts.parentId || null,
      parentBone: opts.parentId ? (opts.parentBone || null) : null,
      name: opts.name || cat.label,
      type: 'vfx',
      vfxType: cat.key,
      visible,
      color,
      vfxStartTime: opts.vfxStartTime !== undefined ? Number(opts.vfxStartTime) : curT,
      vfxDuration: opts.vfxDuration !== undefined ? Number(opts.vfxDuration) : cat.defaultDuration,
      vfxSpread: opts.vfxSpread !== undefined ? Number(opts.vfxSpread) : 1.0,
      vfxLoop: Boolean(opts.vfxLoop),
      paths: [],
      opacityClips: [],
      locked: Boolean(opts.locked),
    };
    const rt = { mesh, vfxController };
    store.state.objects.push(meta);
    store.runtime.objects.set(id, rt);
    updateVfxAtTime(rt, meta, store.state.timeline.currentTime || 0);
    if (!opts.silent) {
      store.emit('objects:changed');
      this.selectEntity('object', id);
      this.commitHistory();
    }
    return id;
  }

  _orientBillboardsToCamera(cam) {
    if (!cam) return;
    const camPos = cam.position;
    for (const o of store.state.objects) {
      if (o.type !== 'gif' || o.billboard === false) continue;
      const rt = store.runtime.objects.get(o.id);
      if (!rt?.mesh || !rt.mesh.visible) continue;
      rt.mesh.lookAt(camPos.x, rt.mesh.getWorldPosition(this._scratchWorldPos).y, camPos.z);
    }
  }

  addImportedVRM(name, vrmResult, opts = {}) {
    const id = opts.id || genId('obj');
    syncUidCounter(id);
    const mesh = vrmResult.mesh;
    mesh.position.set(0, 0, 0);
    if (opts.position) mesh.position.set(...opts.position);
    if (opts.rotation) mesh.rotation.set(...opts.rotation);
    if (opts.scale) mesh.scale.set(...opts.scale);
    const visible = opts.visible !== undefined ? Boolean(opts.visible) : true;
    mesh.visible = visible;
    mesh.userData.entityType = 'object';
    mesh.userData.entityId = id;
    mesh.traverse((c) => {
      c.userData.ownerObjectId = id;
    });

    this._getParentThreeNode(opts.parentId, opts.parentBone).add(mesh);
    const meta = {
      id,
      parentId: opts.parentId || null,
      parentBone: opts.parentId ? (opts.parentBone || null) : null,
      name: opts.name || name.replace(/\.vrm$/i, ''),
      type: 'vrm',
      visible,
      locked: Boolean(opts.locked),
      expressions: vrmResult.vrmController?.expressions || [],
      pose: opts.pose || 'stand',
      rawSize: vrmResult.rawSize || null,
      innerNormScale: vrmResult.innerNormScale ?? 1,
      importScaleMode: opts.importScaleMode || vrmResult.importScaleMode || 'match-mannequin',
      vrmDataUrl: opts.vrmDataUrl || vrmResult.vrmDataUrl || null,
      assetUrl: opts.assetUrl || vrmResult.assetUrl || null,
    };
    if (Array.isArray(opts.paths) && opts.paths.length) {
      meta.paths = structuredClone(opts.paths);
    }
    if (Array.isArray(opts.opacityClips) && opts.opacityClips.length) {
      meta.opacityClips = structuredClone(opts.opacityClips);
    }
    store.state.objects.push(meta);
    store.runtime.objects.set(id, vrmResult);
    this._assetBank.set(id, vrmResult);
    if (!opts.silent) {
      store.emit('objects:changed');
      this.selectEntity('object', id);
      this.commitHistory();
    }
    return id;
  }

  /**
   * v2.0: Add a timeline-synchronized transparent animated .GIF plane (auto-shows for GIF duration, optional billboard!).
   */
  addGifPlane(fileName, gifRes, opts = {}) {
    const id = opts.id || genId('obj');
    syncUidCounter(id);
    const { mesh, gifController } = createGifPlaneMesh(gifRes, opts.targetHeight || 1.6);
    if (opts.position) mesh.position.set(...opts.position);
    if (opts.rotation) mesh.rotation.set(...opts.rotation);
    if (opts.scale) mesh.scale.set(...opts.scale);
    const visible = opts.visible !== undefined ? Boolean(opts.visible) : true;
    mesh.visible = visible;
    mesh.userData.entityType = 'object';
    mesh.userData.entityId = id;
    mesh.traverse((c) => {
      c.userData.ownerObjectId = id;
    });

    this._getParentThreeNode(opts.parentId, opts.parentBone).add(mesh);
    const cleanName = (fileName || 'GIF 特效').replace(/\.gif$/i, '');
    const curT = Number((store.state.timeline.currentTime || 0).toFixed(2));
    const totalDur = Number((gifRes.totalDurationSec || 2.0).toFixed(2));
    const meta = {
      id,
      parentId: opts.parentId || null,
      parentBone: opts.parentId ? (opts.parentBone || null) : null,
      name: opts.name || `🎞️ ${cleanName}`,
      type: 'gif',
      visible,
      color: opts.color || '#38bdf8',
      gifWidth: gifRes.width,
      gifHeight: gifRes.height,
      gifTotalDuration: totalDur,
      gifStartTime: opts.gifStartTime !== undefined ? Number(opts.gifStartTime) : curT,
      gifDuration: opts.gifDuration !== undefined ? Number(opts.gifDuration) : totalDur,
      gifSpeed: opts.gifSpeed !== undefined ? Number(opts.gifSpeed) : 1.0,
      gifLoop: Boolean(opts.gifLoop),
      billboard: opts.billboard !== undefined ? Boolean(opts.billboard) : true,
      gifDataUrl: gifRes.dataUrl || null,
      paths: [],
      opacityClips: [],
      locked: Boolean(opts.locked),
    };
    const rt = { mesh, gifController, gifDataUrl: gifRes.dataUrl };
    store.state.objects.push(meta);
    store.runtime.objects.set(id, rt);
    this._assetBank.set(id, rt);
    updateGifPlaneAtTime(rt, meta, store.state.timeline.currentTime || 0);
    if (!opts.silent) {
      store.emit('objects:changed');
      this.selectEntity('object', id);
      this.commitHistory();
    }
    return id;
  }

  /**
   * v2.0: Add a built-in deterministic 3D volumetric VFX (smoke / darkMist / fireExplosion / magicSparks).
   */
  addVfxEffect(vfxType = 'smoke', opts = {}) {
    const id = opts.id || genId('obj');
    syncUidCounter(id);
    const cat = VFX_CATALOG.find((v) => v.key === vfxType) || VFX_CATALOG[0];
    const color = opts.color || cat.color;
    const { mesh, vfxController } = createVfxMesh(vfxType, color);
    if (opts.position) mesh.position.set(...opts.position);
    if (opts.rotation) mesh.rotation.set(...opts.rotation);
    if (opts.scale) mesh.scale.set(...opts.scale);
    const visible = opts.visible !== undefined ? Boolean(opts.visible) : true;
    mesh.visible = visible;
    mesh.userData.entityType = 'object';
    mesh.userData.entityId = id;
    mesh.traverse((c) => {
      c.userData.ownerObjectId = id;
    });

    this._getParentThreeNode(opts.parentId, opts.parentBone).add(mesh);
    const curT = Number((store.state.timeline.currentTime || 0).toFixed(2));
    const meta = {
      id,
      parentId: opts.parentId || null,
      parentBone: opts.parentId ? (opts.parentBone || null) : null,
      name: opts.name || cat.label,
      type: 'vfx',
      vfxType: cat.key,
      visible,
      color,
      vfxStartTime: opts.vfxStartTime !== undefined ? Number(opts.vfxStartTime) : curT,
      vfxDuration: opts.vfxDuration !== undefined ? Number(opts.vfxDuration) : cat.defaultDuration,
      vfxSpread: opts.vfxSpread !== undefined ? Number(opts.vfxSpread) : 1.0,
      vfxLoop: Boolean(opts.vfxLoop),
      paths: [],
      opacityClips: [],
      locked: Boolean(opts.locked),
    };
    const rt = { mesh, vfxController };
    store.state.objects.push(meta);
    store.runtime.objects.set(id, rt);
    updateVfxAtTime(rt, meta, store.state.timeline.currentTime || 0);
    if (!opts.silent) {
      store.emit('objects:changed');
      this.selectEntity('object', id);
      this.commitHistory();
    }
    return id;
  }

  _orientBillboardsToCamera(cam) {
    if (!cam) return;
    const camPos = cam.position;
    for (const o of store.state.objects) {
      if (o.type !== 'gif' || o.billboard === false) continue;
      const rt = store.runtime.objects.get(o.id);
      if (!rt?.mesh || !rt.mesh.visible) continue;
      rt.mesh.lookAt(camPos.x, rt.mesh.getWorldPosition(this._scratchWorldPos).y, camPos.z);
    }
  }

  removeObject(id, opts = {}) {
    const toRemove = this._collectDescendantIds(id);
    if (toRemove.size === 0) return;

    if (store.state.selection.id && toRemove.has(store.state.selection.id)) {
      this.clearSelection(true);
    }

    for (const rid of toRemove) {
      const rt = store.runtime.objects.get(rid);
      if (rt?.mesh?.parent) {
        rt.mesh.parent.remove(rt.mesh);
      }
      if (rt?.mesh && !this._assetBank.has(rid)) {
        this._disposeObject3D(rt.mesh);
      }
      store.runtime.objects.delete(rid);
    }

    store.state.objects = store.state.objects.filter((o) => !toRemove.has(o.id));
    store.state.selectedObjectIds = (store.state.selectedObjectIds || []).filter((sid) => !toRemove.has(sid));
    store.state.timeline.keyframes = store.state.timeline.keyframes.filter(
      (k) => !(k.targetType === 'object' && toRemove.has(k.targetId))
    );

    if (!opts.silent) {
      store.emit('objects:changed');
      store.emit('timeline:changed');
      store.emit('selection:changed', store.state.selection);
      this.commitHistory();
    }
  }

  removeSelectedObjects() {
    const topIds = this._filterTopLevelIds(store.getSelectedObjectIds()).filter(
      (id) => !this._isLockedInTree(id)
    );
    if (!topIds.length) return 0;
    for (const id of topIds) {
      this.removeObject(id, { silent: true });
    }
    this.clearSelection(true);
    store.emit('objects:changed');
    store.emit('timeline:changed');
    store.emit('selection:changed', store.state.selection);
    this.commitHistory();
    return topIds.length;
  }

  _cloneObjectTree(id, targetParentId, offsetVec = null) {
    const meta = store.state.objects.find((o) => o.id === id);
    const rt = store.runtime.objects.get(id);
    if (!meta || !rt) return null;

    const pos = [
      rt.mesh.position.x + (offsetVec ? offsetVec[0] : 0),
      rt.mesh.position.y + (offsetVec ? offsetVec[1] : 0),
      rt.mesh.position.z + (offsetVec ? offsetVec[2] : 0),
    ];
    const rot = [rt.mesh.rotation.x, rt.mesh.rotation.y, rt.mesh.rotation.z];
    const scl = [rt.mesh.scale.x, rt.mesh.scale.y, rt.mesh.scale.z];
    const cloneName = offsetVec ? `${meta.name} 副本` : meta.name;

    if (meta.type === 'group') {
      const newGroupId = this.addGroup({
        name: cloneName,
        parentId: targetParentId,
        position: pos,
        rotation: rot,
        scale: scl,
        visible: meta.visible,
        collapsed: meta.collapsed,
        color: meta.color,
        silent: true,
      });
      const children = store.getObjectChildren(id);
      for (const child of children) {
        this._cloneObjectTree(child.id, newGroupId, null);
      }
      return newGroupId;
    }

    if (meta.type === 'mannequin') {
      const newId = this.addMannequin({
        name: cloneName,
        parentId: targetParentId,
        color: meta.color,
        withFingers: Boolean(meta.withFingers),
        roughness: meta.roughness,
        metalness: meta.metalness,
        position: pos,
        rotation: rot,
        scale: scl,
        visible: meta.visible,
        pose: meta.pose,
        silent: true,
      });
      const newRt = store.runtime.objects.get(newId);
      if (newRt?.mannequin && rt.mannequin) {
        newRt.mannequin.loadPoseData(rt.mannequin.serializePose());
      }
      return newId;
    }

    const applyClonePivot = (newId) => {
      if (newId && Array.isArray(meta.pivotShift) && meta.pivotShift.length >= 3) {
        const newMeta = store.state.objects.find((o) => o.id === newId);
        const newRt = store.runtime.objects.get(newId);
        if (newMeta && newRt?.mesh) {
          newMeta.pivotShift = [...meta.pivotShift];
          this._applyPivotShiftToMesh(newRt.mesh, newMeta.pivotShift);
        }
      }
      return newId;
    };

    if (meta.type === 'prop') {
      return applyClonePivot(this.addProp(meta.propKey, {
        name: cloneName,
        parentId: targetParentId,
        color: meta.color,
        roughness: meta.roughness,
        metalness: meta.metalness,
        position: pos,
        rotation: rot,
        scale: scl,
        visible: meta.visible,
        silent: true,
      }));
    }

    if (meta.type === 'merged') {
      const parts = this._resolveMergedParts(meta);
      return applyClonePivot(this.addMergedObject(parts, {
        name: cloneName,
        parentId: targetParentId,
        mergedGeomRef: meta.mergedGeomRef,
        color: meta.color,
        roughness: meta.roughness,
        metalness: meta.metalness,
        position: pos,
        rotation: rot,
        scale: scl,
        visible: meta.visible,
        silent: true,
      }));
    }

    if (meta.type === 'extrude') {
      return applyClonePivot(this.addExtrudedObject(structuredClone(meta.points2D || []), meta.extrudeDepth || 0.16, {
        name: cloneName,
        parentId: targetParentId,
        color: meta.color,
        roughness: meta.roughness,
        metalness: meta.metalness,
        position: pos,
        rotation: rot,
        scale: scl,
        visible: meta.visible,
        silent: true,
      }));
    }

    if (meta.type === 'codeModel' && meta.code) {
      return applyClonePivot(this.addCodeModel(meta.code, {
        name: cloneName,
        parentId: targetParentId,
        color: meta.color,
        position: pos,
        rotation: rot,
        scale: scl,
        visible: meta.visible,
        silent: true,
      }));
    }

    if (meta.type === 'stroke') {
      return this.addSurfaceStroke(structuredClone(meta.strokePoints || []), {
        name: cloneName,
        parentId: targetParentId,
        color: meta.color,
        radius: meta.strokeRadius || 0.015,
        showStart: meta.showStart,
        showEnd: meta.showEnd,
        position: pos,
        rotation: rot,
        scale: scl,
        visible: meta.visible,
        silent: true,
      });
    }

    if (meta.type === 'vfx') {
      return this.addVfxEffect(meta.vfxType || 'smoke', {
        name: cloneName,
        parentId: targetParentId,
        color: meta.color,
        vfxStartTime: meta.vfxStartTime,
        vfxDuration: meta.vfxDuration,
        vfxSpread: meta.vfxSpread,
        vfxLoop: meta.vfxLoop,
        position: pos,
        rotation: rot,
        scale: scl,
        visible: meta.visible,
        silent: true,
      });
    }

    if (meta.type === 'glb' || meta.type === 'vrm') {
      const clonedMesh = rt.mesh.clone(true);
      clonedMesh.traverse((c) => {
        if (c.isMesh && c.material) {
          c.material = Array.isArray(c.material) ? c.material.map((m) => m.clone()) : c.material.clone();
        }
      });
      const newId = genId('obj');
      clonedMesh.position.set(...pos);
      clonedMesh.rotation.set(...rot);
      clonedMesh.scale.set(...scl);
      clonedMesh.visible = meta.visible;
      clonedMesh.userData.entityType = 'object';
      clonedMesh.userData.entityId = newId;
      clonedMesh.traverse((c) => {
        c.userData.ownerObjectId = newId;
      });
      this._getParentThreeNode(targetParentId).add(clonedMesh);
      const newRt = { mesh: clonedMesh, clips: [], actions: [], activeClipIndex: 0, animPlaying: false };
      store.state.objects.push({
        id: newId,
        parentId: targetParentId || null,
        name: cloneName,
        type: 'glb',
        visible: meta.visible,
        clipNames: [],
        activeClipIndex: 0,
        animPlaying: false,
        animSpeed: 1.0,
        glbDataUrl: meta.glbDataUrl || null,
        assetUrl: meta.assetUrl || null,
        importScaleMode: meta.importScaleMode || 'match-mannequin',
      });
      store.runtime.objects.set(newId, newRt);
      this._assetBank.set(newId, newRt);
      return newId;
    }

    return null;
  }

  duplicateObject(id) {
    const meta = store.state.objects.find((o) => o.id === id);
    if (!meta) return null;
    const newId = this._cloneObjectTree(id, meta.parentId || null, [0.7, 0, 0]);
    if (!newId) return null;
    store.emit('objects:changed');
    this.selectEntity('object', newId);
    this.commitHistory();
    return newId;
  }

  duplicateSelectedObjects() {
    const topIds = this._filterTopLevelIds(store.getSelectedObjectIds());
    if (!topIds.length) return [];
    const created = [];
    for (const id of topIds) {
      const meta = store.state.objects.find((o) => o.id === id);
      if (!meta) continue;
      const newId = this._cloneObjectTree(id, meta.parentId || null, [0.7, 0, 0]);
      if (newId) created.push(newId);
    }
    if (!created.length) return [];
    store.emit('objects:changed');
    this.setSelectedObjects(created);
    this.commitHistory();
    return created;
  }

  groupObjects(ids, groupName) {
    const topIds = this._filterTopLevelIds(ids);
    if (topIds.length < 2) return null;

    // Determine common parent (if all selected items share the exact same parentId)
    const metas = topIds.map((id) => store.state.objects.find((o) => o.id === id)).filter(Boolean);
    const firstParent = metas[0].parentId || null;
    const commonParentId = metas.every((m) => (m.parentId || null) === firstParent) ? firstParent : null;
    const parentNode = this._getParentThreeNode(commonParentId);

    // Compute combined world bounding box for bottom-center pivot
    this.scene.updateMatrixWorld(true);
    const box = new THREE.Box3();
    for (const id of topIds) {
      const rt = store.runtime.objects.get(id);
      if (rt?.mesh) {
        box.expandByObject(rt.mesh);
      }
    }
    const worldPivot = new THREE.Vector3(0, 0, 0);
    if (!box.isEmpty()) {
      box.getCenter(worldPivot);
      worldPivot.y = box.min.y;
    }
    const localPivot = parentNode.worldToLocal(worldPivot.clone());

    const groupId = this.addGroup({
      name: groupName,
      parentId: commonParentId,
      position: [localPivot.x, localPivot.y, localPivot.z],
      silent: true,
    });
    const groupRt = store.runtime.objects.get(groupId);
    groupRt.mesh.updateMatrixWorld(true);

    // Reparent each selected mesh into the group while preserving world transform
    for (const m of metas) {
      const childRt = store.runtime.objects.get(m.id);
      if (childRt?.mesh) {
        groupRt.mesh.attach(childRt.mesh);
      }
      m.parentId = groupId;
    }

    store.emit('objects:changed');
    this.selectEntity('object', groupId);
    this.commitHistory();
    return groupId;
  }

  groupSelectedObjects() {
    return this.groupObjects(store.getSelectedObjectIds());
  }

  ungroupObject(groupId) {
    const groupMeta = store.state.objects.find((o) => o.id === groupId && o.type === 'group');
    const groupRt = store.runtime.objects.get(groupId);
    if (!groupMeta || !groupRt) return [];

    const parentId = groupMeta.parentId || null;
    const parentNode = this._getParentThreeNode(parentId);
    this.scene.updateMatrixWorld(true);

    const children = store.getObjectChildren(groupId);
    const releasedIds = [];
    for (const child of children) {
      const childRt = store.runtime.objects.get(child.id);
      if (childRt?.mesh) {
        parentNode.attach(childRt.mesh);
      }
      child.parentId = parentId;
      releasedIds.push(child.id);
    }

    // Remove the now-empty group container
    if (groupRt.mesh.parent) {
      groupRt.mesh.parent.remove(groupRt.mesh);
    }
    store.runtime.objects.delete(groupId);
    store.state.objects = store.state.objects.filter((o) => o.id !== groupId);
    store.state.timeline.keyframes = store.state.timeline.keyframes.filter(
      (k) => !(k.targetType === 'object' && k.targetId === groupId)
    );

    if (releasedIds.length) {
      this.setSelectedObjects(releasedIds, { silent: true });
    } else {
      this.clearSelection(true);
    }
    store.emit('objects:changed');
    store.emit('timeline:changed');
    store.emit('selection:changed', store.state.selection);
    this.commitHistory();
    return releasedIds;
  }

  // ---------- Real-World Dimensions & 1.70m Reference Scaling ----------

  /**
   * Measure an object's real-world dimensions in meters (Three.js X=width, Y=height, Z=depth),
   * independent of its rotation while accurately reflecting its own scale and any parent group scale.
   */
  getObjectDimensions(id) {
    const rt = store.runtime.objects.get(id);
    if (!rt?.mesh) return null;
    const mesh = rt.mesh;
    mesh.updateMatrixWorld(true);

    const invMeshWorld = mesh.matrixWorld.clone().invert();
    const localBox = new THREE.Box3();
    const tmpBox = new THREE.Box3();
    const relMat = new THREE.Matrix4();

    mesh.traverse((child) => {
      if (child.isMesh && child.geometry) {
        if (!child.geometry.boundingBox) child.geometry.computeBoundingBox();
        if (!child.geometry.boundingBox) return;
        tmpBox.copy(child.geometry.boundingBox);
        relMat.multiplyMatrices(invMeshWorld, child.matrixWorld);
        tmpBox.applyMatrix4(relMat);
        localBox.union(tmpBox);
      }
    });

    if (localBox.isEmpty()) {
      return { width: 0, height: 0, depth: 0 };
    }

    const size = new THREE.Vector3();
    localBox.getSize(size);
    const worldScale = new THREE.Vector3();
    mesh.getWorldScale(worldScale);

    return {
      width: Math.abs(size.x * worldScale.x),
      height: Math.abs(size.y * worldScale.y),
      depth: Math.abs(size.z * worldScale.z),
    };
  }

  /**
   * Resize an object to an exact real-world meter value on 'width' (X), 'height' (Y), or 'depth' (Z).
   */
  setObjectDimension(id, axis, targetMeters, keepAspect = true) {
    const rt = store.runtime.objects.get(id);
    if (!rt?.mesh) return false;
    const target = Number(targetMeters);
    if (!Number.isFinite(target) || target < 0.005) return false;

    const dims = this.getObjectDimensions(id);
    if (!dims || dims[axis] <= 1e-5) return false;

    const factor = target / dims[axis];
    if (keepAspect) {
      rt.mesh.scale.multiplyScalar(factor);
    } else if (axis === 'width') {
      rt.mesh.scale.x *= factor;
    } else if (axis === 'height') {
      rt.mesh.scale.y *= factor;
    } else if (axis === 'depth') {
      rt.mesh.scale.z *= factor;
    }
    store.emit('inspector:refresh');
    this.commitHistory();
    return true;
  }

  setObjectTargetHeight(id, targetMeters = MANNEQUIN_REF_HEIGHT) {
    return this.setObjectDimension(id, 'height', targetMeters, true);
  }

  /**
   * For imported GLB/VRM models, scale directly relative to their raw unnormalized model units:
   * unitMultiplier = 1 (raw 1:1 meters), 0.01 (cm -> m), 0.001 (mm -> m).
   */
  applyImportedUnitScale(id, unitMultiplier = 1) {
    const meta = store.state.objects.find((o) => o.id === id);
    const rt = store.runtime.objects.get(id);
    if (!meta || !rt?.mesh) return false;
    const innerNorm = meta.innerNormScale || rt.innerNormScale || 1;
    const targetScale = unitMultiplier / innerNorm;
    if (!Number.isFinite(targetScale) || targetScale <= 1e-6) return false;
    rt.mesh.scale.setScalar(targetScale);
    store.emit('inspector:refresh');
    this.commitHistory();
    return true;
  }

  /**
   * Compensate all previously recorded keyframes for `objId` after baking a transform delta
   * into its children, so every old keyframe stays visually 100% identical in the scene!
   * Math: M_new(kf) * B = M_old(kf)  =>  M_new(kf) = M_old(kf) * B^-1, where B^-1 = M_before^-1 * M_after.
   */
  _compensateObjectKeyframes(objId, invBaked) {
    const kfs = store.state.timeline.keyframes || [];
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const euler = new THREE.Euler();
    const scl = new THREE.Vector3();
    const oldM = new THREE.Matrix4();
    const newM = new THREE.Matrix4();

    let updated = 0;
    for (const kf of kfs) {
      if (kf.targetType !== 'object' || kf.targetId !== objId) continue;
      if (!Array.isArray(kf.position) || !Array.isArray(kf.rotation) || !Array.isArray(kf.scale)) continue;
      pos.set(kf.position[0], kf.position[1], kf.position[2]);
      euler.set(kf.rotation[0], kf.rotation[1], kf.rotation[2]);
      quat.setFromEuler(euler);
      scl.set(kf.scale[0], kf.scale[1], kf.scale[2]);
      oldM.compose(pos, quat, scl);
      newM.copy(oldM).multiply(invBaked);
      newM.decompose(pos, quat, scl);
      euler.setFromQuaternion(quat);
      kf.position = [Number(pos.x.toFixed(4)), Number(pos.y.toFixed(4)), Number(pos.z.toFixed(4))];
      kf.rotation = [Number(euler.x.toFixed(4)), Number(euler.y.toFixed(4)), Number(euler.z.toFixed(4))];
      kf.scale = [Number(scl.x.toFixed(4)), Number(scl.y.toFixed(4)), Number(scl.z.toFixed(4))];
      updated += 1;
    }
    if (updated > 0) {
      store.emit('timeline:changed');
    }
  }

  /**
   * Blender-style Ctrl+A Apply Transform:
   * Bakes current Location / Rotation / Scale into internal child nodes so the object's
   * visual appearance in the scene stays 100% unchanged while its transform resets to 0 / 1,
   * AND automatically compensates existing keyframes so prior frames never drift!
   */
  applyObjectTransform(objId, mode = 'rotScale') {
    const meta = store.state.objects.find((o) => o.id === objId);
    const rt = store.runtime.objects.get(objId);
    if (!meta || !rt?.mesh) return false;

    const applyLoc = mode === 'location' || mode === 'all';
    const applyRot = mode === 'rotation' || mode === 'rotScale' || mode === 'all';
    const applyScl = mode === 'scale' || mode === 'rotScale' || mode === 'all';

    const mesh = rt.mesh;
    this.scene.updateMatrixWorld(true);
    mesh.updateMatrix();
    const oldLocalMat = mesh.matrix.clone();

    // Snapshot world matrices of internal geometry children only (never bake scene-level child objects)
    const directChildren = mesh.children.filter((ch) => ch.userData?.entityType !== 'object');
    const savedWorld = directChildren.map((ch) => {
      ch.updateMatrixWorld(true);
      return ch.matrixWorld.clone();
    });

    if (applyLoc) mesh.position.set(0, 0, 0);
    if (applyRot) mesh.rotation.set(0, 0, 0);
    if (applyScl) mesh.scale.set(1, 1, 1);

    mesh.updateMatrix();
    const newLocalMat = mesh.matrix.clone();
    mesh.updateMatrixWorld(true);
    const invParent = mesh.matrixWorld.clone().invert();

    for (let i = 0; i < directChildren.length; i++) {
      const ch = directChildren[i];
      const localMat = invParent.clone().multiply(savedWorld[i]);
      localMat.decompose(ch.position, ch.quaternion, ch.scale);
      ch.updateMatrix();
    }

    const invBaked = oldLocalMat.clone().invert().multiply(newLocalMat);
    this._compensateObjectKeyframes(objId, invBaked);

    mesh.updateMatrixWorld(true);
    this.updateIKHandles();
    store.emit('inspector:refresh');
    this.commitHistory();
    return true;
  }

  /**
   * Apply a saved local pivotShift [dx, dy, dz] to an object's internal geometry or children
   * (used when restoring from JSON / Undo / Duplicate so adjusted pivots persist 100%!).
   */
  _applyPivotShiftToMesh(mesh, shift) {
    if (!mesh || !Array.isArray(shift) || shift.length < 3) return;
    const [dx, dy, dz] = shift;
    if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6 && Math.abs(dz) < 1e-6) return;
    if (mesh.isMesh && mesh.geometry) {
      mesh.geometry.translate(dx, dy, dz);
      mesh.geometry.computeBoundingBox();
      mesh.geometry.computeBoundingSphere();
    }
    for (const ch of mesh.children) {
      ch.position.x += dx;
      ch.position.y += dy;
      ch.position.z += dz;
      ch.updateMatrix();
    }
  }

  /**
   * Move an object's pivot/origin to any world-space point without moving its visible geometry,
   * persist `pivotShift` on meta (so Save/Load/Undo keeps the pivot!), and compensate keyframes.
   */
  setOriginToWorldPoint(objId, worldPivot, opts = {}) {
    const rt = store.runtime.objects.get(objId);
    const meta = store.state.objects.find((o) => o.id === objId);
    if (!rt?.mesh || !worldPivot) return false;
    const mesh = rt.mesh;
    this.scene.updateMatrixWorld(true);
    mesh.updateMatrix();
    const oldLocalMat = mesh.matrix.clone();

    // Compute delta in mesh's OWN local space before moving mesh.position
    const localDelta = mesh.worldToLocal(worldPivot.clone());
    const shiftX = -localDelta.x;
    const shiftY = -localDelta.y;
    const shiftZ = -localDelta.z;

    const directChildren = [...mesh.children];
    const savedWorld = directChildren.map((ch) => {
      ch.updateMatrixWorld(true);
      return ch.matrixWorld.clone();
    });

    const parentNode = mesh.parent || this.objectsGroup;
    parentNode.updateMatrixWorld(true);
    const localPivot = parentNode.worldToLocal(worldPivot.clone());
    mesh.position.copy(localPivot);
    mesh.updateMatrix();
    const newLocalMat = mesh.matrix.clone();
    mesh.updateMatrixWorld(true);

    // Handle single THREE.Mesh objects (box/sphere/cylinder/etc.) whose geometry lives directly on mesh!
    if (mesh.isMesh && mesh.geometry) {
      mesh.geometry.translate(shiftX, shiftY, shiftZ);
      mesh.geometry.computeBoundingBox();
      mesh.geometry.computeBoundingSphere();
    }

    // Preserve world transforms of all direct children
    const invParent = mesh.matrixWorld.clone().invert();
    for (let i = 0; i < directChildren.length; i++) {
      const ch = directChildren[i];
      const localMat = invParent.clone().multiply(savedWorld[i]);
      localMat.decompose(ch.position, ch.quaternion, ch.scale);
      ch.updateMatrix();
    }

    // Persist accumulated local pivotShift on meta so Save/Load/Undo/Duplicate preserves the exact pivot!
    if (meta) {
      const prev = Array.isArray(meta.pivotShift) ? meta.pivotShift : [0, 0, 0];
      meta.pivotShift = [
        Number((prev[0] + shiftX).toFixed(5)),
        Number((prev[1] + shiftY).toFixed(5)),
        Number((prev[2] + shiftZ).toFixed(5)),
      ];
    }

    const invBaked = oldLocalMat.clone().invert().multiply(newLocalMat);
    this._compensateObjectKeyframes(objId, invBaked);

    mesh.updateMatrixWorld(true);
    this.updateIKHandles();
    if (opts.commit !== false) {
      store.emit('inspector:refresh');
      this.commitHistory();
    }
    return true;
  }

  /**
   * Blender-style Set Origin presets: 'bottom' | 'center' | 'left' | 'right'
   */
  setOriginToGeometry(objId, preset = 'bottom') {
    const rt = store.runtime.objects.get(objId);
    if (!rt?.mesh) return false;
    const mesh = rt.mesh;
    this.scene.updateMatrixWorld(true);
    const worldBox = new THREE.Box3().setFromObject(mesh);
    if (worldBox.isEmpty()) return false;

    const worldPivot = new THREE.Vector3();
    worldBox.getCenter(worldPivot);
    if (preset === 'bottom') {
      worldPivot.y = worldBox.min.y;
    } else if (preset === 'left') {
      worldPivot.x = worldBox.min.x;
      worldPivot.y = worldBox.min.y;
    } else if (preset === 'right') {
      worldPivot.x = worldBox.max.x;
      worldPivot.y = worldBox.min.y;
    }
    return this.setOriginToWorldPoint(objId, worldPivot);
  }

  setPivotEditMode(objId, enabled) {
    if (enabled && objId && store.runtime.objects.has(objId)) {
      this.selectEntity('pivot', objId);
    } else if (objId && store.runtime.objects.has(objId)) {
      this.selectEntity('object', objId);
    } else {
      this.clearSelection();
    }
  }

  _quantizeMergedParts(mergedParts = []) {
    const q = (v) => Math.round((Number(v) || 0) * 10000) / 10000;
    return (mergedParts || []).map((part) => {
      const out = {
        color: part.color || '#94a3b8',
        roughness: part.roughness ?? 0.45,
        metalness: part.metalness ?? 0.2,
        positions: Array.isArray(part.positions) ? part.positions.map(q) : [],
      };
      if (Array.isArray(part.normals) && part.normals.length === out.positions.length) {
        out.normals = part.normals.map(q);
      }
      return out;
    });
  }

  _registerMergedParts(mergedParts = [], preferredKey = null) {
    if (preferredKey && this._mergedGeomBank.has(preferredKey)) {
      return preferredKey;
    }
    const clean = this._quantizeMergedParts(mergedParts);
    if (preferredKey) {
      this._mergedGeomBank.set(preferredKey, clean);
      return preferredKey;
    }
    let h = 2166136261 >>> 0;
    let totalVals = 0;
    const mix = (n) => {
      h ^= n & 0xff;
      h = Math.imul(h, 16777619) >>> 0;
    };
    for (const p of clean) {
      const tag = `${p.color}|${p.roughness}|${p.metalness}`;
      for (let i = 0; i < tag.length; i++) mix(tag.charCodeAt(i));
      const pos = p.positions || [];
      totalVals += pos.length;
      const step = Math.max(1, Math.floor(pos.length / 512));
      for (let i = 0; i < pos.length; i += step) {
        const iv = Math.round(pos[i] * 10000);
        mix(iv);
        mix(iv >> 8);
        mix(iv >> 16);
      }
    }
    const key = `mg_${clean.length}_${totalVals}_${h.toString(16)}`;
    if (!this._mergedGeomBank.has(key)) {
      this._mergedGeomBank.set(key, clean);
    }
    return key;
  }

  _resolveMergedParts(objOrRef) {
    if (!objOrRef) return [];
    if (typeof objOrRef === 'string') {
      return this._mergedGeomBank.get(objOrRef) || [];
    }
    if (objOrRef.mergedGeomRef && this._mergedGeomBank.has(objOrRef.mergedGeomRef)) {
      return this._mergedGeomBank.get(objOrRef.mergedGeomRef);
    }
    if (Array.isArray(objOrRef.mergedParts) && objOrRef.mergedParts.length) {
      return objOrRef.mergedParts;
    }
    return [];
  }

  /**
   * v2.0: Add a permanently merged multi-material object (serializable to JSON & Blender export).
   */
  addMergedObject(mergedParts = [], opts = {}) {
    const id = opts.id || genId('obj');
    syncUidCounter(id);
    const resolvedParts =
      Array.isArray(mergedParts) && mergedParts.length
        ? mergedParts
        : (opts.mergedGeomRef ? this._mergedGeomBank.get(opts.mergedGeomRef) : []) || [];
    const mergedGeomRef =
      opts.mergedGeomRef && this._mergedGeomBank.has(opts.mergedGeomRef)
        ? opts.mergedGeomRef
        : this._registerMergedParts(resolvedParts, opts.mergedGeomRef || null);
    const storedParts = this._mergedGeomBank.get(mergedGeomRef) || resolvedParts;

    const group = new THREE.Group();
    group.name = opts.name || '合併物件';
    let primaryMat = null;

    for (const part of storedParts) {
      if (!Array.isArray(part.positions) || part.positions.length < 9) continue;
      const geom = new THREE.BufferGeometry();
      geom.setAttribute('position', new THREE.Float32BufferAttribute(part.positions, 3));
      if (Array.isArray(part.normals) && part.normals.length === part.positions.length) {
        geom.setAttribute('normal', new THREE.Float32BufferAttribute(part.normals, 3));
      } else {
        geom.computeVertexNormals();
      }
      const mat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(part.color || opts.color || '#94a3b8'),
        roughness: part.roughness ?? 0.45,
        metalness: part.metalness ?? 0.2,
      });
      if (!primaryMat) primaryMat = mat;
      const m = new THREE.Mesh(geom, mat);
      m.castShadow = true;
      m.receiveShadow = true;
      group.add(m);
    }

    group.userData.primaryMaterial = primaryMat;
    if (opts.position) group.position.set(...opts.position);
    if (opts.rotation) group.rotation.set(...opts.rotation);
    if (opts.scale) group.scale.set(...opts.scale);
    const visible = opts.visible !== undefined ? Boolean(opts.visible) : true;
    group.visible = visible;
    group.userData.entityType = 'object';
    group.userData.entityId = id;
    group.traverse((c) => { c.userData.ownerObjectId = id; });

    this._getParentThreeNode(opts.parentId, opts.parentBone).add(group);
    const meta = {
      id,
      parentId: opts.parentId || null,
      parentBone: opts.parentId ? (opts.parentBone || null) : null,
      name: opts.name || `合併物件 ${store.state.objects.length + 1}`,
      type: 'merged',
      mergedGeomRef,
      visible,
      color: opts.color || storedParts[0]?.color || '#94a3b8',
      roughness: opts.roughness ?? 0.45,
      metalness: opts.metalness ?? 0.2,
      paths: [],
      opacityClips: [],
      locked: Boolean(opts.locked),
    };
    store.state.objects.push(meta);
    store.runtime.objects.set(id, { mesh: group });
    if (!opts.silent) {
      store.emit('objects:changed');
      this.commitHistory();
    }
    return id;
  }

  /**
   * v2.0: Permanently merge a group or 2+ selected objects into ONE single multi-material object!
   */
  mergeObjectsPermanently(sourceIds, customName = null) {
    const cleanIds = [...new Set((sourceIds || []).filter((id) => store.runtime.objects.has(id)))];
    if (!cleanIds.length) return null;

    const allIds = new Set();
    for (const id of cleanIds) {
      for (const did of this._collectDescendantIds(id)) allIds.add(did);
    }

    this.scene.updateMatrixWorld(true);
    const worldBox = new THREE.Box3();
    const collectedMeshes = [];
    for (const id of allIds) {
      const rt = store.runtime.objects.get(id);
      if (!rt?.mesh) continue;
      rt.mesh.traverse((node) => {
        if (!node.isMesh || !node.geometry || node.userData?.isEmptyVisual) return;
        collectedMeshes.push(node);
        worldBox.expandByObject(node);
      });
    }
    if (!collectedMeshes.length || worldBox.isEmpty()) return null;

    const pivotWorld = new THREE.Vector3();
    worldBox.getCenter(pivotWorld);
    pivotWorld.y = worldBox.min.y;
    const invPivot = new THREE.Matrix4().makeTranslation(-pivotWorld.x, -pivotWorld.y, -pivotWorld.z);

    const buckets = new Map();
    const mat4 = new THREE.Matrix4();
    const normMat = new THREE.Matrix3();
    const vPos = new THREE.Vector3();
    const vNor = new THREE.Vector3();

    for (const node of collectedMeshes) {
      const rawGeom = node.geometry.index ? node.geometry.toNonIndexed() : node.geometry;
      const posAttr = rawGeom.attributes.position;
      if (!posAttr) continue;
      let norAttr = rawGeom.attributes.normal;
      if (!norAttr) {
        rawGeom.computeVertexNormals();
        norAttr = rawGeom.attributes.normal;
      }

      const matObj = Array.isArray(node.material) ? node.material[0] : node.material;
      const hex = matObj?.color ? `#${matObj.color.getHexString()}` : '#94a3b8';
      const rough = Number((matObj?.roughness ?? 0.45).toFixed(2));
      const metal = Number((matObj?.metalness ?? 0.2).toFixed(2));
      const key = `${hex}|${rough}|${metal}`;
      if (!buckets.has(key)) {
        buckets.set(key, { color: hex, roughness: rough, metalness: metal, positions: [], normals: [] });
      }
      const bucket = buckets.get(key);

      mat4.copy(invPivot).multiply(node.matrixWorld);
      normMat.getNormalMatrix(mat4);

      for (let i = 0; i < posAttr.count; i++) {
        vPos.fromBufferAttribute(posAttr, i).applyMatrix4(mat4);
        bucket.positions.push(Number(vPos.x.toFixed(4)), Number(vPos.y.toFixed(4)), Number(vPos.z.toFixed(4)));
        if (norAttr) {
          vNor.fromBufferAttribute(norAttr, i).applyMatrix3(normMat).normalize();
          bucket.normals.push(Number(vNor.x.toFixed(4)), Number(vNor.y.toFixed(4)), Number(vNor.z.toFixed(4)));
        }
      }
      if (rawGeom !== node.geometry) rawGeom.dispose();
    }

    const parts = Array.from(buckets.values());
    if (!parts.length) return null;

    const firstMeta = store.state.objects.find((o) => o.id === cleanIds[0]);
    const mergedName = customName || `${firstMeta?.name || '組合'} (合併)`;

    for (const id of cleanIds) {
      if (store.runtime.objects.has(id)) {
        this.removeObject(id, { silent: true });
      }
    }

    const newId = this.addMergedObject(parts, {
      name: mergedName,
      position: [Number(pivotWorld.x.toFixed(4)), Number(pivotWorld.y.toFixed(4)), Number(pivotWorld.z.toFixed(4))],
      silent: true,
    });
    this.selectEntity('object', newId);
    store.emit('objects:changed');
    store.emit('timeline:changed');
    store.emit('inspector:refresh');
    this.commitHistory();
    return newId;
  }

  /**
   * v2.0: Add a 2D-drawn silhouette extruded into a clean 3D white-model mesh!
   */
  /**
   * v2.0: Generate a 3D white-model object directly from AI-written Three.js code (no Blender needed).
   */
  addCodeModel(rawCode, opts = {}) {
    const cleanCode = sanitizeModelCode(rawCode);
    const mesh = buildCodeModelGroup(cleanCode);
    const id = opts.id || genId('obj');
    syncUidCounter(id);
    const spawnPos = opts.position || (!opts.silent && !opts.parentId ? this.findFreeSpawnPosition([0, 0, 0], 0.95) : null);
    if (spawnPos) mesh.position.set(...spawnPos);
    if (opts.rotation) mesh.rotation.set(...opts.rotation);
    if (opts.scale) mesh.scale.set(...opts.scale);
    const visible = opts.visible !== undefined ? Boolean(opts.visible) : true;
    mesh.visible = visible;
    mesh.userData.entityType = 'object';
    mesh.userData.entityId = id;
    mesh.traverse((c) => {
      c.userData.ownerObjectId = id;
    });

    this._getParentThreeNode(opts.parentId, opts.parentBone).add(mesh);
    const meta = {
      id,
      parentId: opts.parentId || null,
      parentBone: opts.parentId ? (opts.parentBone || null) : null,
      name: opts.name || `🧩 AI 模型 ${store.state.objects.length + 1}`,
      type: 'codeModel',
      code: cleanCode,
      visible,
      locked: Boolean(opts.locked),
      color: opts.color || '#d1d5db',
    };
    if (Array.isArray(opts.paths) && opts.paths.length) {
      meta.paths = structuredClone(opts.paths);
    }
    if (Array.isArray(opts.opacityClips) && opts.opacityClips.length) {
      meta.opacityClips = structuredClone(opts.opacityClips);
    }
    store.state.objects.push(meta);
    store.runtime.objects.set(id, { mesh });
    if (!opts.silent) {
      store.emit('objects:changed');
      this.selectEntity('object', id);
      this.commitHistory();
    }
    return id;
  }

  addExtrudedObject(points2D = [], depth = 0.16, opts = {}) {
    if (!Array.isArray(points2D) || points2D.length < 3) return null;
    const id = opts.id || genId('obj');
    syncUidCounter(id);

    const shape = new THREE.Shape();
    shape.moveTo(points2D[0][0], points2D[0][1]);
    for (let i = 1; i < points2D.length; i++) {
      shape.lineTo(points2D[i][0], points2D[i][1]);
    }
    shape.closePath();

    const extrudeDepth = Math.max(0.02, Number(depth) || 0.16);
    const geom = new THREE.ExtrudeGeometry(shape, {
      depth: extrudeDepth,
      bevelEnabled: true,
      bevelThickness: Math.min(0.02, extrudeDepth * 0.18),
      bevelSize: Math.min(0.015, extrudeDepth * 0.15),
      bevelSegments: 2,
    });
    geom.computeBoundingBox();
    const bb = geom.boundingBox;
    const cx = (bb.min.x + bb.max.x) / 2;
    const cy = bb.min.y;
    const cz = (bb.min.z + bb.max.z) / 2;
    geom.translate(-cx, -cy, -cz);

    const color = opts.color || '#cbd5e1';
    const mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(color),
      roughness: opts.roughness ?? 0.45,
      metalness: opts.metalness ?? 0.15,
    });
    const inner = new THREE.Mesh(geom, mat);
    inner.castShadow = true;
    inner.receiveShadow = true;

    const group = new THREE.Group();
    group.add(inner);
    group.userData.primaryMaterial = mat;
    if (opts.position) group.position.set(...opts.position);
    if (opts.rotation) group.rotation.set(...opts.rotation);
    if (opts.scale) group.scale.set(...opts.scale);
    const visible = opts.visible !== undefined ? Boolean(opts.visible) : true;
    group.visible = visible;
    group.userData.entityType = 'object';
    group.userData.entityId = id;
    group.traverse((c) => { c.userData.ownerObjectId = id; });

    this._getParentThreeNode(opts.parentId, opts.parentBone).add(group);
    const meta = {
      id,
      parentId: opts.parentId || null,
      parentBone: opts.parentId ? (opts.parentBone || null) : null,
      name: opts.name || `手繪3D白模 ${store.state.objects.length + 1}`,
      type: 'extrude',
      points2D: structuredClone(points2D),
      extrudeDepth,
      visible,
      color,
      roughness: opts.roughness ?? 0.45,
      metalness: opts.metalness ?? 0.15,
      paths: [],
      opacityClips: [],
      locked: Boolean(opts.locked),
    };
    store.state.objects.push(meta);
    store.runtime.objects.set(id, { mesh: group });
    if (!opts.silent) {
      this.selectEntity('object', id);
      store.emit('objects:changed');
      this.commitHistory();
    }
    return id;
  }

  /**
   * v2.0: Add a 3D surface-attached brush stroke (follows parent object, supports timed show/hide!).
   */
  addSurfaceStroke(points3D = [], opts = {}) {
    if (!Array.isArray(points3D) || points3D.length < 2) return null;
    const id = opts.id || genId('obj');
    syncUidCounter(id);

    const vecs = points3D.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
    const curve = new THREE.CatmullRomCurve3(vecs);
    const radius = Math.max(0.004, Number(opts.radius) || 0.015);
    const segs = Math.max(8, Math.min(180, vecs.length * 3));
    const geom = new THREE.TubeGeometry(curve, segs, radius, 8, false);
    const color = opts.color || '#ef4444';
    const mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(color),
      roughness: 0.4,
      metalness: 0.05,
      emissive: new THREE.Color(color),
      emissiveIntensity: 0.25,
    });
    const tube = new THREE.Mesh(geom, mat);
    tube.castShadow = false;
    tube.receiveShadow = false;

    const group = new THREE.Group();
    group.add(tube);
    group.userData.primaryMaterial = mat;
    if (opts.position) group.position.set(...opts.position);
    if (opts.rotation) group.rotation.set(...opts.rotation);
    if (opts.scale) group.scale.set(...opts.scale);
    const visible = opts.visible !== undefined ? Boolean(opts.visible) : true;
    group.visible = visible;
    group.userData.entityType = 'object';
    group.userData.entityId = id;
    group.traverse((c) => { c.userData.ownerObjectId = id; });

    this._getParentThreeNode(opts.parentId, opts.parentBone).add(group);
    const durMax = store.state.timeline.duration || 8;
    const meta = {
      id,
      parentId: opts.parentId || null,
      parentBone: opts.parentId ? (opts.parentBone || null) : null,
      name: opts.name || `✏️ 記號 ${store.state.objects.filter((o) => o.type === 'stroke').length + 1}`,
      type: 'stroke',
      strokePoints: structuredClone(points3D),
      strokeRadius: radius,
      showStart: opts.showStart !== undefined ? Number(opts.showStart) : 0,
      showEnd: opts.showEnd !== undefined ? Number(opts.showEnd) : durMax,
      visible,
      color,
      roughness: 0.4,
      metalness: 0.05,
      paths: [],
      opacityClips: [],
      locked: Boolean(opts.locked),
    };
    store.state.objects.push(meta);
    store.runtime.objects.set(id, { mesh: group });
    if (!opts.silent) {
      store.emit('objects:changed');
      this.commitHistory();
    }
    return id;
  }

  /**
   * Snap an object's lowest point cleanly onto the studio floor (world y = 0).
   */
  snapObjectToFloor(id) {
    const rt = store.runtime.objects.get(id);
    if (!rt?.mesh) return false;
    this.scene.updateMatrixWorld(true);
    const worldBox = new THREE.Box3().setFromObject(rt.mesh);
    if (worldBox.isEmpty() || !Number.isFinite(worldBox.min.y)) return false;

    const parentWorldScale = new THREE.Vector3(1, 1, 1);
    if (rt.mesh.parent) {
      rt.mesh.parent.getWorldScale(parentWorldScale);
    }
    const deltaLocalY = -worldBox.min.y / (Math.abs(parentWorldScale.y) || 1);
    rt.mesh.position.y += deltaLocalY;
    store.emit('inspector:refresh');
    this.commitHistory();
    return true;
  }

  // ---------- Cameras ----------

  _rebuildCameraHelpers() {
    for (const [, entry] of store.runtime.cameras) {
      this.helpersGroup.remove(entry.helperGroup);
      this._disposeObject3D(entry.helperGroup);
    }
    store.runtime.cameras.clear();

    for (const camMeta of store.state.cameras) {
      const helperGroup = createCameraHelperMesh(camMeta.color);
      helperGroup.userData.entityType = 'camera';
      helperGroup.userData.entityId = camMeta.id;
      helperGroup.traverse((c) => {
        c.userData.entityType = 'camera';
        c.userData.entityId = camMeta.id;
      });
      this.helpersGroup.add(helperGroup);
      store.runtime.cameras.set(camMeta.id, { helperGroup });
    }
    this.updateCameraHelpers(store.state.timeline.currentTime);
  }

  addCamera() {
    let maxNum = 0;
    for (const c of store.state.cameras) {
      const m = String(c.name || '').match(/CAM\s*(\d+)/i);
      if (m) maxNum = Math.max(maxNum, parseInt(m[1], 10));
    }
    const nextNum = Math.max(store.state.cameras.length + 1, maxNum + 1);
    const color = CAMERA_COLORS[(nextNum - 1) % CAMERA_COLORS.length];
    const cam = {
      id: genId('cam'),
      name: `CAM${nextNum}`,
      position: [
        Number(this.directorCamera.position.x.toFixed(2)),
        Number(this.directorCamera.position.y.toFixed(2)),
        Number(this.directorCamera.position.z.toFixed(2)),
      ],
      target: [
        Number(this.orbit.target.x.toFixed(2)),
        Number(this.orbit.target.y.toFixed(2)),
        Number(this.orbit.target.z.toFixed(2)),
      ],
      fov: 40,
      roll: 0,
      aperture: 2.8,
      motion: 'none',
      motionSpeed: 0.4,
      motionAmp: 1.0,
      color,
      parentId: null,
      parentBone: null,
      path: null,
    };
    store.state.cameras.push(cam);
    this._rebuildCameraHelpers();
    this.setActiveCamera(cam.id);
    this.selectEntity('camera', cam.id);
    store.emit('cameras:changed');
    this.commitHistory();
    return cam.id;
  }

  removeCamera(camId) {
    if (store.state.cameras.length <= 1) return;
    if (store.state.selection.type === 'camera' && store.state.selection.id === camId) {
      this.clearSelection();
    }
    store.state.cameras = store.state.cameras.filter((c) => c.id !== camId);
    if (store.state.activeCameraId === camId) {
      store.state.activeCameraId = store.state.cameras[0].id;
    }
    store.state.timeline.cuts = store.state.timeline.cuts.filter((c) => c.cameraId !== camId);
    store.state.timeline.keyframes = store.state.timeline.keyframes.filter(
      (k) => !(k.targetType === 'camera' && k.targetId === camId)
    );
    this._rebuildCameraHelpers();
    store.emit('cameras:changed');
    store.emit('timeline:changed');
    this.commitHistory();
  }

  setActiveCamera(camId, immediate = false) {
    const exists = store.state.cameras.some((c) => c.id === camId);
    if (!exists) return;
    store.state.activeCameraId = camId;
    if (immediate || store.state.cameraTransition === 'cut') {
      const camMeta = store.getActiveCamera();
      const useKf = !this._dirtyCameraIds.has(camMeta.id);
      const pose = evaluateCameraPose(camMeta, store.state.timeline.currentTime, useKf);
      this._smoothedPos.set(...pose.position);
      this._smoothedTarget.set(...pose.target);
      this._smoothedFov = pose.fov;
      this._smoothedRoll = pose.roll;
      this._lastProgramCamId = camId;
    }
    store.emit('camera:active', camId);
  }

  markCameraEdited(camId) {
    if (camId) this._dirtyCameraIds.add(camId);
  }

  /**
   * Capture current free Director Viewport angle into the active (or specified) virtual camera.
   */
  syncCameraFromViewport(camId = store.state.activeCameraId) {
    const cam = store.state.cameras.find((c) => c.id === camId);
    if (!cam) return;
    cam.position = [
      Number(this.directorCamera.position.x.toFixed(2)),
      Number(this.directorCamera.position.y.toFixed(2)),
      Number(this.directorCamera.position.z.toFixed(2)),
    ];
    cam.target = [
      Number(this.orbit.target.x.toFixed(2)),
      Number(this.orbit.target.y.toFixed(2)),
      Number(this.orbit.target.z.toFixed(2)),
    ];
    this.markCameraEdited(cam.id);
    this.setActiveCamera(cam.id, true);
    store.emit('cameras:changed');
    this.commitHistory();
  }

  /**
   * Aim active camera's target directly at the currently selected 3D object's center.
   */
  aimCameraAtSelection(camId = store.state.activeCameraId) {
    const cam = store.state.cameras.find((c) => c.id === camId);
    const objMeta = store.getSelectedObjectMeta();
    const rt = objMeta ? store.runtime.objects.get(objMeta.id) : null;
    if (!cam || !rt) return;
    const box = new THREE.Box3().setFromObject(rt.mesh);
    const center = new THREE.Vector3();
    box.getCenter(center);
    cam.target = [
      Number(center.x.toFixed(2)),
      Number(center.y.toFixed(2)),
      Number(center.z.toFixed(2)),
    ];
    this.markCameraEdited(cam.id);
    this.setActiveCamera(cam.id, true);
    store.emit('cameras:changed');
    this.commitHistory();
  }

  _resolveCameraTrackTarget(camMeta) {
    if (!camMeta?.trackTargetId) return null;
    const objMeta = store.state.objects.find((o) => o.id === camMeta.trackTargetId);
    const rt = store.runtime.objects.get(camMeta.trackTargetId);
    if (!objMeta || !rt?.mesh) return null;
    rt.mesh.updateMatrixWorld(true);
    const wp = new THREE.Vector3();
    rt.mesh.getWorldPosition(wp);
    const defaultOff = objMeta.type === 'mannequin' ? 1.25 : 0.6;
    const offsetY = typeof camMeta.trackOffsetY === 'number' ? camMeta.trackOffsetY : defaultOff;
    return [wp.x, wp.y + offsetY, wp.z];
  }

  _evaluateFullCameraPose(camMeta, time, useKf) {
    const pose = evaluateCameraPose(camMeta, time, useKf);
    const cPaths = ensureOwnerPaths(camMeta);
    if (cPaths.length > 0) {
      const res = evaluatePathsAtTime(cPaths, time);
      if (res) {
        pose.position = [res.position.x, res.position.y, res.position.z];
      }
    }
    if (camMeta.parentId) {
      const pNode = this._getParentThreeNode(camMeta.parentId, camMeta.parentBone);
      if (pNode && pNode !== this.objectsGroup && pNode !== this.scene) {
        pNode.updateWorldMatrix(true, false);
        const pPos = this._scratchWorldPos.set(...pose.position).applyMatrix4(pNode.matrixWorld);
        pose.position = [pPos.x, pPos.y, pPos.z];
      }
    }
    const trackedTarget = this._resolveCameraTrackTarget(camMeta);
    if (trackedTarget) {
      // Preserve pan/handheld target offset delta relative to base target
      const baseT = camMeta.target || [0, 1.1, 0];
      const dx = (pose.target[0] ?? baseT[0]) - baseT[0];
      const dy = (pose.target[1] ?? baseT[1]) - baseT[1];
      const dz = (pose.target[2] ?? baseT[2]) - baseT[2];
      pose.target = [trackedTarget[0] + dx, trackedTarget[1] + dy, trackedTarget[2] + dz];
    }
    return pose;
  }

  updateCameraHelpers(time) {
    for (const camMeta of store.state.cameras) {
      const entry = store.runtime.cameras.get(camMeta.id);
      if (!entry) continue;
      // Don't overwrite helper transform while actively dragging it
      const isDraggingThis =
        this.transform.dragging &&
        store.state.selection.type === 'camera' &&
        store.state.selection.id === camMeta.id;
      if (!isDraggingThis) {
        const useKf = !this._dirtyCameraIds.has(camMeta.id);
        const pose = this._evaluateFullCameraPose(camMeta, time, useKf);
        entry.helperGroup.position.set(...pose.position);
        entry.helperGroup.lookAt(...pose.target);
        if (pose.roll) {
          entry.helperGroup.rotateZ(-pose.roll * DEG);
        }
      }
      const isActive = camMeta.id === store.state.activeCameraId;
      entry.helperGroup.scale.setScalar(isActive ? 1.18 : 0.92);
    }
  }

  // ---------- Lights ----------

  _rebuildLights() {
    for (const [, entry] of store.runtime.lights) {
      this.scene.remove(entry.light);
      this.scene.remove(entry.light.target);
      this.helpersGroup.remove(entry.helperMesh);
      if (entry.light.shadow?.map) {
        try { entry.light.shadow.map.dispose(); } catch { /* ignore */ }
      }
      if (typeof entry.light.dispose === 'function') {
        try { entry.light.dispose(); } catch { /* ignore */ }
      }
      this._disposeObject3D(entry.helperMesh);
    }
    store.runtime.lights.clear();

    for (const lMeta of store.state.lights) {
      const s = store.state.stageScale || 1;
      const isSpot = lMeta.lightType === 'spot';
      const light = isSpot
        ? new THREE.SpotLight(lMeta.color, lMeta.enabled ? lMeta.intensity * 4 : 0, 26 * s, Math.PI / 4.2, 0.38, 1.2)
        : new THREE.DirectionalLight(lMeta.color, lMeta.enabled ? lMeta.intensity : 0);
      light.position.set(...lMeta.position);
      if (lMeta.id === 'light-key' || isSpot) {
        light.castShadow = true;
        const mapSz = this._laptopMode ? 1024 : 2048;
        light.shadow.mapSize.set(mapSz, mapSz);
        light.shadow.camera.near = 0.5;
        light.shadow.camera.far = 22 * Math.max(1, s);
        if (!isSpot) {
          const half = 5 * Math.min(s, 40);
          light.shadow.camera.left = -half;
          light.shadow.camera.right = half;
          light.shadow.camera.top = half;
          light.shadow.camera.bottom = -half;
        }
        light.shadow.bias = -0.0005;
        light.shadow.normalBias = 0.02;
        const q = lMeta.quality || 'soft';
        light.shadow.radius = q === 'hard' ? 1.0 : q === 'medium' ? 3.2 : 6.5;
      }
      this.scene.add(light);
      this.scene.add(light.target);

      const helperMesh = createLightHelperMesh(lMeta.color);
      helperMesh.position.set(...lMeta.position);
      helperMesh.lookAt(0, 1, 0);
      helperMesh.userData.entityType = 'light';
      helperMesh.userData.entityId = lMeta.id;
      helperMesh.traverse((c) => {
        c.userData.entityType = 'light';
        c.userData.entityId = lMeta.id;
      });
      this.helpersGroup.add(helperMesh);

      store.runtime.lights.set(lMeta.id, { light, helperMesh, lightType: lMeta.lightType || 'directional' });
    }
    this.syncLightsFromState();
  }

  addLight(opts = {}) {
    const idx = store.state.lights.length + 1;
    const id = opts.id || genId('light');
    syncUidCounter(id);
    const angle = ((idx - 1) * 1.15) % (Math.PI * 2);
    const radius = 3.2;
    const pos = opts.position || [
      Number((Math.cos(angle) * radius).toFixed(2)),
      3.1,
      Number((Math.sin(angle) * radius).toFixed(2)),
    ];
    const lightMeta = {
      id,
      name: opts.name || `場景燈光 ${idx}`,
      color: opts.color || '#fff3d6',
      intensity: opts.intensity ?? 2.6,
      position: pos,
      enabled: opts.enabled !== false,
      quality: opts.quality || 'soft',
      lightType: opts.lightType || 'spot',
    };
    store.state.lights.push(lightMeta);
    this._rebuildLights();
    this.selectEntity('light', id);
    store.emit('lights:changed');
    store.emit('inspector:refresh');
    this.commitHistory();
    return id;
  }

  removeLight(lightId) {
    if (store.state.lights.length <= 1) return false;
    const before = store.state.lights.length;
    store.state.lights = store.state.lights.filter((l) => l.id !== lightId);
    if (store.state.lights.length === before) return false;
    if (store.state.selection.type === 'light' && store.state.selection.id === lightId) {
      this.clearSelection(true);
    }
    this._rebuildLights();
    store.emit('lights:changed');
    store.emit('inspector:refresh');
    this.commitHistory();
    return true;
  }

  syncLightsFromState() {
    this.ambientLight.color.set(store.state.ambientLight.color);
    this.ambientLight.intensity = store.state.ambientLight.intensity;
    this.scene.environmentIntensity = store.state.envIntensity;

    // If any light switched between directional and spot, rebuild lights
    for (const lMeta of store.state.lights) {
      const entry = store.runtime.lights.get(lMeta.id);
      if (entry && entry.lightType !== (lMeta.lightType || 'directional')) {
        this._rebuildLights();
        return;
      }
    }

    for (const lMeta of store.state.lights) {
      const entry = store.runtime.lights.get(lMeta.id);
      if (!entry) continue;
      const isSpot = lMeta.lightType === 'spot';
      entry.light.color.set(lMeta.color);
      entry.light.intensity = lMeta.enabled ? (isSpot ? lMeta.intensity * 4 : lMeta.intensity) : 0;
      entry.light.position.set(...lMeta.position);
      if (entry.light.castShadow) {
        const q = lMeta.quality || 'soft';
        entry.light.shadow.radius = q === 'hard' ? 1.0 : q === 'medium' ? 3.2 : 6.5;
      }
      entry.helperMesh.position.set(...lMeta.position);
      entry.helperMesh.lookAt(0, 1, 0);
      entry.helperMesh.visible = lMeta.enabled;
      if (entry.helperMesh.userData.bulbMat) {
        entry.helperMesh.userData.bulbMat.color.set(lMeta.color);
      }
      if (entry.helperMesh.userData.rayMat) {
        entry.helperMesh.userData.rayMat.color.set(lMeta.color);
      }
    }
    if (this.studioWalls) {
      this.studioWalls.visible = Boolean(store.state.overlays.studioWalls);
    }
  }

  applyCameraPreset(shotKey) {
    const cam = store.getActiveCamera();
    if (!cam) return;
    // Find focal subject center (selected object, focusObjectId, or first mannequin)
    let targetCenter = new THREE.Vector3(0, 1.15, 0);
    const focusId = store.state.promptSettings?.focusObjectId || store.getSelectedObjectMeta()?.id;
    const focusObj =
      (focusId && store.state.objects.find((o) => o.id === focusId)) ||
      store.state.objects.find((o) => o.type === 'mannequin') ||
      store.state.objects[0];
    if (focusObj) {
      const rt = store.runtime.objects.get(focusObj.id);
      if (rt?.mesh) {
        const box = new THREE.Box3().setFromObject(rt.mesh);
        if (!box.isEmpty()) {
          box.getCenter(targetCenter);
          if (shotKey === 'cu' || shotKey === 'mcu') {
            targetCenter.y = box.min.y + (box.max.y - box.min.y) * 0.82;
          }
        }
      }
    }
    const tx = targetCenter.x;
    const ty = targetCenter.y;
    const tz = targetCenter.z;

    const presets = {
      cu: { pos: [tx + 0.18, ty + 0.04, tz + 1.35], target: [tx, ty, tz], fov: 28, roll: 0, ap: 1.8 },
      mcu: { pos: [tx + 0.32, ty + 0.02, tz + 1.95], target: [tx, ty - 0.08, tz], fov: 36, roll: 0, ap: 2.0 },
      ms: { pos: [tx + 0.45, ty - 0.15, tz + 2.85], target: [tx, ty - 0.18, tz], fov: 44, roll: 0, ap: 2.8 },
      fs: { pos: [tx + 0.4, 1.45, tz + 4.35], target: [tx, 0.95, tz], fov: 42, roll: 0, ap: 4.0 },
      low: { pos: [tx - 1.35, 0.48, tz + 2.55], target: [tx, ty + 0.08, tz], fov: 56, roll: 0, ap: 2.8 },
      high: { pos: [tx + 1.15, 3.25, tz + 2.45], target: [tx, ty - 0.1, tz], fov: 44, roll: 0, ap: 4.0 },
      ground: { pos: [tx + 0.3, 0.16, tz + 2.15], target: [tx, ty + 0.15, tz], fov: 62, roll: 0, ap: 2.8 },
      dutch: { pos: [tx - 1.15, ty - 0.1, tz + 2.35], target: [tx, ty, tz], fov: 50, roll: -14, ap: 2.0 },
    };
    const p = presets[shotKey];
    if (!p) return;
    cam.position = p.pos.map((v) => Number(v.toFixed(2)));
    cam.target = p.target.map((v) => Number(v.toFixed(2)));
    cam.fov = p.fov;
    cam.roll = p.roll;
    cam.aperture = p.ap;
    this.markCameraEdited(cam.id);
    this.updateCameraHelpers(store.state.timeline.currentTime);
    store.emit('cameras:changed');
    store.emit('inspector:refresh');
    this.commitHistory();
  }

  applyLightPreset(presetKey) {
    const preset = LIGHT_PRESETS[presetKey];
    if (!preset) return;
    store.state.lightPreset = presetKey;
    store.state.ambientLight = { ...preset.ambient };
    store.state.envIntensity = preset.envIntensity;
    store.state.lights = structuredClone(preset.lights);
    if (store.state.backdrop.mode === 'studio' || store.state.backdrop.mode === 'color') {
      store.state.backdrop.color = preset.backdropColor;
    }
    this.stage.setTheme(presetKey === 'highkey');
    this.syncLightsFromState();
    this.applyBackdrop();
    store.emit('lights:changed');
    store.emit('backdrop:changed');
    this.commitHistory();
  }

  // ---------- Backdrop & Environment ----------

  applyBackdrop() {
    const bd = store.state.backdrop;
    if (bd.mode === 'transparent') {
      this.scene.background = null;
      this.renderer.setClearColor(0x000000, 0);
    } else if (bd.mode === 'greenscreen') {
      this.scene.background = new THREE.Color('#00b140');
      this.renderer.setClearColor('#00b140', 1);
    } else if (bd.mode === 'image' && store.runtime.backdropTexture) {
      this.scene.background = store.runtime.backdropTexture;
      this.renderer.setClearColor('#000000', 1);
    } else if (bd.mode === 'hdri' && store.runtime.hdriTexture) {
      this.scene.background = store.runtime.hdriTexture.backgroundTexture;
      this.scene.environment = store.runtime.hdriTexture.environmentTexture;
      this.renderer.setClearColor('#000000', 1);
    } else {
      const col = new THREE.Color(bd.color || '#131722');
      this.scene.background = col;
      this.renderer.setClearColor(col, 1);
    }

    if (bd.mode !== 'hdri') {
      this.scene.environment = store.runtime.hdriTexture
        ? store.runtime.hdriTexture.environmentTexture
        : this.defaultEnvRT.texture;
    }

    if (bd.fogEnabled && bd.mode !== 'transparent' && bd.mode !== 'greenscreen') {
      this.scene.fog = new THREE.FogExp2(bd.fogColor || bd.color, bd.fogDensity);
    } else {
      this.scene.fog = null;
    }
  }

  setBackdropImage(texture, fileName) {
    if (store.runtime.backdropTexture) store.runtime.backdropTexture.dispose();
    store.runtime.backdropTexture = texture;
    store.state.backdrop.mode = 'image';
    store.state.backdrop.imageName = fileName;
    this.applyBackdrop();
    store.emit('backdrop:changed');
  }

  setHDRI(hdriPack, fileName) {
    if (store.runtime.hdriTexture) store.runtime.hdriTexture.dispose();
    store.runtime.hdriTexture = hdriPack;
    store.state.backdrop.mode = 'hdri';
    store.state.backdrop.hdriName = fileName;
    this.applyBackdrop();
    store.emit('backdrop:changed');
  }

  // ---------- Selection & Transform Gizmo ----------

  selectEntity(type, id, jointName = null, opts = {}) {
    store.state.selection = {
      type,
      id,
      jointName,
      ownerType: opts.ownerType || null,
      pathId: opts.pathId || null,
      pointIndex: opts.pointIndex ?? null,
      segIndex: opts.segIndex ?? null,
      markerId: opts.markerId || null,
    };
    if (type === 'object' || type === 'joint' || type === 'ik') {
      store.state.selectedObjectIds = id ? [id] : [];
    } else if (
      (type === 'pathPoint' || type === 'pathSegment' || type === 'pathMarker') &&
      opts.ownerType === 'object'
    ) {
      store.state.selectedObjectIds = id ? [id] : [];
    } else {
      store.state.selectedObjectIds = [];
    }
    this.transform.detach();
    if (this.pivotProxy) this.pivotProxy.visible = false;

    if (store.state.viewMode === 'director') {
      if (type === 'object') {
        const rt = store.runtime.objects.get(id);
        if (rt && !store.state.objectsLocked && !this._isLockedInTree(id)) {
          this.transform.setMode(store.state.transformMode);
          this.transform.attach(rt.mesh);
        }
      } else if (type === 'pathPoint') {
        this.rebuildAllPaths();
        const ownerType = opts.ownerType || 'object';
        const p = this._getPathById(ownerType, id, opts.pathId);
        const key = `${ownerType}:${id}:${p?.id || opts.pathId}`;
        const built = store.runtime.paths.get(key);
        const sym = built?.pointMeshes?.[opts.pointIndex];
        if (sym) {
          this.transform.setMode('translate');
          this.transform.attach(sym);
        }
      } else if (type === 'pathMarker') {
        this.rebuildAllPaths();
        const ownerType = opts.ownerType || 'object';
        const p = this._getPathById(ownerType, id, opts.pathId);
        const key = `${ownerType}:${id}:${p?.id || opts.pathId}`;
        const built = store.runtime.paths.get(key);
        const mkMesh = built?.markerMeshes?.get(opts.markerId);
        if (mkMesh) {
          this.transform.setMode('translate');
          this.transform.attach(mkMesh);
        }
      } else if (type === 'pathSegment') {
        this.rebuildAllPaths();
        const ownerType = opts.ownerType || 'object';
        const p = this._getPathById(ownerType, id, opts.pathId);
        if (p?.points?.length) {
          const pts = p.points;
          const cx = pts.reduce((a, pt) => a + pt[0], 0) / pts.length;
          const cy = pts.reduce((a, pt) => a + pt[1], 0) / pts.length;
          const cz = pts.reduce((a, pt) => a + pt[2], 0) / pts.length;
          this.pathDragProxy.position.set(cx, cy, cz);
          this._pathDragStartPos.set(cx, cy, cz);
          this._pathDragOrigPoints = pts.map((pt) => [...pt]);
          this.transform.setMode('translate');
          this.transform.attach(this.pathDragProxy);
        }
      } else if (type === 'pivot') {
        const rt = store.runtime.objects.get(id);
        if (rt?.mesh) {
          rt.mesh.updateWorldMatrix(true, false);
          rt.mesh.getWorldPosition(this.pivotProxy.position);
          this.pivotProxy.visible = true;
          this.transform.setMode('translate');
          this.transform.attach(this.pivotProxy);
        }
      } else if (type === 'ik') {
        this.pivotProxy.visible = false;
        const rt = store.runtime.objects.get(id);
        if (rt?.mannequin && jointName) {
          rt.mannequin.getEndEffectorWorldPos(jointName, this.ikProxy.position);
          this.transform.setMode('translate');
          this.transform.attach(this.ikProxy);
        }
      } else if (type === 'joint') {
        const rt = store.runtime.objects.get(id);
        const joint = rt?.mannequin?.joints?.[jointName];
        if (joint) {
          this.transform.setMode(jointName === 'hips' ? 'translate' : 'rotate');
          this.transform.attach(joint);
        }
      } else if (type === 'camera') {
        const entry = store.runtime.cameras.get(id);
        if (entry) {
          this.transform.setMode('translate');
          this.transform.attach(entry.helperGroup);
        }
      } else if (type === 'light') {
        const entry = store.runtime.lights.get(id);
        if (entry) {
          this.transform.setMode('translate');
          this.transform.attach(entry.helperMesh);
        }
      }
    }

    this.updateIKHandles();
    if (!opts.silent) {
      store.emit('selection:changed', store.state.selection);
    }
  }

  setSelectedObjects(ids, opts = {}) {
    const unique = [...new Set(ids)].filter((id) => store.state.objects.some((o) => o.id === id));
    if (!unique.length) {
      this.clearSelection(opts.silent);
      return;
    }
    const primaryId = unique[unique.length - 1];
    store.state.selectedObjectIds = unique;
    store.state.selection = { type: 'object', id: primaryId, jointName: null };
    this.transform.detach();
    if (store.state.viewMode === 'director') {
      const rt = store.runtime.objects.get(primaryId);
      if (rt) {
        this.transform.setMode(store.state.transformMode);
        this.transform.attach(rt.mesh);
      }
    }
    if (!opts.silent) {
      store.emit('selection:changed', store.state.selection);
    }
  }

  toggleObjectSelection(id) {
    if (!store.state.objects.some((o) => o.id === id)) return;
    const current = new Set(store.getSelectedObjectIds());
    if (current.has(id)) {
      current.delete(id);
    } else {
      current.add(id);
    }
    this.setSelectedObjects([...current]);
  }

  clearSelection(silent = false) {
    store.state.selection = { type: null, id: null, jointName: null };
    store.state.selectedObjectIds = [];
    this.transform.detach();
    if (this.pivotProxy) this.pivotProxy.visible = false;
    this.updateIKHandles();
    if (!silent) {
      store.emit('selection:changed', store.state.selection);
    }
  }

  _initIKHandles() {
    const limbs = ['head', 'leftHand', 'rightHand', 'leftFoot', 'rightFoot'];
    const sphereGeo = new THREE.SphereGeometry(0.068, 20, 20);
    const ringGeo = new THREE.TorusGeometry(0.095, 0.011, 10, 28);
    for (const limbKey of limbs) {
      const mat = new THREE.MeshBasicMaterial({
        color: '#38bdf8',
        transparent: true,
        opacity: 0.72,
        depthTest: false,
      });
      const sphere = new THREE.Mesh(sphereGeo, mat);
      sphere.renderOrder = 999;
      sphere.userData = { entityType: 'ik', entityId: null, limbKey };

      const ringMat = new THREE.MeshBasicMaterial({
        color: '#e0f2fe',
        transparent: true,
        opacity: 0.85,
        depthTest: false,
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.renderOrder = 998;
      ring.userData = { entityType: 'ik', entityId: null, limbKey };
      sphere.add(ring);

      this.ikHandlesGroup.add(sphere);
      this._ikHandleMeshes[limbKey] = { sphere, ring, mat, ringMat };
    }

    // Clickable glowing emerald joint handles for ALL 15 mannequin joints!
    this._jointHandleMeshes = {};
    const allJoints = [
      'hips', 'spine', 'head',
      'leftUpperArm', 'leftForearm', 'leftHand',
      'rightUpperArm', 'rightForearm', 'rightHand',
      'leftThigh', 'leftShin', 'leftFoot',
      'rightThigh', 'rightShin', 'rightFoot',
    ];
    const jSphereGeo = new THREE.SphereGeometry(0.052, 16, 16);
    const jHitGeo = new THREE.SphereGeometry(0.11, 10, 10);
    const jRingGeo = new THREE.TorusGeometry(0.068, 0.008, 8, 24);
    for (const jKey of allJoints) {
      const mat = new THREE.MeshBasicMaterial({
        color: '#10b981',
        transparent: true,
        opacity: 0.78,
        depthTest: false,
      });
      const sphere = new THREE.Mesh(jSphereGeo, mat);
      sphere.renderOrder = 997;
      sphere.userData = { entityType: 'joint', entityId: null, jointName: jKey };

      const hitMat = new THREE.MeshBasicMaterial({
        transparent: true,
        opacity: 0,
        depthTest: false,
        depthWrite: false,
      });
      const hitSphere = new THREE.Mesh(jHitGeo, hitMat);
      hitSphere.renderOrder = 998;
      hitSphere.userData = { entityType: 'joint', entityId: null, jointName: jKey };
      sphere.add(hitSphere);

      const ringMat = new THREE.MeshBasicMaterial({
        color: '#d1fae5',
        transparent: true,
        opacity: 0.85,
        depthTest: false,
      });
      const ring = new THREE.Mesh(jRingGeo, ringMat);
      ring.renderOrder = 996;
      ring.userData = { entityType: 'joint', entityId: null, jointName: jKey };
      sphere.add(ring);

      this.ikHandlesGroup.add(sphere);
      this._jointHandleMeshes[jKey] = { sphere, hitSphere, ring, mat, ringMat };
    }
  }

  isObjectInPathFreeze(objId, time = store.state.timeline.currentTime) {
    const objMeta = store.state.objects.find((o) => o.id === objId);
    if (!objMeta) return false;
    const objPaths = ensureOwnerPaths(objMeta);
    if (!objPaths.length) return false;
    const pathRes = evaluatePathsAtTime(objPaths, time);
    return Boolean(pathRes?.frozen);
  }

  setOnionSkinEnabled(flag) {
    this.onionSkinEnabled = Boolean(flag);
    this.updateOnionSkinGhost();
  }

  updateOnionSkinGhost() {
    if (!this.onionSkinEnabled || store.state.viewMode !== 'director' || this._isExporting) {
      if (this._onionGhost?.root) this._onionGhost.root.visible = false;
      return;
    }
    const sel = store.state.selection;
    const isManSel =
      (sel.type === 'object' || sel.type === 'ik' || sel.type === 'joint') &&
      sel.id &&
      store.runtime.objects.get(sel.id)?.mannequin;
    if (!isManSel) {
      if (this._onionGhost?.root) this._onionGhost.root.visible = false;
      return;
    }
    const objId = sel.id;
    const curT = Number((store.state.timeline.currentTime || 0).toFixed(2));
    const kfs = (store.state.timeline.keyframes || [])
      .filter((k) => k.targetType === 'object' && k.targetId === objId && k.poseData && k.time < curT - 0.04)
      .sort((a, b) => a.time - b.time);
    const prevKf = kfs.length ? kfs[kfs.length - 1] : null;
    if (!prevKf) {
      if (this._onionGhost?.root) this._onionGhost.root.visible = false;
      return;
    }

    if (!this._onionGhost) {
      this._onionGhost = createMannequin('#38bdf8', { withFingers: false });
      this._onionGhost.root.name = '__onion_skin_ghost__';
      this._onionGhost.root.traverse((c) => {
        if (c.isMesh) {
          c.material = this._onionGhostMat;
          c.castShadow = false;
          c.receiveShadow = false;
          c.raycast = () => {};
        }
      });
      this.helpersGroup.add(this._onionGhost.root);
    }

    this._onionGhost.root.visible = true;
    this._onionGhost.loadPoseData(prevKf.poseData);
    if (Array.isArray(prevKf.position)) this._onionGhost.root.position.set(...prevKf.position);
    if (Array.isArray(prevKf.rotation)) this._onionGhost.root.rotation.set(...prevKf.rotation);
    if (Array.isArray(prevKf.scale)) this._onionGhost.root.scale.set(...prevKf.scale);
  }

  updateIKHandles() {
    this.updateOnionSkinGhost();
    if (!this.ikHandlesGroup) return;
    const sel = store.state.selection;
    const isMannequinTarget =
      store.state.viewMode === 'director' &&
      (sel.type === 'object' || sel.type === 'joint' || sel.type === 'ik') &&
      sel.id;
    const rt = isMannequinTarget ? store.runtime.objects.get(sel.id) : null;

    if (!rt?.mannequin) {
      this.ikHandlesGroup.visible = false;
      return;
    }

    this.ikHandlesGroup.visible = true;
    const ctrlMode = store.state.mannequinControlMode || 'both'; // 'both' | 'joints' | 'ik'
    const ikTipKeys = new Set(['head', 'leftHand', 'rightHand', 'leftFoot', 'rightFoot']);
    const pos = new THREE.Vector3();

    // Update 5 blue IK drag orbs
    const showIkOrbs = ctrlMode === 'both' || ctrlMode === 'ik';
    for (const [limbKey, entry] of Object.entries(this._ikHandleMeshes)) {
      entry.sphere.visible = showIkOrbs;
      if (!showIkOrbs) continue;
      rt.mannequin.getEndEffectorWorldPos(limbKey, pos);
      entry.sphere.position.copy(pos);
      entry.sphere.userData.entityId = sel.id;
      entry.ring.userData.entityId = sel.id;
      entry.ring.lookAt(this.directorCamera.position);

      const isActive = sel.type === 'ik' && sel.jointName === limbKey;
      entry.mat.color.set(isActive ? '#f59e0b' : '#38bdf8');
      entry.mat.opacity = isActive ? 0.92 : 0.62;
      entry.ringMat.color.set(isActive ? '#fef3c7' : '#e0f2fe');
      entry.sphere.scale.setScalar(isActive ? 1.24 : 0.95);
    }

    // Update 15 emerald clickable joint rotation dots
    if (this._jointHandleMeshes) {
      rt.mesh.updateMatrixWorld(true);
      for (const [jKey, entry] of Object.entries(this._jointHandleMeshes)) {
        const jointObj = rt.mannequin.joints?.[jKey];
        const showThisJoint =
          Boolean(jointObj) &&
          (ctrlMode === 'joints' || (ctrlMode === 'both' && !ikTipKeys.has(jKey)));
        entry.sphere.visible = showThisJoint;
        if (!showThisJoint) continue;

        jointObj.getWorldPosition(pos);
        entry.sphere.position.copy(pos);
        entry.sphere.userData.entityId = sel.id;
        if (entry.hitSphere) entry.hitSphere.userData.entityId = sel.id;
        entry.ring.userData.entityId = sel.id;
        entry.ring.lookAt(this.directorCamera.position);

        const isActive = sel.type === 'joint' && sel.jointName === jKey;
        entry.mat.color.set(isActive ? '#facc15' : '#10b981');
        entry.mat.opacity = isActive ? 0.95 : 0.72;
        entry.ringMat.color.set(isActive ? '#fef9c3' : '#d1fae5');
        entry.sphere.scale.setScalar(isActive ? 1.3 : 0.9);
      }
    }

    // Keep IK gizmo proxy synced to actual limb tip when not actively dragging
    if (sel.type === 'ik' && sel.jointName && !this.transform.dragging) {
      rt.mannequin.getEndEffectorWorldPos(sel.jointName, this.ikProxy.position);
    }
  }

  _initGizmoAxisMaterials() {
    const gizmoGroups = this.transform?._gizmo?.gizmo;
    if (!gizmoGroups) return;
    for (const modeGroup of Object.values(gizmoGroups)) {
      modeGroup.traverse((child) => {
        if (!child.material || !child.material.color) return;
        // Clone shared materials so each handle can be recolored independently
        child.material = child.material.clone();
        child.userData._origHex = child.material.color.getHex();
      });
    }
  }

  applyCoordSystemGizmo() {
    const gizmoGroups = this.transform?._gizmo?.gizmo;
    if (!gizmoGroups) return;
    const zUp = store.state.coordSystem === 'z-up';
    for (const modeGroup of Object.values(gizmoGroups)) {
      modeGroup.traverse((child) => {
        if (!child.material || child.userData._origHex === undefined) return;
        let hex = child.userData._origHex;
        if (zUp) {
          // Swap Green (Three.js Y-up) <-> Blue (Three.js Z-depth) so Z=Blue is Up and Y=Green is Front/Back
          if (hex === 0x00ff00) hex = 0x0000ff;
          else if (hex === 0x0000ff) hex = 0x00ff00;
        }
        child.material.color.setHex(hex);
        child.material._color = child.material.color.clone();
      });
    }
  }

  setCoordSystem(coordSystem) {
    store.state.coordSystem = coordSystem === 'y-up' ? 'y-up' : 'z-up';
    this.applyCoordSystemGizmo();
    store.emit('coordSystem:changed', store.state.coordSystem);
  }

  /**
   * Snap free Director Camera cleanly to a cardinal view (front / back / left / right / top / iso).
   */
  snapDirectorView(dir) {
    const target = this.orbit.target.clone();
    const dist = Math.max(2.2, this.directorCamera.position.distanceTo(target));
    const offsets = {
      front: new THREE.Vector3(0, 0.35, dist),
      back: new THREE.Vector3(0, 0.35, -dist),
      right: new THREE.Vector3(dist, 0.35, 0),
      left: new THREE.Vector3(-dist, 0.35, 0),
      top: new THREE.Vector3(0, dist, 0.01),
      bottom: new THREE.Vector3(0, -dist, 0.01),
      iso: new THREE.Vector3(dist * 0.65, dist * 0.45, dist * 0.72),
    };
    const off = offsets[dir] || offsets.iso;
    this.directorCamera.position.copy(target).add(off);
    this.directorCamera.lookAt(target);
    this.orbit.update();
  }

  setTransformMode(mode) {
    store.state.transformMode = mode;
    const sel = store.state.selection;
    if (sel.type === 'object') {
      this.transform.setMode(mode);
    } else if (sel.type === 'joint') {
      // Hips supports both translate (crouch/lift) and rotate; limbs switch to IK when W is pressed
      const jointToIk = {
        head: 'head',
        leftForearm: 'leftHand',
        rightForearm: 'rightHand',
        leftShin: 'leftFoot',
        rightShin: 'rightFoot',
      };
      if (mode === 'translate' && jointToIk[sel.jointName]) {
        this.selectEntity('ik', sel.id, jointToIk[sel.jointName]);
      } else if (sel.jointName === 'hips' && (mode === 'translate' || mode === 'rotate')) {
        this.transform.setMode(mode);
      } else if (mode === 'rotate') {
        this.transform.setMode('rotate');
      }
    } else if (sel.type === 'ik' && mode === 'rotate') {
      const ikToJoint = {
        head: 'head',
        leftHand: 'leftForearm',
        rightHand: 'rightForearm',
        leftFoot: 'leftShin',
        rightFoot: 'rightShin',
      };
      if (ikToJoint[sel.jointName]) {
        this.selectEntity('joint', sel.id, ikToJoint[sel.jointName]);
      }
    }
    store.emit('transformMode:changed', mode);
  }

  _syncFromTransformedTarget() {
    const sel = store.state.selection;
    if (sel.type === 'pathSegment') {
      const ownerType = sel.ownerType || 'object';
      const p = this._getPathById(ownerType, sel.id, sel.pathId);
      if (p?.points && this._pathDragOrigPoints) {
        const dx = this.pathDragProxy.position.x - this._pathDragStartPos.x;
        const dy = this.pathDragProxy.position.y - this._pathDragStartPos.y;
        const dz = this.pathDragProxy.position.z - this._pathDragStartPos.z;
        p.points = this._pathDragOrigPoints.map((pt) => [
          Number((pt[0] + dx).toFixed(2)),
          Number((pt[1] + dy).toFixed(2)),
          Number((pt[2] + dz).toFixed(2)),
        ]);
        this.rebuildAllPaths();
        store.emit('inspector:refresh');
      }
      return;
    }
    if (sel.type === 'pathMarker') {
      const ownerType = sel.ownerType || 'object';
      const p = this._getPathById(ownerType, sel.id, sel.pathId);
      const built = store.runtime.paths.get(`${ownerType}:${sel.id}:${p?.id || sel.pathId}`);
      const mkMesh = built?.markerMeshes?.get(sel.markerId);
      const mk = p?.markers?.find((m) => m.id === sel.markerId);
      if (p && mk && mkMesh) {
        mk.tInSeg = projectPointOntoSegment(p, mk.segIndex, mkMesh.position);
        store.emit('inspector:refresh');
      }
      return;
    }
    if (sel.type === 'pathPoint') {
      const ownerType = sel.ownerType || 'object';
      const p = this._getPathById(ownerType, sel.id, sel.pathId);
      const built = store.runtime.paths.get(`${ownerType}:${sel.id}:${p?.id || sel.pathId}`);
      const sphere = built?.pointMeshes?.[sel.pointIndex];
      if (p?.points?.[sel.pointIndex] && sphere) {
        p.points[sel.pointIndex] = [
          Number(sphere.position.x.toFixed(2)),
          Number(sphere.position.y.toFixed(2)),
          Number(sphere.position.z.toFixed(2)),
        ];
        const nextBuilt = buildPathVisualGroup(ownerType, sel.id, p, sel);
        for (let i = built.group.children.length - 1; i >= 0; i--) {
          const ch = built.group.children[i];
          if (ch !== sphere) {
            built.group.remove(ch);
          }
        }
        for (const ch of [...nextBuilt.group.children]) {
          if (ch.userData?.entityType === 'pathPoint' && ch.userData?.pointIndex === sel.pointIndex) {
            continue;
          }
          built.group.add(ch);
        }
        store.emit('inspector:refresh');
      }
      return;
    }
    if (sel.type === 'ik') {
      const objMeta = store.getSelectedObjectMeta();
      const rt = sel.id ? store.runtime.objects.get(sel.id) : null;
      if (rt?.mannequin && sel.jointName) {
        rt.mannequin.solveLimbIK(sel.jointName, this.ikProxy.position);
        if (objMeta) objMeta.pose = 'custom';
      }
      return;
    }
    if (sel.type === 'object' && this.transform.mode === 'rotate') {
      this.syncPathYawOffsetFromMesh(sel.id);
      return;
    }
    if (sel.type === 'camera') {
      const camMeta = store.getSelectedCameraMeta();
      const entry = store.runtime.cameras.get(sel.id);
      if (camMeta && entry) {
        camMeta.position = [
          Number(entry.helperGroup.position.x.toFixed(2)),
          Number(entry.helperGroup.position.y.toFixed(2)),
          Number(entry.helperGroup.position.z.toFixed(2)),
        ];
        this.markCameraEdited(camMeta.id);
        entry.helperGroup.lookAt(...camMeta.target);
        store.emit('inspector:refresh');
      }
    } else if (sel.type === 'light') {
      const lMeta = store.getSelectedLightMeta();
      const entry = store.runtime.lights.get(sel.id);
      if (lMeta && entry) {
        lMeta.position = [
          Number(entry.helperMesh.position.x.toFixed(2)),
          Number(entry.helperMesh.position.y.toFixed(2)),
          Number(entry.helperMesh.position.z.toFixed(2)),
        ];
        this.syncLightsFromState();
        store.emit('inspector:refresh');
      }
    } else if (sel.type === 'object' || sel.type === 'joint') {
      store.emit('inspector:refresh');
    }
  }

  setBrushMode(enabled) {
    this.brush.enabled = Boolean(enabled);
    this.brush.drawing = false;
    this._clearBrushPreview();
    if (this.brush.enabled) {
      this.transform.detach();
      this.canvas.style.cursor = 'crosshair';
    } else {
      this.canvas.style.cursor = '';
      this.orbit.enabled = true;
    }
    store.emit('brush:changed', this.brush);
  }

  _clearBrushPreview() {
    if (this.brush.previewLine) {
      this.scene.remove(this.brush.previewLine);
      this._disposeObject3D(this.brush.previewLine);
      this.brush.previewLine = null;
    }
  }

  _sampleBrushPoint(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const nx = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ny = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera({ x: nx, y: ny }, this.directorCamera);

    // Raycast against visible non-stroke scene objects first
    const hits = this.raycaster.intersectObjects(this.objectsGroup.children, true);
    for (const h of hits) {
      if (!h.object || h.object.userData?.isEmptyVisual) continue;
      const oid = h.object.userData?.ownerObjectId || h.object.userData?.entityId;
      const meta = oid ? store.state.objects.find((o) => o.id === oid) : null;
      if (meta && meta.type === 'stroke') continue;
      if (meta && !this._isVisibleInTree(meta.id)) continue;
      const pt = h.point.clone();
      if (h.face?.normal) {
        const nWorld = h.face.normal.clone().transformDirection(h.object.matrixWorld).normalize();
        pt.addScaledVector(nWorld, 0.005);
      }
      return { point: pt, targetObjId: oid || null };
    }

    // Fallback: draw on a virtual plane 3.5m in front of directorCamera (great for effects/speed lines)
    const camDir = new THREE.Vector3();
    this.directorCamera.getWorldDirection(camDir);
    const planePoint = this.directorCamera.position.clone().addScaledVector(camDir, 3.5);
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(camDir.clone().negate(), planePoint);
    const out = new THREE.Vector3();
    if (this.raycaster.ray.intersectPlane(plane, out)) {
      return { point: out, targetObjId: null };
    }
    return null;
  }

  setMannequinHandGesture(objId, side, gestureKey) {
    const rt = store.runtime.objects.get(objId);
    if (!rt?.mannequin) return;
    rt.mannequin.setHandGesture(side, gestureKey);
    store.emit('selection:changed', store.state.selection);
    this.commitHistory();
  }

  mirrorMannequinPose(objId, mode = 'swap') {
    const rt = store.runtime.objects.get(objId);
    if (!rt?.mannequin) return;
    rt.mannequin.mirrorPose(mode);
    this.updateIKHandles();
    store.emit('selection:changed', store.state.selection);
    this.commitHistory();
  }

  lookMannequinHeadAt(objId, targetSpec) {
    const rt = store.runtime.objects.get(objId);
    if (!rt?.mannequin) return false;
    let worldPos = null;
    if (targetSpec === '__active_camera__') {
      const cam = store.getActiveCamera();
      if (cam?.position) worldPos = new THREE.Vector3(...cam.position);
    } else if (targetSpec === '__director_camera__') {
      worldPos = this.directorCamera.position.clone();
    } else if (targetSpec && store.runtime.objects.has(targetSpec)) {
      const targetRt = store.runtime.objects.get(targetSpec);
      if (targetRt?.mannequin?.joints?.head) {
        targetRt.mesh.updateMatrixWorld(true);
        worldPos = targetRt.mannequin.joints.head.getWorldPosition(new THREE.Vector3());
        worldPos.y += 0.16;
      } else if (targetRt?.mesh) {
        targetRt.mesh.updateMatrixWorld(true);
        const b = new THREE.Box3().setFromObject(targetRt.mesh);
        worldPos = b.isEmpty() ? targetRt.mesh.getWorldPosition(new THREE.Vector3()) : b.getCenter(new THREE.Vector3());
      }
    }
    if (!worldPos) return false;
    const ok = rt.mannequin.lookAtWorldPoint(worldPos);
    if (ok) {
      this.updateIKHandles();
      store.emit('selection:changed', store.state.selection);
      this.commitHistory();
    }
    return ok;
  }

  _bindViewportSelection() {
    this._ikDirectDrag = null;
    this.touchIKMode = Boolean(window.matchMedia?.('(pointer: coarse)')?.matches);

    // Prevent browser context menu on canvas so right-click dragging joints works smoothly
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    const endIkDirectDrag = (shouldCommit = true) => {
      if (!this._ikDirectDrag) return;
      const moved = this._ikDirectDrag.moved;
      this._ikDirectDrag = null;
      this.orbit.enabled = true;
      this.transform.enabled = true;
      if (shouldCommit && moved) {
        this.commitHistory();
        store.emit('selection:changed', store.state.selection);
      }
    };

    this.canvas.addEventListener('pointerdown', (e) => {
      this._pointerDownPos = { x: e.clientX, y: e.clientY };
      if (this.brush.enabled && e.button === 0 && store.state.viewMode === 'director') {
        const hit = this._sampleBrushPoint(e.clientX, e.clientY);
        if (hit) {
          this.orbit.enabled = false;
          this.brush.drawing = true;
          this.brush.points = [hit.point];
          this.brush.targetObjId = hit.targetObjId;
          this._clearBrushPreview();
        }
        return;
      }

      // RIGHT-CLICK (button === 2) — or LEFT/TOUCH drag when Touch IK Mode is ON — on ANY blue IK orb or emerald 15-joint ball = direct puppet drag!
      // When Touch IK Mode is OFF, left-click stays completely free for selecting & moving the WHOLE mannequin!
      const allowDirectIk = e.button === 2 || (this.touchIKMode && e.button === 0 && e.isPrimary !== false);
      if (
        !this.brush.enabled &&
        allowDirectIk &&
        store.state.viewMode === 'director' &&
        !this.transform.dragging &&
        this.ikHandlesGroup.visible
      ) {
        const rect = this.canvas.getBoundingClientRect();
        const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        const ny = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        this.raycaster.setFromCamera({ x: nx, y: ny }, this.directorCamera);
        const ikHits = this.raycaster
          .intersectObjects(this.ikHandlesGroup.children, true)
          .filter((h) => h.object.visible && (!h.object.parent || h.object.parent.visible));
        if (ikHits.length > 0) {
          const h = ikHits[0].object;
          const et = h.userData.entityType;
          const objId = h.userData.entityId;
          const rt = store.runtime.objects.get(objId);
          if (rt?.mannequin && (et === 'ik' || (et === 'joint' && h.userData.jointName))) {
            const isIk = et === 'ik';
            const limbKey = isIk ? h.userData.limbKey : h.userData.jointName;
            const startPos = new THREE.Vector3();
            if (isIk) {
              rt.mannequin.getEndEffectorWorldPos(limbKey, startPos);
              this.selectEntity('ik', objId, limbKey);
            } else {
              rt.mesh.updateMatrixWorld(true);
              rt.mannequin.joints[limbKey]?.getWorldPosition(startPos);
              this.selectEntity('joint', objId, limbKey);
            }
            const camDir = new THREE.Vector3();
            this.directorCamera.getWorldDirection(camDir);
            const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(camDir, startPos);
            this._ikDirectDrag = {
              objId,
              limbKey,
              isIk,
              plane,
              camDir,
              currentPos: startPos.clone(),
              lastClientY: e.clientY,
              moved: false,
            };
            this.orbit.enabled = false;
            this.transform.enabled = false;
            e.preventDefault();
            e.stopImmediatePropagation();
          }
        }
      }
    }, { capture: true });

    window.addEventListener('pointermove', (e) => {
      if (this._ikDirectDrag) {
        const d = this._ikDirectDrag;
        const rt = store.runtime.objects.get(d.objId);
        if (!rt?.mannequin) return;
        const moveDist = Math.hypot(e.clientX - this._pointerDownPos.x, e.clientY - this._pointerDownPos.y);
        if (moveDist > 3) d.moved = true;
        if (!d.moved) return;

        if (e.shiftKey) {
          // Shift + drag vertically pushes/pulls limb along camera depth axis
          const dy = (d.lastClientY - e.clientY) * 0.008;
          d.currentPos.addScaledVector(d.camDir, dy);
          d.plane.setFromNormalAndCoplanarPoint(d.camDir, d.currentPos);
        } else {
          const rect = this.canvas.getBoundingClientRect();
          const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
          const ny = -((e.clientY - rect.top) / rect.height) * 2 + 1;
          this.raycaster.setFromCamera({ x: nx, y: ny }, this.directorCamera);
          const hitPt = new THREE.Vector3();
          if (this.raycaster.ray.intersectPlane(d.plane, hitPt)) {
            d.currentPos.copy(hitPt);
          }
        }
        d.lastClientY = e.clientY;
        if (d.isIk) {
          rt.mannequin.solveLimbIK(d.limbKey, d.currentPos);
          this.ikProxy.position.copy(d.currentPos);
        } else {
          rt.mannequin.solveJointDrag(d.limbKey, d.currentPos);
        }
        this.updateIKHandles();
        return;
      }

      if (!this.brush.enabled || !this.brush.drawing) return;
      const hit = this._sampleBrushPoint(e.clientX, e.clientY);
      if (!hit) return;
      const last = this.brush.points[this.brush.points.length - 1];
      if (!last || last.distanceTo(hit.point) >= Math.max(0.012, this.brush.radius * 1.4)) {
        this.brush.points.push(hit.point);
        this._clearBrushPreview();
        const geom = new THREE.BufferGeometry().setFromPoints(this.brush.points);
        const mat = new THREE.LineBasicMaterial({ color: this.brush.color });
        this.brush.previewLine = new THREE.Line(geom, mat);
        this.scene.add(this.brush.previewLine);
      }
    });

    window.addEventListener('pointerup', (e) => {
      if (this._ikDirectDrag && (e.button === 2 || e.button === 0 || e.buttons === 0)) {
        endIkDirectDrag(true);
      }
    });
    window.addEventListener('pointercancel', () => endIkDirectDrag(true));
    window.addEventListener('blur', () => endIkDirectDrag(true));

    this.canvas.addEventListener('pointerup', (e) => {
      if (this.brush.enabled && this.brush.drawing && e.button === 0) {
        this.brush.drawing = false;
        this.orbit.enabled = true;
        this._clearBrushPreview();
        const pts = this.brush.points;
        const targetId = this.brush.targetObjId;
        this.brush.points = [];
        this.brush.targetObjId = null;
        if (pts.length >= 2) {
          let localPts = pts.map((p) => [Number(p.x.toFixed(4)), Number(p.y.toFixed(4)), Number(p.z.toFixed(4))]);
          if (targetId && store.runtime.objects.has(targetId)) {
            const pMesh = store.runtime.objects.get(targetId).mesh;
            pMesh.updateWorldMatrix(true, false);
            localPts = pts.map((p) => {
              const lp = pMesh.worldToLocal(p.clone());
              return [Number(lp.x.toFixed(4)), Number(lp.y.toFixed(4)), Number(lp.z.toFixed(4))];
            });
          }
          const curT = Number((store.state.timeline.currentTime || 0).toFixed(2));
          const durMax = store.state.timeline.duration || 8;
          const strokeId = this.addSurfaceStroke(localPts, {
            parentId: targetId || null,
            color: this.brush.color,
            radius: this.brush.radius,
            showStart: this.brush.fromCurrentTime ? curT : 0,
            showEnd: durMax,
          });
          if (strokeId) {
            this.evaluateAtTime(curT, 0, false, true);
          }
        }
        return;
      }
      if (this.brush.enabled) return;
      if (e.button !== 0) return;
      if (store.state.viewMode !== 'director') return;
      if (this.transform.dragging) return;

      const dist = Math.hypot(e.clientX - this._pointerDownPos.x, e.clientY - this._pointerDownPos.y);
      if (dist > 5) return; // Was orbit drag

      const rect = this.canvas.getBoundingClientRect();
      const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      this.raycaster.setFromCamera({ x: nx, y: ny }, this.directorCamera);

      // Priority 1: IK Handles (blue) & All-15 Joint Handles (emerald)
      if (this.ikHandlesGroup.visible) {
        const ikHits = this.raycaster
          .intersectObjects(this.ikHandlesGroup.children, true)
          .filter((h) => h.object.visible && (!h.object.parent || h.object.parent.visible));
        if (ikHits.length > 0) {
          const h = ikHits[0].object;
          if (h.userData.entityType === 'ik') {
            this.selectEntity('ik', h.userData.entityId, h.userData.limbKey);
            return;
          }
          if (h.userData.entityType === 'joint' && h.userData.jointName) {
            this.selectEntity('joint', h.userData.entityId, h.userData.jointName);
            return;
          }
        }
      }

      // Priority 2: 3D Path Symbols (○/●/▶, Hold ▮, Freeze ▯) & Path Segments (single-click = move whole path)
      if (this.pathsGroup.visible) {
        const pathHits = this.raycaster.intersectObjects(this.pathsGroup.children, true);
        const symHit = pathHits.find(
          (h) => h.object.userData?.entityType === 'pathPoint' || h.object.userData?.entityType === 'pathMarker'
        );
        if (symHit) {
          const u = symHit.object.userData;
          if (u.entityType === 'pathPoint') {
            this.selectEntity('pathPoint', u.entityId, null, {
              ownerType: u.ownerType,
              pathId: u.pathId,
              pointIndex: u.pointIndex,
            });
          } else {
            this.selectEntity('pathMarker', u.entityId, null, {
              ownerType: u.ownerType,
              pathId: u.pathId,
              markerId: u.markerId,
              segIndex: u.segIndex,
            });
          }
          return;
        }
        const segHit = pathHits.find((h) => h.object.userData?.entityType === 'pathSegment');
        if (segHit) {
          const u = segHit.object.userData;
          this.selectEntity('pathSegment', u.entityId, null, {
            ownerType: u.ownerType,
            pathId: u.pathId,
            segIndex: u.segIndex,
          });
          return;
        }
      }

      // Priority 3: Scene Objects & Mannequins vs Camera/Light Bodies (Frustum lines & hidden objects are non-pickable!)
      const isVisibleInTree = (node) => {
        let curr = node;
        while (curr) {
          if (curr.visible === false) return false;
          curr = curr.parent;
        }
        return true;
      };
      const objHits = this.raycaster
        .intersectObjects(this.objectsGroup.children, true)
        .filter((h) => {
          if (!isVisibleInTree(h.object)) return false;
          const oid = h.object.userData?.ownerObjectId;
          if (oid && this._isLockedInTree(oid)) return false;
          return true;
        });
      const helperHits = store.state.overlays.helpers
        ? this.raycaster
            .intersectObjects(this.helpersGroup.children, true)
            .filter((h) => isVisibleInTree(h.object))
        : [];

      // Choose the closest real hit, favoring objects unless the user clicked directly on a closer camera/light body
      let hitObj = null;
      if (objHits.length > 0 && helperHits.length > 0) {
        hitObj = helperHits[0].distance + 0.15 < objHits[0].distance ? helperHits[0].object : objHits[0].object;
      } else if (objHits.length > 0) {
        hitObj = objHits[0].object;
      } else if (helperHits.length > 0) {
        hitObj = helperHits[0].object;
      }

      if (!hitObj) {
        this.clearSelection();
        return;
      }

      if (hitObj.userData.entityType === 'camera') {
        this.selectEntity('camera', hitObj.userData.entityId);
        return;
      }
      if (hitObj.userData.entityType === 'light') {
        this.selectEntity('light', hitObj.userData.entityId);
        return;
      }
      if (hitObj.userData.ownerObjectId) {
        const ownerId = hitObj.userData.ownerObjectId;
        const clickedMeta = store.state.objects.find((o) => o.id === ownerId);
        const parentMeta = clickedMeta?.parentId
          ? store.state.objects.find((o) => o.id === clickedMeta.parentId)
          : null;
        const targetId =
          !e.altKey && parentMeta?.type === 'group' ? store.getTopLevelGroupId(ownerId) : ownerId;
        if (e.ctrlKey || e.metaKey || e.shiftKey) {
          this.toggleObjectSelection(targetId);
        } else {
          // Left-clicking the mannequin body ALWAYS selects the WHOLE mannequin so you can move it effortlessly!
          // (Use green/blue joint orbs to select or right-click drag individual joints.)
          this.selectEntity('object', targetId);
        }
      }
    });

    // Rule 2: Double-click a path segment or Hold/Freeze marker to enter seconds directly!
    this.canvas.addEventListener('dblclick', (e) => {
      if (store.state.viewMode !== 'director' || !this.pathsGroup.visible) return;
      const rect = this.canvas.getBoundingClientRect();
      const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      this.raycaster.setFromCamera({ x: nx, y: ny }, this.directorCamera);
      const hits = this.raycaster.intersectObjects(this.pathsGroup.children, true);
      if (!hits.length) return;

      const mkHit = hits.find((h) => h.object.userData?.entityType === 'pathMarker');
      if (mkHit) {
        const u = mkHit.object.userData;
        store.emit('path:editMarkerDuration', {
          clientX: e.clientX,
          clientY: e.clientY,
          ownerType: u.ownerType,
          ownerId: u.entityId,
          pathId: u.pathId,
          markerId: u.markerId,
        });
        return;
      }
      const segHit = hits.find((h) => h.object.userData?.entityType === 'pathSegment');
      if (segHit) {
        const u = segHit.object.userData;
        store.emit('path:editDuration', {
          clientX: e.clientX,
          clientY: e.clientY,
          ownerType: u.ownerType,
          ownerId: u.entityId,
          pathId: u.pathId,
          segIndex: u.segIndex,
        });
      }
    });

    // Right-click on any 3D path segment or symbol -> context menu (Add Node ● / Hold ▮ / Freeze ▯ / Delete)
    this.canvas.addEventListener('contextmenu', (e) => {
      if (store.state.viewMode !== 'director' || !this.pathsGroup.visible) return;
      const rect = this.canvas.getBoundingClientRect();
      const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      this.raycaster.setFromCamera({ x: nx, y: ny }, this.directorCamera);
      const hits = this.raycaster.intersectObjects(this.pathsGroup.children, true);
      if (!hits.length) return;

      const symHit = hits.find(
        (h) => h.object.userData?.entityType === 'pathPoint' || h.object.userData?.entityType === 'pathMarker'
      );
      if (symHit) {
        e.preventDefault();
        const u = symHit.object.userData;
        store.emit('path:contextMenu', {
          clientX: e.clientX,
          clientY: e.clientY,
          hitType: u.entityType,
          ownerType: u.ownerType,
          ownerId: u.entityId,
          pathId: u.pathId,
          pointIndex: u.pointIndex,
          markerId: u.markerId,
          segIndex: u.segIndex,
          hitPoint: symHit.point.clone(),
        });
        return;
      }
      const segHit = hits.find((h) => h.object.userData?.entityType === 'pathSegment');
      if (segHit) {
        e.preventDefault();
        const u = segHit.object.userData;
        store.emit('path:contextMenu', {
          clientX: e.clientX,
          clientY: e.clientY,
          hitType: 'pathSegment',
          ownerType: u.ownerType,
          ownerId: u.entityId,
          pathId: u.pathId,
          segIndex: u.segIndex,
          hitPoint: segHit.point.clone(),
        });
      }
    });
  }

  // ---------- Scene Evaluation at Time t ----------

  /**
   * Deterministically evaluate scene objects, animations, camera cuts, and program camera at time `t`.
   */
  /**
   * When the user rotates an object/group that is currently on a `followCurve` 3D path
   * (via E rotation gizmo or Inspector Rotation inputs), automatically capture the angle
   * difference into `path.yawOffsetDeg` so the object stays aligned at the user's chosen facing!
   */
  syncPathYawOffsetFromMesh(objId) {
    const objMeta = store.state.objects.find((o) => o.id === objId);
    const rt = store.runtime.objects.get(objId);
    if (!objMeta || !rt?.mesh) return;
    const objPaths = ensureOwnerPaths(objMeta);
    if (!objPaths.length) return;
    const t = store.state.timeline.currentTime || 0;
    const pathRes = evaluatePathsAtTime(objPaths, t);
    if (!pathRes || !pathRes.path?.followCurve || !pathRes.tangent || pathRes.tangent.lengthSq() < 1e-6) {
      return;
    }
    let baseYaw = Math.atan2(pathRes.tangent.x, pathRes.tangent.z);
    const pNode = rt.mesh.parent;
    if (pNode && pNode !== this.objectsGroup && pNode !== this.scene) {
      pNode.updateWorldMatrix(true, false);
      pNode.getWorldQuaternion(this._scratchParentQuat).invert();
      const localTan = this._scratchLocalTan.copy(pathRes.tangent).applyQuaternion(this._scratchParentQuat);
      baseYaw = Math.atan2(localTan.x, localTan.z);
    }
    if (!Number.isFinite(baseYaw)) return;
    let diffDeg = (rt.mesh.rotation.y - baseYaw) / DEG;
    while (diffDeg > 180) diffDeg -= 360;
    while (diffDeg < -180) diffDeg += 360;
    pathRes.path.yawOffsetDeg = Number(diffDeg.toFixed(1));
  }

  evaluateAtTime(time, dt = 0, deterministic = false, forceKeyframes = false) {
    const applyKeyframes = deterministic || store.state.timeline.playing || forceKeyframes;
    if (applyKeyframes) {
      this._dirtyCameraIds.clear();
    }

    // 1. Apply object keyframes, 3D paths, procedural actions & timed opacity clips
    const opacityCache = new Map();
    for (const objMeta of store.state.objects) {
      const rt = store.runtime.objects.get(objMeta.id);
      if (!rt) continue;
      if (objMeta.type === 'stroke') {
        const s0 = objMeta.showStart ?? 0;
        const s1 = objMeta.showEnd ?? (store.state.timeline.duration || 8);
        rt.mesh.visible = objMeta.visible !== false && time >= s0 - 1e-4 && time <= s1 + 1e-4;
      } else if (objMeta.type === 'gif') {
        updateGifPlaneAtTime(rt, objMeta, time);
      } else if (objMeta.type === 'vfx') {
        updateVfxAtTime(rt, objMeta, time);
      }
      const effOpacity = this._computeEffectiveOpacityPct(objMeta, time, opacityCache);
      this._applyMeshOpacity(objMeta, rt, effOpacity);

      let appliedKf = false;
      let appliedKfPose = false;
      if (applyKeyframes) {
        const kf = sampleTargetKeyframes('object', objMeta.id, time);
        const isDraggingThis =
          !deterministic &&
          this.transform.dragging &&
          (store.state.selection.type === 'object' ||
            store.state.selection.type === 'joint' ||
            store.state.selection.type === 'ik') &&
          store.state.selection.id === objMeta.id;
        if (kf && !isDraggingThis) {
          appliedKf = true;
          rt.mesh.position.set(...kf.position);
          rt.mesh.rotation.set(...kf.rotation);
          rt.mesh.scale.set(...kf.scale);
          if (kf.poseData && rt.mannequin) {
            rt.mannequin.loadPoseData(kf.poseData);
            appliedKfPose = true;
          }
          if (kf.vrmPoseData && rt.vrmController) {
            rt.vrmController.loadPoseData(kf.vrmPoseData);
          }
        }
      }

      // 1b. Evaluate multiple timed 3D spatial paths for this object
      // - Inside an active path [start, end]: path drives position/rotation
      // - In a gap between paths: if user placed keyframes, keyframes win;
      //   otherwise gapMode ('hold' default = stay at previous path end, 'bridge' = smooth bridge, 'free' = untouched)
      let effectiveAnimTime = time;
      let isFrozenByPath = false;
      let isOnActivePath = false;
      let isMovingOnPath = false;
      let activeMarkerWindow = null;
      const objPaths = ensureOwnerPaths(objMeta);
      if (objPaths.length > 0) {
        const isDraggingObj =
          !deterministic &&
          this.transform.dragging &&
          store.state.selection.type === 'object' &&
          store.state.selection.id === objMeta.id;
        if (!isDraggingObj) {
          const applyWorldPathPose = (worldPos, tangent, followCurve, yawOffsetDeg = 0) => {
            const yawOffRad = (yawOffsetDeg || 0) * DEG;
            const pNode = rt.mesh.parent;
            const hasParent = pNode && pNode !== this.objectsGroup && pNode !== this.scene;
            if (hasParent) {
              pNode.updateWorldMatrix(true, false);
              const localPos = this._scratchWorldPos.copy(worldPos);
              pNode.worldToLocal(localPos);
              rt.mesh.position.copy(localPos);
              if (followCurve && tangent && tangent.lengthSq() > 1e-6) {
                pNode.getWorldQuaternion(this._scratchParentQuat).invert();
                const localTan = this._scratchLocalTan.copy(tangent).applyQuaternion(this._scratchParentQuat);
                const yaw = Math.atan2(localTan.x, localTan.z) + yawOffRad;
                if (Number.isFinite(yaw)) rt.mesh.rotation.y = yaw;
              }
            } else {
              rt.mesh.position.copy(worldPos);
              if (followCurve && tangent && tangent.lengthSq() > 1e-6) {
                const yaw = Math.atan2(tangent.x, tangent.z) + yawOffRad;
                if (Number.isFinite(yaw)) rt.mesh.rotation.y = yaw;
              }
            }
          };

          const pathRes = evaluatePathsAtTime(objPaths, time);
          if (pathRes) {
            isOnActivePath = true;
            isMovingOnPath = !pathRes.pausedMove;
            applyWorldPathPose(
              pathRes.position,
              pathRes.tangent,
              pathRes.path.followCurve,
              pathRes.path.yawOffsetDeg || 0
            );
            effectiveAnimTime = pathRes.frozenAnimTime;
            isFrozenByPath = Boolean(pathRes.frozen);
            if (pathRes.markerStartTime !== undefined && pathRes.markerEndTime !== undefined) {
              activeMarkerWindow = {
                start: pathRes.markerStartTime,
                end: pathRes.markerEndTime,
              };
            }
          } else if (applyKeyframes) {
            const gapRes = evaluatePathsGapFallback(objPaths, time, objMeta.pathGapMode || 'hold');
            if (gapRes) {
              const objKfs = (store.state.timeline.keyframes || [])
                .filter((k) => k.targetType === 'object' && k.targetId === objMeta.id)
                .sort((a, b) => a.time - b.time);

              // Helper to compute exact local position + rotation quaternion at path boundary
              const computeBoundaryLocal = (bPos, bTan, followCurve, yawOffsetDeg, fallbackRot) => {
                const pNode = rt.mesh.parent;
                const hasParent = pNode && pNode !== this.objectsGroup && pNode !== this.scene;
                const lPos = bPos.clone();
                let lYaw = fallbackRot ? fallbackRot[1] : rt.mesh.rotation.y;
                if (hasParent) {
                  pNode.updateWorldMatrix(true, false);
                  pNode.worldToLocal(lPos);
                  if (followCurve && bTan && bTan.lengthSq() > 1e-6) {
                    pNode.getWorldQuaternion(this._scratchParentQuat).invert();
                    const localTan = this._scratchLocalTan.copy(bTan).applyQuaternion(this._scratchParentQuat);
                    const y = Math.atan2(localTan.x, localTan.z) + (yawOffsetDeg || 0) * DEG;
                    if (Number.isFinite(y)) lYaw = y;
                  }
                } else if (followCurve && bTan && bTan.lengthSq() > 1e-6) {
                  const y = Math.atan2(bTan.x, bTan.z) + (yawOffsetDeg || 0) * DEG;
                  if (Number.isFinite(y)) lYaw = y;
                }
                const lEuler = new THREE.Euler(
                  fallbackRot ? fallbackRot[0] : rt.mesh.rotation.x,
                  lYaw,
                  fallbackRot ? fallbackRot[2] : rt.mesh.rotation.z,
                  'XYZ'
                );
                return { pos: lPos, quat: new THREE.Quaternion().setFromEuler(lEuler) };
              };

              const blendSmooth = (fromPos, fromQuat, toPos, toQuat, rawAlpha) => {
                const u = Math.max(0, Math.min(1, rawAlpha));
                const alpha = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
                rt.mesh.position.lerpVectors(fromPos, toPos, alpha);
                const qOut = new THREE.Quaternion().slerpQuaternions(fromQuat, toQuat, alpha);
                rt.mesh.rotation.setFromQuaternion(qOut, 'XYZ');
              };

              if (gapRes.kind === 'after') {
                const firstAfter = objKfs.find((k) => k.time >= gapRes.boundaryTime - 0.05);
                if (!firstAfter) {
                  // No keyframe after path end -> hold cleanly at path end (never yank back to stale mid-path keyframe!)
                  applyWorldPathPose(
                    gapRes.position,
                    gapRes.tangent,
                    gapRes.followCurve,
                    gapRes.yawOffsetDeg || 0
                  );
                } else if (time < firstAfter.time - 1e-4 && firstAfter.time > gapRes.boundaryTime + 0.02) {
                  // Smoothly blend from path end -> first keyframe after path! (No teleporting!)
                  const bLocal = computeBoundaryLocal(
                    gapRes.position,
                    gapRes.tangent,
                    gapRes.followCurve,
                    gapRes.yawOffsetDeg || 0,
                    firstAfter.rotation
                  );
                  const kfPos = new THREE.Vector3(...(firstAfter.position || [0, 0, 0]));
                  const kfQuat = new THREE.Quaternion().setFromEuler(
                    new THREE.Euler(...(firstAfter.rotation || [0, 0, 0]), 'XYZ')
                  );
                  const span = Math.max(0.02, firstAfter.time - gapRes.boundaryTime);
                  blendSmooth(bLocal.pos, bLocal.quat, kfPos, kfQuat, (time - gapRes.boundaryTime) / span);
                }
                // If time >= firstAfter.time: normal keyframe interpolation between post-path keyframes already applied!
              } else if (gapRes.kind === 'before') {
                const beforeKfs = objKfs.filter((k) => k.time <= gapRes.boundaryTime + 0.05);
                const lastBefore = beforeKfs.length ? beforeKfs[beforeKfs.length - 1] : null;
                if (!lastBefore) {
                  applyWorldPathPose(
                    gapRes.position,
                    gapRes.tangent,
                    gapRes.followCurve,
                    gapRes.yawOffsetDeg || 0
                  );
                } else if (time > lastBefore.time + 1e-4 && lastBefore.time < gapRes.boundaryTime - 0.02) {
                  // Smoothly blend from last keyframe before path -> path start!
                  const bLocal = computeBoundaryLocal(
                    gapRes.position,
                    gapRes.tangent,
                    gapRes.followCurve,
                    gapRes.yawOffsetDeg || 0,
                    lastBefore.rotation
                  );
                  const kfPos = new THREE.Vector3(...(lastBefore.position || [0, 0, 0]));
                  const kfQuat = new THREE.Quaternion().setFromEuler(
                    new THREE.Euler(...(lastBefore.rotation || [0, 0, 0]), 'XYZ')
                  );
                  const span = Math.max(0.02, gapRes.boundaryTime - lastBefore.time);
                  blendSmooth(kfPos, kfQuat, bLocal.pos, bLocal.quat, (time - lastBefore.time) / span);
                }
              } else if (gapRes.kind === 'bridge') {
                const hasGapKf = objKfs.some(
                  (k) => k.time >= gapRes.boundaryStart - 0.05 && k.time <= gapRes.boundaryEnd + 0.05
                );
                if (!hasGapKf) {
                  applyWorldPathPose(
                    gapRes.position,
                    gapRes.tangent,
                    gapRes.followCurve,
                    gapRes.yawOffsetDeg || 0
                  );
                }
              }
            }
          }
        }
      }

      // 1c. Evaluate parametric procedural motion clips (walk / run / talk / idle)
      // - Supports multiple reusable timed clips on the timeline!
      // - Only runs when applyKeyframes is true (playback / scrubbing / export), so pausing to manually
      //   pose a mannequin in path gaps or during a 3D Path Freeze is NEVER overwritten 60fps!
      // - During a 3D Path Freeze marker, if the user recorded manual pose keyframe(s) inside that
      //   freeze window, manual pose keyframes win over the frozen procedural stride!
      if (rt.mannequin && applyKeyframes) {
        const motionClips = ensureMotionClips(objMeta);
        if (motionClips.length > 0) {
          const isDraggingJoint =
            !deterministic &&
            this.transform.dragging &&
            (store.state.selection.type === 'joint' || store.state.selection.type === 'ik') &&
            store.state.selection.id === objMeta.id;
          const activeClip = findActiveMotionClip(objMeta, effectiveAnimTime);
          const hasManualFreezePoseKf =
            isFrozenByPath &&
            appliedKfPose &&
            activeMarkerWindow &&
            (store.state.timeline.keyframes || []).some(
              (k) =>
                k.targetType === 'object' &&
                k.targetId === objMeta.id &&
                k.poseData &&
                k.time >= activeMarkerWindow.start - 0.05 &&
                k.time <= activeMarkerWindow.end + 0.05
            );
          if (activeClip && !isDraggingJoint) {
            const isLocomotion = activeClip.type === 'walk' || activeClip.type === 'run';
            const syncWithPaths = activeClip.syncWithPaths !== false;
            const allowProcedural = !isLocomotion || !syncWithPaths || objPaths.length === 0 || isOnActivePath;
            if (allowProcedural) {
              const procPose = evaluateProceduralPose(activeClip, effectiveAnimTime);
              if (
                procPose &&
                !hasManualFreezePoseKf &&
                (!isLocomotion || !syncWithPaths || objPaths.length === 0 || isMovingOnPath || isFrozenByPath)
              ) {
                rt.mannequin.loadPoseData(procPose);
              } else if (isLocomotion && syncWithPaths && objPaths.length > 0 && !isMovingOnPath && !isFrozenByPath && !appliedKf) {
                rt.mannequin.applyPose(objMeta.pose || 'stand');
              }
            } else if (isLocomotion && syncWithPaths && objPaths.length > 0 && !isOnActivePath && !appliedKf) {
              rt.mannequin.applyPose(objMeta.pose || 'stand');
            }
          } else if (!activeClip && !appliedKf && !isDraggingJoint) {
            // Outside any motion clip (and no manual keyframe): cleanly return to base static pose
            rt.mannequin.applyPose(objMeta.pose || 'stand');
          }
        }
      }

      // Update GLB animations (also respects Freeze ▯!)
      if (rt.mixer && rt.actions?.length) {
        if (deterministic || isFrozenByPath) {
          rt.mixer.setTime(effectiveAnimTime * (objMeta.animSpeed ?? 1.0));
        } else if (objMeta.animPlaying && dt > 0) {
          rt.mixer.update(dt * (objMeta.animSpeed ?? 1.0));
        }
      }

      // Update VRM spring bones & expressions
      if (rt.vrm) {
        rt.vrm.update(dt > 0 ? dt : 1 / 60);
      }
    }

    // 1d. Evaluate 3D paths for lights
    for (const lMeta of store.state.lights) {
      const lPaths = ensureOwnerPaths(lMeta);
      if (lPaths.length > 0) {
        const res = evaluatePathsAtTime(lPaths, time);
        const entry = store.runtime.lights.get(lMeta.id);
        if (res && entry) {
          lMeta.position = [res.position.x, res.position.y, res.position.z];
          entry.light.position.copy(res.position);
          entry.helperMesh.position.copy(res.position);
          entry.helperMesh.lookAt(0, 1, 0);
        }
      }
    }

    // 2. Always drive Program View & PGM PiP according to the timeline's camera cuts at `time`!
    const hasCuts = Array.isArray(store.state.timeline.cuts) && store.state.timeline.cuts.length > 0;
    const programCamId = hasCuts ? getCameraIdAtTime(time, true) : store.state.activeCameraId;
    if ((deterministic || store.state.timeline.playing || forceKeyframes) && hasCuts && programCamId !== store.state.activeCameraId) {
      store.state.activeCameraId = programCamId;
      store.emit('camera:active', programCamId);
    }

    // 3. Evaluate Program Camera (supports multiple timed 3D paths, parenting & target tracking!)
    const camMeta = store.state.cameras.find((c) => c.id === programCamId) || store.state.cameras[0];
    this.currentProgramCamId = camMeta?.id || store.state.activeCameraId;
    if (camMeta) {
      const useCamKf = deterministic || !this._dirtyCameraIds.has(camMeta.id);
      const pose = this._evaluateFullCameraPose(camMeta, time, useCamKf);
      const useSmooth =
        !deterministic &&
        store.state.cameraTransition === 'smooth' &&
        this._lastProgramCamId !== null;

      if (useSmooth) {
        const alpha = 1 - Math.exp(-Math.max(dt, 0.016) * 6.5);
        this._smoothedPos.lerp(this._scratchPos.set(...pose.position), alpha);
        this._smoothedTarget.lerp(this._scratchTarget.set(...pose.target), alpha);
        this._smoothedFov += (pose.fov - this._smoothedFov) * alpha;
        this._smoothedRoll += (pose.roll - this._smoothedRoll) * alpha;
      } else {
        this._smoothedPos.set(...pose.position);
        this._smoothedTarget.set(...pose.target);
        this._smoothedFov = pose.fov;
        this._smoothedRoll = pose.roll;
      }
      this._lastProgramCamId = programCamId;

      this.programCamera.position.copy(this._smoothedPos);
      this.programCamera.fov = this._smoothedFov;
      this.programCamera.lookAt(this._smoothedTarget);
      if (Math.abs(this._smoothedRoll) > 0.01) {
        this.programCamera.rotateZ(this._smoothedRoll * DEG);
      }
      this.programCamera.updateProjectionMatrix();
    }

    // 4. Update 3D camera helpers & mannequin IK drag handles in Director View
    this.updateCameraHelpers(time);
    this.updateIKHandles();
  }

  // ---------- Render Pass Helper ----------

  _withRenderPass(pass, fn) {
    const prevOverride = this.scene.overrideMaterial;
    const prevBg = this.scene.background;

    if (pass === 'clay') {
      this.scene.overrideMaterial = this.passMaterials.clay;
    } else if (pass === 'depth') {
      this.passMaterials.depth.uniforms.uNear.value = store.state.depthRange.near;
      this.passMaterials.depth.uniforms.uFar.value = store.state.depthRange.far;
      this.scene.overrideMaterial = this.passMaterials.depth;
      this.scene.background = new THREE.Color('#000000');
    } else if (pass === 'normal') {
      this.scene.overrideMaterial = this.passMaterials.normal;
    } else if (pass === 'wireframe') {
      this.scene.overrideMaterial = this.passMaterials.wireframe;
    } else {
      this.scene.overrideMaterial = null;
    }

    try {
      fn();
    } finally {
      this.scene.overrideMaterial = prevOverride;
      this.scene.background = prevBg;
    }
  }

  // ---------- Viewport Resize & Main Loop ----------

  resize() {
    const w = Math.max(1, this.viewportWrap.clientWidth);
    const h = Math.max(1, this.viewportWrap.clientHeight);
    this.renderer.setSize(w, h, false);
    this.directorCamera.aspect = w / h;
    this.directorCamera.updateProjectionMatrix();
    this._updateProgramAspect();
  }

  _updateProgramAspect() {
    const preset = ASPECT_PRESETS[store.state.aspect] || ASPECT_PRESETS['16:9'];
    this.programCamera.aspect = preset.ratio;
    this.programCamera.updateProjectionMatrix();
    if (this.extraPipCamera) {
      this.extraPipCamera.aspect = preset.ratio;
      this.extraPipCamera.updateProjectionMatrix();
    }
  }

  /**
   * Compute centered letterboxed rect for Program View inside current viewport.
   */
  getProgramViewportRect() {
    const w = this.viewportWrap.clientWidth;
    const h = this.viewportWrap.clientHeight;
    const ratio = (ASPECT_PRESETS[store.state.aspect] || ASPECT_PRESETS['16:9']).ratio;
    const pad = 16;
    const availW = Math.max(100, w - pad * 2);
    const availH = Math.max(100, h - pad * 2);
    let rw = availW;
    let rh = rw / ratio;
    if (rh > availH) {
      rh = availH;
      rw = rh * ratio;
    }
    const rx = Math.round((w - rw) / 2);
    const ry = Math.round((h - rh) / 2);
    return { x: rx, y: ry, width: Math.round(rw), height: Math.round(rh), fullW: w, fullH: h };
  }

  /**
   * Compute compact PiP monitor rectangle (top-right inside Director View).
   */
  getPipRect() {
    const w = this.viewportWrap.clientWidth;
    const h = this.viewportWrap.clientHeight;
    const ratio = (ASPECT_PRESETS[store.state.aspect] || ASPECT_PRESETS['16:9']).ratio;
    const maxW = Math.min(176, Math.max(134, Math.round(w * 0.165)));
    let pw = maxW;
    let ph = Math.round(pw / ratio);
    if (ph > 106) {
      ph = 106;
      pw = Math.round(ph * ratio);
    }
    const margin = 12;
    const topOffset = 46;
    return {
      left: w - pw - margin,
      top: topOffset,
      width: pw,
      height: ph,
      fullW: w,
      fullH: h,
    };
  }

  /**
   * Compute stacked rectangles for up to 3 extra PiP preview monitors below the main PGM monitor.
   */
  getExtraPipRects() {
    const extras = (store.state.extraPips || []).slice(0, 3);
    if (!extras.length) return [];
    const mainPip = this.getPipRect();
    const gap = 8;
    const out = [];
    for (let i = 0; i < extras.length; i++) {
      const top = mainPip.top + (i + 1) * (mainPip.height + gap);
      if (top + mainPip.height > mainPip.fullH - 8) break;
      out.push({
        id: extras[i].id,
        cameraId: extras[i].cameraId,
        left: mainPip.left,
        top,
        width: mainPip.width,
        height: mainPip.height,
      });
    }
    return out;
  }

  markDirty(durationMs = 700) {
    this._activeUntilMs = Math.max(this._activeUntilMs || 0, performance.now() + durationMs);
    if (this.renderer?.shadowMap) {
      this.renderer.shadowMap.needsUpdate = true;
    }
  }

  isLaptopMode() {
    return Boolean(this._laptopMode);
  }

  setLaptopMode(enabled) {
    this._laptopMode = Boolean(enabled);
    try {
      localStorage.setItem('directorStudio.laptopMode', this._laptopMode ? '1' : '0');
    } catch { /* ignore */ }
    this.renderer.setPixelRatio(this._laptopMode ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    const mapSz = this._laptopMode ? 1024 : 2048;
    for (const [, entry] of store.runtime.lights) {
      const l = entry?.light;
      if (l?.castShadow && l.shadow) {
        if (l.shadow.map) {
          try { l.shadow.map.dispose(); } catch { /* ignore */ }
          l.shadow.map = null;
        }
        l.shadow.mapSize.set(mapSz, mapSz);
      }
    }
    this.renderer.shadowMap.autoUpdate = true;
    this.renderer.shadowMap.needsUpdate = true;
    this.markDirty(1200);
  }

  setPausedByModal(paused) {
    const next = Boolean(paused);
    if (next === this._pausedByModal) return;
    this._pausedByModal = next;
    if (next) {
      if (this._rafId) {
        cancelAnimationFrame(this._rafId);
        this._rafId = null;
      }
    } else {
      this._clock.getDelta();
      this.markDirty(1200);
      if (!this._rafId) {
        this.startLoop();
      }
    }
  }

  _hasContinuousSceneAnimation() {
    if (store.state.timeline.playing) return true;
    if (this.onLiveFrameCallback) return true;
    if (this._ikDirectDrag) return true;
    const activeCam = store.getActiveCamera();
    if (activeCam?.motion && activeCam.motion !== 'none') return true;
    if (store.state.objects.some((o) => o.type === 'vfx' || o.type === 'gif')) return true;
    return false;
  }

  startLoop() {
    if (this._pausedByModal) return;
    const tick = () => {
      if (this._pausedByModal) {
        this._rafId = null;
        return;
      }
      this._rafId = requestAnimationFrame(tick);
      if (this._isExporting) return;

      const now = performance.now();
      const isActive = now < (this._activeUntilMs || 0) || this._hasContinuousSceneAnimation();

      if (!isActive) {
        const idleInterval = this._laptopMode ? 500 : 250;
        if (now - this._lastIdleRenderMs < idleInterval) {
          this._idleSkipCount = (this._idleSkipCount || 0) + 1;
          return;
        }
        this._lastIdleRenderMs = now;
        this.renderer.shadowMap.autoUpdate = false;
      } else {
        this.renderer.shadowMap.autoUpdate = true;
      }

      const dt = Math.min(this._clock.getDelta(), 0.05);

      // Advance timeline if playing
      const wasPlaying = store.state.timeline.playing;
      if (store.state.timeline.playing) {
        let nextTime = store.state.timeline.currentTime + dt;
        if (nextTime >= store.state.timeline.duration) {
          if (store.state.timeline.loop) {
            nextTime = nextTime % store.state.timeline.duration;
          } else {
            nextTime = store.state.timeline.duration;
            store.state.timeline.playing = false;
            store.emit('timeline:playstate', false);
          }
        }
        store.state.timeline.currentTime = nextTime;
        store.emit('timeline:time', nextTime);
      }

      this.orbit.update();
      this.evaluateAtTime(store.state.timeline.currentTime, dt, false, wasPlaying);
      this.renderFrame();

      if (this.onLiveFrameCallback) {
        this.onLiveFrameCallback(dt);
      }
    };
    tick();
  }

  _setPathVisualVisibility(showCurve, showHandles) {
    if (!this.pathsGroup) return;
    this.pathsGroup.visible = showCurve;
    if (!showCurve) return;
    this.pathsGroup.traverse((c) => {
      if (c.userData?.isControlHandle) {
        c.visible = showHandles;
      }
    });
  }

  _setEmptyPropVisibility(visible) {
    for (const o of store.state.objects) {
      if (o.type === 'prop' && o.propKey === 'empty') {
        const rt = store.runtime.objects.get(o.id);
        if (rt?.mesh) {
          rt.mesh.traverse((c) => {
            if (c.userData?.isEmptyVisual) c.visible = visible;
          });
        }
      }
    }
  }

  _getFocusDistanceForProgram() {
    const camPos = this.programCamera.position;
    const focusId = store.state.promptSettings?.focusObjectId || store.getSelectedObjectMeta()?.id;
    const focusObj =
      (focusId && store.state.objects.find((o) => o.id === focusId)) ||
      store.state.objects.find((o) => o.type === 'mannequin') ||
      store.state.objects[0];
    if (focusObj) {
      const rt = store.runtime.objects.get(focusObj.id);
      if (rt?.mesh) {
        const wp = new THREE.Vector3();
        rt.mesh.getWorldPosition(wp);
        wp.y += 1.0;
        return Math.max(0.5, camPos.distanceTo(wp));
      }
    }
    const cam = store.getActiveCamera();
    if (cam) {
      return Math.max(0.5, camPos.distanceTo(new THREE.Vector3(...cam.target)));
    }
    return 3.5;
  }

  _renderProgramWithOptionalDof(pass, viewportRect = null) {
    const cam = store.getActiveCamera();
    const aperture = cam?.aperture ?? 2.8;
    const useDof =
      Boolean(store.state.overlays.dofPreview) &&
      aperture < 11 &&
      (pass === 'beauty' || pass === 'clay') &&
      this.dofPass;

    this._withRenderPass(pass, () => {
      if (useDof) {
        const focusDist = this._getFocusDistanceForProgram();
        this.dofPass.render(
          this.renderer,
          this.scene,
          this.programCamera,
          focusDist,
          aperture,
          this.programCamera.fov,
          viewportRect
        );
      } else {
        this.renderer.render(this.scene, this.programCamera);
      }
    });
  }

  renderFrame() {
    const w = this.viewportWrap.clientWidth;
    const h = this.viewportWrap.clientHeight;
    if (w <= 0 || h <= 0) return;

    this.stage.floor.visible = store.state.overlays.stageFloor;
    if (this.studioWalls) {
      this.studioWalls.visible = Boolean(store.state.overlays.studioWalls);
    }
    this.stage.grid.visible = store.state.overlays.grid && store.state.viewMode === 'director';
    this.scaleRuler.visible = store.state.overlays.scaleRuler && store.state.viewMode === 'director';
    this.helpersGroup.visible = store.state.overlays.helpers && store.state.viewMode === 'director';
    this.transformHelper.visible = store.state.viewMode === 'director' && !!this.transform.object;
    this._setPathVisualVisibility(
      store.state.viewMode === 'director'
        ? store.state.overlays.showPaths !== false
        : Boolean(store.state.overlays.exportPaths),
      store.state.viewMode === 'director'
    );
    this._setEmptyPropVisibility(store.state.viewMode === 'director');

    this.renderer.setScissorTest(false);
    this.renderer.setViewport(0, 0, w, h);

    if (store.state.viewMode === 'director') {
      // 1. Main Free Director Viewport
      this.directorCamera.aspect = w / h;
      this.directorCamera.updateProjectionMatrix();
      this._orientBillboardsToCamera(this.directorCamera);
      this._withRenderPass(store.state.renderPass, () => {
        this.renderer.render(this.scene, this.directorCamera);
      });

      // 2. Picture-in-Picture Program Monitor (PGM)
      if (store.state.overlays.pipMonitor && w > 520 && h > 320) {
        const pip = this.getPipRect();
        this.pipRect = pip;
        const glY = h - pip.top - pip.height;

        const prevHelpers = this.helpersGroup.visible;
        const prevGrid = this.stage.grid.visible;
        const prevRuler = this.scaleRuler.visible;
        const prevIk = this.ikHandlesGroup.visible;
        const prevTransform = this.transformHelper.visible;
        this.helpersGroup.visible = false;
        this.stage.grid.visible = false;
        this.scaleRuler.visible = false;
        this.ikHandlesGroup.visible = false;
        this.transformHelper.visible = false;
        this._setPathVisualVisibility(Boolean(store.state.overlays.exportPaths), false);
        this._setEmptyPropVisibility(false);

        this.renderer.setScissorTest(true);
        this.renderer.setScissor(pip.left, glY, pip.width, pip.height);
        this.renderer.setViewport(pip.left, glY, pip.width, pip.height);
        this.renderer.clearDepth();

        this._updateProgramAspect();
        this._orientBillboardsToCamera(this.programCamera);
        this._renderProgramWithOptionalDof(store.state.renderPass, {
          x: pip.left,
          y: glY,
          width: pip.width,
          height: pip.height,
        });

        // 2b. Extra Multi-Cam PiP Preview Monitors (up to 3 stacked below main PGM)
        const extraRects = this.getExtraPipRects();
        if (extraRects.length && this.extraPipCamera) {
          const curTime = store.state.timeline.currentTime;
          for (const er of extraRects) {
            const camMeta =
              store.state.cameras.find((c) => c.id === er.cameraId) || store.state.cameras[0];
            if (!camMeta) continue;
            const useKf = !this._dirtyCameraIds.has(camMeta.id);
            const pose = evaluateCameraPose(camMeta, curTime, useKf);
            const cPaths = ensureOwnerPaths(camMeta);
            if (cPaths.length > 0) {
              const res = evaluatePathsAtTime(cPaths, curTime);
              if (res) pose.position = [res.position.x, res.position.y, res.position.z];
            }
            const tracked = this._resolveCameraTrackTarget(camMeta);
            if (tracked) pose.target = tracked;

            this.extraPipCamera.position.set(...pose.position);
            this.extraPipCamera.fov = pose.fov;
            this.extraPipCamera.lookAt(...pose.target);
            if (Math.abs(pose.roll || 0) > 0.01) {
              this.extraPipCamera.rotateZ(pose.roll * DEG);
            }
            this.extraPipCamera.updateProjectionMatrix();

            const eGlY = h - er.top - er.height;
            this.renderer.setScissor(er.left, eGlY, er.width, er.height);
            this.renderer.setViewport(er.left, eGlY, er.width, er.height);
            this.renderer.clearDepth();
            this._withRenderPass(store.state.renderPass, () => {
              this.renderer.render(this.scene, this.extraPipCamera);
            });
          }
        }

        this.renderer.setScissorTest(false);
        this.helpersGroup.visible = prevHelpers;
        this.stage.grid.visible = prevGrid;
        this.scaleRuler.visible = prevRuler;
        this.ikHandlesGroup.visible = prevIk;
        this.transformHelper.visible = prevTransform;
        this._setPathVisualVisibility(store.state.overlays.showPaths !== false, true);
        this._setEmptyPropVisibility(true);
      }
    } else {
      // Program View: letterboxed exact cinema frame
      this.renderer.setClearColor('#07090f', 1);
      this.renderer.clear();

      const rect = this.getProgramViewportRect();
      const glY = h - rect.y - rect.height;

      this.renderer.setScissorTest(true);
      this.renderer.setScissor(rect.x, glY, rect.width, rect.height);
      this.renderer.setViewport(rect.x, glY, rect.width, rect.height);

      // Restore backdrop clear color inside frame without re-allocating Color/Fog every frame
      this.renderer.setClearColor(store.state.backdrop?.color || '#0f172a', 1);
      this._updateProgramAspect();
      this._renderProgramWithOptionalDof(store.state.renderPass, {
        x: rect.x,
        y: glY,
        width: rect.width,
        height: rect.height,
      });

      this.renderer.setScissorTest(false);
    }
  }

  /**
   * Render a crisp exact-resolution Program frame directly into a supplied 2D canvas (for PNG & MP4 export).
   */
  renderProgramToCanvas(outCanvas, width, height, options = {}) {
    const {
      transparent = false,
      hideFloor = false,
      pass = store.state.renderPass,
      time = null,
      deterministic = false,
    } = options;

    if (time !== null) {
      this.evaluateAtTime(time, 1 / (store.state.exportSettings.fps || 30), deterministic, true);
    }

    const prevPixelRatio = this.renderer.getPixelRatio();
    const prevSize = new THREE.Vector2();
    this.renderer.getSize(prevSize);

    const prevHelpers = this.helpersGroup.visible;
    const prevGrid = this.stage.grid.visible;
    const prevRuler = this.scaleRuler.visible;
    const prevIk = this.ikHandlesGroup.visible;
    const prevTransform = this.transformHelper.visible;
    const prevFloor = this.stage.floor.visible;
    const prevBg = this.scene.background;
    const prevClearColor = new THREE.Color();
    this.renderer.getClearColor(prevClearColor);
    const prevClearAlpha = this.renderer.getClearAlpha();

    try {
      this.helpersGroup.visible = false;
      this.stage.grid.visible = false;
      this.scaleRuler.visible = false;
      this.ikHandlesGroup.visible = false;
      this.transformHelper.visible = false;
      this.stage.floor.visible = hideFloor ? false : store.state.overlays.stageFloor;
      this._setPathVisualVisibility(Boolean(store.state.overlays.exportPaths) && pass === 'beauty', false);
      this._setEmptyPropVisibility(false);

      if (transparent) {
        this.scene.background = null;
        this.renderer.setClearColor(0x000000, 0);
      }

      this.renderer.shadowMap.autoUpdate = true;
      this.renderer.shadowMap.needsUpdate = true;
      this.renderer.setPixelRatio(1);
      this.renderer.setSize(width, height, false);
      this.renderer.setScissorTest(false);
      this.renderer.setViewport(0, 0, width, height);

      this.programCamera.aspect = width / height;
      this.programCamera.updateProjectionMatrix();
      this._orientBillboardsToCamera(this.programCamera);

      this._renderProgramWithOptionalDof(pass);

      if (outCanvas.width !== width || outCanvas.height !== height) {
        outCanvas.width = width;
        outCanvas.height = height;
      }
      const ctx = outCanvas.getContext('2d');
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(this.renderer.domElement, 0, 0, width, height);
    } finally {
      this.scene.background = prevBg;
      this.renderer.setClearColor(prevClearColor, prevClearAlpha);
      this.helpersGroup.visible = prevHelpers;
      this.stage.grid.visible = prevGrid;
      this.scaleRuler.visible = prevRuler;
      this.ikHandlesGroup.visible = prevIk;
      this.transformHelper.visible = prevTransform;
      this.stage.floor.visible = prevFloor;
      this._setPathVisualVisibility(store.state.overlays.showPaths !== false, true);
      this._setEmptyPropVisibility(true);

      this.renderer.setPixelRatio(prevPixelRatio);
      this.renderer.setSize(prevSize.x, prevSize.y, false);
      this._updateProgramAspect();
    }
  }

  setExporting(flag) {
    this._isExporting = flag;
  }

  // ---------- History Snapshots & Scene JSON Serialization ----------

  _serializeObjectsList(includeImported = true) {
    const round3 = (n) => Number((n || 0).toFixed(4));
    const allowedTypes = new Set([
      'group',
      'mannequin',
      'prop',
      'image',
      'gif',
      'vfx',
      'extrude',
      'merged',
      'stroke',
      'codeModel',
      'glb',
      'vrm',
    ]);
    return store.state.objects
      .filter((o) => includeImported || allowedTypes.has(o.type))
      .map((o) => {
        const rt = store.runtime.objects.get(o.id);
        return {
          ...o,
          parentId: o.parentId || null,
          parentBone: o.parentBone || null,
          position: rt ? [round3(rt.mesh.position.x), round3(rt.mesh.position.y), round3(rt.mesh.position.z)] : [0, 0, 0],
          rotation: rt ? [round3(rt.mesh.rotation.x), round3(rt.mesh.rotation.y), round3(rt.mesh.rotation.z)] : [0, 0, 0],
          scale: rt ? [round3(rt.mesh.scale.x), round3(rt.mesh.scale.y), round3(rt.mesh.scale.z)] : [1, 1, 1],
          poseData: rt?.mannequin ? rt.mannequin.serializePose() : null,
          vrmPoseData: rt?.vrmController ? rt.vrmController.serializePose() : null,
          paths: ensureOwnerPaths(o).length ? structuredClone(ensureOwnerPaths(o)) : [],
          path: null,
          motion: null,
          motionClips: ensureMotionClips(o).length ? structuredClone(ensureMotionClips(o)) : [],
          opacityClips: Array.isArray(o.opacityClips) ? structuredClone(o.opacityClips) : [],
        };
      });
  }

  _restoreObjectsList(objList) {
    // Clear existing scene objects (keeping imported assets in _assetBank)
    this.clearSelection(true);
    for (const [rid, rt] of store.runtime.objects) {
      if (rt?.mesh?.parent) rt.mesh.parent.remove(rt.mesh);
      if (rt?.mesh && !this._assetBank.has(rid)) {
        this._disposeObject3D(rt.mesh);
      }
    }
    store.runtime.objects.clear();
    store.state.objects = [];

    if (!Array.isArray(objList) || !objList.length) {
      resetMannequinColorCursor(0);
      this.rebuildAllPaths();
      return;
    }

    // Pass 1: Create all object nodes at root first with their original IDs
    const createdRecords = [];
    for (const o of objList) {
      let id = null;
      const oType =
        o.type ||
        (o.propKey || Array.isArray(o.boxSize)
          ? 'prop'
          : o.pose || o.poseData || Array.isArray(o.motionClips) || Array.isArray(o.actionSequence)
            ? 'mannequin'
            : Array.isArray(o.points2D)
              ? 'extrude'
              : Array.isArray(o.strokePoints)
                ? 'stroke'
                : Array.isArray(o.mergedParts) || typeof o.mergedGeomRef === 'string'
                  ? 'merged'
                  : null);
      if (oType === 'group') {
        id = this.addGroup({
          id: o.id,
          name: o.name,
          visible: o.visible,
          collapsed: o.collapsed,
          color: o.color,
          silent: true,
        });
      } else if (oType === 'mannequin') {
        id = this.addMannequin({
          id: o.id,
          name: o.name,
          color: o.color,
          withFingers: Boolean(o.withFingers),
          roughness: o.roughness,
          metalness: o.metalness,
          visible: o.visible,
          pose: o.pose,
          motion: o.motion || null,
          path: o.path || null,
          silent: true,
        });
        const rt = store.runtime.objects.get(id);
        if (rt?.mannequin && o.poseData) rt.mannequin.loadPoseData(o.poseData);
      } else if (oType === 'merged') {
        id = this.addMergedObject(o.mergedParts || [], {
          id: o.id,
          name: o.name,
          mergedGeomRef: o.mergedGeomRef || null,
          color: o.color,
          roughness: o.roughness,
          metalness: o.metalness,
          visible: o.visible,
          locked: o.locked,
          silent: true,
        });
      } else if (oType === 'codeModel' && o.code) {
        try {
          id = this.addCodeModel(o.code, {
            id: o.id,
            name: o.name,
            color: o.color,
            visible: o.visible,
            locked: o.locked,
            silent: true,
          });
        } catch (err) {
          console.warn('還原 AI 代碼模型失敗:', o.name, err);
        }
      } else if (oType === 'extrude') {
        id = this.addExtrudedObject(o.points2D || [], o.extrudeDepth || 0.16, {
          id: o.id,
          name: o.name,
          color: o.color,
          roughness: o.roughness,
          metalness: o.metalness,
          visible: o.visible,
          locked: o.locked,
          silent: true,
        });
      } else if (oType === 'stroke') {
        id = this.addSurfaceStroke(o.strokePoints || [], {
          id: o.id,
          name: o.name,
          color: o.color,
          radius: o.strokeRadius || 0.015,
          showStart: o.showStart,
          showEnd: o.showEnd,
          visible: o.visible,
          locked: o.locked,
          silent: true,
        });
      } else if (oType === 'vfx') {
        id = this.addVfxEffect(o.vfxType || 'smoke', {
          id: o.id,
          name: o.name,
          color: o.color,
          vfxStartTime: o.vfxStartTime,
          vfxDuration: o.vfxDuration,
          vfxSpread: o.vfxSpread,
          vfxLoop: o.vfxLoop,
          visible: o.visible,
          locked: o.locked,
          silent: true,
        });
      } else if (oType === 'gif') {
        if (this._assetBank.has(o.id)) {
          const cached = this._assetBank.get(o.id);
          syncUidCounter(o.id);
          cached.mesh.visible = o.visible !== false;
          this.objectsGroup.add(cached.mesh);
          store.state.objects.push({ ...o, parentId: null, parentBone: null });
          store.runtime.objects.set(o.id, cached);
          id = o.id;
        } else if (o.gifDataUrl) {
          decodeGifFromDataUrl(o.gifDataUrl).then((gifRes) => {
            this.addGifPlane(o.name, gifRes, {
              id: o.id,
              name: o.name,
              parentId: o.parentId,
              parentBone: o.parentBone,
              position: o.position,
              rotation: o.rotation,
              scale: o.scale,
              visible: o.visible,
              color: o.color,
              gifStartTime: o.gifStartTime,
              gifDuration: o.gifDuration,
              gifSpeed: o.gifSpeed,
              gifLoop: o.gifLoop,
              billboard: o.billboard,
              locked: o.locked,
              silent: true,
            });
            store.emit('objects:changed');
          });
        }
      } else if (oType === 'prop') {
        id = this.addProp(o.propKey || 'box', {
          id: o.id,
          name: o.name,
          color: o.color,
          roughness: o.roughness,
          metalness: o.metalness,
          visible: o.visible,
          silent: true,
        });
        const m = store.state.objects.find((x) => x.id === id);
        if (m && o.path) m.path = structuredClone(o.path);
      } else if (o.type === 'image') {
        if (this._assetBank.has(o.id)) {
          const cached = this._assetBank.get(o.id);
          syncUidCounter(o.id);
          cached.mesh.visible = o.visible !== false;
          this.objectsGroup.add(cached.mesh);
          store.state.objects.push({ ...o, parentId: null, parentBone: null });
          store.runtime.objects.set(o.id, cached);
          id = o.id;
        } else if (o.imageDataUrl) {
          // Async restore from saved JSON dataUrl
          loadImagePlaneFromDataUrl(o.imageDataUrl).then((imgRes) => {
            this.addImagePlane(o.name, imgRes, {
              id: o.id,
              name: o.name,
              parentId: o.parentId,
              parentBone: o.parentBone,
              position: o.position,
              rotation: o.rotation,
              scale: o.scale,
              visible: o.visible,
              color: o.color,
              path: o.path,
              silent: true,
            });
            store.emit('objects:changed');
          });
        }
      } else if (oType === 'glb' || oType === 'vrm') {
        if (this._assetBank.has(o.id)) {
          const cached = this._assetBank.get(o.id);
          syncUidCounter(o.id);
          cached.mesh.visible = o.visible !== false;
          this.objectsGroup.add(cached.mesh);
          store.state.objects.push({ ...o, parentId: null, parentBone: null });
          store.runtime.objects.set(o.id, cached);
          if (oType === 'vrm' && cached.vrmController && o.vrmPoseData) {
            cached.vrmController.loadPoseData(o.vrmPoseData);
          }
          id = o.id;
        } else if (oType === 'glb' && (o.glbDataUrl || o.assetUrl)) {
          const srcUrl = o.glbDataUrl || o.assetUrl;
          const relinkChildren = (parentId) => {
            for (const childSpec of objList) {
              if (childSpec.parentId !== parentId) continue;
              const childMeta = store.state.objects.find((m) => m.id === childSpec.id);
              const childRt = store.runtime.objects.get(childSpec.id);
              if (!childMeta || !childRt) continue;
              childMeta.parentId = parentId;
              childMeta.parentBone = childSpec.parentBone || null;
              const pNode = this._getParentThreeNode(parentId, childMeta.parentBone);
              if (childRt.mesh.parent !== pNode) pNode.add(childRt.mesh);
              if (Array.isArray(childSpec.position)) childRt.mesh.position.set(...childSpec.position);
              if (Array.isArray(childSpec.rotation)) childRt.mesh.rotation.set(...childSpec.rotation);
              if (Array.isArray(childSpec.scale)) childRt.mesh.scale.set(...childSpec.scale);
            }
          };
          loadGLBFromUrl(srcUrl, o.importScaleMode || 'match-mannequin')
            .then((glbRes) => {
              this.addImportedGLB(o.name || 'GLB 模型', glbRes, {
                id: o.id,
                name: o.name,
                parentId: o.parentId && store.runtime.objects.has(o.parentId) ? o.parentId : null,
                parentBone: o.parentBone,
                position: o.position,
                rotation: o.rotation,
                scale: o.scale,
                visible: o.visible,
                locked: o.locked,
                activeClipIndex: o.activeClipIndex,
                animPlaying: o.animPlaying,
                animSpeed: o.animSpeed,
                paths: o.paths,
                opacityClips: o.opacityClips,
                glbDataUrl: o.glbDataUrl || null,
                assetUrl: o.assetUrl || null,
                importScaleMode: o.importScaleMode || 'match-mannequin',
                silent: true,
              });
              relinkChildren(o.id);
              this.rebuildAllPaths();
              this.evaluateAtTime(store.state.timeline.currentTime || 0, 0, false, true);
              store.emit('objects:changed');
            })
            .catch((err) => {
              console.warn('還原 GLB 模型失敗:', o.name, err);
            });
        } else if (oType === 'vrm' && (o.vrmDataUrl || o.assetUrl)) {
          const srcUrl = o.vrmDataUrl || o.assetUrl;
          loadVRMFromUrl(srcUrl, o.importScaleMode || 'match-mannequin')
            .then((vrmRes) => {
              this.addImportedVRM(o.name || 'VRM 角色', vrmRes, {
                id: o.id,
                name: o.name,
                parentId: o.parentId && store.runtime.objects.has(o.parentId) ? o.parentId : null,
                parentBone: o.parentBone,
                position: o.position,
                rotation: o.rotation,
                scale: o.scale,
                visible: o.visible,
                locked: o.locked,
                pose: o.pose,
                paths: o.paths,
                opacityClips: o.opacityClips,
                vrmDataUrl: o.vrmDataUrl || null,
                assetUrl: o.assetUrl || null,
                importScaleMode: o.importScaleMode || 'match-mannequin',
                silent: true,
              });
              if (vrmRes.vrmController && o.vrmPoseData) {
                vrmRes.vrmController.loadPoseData(o.vrmPoseData);
              }
              this.rebuildAllPaths();
              this.evaluateAtTime(store.state.timeline.currentTime || 0, 0, false, true);
              store.emit('objects:changed');
            })
            .catch((err) => {
              console.warn('還原 VRM 模型失敗:', o.name, err);
            });
        }
      }
      if (id) createdRecords.push({ id, spec: o });
    }

    // Pass 2: Re-link parentId / parentBone hierarchy & apply exact local transforms
    for (const { id, spec } of createdRecords) {
      const meta = store.state.objects.find((m) => m.id === id);
      const rt = store.runtime.objects.get(id);
      if (!meta || !rt) continue;

      const targetParentId =
        spec.parentId && store.runtime.objects.has(spec.parentId) ? spec.parentId : null;
      meta.parentId = targetParentId;
      meta.parentBone = targetParentId ? (spec.parentBone || null) : null;
      const parentNode = this._getParentThreeNode(targetParentId, meta.parentBone);
      if (rt.mesh.parent !== parentNode) {
        parentNode.add(rt.mesh);
      }

      if (Array.isArray(spec.pivotShift) && spec.pivotShift.length >= 3) {
        meta.pivotShift = [...spec.pivotShift];
        this._applyPivotShiftToMesh(rt.mesh, spec.pivotShift);
      }
      if (Array.isArray(spec.position)) rt.mesh.position.set(...spec.position);
      if (Array.isArray(spec.lookAt) && spec.lookAt.length >= 3) {
        const dx = (spec.lookAt[0] || 0) - rt.mesh.position.x;
        const dz = (spec.lookAt[2] || 0) - rt.mesh.position.z;
        if (dx * dx + dz * dz > 1e-6) {
          rt.mesh.rotation.set(0, Math.atan2(dx, dz), 0);
        }
      } else if (typeof spec.facing === 'string') {
        const faceMap = {
          '+z': 0, 'z': 0, 'front': 0,
          '-z': Math.PI, 'back': Math.PI,
          '+x': Math.PI / 2, 'x': Math.PI / 2, 'right': Math.PI / 2,
          '-x': -Math.PI / 2, 'left': -Math.PI / 2,
        };
        const yaw = faceMap[spec.facing.trim().toLowerCase()];
        if (yaw !== undefined) rt.mesh.rotation.set(0, yaw, 0);
      } else if (Array.isArray(spec.rotationDeg)) {
        rt.mesh.rotation.set(
          (spec.rotationDeg[0] || 0) * DEG,
          (spec.rotationDeg[1] || 0) * DEG,
          (spec.rotationDeg[2] || 0) * DEG
        );
      } else if (Array.isArray(spec.rotation)) {
        rt.mesh.rotation.set(...spec.rotation);
      }
      if (Array.isArray(spec.boxSize) && meta.type === 'prop' && meta.propKey === 'box') {
        rt.mesh.scale.set(
          Math.max(0.02, (spec.boxSize[0] || 0.75) / 0.75),
          Math.max(0.02, (spec.boxSize[1] || 0.75) / 0.75),
          Math.max(0.02, (spec.boxSize[2] || 0.75) / 0.75)
        );
      } else if (Array.isArray(spec.scale)) {
        rt.mesh.scale.set(...spec.scale);
      }
      if (Array.isArray(spec.paths) && spec.paths.length) {
        meta.paths = structuredClone(spec.paths);
      } else if (spec.path) {
        meta.path = structuredClone(spec.path);
        ensureOwnerPaths(meta);
      }
      meta.pathGapMode = spec.pathGapMode || 'hold';
      if (Array.isArray(spec.motionClips) && spec.motionClips.length) {
        meta.motionClips = structuredClone(spec.motionClips);
        ensureMotionClips(meta);
      } else if (spec.motion) {
        meta.motion = structuredClone(spec.motion);
        ensureMotionClips(meta);
      }
      if (Array.isArray(spec.opacityClips)) {
        meta.opacityClips = structuredClone(spec.opacityClips);
      }
      meta.locked = Boolean(spec.locked);
      rt.mesh.visible = meta.visible;
      if (meta.type === 'mannequin' && Array.isArray(spec.actionSequence) && spec.actionSequence.length) {
        for (const item of spec.actionSequence) {
          if (item?.actionId) {
            applyDynamicActionToMannequin(id, item.actionId, item.startTime ?? 0, item.speed ?? 1.0, null);
          }
        }
      }
    }

    const manCount = store.state.objects.filter((x) => x.type === 'mannequin').length;
    resetMannequinColorCursor(manCount);
    this.rebuildAllPaths();
  }

  setStageScale(scale = 1, opts = {}) {
    const s = scale === 100 ? 100 : scale === 10 ? 10 : 1;
    store.state.stageScale = s;
    if (this.stage?.group) {
      this.stage.group.scale.setScalar(s);
    }
    if (this.orbit) {
      this.orbit.maxDistance = 35 * s;
      this.orbit.minDistance = s >= 100 ? 1.0 : 0.5;
    }
    const camNear = s >= 100 ? 0.5 : s >= 10 ? 0.1 : 0.05;
    const camFar = s >= 100 ? 15000 : s >= 10 ? 1500 : 120;
    if (this.directorCamera) {
      this.directorCamera.near = camNear;
      this.directorCamera.far = camFar;
      this.directorCamera.updateProjectionMatrix();
    }
    if (this.programCamera) {
      this.programCamera.near = camNear;
      this.programCamera.far = camFar;
      this.programCamera.updateProjectionMatrix();
    }
    if (this.extraPipCamera) {
      this.extraPipCamera.near = camNear;
      this.extraPipCamera.far = camFar;
      this.extraPipCamera.updateProjectionMatrix();
    }
    // Expand shadow frustums & spotlight distance for larger outdoor spaces
    for (const [id, entry] of store.runtime.lights) {
      const l = entry.light;
      if (!l) continue;
      if (l.isSpotLight) l.distance = 26 * s;
      if (l.castShadow && l.shadow?.camera) {
        l.shadow.camera.far = 22 * Math.max(1, s);
        if (!l.isSpotLight) {
          const half = 5 * Math.min(s, 40);
          l.shadow.camera.left = -half;
          l.shadow.camera.right = half;
          l.shadow.camera.top = half;
          l.shadow.camera.bottom = -half;
        }
        l.shadow.camera.updateProjectionMatrix();
      }
    }
    if (!opts.silent) {
      store.emit('stageScale:changed', s);
      this.commitHistory();
    }
  }

  captureSnapshot() {
    return JSON.stringify({
      coordSystem: store.state.coordSystem,
      stageScale: store.state.stageScale || 1,
      aspect: store.state.aspect,
      renderPass: store.state.renderPass,
      cameras: store.state.cameras,
      activeCameraId: store.state.activeCameraId,
      lights: store.state.lights,
      ambientLight: store.state.ambientLight,
      envIntensity: store.state.envIntensity,
      backdrop: store.state.backdrop,
      timeline: {
        duration: store.state.timeline.duration,
        fps: store.state.timeline.fps,
        useCuts: store.state.timeline.useCuts,
        cuts: store.state.timeline.cuts,
        keyframes: store.state.timeline.keyframes,
      },
      objects: this._serializeObjectsList(true),
      selection: store.state.selection,
      selectedObjectIds: store.state.selectedObjectIds,
    });
  }

  restoreSnapshot(snapStr) {
    const data = JSON.parse(snapStr);

    if (data.coordSystem && data.coordSystem !== store.state.coordSystem) {
      store.state.coordSystem = data.coordSystem === 'y-up' ? 'y-up' : 'z-up';
      this.applyCoordSystemGizmo();
    }
    this.setStageScale(data.stageScale || 1, { silent: true });
    if (data.aspect) {
      store.state.aspect = data.aspect;
      this._updateProgramAspect();
    }
    if (data.renderPass) store.state.renderPass = data.renderPass;

    if (Array.isArray(data.cameras) && data.cameras.length) {
      store.state.cameras = data.cameras.map((c, idx) => ({
        ...c,
        id: c.id || `cam-${idx + 1}`,
        name: c.name || `CAM${idx + 1}`,
        position: Array.isArray(c.position) ? c.position : [0, 1.6, 4.5],
        target: Array.isArray(c.target)
          ? c.target
          : Array.isArray(c.lookAt)
            ? [...c.lookAt]
            : [0, 1.1, 0],
        fov: c.fov ?? 40,
        roll: c.roll ?? 0,
        aperture: c.aperture ?? 2.8,
        color: c.color || CAMERA_COLORS[idx % CAMERA_COLORS.length],
      }));
      store.state.activeCameraId = data.activeCameraId || store.state.cameras[0].id;
      this._rebuildCameraHelpers();
    }
    if (data.lightPreset && LIGHT_PRESETS[data.lightPreset] && !Array.isArray(data.lights)) {
      const preset = LIGHT_PRESETS[data.lightPreset];
      store.state.lightPreset = data.lightPreset;
      store.state.ambientLight = { ...preset.ambient };
      store.state.envIntensity = preset.envIntensity;
      store.state.lights = structuredClone(preset.lights);
      this._rebuildLights();
    } else if (Array.isArray(data.lights)) {
      store.state.lights = data.lights;
      if (data.ambientLight) store.state.ambientLight = data.ambientLight;
      if (typeof data.envIntensity === 'number') store.state.envIntensity = data.envIntensity;
      this._rebuildLights();
    }
    if (data.backdrop) {
      store.state.backdrop = { ...store.state.backdrop, ...data.backdrop };
      this.applyBackdrop();
    }
    if (data.timeline) {
      store.state.timeline.duration = data.timeline.duration ?? 8;
      store.state.timeline.fps = data.timeline.fps ?? 30;
      store.state.timeline.useCuts = data.timeline.useCuts ?? true;
      store.state.timeline.cuts = data.timeline.cuts || [];
      // Support AI-friendly rotationDeg inside keyframes too
      store.state.timeline.keyframes = (data.timeline.keyframes || []).map((k) => {
        if (Array.isArray(k.rotationDeg) && !Array.isArray(k.rotation)) {
          return {
            ...k,
            rotation: [
              (k.rotationDeg[0] || 0) * DEG,
              (k.rotationDeg[1] || 0) * DEG,
              (k.rotationDeg[2] || 0) * DEG,
            ],
          };
        }
        return k;
      });
    }

    this._restoreObjectsList(data.objects);
    this.rebuildAllPaths();

    // Restore selection if target still exists
    if (Array.isArray(data.selectedObjectIds) && data.selectedObjectIds.length > 1) {
      this.setSelectedObjects(data.selectedObjectIds, { silent: true });
    } else if (data.selection?.type === 'object' && store.runtime.objects.has(data.selection.id)) {
      this.selectEntity('object', data.selection.id, null, { silent: true });
    } else if (data.selection?.type === 'joint' && store.runtime.objects.has(data.selection.id)) {
      this.selectEntity('joint', data.selection.id, data.selection.jointName, { silent: true });
    } else if (data.selection?.type === 'ik' && store.runtime.objects.has(data.selection.id)) {
      this.selectEntity('ik', data.selection.id, data.selection.jointName, { silent: true });
    } else if (data.selection?.type === 'camera' && store.runtime.cameras.has(data.selection.id)) {
      this.selectEntity('camera', data.selection.id, null, { silent: true });
    } else if (data.selection?.type === 'light' && store.runtime.lights.has(data.selection.id)) {
      this.selectEntity('light', data.selection.id, null, { silent: true });
    } else {
      this.clearSelection(true);
    }

    store.emit('project:loaded');
    store.emit('objects:changed');
    store.emit('cameras:changed');
    store.emit('lights:changed');
    store.emit('backdrop:changed');
    store.emit('timeline:changed');
    store.emit('selection:changed', store.state.selection);
  }

  exportProjectJSON() {
    const objects = this._serializeObjectsList(true);
    const mergedGeometries = {};
    for (const o of objects) {
      if (o.type === 'merged' && o.mergedGeomRef && this._mergedGeomBank.has(o.mergedGeomRef)) {
        mergedGeometries[o.mergedGeomRef] = this._mergedGeomBank.get(o.mergedGeomRef);
      }
    }
    const payload = {
      version: 2,
      coordSystem: store.state.coordSystem,
      stageScale: store.state.stageScale || 1,
      aspect: store.state.aspect,
      renderPass: store.state.renderPass,
      cameras: store.state.cameras,
      activeCameraId: store.state.activeCameraId,
      lights: store.state.lights,
      ambientLight: store.state.ambientLight,
      envIntensity: store.state.envIntensity,
      backdrop: store.state.backdrop,
      timeline: {
        duration: store.state.timeline.duration,
        fps: store.state.timeline.fps,
        useCuts: store.state.timeline.useCuts,
        cuts: store.state.timeline.cuts,
        keyframes: store.state.timeline.keyframes,
      },
      objects,
    };
    if (Object.keys(mergedGeometries).length > 0) {
      payload.mergedGeometries = mergedGeometries;
    }
    return JSON.stringify(payload, null, 2);
  }

  importProjectJSON(jsonStr) {
    const data = JSON.parse(jsonStr);
    if (data.mergedGeometries && typeof data.mergedGeometries === 'object') {
      for (const [refKey, parts] of Object.entries(data.mergedGeometries)) {
        if (Array.isArray(parts)) {
          this._mergedGeomBank.set(refKey, parts);
        }
      }
    }

    if (data.coordSystem) {
      store.state.coordSystem = data.coordSystem === 'y-up' ? 'y-up' : 'z-up';
      this.applyCoordSystemGizmo();
    }
    this.setStageScale(data.stageScale || 1, { silent: true });
    if (data.aspect) {
      store.state.aspect = data.aspect;
      this._updateProgramAspect();
    }
    if (data.renderPass) store.state.renderPass = data.renderPass;
    if (Array.isArray(data.cameras) && data.cameras.length) {
      store.state.cameras = data.cameras.map((c, idx) => ({
        ...c,
        id: c.id || `cam-${idx + 1}`,
        name: c.name || `CAM${idx + 1}`,
        position: Array.isArray(c.position) ? c.position : [0, 1.6, 4.5],
        target: Array.isArray(c.target)
          ? c.target
          : Array.isArray(c.lookAt)
            ? [...c.lookAt]
            : [0, 1.1, 0],
        fov: c.fov ?? 40,
        roll: c.roll ?? 0,
        aperture: c.aperture ?? 2.8,
        color: c.color || CAMERA_COLORS[idx % CAMERA_COLORS.length],
      }));
      store.state.activeCameraId = data.activeCameraId || store.state.cameras[0].id;
      this._rebuildCameraHelpers();
    }
    if (data.lightPreset && LIGHT_PRESETS[data.lightPreset] && !Array.isArray(data.lights)) {
      const preset = LIGHT_PRESETS[data.lightPreset];
      store.state.lightPreset = data.lightPreset;
      store.state.ambientLight = { ...preset.ambient };
      store.state.envIntensity = preset.envIntensity;
      store.state.lights = structuredClone(preset.lights);
      this._rebuildLights();
    } else if (Array.isArray(data.lights)) {
      store.state.lights = data.lights;
      if (data.ambientLight) store.state.ambientLight = data.ambientLight;
      if (typeof data.envIntensity === 'number') store.state.envIntensity = data.envIntensity;
      this._rebuildLights();
    }
    if (data.backdrop) {
      store.state.backdrop = { ...store.state.backdrop, ...data.backdrop };
      this.applyBackdrop();
    }
    if (data.timeline) {
      store.state.timeline.duration = data.timeline.duration ?? 8;
      store.state.timeline.fps = data.timeline.fps ?? 30;
      store.state.timeline.useCuts = data.timeline.useCuts ?? true;
      store.state.timeline.cuts = data.timeline.cuts || [];
      // Support AI-friendly rotationDeg inside keyframes too
      store.state.timeline.keyframes = (data.timeline.keyframes || []).map((k) => {
        if (Array.isArray(k.rotationDeg) && !Array.isArray(k.rotation)) {
          return {
            ...k,
            rotation: [
              (k.rotationDeg[0] || 0) * DEG,
              (k.rotationDeg[1] || 0) * DEG,
              (k.rotationDeg[2] || 0) * DEG,
            ],
          };
        }
        return k;
      });
    }
    this._restoreObjectsList(data.objects);

    // v2.0: Support AI-scheduled multi-character groupActionSequence[] at scene root!
    if (Array.isArray(data.groupActionSequence) && data.groupActionSequence.length) {
      for (const item of data.groupActionSequence) {
        if (!item?.actionId) continue;
        applyGroupActionToSelection(
          item.actionId,
          Array.isArray(item.actors) ? item.actors : [],
          item.startTime ?? 0,
          item.speed ?? 1.0,
          this,
          {
            anchorPos: item.anchorPos,
            anchorYawDeg: item.anchorYawDeg ?? 0,
            silent: true,
          }
        );
      }
      this.evaluateAtTime(store.state.timeline.currentTime || 0, 0, false, true);
    }

    store.emit('project:loaded');
    store.emit('objects:changed');
    store.emit('cameras:changed');
    store.emit('lights:changed');
    store.emit('backdrop:changed');
    store.emit('timeline:changed');
    this.commitHistory();
  }
}
