import bodyLayer from "./01_body.webp";
import tailLayer from "./02_tail.webp";
import eyesBlinkLayer from "./03_eyes_blink.webp";
import manifestJson from "./rig.json";
import type { RigManifest } from "../../../lib/rigEngine";

export const followerBrushbuddyRigManifest = manifestJson as RigManifest;

export const followerBrushbuddyRigLayers: Record<string, string> = {
  "01_body": bodyLayer,
  "02_tail": tailLayer,
  "03_eyes_blink": eyesBlinkLayer,
};
