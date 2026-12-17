import * as THREE from 'three';

/**
 * Lightweight, zero-dependency real-time Depth-of-Field (Bokeh) post-process
 * using WebGLRenderTarget + hardware DepthTexture + Golden-Angle Disk sampling.
 */
export class DepthOfFieldPass {
  constructor() {
    this.target = null;
    this.width = 0;
    this.height = 0;

    this.orthoScene = new THREE.Scene();
    this.orthoCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        tDepth: { value: null },
        uResolution: { value: new THREE.Vector2(1, 1) },
        uNear: { value: 0.05 },
        uFar: { value: 120.0 },
        uFocusDist: { value: 3.0 },
        uBlurStrength: { value: 0.0 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: `
        #include <packing>
        uniform sampler2D tDiffuse;
        uniform sampler2D tDepth;
        uniform vec2 uResolution;
        uniform float uNear;
        uniform float uFar;
        uniform float uFocusDist;
        uniform float uBlurStrength;
        varying vec2 vUv;

        float getLinearDepth(vec2 uv) {
          float fragCoordZ = texture2D(tDepth, uv).x;
          float viewZ = perspectiveDepthToViewZ(fragCoordZ, uNear, uFar);
          return -viewZ;
        }

        float getCoC(float depth) {
          float distDiff = abs(depth - uFocusDist);
          // Smooth dead-zone around focus plane so the subject stays crisp
          float deadZone = max(0.22, uFocusDist * 0.08);
          float raw = max(0.0, distDiff - deadZone) / max(0.5, depth + 0.5);
          return clamp(raw * uBlurStrength, 0.0, 1.0);
        }

        void main() {
          vec4 centerColor = texture2D(tDiffuse, vUv);
          if (uBlurStrength <= 0.001) {
            gl_FragColor = centerColor;
            return;
          }

          float centerDepth = getLinearDepth(vUv);
          float centerCoC = getCoC(centerDepth);

          // Golden-angle 20-tap bokeh disk
          const int SAMPLES = 20;
          const float GOLDEN_ANGLE = 2.39996323;
          vec2 texel = 1.0 / uResolution;
          float maxRadiusPx = 14.0 * uBlurStrength;
          float radius = centerCoC * maxRadiusPx;

          if (radius < 0.35) {
            gl_FragColor = centerColor;
            return;
          }

          vec3 acc = centerColor.rgb;
          float totalW = 1.0;

          for (int i = 1; i <= SAMPLES; i++) {
            float fi = float(i);
            float r = sqrt(fi / float(SAMPLES)) * radius;
            float theta = fi * GOLDEN_ANGLE;
            vec2 offset = vec2(cos(theta), sin(theta)) * r * texel;
            vec2 sampleUv = clamp(vUv + offset, vec2(0.001), vec2(0.999));

            float sDepth = getLinearDepth(sampleUv);
            float sCoC = getCoC(sDepth);
            // Prevent sharp foreground from bleeding onto blurry background & vice versa
            float w = (sDepth < centerDepth) ? smoothstep(0.0, 0.25, sCoC) : 1.0;
            w = max(0.15, w);

            acc += texture2D(tDiffuse, sampleUv).rgb * w;
            totalW += w;
          }

          gl_FragColor = vec4(acc / totalW, centerColor.a);
        }
      `,
      depthTest: false,
      depthWrite: false,
    });

    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    this.orthoScene.add(quad);
  }

  ensureSize(width, height) {
    const w = Math.max(2, Math.floor(width));
    const h = Math.max(2, Math.floor(height));
    if (this.target && this.width === w && this.height === h) return;
    if (this.target) this.target.dispose();

    this.width = w;
    this.height = h;
    const depthTex = new THREE.DepthTexture(w, h);
    depthTex.type = THREE.UnsignedIntType;

    this.target = new THREE.WebGLRenderTarget(w, h, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      depthBuffer: true,
      depthTexture: depthTex,
    });
  }

  /**
   * Compute normalized blur strength (0..1.4) from f-stop aperture & focal length (mm).
   */
  static computeBlurStrength(aperture = 2.8, fovDeg = 38) {
    const ap = Math.max(1.2, Number(aperture || 2.8));
    if (ap >= 11) return 0.0;
    const focalMm = 24 / (2 * Math.tan((Math.max(10, fovDeg) * Math.PI) / 360));
    const focalFactor = THREE.MathUtils.clamp(focalMm / 50, 0.55, 2.0);
    // f/1.4 -> ~1.25, f/2.8 -> ~0.62, f/5.6 -> ~0.22, f/8 -> ~0.09
    const apFactor = Math.max(0, (1.8 / ap) - 0.14);
    return THREE.MathUtils.clamp(apFactor * focalFactor, 0.0, 1.35);
  }

  render(renderer, scene, camera, focusDist, aperture, fovDeg, viewportRect = null) {
    const dpr = renderer.getPixelRatio();
    const targetW = viewportRect ? viewportRect.width * dpr : renderer.domElement.width;
    const targetH = viewportRect ? viewportRect.height * dpr : renderer.domElement.height;
    this.ensureSize(targetW, targetH);

    const prevTarget = renderer.getRenderTarget();
    const prevScissorTest = renderer.getScissorTest();

    // 1. Render scene into offscreen color + depth target
    renderer.setRenderTarget(this.target);
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, this.width, this.height);
    renderer.clear();
    renderer.render(scene, camera);

    // 2. Composite DOF pass back to screen (respecting PiP scissor if provided)
    renderer.setRenderTarget(prevTarget);
    renderer.setScissorTest(prevScissorTest);
    if (viewportRect) {
      renderer.setScissor(viewportRect.x, viewportRect.y, viewportRect.width, viewportRect.height);
      renderer.setViewport(viewportRect.x, viewportRect.y, viewportRect.width, viewportRect.height);
    }

    this.material.uniforms.tDiffuse.value = this.target.texture;
    this.material.uniforms.tDepth.value = this.target.depthTexture;
    this.material.uniforms.uResolution.value.set(this.width, this.height);
    this.material.uniforms.uNear.value = camera.near;
    this.material.uniforms.uFar.value = camera.far;
    this.material.uniforms.uFocusDist.value = Math.max(0.25, focusDist);
    this.material.uniforms.uBlurStrength.value = DepthOfFieldPass.computeBlurStrength(aperture, fovDeg);

    renderer.render(this.orthoScene, this.orthoCamera);
  }
}
