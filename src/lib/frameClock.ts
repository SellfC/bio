export interface FrameClockListener {
  /** Return true while the subscriber needs 60fps high-rate ticks (active burst, swipe, hover ramp). */
  isActive?: () => boolean;
  /** Called on the shared VSync tick. `dt` is clamped to [0.001, 0.08] seconds. */
  onTick: (now: number, dt: number, isHighRate: boolean) => void;
}

interface SubscriberEntry {
  listener: FrameClockListener;
  lastTickMs: number;
}

// 12.5ms absorbs ±3ms 60Hz VSync jitter without dropping active 60fps frames while capping 120Hz+ displays.
const MIN_ACTIVE_MS = 12.5;
// Phase-locked ~30fps smooth idle (every 2nd 60Hz VSync; 28.0ms avoids jitter hitches down to 20fps
// while keeping every active rig & equalizer committed on the exact same VSync so Viz/DWM sleep alternate frames).
const MIN_IDLE_MS = 28.0;

const subscribers = new Set<SubscriberEntry>();
let rafId = 0;
let lastFlushMs = 0;
let activeUntilMs = 0;
let visibilityBound = false;

function cancelLoop() {
  if (rafId !== 0) {
    window.cancelAnimationFrame(rafId);
    rafId = 0;
  }
}

function anySubscriberActive(): boolean {
  for (const entry of subscribers) {
    if (entry.listener.isActive?.()) return true;
  }
  return false;
}

function handleVisibilityChange() {
  if (typeof document === "undefined") return;
  if (document.hidden) {
    cancelLoop();
    lastFlushMs = 0;
    for (const entry of subscribers) {
      entry.lastTickMs = 0;
    }
  } else if (subscribers.size > 0) {
    ensureLoop();
  }
}

function bindVisibility() {
  if (visibilityBound || typeof document === "undefined") return;
  visibilityBound = true;
  document.addEventListener("visibilitychange", handleVisibilityChange);
}

function unbindVisibilityIfIdle() {
  if (!visibilityBound || subscribers.size > 0 || typeof document === "undefined") return;
  visibilityBound = false;
  document.removeEventListener("visibilitychange", handleVisibilityChange);
}

function pump(now: number) {
  rafId = 0;
  if (subscribers.size === 0 || (typeof document !== "undefined" && document.hidden)) {
    lastFlushMs = 0;
    return;
  }

  const isHighRate = now < activeUntilMs || anySubscriberActive();
  const minInterval = isHighRate ? MIN_ACTIVE_MS : MIN_IDLE_MS;

  if (lastFlushMs !== 0 && now - lastFlushMs < minInterval) {
    rafId = window.requestAnimationFrame(pump);
    return;
  }

  lastFlushMs = now;
  // Snapshot allows subscribers to safely unsubscribe inside onTick.
  const batch = Array.from(subscribers);
  for (let i = 0; i < batch.length; i++) {
    const entry = batch[i];
    if (!subscribers.has(entry)) continue;
    const prev = entry.lastTickMs;
    const dt =
      prev === 0
        ? isHighRate
          ? 0.016
          : 0.033
        : Math.min(0.08, Math.max(0.001, (now - prev) / 1000));
    entry.lastTickMs = now;
    entry.listener.onTick(now, dt, isHighRate);
  }

  if (subscribers.size > 0 && !(typeof document !== "undefined" && document.hidden)) {
    rafId = window.requestAnimationFrame(pump);
  }
}

function ensureLoop() {
  if (
    rafId !== 0 ||
    subscribers.size === 0 ||
    typeof window === "undefined" ||
    typeof window.requestAnimationFrame !== "function" ||
    (typeof document !== "undefined" && document.hidden)
  ) {
    return;
  }
  rafId = window.requestAnimationFrame(pump);
}

/**
 * Wake the shared clock into 60fps high-rate mode for `durationMs` (pointermove, tap, scroll, burst).
 */
export function notifyFrameActivity(durationMs = 950): void {
  const now = typeof performance !== "undefined" ? performance.now() : Date.now();
  const target = now + Math.max(0, durationMs);
  if (target > activeUntilMs) {
    activeUntilMs = target;
  }
}

/**
 * Subscribe to the single phase-locked requestAnimationFrame driver.
 * All active canvases/rigs tick on the exact same VSync (~30fps smooth idle, 60fps active).
 */
export function subscribeFrameClock(listener: FrameClockListener): () => void {
  const entry: SubscriberEntry = {
    listener,
    lastTickMs: 0,
  };
  subscribers.add(entry);
  bindVisibility();
  ensureLoop();

  return () => {
    if (!subscribers.delete(entry)) return;
    if (subscribers.size === 0) {
      cancelLoop();
      lastFlushMs = 0;
      activeUntilMs = 0;
      unbindVisibilityIfIdle();
    }
  };
}

/** Reset global clock state between tests when needed. */
export function resetFrameClockForTests(): void {
  cancelLoop();
  subscribers.clear();
  lastFlushMs = 0;
  activeUntilMs = 0;
  unbindVisibilityIfIdle();
}
