import tailLayer from "./01_tail.webp";
import bodyLayer from "./02_body.webp";
import headLayer from "./03_head.webp";
import eyesAwakeLayer from "./04_eyes_awake.webp";
import manifestJson from "./rig.json";
import type { RigManifest } from "../../../lib/rigEngine";

export const curledBrushbuddyRigManifest = manifestJson as RigManifest;

export const curledBrushbuddyRigLayers: Record<string, string> = {
  "01_tail": tailLayer,
  "02_body": bodyLayer,
  "03_head": headLayer,
  "04_eyes_awake": eyesAwakeLayer,
};
