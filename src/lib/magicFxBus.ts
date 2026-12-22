export type MagicBurstPalette = "amethyst" | "lantern" | "mixed";

export interface MagicBurstEvent {
  x: number;
  y: number;
  palette?: MagicBurstPalette;
  count?: number;
  /** Spawn an expanding Witch Hat Atelier glyph ring (defaults to true when count >= 6). */
  ring?: boolean;
}

type BurstListener = (event: MagicBurstEvent) => void;

const listeners = new Set<BurstListener>();

/**
 * Lightweight pub/sub bus for interactive particle bursts (zero React re-renders).
 */
export function emitMagicBurst(event: MagicBurstEvent): void {
  if (listeners.size === 0) return;
  for (const listener of listeners) {
    listener(event);
  }
}

export function subscribeMagicBurst(listener: BurstListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function emitBurstFromElement(
  el: Element | null,
  palette: MagicBurstPalette = "mixed",
  count = 12,
): void {
  if (!el) return;
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 && rect.height <= 0) return;
  emitMagicBurst({
    x: rect.left + rect.width * 0.5,
    y: rect.top + rect.height * 0.5,
    palette,
    count,
  });
}
