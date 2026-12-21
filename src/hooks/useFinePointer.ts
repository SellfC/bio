import { useMediaQuery } from "./useMediaQuery";

const FINE_POINTER_QUERY = "(hover: hover) and (pointer: fine)";

/**
 * Returns true only when the primary input supports true hover with a fine pointer.
 * Keeps cursor spotlight and mouse parallax strictly off touch devices.
 */
export function useFinePointer(): boolean {
  return useMediaQuery(FINE_POINTER_QUERY);
}
