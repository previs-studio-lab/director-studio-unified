import * as THREE from 'three';

/**
 * v2.0 Animated GIF & Deterministic 3D Volumetric VFX Engine
 * - Decodes transparent animated .gif files frame-by-frame via native ImageDecoder API
 *   so playback locks 100% to the timeline (scrubbing, pausing, and MP4 export all match!).
 * - Provides 4 zero-asset, deterministic 3D volumetric VFX presets:
 *   smoke, darkMist, fireExplosion, magicSparks.
 */

export const VFX_CATALOG = [
  { key: 'smoke', label: '🌫️ 煙霧 / 雲霧', color: '#cbd5e1', defaultDuration: 3.0 },
  { key: 'darkMist', label: '🖤 黑氣湧出 / 暗霧', color: '#111827', defaultDuration: 3.0 },
  { key: 'fireExplosion', label: '🔥 火焰 / 爆炸衝擊', color: '#f97316', defaultDuration: 2.2 },
  { key: 'magicSparks', label: '✨ 光點 / 魔法粒子', color: '#38bdf8', defaultDuration: 3.0 },
];

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('無法讀取 GIF 檔案'));
    reader.readAsDataURL(blob);
  });
}

async function decodeGifBuffer(arrayBuffer, dataUrl = '') {
  const frames = [];
  let width = 256;
  let height = 256;
  let totalDurationSec = 2.0;

  if (typeof window.ImageDecoder === 'function') {
    try {
      const decoder = new window.ImageDecoder({ data: arrayBuffer, type: 'image/gif' });
      await decoder.tracks.ready;
      const track = decoder.tracks.selectedTrack;
      const frameCount = Math.max(1, track?.frameCount || 1);
      const maxFrames = Math.min(frameCount, 240); // safety cap for huge GIFs

      let cursorSec = 0;
      for (let i = 0; i < maxFrames; i++) {
        const { image } = await decoder.decode({ frameIndex: i });
        width = image.displayWidth || image.codedWidth || width;
        height = image.displayHeight || image.codedHeight || height;
        const durUs = image.duration || 100_000; // default 100ms
        const durSec = Math.max(0.02, durUs / 1_000_000);

        const c = document.createElement('canvas');
        c.width = width;
        c.height = height;
        const ctx = c.getContext('2d');
        ctx.clearRect(0, 0, width, height);
        ctx.drawImage(image, 0, 0, width, height);
        image.close();

        frames.push({
          canvas: c,
          startSec: cursorSec,
          endSec: cursorSec + durSec,
        });
        cursorSec += durSec;
      }
      decoder.close();
      totalDurationSec = Math.max(0.2, Number(cursorSec.toFixed(2)));
    } catch (err) {
      console.warn('ImageDecoder GIF 解碼失敗，退回靜態圖模式：', err);
    }
  }

  // Fallback: single-frame image if ImageDecoder unsupported or failed
  if (frames.length === 0 && dataUrl) {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('GIF 圖片載入失敗'));
      el.src = dataUrl;
    });
    width = img.naturalWidth || 256;
    height = img.naturalHeight || 256;
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    c.getContext('2d').drawImage(img, 0, 0, width, height);
    frames.push({ canvas: c, startSec: 0, endSec: 2.0 });
    totalDurationSec = 2.0;
  }

  return { frames, width, height, totalDurationSec, dataUrl };
}

export async function decodeGifFile(file) {
  const [buf, dataUrl] = await Promise.all([file.arrayBuffer(), blobToDataUrl(file)]);
  return decodeGifBuffer(buf, dataUrl);
}

export async function decodeGifFromDataUrl(dataUrl) {
  const resp = await fetch(dataUrl);
  const buf = await resp.arrayBuffer();
  return decodeGifBuffer(buf, dataUrl);
}

/**
 * Create a transparent double-sided 3D plane backed by a live CanvasTexture for animated GIF playback.
 */
export function createGifPlaneMesh(gifRes, targetHeight = 1.6) {
  const group = new THREE.Group();
  const wPx = Math.max(1, gifRes.width || 256);
  const hPx = Math.max(1, gifRes.height || 256);
  const aspect = Math.max(0.15, wPx / hPx);
  const h = targetHeight;
  const w = h * aspect;

  const displayCanvas = document.createElement('canvas');
  displayCanvas.width = wPx;
  displayCanvas.height = hPx;
  const displayCtx = displayCanvas.getContext('2d');
  if (gifRes.frames?.[0]?.canvas) {
    displayCtx.drawImage(gifRes.frames[0].canvas, 0, 0);
  }

  const texture = new THREE.CanvasTexture(displayCanvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;

  const mat = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const geo = new THREE.PlaneGeometry(w, h);
  const plane = new THREE.Mesh(geo, mat);
  plane.position.y = h / 2;
  plane.renderOrder = 5;
  group.add(plane);

  group.userData.primaryMaterial = mat;
  group.userData.gifPlaneSize = [w, h];
  return {
    mesh: group,
    gifController: {
      frames: gifRes.frames || [],
      totalDurationSec: gifRes.totalDurationSec || 2.0,
      displayCanvas,
      displayCtx,
      texture,
      lastFrameIdx: 0,
    },
  };
}

/**
 * Synchronize animated GIF visibility and exact frame index with timeline `time`.
 */
export function updateGifPlaneAtTime(rt, meta, time) {
  const gc = rt?.gifController;
  if (!gc || !rt?.mesh) return;
  if (meta.visible === false) {
    rt.mesh.visible = false;
    return;
  }

  const start = meta.gifStartTime ?? 0;
  const speed = Math.max(0.1, Number(meta.gifSpeed) || 1.0);
  const totalDur = Math.max(0.05, gc.totalDurationSec || 2.0);
  const playDur = meta.gifLoop
    ? Math.max(0.1, Number(meta.gifDuration) || totalDur)
    : totalDur / speed;

  const relTime = time - start;
  if (relTime < -1e-4 || relTime > playDur + 1e-4) {
    rt.mesh.visible = false;
    return;
  }

  rt.mesh.visible = true;
  const scaled = Math.max(0, relTime * speed);
  const sampleT = meta.gifLoop ? scaled % totalDur : Math.min(totalDur - 1e-4, scaled);

  const frames = gc.frames;
  if (!frames.length) return;

  let idx = frames.length - 1;
  for (let i = 0; i < frames.length; i++) {
    if (sampleT >= frames[i].startSec && sampleT <= frames[i].endSec + 1e-5) {
      idx = i;
      break;
    }
  }

  if (idx !== gc.lastFrameIdx) {
    gc.lastFrameIdx = idx;
    gc.displayCtx.clearRect(0, 0, gc.displayCanvas.width, gc.displayCanvas.height);
    gc.displayCtx.drawImage(frames[idx].canvas, 0, 0);
    gc.texture.needsUpdate = true;
  }
}

// ============================================================================
// Built-in Deterministic 3D Volumetric VFX (Smoke / Dark Mist / Fire / Sparks)
// ============================================================================

function makeSoftPuffTexture(isSpark = false) {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, isSpark ? 2 : 8, 64, 64, 62);
  if (isSpark) {
    g.addColorStop(0, 'rgba(255,255,255,1.0)');
    g.addColorStop(0.28, 'rgba(255,255,255,0.85)');
    g.addColorStop(0.65, 'rgba(255,255,255,0.22)');
    g.addColorStop(1, 'rgba(255,255,255,0.0)');
  } else {
    g.addColorStop(0, 'rgba(255,255,255,0.92)');
    g.addColorStop(0.42, 'rgba(255,255,255,0.52)');
    g.addColorStop(0.78, 'rgba(255,255,255,0.14)');
    g.addColorStop(1, 'rgba(255,255,255,0.0)');
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Seeded deterministic PRNG (Mulberry32) so scrubbing & MP4 export are 100% repeatable
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createVfxMesh(vfxType = 'smoke', colorHex = null) {
  const cat = VFX_CATALOG.find((v) => v.key === vfxType) || VFX_CATALOG[0];
  const baseColor = new THREE.Color(colorHex || cat.color);
  const group = new THREE.Group();
  const isSpark = vfxType === 'magicSparks';
  const isFire = vfxType === 'fireExplosion';
  const tex = makeSoftPuffTexture(isSpark);

  const count = isSpark ? 36 : isFire ? 30 : 24;
  const rng = mulberry32(vfxType === 'smoke' ? 101 : vfxType === 'darkMist' ? 202 : isFire ? 303 : 404);
  const particles = [];

  // Invisible center pick helper so user can easily click/move the VFX emitter in Director View
  const pickSphere = new THREE.Mesh(
    new THREE.SphereGeometry(0.28, 12, 12),
    new THREE.MeshBasicMaterial({ color: baseColor, wireframe: true, transparent: true, opacity: 0.22 })
  );
  pickSphere.position.y = 0.28;
  pickSphere.userData.isEmptyVisual = true;
  group.add(pickSphere);

  const primaryMat = new THREE.SpriteMaterial({
    map: tex,
    color: baseColor,
    transparent: true,
    opacity: 0.75,
    depthWrite: false,
    blending: isFire || isSpark ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
  group.userData.primaryMaterial = primaryMat;

  for (let i = 0; i < count; i++) {
    const isCore = isFire && i < 10;
    const mat = new THREE.SpriteMaterial({
      map: tex,
      color: isCore ? new THREE.Color('#fef08a') : baseColor.clone(),
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      blending: isFire || isSpark ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    const sp = new THREE.Sprite(mat);
    sp.renderOrder = 6;
    group.add(sp);

    const angle = rng() * Math.PI * 2;
    const rad = isFire ? 0.15 + rng() * 1.45 : isSpark ? 0.2 + rng() * 1.2 : 0.1 + rng() * 0.75;
    particles.push({
      sprite: sp,
      mat,
      isCore,
      phaseOffset: isFire ? rng() * 0.18 : rng(),
      angle,
      rad,
      rise: isFire ? 0.35 + rng() * 1.55 : isSpark ? 0.4 + rng() * 1.6 : 0.8 + rng() * 1.7,
      swirl: (rng() - 0.5) * 2.2,
      baseSize: isSpark ? 0.12 + rng() * 0.18 : isFire ? 0.55 + rng() * 1.05 : 0.55 + rng() * 0.9,
    });
  }

  return {
    mesh: group,
    vfxController: {
      vfxType,
      particles,
      primaryMat,
      pickSphere,
    },
  };
}

/**
 * Deterministically update 3D volumetric VFX sprites at timeline `time`.
 */
export function updateVfxAtTime(rt, meta, time) {
  const vc = rt?.vfxController;
  if (!vc || !rt?.mesh) return;
  if (meta.visible === false) {
    rt.mesh.visible = false;
    return;
  }

  const start = meta.vfxStartTime ?? 0;
  const dur = Math.max(0.2, Number(meta.vfxDuration) || 2.5);
  const spread = Math.max(0.2, Number(meta.vfxSpread) || 1.0);
  const loop = Boolean(meta.vfxLoop);
  const rel = time - start;

  if (!loop && (rel < -1e-4 || rel > dur + 1e-4)) {
    rt.mesh.visible = false;
    return;
  }
  if (loop && rel < -1e-4) {
    rt.mesh.visible = false;
    return;
  }

  rt.mesh.visible = true;
  const baseCol = new THREE.Color(meta.color || '#cbd5e1');
  const normT = loop ? ((rel % dur) + dur) % dur / dur : Math.max(0, Math.min(1, rel / dur));

  for (const p of vc.particles) {
    if (!p.isCore) p.mat.color.copy(baseCol);

    if (vc.vfxType === 'fireExplosion') {
      // Rapid outward burst + rising smoke-fire fade
      const u = Math.max(0, Math.min(1, (normT - p.phaseOffset) / Math.max(0.2, 1 - p.phaseOffset)));
      const burst = 1 - Math.pow(1 - u, 3);
      const x = Math.cos(p.angle) * p.rad * burst * spread;
      const z = Math.sin(p.angle) * p.rad * burst * spread;
      const y = 0.25 + p.rise * burst * spread;
      p.sprite.position.set(x, y, z);
      const sz = p.baseSize * (0.45 + burst * 1.25) * spread;
      p.sprite.scale.set(sz, sz, 1);
      const fadeIn = Math.min(1, u / 0.12);
      const fadeOut = Math.max(0, 1 - Math.pow(u, 1.5));
      p.mat.opacity = fadeIn * fadeOut * (p.isCore ? 0.95 : 0.82);
    } else {
      // Continuous rising & swirling volumetric smoke / darkMist / magicSparks
      const u = (normT + p.phaseOffset) % 1.0;
      const env = loop ? 1.0 : Math.min(1, normT / 0.15) * Math.min(1, (1 - normT) / 0.2);
      const ang = p.angle + u * p.swirl;
      const r = p.rad * (0.35 + u * 0.95) * spread;
      const x = Math.cos(ang) * r;
      const z = Math.sin(ang) * r;
      const y = 0.15 + p.rise * u * spread;
      p.sprite.position.set(x, y, z);
      const grow = vc.vfxType === 'magicSparks' ? 1 - Math.abs(u - 0.5) * 1.4 : 0.45 + u * 1.15;
      const sz = Math.max(0.05, p.baseSize * grow * spread);
      p.sprite.scale.set(sz, sz, 1);
      const lifeAlpha = Math.sin(u * Math.PI);
      const maxOp = vc.vfxType === 'darkMist' ? 0.88 : vc.vfxType === 'magicSparks' ? 0.95 : 0.65;
      p.mat.opacity = Math.max(0, lifeAlpha * env * maxOp);
    }
  }
}
