import { useEffect, useState, type RefObject } from "react";

/** The longest a flash waits for its picture before it starts anyway. */
export const FLASH_WAIT_MS = 200;

/** A FULL-SCREEN FLASH STARTS WHEN IT CAN BE DRAWN.
 *
 *  The cast flash and the summon announcement fade in over 180 ms, and building
 *  their first frame (the ring's glows, the art's decode) could take longer than
 *  that on a phone. The fade's clock ran meanwhile, so the screen froze and then
 *  cut straight to its darkest frame, round a black hole where the art was still
 *  decoding (recorded 2026-12-24: 0.38 s, then black in one frame).
 *
 *  So a flash mounts PAUSED, at an opacity nobody can see but the browser still
 *  draws, waits for its pictures and for two frames to go by, and only then runs.
 *  Returns how long it was held once it may start, or null while it waits. */
export function useFlashReady(root: RefObject<HTMLElement | null>): number | null {
  const [held, setHeld] = useState<number | null>(null);
  useEffect(() => {
    const t0 = performance.now();
    let raf = 0, done = false;
    const go = () => {
      if (done) return;
      done = true;
      raf = requestAnimationFrame(() => {
        raf = requestAnimationFrame(() => setHeld(Math.round(performance.now() - t0)));
      });
    };
    const pictures = [...(root.current?.querySelectorAll("img") ?? [])];
    // A picture that fails to load is the flash's own fallback to handle.
    void Promise.allSettled(pictures.map((p) => p.decode())).then(go);
    const cap = setTimeout(go, FLASH_WAIT_MS);
    return () => { done = true; clearTimeout(cap); cancelAnimationFrame(raf); };
  }, [root]);
  return held;
}
