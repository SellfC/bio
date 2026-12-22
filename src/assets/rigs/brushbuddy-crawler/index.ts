import tailLayer from "./01_tail.webp";
import pawsALayer from "./04_paws_a.webp";
import bodyBackLayer from "./02_body_back.webp";
import bodyFrontLayer from "./03_body_front_head.webp";
import pawsBLayer from "./05_paws_b.webp";
import eyesBlinkLayer from "./06_eyes_blink.webp";
import manifestJson from "./rig.json";
import type { RigManifest } from "../../../lib/rigEngine";

export const crawlerBrushbuddyRigManifest = manifestJson as RigManifest;

export const crawlerBrushbuddyRigLayers: Record<string, string> = {
  "01_tail": tailLayer,
  "04_paws_a": pawsALayer,
  "02_body_back": bodyBackLayer,
  "03_body_front_head": bodyFrontLayer,
  "05_paws_b": pawsBLayer,
  "06_eyes_blink": eyesBlinkLayer,
};
