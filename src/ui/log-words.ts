// THE BATTLE LOG IN THE PLAYER'S WORDS.
//
// The engine writes its log by seat — "Dart Frog (P1) waits.", "P2 passes.",
// "— Round 7: summon P1 +6 / P2 +4, magic +2. —" — which is right for a replay,
// for hot seat and for the tests, and is a code to decode for a player who only
// ever sits in one seat. This rewrites a line for DISPLAY: you and the enemy,
// Gold for "summon". The engine's text is untouched; only the panel reads this.
//
// Two seats and a known viewer only. Hot seat (both seats at one screen) and
// four-seat Domination keep the seat names, because "you" would name the wrong
// player there.
import type { PlayerId } from "../engine";

export function friendlyLine(text: string, me: PlayerId | null, seats: readonly PlayerId[]): string {
  if (!me || seats.length !== 2) return text;
  const foe = seats.find((p) => p !== me)!;
  let t = text;
  // The round's income line.
  t = t.replace(
    new RegExp(`^— Round (\\d+): summon (?:${me} \\+(\\d+) / ${foe} \\+(\\d+)|${foe} \\+(\\d+) / ${me} \\+(\\d+)), magic \\+(\\d+)\\. —$`),
    (_m, r, a, b, c, d, mg) => `— Round ${r}: Gold you +${a ?? d}, enemy +${b ?? c} · Magic +${mg} —`,
  );
  // Whole-seat sentences at the start of a line.
  t = t.replace(new RegExp(`^${me} passes\\.`), "You pass.")
    .replace(new RegExp(`^${foe} passes\\.`), "The enemy passes.")
    .replace(new RegExp(`^${me} casts `), "You cast ")
    .replace(new RegExp(`^${foe} casts `), "The enemy casts ")
    .replace(new RegExp(`^${me} WINS by `), "You win by ")
    .replace(new RegExp(`^${foe} WINS by `), "The enemy wins by ");
  // Seat tags and possessives anywhere in the line.
  t = t.split(`(${me})`).join("(you)").split(`(${foe})`).join("(enemy)")
    .split(`${me}'s `).join("your ").split(`${foe}'s `).join("the enemy's ");
  return t;
}
