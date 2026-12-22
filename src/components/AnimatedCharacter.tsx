import { useEffect, useRef, useState } from "react";
import type { MotionValue } from "framer-motion";

export interface AnimatedCharacterProps {
  imageSrc: string;
  weightsSrc?: string;
  alt: string;
  width: number;
  height: number;
  entered: boolean;
  isEngaged: boolean;
  nudgeCount: number;
  pointerX: MotionValue<number>;
  pointerY: MotionValue<number>;
  enablePointerFx: boolean;
  prefersReducedMotion: boolean;
  className?: string;
  onWebglStateChange?: (active: boolean) => void;
}

const GRID_COLS = 30;
const GRID_ROWS = 48;

const VERTEX_SHADER_SRC = `
precision mediump float;

attribute vec2 a_uv;
attribute vec4 a_weights;

uniform float u_time;
uniform vec2 u_pointer;
uniform float u_gust;
uniform float u_engage;
uniform float u_amplitude;

varying vec2 v_uv;

vec2 softClamp2(vec2 v, vec2 limit) {
  return limit * v / sqrt(limit * limit + v * v);
}

void main() {
  v_uv = a_uv;

  float wHair = a_weights.r;
  float wSleeve = a_weights.g;
  float wCloak = a_weights.b;
  float wBreath = a_weights.a;

  float t = u_time;
  float engageGain = 1.0 + u_engage * 0.22;

  // 1. Calm torso & chest breathing (anchored at grounded feet where wBreath == 0)
  float breathCycle = sin(t * 1.32) + 0.22 * sin(t * 0.66 - 0.55);
  float chestBell = exp(-pow((a_uv.y - 0.30) / 0.16, 2.0));
  float dx = (a_uv.x - 0.52) * 0.0072 * breathCycle * chestBell;
  float dy = -0.0038 * breathCycle * wBreath;

  // 2. Hair strands, hanging bangs & outer crown (face/eyes/beard strictly 0 in weight map)
  float hWave1 = sin(t * 1.85 + a_uv.x * 13.0 + a_uv.y * 9.0);
  float hWave2 = sin(t * 3.12 - a_uv.x * 19.0 + a_uv.y * 14.5 + 1.3);
  float hWave3 = sin(t * 4.45 + a_uv.x * 24.0 - a_uv.y * 11.0 + 2.7);
  float hairBreeze = 0.58 * hWave1 + 0.30 * hWave2 + 0.12 * hWave3;
  float hairGustWave = sin(t * 5.2 + a_uv.y * 11.5);
  dx += (0.0068 * hairBreeze * engageGain + 0.0105 * u_gust * hairGustWave + 0.0046 * u_pointer.x) * wHair;
  dy += (0.0030 * cos(t * 2.18 + a_uv.x * 15.0 + a_uv.y * 10.0) * engageGain + 0.0034 * u_gust * cos(t * 4.6 + a_uv.x * 9.0) + 0.0022 * u_pointer.y) * wHair;

  // 3. Puffed sleeves, hand cuffs & dangling collar tassels (phase-lagged cloth hang)
  float sWave1 = sin(t * 1.48 - a_uv.y * 7.2 - 0.85);
  float sWave2 = sin(t * 2.56 + a_uv.x * 10.5 - a_uv.y * 5.4 + 0.7);
  float sleeveSway = 0.68 * sWave1 + 0.32 * sWave2;
  dx += (0.0064 * sleeveSway * engageGain + 0.0092 * u_gust * sin(t * 4.5 - a_uv.y * 8.5) + 0.0038 * u_pointer.x) * wSleeve;
  dy += (0.0032 * sin(t * 1.32 - 0.68) + 0.0020 * sWave2 + 0.0024 * u_gust * cos(t * 3.8 - a_uv.y * 6.0)) * wSleeve;

  // 4. Sweeping left cloak wing & flowing lower robe hem (planted foot & raised shoe anchored)
  float wingBias = 0.68 + 0.56 * (1.0 - a_uv.x);
  float cWave1 = sin(t * 1.62 - a_uv.y * 8.8 + a_uv.x * 4.2);
  float cWave2 = sin(t * 2.74 - a_uv.y * 14.5 - a_uv.x * 6.5 + 1.1);
  float cloakWave = (0.68 * cWave1 + 0.32 * cWave2) * wingBias;
  dx += (0.0086 * cloakWave * engageGain + 0.0118 * u_gust * sin(t * 4.1 - a_uv.y * 9.5) - 0.0048 * u_pointer.x) * wCloak;
  dy += (0.0032 * cos(t * 1.62 - a_uv.y * 8.8 + a_uv.x * 3.0) + 0.0030 * u_gust * cos(t * 3.4 - a_uv.y * 7.0)) * wCloak;

  // 5. Subtle upper-body pointer lean & gust sway
  float upperCurve = wBreath * wBreath;
  dx += (u_pointer.x * 0.0038 + u_gust * 0.0032 * sin(t * 3.6)) * upperCurve;
  dy += u_pointer.y * 0.0022 * wBreath;

  // Smoothly bound total displacement + damp outer border band so mesh triangles NEVER fold
  // over on themselves and the silhouette never clips past the WebGL canvas bounds
  vec2 boundedDelta = softClamp2(vec2(dx, dy), vec2(0.024, 0.014));
  vec2 borderGuard = smoothstep(0.0, 0.055, a_uv) * smoothstep(0.0, 0.055, 1.0 - a_uv);
  float guard = borderGuard.x * borderGuard.y;

  vec2 pos = a_uv + boundedDelta * (guard * u_amplitude);
  vec2 clip = vec2(pos.x * 2.0 - 1.0, 1.0 - pos.y * 2.0);
  gl_Position = vec4(clip, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER_SRC = `
precision mediump float;

uniform sampler2D u_sprite;
varying vec2 v_uv;

void main() {
  gl_FragColor = texture2D(u_sprite, v_uv);
}
`;

function compileShader(
  gl: WebGLRenderingContext | WebGL2RenderingContext,
  type: number,
  source: string,
): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function buildGridIndices(cols: number, rows: number): Uint16Array {
  const indices = new Uint16Array(cols * rows * 6);
  const stride = cols + 1;
  let ptr = 0;
  for (let iy = 0; iy < rows; iy++) {
    for (let ix = 0; ix < cols; ix++) {
      const a = iy * stride + ix;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices[ptr++] = a;
      indices[ptr++] = c;
      indices[ptr++] = b;
      indices[ptr++] = b;
      indices[ptr++] = c;
      indices[ptr++] = d;
    }
  }
  return indices;
}

function buildDefaultWeights(u: number, v: number): [number, number, number, number] {
  // Smooth fallback anatomical weights if weight map texture is omitted (still protects face/eyes)
  const rawHair = Math.max(
    Math.max(0, 1 - Math.hypot((u - 0.87) / 0.14, (v - 0.06) / 0.07)),
    Math.max(0, 1 - Math.hypot((u - 0.94) / 0.07, (v - 0.13) / 0.08)),
  );
  const faceGuard = Math.max(0, 1 - Math.hypot((u - 0.84) / 0.10, (v - 0.14) / 0.08));
  const hair = rawHair * Math.max(0, 1 - faceGuard * 1.4);
  const sleeve = Math.max(0, 1 - Math.hypot((u - 0.45) / 0.34, (v - 0.42) / 0.18));
  const cloak = Math.max(0, Math.min(1, (v - 0.46) / 0.36)) * (1 - Math.max(0, (v - 0.82) / 0.14));
  const breath = Math.max(0, Math.min(1, 1 - v / 0.92));
  return [hair, sleeve, cloak, breath];
}

function sampleWeightBuffer(
  weightsImg: HTMLImageElement | null,
  cols: number,
  rows: number,
): Float32Array {
  const vertCount = (cols + 1) * (rows + 1);
  const buffer = new Float32Array(vertCount * 6);

  let pixels: Uint8ClampedArray | null = null;
  let imgW = 0;
  let imgH = 0;

  if (weightsImg && weightsImg.naturalWidth > 0 && weightsImg.naturalHeight > 0) {
    try {
      const offscreen = document.createElement("canvas");
      offscreen.width = weightsImg.naturalWidth;
      offscreen.height = weightsImg.naturalHeight;
      const ctx = offscreen.getContext("2d", { willReadFrequently: true });
      if (ctx) {
        ctx.drawImage(weightsImg, 0, 0);
        const imgData = ctx.getImageData(0, 0, offscreen.width, offscreen.height);
        pixels = imgData.data;
        imgW = offscreen.width;
        imgH = offscreen.height;
      }
      offscreen.width = 0;
      offscreen.height = 0;
    } catch {
      pixels = null;
    }
  }

  let ptr = 0;
  for (let iy = 0; iy <= rows; iy++) {
    const v = iy / rows;
    for (let ix = 0; ix <= cols; ix++) {
      const u = ix / cols;
      let wHair = 0;
      let wSleeve = 0;
      let wCloak = 0;
      let wBreath = 0;

      if (pixels && imgW > 0 && imgH > 0) {
        const px = Math.min(imgW - 1, Math.max(0, Math.round(u * (imgW - 1))));
        const py = Math.min(imgH - 1, Math.max(0, Math.round(v * (imgH - 1))));
        const idx = (py * imgW + px) * 4;
        wHair = pixels[idx] / 255;
        wSleeve = pixels[idx + 1] / 255;
        wCloak = pixels[idx + 2] / 255;
        // Alpha encodes breath_w in [180..255] (>=70% alpha) to preserve lossless Canvas2D RGB decoding
        wBreath = Math.max(0, Math.min(1, (pixels[idx + 3] - 180) / 75));
      } else {
        [wHair, wSleeve, wCloak, wBreath] = buildDefaultWeights(u, v);
      }

      buffer[ptr++] = u;
      buffer[ptr++] = v;
      buffer[ptr++] = wHair;
      buffer[ptr++] = wSleeve;
      buffer[ptr++] = wCloak;
      buffer[ptr++] = wBreath;
    }
  }

  return buffer;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load image: ${src}`));
    img.src = src;
  });
}

/**
 * Live 2D triangulated mesh deformation over the transparent character sprite.
 *
 * Uses a static WebGL vertex buffer populated once from `character-weights.png`
 * (zero per-frame allocations in rAF), automatically pauses when `document.hidden`
 * or scrolled out of viewport, and gracefully falls back to the crisp static `<img>`
 * when `prefers-reduced-motion: reduce` is active or WebGL is unavailable (e.g. JSDOM).
 */
export function AnimatedCharacter({
  imageSrc,
  weightsSrc,
  alt,
  width,
  height,
  entered,
  isEngaged,
  nudgeCount,
  pointerX,
  pointerY,
  enablePointerFx,
  prefersReducedMotion,
  className = "",
  onWebglStateChange,
}: AnimatedCharacterProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [webglReady, setWebglReady] = useState(false);
  const [contextEpoch, setContextEpoch] = useState(0);

  // Refs synced without restarting WebGL pipeline or triggering rAF allocations
  const enteredRef = useRef(entered);
  const engagedRef = useRef(isEngaged);
  const enablePointerRef = useRef(enablePointerFx);
  const pointerXRef = useRef(pointerX);
  const pointerYRef = useRef(pointerY);
  const gustEnergyRef = useRef(0);
  const prevEngagedRef = useRef(isEngaged);
  const prevNudgeRef = useRef(nudgeCount);
  const syncLoopRef = useRef<(() => void) | null>(null);

  enteredRef.current = entered;
  engagedRef.current = isEngaged;
  enablePointerRef.current = enablePointerFx;
  pointerXRef.current = pointerX;
  pointerYRef.current = pointerY;

  useEffect(() => {
    syncLoopRef.current?.();
  }, [entered]);

  const showWebgl = !prefersReducedMotion && webglReady;

  useEffect(() => {
    onWebglStateChange?.(showWebgl);
  }, [showWebgl, onWebglStateChange]);

  // Inject smooth wind-gust impulse on click / mood switch (interruptible, additive, capped)
  useEffect(() => {
    if (!entered || prefersReducedMotion) {
      gustEnergyRef.current = 0;
      prevNudgeRef.current = nudgeCount;
      return;
    }
    if (nudgeCount > prevNudgeRef.current) {
      gustEnergyRef.current = Math.min(1.2, gustEnergyRef.current * 0.45 + 0.9);
    }
    prevNudgeRef.current = nudgeCount;
  }, [entered, nudgeCount, prefersReducedMotion]);

  // Inject gentle breeze lift when hovering card or character
  useEffect(() => {
    if (!entered || prefersReducedMotion) {
      prevEngagedRef.current = isEngaged;
      return;
    }
    if (isEngaged && !prevEngagedRef.current) {
      gustEnergyRef.current = Math.min(1.0, gustEnergyRef.current + 0.45);
    }
    prevEngagedRef.current = isEngaged;
  }, [entered, isEngaged, prefersReducedMotion]);

  useEffect(() => {
    if (prefersReducedMotion) {
      if (containerRef.current) {
        containerRef.current.dataset.webglLoop = "fallback";
      }
      setWebglReady(false);
      return;
    }

    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const glOptions: WebGLContextAttributes = {
      alpha: true,
      antialias: true,
      depth: false,
      stencil: false,
      premultipliedAlpha: true,
      powerPreference: "high-performance",
    };

    let gl: WebGLRenderingContext | WebGL2RenderingContext | null = null;
    let isWebgl2 = false;
    try {
      // Prefer WebGL 2 for native NPOT trilinear mipmapping on crisp manga hatching
      const gl2 = canvas.getContext("webgl2", glOptions);
      if (gl2) {
        gl = gl2;
        isWebgl2 = true;
      } else {
        gl = canvas.getContext("webgl", glOptions);
      }
    } catch {
      gl = null;
    }

    if (!gl) {
      container.dataset.webglLoop = "fallback";
      setWebglReady(false);
      return;
    }

    const webgl = gl;
    let disposed = false;
    let rafId = 0;
    let isRunning = false;
    let isVisible = true;
    let contextLost = false;

    const vertShader = compileShader(webgl, webgl.VERTEX_SHADER, VERTEX_SHADER_SRC);
    const fragShader = compileShader(webgl, webgl.FRAGMENT_SHADER, FRAGMENT_SHADER_SRC);
    if (!vertShader || !fragShader) {
      if (vertShader) webgl.deleteShader(vertShader);
      if (fragShader) webgl.deleteShader(fragShader);
      container.dataset.webglLoop = "fallback";
      setWebglReady(false);
      return;
    }

    const program = webgl.createProgram();
    if (!program) {
      webgl.deleteShader(vertShader);
      webgl.deleteShader(fragShader);
      container.dataset.webglLoop = "fallback";
      setWebglReady(false);
      return;
    }

    webgl.attachShader(program, vertShader);
    webgl.attachShader(program, fragShader);
    webgl.linkProgram(program);
    webgl.deleteShader(vertShader);
    webgl.deleteShader(fragShader);

    if (!webgl.getProgramParameter(program, webgl.LINK_STATUS)) {
      webgl.deleteProgram(program);
      container.dataset.webglLoop = "fallback";
      setWebglReady(false);
      return;
    }

    const aUvLoc = webgl.getAttribLocation(program, "a_uv");
    const aWeightsLoc = webgl.getAttribLocation(program, "a_weights");
    const uTimeLoc = webgl.getUniformLocation(program, "u_time");
    const uPointerLoc = webgl.getUniformLocation(program, "u_pointer");
    const uGustLoc = webgl.getUniformLocation(program, "u_gust");
    const uEngageLoc = webgl.getUniformLocation(program, "u_engage");
    const uAmplitudeLoc = webgl.getUniformLocation(program, "u_amplitude");
    const uSpriteLoc = webgl.getUniformLocation(program, "u_sprite");

    const vbo = webgl.createBuffer();
    const ibo = webgl.createBuffer();
    const texture = webgl.createTexture();
    if (!vbo || !ibo || !texture) {
      if (vbo) webgl.deleteBuffer(vbo);
      if (ibo) webgl.deleteBuffer(ibo);
      if (texture) webgl.deleteTexture(texture);
      webgl.deleteProgram(program);
      container.dataset.webglLoop = "fallback";
      setWebglReady(false);
      return;
    }

    const indices = buildGridIndices(GRID_COLS, GRID_ROWS);
    const indexCount = indices.length;

    let simTime = 0;
    let lastTimestamp = 0;
    let smoothPtrX = 0;
    let smoothPtrY = 0;
    let smoothEngage = 0;
    let smoothAmp = 0;
    let texturesUploaded = false;

    const resizeCanvas = () => {
      if (disposed || contextLost) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      // Use clientWidth/clientHeight (layout dimensions) so mid-entrance CSS scale() never downsamples WebGL
      const layoutW = container.clientWidth || width;
      const layoutH = container.clientHeight || height;
      const targetW = Math.max(1, Math.round(layoutW * dpr));
      const targetH = Math.max(1, Math.round(layoutH * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      webgl.viewport(0, 0, canvas.width, canvas.height);
    };

    const drawFrame = () => {
      if (disposed || contextLost || !texturesUploaded) return;
      webgl.clearColor(0, 0, 0, 0);
      webgl.clear(webgl.COLOR_BUFFER_BIT);
      webgl.useProgram(program);
      webgl.uniform1f(uTimeLoc, simTime);
      webgl.uniform2f(uPointerLoc, smoothPtrX, smoothPtrY);
      webgl.uniform1f(uGustLoc, gustEnergyRef.current);
      webgl.uniform1f(uEngageLoc, smoothEngage);
      webgl.uniform1f(uAmplitudeLoc, smoothAmp);
      webgl.drawElements(webgl.TRIANGLES, indexCount, webgl.UNSIGNED_SHORT, 0);
    };

    const stopLoop = () => {
      if (rafId !== 0) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      isRunning = false;
      lastTimestamp = 0;
      if (!contextLost) {
        container.dataset.webglLoop = "paused";
      }
    };

    const tick = (now: number) => {
      if (disposed || contextLost || !isVisible || document.hidden || !enteredRef.current) {
        stopLoop();
        return;
      }

      const dt = lastTimestamp === 0 ? 0.016 : Math.min(0.05, Math.max(0.001, (now - lastTimestamp) / 1000));
      lastTimestamp = now;
      simTime += dt;

      // Smoothly ramp live mesh amplitude 0 -> 1 after entry curtain dismissal (zero jump at swap)
      if (smoothAmp < 0.999) {
        smoothAmp += (1 - smoothAmp) * (1 - Math.exp(-4.2 * dt));
      } else {
        smoothAmp = 1;
      }

      // Smooth pointer tracking (zero React re-renders)
      const targetPtrX = enablePointerRef.current ? pointerXRef.current.get() : 0;
      const targetPtrY = enablePointerRef.current ? pointerYRef.current.get() : 0;
      const ptrEase = 1 - Math.exp(-7.5 * dt);
      smoothPtrX += (targetPtrX - smoothPtrX) * ptrEase;
      smoothPtrY += (targetPtrY - smoothPtrY) * ptrEase;

      // Smooth engagement boost
      const targetEngage = engagedRef.current ? 1 : 0;
      smoothEngage += (targetEngage - smoothEngage) * (1 - Math.exp(-6.0 * dt));

      // Smooth exponential wind-gust decay
      if (gustEnergyRef.current > 0.001) {
        gustEnergyRef.current *= Math.exp(-2.35 * dt);
      } else {
        gustEnergyRef.current = 0;
      }

      drawFrame();
      rafId = window.requestAnimationFrame(tick);
    };

    const startLoop = () => {
      if (
        disposed ||
        contextLost ||
        !texturesUploaded ||
        isRunning ||
        !isVisible ||
        document.hidden ||
        !enteredRef.current
      ) {
        return;
      }
      isRunning = true;
      lastTimestamp = 0;
      container.dataset.webglLoop = "running";
      rafId = window.requestAnimationFrame(tick);
    };

    syncLoopRef.current = () => {
      if (enteredRef.current) {
        startLoop();
      } else {
        stopLoop();
      }
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        stopLoop();
      } else {
        startLoop();
      }
    };

    const handleContextLost = (event: Event) => {
      event.preventDefault();
      contextLost = true;
      stopLoop();
      container.dataset.webglLoop = "fallback";
      setWebglReady(false);
    };

    const handleContextRestored = () => {
      if (disposed) return;
      // Rebuild shaders, buffers, and sprite texture cleanly when the GPU restores the context
      setContextEpoch((prev) => prev + 1);
    };

    const handleResize = () => {
      resizeCanvas();
      if (texturesUploaded && !isRunning) {
        drawFrame();
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("resize", handleResize);
    canvas.addEventListener("webglcontextlost", handleContextLost);
    canvas.addEventListener("webglcontextrestored", handleContextRestored);

    let intersectionObserver: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== "undefined") {
      intersectionObserver = new IntersectionObserver(
        (entries) => {
          const entry = entries[entries.length - 1];
          isVisible = entry ? entry.isIntersecting : true;
          if (isVisible) {
            startLoop();
          } else {
            stopLoop();
          }
        },
        { threshold: 0.02 },
      );
      intersectionObserver.observe(container);
    }

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(handleResize);
      resizeObserver.observe(container);
    }

    const loadAssets = async () => {
      try {
        const spritePromise = loadImage(imageSrc);
        const weightsPromise = weightsSrc
          ? loadImage(weightsSrc).catch(() => null)
          : Promise.resolve(null);

        const [spriteImg, weightsImg] = await Promise.all([spritePromise, weightsPromise]);
        if (disposed || contextLost) return;

        // Upload static vertex attributes (u, v, wHair, wSleeve, wCloak, wBreath)
        const vertices = sampleWeightBuffer(weightsImg, GRID_COLS, GRID_ROWS);
        webgl.bindBuffer(webgl.ARRAY_BUFFER, vbo);
        webgl.bufferData(webgl.ARRAY_BUFFER, vertices, webgl.STATIC_DRAW);

        webgl.bindBuffer(webgl.ELEMENT_ARRAY_BUFFER, ibo);
        webgl.bufferData(webgl.ELEMENT_ARRAY_BUFFER, indices, webgl.STATIC_DRAW);

        const strideBytes = 6 * Float32Array.BYTES_PER_ELEMENT;
        webgl.useProgram(program);
        if (aUvLoc >= 0) {
          webgl.enableVertexAttribArray(aUvLoc);
          webgl.vertexAttribPointer(aUvLoc, 2, webgl.FLOAT, false, strideBytes, 0);
        }
        if (aWeightsLoc >= 0) {
          webgl.enableVertexAttribArray(aWeightsLoc);
          webgl.vertexAttribPointer(
            aWeightsLoc,
            4,
            webgl.FLOAT,
            false,
            strideBytes,
            2 * Float32Array.BYTES_PER_ELEMENT,
          );
        }

        // Upload character RGBA texture with premultiplied alpha for halo-free filtering
        webgl.activeTexture(webgl.TEXTURE0);
        webgl.bindTexture(webgl.TEXTURE_2D, texture);
        webgl.pixelStorei(webgl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 1);
        webgl.texParameteri(webgl.TEXTURE_2D, webgl.TEXTURE_WRAP_S, webgl.CLAMP_TO_EDGE);
        webgl.texParameteri(webgl.TEXTURE_2D, webgl.TEXTURE_WRAP_T, webgl.CLAMP_TO_EDGE);
        webgl.texParameteri(webgl.TEXTURE_2D, webgl.TEXTURE_MAG_FILTER, webgl.LINEAR);
        webgl.texImage2D(
          webgl.TEXTURE_2D,
          0,
          webgl.RGBA,
          webgl.RGBA,
          webgl.UNSIGNED_BYTE,
          spriteImg,
        );
        if (isWebgl2 && typeof webgl.generateMipmap === "function") {
          webgl.texParameteri(
            webgl.TEXTURE_2D,
            webgl.TEXTURE_MIN_FILTER,
            webgl.LINEAR_MIPMAP_LINEAR,
          );
          webgl.generateMipmap(webgl.TEXTURE_2D);
        } else {
          webgl.texParameteri(webgl.TEXTURE_2D, webgl.TEXTURE_MIN_FILTER, webgl.LINEAR);
        }
        webgl.uniform1i(uSpriteLoc, 0);
        webgl.disable(webgl.BLEND);
        webgl.disable(webgl.DEPTH_TEST);

        texturesUploaded = true;
        container.dataset.webglLoop = "paused";
        resizeCanvas();
        drawFrame();
        setWebglReady(true);
        startLoop();
      } catch {
        if (!disposed) {
          container.dataset.webglLoop = "fallback";
          setWebglReady(false);
        }
      }
    };

    void loadAssets();

    return () => {
      disposed = true;
      syncLoopRef.current = null;
      stopLoop();
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("resize", handleResize);
      canvas.removeEventListener("webglcontextlost", handleContextLost);
      canvas.removeEventListener("webglcontextrestored", handleContextRestored);
      intersectionObserver?.disconnect();
      resizeObserver?.disconnect();
      if (!contextLost) {
        webgl.deleteTexture(texture);
        webgl.deleteBuffer(vbo);
        webgl.deleteBuffer(ibo);
        webgl.deleteProgram(program);
      }
    };
  }, [imageSrc, weightsSrc, width, height, prefersReducedMotion, contextEpoch]);

  return (
    <div
      ref={containerRef}
      data-webgl-active={showWebgl ? "true" : "false"}
      className={`relative h-full w-full ${className}`}
    >
      {/* Instant LCP baseline, semantic alt provider, and automatic reduced-motion / non-WebGL fallback */}
      <img
        src={imageSrc}
        alt={alt}
        width={width}
        height={height}
        fetchPriority="high"
        draggable={false}
        decoding="async"
        className={`block h-full w-full object-contain ${
          showWebgl ? "opacity-0" : "opacity-100"
        }`}
      />

      {/* Live WebGL 2D mesh-deformation layer (mounted only when motion is allowed) */}
      {!prefersReducedMotion ? (
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 block h-full w-full ${
            showWebgl ? "opacity-100" : "opacity-0"
          }`}
        />
      ) : null}
    </div>
  );
}
