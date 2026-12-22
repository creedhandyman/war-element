/** The clock behind flow-hold.ts: true once the Flow Change menu may open. */
import { useEffect, useRef, useState } from "react";
import type { GameState } from "../engine";
import { LANDING_MS, flowHoldMs, flowPromptKey } from "./flow-hold";
import { effectsBacklogMs } from "./vfx/use-spell-impacts";

/** `covered`: a flash, an announcement or a lit target is on screen. The wait
 *  starts when it clears, because until then nobody could see the board. Call
 *  it after `useSpellImpacts`, so the step's effects are already on their clock. */
export function useFlowReady(game: GameState, covered: boolean): boolean {
  const key = flowPromptKey(game);
  const prev = useRef(game);
  const hold = useRef<{ key: string; ms: number } | null>(null);
  const [ready, setReady] = useState<string | null>(null);

  useEffect(() => {
    const before = prev.current;
    prev.current = game;
    // Read once, off the step that opened it: a later re-sync of the same
    // state must not restart the wait.
    if (!key) hold.current = null;
    else if (hold.current?.key !== key) hold.current = { key, ms: flowHoldMs(before, game) };
  }, [game, key]);

  useEffect(() => {
    if (!key) { setReady(null); return; }
    if (covered) return;
    let t = 0;
    const open = () => {
      // The game is stopped on this prompt, so nothing new is fired and what
      // is still playing always runs out.
      const left = effectsBacklogMs();
      if (left > 0) t = window.setTimeout(open, left);
      else setReady(key);
    };
    t = window.setTimeout(open, hold.current?.ms ?? LANDING_MS);
    return () => window.clearTimeout(t);
  }, [key, covered]);

  return key !== null && ready === key;
}
