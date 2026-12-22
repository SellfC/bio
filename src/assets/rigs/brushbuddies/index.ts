import whiteTail from "./01_white_tail.webp";
import blackTail from "./02_black_tail.webp";
import whiteBody from "./03_white_body.webp";
import blackBody from "./04_black_body.webp";
import whiteEyesBlink from "./05a_white_eyes_blink.webp";
import blackEyesBlink from "./05b_black_eyes_blink.webp";
import manifestJson from "./rig.json";
import type { RigManifest } from "../../../lib/rigEngine";

export const brushbuddiesRigManifest = manifestJson as RigManifest;

export const brushbuddiesRigLayers: Record<string, string> = {
  "01_white_tail": whiteTail,
  "02_black_tail": blackTail,
  "03_white_body": whiteBody,
  "04_black_body": blackBody,
  "05a_white_eyes_blink": whiteEyesBlink,
  "05b_black_eyes_blink": blackEyesBlink,
};
