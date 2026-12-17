import { Muxer, ArrayBufferTarget } from 'mp4-muxer';
import { store, RESOLUTION_PRESETS } from './state.js';

/**
 * Dual-Mode Export Engine:
 * 1) High-Resolution PNG Snapshot (supports transparent alpha & AI ControlNet multi-pass)
 * 2) Offline Frame-by-Frame Deterministic MP4 Export (WebCodecs H.264 + mp4-muxer)
 * 3) Live Director Switcher Recording to MP4 (WebCodecs real-time capture with MediaRecorder fallback)
 */

function timestampTag() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

export function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 10000);
}

function getExportDims() {
  const preset = RESOLUTION_PRESETS[store.state.exportSettings.resolution] || RESOLUTION_PRESETS['1920x1080'];
  // Ensure even dimensions for H.264 compatibility
  return {
    width: preset.width - (preset.width % 2),
    height: preset.height - (preset.height % 2),
  };
}

/**
 * Export a single high-resolution PNG from the active Program Camera.
 */
export async function exportPNG(engine, customOpts = {}) {
  const { width, height } = getExportDims();
  const transparent = customOpts.transparent ?? store.state.exportSettings.transparentPng;
  const hideFloor = customOpts.hideFloor ?? store.state.exportSettings.hideFloorOnPng;
  const pass = customOpts.pass ?? store.state.renderPass;

  const canvas = document.createElement('canvas');
  engine.renderProgramToCanvas(canvas, width, height, {
    transparent,
    hideFloor,
    pass,
  });

  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('PNG 影像產生失敗');
  const suffix = pass !== 'beauty' ? `-${pass}` : '';
  const filename = `3d-director-${timestampTag()}${suffix}.png`;
  triggerDownload(blob, filename);
  return filename;
}

/**
 * Export a 3-pass AI reference bundle: Beauty + Depth Map + Normal Map PNGs.
 */
export async function exportAIMultiPassPNG(engine) {
  const tag = timestampTag();
  const { width, height } = getExportDims();
  const canvas = document.createElement('canvas');
  const passes = ['beauty', 'depth', 'normal'];

  for (const pass of passes) {
    engine.renderProgramToCanvas(canvas, width, height, {
      transparent: pass === 'beauty' ? store.state.exportSettings.transparentPng : false,
      hideFloor: store.state.exportSettings.hideFloorOnPng,
      pass,
    });
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (blob) {
      triggerDownload(blob, `3d-director-${tag}-${pass}.png`);
      await new Promise((r) => setTimeout(r, 250));
    }
  }
}

/**
 * Probe best supported H.264 VideoEncoder config for given dimensions.
 */
async function findSupportedH264Config(width, height, fps, bitrateMbps) {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') {
    return null;
  }

  const codecs = [
    'avc1.640033', // High Profile L5.1 (supports 4K)
    'avc1.640028', // High Profile L4.0 (supports 1080p)
    'avc1.4d0028', // Main Profile L4.0
    'avc1.42001f', // Baseline L3.1
    'avc1.42E01E', // Constrained Baseline
  ];

  const bitrate = Math.round((bitrateMbps || 8) * 1_000_000);

  for (const codec of codecs) {
    for (const hw of ['prefer-hardware', 'no-preference', 'prefer-software']) {
      const cfg = {
        codec,
        width,
        height,
        bitrate,
        framerate: fps,
        hardwareAcceleration: hw,
        avc: { format: 'avc' },
      };
      try {
        const res = await VideoEncoder.isConfigSupported(cfg);
        if (res.supported) {
          return res.config || cfg;
        }
      } catch {
        // try next
      }
    }
  }
  return null;
}

/**
 * Mode 1: Deterministic Frame-by-Frame Timeline MP4 Export (Zero frame-drop!)
 */
export async function exportTimelineMP4(engine, { onProgress, abortSignal } = {}) {
  const { width, height } = getExportDims();
  const fps = store.state.exportSettings.fps || 30;
  const bitrateMbps = store.state.exportSettings.bitrateMbps || 10;
  const duration = Math.max(0.5, store.state.timeline.duration || 8);
  const totalFrames = Math.max(1, Math.round(duration * fps));
  const pass = store.state.renderPass;

  const encoderConfig = await findSupportedH264Config(width, height, fps, bitrateMbps);
  if (!encoderConfig) {
    throw new Error('目前瀏覽器不支援 WebCodecs H.264 編碼，請使用最新版 Chrome 或 Edge 開啟。');
  }

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: {
      codec: 'avc',
      width,
      height,
    },
    fastStart: 'in-memory',
    firstTimestampBehavior: 'offset',
  });

  let encodeError = null;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (err) => {
      encodeError = err;
    },
  });
  encoder.configure(encoderConfig);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const prevTime = store.state.timeline.currentTime;
  const prevPlaying = store.state.timeline.playing;
  const prevCamId = store.state.activeCameraId;

  store.state.timeline.playing = false;
  engine.setExporting(true);

  const frameDurationUs = Math.round(1_000_000 / fps);

  try {
    for (let i = 0; i < totalFrames; i++) {
      if (abortSignal?.aborted) {
        encoder.close();
        return { cancelled: true };
      }
      if (encodeError) throw encodeError;

      const t = i / fps;
      engine.renderProgramToCanvas(canvas, width, height, {
        transparent: false,
        hideFloor: false,
        pass,
        time: t,
        deterministic: true,
      });

      // Backpressure guard so GPU encoder queue never overflows
      while (encoder.encodeQueueSize > 6) {
        if (abortSignal?.aborted || encodeError) break;
        await new Promise((r) => setTimeout(r, 8));
      }
      if (abortSignal?.aborted) {
        return { cancelled: true };
      }
      if (encodeError) throw encodeError;

      const frame = new VideoFrame(canvas, {
        timestamp: Math.round((i * 1_000_000) / fps),
        duration: frameDurationUs,
      });
      encoder.encode(frame, { keyFrame: i % fps === 0 });
      frame.close();

      if (onProgress) onProgress(i + 1, totalFrames);

      // Yield briefly to keep UI responsive
      if (i % 2 === 0) {
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    await encoder.flush();
    encoder.close();
    muxer.finalize();

    if (encodeError) throw encodeError;

    const blob = new Blob([target.buffer], { type: 'video/mp4' });
    const filename = `3d-director-timeline-${timestampTag()}.mp4`;
    triggerDownload(blob, filename);
    return { cancelled: false, filename, sizeBytes: blob.size };
  } finally {
    if (encoder && encoder.state !== 'closed') {
      try { encoder.close(); } catch { /* ignore */ }
    }
    store.state.timeline.currentTime = prevTime;
    store.state.timeline.playing = prevPlaying;
    store.state.activeCameraId = prevCamId;
    engine.evaluateAtTime(prevTime, 0, true);
    engine.setExporting(false);
    store.emit('camera:active', prevCamId);
    store.emit('timeline:time', prevTime);
  }
}

/**
 * Mode 2: Live Director Switcher Recorder
 * Captures the Program Camera in real time as the director switches cameras (keys 1-9) and triggers animations.
 */
export class LiveDirectorRecorder {
  constructor(engine) {
    this.engine = engine;
    this.isRecording = false;
    this._mode = null; // 'webcodecs' | 'mediarecorder'
    this._canvas = document.createElement('canvas');
    this._encoder = null;
    this._muxer = null;
    this._target = null;
    this._mediaRecorder = null;
    this._mediaStream = null;
    this._encodeError = null;
    this._lastTimestampUs = -1;
    this._chunks = [];
    this._fps = 30;
    this._frameInterval = 1 / 30;
    this._accum = 0;
    this._frameIndex = 0;
    this._startTime = 0;
    this._width = 1280;
    this._height = 720;
  }

  async start() {
    if (this.isRecording) return;
    const { width, height } = getExportDims();
    // Cap live recording resolution to 1920x1080 so real-time capture stays smooth
    const scale = Math.min(1, 1920 / Math.max(width, height));
    this._width = Math.max(320, Math.floor((width * scale) / 2) * 2);
    this._height = Math.max(320, Math.floor((height * scale) / 2) * 2);
    this._canvas.width = this._width;
    this._canvas.height = this._height;

    this._fps = Math.min(30, store.state.exportSettings.fps || 30);
    this._frameInterval = 1 / this._fps;
    this._accum = this._frameInterval; // capture first frame immediately
    this._frameIndex = 0;
    this._encodeError = null;
    this._lastTimestampUs = -1;
    this._startTime = performance.now();

    const cfg = await findSupportedH264Config(
      this._width,
      this._height,
      this._fps,
      store.state.exportSettings.bitrateMbps || 8
    );

    if (cfg) {
      this._mode = 'webcodecs';
      this._target = new ArrayBufferTarget();
      this._muxer = new Muxer({
        target: this._target,
        video: { codec: 'avc', width: this._width, height: this._height },
        fastStart: 'in-memory',
        firstTimestampBehavior: 'offset',
      });
      this._encoder = new VideoEncoder({
        output: (chunk, meta) => this._muxer.addVideoChunk(chunk, meta),
        error: (err) => {
          this._encodeError = err;
          console.error('Live VideoEncoder error:', err);
        },
      });
      this._encoder.configure(cfg);
    } else {
      // Fallback to MediaRecorder with safe MIME probing
      this._mode = 'mediarecorder';
      this._chunks = [];
      const stream = this._canvas.captureStream(this._fps);
      this._mediaStream = stream;
      const candidates = ['video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
      const mimeType = candidates.find((m) => typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(m));
      this._mediaRecorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      this._mediaRecorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) this._chunks.push(e.data);
      };
      this._mediaRecorder.start(250);
    }

    this.isRecording = true;
    store.state.recording.isRecording = true;
    store.state.recording.elapsed = 0;
    store.state.recording.frameCount = 0;

    this.engine.onLiveFrameCallback = (dt) => this._onTick(dt);
    store.emit('recording:changed', store.state.recording);
  }

  _onTick(dt) {
    if (!this.isRecording) return;
    this._accum += dt;
    store.state.recording.elapsed = (performance.now() - this._startTime) / 1000;

    if (this._accum < this._frameInterval) return;
    this._accum %= this._frameInterval;

    // Render crisp PGM frame to capture canvas
    this.engine.renderProgramToCanvas(this._canvas, this._width, this._height, {
      transparent: false,
      hideFloor: false,
      pass: store.state.renderPass,
      time: null,
      deterministic: false,
    });

    if (this._mode === 'webcodecs' && this._encoder && this._encoder.state === 'configured' && !this._encodeError) {
      if (this._encoder.encodeQueueSize < 8) {
        const rawUs = Math.max(0, Math.round((performance.now() - this._startTime) * 1000));
        const tsUs = rawUs <= this._lastTimestampUs ? this._lastTimestampUs + Math.round(1_000_000 / this._fps) : rawUs;
        this._lastTimestampUs = tsUs;
        const frame = new VideoFrame(this._canvas, {
          timestamp: tsUs,
          duration: Math.round(1_000_000 / this._fps),
        });
        this._encoder.encode(frame, { keyFrame: this._frameIndex % this._fps === 0 });
        frame.close();
        this._frameIndex += 1;
        store.state.recording.frameCount = this._frameIndex;
      }
    } else if (this._mode === 'mediarecorder') {
      this._frameIndex += 1;
      store.state.recording.frameCount = this._frameIndex;
    }

    store.emit('recording:tick', store.state.recording);
  }

  async stop() {
    if (!this.isRecording) return null;
    this.isRecording = false;
    this.engine.onLiveFrameCallback = null;
    store.state.recording.isRecording = false;
    store.emit('recording:changed', store.state.recording);

    if (this._mode === 'webcodecs' && this._encoder) {
      const encoder = this._encoder;
      const muxer = this._muxer;
      const target = this._target;
      this._encoder = null;
      this._muxer = null;
      this._target = null;

      if (this._encodeError || this._frameIndex === 0 || encoder.state !== 'configured') {
        if (encoder.state !== 'closed') {
          try { encoder.close(); } catch { /* ignore */ }
        }
        if (this._encodeError) throw this._encodeError;
        return null;
      }
      await encoder.flush();
      if (encoder.state !== 'closed') encoder.close();
      muxer.finalize();
      const blob = new Blob([target.buffer], { type: 'video/mp4' });
      const filename = `3d-director-live-${timestampTag()}.mp4`;
      triggerDownload(blob, filename);
      return { filename, sizeBytes: blob.size };
    }

    if (this._mode === 'mediarecorder' && this._mediaRecorder) {
      const mr = this._mediaRecorder;
      const stream = this._mediaStream;
      this._mediaRecorder = null;
      this._mediaStream = null;
      const mime = mr.mimeType || 'video/webm';
      const blob = await new Promise((resolve) => {
        if (mr.state === 'inactive') {
          resolve(new Blob(this._chunks, { type: mime }));
          return;
        }
        mr.onstop = () => resolve(new Blob(this._chunks, { type: mime }));
        mr.stop();
      });
      if (stream) {
        for (const t of stream.getTracks()) t.stop();
      }
      this._chunks = [];
      const ext = mime.includes('mp4') ? 'mp4' : 'webm';
      const filename = `3d-director-live-${timestampTag()}.${ext}`;
      triggerDownload(blob, filename);
      return { filename, sizeBytes: blob.size };
    }
    return null;
  }
}
