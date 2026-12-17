// Central reactive state store for Director Studio Unified
// Combines 3D Director Studio (multi-cam, timeline, MP4/3-pass export)
// + Director Prompt Studio (clay lighting, DoF, bilingual prompts, storyboards)
// + 3D Paths, Blender-style Parent-Child hierarchy, and Procedural Actions.

export const ASPECT_PRESETS = {
  '16:9': { label: '16:9 寬銀幕', ratio: 16 / 9, en: '16:9 widescreen cinematic frame', zh: '16:9 寬銀幕電影畫幅' },
  '9:16': { label: '9:16 直式短片', ratio: 9 / 16, en: '9:16 vertical portrait frame', zh: '9:16 直式豎屏畫幅' },
  '1:1': { label: '1:1 方形社群', ratio: 1, en: '1:1 square composition', zh: '1:1 正方形畫幅' },
  '2.35:1': { label: '2.35:1 電影寬幅', ratio: 2.35, en: '2.35:1 anamorphic cinema widescreen', zh: '2.35:1 變形寬銀幕電影畫幅' },
  '4:3': { label: '4:3 經典比例', ratio: 4 / 3, en: '4:3 classic academy ratio', zh: '4:3 經典復古畫幅' },
};

export const RESOLUTION_PRESETS = {
  '1280x720': { width: 1280, height: 720, label: '720p HD (1280×720)' },
  '1920x1080': { width: 1920, height: 1080, label: '1080p Full HD (1920×1080)' },
  '1080x1920': { width: 1080, height: 1920, label: '1080p 直式 (1080×1920)' },
  '1080x1080': { width: 1080, height: 1080, label: '1080 方形 (1080×1080)' },
  '2560x1440': { width: 2560, height: 1440, label: '2K QHD (2560×1440)' },
  '3840x2160': { width: 3840, height: 2160, label: '4K UHD (3840×2160)' },
};

export const MODEL_PRESETS = {
  flux: { id: 'flux', label: 'Flux (文生圖)', mode: 't2i', desc: '精準攝影自然語言，強調鏡頭、光影與材質層次' },
  qwen: { id: 'qwen', label: 'Qwen (文生圖 / LLM)', mode: 't2i', desc: '結構清晰的中英自然語言，適合 Qwen-Image 與 Qwen 擴寫' },
  ltx: { id: 'ltx', label: 'LTX-2.3 (視頻)', mode: 'i2v', desc: '單段流暢電影鏡頭敘事，強調運鏡、時間動態與光影連續性' },
  wan: { id: 'wan', label: 'Wan 2.2 (視頻)', mode: 'i2v', desc: '景別＋主體動作＋運鏡節奏＋光影氛圍結構' },
  veo: { id: 'veo', label: 'Gemini Flow / Veo', mode: 'i2v', desc: '電影導演級鏡頭語言：光學、空間關係、動態運鏡與陰影氛圍' },
  'llm-spec': { id: 'llm-spec', label: 'LLM 結構化規格書', mode: 'i2v', desc: '清晰欄位化格式，直接貼給 Gemini / Qwen 加工成完整腳本' },
};

export const CAMERA_MODIFIER_CATALOG = [
  { id: 'pov', label: 'POV 第一人稱', en: 'first-person POV perspective', zh: '第一人稱主觀視角（POV）' },
  { id: 'frame-in-frame', label: '框中框構圖', en: 'frame-within-a-frame composition', zh: '框中框層次構圖' },
  { id: 'reflection', label: '倒影構圖', en: 'reflection shot capturing mirrored imagery', zh: '倒影鏡面構圖' },
];

export const LIGHT_MODIFIER_CATALOG = [
  { id: 'volumetric', label: '體積光束 Volumetric', en: 'volumetric light shafts cutting through atmospheric haze', zh: '穿透空氣薄霧的體積光束（丁達爾光）' },
  { id: 'window', label: '窗光 Window', en: 'natural directional window light with soft interior falloff', zh: '具方向性的自然窗光與柔和明暗過渡' },
  { id: 'venetian', label: '百葉窗條紋影', en: 'venetian blind slatted shadow patterns across subject and background', zh: '百葉窗條紋光影灑落於主體與背景' },
  { id: 'dappled', label: '斑駁樹影 Dappled', en: 'dappled light filtering through foliage', zh: '穿透枝葉的斑駁光影' },
  { id: 'practical', label: '實景燈光 Practical', en: 'motivated practical light sources visible within the environment', zh: '融合環境實景燈具的自然光源' },
  { id: 'firelight', label: '火光搖曳 Firelight', en: 'warm flickering firelight casting organic shifting shadows', zh: '溫暖搖曳的火光與動態陰影' },
  { id: 'screen-glow', label: '螢幕冷光 Screen Glow', en: 'cool ambient screen glow illuminating the face', zh: '螢幕散發的冷調微光照亮主體' },
  { id: 'bounce', label: '柔反射補光 Bounce', en: 'subtle natural bounce light lifting shadow detail', zh: '柔和環境反射補光提亮暗部細節' },
  { id: 'passing', label: '車燈掃過 Passing (動態)', en: 'dynamic passing light sweeping across the scene', zh: '動態掃過畫面的移動光束' },
  { id: 'strobe', label: '頻閃光 Strobe (動態)', en: 'dramatic intermittent strobe light flashes', zh: '戲劇性間歇頻閃燈光' },
  { id: 'day-for-night', label: '日轉夜 Day for Night', en: 'day-for-night underexposed cool blue cinematic grading', zh: '日轉夜冷藍低曝電影影調' },
];

export const LIGHT_PRESETS = {
  studio: {
    name: '攝影棚三點光',
    ambient: { color: '#b7c7e8', intensity: 0.42 },
    envIntensity: 0.65,
    backdropColor: '#1a1f2c',
    lights: [
      { id: 'light-key', name: '主光 (Key)', color: '#fff3e0', intensity: 3.2, position: [3.2, 4.2, 3.2], enabled: true, quality: 'soft', lightType: 'directional' },
      { id: 'light-fill', name: '補光 (Fill)', color: '#9bc4ff', intensity: 1.25, position: [-3.8, 2.4, 2.5], enabled: true, quality: 'soft', lightType: 'directional' },
      { id: 'light-rim', name: '輪廓光 (Rim)', color: '#7dd3fc', intensity: 2.2, position: [-1.4, 3.4, -3.6], enabled: true, quality: 'hard', lightType: 'directional' },
    ],
  },
  rembrandt: {
    name: '倫勃朗光 (Rembrandt)',
    ambient: { color: '#1e2536', intensity: 0.18 },
    envIntensity: 0.28,
    backdropColor: '#181b22',
    lights: [
      { id: 'light-key', name: '主光 (Key)', color: '#ffd9a8', intensity: 4.4, position: [3.0, 3.6, 2.2], enabled: true, quality: 'medium', lightType: 'directional' },
      { id: 'light-fill', name: '補光 (Fill)', color: '#6b8cc7', intensity: 0.45, position: [-3.4, 2.0, 2.6], enabled: true, quality: 'soft', lightType: 'directional' },
      { id: 'light-rim', name: '輪廓光 (Rim)', color: '#ffe4c4', intensity: 2.0, position: [-2.2, 3.2, -3.2], enabled: true, quality: 'hard', lightType: 'directional' },
    ],
  },
  split: {
    name: '陰陽臉側光 (Split)',
    ambient: { color: '#161b29', intensity: 0.12 },
    envIntensity: 0.2,
    backdropColor: '#14171e',
    lights: [
      { id: 'light-key', name: '主光 (Key)', color: '#fff0db', intensity: 4.8, position: [4.2, 2.0, 0.15], enabled: true, quality: 'hard', lightType: 'directional' },
      { id: 'light-fill', name: '補光 (Fill)', color: '#3b82f6', intensity: 0.25, position: [-4.0, 1.8, 1.5], enabled: true, quality: 'soft', lightType: 'directional' },
      { id: 'light-rim', name: '輪廓光 (Rim)', color: '#93c5fd', intensity: 1.6, position: [-2.5, 3.0, -3.4], enabled: true, quality: 'hard', lightType: 'directional' },
    ],
  },
  butterfly: {
    name: '蝴蝶光 (Butterfly)',
    ambient: { color: '#dbe7f5', intensity: 0.48 },
    envIntensity: 0.72,
    backdropColor: '#242834',
    lights: [
      { id: 'light-key', name: '主光 (Key)', color: '#fff8ef', intensity: 3.6, position: [0.1, 4.5, 3.0], enabled: true, quality: 'soft', lightType: 'directional' },
      { id: 'light-fill', name: '補光 (Fill)', color: '#e2ecff', intensity: 1.35, position: [0.0, 0.9, 3.4], enabled: true, quality: 'soft', lightType: 'directional' },
      { id: 'light-rim', name: '輪廓光 (Rim)', color: '#ffffff', intensity: 1.8, position: [0.0, 3.8, -3.4], enabled: true, quality: 'soft', lightType: 'directional' },
    ],
  },
  theatrical: {
    name: '舞台聚光燈 (Theatrical)',
    ambient: { color: '#11141c', intensity: 0.08 },
    envIntensity: 0.12,
    backdropColor: '#0e1016',
    lights: [
      { id: 'light-key', name: '主光 (Key)', color: '#fff6e5', intensity: 6.2, position: [2.2, 5.2, 1.6], enabled: true, quality: 'hard', lightType: 'spot' },
      { id: 'light-fill', name: '補光 (Fill)', color: '#334155', intensity: 0.15, position: [-3.2, 2.0, 2.2], enabled: false, quality: 'soft', lightType: 'directional' },
      { id: 'light-rim', name: '輪廓光 (Rim)', color: '#cbd5e1', intensity: 1.2, position: [-1.8, 3.6, -3.4], enabled: false, quality: 'hard', lightType: 'directional' },
    ],
  },
  silhouette: {
    name: '逆光剪影 (Silhouette)',
    ambient: { color: '#141a2b', intensity: 0.1 },
    envIntensity: 0.15,
    backdropColor: '#111520',
    lights: [
      { id: 'light-key', name: '主光 (Key)', color: '#ffae52', intensity: 5.2, position: [0.15, 2.6, -4.4], enabled: true, quality: 'hard', lightType: 'directional' },
      { id: 'light-fill', name: '補光 (Fill)', color: '#38bdf8', intensity: 0.2, position: [-2.6, 1.8, 2.8], enabled: false, quality: 'soft', lightType: 'directional' },
      { id: 'light-rim', name: '輪廓光 (Rim)', color: '#ffd166', intensity: 3.0, position: [-1.8, 3.4, -3.6], enabled: true, quality: 'hard', lightType: 'directional' },
    ],
  },
  tealOrange: {
    name: '青橙電影色 (Teal & Orange)',
    ambient: { color: '#1a3845', intensity: 0.28 },
    envIntensity: 0.42,
    backdropColor: '#121d24',
    lights: [
      { id: 'light-key', name: '主光 (Key)', color: '#ff9642', intensity: 4.0, position: [3.4, 3.2, 2.6], enabled: true, quality: 'medium', lightType: 'directional' },
      { id: 'light-fill', name: '補光 (Fill)', color: '#22d3ee', intensity: 1.6, position: [-3.6, 2.2, 2.2], enabled: true, quality: 'soft', lightType: 'directional' },
      { id: 'light-rim', name: '輪廓光 (Rim)', color: '#06b6d4', intensity: 2.8, position: [-1.8, 3.4, -3.5], enabled: true, quality: 'hard', lightType: 'directional' },
    ],
  },
  golden: {
    name: '黃金日落 (Golden Hour)',
    ambient: { color: '#6b4938', intensity: 0.38 },
    envIntensity: 0.6,
    backdropColor: '#231915',
    lights: [
      { id: 'light-key', name: '主光 (Key)', color: '#ff9d42', intensity: 4.2, position: [4.8, 1.55, 2.2], enabled: true, quality: 'soft', lightType: 'directional' },
      { id: 'light-fill', name: '補光 (Fill)', color: '#6488ea', intensity: 0.85, position: [-3.5, 3.0, 2.0], enabled: true, quality: 'soft', lightType: 'directional' },
      { id: 'light-rim', name: '輪廓光 (Rim)', color: '#ffd166', intensity: 2.6, position: [-2.2, 2.2, -3.4], enabled: true, quality: 'medium', lightType: 'directional' },
    ],
  },
  blueHour: {
    name: '藍調時刻 (Blue Hour)',
    ambient: { color: '#2c4a7a', intensity: 0.38 },
    envIntensity: 0.48,
    backdropColor: '#131d31',
    lights: [
      { id: 'light-key', name: '主光 (Key)', color: '#60a5fa', intensity: 3.4, position: [-3.6, 2.6, 2.6], enabled: true, quality: 'soft', lightType: 'directional' },
      { id: 'light-fill', name: '補光 (Fill)', color: '#312e81', intensity: 0.9, position: [3.2, 2.2, 2.4], enabled: true, quality: 'soft', lightType: 'directional' },
      { id: 'light-rim', name: '輪廓光 (Rim)', color: '#93c5fd', intensity: 2.2, position: [1.6, 3.4, -3.6], enabled: true, quality: 'medium', lightType: 'directional' },
    ],
  },
  noir: {
    name: '低調月光 (Low-Key / Noir)',
    ambient: { color: '#1b263b', intensity: 0.14 },
    envIntensity: 0.22,
    backdropColor: '#0e1118',
    lights: [
      { id: 'light-key', name: '主光 (Key)', color: '#cfe0ff', intensity: 4.6, position: [2.8, 4.6, 1.4], enabled: true, quality: 'hard', lightType: 'directional' },
      { id: 'light-fill', name: '補光 (Fill)', color: '#3b82f6', intensity: 0.35, position: [-3.5, 1.8, 2.5], enabled: true, quality: 'soft', lightType: 'directional' },
      { id: 'light-rim', name: '輪廓光 (Rim)', color: '#ffffff', intensity: 2.8, position: [-1.8, 3.6, -3.8], enabled: true, quality: 'hard', lightType: 'directional' },
    ],
  },
  cyberpunk: {
    name: '賽博霓虹 (Neon)',
    ambient: { color: '#3b1d5a', intensity: 0.3 },
    envIntensity: 0.45,
    backdropColor: '#110d20',
    lights: [
      { id: 'light-key', name: '主光 (Key)', color: '#ff2e93', intensity: 3.8, position: [3.4, 3.2, 2.6], enabled: true, quality: 'medium', lightType: 'directional' },
      { id: 'light-fill', name: '補光 (Fill)', color: '#00f0ff', intensity: 2.6, position: [-3.6, 2.2, 2.0], enabled: true, quality: 'soft', lightType: 'directional' },
      { id: 'light-rim', name: '輪廓光 (Rim)', color: '#a855f7', intensity: 3.2, position: [0.0, 3.8, -3.5], enabled: true, quality: 'hard', lightType: 'directional' },
    ],
  },
  monoRed: {
    name: '單色紅 (Monochrome Red)',
    ambient: { color: '#450a0a', intensity: 0.25 },
    envIntensity: 0.25,
    backdropColor: '#18080a',
    lights: [
      { id: 'light-key', name: '主光 (Key)', color: '#ff2424', intensity: 4.5, position: [3.2, 3.0, 2.4], enabled: true, quality: 'hard', lightType: 'directional' },
      { id: 'light-fill', name: '補光 (Fill)', color: '#7f1d1d', intensity: 0.6, position: [-3.2, 2.0, 2.2], enabled: true, quality: 'soft', lightType: 'directional' },
      { id: 'light-rim', name: '輪廓光 (Rim)', color: '#ff5c5c', intensity: 2.8, position: [-1.5, 3.4, -3.6], enabled: true, quality: 'hard', lightType: 'directional' },
    ],
  },
  highkey: {
    name: '高調純白棚 (High Key)',
    ambient: { color: '#ffffff', intensity: 1.15 },
    envIntensity: 1.0,
    backdropColor: '#dfe5ee',
    lights: [
      { id: 'light-key', name: '主光 (Key)', color: '#ffffff', intensity: 2.6, position: [3.0, 4.5, 3.5], enabled: true, quality: 'soft', lightType: 'directional' },
      { id: 'light-fill', name: '補光 (Fill)', color: '#f8fafc', intensity: 2.1, position: [-3.5, 3.2, 3.0], enabled: true, quality: 'soft', lightType: 'directional' },
      { id: 'light-rim', name: '輪廓光 (Rim)', color: '#e0f2fe', intensity: 1.6, position: [0.0, 4.0, -3.5], enabled: true, quality: 'soft', lightType: 'directional' },
    ],
  },
};

// Unified rainbow palette for BOTH mannequins and cameras: 紅、橙、黃、綠、青、藍、紫
export const MANNEQUIN_RAINBOW_COLORS = [
  { name: '紅', hex: '#ef4444' },
  { name: '橙', hex: '#f97316' },
  { name: '黃', hex: '#eab308' },
  { name: '綠', hex: '#22c55e' },
  { name: '青', hex: '#06b6d4' },
  { name: '藍', hex: '#3b82f6' },
  { name: '紫', hex: '#a855f7' },
];

export const CAMERA_COLORS = MANNEQUIN_RAINBOW_COLORS.map((c) => c.hex);

export const KEYFRAME_COLOR_PALETTE = [
  '#ef4444', '#f97316', '#eab308', '#22c55e', '#06b6d4', '#3b82f6', '#a855f7', '#ec4899', '#f8fafc',
];

let uidCounter = 100;
let mannequinColorCursor = 0;

export function genId(prefix = 'id') {
  uidCounter += 1;
  return `${prefix}-${uidCounter}`;
}

export function nextMannequinColor() {
  const entry = MANNEQUIN_RAINBOW_COLORS[mannequinColorCursor % MANNEQUIN_RAINBOW_COLORS.length];
  mannequinColorCursor += 1;
  return entry;
}

export function getRainbowColorByIndex(idx) {
  return MANNEQUIN_RAINBOW_COLORS[idx % MANNEQUIN_RAINBOW_COLORS.length].hex;
}

export function resetMannequinColorCursor(count = 0) {
  mannequinColorCursor = count;
}

export function syncUidCounter(id) {
  if (typeof id !== 'string') return;
  const m = id.match(/-(\d+)$/);
  if (m) {
    const n = parseInt(m[1], 10);
    if (n >= uidCounter) uidCounter = n + 1;
  }
}

export function createInitialState() {
  return {
    workspaceMode: 'director', // 'director' (排戲與匯出) | 'prompt' (光影與提示詞)
    viewMode: 'director', // 'director' | 'program'
    coordSystem: 'z-up', // Fixed default: Z 上下, Y 前後, X 左右
    stageScale: 1, // 1 (1:1 室內) | 10 (1:10 街道公路) | 100 (1:100 大場景)
    importScaleMode: 'match-mannequin',
    aspect: '16:9',
    renderPass: 'beauty', // 'beauty' | 'clay' | 'depth' | 'normal' | 'wireframe'
    depthRange: { near: 0.8, far: 10.0 },
    cameraTransition: 'cut', // 'cut' | 'smooth'
    transformMode: 'translate', // 'translate' | 'rotate' | 'scale'
    objectsLocked: false,

    overlays: {
      grid: true,
      thirds: true,
      safeFrame: false,
      crosshair: false,
      helpers: true,
      scaleRuler: true,
      stageFloor: true,
      pipMonitor: true,
      studioWalls: false,
      dofPreview: false,
      showPaths: true,
      exportPaths: false, // Include 3D path lines & arrows in PNG/MP4 export
    },

    cameras: [
      {
        id: 'cam-1',
        name: 'CAM1',
        position: [0.35, 1.55, 4.35],
        target: [0, 1.05, 0],
        fov: 38,
        roll: 0,
        aperture: 2.8,
        motion: 'none',
        motionSpeed: 0.25,
        motionAmp: 0.65,
        color: CAMERA_COLORS[0],
        parentId: null,
        parentBone: null,
        path: null,
      },
    ],
    activeCameraId: 'cam-1',
    extraPips: [], // Up to 3 extra PiP preview monitors: [{ id, cameraId }]

    lightPreset: 'studio',
    ambientLight: { color: '#b7c7e8', intensity: 0.42 },
    envIntensity: 0.65,
    lights: structuredClone(LIGHT_PRESETS.studio.lights),

    backdrop: {
      mode: 'studio',
      color: '#1a1f2c',
      fogEnabled: false,
      fogColor: '#1a1f2c',
      fogDensity: 0.045,
      imageName: '',
      hdriName: '',
    },

    objects: [],

    selection: {
      type: null, // 'object' | 'camera' | 'light' | 'joint' | 'ik' | 'pathPoint'
      id: null,
      jointName: null,
      pointIndex: null,
      ownerType: null,
    },
    selectedObjectIds: [],

    timeline: {
      duration: 8.0,
      fps: 30,
      currentTime: 0,
      playing: false,
      loop: true,
      useCuts: true,
      filterSelectedOnly: false,
      selectedKeyframeId: null,
      cuts: [
        { id: 'cut-1', time: 0.0, cameraId: 'cam-1' },
      ],
      keyframes: [],
    },

    promptSettings: {
      model: 'flux',
      lang: 'bilingual',
      subjectText: '',
      focusObjectId: null,
      cameraModifiers: [],
      lightModifiers: [],
      include: {
        shotAndAngle: true,
        spatialRelations: true,
        lensAndDof: true,
        composition: true,
        lighting: true,
        motion: true,
      },
    },

    exportSettings: {
      resolution: '1920x1080',
      resolutionKey: '1920x1080',
      fps: 30,
      bitrateMbps: 10,
      transparentPng: false,
      hideFloorOnPng: false,
      format: 'mp4',
      exportPaths: false,
      recording: false,
      exporting: false,
    },

    recording: {
      isRecording: false,
      elapsed: 0,
      frameCount: 0,
    },

    inspectorTab: 'stage', // 'stage' | 'pose' | 'camera' | 'light' | 'prompt' | 'export'
  };
}

class Store {
  constructor() {
    this.state = createInitialState();
    this.listeners = new Map();
    this.runtime = {
      objects: new Map(), // id -> { mesh, mixer, clips, mannequin, vrm, imageDataUrl, ... }
      cameras: new Map(), // id -> { helperMesh }
      lights: new Map(), // id -> { threeLight, helperMesh }
      paths: new Map(), // key (`object:${id}` | `camera:${id}` | `light:${id}`) -> { group, pointMeshes }
      backdropTexture: null,
      hdriTexture: null,
    };
  }

  on(event, fn) {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event).add(fn);
    return () => this.listeners.get(event)?.delete(fn);
  }

  emit(event, payload) {
    this.listeners.get(event)?.forEach((fn) => fn(payload, this.state));
    if (event !== '*') {
      this.listeners.get('*')?.forEach((fn) => fn({ event, payload }, this.state));
    }
  }

  getActiveCamera() {
    return this.state.cameras.find((c) => c.id === this.state.activeCameraId) || this.state.cameras[0];
  }

  getSelectedObjectMeta() {
    if (
      this.state.selection.type === 'object' ||
      this.state.selection.type === 'joint' ||
      this.state.selection.type === 'ik' ||
      this.state.selection.type === 'pivot'
    ) {
      return this.state.objects.find((o) => o.id === this.state.selection.id) || null;
    }
    if (
      (this.state.selection.type === 'pathPoint' ||
        this.state.selection.type === 'pathMarker' ||
        this.state.selection.type === 'pathSegment') &&
      this.state.selection.ownerType === 'object'
    ) {
      return this.state.objects.find((o) => o.id === this.state.selection.id) || null;
    }
    return null;
  }

  getSelectedCameraMeta() {
    if (this.state.selection.type === 'camera') {
      return this.state.cameras.find((c) => c.id === this.state.selection.id) || null;
    }
    if (
      (this.state.selection.type === 'pathPoint' ||
        this.state.selection.type === 'pathMarker' ||
        this.state.selection.type === 'pathSegment') &&
      this.state.selection.ownerType === 'camera'
    ) {
      return this.state.cameras.find((c) => c.id === this.state.selection.id) || null;
    }
    return null;
  }

  getSelectedLightMeta() {
    if (this.state.selection.type === 'light') {
      return this.state.lights.find((l) => l.id === this.state.selection.id) || null;
    }
    if (
      (this.state.selection.type === 'pathPoint' ||
        this.state.selection.type === 'pathMarker' ||
        this.state.selection.type === 'pathSegment') &&
      this.state.selection.ownerType === 'light'
    ) {
      return this.state.lights.find((l) => l.id === this.state.selection.id) || null;
    }
    return null;
  }

  getSelectedObjectIds() {
    if (this.state.selectedObjectIds?.length) {
      return this.state.selectedObjectIds.filter((id) =>
        this.state.objects.some((o) => o.id === id)
      );
    }
    const sel = this.state.selection;
    if ((sel.type === 'object' || sel.type === 'joint' || sel.type === 'ik') && sel.id) {
      return [sel.id];
    }
    return [];
  }

  getObjectChildren(parentId) {
    return this.state.objects.filter((o) => o.parentId === parentId);
  }

  isDescendant(potentialChildId, potentialAncestorId) {
    let curr = this.state.objects.find((o) => o.id === potentialChildId);
    let guard = 0;
    while (curr && curr.parentId && guard < 32) {
      if (curr.parentId === potentialAncestorId) return true;
      curr = this.state.objects.find((o) => o.id === curr.parentId);
      guard += 1;
    }
    return false;
  }

  getTopLevelGroupId(objId) {
    let curr = this.state.objects.find((o) => o.id === objId);
    let guard = 0;
    while (curr && curr.parentId && guard < 32) {
      const parent = this.state.objects.find((o) => o.id === curr.parentId);
      if (!parent) break;
      curr = parent;
      guard += 1;
    }
    return curr ? curr.id : objId;
  }

  getEntityColor(targetType, targetId) {
    if (targetType === 'camera') {
      const cam = this.state.cameras.find((c) => c.id === targetId);
      return cam?.color || '#3b82f6';
    }
    if (targetType === 'light') {
      const l = this.state.lights.find((x) => x.id === targetId);
      return l?.color || '#fbbf24';
    }
    const obj = this.state.objects.find((o) => o.id === targetId);
    return obj?.color || '#f59e0b';
  }

  getEntityName(targetType, targetId) {
    if (targetType === 'camera') {
      return this.state.cameras.find((c) => c.id === targetId)?.name || '機位';
    }
    if (targetType === 'light') {
      return this.state.lights.find((x) => x.id === targetId)?.name || '燈光';
    }
    return this.state.objects.find((o) => o.id === targetId)?.name || '物件';
  }
}

export const store = new Store();

export function isZUp() {
  return store.state.coordSystem === 'z-up';
}

export function toDisplayVec3(vec) {
  return isZUp() ? [vec[0], vec[2], vec[1]] : [vec[0], vec[1], vec[2]];
}

export function fromDisplayVec3(vec) {
  return isZUp() ? [vec[0], vec[2], vec[1]] : [vec[0], vec[1], vec[2]];
}
