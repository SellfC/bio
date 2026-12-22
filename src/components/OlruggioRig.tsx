import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { MotionValue } from "framer-motion";
import {
  olruggioEyesClosed,
  olruggioRigManifest,
  olruggioSkinBonesA,
  olruggioSkinBonesB,
} from "../assets/rigs/olruggio";
import {
  BlinkController,
  DampedSpring,
  computeWorldAffine,
  createIdentityTransform,
  degToRad,
  isDebugRigEnabled,
  isNearViewportOnMount,
  loadRigImage,
  packPixelAffineToUvRows,
  resetBoneTransform,
  type Affine2D,
  type RigBoneDef,
  type RigBoneTransform,
  type RigDebugTuning,
} from "../lib/rigEngine";
import { notifyFrameActivity, subscribeFrameClock } from "../lib/frameClock";

export interface OlruggioRigProps {
  fallbackSrc: string;
  alt: string;
  width: number;
  height: number;
  entered: boolean;
  isEngaged: boolean;
  nudgeCount: number;
  pointerX: MotionValue<number>;
  pointerY: MotionValue<number>;
  enablePointerFx: boolean;
  swipeWind?: MotionValue<number>;
  prefersReducedMotion: boolean;
  className?: string;
  onRigStateChange?: (active: boolean) => void;
}

const GRID_COLS = 24;
const GRID_ROWS = 36;
const TEXEL_SIZE_X = 1 / 563;
const TEXEL_SIZE_Y = 1 / 889;

const BONE_ORDER = [
  "00_legs",
  "01_torso",
  "02_head",
  "03_hair",
  "04_arm_l",
  "05_arm_r",
  "06_cloak",
] as const;

const VERTEX_SHADER_SRC = `
precision mediump float;

attribute vec2 a_uv;
attribute vec3 a_weightsA; // torso, head, hair
attribute vec3 a_weightsB; // arm_l, arm_r, cloak

uniform vec4 u_boneRow0[7];
uniform vec4 u_boneRow1[7];
uniform float u_time;
uniform float u_gust;
uniform float u_engage;
uniform float u_physics;

varying vec2 v_uv;
varying float v_posY;
varying vec3 v_weightsA;
varying vec3 v_weightsB;

vec2 applyBone(vec4 r0, vec4 r1, vec2 uv) {
  return vec2(
    r0.x * uv.x + r0.y * uv.y + r0.z,
    r1.x * uv.x + r1.y * uv.y + r1.z
  );
}

vec2 softClamp2(vec2 v, vec2 limit) {
  return limit * v / sqrt(limit * limit + v * v);
}

void main() {
  v_uv = a_uv;
  v_weightsA = a_weightsA;
  v_weightsB = a_weightsB;

  float wTorso = a_weightsA.x;
  float wHead = a_weightsA.y;
  float wHair = a_weightsA.z;
  float wArmL = a_weightsB.x;
  float wArmR = a_weightsB.y;
  float wCloak = a_weightsB.z;
  float wLegs = max(0.0, 1.0 - (wTorso + wHead + wArmL + wArmR + wCloak));

  // Unrolled constant indices guarantee WebGL1 + WebGL2 compatibility everywhere
  vec2 pLegs = applyBone(u_boneRow0[0], u_boneRow1[0], a_uv);
  vec2 pTorso = applyBone(u_boneRow0[1], u_boneRow1[1], a_uv);
  vec2 pHead = applyBone(u_boneRow0[2], u_boneRow1[2], a_uv);
  vec2 pHair = applyBone(u_boneRow0[3], u_boneRow1[3], a_uv);
  vec2 pArmL = applyBone(u_boneRow0[4], u_boneRow1[4], a_uv);
  vec2 pArmR = applyBone(u_boneRow0[5], u_boneRow1[5], a_uv);
  vec2 pCloak = applyBone(u_boneRow0[6], u_boneRow1[6], a_uv);

  // Continuous normalized Linear Blend Skinning (zero cutout holes or seams)
  vec2 pos =
    pLegs * wLegs +
    pTorso * wTorso +
    pHead * wHead +
    pArmL * wArmL +
    pArmR * wArmR +
    pCloak * wCloak;

  // Additive secondary pendulum motion on hair crown/wisps relative to rigid head
  pos += (pHair - pHead) * wHair;

  // Subtle fluid breeze ripples scaled by u_physics (strictly 0 on face/eyes/feet)
  float t = u_time;
  float engageGain = 1.0 + u_engage * 0.24;
  float ripple = u_physics;

  float hairWave =
    0.60 * sin(t * 2.15 + a_uv.x * 16.0 + a_uv.y * 10.0) +
    0.40 * sin(t * 3.45 - a_uv.x * 21.0 + a_uv.y * 14.0 + 1.2);
  vec2 waveDelta = vec2(0.0, 0.0);
  waveDelta.x += (0.0046 * hairWave * engageGain + 0.0072 * u_gust * sin(t * 5.2 + a_uv.y * 12.0)) * wHair * ripple;
  waveDelta.y += (0.0018 * cos(t * 2.4 + a_uv.x * 14.0) * engageGain) * wHair * ripple;

  float wSleeves = wArmL + wArmR;
  float sleeveWave =
    0.65 * sin(t * 1.48 - a_uv.y * 7.8 - 0.7) +
    0.35 * sin(t * 2.55 + a_uv.x * 10.0 - a_uv.y * 5.2 + 0.8);
  waveDelta.x += (0.0034 * sleeveWave * engageGain + 0.0056 * u_gust * sin(t * 4.4 - a_uv.y * 8.0)) * wSleeves * ripple;
  waveDelta.y += (0.0015 * sin(t * 1.32 - 0.65)) * wSleeves * ripple;

  float hemBias = 0.65 + 0.55 * (1.0 - a_uv.x);
  float cloakWave =
    (0.66 * sin(t * 1.60 - a_uv.y * 8.6 + a_uv.x * 4.0) +
     0.34 * sin(t * 2.70 - a_uv.y * 14.0 - a_uv.x * 6.0 + 1.1)) * hemBias;
  waveDelta.x += (0.0068 * cloakWave * engageGain + 0.0095 * u_gust * sin(t * 4.0 - a_uv.y * 9.0)) * wCloak * ripple;
  waveDelta.y += (0.0022 * cos(t * 1.60 - a_uv.y * 8.6)) * wCloak * ripple;

  pos += waveDelta;

  // Soft rational clamp + thin outer border guard prevent triangle foldover or canvas clipping
  vec2 delta = softClamp2(pos - a_uv, vec2(0.036, 0.024));
  vec2 borderGuard = smoothstep(0.0, 0.022, a_uv) * smoothstep(0.0, 0.022, 1.0 - a_uv);
  vec2 finalUv = a_uv + delta * (borderGuard.x * borderGuard.y);
  v_posY = finalUv.y;

  vec2 clip = vec2(finalUv.x * 2.0 - 1.0, 1.0 - finalUv.y * 2.0);
  gl_Position = vec4(clip, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER_SRC = `
precision mediump float;

uniform sampler2D u_sprite;
uniform sampler2D u_blinkTex;
uniform float u_blink;
uniform float u_debugWeights;
uniform vec2 u_texelSize;
uniform float u_rimStrength;

varying vec2 v_uv;
varying float v_posY;
varying vec3 v_weightsA;
varying vec3 v_weightsB;

void main() {
  vec4 base = texture2D(u_sprite, v_uv);
  vec4 blink = texture2D(u_blinkTex, v_uv);
  float b = clamp(u_blink, 0.0, 1.0);
  // Premultiplied Porter-Duff composite in exact deformed UV space
  vec4 col = blink * b + base * (1.0 - blink.a * b);

  // Free in-shader amethyst moonlight silhouette rim (zero live CSS drop-shadow passes)
  vec2 rimStep = u_texelSize * 2.4;
  float nA = max(
    max(texture2D(u_sprite, clamp(v_uv + vec2(rimStep.x, 0.0), 0.0, 1.0)).a,
        texture2D(u_sprite, clamp(v_uv - vec2(rimStep.x, 0.0), 0.0, 1.0)).a),
    max(texture2D(u_sprite, clamp(v_uv + vec2(0.0, rimStep.y), 0.0, 1.0)).a,
        texture2D(u_sprite, clamp(v_uv - vec2(0.0, rimStep.y), 0.0, 1.0)).a)
  );
  float rimMask = clamp(nA - col.a, 0.0, 1.0) * u_rimStrength;
  vec3 rimColor = vec3(0.72, 0.48, 0.99);
  col.rgb += rimColor * rimMask;
  col.a = clamp(col.a + rimMask, 0.0, 1.0);

  if (u_debugWeights > 0.5 && col.a > 0.05) {
    float wLegs = max(0.0, 1.0 - (v_weightsA.x + v_weightsA.y + v_weightsB.x + v_weightsB.y + v_weightsB.z));
    vec3 tint =
      wLegs * vec3(0.38, 0.49, 1.0) +
      v_weightsA.x * vec3(1.0, 0.82, 0.31) +
      v_weightsA.y * vec3(1.0, 0.36, 0.71) +
      v_weightsA.z * vec3(1.0, 0.31, 0.24) +
      v_weightsB.x * vec3(0.25, 0.94, 0.78) +
      v_weightsB.y * vec3(0.39, 1.0, 0.43) +
      v_weightsB.z * vec3(0.67, 0.39, 1.0);
    col.rgb = mix(col.rgb, tint * col.a, 0.48);
  }

  // Exact bottom dissolution in GLSL (replaces live CSS mask-image offscreen compositor pass)
  float bottomFade = 1.0 - smoothstep(0.72, 1.0, v_posY);
  col *= bottomFade;

  gl_FragColor = col;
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

function readImagePixels(img: HTMLImageElement | null): {
  pixels: Uint8ClampedArray;
  w: number;
  h: number;
} | null {
  if (!img || !img.complete || img.naturalWidth <= 0 || img.naturalHeight <= 0) {
    return null;
  }
  try {
    const offscreen = document.createElement("canvas");
    offscreen.width = img.naturalWidth;
    offscreen.height = img.naturalHeight;
    const ctx = offscreen.getContext("2d", { willReadFrequently: true });
    let result: { pixels: Uint8ClampedArray; w: number; h: number } | null = null;
    if (ctx) {
      ctx.drawImage(img, 0, 0);
      const data = ctx.getImageData(0, 0, offscreen.width, offscreen.height);
      result = { pixels: data.data, w: offscreen.width, h: offscreen.height };
    }
    offscreen.width = 0;
    offscreen.height = 0;
    return result;
  } catch {
    return null;
  }
}

function buildDefaultSkinWeights(
  u: number,
  v: number,
): [number, number, number, number, number, number] {
  const head = Math.max(0, 1 - Math.hypot((u - 0.84) / 0.14, (v - 0.13) / 0.10));
  const faceGuard = Math.max(0, 1 - Math.hypot((u - 0.84) / 0.10, (v - 0.15) / 0.06));
  const hair =
    Math.max(0, 1 - Math.hypot((u - 0.88) / 0.12, (v - 0.06) / 0.06)) *
    Math.max(0, 1 - faceGuard * 1.4);
  const torso = Math.max(0, 1 - Math.hypot((u - 0.56) / 0.20, (v - 0.22) / 0.16));
  const armL = Math.max(0, 1 - Math.hypot((u - 0.26) / 0.22, (v - 0.24) / 0.18));
  const armR = Math.max(0, 1 - Math.hypot((u - 0.70) / 0.16, (v - 0.39) / 0.18));
  const cloak = Math.max(0, 1 - Math.hypot((u - 0.18) / 0.20, (v - 0.56) / 0.28));
  const legs = Math.max(0.05, Math.max(0, 1 - Math.hypot((u - 0.56) / 0.30, (v - 0.72) / 0.30)));
  const sum = torso + head + armL + armR + cloak + legs;
  return [torso / sum, head / sum, hair, armL / sum, armR / sum, cloak / sum];
}

function buildSkinnedVertexBuffer(
  imgA: HTMLImageElement | null,
  imgB: HTMLImageElement | null,
  cols: number,
  rows: number,
): Float32Array {
  const dataA = readImagePixels(imgA);
  const dataB = readImagePixels(imgB);
  const vertCount = (cols + 1) * (rows + 1);
  const buffer = new Float32Array(vertCount * 8);

  let ptr = 0;
  for (let iy = 0; iy <= rows; iy++) {
    const v = iy / rows;
    for (let ix = 0; ix <= cols; ix++) {
      const u = ix / cols;
      let wTorso = 0;
      let wHead = 0;
      let wHair = 0;
      let wArmL = 0;
      let wArmR = 0;
      let wCloak = 0;

      if (dataA && dataB) {
        const ax = Math.min(dataA.w - 1, Math.max(0, Math.round(u * (dataA.w - 1))));
        const ay = Math.min(dataA.h - 1, Math.max(0, Math.round(v * (dataA.h - 1))));
        const ai = (ay * dataA.w + ax) * 4;
        wTorso = dataA.pixels[ai] / 255;
        wHead = dataA.pixels[ai + 1] / 255;
        wHair = dataA.pixels[ai + 2] / 255;

        const bx = Math.min(dataB.w - 1, Math.max(0, Math.round(u * (dataB.w - 1))));
        const by = Math.min(dataB.h - 1, Math.max(0, Math.round(v * (dataB.h - 1))));
        const bi = (by * dataB.w + bx) * 4;
        wArmL = dataB.pixels[bi] / 255;
        wArmR = dataB.pixels[bi + 1] / 255;
        wCloak = dataB.pixels[bi + 2] / 255;
      } else {
        [wTorso, wHead, wHair, wArmL, wArmR, wCloak] = buildDefaultSkinWeights(u, v);
      }

      buffer[ptr++] = u;
      buffer[ptr++] = v;
      buffer[ptr++] = wTorso;
      buffer[ptr++] = wHead;
      buffer[ptr++] = wHair;
      buffer[ptr++] = wArmL;
      buffer[ptr++] = wArmR;
      buffer[ptr++] = wCloak;
    }
  }
  return buffer;
}

/**
 * Seamless Live2D-style Continuous WebGL2 Linear Blend Skinning (LBS) rig for Olruggio.
 *
 * Uses the untouched crisp `character-full.png` (`563x889`) with smooth opaque `A=255`
 * anatomical bone weight maps (`skin-bones-a.png`, `skin-bones-b.png`) and composites
 * pixel-locked `08_eyes_closed.webp` in the exact same deformed UV space.
 */
export function OlruggioRig({
  fallbackSrc,
  alt,
  width,
  height,
  entered,
  isEngaged,
  nudgeCount,
  pointerX,
  pointerY,
  enablePointerFx,
  swipeWind,
  prefersReducedMotion,
  className = "",
  onRigStateChange,
}: OlruggioRigProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [rigReady, setRigReady] = useState(false);
  const [contextEpoch, setContextEpoch] = useState(0);

  const debugEnabled = useMemo(() => isDebugRigEnabled(), []);
  const [selectedBoneId, setSelectedBoneId] = useState("02_head");
  const [physicsScale, setPhysicsScale] = useState(1);
  const [testAngleDeg, setTestAngleDeg] = useState(0);
  const [showWeights, setShowWeights] = useState(false);
  const [pivotOverrides, setPivotOverrides] = useState<
    Record<string, { pivotX: number; pivotY: number }>
  >({});

  const debugTuningRef = useRef<RigDebugTuning>({
    enabled: debugEnabled,
    selectedBoneId: "02_head",
    physicsScale: 1,
    testAngleDeg: 0,
    pivotOverrides: {},
  });
  debugTuningRef.current.enabled = debugEnabled;
  debugTuningRef.current.selectedBoneId = selectedBoneId;
  debugTuningRef.current.physicsScale = physicsScale;
  debugTuningRef.current.testAngleDeg = testAngleDeg;
  debugTuningRef.current.pivotOverrides = pivotOverrides;

  const showWeightsRef = useRef(showWeights);
  showWeightsRef.current = showWeights;

  // Refs synced without restarting WebGL2 pipeline
  const enteredRef = useRef(entered);
  const engagedRef = useRef(isEngaged);
  const enablePointerRef = useRef(enablePointerFx);
  const pointerXRef = useRef(pointerX);
  const pointerYRef = useRef(pointerY);
  const swipeWindRef = useRef(swipeWind);
  const gustRef = useRef(0);
  const pendingGustImpulseRef = useRef(0);
  const prevEngagedRef = useRef(isEngaged);
  const prevNudgeRef = useRef(nudgeCount);
  const syncLoopRef = useRef<(() => void) | null>(null);
  const blinkTriggerRef = useRef<(() => void) | null>(null);
  const redrawRef = useRef<(() => void) | null>(null);

  enteredRef.current = entered;
  engagedRef.current = isEngaged;
  enablePointerRef.current = enablePointerFx;
  pointerXRef.current = pointerX;
  pointerYRef.current = pointerY;
  swipeWindRef.current = swipeWind;

  useEffect(() => {
    syncLoopRef.current?.();
  }, [entered]);

  const showRig = !prefersReducedMotion && rigReady;

  useEffect(() => {
    onRigStateChange?.(showRig);
  }, [showRig, onRigStateChange]);

  useEffect(() => {
    if (!entered || prefersReducedMotion) {
      gustRef.current = 0;
      pendingGustImpulseRef.current = 0;
      prevNudgeRef.current = nudgeCount;
      return;
    }
    if (nudgeCount > prevNudgeRef.current) {
      gustRef.current = Math.min(1.25, gustRef.current * 0.45 + 0.95);
      pendingGustImpulseRef.current += 1;
      blinkTriggerRef.current?.();
      notifyFrameActivity(950);
    }
    prevNudgeRef.current = nudgeCount;
  }, [entered, nudgeCount, prefersReducedMotion]);

  useEffect(() => {
    if (!entered || prefersReducedMotion) {
      prevEngagedRef.current = isEngaged;
      return;
    }
    if (isEngaged !== prevEngagedRef.current) {
      notifyFrameActivity(950);
    }
    if (isEngaged && !prevEngagedRef.current) {
      gustRef.current = Math.min(1.0, gustRef.current + 0.42);
      pendingGustImpulseRef.current += 0.45;
    }
    prevEngagedRef.current = isEngaged;
  }, [entered, isEngaged, prefersReducedMotion]);

  useEffect(() => {
    if (!debugEnabled) return;
    redrawRef.current?.();
  }, [debugEnabled, selectedBoneId, physicsScale, testAngleDeg, showWeights, pivotOverrides]);

  useEffect(() => {
    const container = containerRef.current;
    if (prefersReducedMotion) {
      if (container) container.dataset.rigLoop = "fallback";
      setRigReady(false);
      return;
    }

    const canvas = canvasRef.current;
    if (!canvas || !container) return;

    const glOptions: WebGLContextAttributes = {
      alpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: true,
      powerPreference: "default",
    };

    let gl: WebGLRenderingContext | WebGL2RenderingContext | null = null;
    let isWebgl2 = false;
    try {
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
      container.dataset.rigLoop = "fallback";
      setRigReady(false);
      return;
    }

    const ctx = gl;
    const vs = compileShader(ctx, ctx.VERTEX_SHADER, VERTEX_SHADER_SRC);
    const fs = compileShader(ctx, ctx.FRAGMENT_SHADER, FRAGMENT_SHADER_SRC);
    const program = ctx.createProgram();
    if (!vs || !fs || !program) {
      if (vs) ctx.deleteShader(vs);
      if (fs) ctx.deleteShader(fs);
      if (program) ctx.deleteProgram(program);
      container.dataset.rigLoop = "fallback";
      setRigReady(false);
      return;
    }

    ctx.attachShader(program, vs);
    ctx.attachShader(program, fs);
    ctx.linkProgram(program);
    ctx.deleteShader(vs);
    ctx.deleteShader(fs);

    if (!ctx.getProgramParameter(program, ctx.LINK_STATUS)) {
      ctx.deleteProgram(program);
      container.dataset.rigLoop = "fallback";
      setRigReady(false);
      return;
    }

    const aUvLoc = ctx.getAttribLocation(program, "a_uv");
    const aWeightsALoc = ctx.getAttribLocation(program, "a_weightsA");
    const aWeightsBLoc = ctx.getAttribLocation(program, "a_weightsB");

    const uBoneRow0Loc = ctx.getUniformLocation(program, "u_boneRow0[0]");
    const uBoneRow1Loc = ctx.getUniformLocation(program, "u_boneRow1[0]");
    const uTimeLoc = ctx.getUniformLocation(program, "u_time");
    const uGustLoc = ctx.getUniformLocation(program, "u_gust");
    const uEngageLoc = ctx.getUniformLocation(program, "u_engage");
    const uPhysicsLoc = ctx.getUniformLocation(program, "u_physics");
    const uSpriteLoc = ctx.getUniformLocation(program, "u_sprite");
    const uBlinkTexLoc = ctx.getUniformLocation(program, "u_blinkTex");
    const uBlinkLoc = ctx.getUniformLocation(program, "u_blink");
    const uDebugWeightsLoc = ctx.getUniformLocation(program, "u_debugWeights");
    const uTexelSizeLoc = ctx.getUniformLocation(program, "u_texelSize");
    const uRimStrengthLoc = ctx.getUniformLocation(program, "u_rimStrength");

    const indices = buildGridIndices(GRID_COLS, GRID_ROWS);
    const vertexBuffer = ctx.createBuffer();
    const indexBuffer = ctx.createBuffer();
    const spriteTexture = ctx.createTexture();
    const blinkTexture = ctx.createTexture();

    if (!vertexBuffer || !indexBuffer || !spriteTexture || !blinkTexture) {
      if (vertexBuffer) ctx.deleteBuffer(vertexBuffer);
      if (indexBuffer) ctx.deleteBuffer(indexBuffer);
      if (spriteTexture) ctx.deleteTexture(spriteTexture);
      if (blinkTexture) ctx.deleteTexture(blinkTexture);
      ctx.deleteProgram(program);
      container.dataset.rigLoop = "fallback";
      setRigReady(false);
      return;
    }

    ctx.bindBuffer(ctx.ELEMENT_ARRAY_BUFFER, indexBuffer);
    ctx.bufferData(ctx.ELEMENT_ARRAY_BUFFER, indices, ctx.STATIC_DRAW);

    // Reusable skeletal & uniform buffers (strictly 0 allocations in rAF)
    const manifest = olruggioRigManifest;
    const byIdCache: Record<string, RigBoneDef> = {};
    const computedCache: Record<string, boolean> = {};
    const worldCache: Record<string, Affine2D> = {};
    const localScratch: Affine2D = [1, 0, 0, 1, 0, 0];
    const transforms: Record<string, RigBoneTransform> = {};
    for (let i = 0; i < manifest.bones.length; i++) {
      const b = manifest.bones[i];
      byIdCache[b.id] = b;
      computedCache[b.id] = false;
      worldCache[b.id] = [1, 0, 0, 1, 0, 0];
      transforms[b.id] = createIdentityTransform();
    }
    const row0Buf = new Float32Array(BONE_ORDER.length * 4);
    const row1Buf = new Float32Array(BONE_ORDER.length * 4);

    const headSpring = new DampedSpring(48, 8.8, degToRad(-7.5), degToRad(7.5));
    const hairSpring = new DampedSpring(44, 7.0, degToRad(-9.5), degToRad(9.5));
    const armLeftSpring = new DampedSpring(36, 7.8, degToRad(-6.5), degToRad(6.5));
    const armRightSpring = new DampedSpring(30, 6.4, degToRad(-8.5), degToRad(8.5));
    const cloakSpring = new DampedSpring(24, 5.4, degToRad(-8.5), degToRad(8.5));
    const blinkCtrl = new BlinkController({
      minInterval: 3.2,
      maxInterval: 5.8,
      blinkDuration: 0.14,
      doubleChance: 0.22,
    });
    blinkTriggerRef.current = () => blinkCtrl.triggerBlink();

    let disposed = false;
    let unsubscribeClock: (() => void) | null = null;
    let isRunning = false;
    let isVisible = isNearViewportOnMount(container);
    let assetsLoaded = false;
    let contextLost = false;
    let simTime = 0;
    let lastPtrActivityMs = 0;
    let prevTargetPtrX = 0;
    let prevTargetPtrY = 0;
    let smoothPtrX = 0;
    let smoothPtrY = 0;
    let prevPtrX = 0;
    let smoothEngage = 0;
    let prevHeadVel = 0;
    let blinkOpacity = 0;
    let smoothSwipeWind = 0;
    let prevSwipeWind = 0;
    let effectiveGust = 0;

    const uploadPremultipliedTexture = (
      unit: number,
      tex: WebGLTexture,
      img: HTMLImageElement,
    ) => {
      ctx.activeTexture(unit);
      ctx.bindTexture(ctx.TEXTURE_2D, tex);
      ctx.pixelStorei(ctx.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 1);
      ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_WRAP_S, ctx.CLAMP_TO_EDGE);
      ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_WRAP_T, ctx.CLAMP_TO_EDGE);
      ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_MAG_FILTER, ctx.LINEAR);
      ctx.texImage2D(ctx.TEXTURE_2D, 0, ctx.RGBA, ctx.RGBA, ctx.UNSIGNED_BYTE, img);
      if (isWebgl2) {
        ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_MIN_FILTER, ctx.LINEAR_MIPMAP_LINEAR);
        ctx.generateMipmap(ctx.TEXTURE_2D);
      } else {
        ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_MIN_FILTER, ctx.LINEAR);
      }
    };

    const resizeCanvas = () => {
      if (disposed || contextLost) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      // Size from layout clientWidth/clientHeight so mid-entrance CSS scale never downsamples (G10)
      const layoutW = container.clientWidth || width;
      const layoutH = container.clientHeight || height;
      const targetW = Math.max(1, Math.round(layoutW * dpr));
      const targetH = Math.max(1, Math.round(layoutH * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      ctx.viewport(0, 0, canvas.width, canvas.height);
    };

    const evaluatePose = (dt: number) => {
      const dbg = debugTuningRef.current;
      const phys = dbg.physicsScale;

      const targetPtrX = enablePointerRef.current ? pointerXRef.current.get() : 0;
      const targetPtrY = enablePointerRef.current ? pointerYRef.current.get() : 0;
      const ptrEase = 1 - Math.exp(-8.0 * dt);
      prevPtrX = smoothPtrX;
      smoothPtrX += (targetPtrX - smoothPtrX) * ptrEase;
      smoothPtrY += (targetPtrY - smoothPtrY) * ptrEase;
      const ptrVelX = (smoothPtrX - prevPtrX) / Math.max(dt, 0.008);

      smoothEngage += ((engagedRef.current ? 1 : 0) - smoothEngage) * (1 - Math.exp(-6.5 * dt));

      const burst = pendingGustImpulseRef.current;
      if (burst > 0) {
        pendingGustImpulseRef.current = 0;
        const strength = Math.min(1.6, burst);
        hairSpring.impulse(strength * 2.0 * phys);
        cloakSpring.impulse(-strength * 1.8 * phys);
        armRightSpring.impulse(strength * 1.5 * phys);
        armLeftSpring.impulse(-strength * 0.8 * phys);
        headSpring.impulse(-strength * 1.0 * phys);
      }

      const rawWind = swipeWindRef.current ? swipeWindRef.current.get() : 0;
      smoothSwipeWind += (rawWind - smoothSwipeWind) * (1 - Math.exp(-7.0 * dt));
      if (rawWind - prevSwipeWind > 0.28) {
        hairSpring.impulse(0.45 * phys);
        cloakSpring.impulse(-0.42 * phys);
        armRightSpring.impulse(0.32 * phys);
      }
      prevSwipeWind = rawWind;

      const gust = gustRef.current;
      if (gustRef.current > 0.001) {
        gustRef.current *= Math.exp(-2.3 * dt);
      } else {
        gustRef.current = 0;
      }
      effectiveGust = Math.min(1.6, gust + smoothSwipeWind * 0.65);

      // 0. Grounded lower robe / shoes
      const legsTr = transforms["00_legs"];
      resetBoneTransform(legsTr);
      legsTr.rotRad = (Math.sin(simTime * 0.9 - 0.35) * 0.003 + smoothPtrX * 0.003) * phys;

      // 1. Calm ~3.6s torso breathing cycle
      const breathPhase = simTime * ((Math.PI * 2) / 3.6);
      const breath = Math.sin(breathPhase) + 0.18 * Math.sin(breathPhase * 0.5 - 0.6);
      const torsoTr = transforms["01_torso"];
      resetBoneTransform(torsoTr);
      torsoTr.ty = (-0.0038 * breath - 0.0025 * smoothEngage) * phys;
      torsoTr.scaleY = 1 + 0.008 * breath * phys;
      torsoTr.scaleX = 1 - 0.0028 * breath * phys;
      torsoTr.rotRad = (smoothPtrX * 0.014 + Math.sin(simTime * 0.9) * 0.005) * phys;
      torsoTr.tx = smoothPtrX * 0.0035 * phys;

      // 2. Rigid head look-at tilt & gentle nod on engage/click
      const headTarget =
        (smoothPtrX * 0.056 - smoothPtrY * 0.022 + Math.sin(simTime * 1.05 + 0.4) * 0.011) * phys +
        effectiveGust * 0.028 * Math.sin(simTime * 5.6);
      const headAngle = headSpring.step(dt, headTarget, -ptrVelX * 0.05 * phys);
      const headTr = transforms["02_head"];
      resetBoneTransform(headTr);
      headTr.rotRad = headAngle;
      headTr.tx = smoothPtrX * 0.004 * phys;
      headTr.ty = (smoothPtrY * 0.0028 - 0.0018 * breath - 0.0024 * smoothEngage) * phys;

      // 3. Secondary hair pendulum relative to rigid head
      const headInertia = (headSpring.velocity - prevHeadVel) * 0.024;
      prevHeadVel = headSpring.velocity;
      const hairTarget =
        (Math.sin(simTime * 2.05) * 0.024 +
          Math.sin(simTime * 3.4 + 1.1) * 0.010 +
          effectiveGust * 0.072 * Math.sin(simTime * 5.8)) *
          (1 + smoothEngage * 0.25) *
          phys;
      const hairTr = transforms["03_hair"];
      resetBoneTransform(hairTr);
      hairTr.rotRad = hairSpring.step(dt, hairTarget, (-headInertia - ptrVelX * 0.12) * phys);

      // 4. Viewer-left puffed arm/sleeve
      const armLTarget =
        (Math.sin(simTime * 1.55 - 0.5) * 0.016 +
          0.010 * breath +
          effectiveGust * 0.032 * Math.sin(simTime * 4.8)) *
        phys;
      const armLTr = transforms["04_arm_l"];
      resetBoneTransform(armLTr);
      armLTr.rotRad = armLeftSpring.step(dt, armLTarget, ptrVelX * 0.05 * phys);
      armLTr.ty = -0.0015 * breath * phys;

      // 5. Viewer-right hanging sleeve & chest tassels
      const armRTarget =
        (Math.sin(simTime * 1.4 - 1.1) * 0.028 +
          Math.sin(simTime * 2.5 + 0.9) * 0.012 +
          smoothPtrX * 0.020 +
          effectiveGust * 0.070 * Math.sin(simTime * 4.9)) *
        (1 + smoothEngage * 0.26) *
        phys;
      const armRTr = transforms["05_arm_r"];
      resetBoneTransform(armRTr);
      armRTr.rotRad = armRightSpring.step(dt, armRTarget, -ptrVelX * 0.10 * phys);
      armRTr.ty = -0.0018 * breath * phys;

      // 6. Sweeping back cloak wing
      const cloakTarget =
        (Math.sin(simTime * 1.45 - 0.8) * 0.034 +
          Math.sin(simTime * 2.65 + 0.5) * 0.014 -
          smoothPtrX * 0.026 +
          effectiveGust * 0.082 * Math.sin(simTime * 4.4)) *
        (1 + smoothEngage * 0.24) *
        phys;
      const cloakTr = transforms["06_cloak"];
      resetBoneTransform(cloakTr);
      cloakTr.rotRad = cloakSpring.step(dt, cloakTarget, ptrVelX * 0.14 * phys);

      // Optional manual joint test angle from ?debug=1 panel
      if (dbg.enabled && dbg.selectedBoneId && Math.abs(dbg.testAngleDeg) > 0.01) {
        const target = transforms[dbg.selectedBoneId];
        if (target) {
          target.rotRad = degToRad(dbg.testAngleDeg);
        }
      }

      // Advance organic blink controller
      blinkOpacity = blinkCtrl.step(dt);

      // Reset memoization flags and pack aspect-corrected UV affine matrices
      for (let i = 0; i < manifest.bones.length; i++) {
        computedCache[manifest.bones[i].id] = false;
      }
      for (let i = 0; i < BONE_ORDER.length; i++) {
        const boneId = BONE_ORDER[i];
        const mat = computeWorldAffine(
          boneId,
          byIdCache,
          transforms,
          dbg,
          manifest.width,
          manifest.height,
          worldCache,
          computedCache,
          localScratch,
        );
        packPixelAffineToUvRows(mat, manifest.width, manifest.height, row0Buf, row1Buf, i);
      }
    };

    const drawFrame = () => {
      if (disposed || contextLost || !assetsLoaded) return;
      ctx.useProgram(program);
      ctx.clearColor(0, 0, 0, 0);
      ctx.clear(ctx.COLOR_BUFFER_BIT);
      ctx.disable(ctx.DEPTH_TEST);
      ctx.disable(ctx.BLEND);

      ctx.uniform4fv(uBoneRow0Loc, row0Buf);
      ctx.uniform4fv(uBoneRow1Loc, row1Buf);
      ctx.uniform1f(uTimeLoc, simTime);
      ctx.uniform1f(uGustLoc, effectiveGust);
      ctx.uniform1f(uEngageLoc, smoothEngage);
      ctx.uniform1f(uPhysicsLoc, debugTuningRef.current.physicsScale);
      ctx.uniform1i(uSpriteLoc, 0);
      ctx.uniform1i(uBlinkTexLoc, 1);
      ctx.uniform1f(uBlinkLoc, blinkOpacity);
      ctx.uniform1f(uDebugWeightsLoc, showWeightsRef.current ? 1.0 : 0.0);
      ctx.uniform2f(uTexelSizeLoc, TEXEL_SIZE_X, TEXEL_SIZE_Y);
      ctx.uniform1f(uRimStrengthLoc, 0.42 + smoothEngage * 0.28 + effectiveGust * 0.22);

      ctx.activeTexture(ctx.TEXTURE0);
      ctx.bindTexture(ctx.TEXTURE_2D, spriteTexture);
      ctx.activeTexture(ctx.TEXTURE1);
      ctx.bindTexture(ctx.TEXTURE_2D, blinkTexture);

      ctx.bindBuffer(ctx.ARRAY_BUFFER, vertexBuffer);
      ctx.bindBuffer(ctx.ELEMENT_ARRAY_BUFFER, indexBuffer);
      ctx.drawElements(ctx.TRIANGLES, indices.length, ctx.UNSIGNED_SHORT, 0);
    };

    redrawRef.current = () => {
      if (!disposed && !contextLost && assetsLoaded && !isRunning) {
        evaluatePose(0.016);
        drawFrame();
      }
    };

    const stopLoop = () => {
      if (unsubscribeClock) {
        unsubscribeClock();
        unsubscribeClock = null;
      }
      isRunning = false;
      if (!contextLost && assetsLoaded) {
        container.dataset.rigLoop = "paused";
      }
    };

    const isHighRateNeeded = () => {
      const now = performance.now();
      return (
        simTime < 1.2 ||
        effectiveGust > 0.02 ||
        gustRef.current > 0.01 ||
        pendingGustImpulseRef.current > 0 ||
        blinkOpacity > 0.01 ||
        now - lastPtrActivityMs < 950
      );
    };

    const tick = (now: number, dt: number) => {
      if (disposed || contextLost || !isVisible || document.hidden || !enteredRef.current) {
        stopLoop();
        return;
      }

      const curTargetPtrX = enablePointerRef.current ? pointerXRef.current.get() : 0;
      const curTargetPtrY = enablePointerRef.current ? pointerYRef.current.get() : 0;
      if (
        Math.abs(curTargetPtrX - prevTargetPtrX) > 0.002 ||
        Math.abs(curTargetPtrY - prevTargetPtrY) > 0.002
      ) {
        prevTargetPtrX = curTargetPtrX;
        prevTargetPtrY = curTargetPtrY;
        lastPtrActivityMs = now;
        notifyFrameActivity(950);
      }

      simTime += dt;
      evaluatePose(dt);
      drawFrame();
    };

    const startLoop = () => {
      if (
        disposed ||
        contextLost ||
        !assetsLoaded ||
        isRunning ||
        !isVisible ||
        document.hidden ||
        !enteredRef.current
      ) {
        return;
      }
      isRunning = true;
      container.dataset.rigLoop = "running";
      unsubscribeClock = subscribeFrameClock({
        isActive: isHighRateNeeded,
        onTick: tick,
      });
    };

    syncLoopRef.current = () => {
      if (enteredRef.current) startLoop();
      else stopLoop();
    };

    const handleVisibilityChange = () => {
      if (document.hidden) stopLoop();
      else startLoop();
    };

    const handleResize = () => {
      resizeCanvas();
      if (assetsLoaded && !isRunning) drawFrame();
    };

    const handleContextLost = (event: Event) => {
      event.preventDefault();
      contextLost = true;
      stopLoop();
      container.dataset.rigLoop = "fallback";
      setRigReady(false);
    };

    const handleContextRestored = () => {
      contextLost = false;
      setContextEpoch((prev) => prev + 1);
    };

    canvas.addEventListener("webglcontextlost", handleContextLost);
    canvas.addEventListener("webglcontextrestored", handleContextRestored);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("resize", handleResize);

    let io: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== "undefined") {
      io = new IntersectionObserver(
        (entries) => {
          const latest = entries[entries.length - 1];
          isVisible = latest ? latest.isIntersecting : true;
          if (isVisible) startLoop();
          else stopLoop();
        },
        { threshold: 0.02 },
      );
      io.observe(container);
    }

    let roRafId = 0;
    const scheduleResize = () => {
      if (roRafId !== 0) return;
      roRafId = window.requestAnimationFrame(() => {
        roRafId = 0;
        handleResize();
      });
    };

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(scheduleResize);
      ro.observe(container);
    }

    const loadAllAssets = async () => {
      try {
        const [spriteImg, blinkImg, bonesAImg, bonesBImg] = await Promise.all([
          loadRigImage(fallbackSrc),
          loadRigImage(olruggioEyesClosed),
          loadRigImage(olruggioSkinBonesA),
          loadRigImage(olruggioSkinBonesB),
        ]);
        if (disposed || contextLost) return;

        const verts = buildSkinnedVertexBuffer(bonesAImg, bonesBImg, GRID_COLS, GRID_ROWS);
        ctx.bindBuffer(ctx.ARRAY_BUFFER, vertexBuffer);
        ctx.bufferData(ctx.ARRAY_BUFFER, verts, ctx.STATIC_DRAW);

        const strideBytes = 8 * 4;
        if (aUvLoc >= 0) {
          ctx.enableVertexAttribArray(aUvLoc);
          ctx.vertexAttribPointer(aUvLoc, 2, ctx.FLOAT, false, strideBytes, 0);
        }
        if (aWeightsALoc >= 0) {
          ctx.enableVertexAttribArray(aWeightsALoc);
          ctx.vertexAttribPointer(aWeightsALoc, 3, ctx.FLOAT, false, strideBytes, 2 * 4);
        }
        if (aWeightsBLoc >= 0) {
          ctx.enableVertexAttribArray(aWeightsBLoc);
          ctx.vertexAttribPointer(aWeightsBLoc, 3, ctx.FLOAT, false, strideBytes, 5 * 4);
        }

        uploadPremultipliedTexture(ctx.TEXTURE0, spriteTexture, spriteImg);
        uploadPremultipliedTexture(ctx.TEXTURE1, blinkTexture, blinkImg);

        assetsLoaded = true;
        container.dataset.rigLoop = "paused";
        resizeCanvas();
        evaluatePose(0.016);
        drawFrame();
        setRigReady(true);
        startLoop();
      } catch {
        if (!disposed) {
          container.dataset.rigLoop = "fallback";
          setRigReady(false);
        }
      }
    };

    void loadAllAssets();

    return () => {
      disposed = true;
      syncLoopRef.current = null;
      blinkTriggerRef.current = null;
      redrawRef.current = null;
      stopLoop();
      canvas.removeEventListener("webglcontextlost", handleContextLost);
      canvas.removeEventListener("webglcontextrestored", handleContextRestored);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("resize", handleResize);
      if (roRafId !== 0) window.cancelAnimationFrame(roRafId);
      io?.disconnect();
      ro?.disconnect();
      if (!contextLost) {
        ctx.deleteBuffer(vertexBuffer);
        ctx.deleteBuffer(indexBuffer);
        ctx.deleteTexture(spriteTexture);
        ctx.deleteTexture(blinkTexture);
        ctx.deleteProgram(program);
      }
    };
  }, [fallbackSrc, width, height, prefersReducedMotion, contextEpoch]);

  const activeBone = olruggioRigManifest.bones.find((b) => b.id === selectedBoneId);
  const currentPivot =
    pivotOverrides[selectedBoneId] ??
    (activeBone
      ? { pivotX: activeBone.pivotX, pivotY: activeBone.pivotY }
      : { pivotX: 0.5, pivotY: 0.5 });

  const handleExportRigJson = useCallback(() => {
    const exported = {
      ...olruggioRigManifest,
      bones: olruggioRigManifest.bones.map((bone) => {
        const ov = pivotOverrides[bone.id];
        return ov
          ? {
              ...bone,
              pivotX: Number(ov.pivotX.toFixed(4)),
              pivotY: Number(ov.pivotY.toFixed(4)),
            }
          : bone;
      }),
    };
    const json = JSON.stringify(exported, null, 2);
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(json).catch(() => {});
    }
    try {
      const blob = new Blob([json], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "olruggio-rig.json";
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      // ignore download error in non-browser test environments
    }
  }, [pivotOverrides]);

  return (
    <div
      ref={containerRef}
      data-rig-active={showRig ? "true" : "false"}
      data-rig-mode="webgl-lbs"
      className={`relative h-full w-full ${className}`}
    >
      {/* Crisp LCP baseline, alt provider & automatic reduced-motion / JSDOM fallback */}
      <img
        src={fallbackSrc}
        alt={alt}
        width={width}
        height={height}
        fetchPriority="high"
        draggable={false}
        decoding="async"
        className={`character-mask-fade block h-full w-full object-contain ${
          showRig ? "opacity-0" : "opacity-100"
        }`}
      />

      {!prefersReducedMotion ? (
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 block h-full w-full ${
            showRig ? "opacity-100" : "opacity-0"
          }`}
        />
      ) : null}

      {/* Conditional ?debug=1 Rig Inspector (rendered in portal, never inside parent <button>) */}
      {debugEnabled && typeof document !== "undefined"
        ? createPortal(
            <aside
              data-testid="rig-debug-panel"
              aria-label="Отладка рига Оругио"
              className="fixed right-3 bottom-3 z-50 flex w-64 flex-col gap-2.5 rounded-2xl border border-[#C084FC]/30 bg-[#0C0716]/94 p-3 text-xs text-[#F4F0FA] shadow-2xl backdrop-blur-md"
            >
              <div className="flex items-center justify-between">
                <span className="font-mono-meta font-semibold text-[#C084FC]">
                  lbs debug (?debug=1)
                </span>
                <button
                  type="button"
                  onClick={() => {
                    blinkTriggerRef.current?.();
                    redrawRef.current?.();
                  }}
                  className="cursor-pointer rounded-md border border-[#C084FC]/25 bg-[#8B5CF6]/18 px-2 py-0.5 text-[11px] hover:bg-[#8B5CF6]/30"
                >
                  Blink
                </button>
              </div>

              <label className="flex flex-col gap-1">
                <span className="text-[11px] text-[#B2A7C8]">Кость</span>
                <select
                  value={selectedBoneId}
                  onChange={(e) => {
                    setSelectedBoneId(e.target.value);
                    setTestAngleDeg(0);
                  }}
                  className="rounded-lg border border-[#C084FC]/20 bg-[#120C20] px-2 py-1 text-xs text-[#F4F0FA]"
                >
                  {olruggioRigManifest.bones.map((bone) => (
                    <option key={bone.id} value={bone.id}>
                      {bone.label} ({bone.id})
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-0.5">
                <span className="font-mono-meta text-[11px] text-[#B2A7C8]">
                  pivotX: {currentPivot.pivotX.toFixed(3)}
                </span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.005}
                  value={currentPivot.pivotX}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    setPivotOverrides((prev) => ({
                      ...prev,
                      [selectedBoneId]: { pivotX: val, pivotY: currentPivot.pivotY },
                    }));
                  }}
                />
              </label>

              <label className="flex flex-col gap-0.5">
                <span className="font-mono-meta text-[11px] text-[#B2A7C8]">
                  pivotY: {currentPivot.pivotY.toFixed(3)}
                </span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.005}
                  value={currentPivot.pivotY}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    setPivotOverrides((prev) => ({
                      ...prev,
                      [selectedBoneId]: { pivotX: currentPivot.pivotX, pivotY: val },
                    }));
                  }}
                />
              </label>

              <label className="flex flex-col gap-0.5">
                <span className="font-mono-meta text-[11px] text-[#B2A7C8]">
                  Физика: {physicsScale.toFixed(2)}x
                </span>
                <input
                  type="range"
                  min={0}
                  max={2}
                  step={0.05}
                  value={physicsScale}
                  onChange={(e) => setPhysicsScale(Number(e.target.value))}
                />
              </label>

              <label className="flex flex-col gap-0.5">
                <span className="font-mono-meta text-[11px] text-[#B2A7C8]">
                  Тест угла: {testAngleDeg.toFixed(0)}°
                </span>
                <input
                  type="range"
                  min={-12}
                  max={12}
                  step={1}
                  value={testAngleDeg}
                  onChange={(e) => setTestAngleDeg(Number(e.target.value))}
                />
              </label>

              <label className="flex cursor-pointer items-center gap-2 text-[11px] text-[#D0C8E1]">
                <input
                  type="checkbox"
                  checked={showWeights}
                  onChange={(e) => setShowWeights(e.target.checked)}
                />
                <span>Веса костей</span>
              </label>

              <button
                type="button"
                onClick={handleExportRigJson}
                className="cursor-pointer rounded-lg border border-[#C084FC]/32 bg-[#8B5CF6]/24 px-2.5 py-1.5 text-[11px] font-medium hover:bg-[#8B5CF6]/36"
              >
                Export rig.json
              </button>
            </aside>,
            document.body,
          )
        : null}
    </div>
  );
}
