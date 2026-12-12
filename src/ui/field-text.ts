// What a live Field does, in plain words. Lives apart from Board.tsx so the
// first-time tips (ui/moments.ts) can quote the same sentence the field's own
// label carries, rather than retyping it.
import type { FieldBuff, FieldState } from "../engine";

/** Plain-language summary of a live Field's numeric bonuses. Used for terrain,
 *  whose printed spell text describes a stronger thing than it is running. */
export const BUFF_LABEL: [keyof FieldBuff, (n: number) => string][] = [
  ["regen", (n) => `heal ${n} HP each round`],
  ["shield", (n) => `+${n} shield`],
  ["sp", (n) => `+${n} SP`],
  ["dmgBonus", (n) => `+${n} DMG`],
  ["block", (n) => `BLOCK ${n}`],
  ["reflect", (n) => `REFLECT ${n}`],
  ["specialDiscount", (n) => `Specials cost ${n} less`],
  ["electrify", (n) => `+${n} Electrify DMG`],
  ["drainBonus", (n) => `+${n} DRAIN`],
  ["push", (n) => `+${n} knockback`],
];

export function describeFieldBuff(f: FieldState): string {
  const parts = BUFF_LABEL
    .filter(([k]) => typeof f[k] === "number" && (f[k] as number) > 0)
    .map(([k, label]) => label(f[k] as number));
  return parts.length ? `${parts.join(", ")} for its own element.` : "No standing bonus.";
}
