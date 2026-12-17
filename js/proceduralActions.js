/**
 * Parametric Procedural Actions + Expanded Cinematic Single & Pair Pose Library
 * - Procedural actions (walk, run, talk, idle) are 100% deterministic from time `t`,
 *   so scrubbing the timeline and exporting MP4 always match frame-for-frame.
 * - Includes categorized cinematic single-person poses and two-person interaction pair presets.
 */

export const PROCEDURAL_ACTION_CATALOG = [
  { key: 'none', label: '靜態姿勢 (無循環動作)' },
  { key: 'walk', label: '🚶 走路 (Walk)' },
  { key: 'run', label: '🏃 跑步 / 急走 (Run)' },
  { key: 'talk', label: '🗣️ 說話手勢 (Talk)' },
  { key: 'idle', label: '🧍 自然呼吸待機 (Idle)' },
];

export function createDefaultMotion(type = 'walk') {
  if (type === 'run') {
    return {
      type: 'run',
      startTime: 0.0,
      endTime: 6.0,
      cycleDuration: 0.52,
      stride: 1.2,
      armSwing: 1.25,
      lean: 14,
      bounce: 1.2,
    };
  }
  if (type === 'talk') {
    return {
      type: 'talk',
      startTime: 0.0,
      endTime: 6.0,
      cycleDuration: 1.4,
      stride: 0.5,
      armSwing: 1.0,
      lean: 0,
      bounce: 0.5,
    };
  }
  if (type === 'idle') {
    return {
      type: 'idle',
      startTime: 0.0,
      endTime: 8.0,
      cycleDuration: 2.6,
      stride: 0.5,
      armSwing: 0.5,
      lean: 0,
      bounce: 0.6,
    };
  }
  return {
    type: type || 'none',
    startTime: 0.0,
    endTime: 6.0,
    cycleDuration: 0.95, // seconds per full 2-step cycle (bigger = slower walk)
    stride: 1.0,
    armSwing: 1.0,
    lean: 4,
    bounce: 1.0,
  };
}

/**
 * Normalize legacy single `objMeta.motion` or `objMeta.motionClips[]` into a clean array of timed clips.
 * Each clip: { id, type, enabled, startTime, duration, cycleDuration, stride, armSwing, lean, bounce, syncWithPaths }
 */
export function ensureMotionClips(objMeta) {
  if (!objMeta) return [];
  if (!Array.isArray(objMeta.motionClips)) {
    objMeta.motionClips = [];
  }
  // Auto-migrate legacy single `objMeta.motion`
  if (objMeta.motion && objMeta.motion.type && objMeta.motion.type !== 'none') {
    const start = Math.max(0, Number(objMeta.motion.startTime ?? 0));
    const end = Number(objMeta.motion.endTime ?? (start + (objMeta.motion.duration ?? 4)));
    const duration = Math.max(0.2, Number((end - start).toFixed(2)));
    objMeta.motionClips.push({
      ...createDefaultMotion(objMeta.motion.type),
      ...objMeta.motion,
      id: objMeta.motion.id || `mot_${Date.now().toString(36)}_${Math.floor(Math.random() * 999)}`,
      enabled: objMeta.motion.enabled !== false,
      startTime: start,
      duration,
    });
    objMeta.motion = null;
  }
  for (let i = 0; i < objMeta.motionClips.length; i++) {
    const c = objMeta.motionClips[i];
    if (!c.id) c.id = `mot_${i + 1}`;
    if (c.enabled === undefined) c.enabled = true;
    c.startTime = Math.max(0, Number(c.startTime ?? 0));
    if (typeof c.duration !== 'number' || !Number.isFinite(c.duration)) {
      const end = typeof c.endTime === 'number' ? c.endTime : c.startTime + 3.0;
      c.duration = Math.max(0.2, Number((end - c.startTime).toFixed(2)));
    } else {
      c.duration = Math.max(0.2, c.duration);
    }
  }
  return objMeta.motionClips;
}

/**
 * Find the active procedural motion clip covering `time` (last matching clip wins if overlapping).
 */
export function findActiveMotionClip(objMeta, time) {
  const clips = ensureMotionClips(objMeta);
  let active = null;
  for (const c of clips) {
    if (!c || c.enabled === false || !c.type || c.type === 'none') continue;
    const start = c.startTime ?? 0;
    const end = start + Math.max(0.2, c.duration ?? 3.0);
    if (time >= start - 1e-4 && time <= end + 1e-4) {
      active = c;
    }
  }
  return active;
}

/**
 * Evaluate procedural joint rotations (degrees) + hipsY at timeline `time`.
 * Returns null if motion is 'none' or outside [startTime, startTime + duration].
 */
export function evaluateProceduralPose(motion, time) {
  if (!motion || !motion.type || motion.type === 'none' || motion.enabled === false) return null;

  const start = motion.startTime ?? 0;
  const end =
    typeof motion.duration === 'number'
      ? start + Math.max(0.2, motion.duration)
      : (motion.endTime ?? 8);
  if (time < start - 1e-4 || time > end + 1e-4) {
    return null;
  }

  const cycle = Math.max(0.2, motion.cycleDuration ?? 0.95);
  const stride = motion.stride ?? 1.0;
  const armSwing = motion.armSwing ?? 1.0;
  const lean = motion.lean ?? 0;
  const bounce = motion.bounce ?? 1.0;

  const phase = ((time - start) / cycle) * Math.PI * 2;
  const s = Math.sin(phase);
  const c = Math.cos(phase);

  if (motion.type === 'walk') {
    const legAmp = 28 * stride;
    const lThighX = -s * legAmp;
    const rThighX = s * legAmp;
    // Knee bends mostly on the swing-back / lift phase
    const lShinX = Math.max(4, (Math.sin(phase - 0.7) * 0.5 + 0.5) * 46 * stride);
    const rShinX = Math.max(4, (Math.sin(phase + Math.PI - 0.7) * 0.5 + 0.5) * 46 * stride);

    const armAmp = 26 * armSwing;
    const lArmX = s * armAmp;
    const rArmX = -s * armAmp;
    const lForeX = -14 - Math.max(0, -s) * 20 * armSwing;
    const rForeX = -14 - Math.max(0, s) * 20 * armSwing;

    const hipsY = 0.94 + Math.abs(c) * 0.035 * bounce - Math.max(0, stride - 1) * 0.03;

    return {
      hipsY,
      joints: {
        hips: [lean * 0.35, s * 6 * stride, c * 2.5 * bounce],
        spine: [lean * 0.65, -s * 8 * stride, -c * 2 * bounce],
        head: [-lean * 0.4, s * 2, 0],
        leftUpperArm: [lArmX, 0, 10],
        leftForearm: [lForeX, 0, -4],
        rightUpperArm: [rArmX, 0, -10],
        rightForearm: [rForeX, 0, 4],
        leftThigh: [lThighX, 2, -2],
        leftShin: [lShinX, 0, 0],
        rightThigh: [rThighX, -2, 2],
        rightShin: [rShinX, 0, 0],
      },
    };
  }

  if (motion.type === 'run') {
    const legAmp = 48 * stride;
    const lThighX = -s * legAmp - 8;
    const rThighX = s * legAmp - 8;
    const lShinX = 18 + (Math.sin(phase - 0.85) * 0.5 + 0.5) * 76 * stride;
    const rShinX = 18 + (Math.sin(phase + Math.PI - 0.85) * 0.5 + 0.5) * 76 * stride;

    const armAmp = 48 * armSwing;
    const lArmX = s * armAmp + 6;
    const rArmX = -s * armAmp + 6;

    const hipsY = 0.88 + Math.abs(c) * 0.08 * bounce;

    return {
      hipsY,
      joints: {
        hips: [lean * 0.5, s * 10 * stride, c * 3.5 * bounce],
        spine: [lean * 0.85, -s * 14 * stride, -c * 3 * bounce],
        head: [-lean * 0.75, s * 3, 0],
        leftUpperArm: [lArmX, 0, 16],
        leftForearm: [-76 - Math.max(0, -s) * 18, 0, -8],
        rightUpperArm: [rArmX, 0, -16],
        rightForearm: [-76 - Math.max(0, s) * 18, 0, 8],
        leftThigh: [lThighX, 0, -3],
        leftShin: [lShinX, 0, 0],
        rightThigh: [rThighX, 0, 3],
        rightShin: [rShinX, 0, 0],
      },
    };
  }

  if (motion.type === 'talk') {
    const g = armSwing;
    const headNod = Math.sin(phase * 1.5) * 6;
    const headTurn = Math.sin(phase * 0.7) * 10;
    return {
      hipsY: 0.955,
      joints: {
        hips: [0, Math.sin(phase * 0.5) * 4, 0],
        spine: [lean * 0.4 + Math.sin(phase) * 3, Math.cos(phase * 0.6) * 5, 0],
        head: [headNod, headTurn, Math.sin(phase * 0.8) * 4],
        leftUpperArm: [-20 - Math.sin(phase) * 14 * g, 10, 18 + Math.cos(phase) * 8 * g],
        leftForearm: [-58 - Math.cos(phase * 1.3) * 22 * g, 0, -14],
        rightUpperArm: [-26 - Math.cos(phase * 1.1) * 18 * g, -12, -20 - Math.sin(phase) * 10 * g],
        rightForearm: [-68 - Math.sin(phase * 1.4) * 24 * g, 0, 16],
        leftThigh: [-3, 4, -3],
        leftShin: [4, 0, 0],
        rightThigh: [4, -5, 3],
        rightShin: [5, 0, 0],
      },
    };
  }

  // Idle breathing
  const breath = Math.sin(phase);
  return {
    hipsY: 0.958 + breath * 0.008 * bounce,
    joints: {
      hips: [0, Math.sin(phase * 0.5) * 2, breath * 1.2],
      spine: [lean * 0.3 + breath * 2.2, 0, -breath * 1],
      head: [2 - breath * 1.5, Math.sin(phase * 0.4) * 4, 0],
      leftUpperArm: [4 + breath * 2, 0, 10 + breath * 2],
      leftForearm: [-14 - breath * 2, 0, 0],
      rightUpperArm: [4 + breath * 2, 0, -10 - breath * 2],
      rightForearm: [-14 - breath * 2, 0, 0],
      leftThigh: [0, 3, -2],
      leftShin: [2, 0, 0],
      rightThigh: [0, -3, 2],
      rightShin: [2, 0, 0],
    },
  };
}

/**
 * Categorized Cinematic Single-Person Pose Library
 */
export const CINEMATIC_POSE_CATEGORIES = [
  { id: 'dialogue', label: '🗣️ 對話反應' },
  { id: 'daily', label: '☕ 日常動作' },
  { id: 'drama', label: '🎭 戲劇衝突' },
  { id: 'basic', label: '🧍 基礎姿態' },
];

export const CINEMATIC_SINGLE_POSES = {
  // Basic
  stand: {
    category: 'basic',
    label: '自然站立',
    en: 'standing naturally',
    zh: '自然站立',
    hipsY: 0.96,
    joints: {
      hips: [0, 0, 0], spine: [0, 0, 0], head: [2, 0, 0],
      leftUpperArm: [4, 0, 10], leftForearm: [-12, 0, 0],
      rightUpperArm: [4, 0, -10], rightForearm: [-12, 0, 0],
      leftThigh: [0, 3, -2], leftShin: [2, 0, 0],
      rightThigh: [0, -3, 2], rightShin: [2, 0, 0],
    },
  },
  hero: {
    category: 'basic',
    label: '時尚站姿',
    en: 'standing in a confident editorial pose',
    zh: '自信時尚站姿',
    hipsY: 0.95,
    joints: {
      hips: [0, -14, 2], spine: [-4, 16, -3], head: [4, -4, 4],
      leftUpperArm: [10, 0, 18], leftForearm: [-28, 0, -12],
      rightUpperArm: [-8, 0, -28], rightForearm: [-52, 0, 26],
      leftThigh: [-6, 8, -5], leftShin: [8, 0, 0],
      rightThigh: [8, -10, 7], rightShin: [6, 0, 0],
    },
  },
  sit: {
    category: 'basic',
    label: '自然坐姿',
    en: 'seated casually',
    zh: '自然坐姿',
    hipsY: 0.56,
    joints: {
      hips: [-6, 0, 0], spine: [8, 0, 0], head: [2, 8, 0],
      leftUpperArm: [-12, 0, 14], leftForearm: [-52, 0, -8],
      rightUpperArm: [-12, 0, -14], rightForearm: [-52, 0, 8],
      leftThigh: [-84, 6, -5], leftShin: [84, 0, 0],
      rightThigh: [-84, -6, 5], rightShin: [84, 0, 0],
    },
  },
  leanWall: {
    category: 'basic',
    label: '靠牆放空',
    en: 'leaning casually against a wall with arms crossed',
    zh: '雙手抱胸靠牆',
    hipsY: 0.93,
    joints: {
      hips: [-8, -12, 4], spine: [-6, 10, -4], head: [6, -8, 4],
      leftUpperArm: [-24, 26, 16], leftForearm: [-88, 0, -48],
      rightUpperArm: [-28, -26, -16], rightForearm: [-92, 0, 46],
      leftThigh: [-14, 8, -4], leftShin: [12, 0, 0],
      rightThigh: [-24, -10, 8], rightShin: [52, 0, 0],
    },
  },

  // Dialogue & Reaction
  speaking: {
    category: 'dialogue',
    label: '手勢交談',
    en: 'speaking expressively with open hand gestures',
    zh: '手勢生動交談',
    hipsY: 0.95,
    joints: {
      hips: [0, -8, 0], spine: [4, 10, 0], head: [-2, 6, 4],
      leftUpperArm: [-26, 12, 22], leftForearm: [-68, 0, -18],
      rightUpperArm: [-38, -14, -26], rightForearm: [-74, 0, 16],
      leftThigh: [-4, 6, -3], leftShin: [6, 0, 0],
      rightThigh: [6, -6, 4], rightShin: [8, 0, 0],
    },
  },
  listenNod: {
    category: 'dialogue',
    label: '專注傾聽',
    en: 'listening attentively with slight forward lean',
    zh: '身體微傾專注傾聽',
    hipsY: 0.95,
    joints: {
      hips: [0, 6, 0], spine: [8, -4, 2], head: [8, -4, -6],
      leftUpperArm: [6, 0, 12], leftForearm: [-22, 0, -6],
      rightUpperArm: [-14, -10, -12], rightForearm: [-48, 0, 18],
      leftThigh: [-2, 4, -2], leftShin: [4, 0, 0],
      rightThigh: [4, -4, 3], rightShin: [6, 0, 0],
    },
  },
  lookBack: {
    category: 'dialogue',
    label: '回眸看鏡頭',
    en: 'looking back over the shoulder',
    zh: '轉頭回眸',
    hipsY: 0.95,
    joints: {
      hips: [0, 155, 0], spine: [-4, -28, 3], head: [2, -48, -6],
      leftUpperArm: [8, 0, 14], leftForearm: [-18, 0, 0],
      rightUpperArm: [12, 0, -16], rightForearm: [-24, 0, 0],
      leftThigh: [-8, 4, -3], leftShin: [12, 0, 0],
      rightThigh: [8, -4, 3], rightShin: [10, 0, 0],
    },
  },
  think: {
    category: 'dialogue',
    label: '托腮思考',
    en: 'deep in thought with hand resting on chin',
    zh: '托腮沉思',
    hipsY: 0.95,
    joints: {
      hips: [0, -10, 0], spine: [6, 8, 2], head: [10, -6, 8],
      leftUpperArm: [-24, 18, 26], leftForearm: [-85, 0, -45],
      rightUpperArm: [-62, -20, -16], rightForearm: [-115, 0, 22],
      leftThigh: [-4, 6, -3], leftShin: [4, 0, 0],
      rightThigh: [6, -6, 4], rightShin: [8, 0, 0],
    },
  },
  wave: {
    category: 'dialogue',
    label: '揮手致意',
    en: 'waving warmly with one hand raised',
    zh: '揮手致意',
    hipsY: 0.96,
    joints: {
      hips: [0, 8, -2], spine: [-3, -8, 4], head: [-4, 6, -6],
      leftUpperArm: [8, 0, 16], leftForearm: [-18, 0, 0],
      rightUpperArm: [-18, 0, -138], rightForearm: [-22, 0, -38],
      leftThigh: [-4, 4, -3], leftShin: [4, 0, 0],
      rightThigh: [4, -6, 4], rightShin: [6, 0, 0],
    },
  },
  arguePoint: {
    category: 'dialogue',
    label: '激動爭論',
    en: 'arguing intensely, leaning forward and pointing',
    zh: '激動前傾指責爭論',
    hipsY: 0.93,
    joints: {
      hips: [6, -16, 0], spine: [14, 18, -3], head: [-8, -6, 4],
      leftUpperArm: [-18, 0, 28], leftForearm: [-48, 0, 0],
      rightUpperArm: [-78, -8, -14], rightForearm: [-14, 0, 0],
      leftThigh: [-14, 6, -4], leftShin: [18, 0, 0],
      rightThigh: [14, -8, 6], rightShin: [12, 0, 0],
    },
  },

  // Daily
  phoneCheck: {
    category: 'daily',
    label: '低頭看手機',
    en: 'looking down at a smartphone held in both hands',
    zh: '低頭看手機',
    hipsY: 0.95,
    joints: {
      hips: [0, 0, 0], spine: [8, 0, 0], head: [26, 0, 0],
      leftUpperArm: [-38, 16, 14], leftForearm: [-76, 0, -24],
      rightUpperArm: [-40, -16, -14], rightForearm: [-78, 0, 24],
      leftThigh: [-2, 4, -2], leftShin: [4, 0, 0],
      rightThigh: [2, -4, 2], rightShin: [4, 0, 0],
    },
  },
  drinkCoffee: {
    category: 'daily',
    label: '舉杯喝咖啡',
    en: 'raising a cup to take a sip',
    zh: '舉杯喝飲品',
    hipsY: 0.95,
    joints: {
      hips: [0, -8, 0], spine: [2, 6, 0], head: [-4, 4, 2],
      leftUpperArm: [6, 0, 12], leftForearm: [-24, 0, -8],
      rightUpperArm: [-52, -16, -16], rightForearm: [-102, 0, 22],
      leftThigh: [-3, 4, -2], leftShin: [4, 0, 0],
      rightThigh: [4, -4, 3], rightShin: [4, 0, 0],
    },
  },
  sitTalk: {
    category: 'daily',
    label: '坐姿前傾對談',
    en: 'sitting and leaning forward in conversation',
    zh: '坐姿前傾交談',
    hipsY: 0.56,
    joints: {
      hips: [-4, 6, 0], spine: [18, -6, 0], head: [-10, 4, 3],
      leftUpperArm: [-36, 12, 16], leftForearm: [-64, 0, -18],
      rightUpperArm: [-42, -14, -18], rightForearm: [-68, 0, 20],
      leftThigh: [-84, 8, -6], leftShin: [84, 0, 0],
      rightThigh: [-84, -8, 6], rightShin: [84, 0, 0],
    },
  },
  lookSky: {
    category: 'daily',
    label: '抬頭仰望',
    en: 'tilting head upward, gazing thoughtfully at the sky',
    zh: '抬頭仰望天空',
    hipsY: 0.96,
    joints: {
      hips: [0, 0, 0], spine: [-8, 0, 0], head: [-28, 6, 4],
      leftUpperArm: [8, 0, 12], leftForearm: [-14, 0, 0],
      rightUpperArm: [8, 0, -12], rightForearm: [-14, 0, 0],
      leftThigh: [-2, 4, -2], leftShin: [2, 0, 0],
      rightThigh: [2, -4, 2], rightShin: [2, 0, 0],
    },
  },

  // Drama & Action
  facepalmCry: {
    category: 'drama',
    label: '捂臉崩潰',
    en: 'covering face with both hands in emotional distress',
    zh: '雙手捂臉崩潰',
    hipsY: 0.92,
    joints: {
      hips: [4, 0, 0], spine: [18, 0, 0], head: [22, 0, 0],
      leftUpperArm: [-78, 18, 14], leftForearm: [-112, 0, -24],
      rightUpperArm: [-78, -18, -14], rightForearm: [-112, 0, 24],
      leftThigh: [-8, 4, -2], leftShin: [12, 0, 0],
      rightThigh: [-8, -4, 2], rightShin: [12, 0, 0],
    },
  },
  kneel: {
    category: 'drama',
    label: '單膝跪地',
    en: 'kneeling on one knee dramatically',
    zh: '單膝跪地',
    hipsY: 0.52,
    joints: {
      hips: [6, -10, 0], spine: [12, 8, 0], head: [-14, 4, 0],
      leftUpperArm: [-24, 0, 14], leftForearm: [-48, 0, -10],
      rightUpperArm: [12, 0, -16], rightForearm: [-36, 0, 0],
      leftThigh: [-82, 4, -4], leftShin: [86, 0, 0],
      rightThigh: [8, -4, 4], rightShin: [98, 0, 0],
    },
  },
  action: {
    category: 'drama',
    label: '動感衝刺',
    en: 'sprinting forward dynamically',
    zh: '動感衝刺奔跑',
    hipsY: 0.84,
    joints: {
      hips: [16, -20, 0], spine: [18, 24, -4], head: [-18, -6, 0],
      leftUpperArm: [-55, 0, 26], leftForearm: [-75, 0, 0],
      rightUpperArm: [48, 0, -24], rightForearm: [-68, 0, 0],
      leftThigh: [-48, 0, -4], leftShin: [64, 0, 0],
      rightThigh: [34, 0, 6], rightShin: [44, 0, 0],
    },
  },
  peekCorner: {
    category: 'drama',
    label: '牆角偷看',
    en: 'peeking cautiously around a corner',
    zh: '小心翼翼牆角探頭',
    hipsY: 0.88,
    joints: {
      hips: [8, -24, 8], spine: [10, 18, 16], head: [-6, 16, 10],
      leftUpperArm: [-26, 0, 24], leftForearm: [-74, 0, -12],
      rightUpperArm: [-36, -12, -20], rightForearm: [-82, 0, 14],
      leftThigh: [-24, 6, -4], leftShin: [32, 0, 0],
      rightThigh: [-10, -8, 6], rightShin: [24, 0, 0],
    },
  },
  aimWeapon: {
    category: 'drama',
    label: '雙手舉槍瞄準',
    en: 'standing in a tactical two-handed aiming stance',
    zh: '雙手戰術舉槍瞄準',
    hipsY: 0.91,
    joints: {
      hips: [4, -24, 0], spine: [8, 22, 0], head: [-4, 4, 4],
      leftUpperArm: [-84, 24, 14], leftForearm: [-16, 0, -24],
      rightUpperArm: [-86, -18, -10], rightForearm: [-12, 0, 18],
      leftThigh: [-16, 10, -6], leftShin: [20, 0, 0],
      rightThigh: [14, -12, 8], rightShin: [18, 0, 0],
    },
  },
};

/**
 * Two-Person Cinematic Blocking / Pair Interaction Presets
 * Spawns or arranges 2 mannequins with exact spatial distance & facing!
 */
export const CINEMATIC_PAIR_PRESETS = [
  {
    id: 'pair-hug',
    label: '🫂 正面相擁',
    en: 'two characters embracing warmly face-to-face',
    zh: '兩人正面溫暖相擁',
    actorA: {
      name: '角色 A (相擁)',
      position: [0, 0, -0.22],
      rotationY: 0,
      pose: {
        hipsY: 0.95,
        joints: {
          hips: [0, 0, 0], spine: [6, 0, 0], head: [6, 18, 10],
          leftUpperArm: [-68, 22, 18], leftForearm: [-68, 0, -34],
          rightUpperArm: [-68, -22, -18], rightForearm: [-68, 0, 34],
          leftThigh: [-4, 3, -3], leftShin: [4, 0, 0],
          rightThigh: [4, -3, 3], rightShin: [4, 0, 0],
        },
      },
    },
    actorB: {
      name: '角色 B (相擁)',
      position: [0, 0, 0.22],
      rotationY: Math.PI,
      pose: {
        hipsY: 0.94,
        joints: {
          hips: [0, 0, 0], spine: [6, 0, 0], head: [4, 18, 10],
          leftUpperArm: [-54, 22, 22], leftForearm: [-74, 0, -32],
          rightUpperArm: [-54, -22, -22], rightForearm: [-74, 0, 32],
          leftThigh: [-4, 3, -3], leftShin: [4, 0, 0],
          rightThigh: [4, -3, 3], rightShin: [4, 0, 0],
        },
      },
    },
  },
  {
    id: 'pair-kiss',
    label: '💋 親吻靠近',
    en: 'two characters leaning in closely for an intimate kiss',
    zh: '兩人貼近親吻',
    actorA: {
      name: '角色 A (親吻)',
      position: [0, 0, -0.2],
      rotationY: 0,
      pose: {
        hipsY: 0.95,
        joints: {
          hips: [0, 0, 0], spine: [10, 0, 0], head: [8, -8, 12],
          leftUpperArm: [-46, 18, 16], leftForearm: [-62, 0, -24],
          rightUpperArm: [-72, -18, -14], rightForearm: [-78, 0, 26],
          leftThigh: [-4, 3, -2], leftShin: [4, 0, 0],
          rightThigh: [4, -3, 2], rightShin: [4, 0, 0],
        },
      },
    },
    actorB: {
      name: '角色 B (親吻)',
      position: [0, 0, 0.2],
      rotationY: Math.PI,
      pose: {
        hipsY: 0.93,
        joints: {
          hips: [0, 0, 0], spine: [6, 0, 0], head: [-10, -8, -10],
          leftUpperArm: [-68, 16, 16], leftForearm: [-82, 0, -26],
          rightUpperArm: [-48, -16, -16], rightForearm: [-64, 0, 22],
          leftThigh: [-4, 3, -2], leftShin: [4, 0, 0],
          rightThigh: [4, -3, 2], rightShin: [4, 0, 0],
        },
      },
    },
  },
  {
    id: 'pair-back-hug',
    label: '🤍 背後環抱',
    en: 'one character embracing another tenderly from behind',
    zh: '從背後溫柔環抱',
    actorA: {
      name: '角色 A (被抱)',
      position: [0, 0, 0.18],
      rotationY: 0,
      pose: {
        hipsY: 0.94,
        joints: {
          hips: [0, 0, 0], spine: [-4, 0, 0], head: [6, -16, -8],
          leftUpperArm: [-24, 16, 14], leftForearm: [-78, 0, -28],
          rightUpperArm: [-24, -16, -14], rightForearm: [-78, 0, 28],
          leftThigh: [-2, 3, -2], leftShin: [2, 0, 0],
          rightThigh: [2, -3, 2], rightShin: [2, 0, 0],
        },
      },
    },
    actorB: {
      name: '角色 B (環抱)',
      position: [0, 0, -0.18],
      rotationY: 0,
      pose: {
        hipsY: 0.96,
        joints: {
          hips: [0, 0, 0], spine: [10, 0, 0], head: [10, 12, 8],
          leftUpperArm: [-52, 18, 22], leftForearm: [-76, 0, -34],
          rightUpperArm: [-52, -18, -22], rightForearm: [-76, 0, 34],
          leftThigh: [-4, 4, -3], leftShin: [6, 0, 0],
          rightThigh: [6, -4, 3], rightShin: [6, 0, 0],
        },
      },
    },
  },
  {
    id: 'pair-ots-talk',
    label: '🎬 過肩對話 (OTS)',
    en: 'two characters standing face-to-face in dramatic dialogue blocking',
    zh: '雙人面對面過肩對話調度',
    actorA: {
      name: '說話者 A',
      position: [-0.45, 0, 0.55],
      rotationY: 2.45,
      pose: CINEMATIC_SINGLE_POSES.speaking,
    },
    actorB: {
      name: '傾聽者 B',
      position: [0.45, 0, -0.55],
      rotationY: -0.68,
      pose: CINEMATIC_SINGLE_POSES.listenNod,
    },
  },
  {
    id: 'pair-confront',
    label: '⚡ 對峙爭吵',
    en: 'two characters in a tense heated confrontation',
    zh: '雙人緊張對峙爭吵',
    actorA: {
      name: '對峙者 A',
      position: [-0.55, 0, 0],
      rotationY: Math.PI / 2,
      pose: CINEMATIC_SINGLE_POSES.arguePoint,
    },
    actorB: {
      name: '對峙者 B',
      position: [0.55, 0, 0],
      rotationY: -Math.PI / 2,
      pose: CINEMATIC_SINGLE_POSES.leanWall,
    },
  },
  {
    id: 'pair-walk-together',
    label: '👫 並肩散步 (含走路)',
    en: 'two characters walking side by side together',
    zh: '兩人並肩漫步',
    withWalkMotion: true,
    actorA: {
      name: '並肩者 A',
      position: [-0.36, 0, 0],
      rotationY: 0,
      pose: CINEMATIC_SINGLE_POSES.stand,
    },
    actorB: {
      name: '並肩者 B',
      position: [0.36, 0, 0.08],
      rotationY: 0,
      pose: CINEMATIC_SINGLE_POSES.stand,
    },
  },
];
