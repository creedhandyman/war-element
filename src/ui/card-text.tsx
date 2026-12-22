/** Card rules, in English.
 *
 *  Everything here turns a card DEFINITION into readable text, and nothing here
 *  knows a match exists — no GameState, no CardInstance, no live values. That
 *  is the whole reason it is its own module: it is the half of the old
 *  CardDetail that both the in-match inspector and the collection browser need,
 *  and keeping it def-only is what lets one component serve both.
 *
 *  describePassives is the bulk of it and is covered by a whole-pool test
 *  (engine/__tests__/card-text.test.ts) that asserts every ability field the
 *  data can carry produces a line. Adding a passive without adding its sentence
 *  here fails that test rather than shipping a blank card panel.
 */
import { ELEMENT_BEATS, beatenBy } from "../engine/matchups";
import type { ReactNode } from "react";
import type { CardDef, CardInstance, StatusKind } from "../engine";
import { BLINDING_STAR_MISS_PCT, ELEMENT_AURA, MISTY_FOG_MISS_PCT, SP_SLOW_MAX, WEAKEN_MAX_STACKS, WEAKEN_PCT_PER_STACK, getDef, hasArcDischarge } from "../engine";
import { BOLT_VS_STATUS_DMG, DUSK_DEATH_HIT_TEXT } from "../engine/auras";
import { RANGED_REACH, holdsTheLine } from "../engine/rules";
import { KEYWORD_STYLE, STATUS_STYLE } from "./shared";

// Colour lookup for keyword/status terms so they render as chips in card text.
const CHIP_COLOR: Record<string, string> = (() => {
  const m: Record<string, string> = {};
  for (const [k, v] of Object.entries(STATUS_STYLE)) m[k] = v.color;
  for (const [k, v] of Object.entries(KEYWORD_STYLE)) m[k] = v.color;
  return m;
})();
// Trigger phrases rendered as small labels (longest first so they win the match).
const TAGS = [
  "On Hit by Melee", "On Opp Summon", "Start of Round", "End of Round",
  "On Summon", "On Attack", "On Death", "On Kill", "On Hit", "On CRIT", "On Low HP", "Passive", "Talent", "Aura",
];

/** Wrap keyword/status terms as colour chips and trigger phrases as tag labels
 *  inside a card's text — the "scannable" text box from the redesign. */
export function chipify(text: string): ReactNode[] {
  const terms = [...TAGS, ...Object.keys(CHIP_COLOR)];
  const re = new RegExp(`\\b(${terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})\\b`, "gi");
  const out: ReactNode[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const term = m[0];
    const chip = CHIP_COLOR[term.toUpperCase()];
    if (chip) out.push(<span key={i++} className="txt-chip" style={{ color: chip, borderColor: chip }}>{term}</span>);
    else out.push(<span key={i++} className="txt-tag">{term}</span>);
    last = m.index + term.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** The self-status an on-summon WITH an attack ends on, which the handler text
 *  never said: Frostveil's Icy Mist read as a 3 DMG opener and nothing else,
 *  its STEALTH and the extra round per kill both missing (owner, 2026-10-04).
 *  The pure-cloak branch inside `describeOnSummon` already says it itself. */
function withSelfCloak(
  os: { handler?: string; selfStatus?: string; selfStatusDuration?: number; extendSelfStatusOnKill?: number },
  text: string,
): string {
  if (!os.handler || !os.selfStatus || !text) return text;
  const dur = os.selfStatusDuration ? ` for ${rounds(os.selfStatusDuration)}` : "";
  const ext = os.extendSelfStatusOnKill
    ? `, +${os.extendSelfStatusOnKill} round for each kill while it lasts`
    : "";
  return `${text.replace(/\.$/, "")}, then gains ${os.selfStatus}${dur}${ext}.`;
}

/** Spell out an on-summon passive from its handler + params, instead of the old
 *  catch-all "fires an effect". Mirrors how the effect actually resolves. */
function describeOnSummon(os: {
  castsOwnSpecial?: true;
  handler?: string;
  params?: Record<string, number | string>;
  targetSide?: string;
  selfStatus?: string;
  selfStatusDuration?: number;
  extendSelfStatusOnKill?: number;
}, vsTarget?: { tribe?: string; maxHpFrom?: number }, element = "same-element"): string {
  const p = os.params ?? {};
  const n = (k: string) => Number(p[k] ?? 0);
  // Its own Special, free, on arrival. Named rather than re-described: the
  // Special's own text is printed on the card directly below this line, so
  // spelling the effect out twice would be the same words in two places — and
  // the second copy would be the one that went stale.
  if (os.castsOwnSpecial) return "Casts its Special for free the moment it lands.";
  // SEEK — describe the FILTER, because the filter is the card. "Search your
  // deck" says nothing; "call up a Skeleton costing 3 or less" is the reason
  // the card is in the deck at all.
  if (os.handler === "seek") {
    // "a Avian" and "a ARC" both shipped on real cards before this: the article
    // was hardcoded and the tribe branch had no head noun. Six of the eight
    // Seek cards printed broken English off one missing helper.
    const art = (w: string) => (/^[AEIOU]/i.test(w) ? "an" : "a");
    const noun = p.tribe !== undefined ? String(p.tribe)
      : p.cardClass !== undefined ? String(p.cardClass)
      : p.element !== undefined ? String(p.element)
      : "";
    const what = noun ? `${art(noun)} ${noun} card` : "a card";
    const band = [
      p.minCost !== undefined ? `costing ${n("minCost")} or more` : "",
      p.maxCost !== undefined ? `costing ${n("maxCost")} or less` : "",
    ].filter(Boolean).join(" and ");
    const cut = n("discount") > 0 ? ` It costs ${n("discount")} less to summon.` : "";
    return `On summon: call up ${what}${band ? ` ${band}` : ""} from your deck to your hand.${cut}`;
  }
  // A pure self-status on-summon (Frostveil's Icy Mist — no target handler).
  if (!os.handler && os.selfStatus) {
    const dur = os.selfStatusDuration ? ` for ${rounds(os.selfStatusDuration)}` : "";
    const ext = os.extendSelfStatusOnKill ? ` (+${os.extendSelfStatusOnKill} round per kill while cloaked)` : "";
    return `On summon: gain ${os.selfStatus}${dur}${ext}.`;
  }
  const scope = () => {
    // Dragon's Bane ambush (Drakonbane): the nearest bane-worthy foe ANYWHERE
    // on the board — no range limit, mirroring DAWN's Awakening.
    if (Number(p.onlyVsTarget ?? 0) > 0 && vsTarget) {
      const who = [
        vsTarget.tribe ? `${vsTarget.tribe}` : "",
        vsTarget.maxHpFrom != null ? `a foe with ${vsTarget.maxHpFrom}+ max HP` : "",
      ].filter(Boolean).join(" or ");
      return `the nearest ${who} on the board`;
    }
    if (os.targetSide === "ally") return "nearby allies";
    // Wildfire is a zone on the enemy back line, not a volley at whatever is
    // reachable — "all enemies in range" was simply wrong for it.
    if (p.enemyHomeRow != null) return "every opponent in their Home row";
    if (p.spread != null) return "enemies in the area ahead";
    const t = Number(p.targets ?? 1);
    // Board-wide, nearest first (Sticks' Boon Striker): the count is the promise.
    if (p.reachNearest != null) {
      // `skipStatus` (Krakler): passes over a card that already carries it.
      const not = typeof p.skipStatus === "string" ? ` not already ${String(p.skipStatus).toLowerCase() === "freeze" ? "FROZEN" : p.skipStatus}` : "";
      return t === 1 ? `the nearest enemy${not}` : `the ${t} nearest enemies${not}`;
    }
    // A LINE sourced from the board rather than from the card's reach.
    const count = t >= 99 ? "every enemy" : t === 1 ? "one enemy" : `up to ${t} enemies`;
    if (p.sameColumn != null) return `${count} in its column`;
    if (p.rowAhead != null) return `${count} in the row ahead`;
    // Everything else aims with the card's own reach from the square it lands on.
    // This used to print a bare count, "8 enemies", on cards that hit nothing of
    // the kind: a MELEE card lands on its Home row and reaches the one square in
    // front of it, so Piranha's "deal 2×1 DMG to 8 enemies" almost never touched
    // anyone. "In range" is what the engine does, so it is what the card says.
    if (t >= 99) return "all enemies in range";
    if (t === 1) return "one enemy in range";
    return `up to ${t} enemies in range`;
  };
  // Every status this on-summon applies — the primary (statusKind, may carry a
  // DoT power) plus the secondary (debuffStatus, e.g. Krakler's FREEZE).
  const statusParts = () => {
    const parts: string[] = [];
    if (p.statusKind)
      parts.push(`${p.statusKind}${n("statusPower") ? ` ${n("statusPower")}` : ""}${p.statusDuration ? ` for ${rounds(n("statusDuration"))}` : ""}`);
    if (p.debuffStatus)
      parts.push(`${p.debuffStatus}${p.debuffStatusRounds ? ` for ${rounds(n("debuffStatusRounds"))}` : ""}`);
    return parts;
  };
  switch (os.handler) {
    case "barrage":
    case "strike": {
      const dmg = n("dmg");
      const hits = n("hits");
      const push = n("push") ? ` and push them back ${n("push")}` : "";
      const crit = n("crit") ? " (can crit)" : "";
      const sap = n("nextAtkDebuff") ? ` and sap their next attack by ${n("nextAtkDebuff")}` : "";
      const st = statusParts();
      // A no-damage grasp (Krakler, Electricel) reads as a pure status apply.
      if (dmg <= 0 && st.length)
        return `On summon: apply ${st.join(" + ")} to ${scope()}${push}.`;
      const dmgStr = hits > 1 ? `${hits}×${dmg}` : `${dmg}`;
      return `On summon: deal ${dmgStr} DMG to ${scope()}${st.length ? ` and apply ${st.join(" + ")}` : ""}${sap}${push}${crit}.`;
    }
    case "overload":
      return "On summon: fires its Special — already-PARALYZED opponents are held 1 round longer, everyone else is marked ELECTRIFIED.";
    case "statusNova": {
      // A nova with NO statusKind is legal and is a PURE displacement — nova
      // runs `applyDebuffRiders`, which owns `push`, and `maybeStatus` no-ops
      // without a kind (Firefighter's Hose Down). This branch assumed a status
      // was always there and rendered the words "apply undefined to all enemies
      // in range" onto the card face the moment one was not.
      const nPush = n("push");
      const nSt = statusParts();
      const shove = nPush ? `push ${scope()} back ${nPush}` : "";
      const apply = nSt.length ? `apply ${nSt.join(" + ")} to ${scope()}` : "";
      const wash = n("cleanseAlliesNegatives")
        ? "strip every negative status and debuff off your side" : "";
      const bits = [apply, shove, wash].filter(Boolean);
      if (!bits.length) return "";
      const last = bits.pop()!;
      return `On summon: ${bits.length ? `${bits.join(", ")}, and ` : ""}${last}.`;
    }
    case "grantShield":
      return `On summon: give ${scope()} +${n("amount")} shield.`;
    case "buffSp":
      return `On summon: give ${scope()} +${n("amount")} SP.`;
    case "heal":
      return `On summon: heal ${scope()} ${n("amount")} HP.`;
    case "surfsUp":
      return `On summon: a wave deals ${n("dmg")} DMG to the enemy row ahead and heals all allies ${n("heal")} HP.`;
    case "lockSpecials":
      return `On summon: opponents cannot use their Specials this round.`;
    case "spawn": {
      // Zipp's Swarm Deploy, Volta's Relay Network.
      const token = typeof p.token === "string" ? p.token : "";
      const count = n("count") || 1;
      if (!token) break;
      const who = getDef(token).name;
      // Volta's Rodds arrive upgraded (`tokenShields`) — say so, or the card
      // promises a stock token.
      const extra = n("tokenShields") ? ` carrying +${n("tokenShields")} shields` : "";
      return `On summon: deploy ${count > 1 ? `${count} ${who}s` : `a ${who}`}${extra}${n("radius") ? " in an adjacent slot" : ""}.`;
    }
    case "nearbyBurst": {
      // PolarBear's Polar Storm: both halves read the 8 squares around it.
      const bits: string[] = [];
      if (n("allyShields")) bits.push(`give every touching ally +${n("allyShields")} shields`);
      if (n("dmg")) bits.push(`deal ${n("dmg")} DMG to every touching opponent`);
      if (!bits.length) break;
      return `On summon: ${bits.join(" and ")}.`;
    }
    case "empowerElement": {
      // Trial by Fire (Magmadon): a tithe, not a gift — same-element allies pay
      // HP for the buff, so the cost has to be on the card face.
      const cost = n("hpCost");
      return `On summon: every ${element} ally ${cost ? `pays ${cost} HP for ` : "gains "}+${n("amount")} DMG for ${rounds(n("rounds") || 1)}.`;
    }
    case "rockslide": {
      // Each shot is its own coin; scatter spreads them over random targets.
      const shots = n("hits") || 1;
      return `On summon: hurl ${shots} rock${shots > 1 ? "s" : ""} of ${n("dmg")} DMG at ${n("scatter") ? "random opponents in range" : "one opponent"} — each rock rolls to land${n("shieldPerMiss") ? `, and every miss hardens +${n("shieldPerMiss")} shield` : ""}.`;
    }
  }
  return "Fires an effect the moment it's summoned.";
}

/** "1 round" / "2 rounds". The card face used to print a literal "round(s)" in
 *  eight places, which read like unfinished copy. */
/** 99 is the codebase's idiom for "does not expire" (Velvolt Knight's Live
 *  Current, Voltis' arrival volley). Printing it literally put "for 99 rounds"
 *  on the card face, which reads as a number the player is meant to count. */
export const rounds = (n: number) => (n >= 99 ? "the rest of the match" : `${n} round${n === 1 ? "" : "s"}`);

/** Passive one-liners derived purely from a card definition (no live state).
 *  The element aura (shared by every card of this element) leads the list.
 *  Shared by the in-game CardDetail and the Deck Builder's card preview. */
/** One shared rule a card carries by WHAT IT IS rather than by its own design:
 *  its element aura, a tribe passive, a keyword. Every card of that element or
 *  with that keyword has the identical text. */
export interface SharedPassive {
  label: string;
  desc: string;
  /** Where the panel should hang it. A keyword already has a chip in the header
   *  — it gets its text there rather than a second copy lower down. */
  kind: "aura" | "keyword";
}

/** The shared rules only — element aura(s), tribe passives, keywords.
 *
 *  Split out so the card panel can print the NAME and keep the sentence behind
 *  a tap. A DUSK card spent four lines explaining Midnight Shade, which is the
 *  same four lines on all forty DUSK cards, above the one line that said what
 *  THIS card does. The shared text is worth having and worth reading once; it
 *  is not worth re-reading every time you inspect a card, and it was crowding
 *  out the part that differs. */
/** The Tank class rule, as the card panel and the rules book both say it. */
export const TANK_BULWARK_TEXT =
  "enemy ranged attacks can't shoot over it: a shot whose line passes over it is stopped at any angle, "
  + "and so is a shot at an ally right behind it — one it stands in front of, between that ally and the shooter.";

export function describeSharedPassives(def: CardDef): SharedPassive[] {
  const shared: SharedPassive[] = [];
  // The card's own element aura, plus any it borrows (SirCrest's PYRO + AQUA).
  for (const el of [def.element, ...(def.elementAuras ?? [])]) {
    const a = ELEMENT_AURA[el];
    // A DUSK card with an on-death of its OWN never makes Midnight Shade's death
    // hit — combat.ts runs one or the other, never both — so on those eight the
    // shared line drops that clause instead of promising a hit that never lands.
    // The shadows still thicken; that half fires on every DUSK death.
    const desc = el === "DUSK" && def.onDeath
      ? `${a.desc.replace(DUSK_DEATH_HIT_TEXT, "")} Its own on-death ability replaces the hit back at its killer.`
      : a.desc;
    shared.push({ kind: "aura", label: `${el} aura — ${a.name}`, desc });
  }
  // THE ELEMENT WHEEL (matchups.ts): what this card is strong and weak against.
  const beats = ELEMENT_BEATS[def.element];
  const beaten = beatenBy(def.element);
  // DAWN and DUSK answer EACH OTHER, so for them both sides of the wheel name
  // the same element and the label read "Strong vs DAWN · Weak vs DAWN" — true,
  // and on its face a contradiction. Said as the rivalry it is.
  if (beats && beaten && beats === beaten)
    shared.push({
      kind: "aura",
      label: `Rivals with ${beats}`,
      desc: `deals +25% DMG to ${beats} cards, and takes +25% DMG from them (the element wheel).`,
    });
  else if (beats && beaten)
    shared.push({
      kind: "aura",
      label: `Strong vs ${beats} · Weak vs ${beaten}`,
      desc: `deals +25% DMG to ${beats} cards and takes +25% DMG from ${beaten} cards (the element wheel).`,
    });
  // The Tank's class rule (rules.ts `tankScreens`). Bosses are giants with their
  // own rules and do not carry it.
  if (holdsTheLine(def))
    shared.push({ kind: "aura", label: `${def.cardClass.toUpperCase()} — Bulwark`, desc: TANK_BULWARK_TEXT });
  if (hasArcDischarge(def))
    shared.push({
      kind: "aura",
      label: "ARC tribe — Discharge",
      desc: "end of round, deals a quarter of its current basic damage to every opponent in reach.",
    });
  // Passive-flavoured keywords: the chip names them, this says what it means.
  //
  // ...and a card may give its own keyword a NAME, the way it names any other
  // passive — `passiveNames.BLOCK`, `passiveNames.REGEN`, and so on. The RULE
  // stays shared, which is the whole point of this list; what the name adds is
  // the flavour that makes it this card's, so Blue Whale's BLOCK 2 reads "Thick
  // Fat" rather than being the same anonymous chip nine other cards carry.
  // Absent, nothing changes — every existing carrier renders exactly as before.
  const kw = def.keywords;
  const kwLabel = (key: string, base: string) => {
    const n = def.passiveNames?.[key];
    return n ? `${n} — ${base}` : base;
  };
  if (kw.REGEN) shared.push({ kind: "keyword", label: kwLabel("REGEN", `REGEN ${kw.REGEN}`), desc: `heals ${kw.REGEN} HP at the end of each round.` });
  if (kw.LIFESTEAL) shared.push({ kind: "keyword", label: kwLabel("LIFESTEAL", "LIFESTEAL"), desc: "basic attacks heal it for the damage dealt." });
  if (kw.DRAIN)
    // HALF, not the whole: DRAIN feeds at half rate, rounded down, and only
    // LIFESTEAL alongside it lifts that to the full amount (combat.ts). This
    // said "heal it for the damage dealt" — LIFESTEAL's sentence — while the
    // rules book already had the half right.
    shared.push({ kind: "keyword", label: kwLabel("DRAIN", "DRAIN"), desc: "basic attacks steal 1 max HP from the target — it grows as it feeds — and heal it for half the damage dealt, rounded down (the full amount if it also carries LIFESTEAL)." });
  if (kw.BLOCK) shared.push({ kind: "keyword", label: kwLabel("BLOCK", `BLOCK ${kw.BLOCK}`), desc: `every incoming hit is reduced by ${kw.BLOCK} — before shields, and even against PEN.` });
  if (kw.REFLECT) shared.push({ kind: "keyword", label: kwLabel("REFLECT", `REFLECT ${kw.REFLECT}`), desc: `returns ${kw.REFLECT} DMG to attackers.` });
  if (kw.EVASION) shared.push({ kind: "keyword", label: kwLabel("EVASION", "EVASION"), desc: "~50% chance to dodge each incoming hit." });
  if (kw.TRAMPLE)
    shared.push({ kind: "keyword", label: kwLabel("TRAMPLE", "TRAMPLE"),
      // `tramplesAnything` LIFTS the weight gate, which is the whole of what
      // separates a boulder from every other trampler — and it said nothing.
      desc: (def.tramplesAnything
        ? "in Prep it can step onto ANY adjacent opponent and take the square, whatever it weighs — in any direction."
        : "in Prep it can step onto an adjacent opponent with less max HP and take the square — in any direction.")
        // Any free square BESIDE the victim (not the one you are leaving), the
        // furthest from you first — `shoveTarget` prefers further but settles
        // for sideways, which "any free square further from you" denied.
        + " The victim is driven a slot straight back, or knocked into another free square beside it (furthest from you first) if the slot behind it is blocked."
        // `isAirborne` in rules.ts: flying and not grounded by a status.
        + " A FLYING opponent is overhead and can't be trampled, unless a status has grounded it." });
  // THE FOUR THAT SAID NOTHING. This list stopped at TRAMPLE, so FLYING, CRIT,
  // PEN and STEALTH rendered as dead grey chips — a word on the card and no
  // rule anywhere on the surface a player reads mid-fight. FLYING is the
  // MOST-PRINTED keyword in the game (31 cards) and CRIT the joint-second (14),
  // and CRIT carries a precondition nothing told anyone: it does nothing at all
  // against a shielded target. Prose lifted from the rules book, which has
  // always had it right (`RulesBook.tsx:286-292`).
  if (kw.FLYING)
    shared.push({ kind: "keyword", label: "FLYING", desc: "dodges melee entirely — unless the attacker also flies, or a status has grounded it." });
  if (kw.CRIT)
    shared.push({ kind: "keyword", label: "CRIT", desc: "a basic has a ~50% chance to DOUBLE its damage — but only against an unshielded target, so armour switches it off." });
  if (kw.PEN)
    shared.push({ kind: "keyword", label: "PEN", desc: "attacks pierce shields and hit HP directly." });
  if (kw.STEALTH)
    shared.push({ kind: "keyword", label: "STEALTH", desc: "untargetable until it makes its first attack of the round." });
  return shared;
}

export function describePassives(def: CardDef): string[] {
  // Shared rules first, flattened back to sentences. The panel renders the two
  // groups differently now, but this stays whole so anything that wants the
  // full text of a card — and the sweep that checks every mechanic HAS text —
  // still gets all of it from one call.
  const passives: string[] = describeSharedPassives(def).map((s) => `${s.label}: ${s.desc}`);
  /** Push a line, prefixed with the card's own name for that passive when it
   *  has one. `key` is the def field the line was derived from. */
  // Where each named ability's line already sits, so a SECOND mechanic under the
  // same name joins it instead of starting a new line with the same prefix.
  //
  // Cards routinely split one named ability across several def fields — RIP's
  // Dead Clock is four (roundTick, selfHpCost, spawnTriggerAt, spawnMaxAlive) —
  // and each used to print its own "Dead Clock — …" line. Four consecutive lines
  // with an identical prefix reads as a rendering fault, not as one ability with
  // four clauses, and it buried the clause that actually mattered.
  const namedAt = new Map<string, number>();
  /** Title a line from the FIRST of `keys` the card actually declares.
   *
   *  Cards name a composite ability under whichever sub-field reads best —
   *  Whintey files Frosty Bites under `rootZeroSp`, Efy files Nature's
   *  Protection under `refreshShieldsTo`, Storm files Supercell under
   *  `buffDmgEveryN` — while the renderer only ever looked up the PARENT key.
   *  Nineteen cards declared a name that reached nothing as a result. */
  const namedAny = (keys: string[], text: string) =>
    named(keys.find((k) => def.passiveNames?.[k]) ?? keys[0], text);
  /** One LINE can carry more than one named ability: Season's roundTick holds
   *  both Grounded and Evera's Bloom, and picking the first would have silently
   *  dropped the other. Titles the line with every distinct name it covers. */
  const namedAll = (keys: string[], text: string) => {
    const all = [...new Set(keys.map((k) => def.passiveNames?.[k]).filter(Boolean) as string[])];
    if (all.length <= 1) return namedAny(keys, text);
    passives.push(`${all.join(" / ")} — ${text}`);
  };
  const named = (key: string, text: string) => {
    const n = def.passiveNames?.[key];
    if (!n) { passives.push(text); return; }
    // Some descriptions already open with the ability's name (Regenerative,
    // Hastened Assault, Obsidian Claws…). Prefixing those produced
    // "Regenerative — Regenerative: …", so strip it before prefixing once.
    const body = text.startsWith(n) ? text.slice(n.length).replace(/^\s*[—:-]\s*/, "") : text;
    const at = namedAt.get(n);
    if (at == null) {
      namedAt.set(n, passives.length);
      passives.push(`${n} — ${body}`);
      return;
    }
    // Joined with a semicolon, and the clause de-capitalised so it reads as a
    // continuation — unless it opens on an ACRONYM (ROOT, BURN, DMG, PEN), where
    // lowercasing would corrupt a game term.
    const first = body.split(/\s/)[0] ?? "";
    const cont = /^[A-Z]{2,}$/.test(first.replace(/[^A-Za-z]/g, ""))
      ? body
      : body.charAt(0).toLowerCase() + body.slice(1);
    passives[at] = `${passives[at].replace(/\.\s*$/, "")}; ${cont}`;
  };
  if (def.allyRevive)
    named(
      "allyRevive",
      `While this stands, a defeated ${def.allyRevive.tribe ? `allied ${def.allyRevive.tribe}` : "ally"} gets back up at ${Math.round(def.allyRevive.healFraction * 100)}% HP in its own slot — once per card per battle.`,
    );
  if (def.firstAttackMisses)
    named(
      "firstAttackMisses",
      "The first attack against this card each round misses. No roll — lead with a sure hit to spend it.",
    );
  if (def.onHitStatus) {
    const h = def.onHitStatus;
    const gate = h.chance != null ? `${h.chance}% chance to ` : h.firstHitOnly ? "first hit: " : h.onSecondHit ? "2nd hit: " : "";
    named("onHitStatus", h.stack
      // A STACKING rider ADDS its power once per landed hit, up to its cap
      // (`stackStatus` in combat.ts) — Sticky's three jabs build one wound. The
      // plain sentence below read as a single BLEED 1 that each jab refreshed.
      ? `Each landed basic hit ${h.chance != null ? `has a ${h.chance}% chance to add` : "adds"} `
        + `${h.kind} ${h.power} (${rounds(h.duration)}), stacking`
        + `${h.stackCap != null ? ` up to ${h.kind} ${h.stackCap}` : " without limit"}`
        + `${h.firstHitOnly ? " — on the first attack at a target each round only" : h.onSecondHit ? " — from the 2nd hit on a target in a round" : ""}.`
      : `Basic hits ${gate}apply ${h.kind}${h.power ? ` (${h.power})` : ""} for ${rounds(h.duration)}.`,
    );
  }
  if (def.onHitSpawn) {
    const sp = def.onHitSpawn;
    named(
      "onHitSpawn",
      `A landed basic has a ${sp.chance}% chance to put another ${getDef(sp.token).name} on the board ` +
        `beside it — up to ${sp.max}. Copies cannot spread further.`,
    );
  }
  if (def.vsStatus) {
    const v = def.vsStatus;
    const parts = [
      v.lifesteal && "LIFESTEAL",
      v.crit && "CRIT",
      v.bonusDmg && `+${v.bonusDmg} DMG`,
      v.dmgMult && `×${v.dmgMult} DMG`,
      v.healOnHit && `heal ${v.healOnHit}`,
      v.pen && "PEN",
    ].filter(Boolean);
    // anyStatus means it triggers off ANY status, not the named one — saying
    // "Vs PARALYZE targets" would understate it badly. bloodfire is the
    // leaf_pyro payoff: only a target that's BLEEDING and BURNING at once.
    // "gain ×2 DMG", and/or "STUN it for 1 round" (Prestige's `inflict`).
    const does = [
      parts.length ? `gain ${parts.join(" · ")}` : "",
      v.inflict ? `${v.inflict.kind} it for ${v.inflict.duration} round${v.inflict.duration > 1 ? "s" : ""}` : "",
    ].filter(Boolean).join(", and ");
    named("vsStatus",
      `Vs ${v.bloodfire ? "a BLOODFIRE target (bleeding AND burning)" : v.anyStatus ? "any target carrying a status" : `${v.status} targets`}, basics ${does}.`,
    );
  }
  if (def.onHitByMelee) {
    const m = def.onHitByMelee;
    // THE DURATIONS ARE PRINTED NOW. This listed the status by KIND alone —
    // "retaliate — SLEEP." — so a card could not tell you whether that was one
    // round or four, and a DOT's power did not appear at all.
    const st = (x: { kind: string; duration: number; power: number }) =>
      `${x.kind}${x.power ? ` ${x.power}` : ""} for ${rounds(x.duration)}`;
    const bits = [
      m.dmg && `${m.dmg} DMG`,
      m.status && st(m.status),
      // Its own odds, beside the part that always happens (Sand Trap).
      m.chanceStatus && `a ${m.chanceStatus.chance}% chance of ${st(m.chanceStatus)}`,
      m.spDrain && `−${m.spDrain} SP`,
    ].filter(Boolean).join(" + ");
    // anyAttacker cards (Jolt, Windsor) answer shooters too — saying "by melee"
    // there would be a straight lie on the card face.
    //
    // Only when there IS a retaliation to list. Ingit's melee answer is purely
    // Hot Hot's BURN rider, which has its own sentence below, and this line
    // rendered "When hit by melee: retaliate — ;" in front of it.
    if (bits)
      named("onHitByMelee",
        `When hit${m.anyAttacker ? " (melee or ranged)" : " by melee"}${m.chance ? ` (${m.chance}%)` : ""}: retaliate — ${bits}.`,
      );
  }
  if (def.onHitByRangedAdvance) {
    const hp = def.onHitByRangedAdvance;
    named("onHitByRangedAdvance",
      `When a RANGED attacker hits it: drives up to ${hp.steps} space${hp.steps === 1 ? "" : "s"} toward whoever fired${hp.oncePerRound ? ", once a round" : ""}.`,
    );
  }
  if (def.contractPayout)
    named("contractPayout",
      `Whenever a MARKED opponent dies, you collect ${def.contractPayout} gold — whoever fills the contract.`);
  // IT PRINTED NOTHING. `onOppMove` had no branch here at all, so Rock Goblin's
  // whole Cave Guard — a 4-damage zone of control — was invisible on the card
  // that carries it, and the only way to learn it was to walk into it.
  if (def.onOppMove)
    named("onOppMove",
      `Deals ${def.onOppMove.dmg} DMG to any opponent that MOVES into its range`
      + `${def.onOppMove.onlyOnHomeRow ? ", while it stands on its own home row." : "."}`);
  if (def.guardsHomeRow)
    named("guardsHomeRow", "While it stands, opponents cannot target the home square directly behind it — fliers and ranged attackers included. They have to break it first.");
  if (def.trampleDmg)
    named("trampleDmg", `Anything it tramples takes ${def.trampleDmg} DMG through shields as it is driven back.`);
  if (def.noKillReward)
    named("noKillReward", "Killing it grants the attacker nothing — no on-kill bonus, and it counts toward no tally.");
  if (def.vsFrozenRamp) {
    const r = def.vsFrozenRamp;
    named("vsFrozenRamp",
      `+${r.per} DMG for every round a FROZEN target has been held, up to +${r.max}. Breaking the freeze resets it.`);
  }
  if (def.transformOnDefeat)
    named("transformOnDefeat",
      `When it would be defeated it rises as ${getDef(def.transformOnDefeat.into).name} instead, at full HP.`);
  if (def.transformAtKills) {
    const t = def.transformAtKills;
    named("transformAtKills",
      `After ${t.kills} kills it becomes ${getDef(t.into).name}.`);
  }
  if (def.onKill) {
    const k = def.onKill;
    const bits = [
      k.takeSpot && "takes the square of the card it killed",
      // The ceiling is printed the way the shield one below is — Bounty stops
      // at +3 DMG, and an unprinted cap reads as a ramp that never ends.
      k.buffDmg && `+${k.buffDmg} DMG${k.buffDmgMax != null ? ` (up to +${k.buffDmgMax} in all)` : ""}`,
      k.buffDmgRound && `+${k.buffDmgRound} DMG (round)`,
      k.buffHits && `+${k.buffHits} hit`,
      k.buffSp && `+${k.buffSp} SP`,
      k.buffMaxHp && `+${k.buffMaxHp} max HP`,
      k.spawnToken &&
        `raises ${k.spawnToken.count} ${getDef(k.spawnToken.token).name}${k.spawnToken.count > 1 ? "s" : ""}${k.spawnToken.everyNKills && k.spawnToken.everyNKills > 1 ? ` on every ${k.spawnToken.everyNKills === 2 ? "second" : `${k.spawnToken.everyNKills}th`} kill` : ""}${k.spawnToken.maxAlive ? ` (max ${k.spawnToken.maxAlive} at once)` : ""}`,
      k.extendStatus &&
        `extends ${k.extendStatus.kind} on every enemy by ${k.extendStatus.rounds} round${k.extendStatus.rounds > 1 ? "s" : ""}`,
      k.coinBonusDmg && `+${k.coinBonusDmg}/${k.coinBonusDmg - 1} DMG`,
      // "or", not "/" — this coin picks between two different STATS, where
      // coinBonusDmg's picks between two sizes of one, and the slash would read
      // as "both" on a card that grants exactly one of them.
      k.coinShieldOrDmg &&
        `a coin flip: +${k.coinShieldOrDmg.shields} shield or +${k.coinShieldOrDmg.dmg} DMG, permanently`,
      // Name the three so the player knows the whole spread — "a random stat"
      // reads as though shields or an extra hit might be in the hat.
      k.randomStat &&
        `+${k.randomStat} to ONE stat at random — DMG, max HP or SP — permanently${k.randomStatMax ? `, up to +${k.randomStatMax} in all` : ""}`,
      k.healSelf && `heal ${k.healSelf} HP`,
      k.gainShields && `+${k.gainShields} shields${k.gainShieldsMax != null ? ` (up to +${k.gainShieldsMax} in all)` : ""}`,
      k.aoeDmg && `${k.aoeDmg} to all enemies`,
      k.blindInRange && `BLIND every opponent touching the card it killed, for ${k.blindInRange} round${k.blindInRange > 1 ? "s" : ""}`,
      k.burnSplash && `BURN ${k.burnSplash.power} for ${rounds(k.burnSplash.rounds)} to every opponent touching the card it killed`,
      k.nearestVolley && `${k.nearestVolley.dmg}×${k.nearestVolley.hits} to the closest opponent`,
      k.lowestHpDmg && `${k.lowestHpDmg} DMG to the lowest-HP opponent${k.closeOnPrey ? ", then moves in front of it" : ""}`,
      k.aoeDmgElectrified && `${k.aoeDmgElectrified} to all electrified (statused) enemies, once/round`,
      // Name the Special outright and say it stacks — "Special costs 1 less"
      // read as a flat, one-off, possibly team-wide discount.
      k.reduceSpecialCost &&
        `permanently shaves ${k.reduceSpecialCost} off its own ${def.special?.name ?? "Special"} cost, stacking (King Me)`,
      k.setTrap &&
        `lays a trap where the victim fell — the next enemy to step on it takes ${k.setTrap.dmg} DMG${k.setTrap.rootDuration ? `, ROOT ${k.setTrap.rootDuration}` : ""}${k.setTrap.lifesteal ? " and is LIFESTEALED" : ""}`,
      // Was missing, so Splint and Driftwraith both read "On a kill: ." — their
      // only on-kill payoff is the cloak.
      k.grantStealth && `STEALTH for ${k.grantStealth} round${k.grantStealth > 1 ? "s" : ""}`,
      k.grantEvasion && `EVASION for ${k.grantEvasion} round${k.grantEvasion > 1 ? "s" : ""}`,
    ].filter(Boolean);
    named("onKill", `On a kill: ${bits.join(" · ")}.`);
  }
  if (def.roundTick) {
    const t = def.roundTick;
    // Each bit says the AMOUNT and WHO it hits. The old wording ("SCALD frozen
    // enemies", "strike the closest enemy", "+1 DMG every 3 rounds") named the
    // effect but not its size, whether it stacked, or how long it lasted — you
    // had to read the source to find out what the card actually did.
    const forR = (n: number) => `${n} round${n > 1 ? "s" : ""}`;
    const bits = [
      t.aoeDmg && `${t.aoeDmg} DMG to every opponent`,
      t.aoeStatus && `${t.aoeStatus.kind} every opponent for ${forR(t.aoeStatus.duration)}`,
      t.scaldFrozen && `SCALD ${t.scaldFrozen} on every FROZEN opponent`,
      t.lowestEnemyStatus &&
        `${t.lowestEnemyStatus.kind} the weakest opponent for ${forR(t.lowestEnemyStatus.duration)}`,
      t.paralyzeOne && `PARALYZE one opponent for ${forR(t.paralyzeOne)}`,
      t.pokeDmg && `${t.pokeDmg} DMG to the closest opponent`,
      t.randomEnemyDmg && `${t.randomEnemyDmg} DMG to a random opponent`,
      t.randomEnemyStatus && `${t.randomEnemyStatus.kind} a random opponent for ${t.randomEnemyStatus.duration} round${t.randomEnemyStatus.duration > 1 ? "s" : ""}`,
      t.pokeStatus && `${t.pokeStatus.kind} the closest opponent for ${forR(t.pokeStatus.duration)}`,
      t.pushEnemies && `push every opponent back ${t.pushEnemies} slot${t.pushEnemies > 1 ? "s" : ""}`
        + (t.pushEnemiesEveryN ? ` (every ${t.pushEnemiesEveryN} rounds)` : ""),
      t.slowEnemies && `drag ${t.slowEnemies} SP off every opponent`,
      t.advanceTrample && `roll ${t.advanceTrample} slot${t.advanceTrample > 1 ? "s" : ""} forward, THROUGH whatever is in the way`,
      t.spawnEveryN &&
        `every ${t.spawnEveryN.n} rounds, loose a ${getDef(t.spawnEveryN.token).name} into the row ahead`
        + ` (up to ${t.spawnEveryN.spawnMaxAlive ?? 3} at once)`,
      t.cycloneSpin && `spin every opponent one slot around it`,
      t.slowNearest && `drag ${t.slowNearest} SP off the closest opponent for a round`,
      t.spawnOnRound &&
        `from round ${t.spawnOnRound.round}, keep ${t.spawnOnRound.spawnMaxAlive ?? 1} ${getDef(t.spawnOnRound.token).name} on the field`,
      t.shiftLateral && `shift one slot along its home row (wrapping)`,
      // WHAT IT AIMS AT has to match what it does: Continental slides toward the
      // biggest HITTER, and printing the crowd-seeking sentence on it was the
      // card face telling the player the wrong rule.
      t.aimLateral && `slide ${t.aimLateralSteps ?? 1} slot${(t.aimLateralSteps ?? 1) > 1 ? "s" : ""} along its home row toward `
        + (t.aimLateralBy === "topDmg"
            ? "the opponent with the highest DMG"
            : "the column holding the most opponents")
        + `${t.aimLateralSwap ? ", trading places with anything in the way" : ""}`,
      t.escortAdvance &&
        `advance one slot — but ONLY with ${t.escortAdvance.need} or more allies level with it or further forward`,
      t.kite && `give ground one slot once below ${t.kite.belowPct}% HP`,
      t.avoidLateral && `drift along its home row toward the emptiest column`,
      t.healAllies && `heal every ally ${t.healAllies} HP`,
      t.healLowestAlly && `heal the most wounded ally ${t.healLowestAlly} HP`,
      t.healHomeRow && `heal home-row allies ${t.healHomeRow} HP`,
      t.healHomeRowElement && `heal same-element home-row allies ${t.healHomeRowElement} HP`,
      t.healSelfToFull && `restore itself to full HP`,
      t.roundHealElement &&
        `heal every ${t.roundHealElement.element} ally ${t.roundHealElement.amount} HP`,
      t.spawn && `raise ${t.spawn.count} ${getDef(t.spawn.token).name}${t.spawn.count > 1 ? "s" : ""}`,
      t.drainAdjacent && `drain ${t.drainAdjacent} HP from an adjacent opponent`,
      t.pokeAheadAdvance && `gore the enemy directly ahead for ${t.pokeAheadAdvance} (advance into its slot on a kill)`,
      t.overheatDmg && `${t.overheatDmg} DMG to the closest opponent (2× on a repeat target)`,
      t.healWoundedAllies && `heal allies under ${t.healWoundedAllies.underHp} HP by +${t.healWoundedAllies.amount}`,
      t.freezeZeroSp && `FREEZE an opponent with 0 SP for ${t.freezeZeroSp} rounds`,
      t.packDmg && `+${t.packDmg.per} DMG per other living ${t.packDmg.tribe} ally (max +${t.packDmg.max})`,
      t.lockEnemySpecials && `MUTE ${t.lockEnemySpecials} opponents in range for the next round`,
      t.drainMaxAdjacent && `DRAIN ${t.drainMaxAdjacent} max HP from every adjacent opponent`,
      t.rootFastest && `ROOT the fastest opponent for ${t.rootFastest} rounds`,
      t.refreshShieldsTo != null && `refresh shields back up to ${t.refreshShieldsTo}`,
      t.rootedStatus && `apply ${t.rootedStatus.kind} ${t.rootedStatus.power} to every ROOTed opponent`,
      t.paralyzeLowHp &&
        `PARALYZE every opponent at or under ${t.paralyzeLowHp.underHp} HP for ${forR(t.paralyzeLowHp.rounds)}`,
      t.selfBurnForDmg &&
        `burn ${t.selfBurnForDmg.hp} of its own HP to hit +${t.selfBurnForDmg.dmg} harder next round`,
    ].filter(Boolean);
    // Its own line for the same reason buffDmgEveryN has one: "Each round:
    // every 3 rounds…" reads as a contradiction. Leads with the count, because
    // the count is the thing the player is being asked to hold on to.
    if (t.fireSpecialEveryN)
      namedAny(["fireSpecialEveryN", "roundTick"],
        `Every ${t.fireSpecialEveryN} rounds: casts ${def.special?.name ?? "its Special"} automatically and free. It never casts any other way.`,
      );
    // Not an every-round effect, so it gets its own line — "Each round: every 3
    // rounds…" reads as a contradiction.
    if (t.buffDmgEveryN)
      namedAny(["buffDmgEveryN", "roundTick"],
        // The CAP was missing, so five cards promised growth that never ends —
        // GigaVolt reads as an unbounded gun and stops dead at its maxTicks.
        // Stated as the total it reaches, not as a tick count, because the
        // total is the thing worth protecting a turret for.
        `Every ${t.buffDmgEveryN.n} rounds: permanently gains ${[t.buffDmgEveryN.amount ? `+${t.buffDmgEveryN.amount} DMG` : "", t.buffDmgEveryN.sp ? `+${t.buffDmgEveryN.sp} SP` : "", t.buffDmgEveryN.hp ? `+${t.buffDmgEveryN.hp} HP` : ""].filter(Boolean).join(", ")} (stacking${t.buffDmgEveryN.maxTicks ? `, up to ${[t.buffDmgEveryN.amount ? `+${t.buffDmgEveryN.amount * t.buffDmgEveryN.maxTicks} DMG` : "", t.buffDmgEveryN.sp ? `+${t.buffDmgEveryN.sp * t.buffDmgEveryN.maxTicks} SP` : "", t.buffDmgEveryN.hp ? `+${t.buffDmgEveryN.hp * t.buffDmgEveryN.maxTicks} HP` : ""].filter(Boolean).join(", ")}` : ""}).`,
      );
    // Some roundTick fields (selfShields, rowAheadDmg, ward/cleanse…) get their
    // own dedicated line below — don't emit an empty "Each round: ." for those.
    // "Each round" would be a lie for a firstRoundOnly tick — it fires once.
    if (bits.length)
      namedAll(
        ["roundTick", ...Object.keys(t)],
        t.firstRoundOnly
          ? `Once, at the end of the round it lands: ${bits.join(" · ")}.`
          : `Each round: ${bits.join(" · ")}.`,
      );
  }
  for (const a of [def.aura, ...(def.auras ?? [])]) {
    if (!a) continue;
    // An `element` filter narrows the scope, so it has to reach the wording too
    // — "adjacent allies" would be a lie on a BOLT-only conduit.
    const el = a.element ? `${a.element} ` : "";
    const who =
      a.scope === "element" ? `${a.match ?? def.element} allies` :
      a.scope === "tribe" ? `${el}${a.match} allies` :
      a.scope === "class" ? `${el}${a.match} allies` :
      a.scope === "adjacent" ? `adjacent ${el}allies` : `all ${el}allies`;
    const bits = [
      a.dmg && `${a.dmg > 0 ? "+" : ""}${a.dmg} DMG`,
      a.sp && `${a.sp > 0 ? "+" : ""}${a.sp} SP`,
      a.maxHp && `${a.maxHp > 0 ? "+" : ""}${a.maxHp} max HP`,
      a.shields && `+${a.shields} shields`,
      a.reflect && `REFLECT ${a.reflect}`,
      a.drain && `DRAIN steals +${a.drain} max HP`,
      a.splash && `+${a.splash} splash on basics`,
      a.pen && "PEN on basics",
    ].filter(Boolean);
    // Named, when the card names it. Twelve-plus cards declare an aura name in
    // passiveNames.aura — Volcanic, Skyborn, Cavernous, Suns, Stars, Vapor,
    // Forged Tech, Arc — and every one of them was thrown away here, so the
    // player saw a generic "Aura —" while the card's own text elsewhere talked
    // about the ability by a name that appeared nowhere.
    //
    // Only `def.aura` takes the name; the extra `def.auras` entries are a second
    // effect on the same card (Kloud's Mage and Ranger lines) and would be
    // wrong to file under the first one's title.
    const auraName = a === def.aura ? def.passiveNames?.aura : undefined;
    passives.push(`${auraName ?? "Aura"} — ${who} gain ${bits.join(" / ")}.`);
  }
  if (def.weaponFromShields)
    passives.push(`Icicle Weapon: its basic attack damage equals its current shield count.`);
  if (def.shatterFrozen)
    passives.push(`Shatter: a basic that lands on a FROZEN target splashes ${def.shatterFrozen} to every enemy adjacent to it.`);
  if (def.onEnemySpecial)
    passives.push(`Bounty: when an opponent fires a Special, they take ${def.onEnemySpecial.status.kind}${def.onEnemySpecial.status.power ? ` ${def.onEnemySpecial.status.power}` : ""} for ${def.onEnemySpecial.status.duration} round(s).`);
  if (def.graveyardDmg)
    passives.push(`Graveyard: +1 DMG for every allied card that has died this game.`);
  if (def.allyKillBuff)
    passives.push(`Gaslighting: when an ally lands a kill, that ally gains +${def.allyKillBuff.dmg} DMG for ${def.allyKillBuff.rounds} round(s).`);
  if (def.bonusVsClass)
    named("bonusVsClass", `Explosive Power: basic attacks deal ${def.bonusVsClass.mult}× damage against ${def.bonusVsClass.classes.join(" / ")} targets.`);
  if (def.talent)
    passives.push(`${TALENT_LINE_PREFIX}${def.talent.name}: ${talentEffect(def.talent.text)}`);
  if (def.onRevive)
    named("onRevive", 
      // decay turns a one-time revive into an every-death one that grinds itself
      // down — "revives once" was the opposite of what the card does.
      def.onRevive.decay
        ? def.onRevive.maxRevives
          ? `Gets back up ${def.onRevive.maxRevives === 1 ? "once" : `${def.onRevive.maxRevives} times`} at ${def.onRevive.heal} HP, losing ${def.onRevive.decay} from each stat — after that it stays down.`
          : `Revives on EVERY death at ${def.onRevive.heal} HP, losing ${def.onRevive.decay} from each stat each time — when a stat would reach 0 it stays down.`
        : `Revives when defeated at ${def.onRevive.heal} HP${def.onRevive.shields ? ` with ${def.onRevive.shields} shields` : ""}${def.onRevive.secondChance ? `, with a ${def.onRevive.secondChance}% chance to revive a second time` : " once"}${def.onRevive.sleep ? `, then sleeps ${rounds(def.onRevive.sleep)}` : ""}.`,
    );
  // No "Tail Drop:" label in the copy (owner, 2026-09). Both carriers name the
  // passive themselves — Gecko's "Drop the Tail", Sunstalker's "Second Sunrise"
  // — so the label only doubled it: "Second Sunrise — Tail Drop: …".
  if (def.deathSave)
    named(
      "deathSave",
      `The first lethal hit leaves it at 1 HP${def.deathSave.stealth ? ` with STEALTH ${rounds(def.deathSave.stealth)}` : ""}${def.deathSave.regen ? ` and REGEN ${def.deathSave.regen.power} for ${rounds(def.deathSave.regen.rounds)}` : ""}. Once per game.`,
    );
  if (def.onLowHp) {
    const l = def.onLowHp;
    // The one-time SURGE half (Kraken's From the Deep) was missing, so a card
    // whose low-HP effect is purely positive rendered "Below 17 HP: ." — a label
    // with nothing after it.
    const bits = [
      l.dmg && `deal ${l.dmg}`,
      l.loseSp && `−${l.loseSp} SP`,
      l.loseSpecial && "loses its Special",
      l.buffDmg && `+${l.buffDmg} DMG`,
      l.buffSp && `+${l.buffSp} SP`,
      l.gainShields && `+${l.gainShields} shields`,
    ].filter(Boolean);
    named("onLowHp", `Below ${l.threshold} HP: ${bits.join(" · ")}.`);
  }
  if (def.onOppSummon) {
    const o = def.onOppSummon;
    const bits = [o.dmg && `${o.dmg} DMG`, o.status && o.status.kind].filter(Boolean).join(" + ");
    named(
      "onOppSummon",
      o.spawnToken
        ? `When an enemy is summoned, spawns a ${getDef(o.spawnToken).name} in the closest empty adjacent slot and hits it with ${bits}.`
        : `When an enemy is summoned${o.chase ? ", hops to the closest empty adjacent slot and" : o.boardWide ? " ANYWHERE on the board," : " within range,"} hits it with ${bits}.`,
    );
  }
  if (def.onAllyKilled) {
    const o = def.onAllyKilled;
    const bits = [o.dmg && `${o.dmg} DMG`, o.status && `${o.status.kind} ${o.status.duration}r`].filter(Boolean).join(" + ");
    const nm = def.passiveNames?.onAllyKilled ?? "Brightling Ball";
    const cadence = o.oncePerRound ? " (once per round)" : o.oneUse ? " (once per game)" : "";
    passives.push(`${nm}: when an ally is killed, answers the killer with ${bits}${cadence}.`);
  }
  if (def.spWhileStealthed != null)
    passives.push(`Obsidian Claws: SP becomes ${def.spWhileStealthed} while STEALTHed (underground).`);
  if (def.critStatus)
    passives.push(
      `Aura — while it's on the board, every CRIT YOUR SIDE lands applies ${def.critStatus.kind} for ${rounds(def.critStatus.duration)}.`,
    );
  if (def.evasionEnemySideOnly)
    passives.push("Shadow Haunter: its EVASION is live only while it stands on the opponent's battlefield.");
  if (def.transformOnDefeat) {
    const t = def.transformOnDefeat;
    named("transformOnDefeat",
      `When it falls it does not die — it rises as ${getDef(t.into).name}`
      + `${t.hpPct != null ? ` at ${Math.round(t.hpPct * 100)}% HP` : " at full strength"}`
      + `${t.burst ? `, ${t.burst.status} every enemy within ${t.burst.reach} space(s) for ${t.burst.duration} round(s)` : ""}.`);
  }
  if (def.summonCharge)
    named("summonCharge",
      `Wild Charge: on arrival it bolts straight up its column for the enemy home row, dealing ${def.summonCharge.dmg} DMG through shields to every opponent in the lane and running on past them (it runs under FLYING ones). It stops at the board edge or at one of your own cards.`);
  if (def.noBattleTurn)
    named("noBattleTurn", "A piece, not a combatant — it never takes a battle turn and never enters the speed queue.");
  if (def.onHeavyHit) {
    const h = def.onHeavyHit;
    named("onHeavyHit",
      `Gale Riposte: take more than ${h.over} damage from ONE attack and survive, and every enemy within ${h.reach} space(s)` +
      `${h.status ? ` takes ${h.status}${h.statusDuration ? ` for ${h.statusDuration} round(s)` : ""}` : ""}` +
      `${h.push ? `${h.status ? " and" : ""} is thrown back ${h.push} slot(s)` : ""}.` +
      ` Shields don't hide the blow — the whole swing counts. Chip damage never trips it.`,
    );
  }
  if (def.onHitZap)
    named("onHitZap", 
      `Jelly Shock: when it's hit and survives, discharges ${def.onHitZap.dmg} DMG into the attacker — melee or ranged — and every enemy standing next to it${def.onHitZap.status ? ` (+${def.onHitZap.status.kind})` : ""}.`,
    );
  if (def.firstStrikeBonus && !def.firstStrikeEnemySideOnly)
    named("firstStrikeBonus", `+${def.firstStrikeBonus} DMG on the first strike against each opponent.`);
  if (def.ignoresSleepWake) named("ignoresSleepWake", "Its attacks don't wake SLEEPING targets.");
  if (def.healsFromBleed)
    named("healsFromBleed", "Each round, heals HP equal to the total BLEED damage its enemies take.");
  if (def.basicBonus) {
    const b = def.basicBonus;
    const bits = [
      b.flat && `+${b.flat} on every basic`,
      b.midLane && `+${b.midLane} in a mid row`,
      b.midLaneFull && `+${b.midLaneFull} if the mid lane is crowded`,
      b.vsSleeping && `+${b.vsSleeping} vs a SLEEPING target`,
    ].filter(Boolean);
    named("basicBonus", `Basic attacks deal bonus damage (once): ${bits.join(" · ")}.`);
  }
  if (def.attackTrade)
    named("attackTrade", 
      `Every attack (basic & Special) deals +${def.attackTrade.bonusDmg} DMG, but costs ${def.attackTrade.hpCost} HP.`,
    );
  if (def.onHitSelfBuff?.dmg) {
    // The CEILING is part of the ability (`cappedSelfGrowth`, combat.ts), and on
    // a card whose Special also grows it (Volcanon's Eruption, `selfDmg`) the
    // two triggers fill ONE cap between them. No hardcoded "Bad Temper:" either
    // — that is Volcanon's name, and Twins and Infernus Rex were wearing it.
    const sb = def.onHitSelfBuff;
    const sharedWith = Number(def.special?.params?.selfDmg ?? 0) > 0 ? def.special!.name : "";
    named("onHitSelfBuff",
      `Permanently gains +${sb.dmg} DMG each time a basic attack lands`
      + `${sb.max != null ? `, up to +${sb.max} in all${sharedWith ? ` (shared with ${sharedWith})` : ""}` : ""}.`,
    );
  }
  if (def.incinerate)
    named("incinerate",
      `Incinerate: consecutive hits on the same target within a round deal +1 DMG each.`,
    );
  if (def.boomer)
    named("boomer", `Boomer: base damage the first strike on a target, then double on every strike after.`);
  if (def.pushImmune)
    named("pushImmune", `immune to knockback, push, and pull effects — planted where it stands.`);
  if (def.plummet)
    named("plummet",
      `instead of attacking, it may DROP on an opponent within ${def.plummet.reach ?? 1} space whose CURRENT HP is under this card's DMG — the opponent is destroyed and this card takes its square, at the cost of ${def.plummet.selfDmg} HP (shields do not absorb the landing).`);
  if (def.attackEveryOtherRound)
    named("attackEveryOtherRound",
      "it can only make a basic attack every OTHER round — the round between is spent reloading. Moving, Specials and Talents are unaffected.");
  if (def.reachBonus)
    named("reachBonus", `its basic attacks reach ${def.reachBonus} space(s) further than an ordinary ranged card.`);
  if (def.revealsStealth)
    named("revealsStealth", "while it lives, your side ignores STEALTH — nothing on the other side can hide.");
  if (def.onAllyHitSpawn)
    named("onAllyHitSpawn",
      `when an ally is hit and survives, it calls in ${def.onAllyHitSpawn.count} ${getDef(def.onAllyHitSpawn.token).name}${def.onAllyHitSpawn.oncePerRound ? " (once per round)" : ""}${def.onAllyHitSpawn.maxAlive ? `, up to ${def.onAllyHitSpawn.maxAlive} at a time` : ""}.`);
  if (def.falseHead)
    named("falseHead", `once per game, the first BASIC attack against it hits a decoy head and deals no damage. Specials go through.`);
  if (def.flyingArrow)
    named("flyingArrow", `Flying Arrow: also attacks whatever the ally directly behind it strikes with a basic attack.`);
  if (def.skyScout)
    named("skyScout", `Sky Scout: when it enters a Mid row, allies' basic attacks hit +1 adjacent target for the round.`);
  if (def.critPen)
    named("critPen", `its CRIT can fire even at a shielded target — and when it lands, the shot pierces the shield instead of being stopped by it.`);
  if (def.potionOnHit)
    named("potionOnHit", `Magic Potion: a landed basic hurls a random potion — poison (DOT 1), 3 damage, or FRIGHTEN 2.`);
  if (def.electroSurge)
    named("electroSurge", `Electro Surge: armed on summon. While armed it's immune to status; the next hit it takes PARALYZEs the attacker ${def.electroSurge.paralyze} rounds and deactivates.`);
  if (def.firePassiveSpecial) {
    const f = def.firePassiveSpecial;
    const when = [f.onFirstHit && "the first time it hits", f.onKill && "on a kill", f.onDeath && "when it dies"].filter(Boolean).join(", ");
    named("firePassiveSpecial", `Auto-fires its Special for free ${when}${f.grantFlyingRounds ? `, then gains FLYING for ${f.grantFlyingRounds} rounds` : ""}.`);
  }
  if (def.jackpot)
    named("jackpot", `Jackpot: a basic CRIT fires its Special for free; ${def.jackpot.critsForBonus} crits in one round grant +${def.jackpot.bonusHp} HP and +${def.jackpot.bonusDmg} DMG.`);
  if (def.blockVsClasses)
    named("blockVsClasses", `Iron Ore: takes half damage from ${def.blockVsClasses.join(" and ")} attackers.`);
  // No hardcoded ability names on shared renderers (here and Twin Strike
  // below): "Diamond's Edge" is Kimberlite's and "Twin Strike" is Twinbolt's, and
  // `named` prefixes each carrier's own — so Dynomight read "Explosive Power —
  // Diamond's Edge: …" and Goldspur "Fan the Hammer — Twin Strike: …".
  if (def.bonusVsShield)
    named("bonusVsShield", `Basic attacks deal ${def.bonusVsShield}× damage against a shielded target.`);
  if (def.onHitStripShields)
    named("onHitStripShields", `Shell Cracker: a landed basic strips up to ${def.onHitStripShields} more shields off the target.`);
  if (def.onSpecialUse) {
    // Two shapes on one trigger: Lithara's permanent shields/DMG, and Burnout's
    // rented SP. Written as a list so a card carrying only one of them does not
    // print "+0" for the other — which is how a passive reads as broken.
    const o = def.onSpecialUse;
    const parts = [
      o.shields && `+${o.shields} shields`,
      o.dmg && `+${o.dmg} DMG`,
    ].filter(Boolean).join(" and ");
    if (parts) named("onSpecialUse", `Each Special use grants ${parts} (stacking).`);
    if (o.sp)
      named("onSpecialUse",
        `After each Special use: +${o.sp} SP for ${o.spRounds ?? 1} round${(o.spRounds ?? 1) === 1 ? "" : "s"}.`);
  }
  if (def.onCritDebuff)
    named("onCritDebuff", `Brutal: a basic CRIT saps ${def.onCritDebuff} DMG off the target's own attacks for the round.`);
  if (def.onCritBonus)
    named("onCritBonus", `On a CRIT, chain a bonus ${def.onCritBonus.hits}×${def.onCritBonus.dmg} CRIT strike at the same target — once per round.`);
  if (def.evadeVsSlower)
    named("evadeVsSlower", `Unpredictable: a slower attacker (lower SP) has only a 50% chance to hit it.`);
  if (def.summonSelfBuff)
    // THE CARD'S OWN NAME FOR IT, falling back to Luna's. This hardcoded "Ride
    // or Die" — one card's flavour welded into a generic renderer — so every
    // other carrier printed a name belonging to somebody else. Exactly the fault
    // already fixed on `alwaysHit`, which used to hardcode "Hot Shot".
    named("summonSelfBuff",
      `${def.passiveNames?.summonSelfBuff ?? "Ride or Die"}: enters play with `
      + `+${def.summonSelfBuff.dmg} DMG and +${def.summonSelfBuff.hp} HP.`);
  if (def.lure)
    named("lure", `Lure: on summon, attackers have −${def.lure.pct}% accuracy against it for ${def.lure.rounds} round${def.lure.rounds > 1 ? "s" : ""}.`);
  if (def.lowHpNova)
    named("lowHpNova", `Mega Push: once per game, the first basic it lands while below ${def.lowHpNova.belowHp} HP also deals ${def.lowHpNova.dmg} to every opponent and pushes them back ${def.lowHpNova.push}.`);
  if (def.salvageOnDeath)
    // THE CAP IS PART OF THE ABILITY. Without it the line reads as an unbounded
    // ramp off every death on the board, either side — which is what it would
    // be if `salvageMax` were not there, and is precisely why it is.
    named("salvageOnDeath",
      `Salvage: whenever any card dies, gain +${def.salvageOnDeath} max HP`
      + `${def.salvageMax ? ` — ${def.salvageMax} times in all.` : "."}`);
  if (def.deathHealAura)
    named("deathHealAura", `Blood Moon: when an opponent dies, heal it and all allies +${def.deathHealAura} HP.`);
  if (def.blockOnAllyDeath)
    named("blockOnAllyDeath", `when a${def.blockOnAllyDeath.element ? " " + def.blockOnAllyDeath.element : "n ally"} ally falls, the lowest-HP survivor gains BLOCK ${def.blockOnAllyDeath.block} for ${def.blockOnAllyDeath.rounds} round(s).`);
  if (def.boom)
    named("boom", `Boom: a time bomb — after ${def.boom.afterRounds} rounds it detonates for ${def.boom.dmg} DMG to every enemy, then dies.`);
  if (def.deathExplosion)
    named("deathExplosion", `On death: a final explosion — ${def.deathExplosion} DMG to every opponent on the board.`);
  if (def.spawnOnHitTaken) {
    // NO HARD-CODED NAME, and no "sprouts". This read `Acorn Drop: ... sprouts
    // N`, which is Oak's flavour welded into a SHARED renderer -- and `named`
    // only strips a leading name when it matches the card's OWN passiveName, so
    // the moment a second card took this field its face read "Call for Backup —
    // Acorn Drop: the first hit it takes each round sprouts 1 Officer." A police
    // car does not sprout, and it is not called Acorn Drop.
    //
    // The cap is stated too. `maxAlive` was silently missing here while the
    // sibling `onAllyHitSpawn` line right above prints it, so the same ceiling
    // was documented on one of Police Car's two spawn taps and not the other.
    const sp = def.spawnOnHitTaken;
    named(
      "spawnOnHitTaken",
      `${sp.oncePerRound ? "the first hit it takes each round" : "every hit it takes"} puts ${sp.count} ${getDef(sp.token).name} on the board${sp.maxAlive ? `, up to ${sp.maxAlive} at a time` : ""}.`,
    );
  }
  if (def.basicSplash)
    named(
      "basicSplash",
      `Rainstorm: basic attacks splash ${def.basicSplash} DMG to ${
        def.splashAll ? "every opponent adjacent to the target" : "one adjacent opponent"
      }.`,
    );
  if (def.lightOrbs)
    named("lightOrbs", `Life Cycle: each incoming hit is absorbed by a Light Orb that bursts at the attacker, then disappears. Every opponent death recharges one orb.`);
  if (def.onHitDeflect)
    // No name in the text: `named` prefixes the card's own (Eagon's Vision
    // Guard, Windsor's Right Through Me).
    named("onHitDeflect", `${def.onHitDeflect}% chance when hit to take half damage and deal that much back to the attacker.`);
  if (def.onOppSummonSelfBuff)
    named("onOppSummonSelfBuff", `King of the Wild: once per round, when an opponent is summoned, gain +${def.onOppSummonSelfBuff.shields} shields and +${def.onOppSummonSelfBuff.dmg} DMG for the round.`);
  if (def.weaponModes)
    named("weaponModes", `Power Grab: on move (once/round), cycle its Basic Attack Weapon — ${def.weaponModes.map((w) => `${w.name} ${w.dmg}×${w.hits}`).join(", ")}.`);
  if (def.roundTick?.rowAheadDmg)
    namedAny(["rowAheadDmg", "roundTick"],
      `End of round: deals ${def.roundTick.rowAheadDmg} DMG to opponents in the row directly ahead.`,
    );
  // `namedAny`, not a raw push: this was the one roundTick branch that appended
  // its line directly, so a card declaring `passiveNames.roundTick` for it had
  // that name silently dropped. Jolt was the only carrier, and Jolt does not
  // name it — so nothing surfaced until a second card did. The timing wording is
  // right and deliberate: `startBattle` applies this, not the Cleanup tick (see
  // the note beside `aoeStatus` in phases.ts).
  if (def.roundTick?.inRangeStatus)
    namedAny(["inRangeStatus", "roundTick"],
      // The POWER is printed when there is one. A DoT's number is the whole
      // point of it — "applies BURN for 2 rounds" reads as a status with no
      // size, and the two carriers of this differ exactly there (Bike burns
      // for 1, ELECTRIFIED carries 0 and is a mark rather than a tick).
      `When battle begins: applies ${def.roundTick.inRangeStatus.kind}${
        def.roundTick.inRangeStatus.power > 0 ? ` ${def.roundTick.inRangeStatus.power}` : ""
      } for ${def.roundTick.inRangeStatus.duration} round(s) to every opponent in range.`,
    );
  if (def.roundTick?.inRangeDmg)
    namedAny(["inRangeDmg", "roundTick"],
      `End of round: deals ${def.roundTick.inRangeDmg} DMG to every opponent in range${def.roundTick.inRangeDmgPen ? " (pierces shields)" : ""}.`,
    );
  if (def.roundTick?.selfShields)
    // The cap is a TOTAL — the tick stops once its shields reach it (phases.ts)
    // — and all six carriers declare one. Unprinted, Kore read as a reactor
    // that plates up forever.
    namedAny(["selfShields", "roundTick"],
      `Gains +${def.roundTick.selfShields} shield at the end of each round`
      + `${def.roundTick.selfShieldsMax != null ? ` (up to ${def.roundTick.selfShieldsMax})` : ""}.`);
  if (def.roundTick?.allyInRangeShields)
    namedAny(["allyInRangeShields", "roundTick"],
      `End of round: grants +${def.roundTick.allyInRangeShields} shield` +
      `${def.roundTick.allyInRangeShields === 1 ? "" : "s"} to every ally within range.`,
    );
  if (def.roundTick?.rootedBleed)
    namedAny(["rootedBleed", "roundTick"],
      `End of round: every ROOTed opponent takes BLEED ${def.roundTick.rootedBleed} for that round — `
      + "from any source of ROOT, and it neither stacks nor carries.",
    );
  if (def.roundTick?.topDmgInRangeStatus) {
    const s = def.roundTick.topDmgInRangeStatus;
    namedAny(["topDmgInRangeStatus", "roundTick"],
      `End of round: applies ${s.kind} for ${s.duration} round${s.duration === 1 ? "" : "s"} `
      + "to the highest-DMG opponent in range.",
    );
  }
  if (def.roundTick?.topDmgAllyForge) {
    const f = def.roundTick.topDmgAllyForge;
    const parts = [f.shields ? `+${f.shields} shield` : "", f.dmg ? `+${f.dmg} DMG` : ""].filter(Boolean);
    namedAny(["topDmgAllyForge", "roundTick"],
      `End of round: gives the highest-DMG ALLY in range ${parts.join(" and ")}, permanently`
      // The cap is printed. A permanent ramp whose ceiling is invisible reads as
      // unbounded, which is the one thing this number is not.
      + `${f.maxTicks ? ` — ${f.maxTicks} times in all.` : "."}`,
    );
  }
  if (def.roundTick?.healAlliesInRange)
    namedAny(["healAlliesInRange", "roundTick"],
      `End of round: heals every other ally within range +${def.roundTick.healAlliesInRange} HP.`,
    );
  // No "Seed Roll:" in the text — that is Acorn's name for this gait, and
  // `named` gives it back to Acorn; the other six carriers were wearing it.
  if (def.roundTick?.advance)
    named("roundTick", `Rolls ${def.roundTick.advance} slot${def.roundTick.advance === 1 ? "" : "s"} forward toward the enemy home at the end of each round (until blocked)`
      // THE WALL CLAUSE. A siege engine that will not move until your masonry
      // falls is telling the player what their gates are FOR, so it has to be
      // on the card rather than only in the log.
      + `${def.roundTick.advanceFromRound ? ` — not before round ${def.roundTick.advanceFromRound}` : ""}`
      + `${def.roundTick.advanceWhenWallsDown ? `${def.roundTick.advanceFromRound ? "," : " —"} and not at all while any of your walls still stand` : ""}.`);
  if (def.advanceOnBasic)
    named("advanceOnBasic", `after each basic attack it rolls ${def.advanceOnBasic} slot${def.advanceOnBasic === 1 ? "" : "s"} further toward the enemy home${def.keywords.TRAMPLE ? ", trampling a lighter opponent in the way" : ""}.`);
  // "In a random direction" is the whole point, so it is said plainly — a
  // passive that moves your card without saying it is unpredictable reads as a
  // bug the first time it happens.
  if (def.driftEachRound)
    named("driftEachRound", `Start of each round: the wind rolls it ${def.driftEachRound} space${def.driftEachRound === 1 ? "" : "s"} in a random direction.`);
  if (def.summonAdvance)
    named("summonAdvance", `On summon: rolls ${def.summonAdvance} slot${def.summonAdvance === 1 ? "" : "s"} forward toward the enemy home (until blocked).`);
  if (def.healReceivedMult && def.healReceivedMult !== 1)
    named("healReceivedMult", `Root Growth: all healing it receives is multiplied ${def.healReceivedMult}×.`);
  if (def.onTribeDeath)
    named("onTribeDeath", `whenever any ${def.onTribeDeath.tribe} dies, gains ${[def.onTribeDeath.dmg && `+${def.onTribeDeath.dmg} DMG`, def.onTribeDeath.hp && `+${def.onTribeDeath.hp} HP`, def.onTribeDeath.sp && `+${def.onTribeDeath.sp} SP`].filter(Boolean).join(" / ")} permanently.`);
  if (def.roundTick?.pokeParalyzedDmg)
    passives.push(
      `End of round: deals ${def.roundTick.pokeParalyzedDmg} DMG to a PARALYZED opponent in range.`,
    );
  if (def.shieldPerHitTaken)
    named("shieldPerHitTaken", 
      `Regenerative: at the end of each round, grows +${def.shieldPerHitTaken.shields} shield for every enemy hit it took that round${def.shieldPerHitTaken.maxShields ? ` (max ${def.shieldPerHitTaken.maxShields})` : ""}.`,
    );
  if (def.highSpeedImpact)
    named("highSpeedImpact", `High Speed Impact: +1 DMG for every point of SP above 10`
      + (def.highSpeedImpact.cap === undefined ? "." : `, up to +${def.highSpeedImpact.cap}.`));
  if (def.speedDmgTiered)
    named("speedDmgTiered", `Apex Predator: +1 DMG for every ${def.speedDmgTiered.per} SP above ${def.speedDmgTiered.above}.`);
  if (def.lurk)
    // A BASIC breaks cover — `basicAttack` strips the STEALTH — while firing the
    // Special from hiding does not, which is the whole reason to hold it.
    named("lurk", `Lurk: while hidden in STEALTH, +${def.lurk.dmg} DMG and +${def.lurk.sp} SP. Only a basic attack breaks STEALTH (Lurk ends); Bloody Waters' kill re-enters it.`);
  if (def.onHitRampUntilSpecial)
    named("onHitRampUntilSpecial", `Volcanic Fury: each landed basic grants +${def.onHitRampUntilSpecial} DMG, building until the Special is used (then it resets).`);
  if (def.stealthWhenIdle)
    named("stealthWhenIdle", "Hidden and untargetable while it stays still. Moving, attacking or using its Special gives that up for the rest of the round and all of the next — it hides again after a full round without acting.");
  if (def.hiveAbsorb) {
    // Name the CARD when the swarm is one card ("Living Beebots soak…"), the
    // tribe when it is a category. Reading the def is what keeps the line right
    // if the token is ever renamed.
    const who = def.hiveAbsorb.defId ? `${getDef(def.hiveAbsorb.defId).name}s` : `${def.hiveAbsorb.tribe}`;
    named("hiveAbsorb", `Living ${who} allies soak up to ${def.hiveAbsorb.pct}% of the damage aimed at this card, as far as their own HP stretches.`);
  }
  if (def.contagionAura)
    named("contagionAura", "Aura: while this card lives, every one of your Zombies that dies deals 2 DMG to each opponent beside it.");
  // The rekindle is a real ability with a real clock, and it was reaching the
  // player only as a line in the battle log. Cards advertise what they do.
  if (def.enchanter)
    named("enchanter", "Its weapon is never cold: at the start of every round it rekindles the enchantment it last chose, unless it is already holding one.");
  if (def.startsWithFreeSpecial)
    named("startsWithFreeSpecial", "Arrives with its Special already charged — the first cast is free.");
  if (def.vsTarget?.bonusDmg) {
    const vt = def.vsTarget;
    const who = [vt.tribe ? `${vt.tribe}s` : "", vt.maxHpFrom != null ? `anything with ${vt.maxHpFrom}+ max HP` : ""]
      .filter(Boolean)
      .join(" and ");
    named("vsTarget", `Basic attacks deal +${vt.bonusDmg} DMG against ${who}.`);
  }
  if (def.intimidate)
    named(
      "intimidate",
      `Aura: opponents ${def.intimidate.rows >= 99 ? "anywhere on the board" : `within ${def.intimidate.rows === 1 ? "one row" : `${def.intimidate.rows} rows`}`} whose DMG is lower than this card's CURRENT DMG lose ${def.intimidate.dmg} DMG from their basic attacks.`,
    );
  if (def.blindingStar)
    named("blindingStar", `Blinding Star (Aura): while it lives, every opponent's basic attacks have a ${BLINDING_STAR_MISS_PCT}% chance to miss.`);
  if (def.splashAura)
    // Phrased to PARALLEL `basicSplash` above when it is a flat number, because
    // that is what it now is — the same splash, granted to the whole team.
    // "Clips one extra adjacent target" describes the full-damage version
    // (Totem Spirit) and reads as something bigger than 1 damage.
    named(
      "splashAura",
      typeof def.splashAura === "number"
        ? `Aura: while it lives, allied basic attacks splash ${def.splashAura} DMG to ${
            def.splashAll ? "every opponent adjacent to their target" : "one adjacent opponent"
          }.`
        : `Aura: while it lives, allied basic attacks also clip one extra adjacent target for full damage.`,
    );
  if (def.statDropImmuneAura)
    // WEAKEN and nothing else — `applyStatus` refuses that one kind. "Stat
    // reduction" promised immunity to SP cuts and sapped attacks too.
    named("statDropImmuneAura", `Aura: while it lives, allies are immune to WEAKEN.`);
  if (def.purelightAura)
    named("purelightAura", `Purelight (Aura): while it lives, DAWN allies are immune to BLIND and their attacks pierce enemy EVASION.`);
  if (def.totemSpiritAura)
    named(
      "totemSpiritAura",
      `Aura: while it lives, allied basic attacks cannot miss — and they can target through STEALTH and into the enemy Home row from anywhere.`,
    );
  if (def.penWhileAlly)
    named("penWhileAlly", `Overcharge: its basic attacks gain PEN while an allied ${def.penWhileAlly.map((id) => getDef(id).name).join(" / ")} is on the board.`);
  if (def.blocksRangedChance) {
    const nm = def.passiveNames?.blocksRangedChance ?? "Rocky Force Field";
    passives.push(def.blocksRangedChance >= 100
      ? `${nm}: immune to Ranged attacks.`
      : `${nm}: ${def.blocksRangedChance}% chance to deflect a ranged attacker's hit.`);
  }
  if (def.critIfFaster)
    // "CAN crit", not "crit": being faster only makes the hit CRIT-eligible —
    // it still rolls the usual coin, and still needs a target with no shields.
    named("critIfFaster",
      `Hastened Assault: basic attacks can CRIT (50%, unshielded targets only) while faster than the target${def.healPerCrit ? `, healing +${def.healPerCrit} HP per crit` : ""}.`,
    );
  if (def.roundTick?.rootedDmg)
    passives.push(
      `Trapper — end of round: deals ${def.roundTick.rootedDmg} DMG to every ROOTed opponent, anywhere on the board.`,
    );
  if (def.roundTick?.aoeParalyzedDmg)
    passives.push(
      `End of round: deals ${def.roundTick.aoeParalyzedDmg} DMG to every PARALYZED opponent in range.`,
    );
  if (def.onHitByMelee?.doubleBurn || def.onHitByMelee?.burnRounds) {
    const h = def.onHitByMelee;
    const does = [
      h.doubleBurn && "doubles the BURN already on the attacker",
      h.burnRounds && `makes it burn ${rounds(h.burnRounds)} longer`,
    ].filter(Boolean).join(" and ");
    named("onHitByMelee", `Hot Hot: when hit by melee, ${does}.`);
  }
  if (def.burnBoost)
    named("burnBoost",
      `Hot Hot: its hits burn hotter. Scorch's BURN lands +${def.burnBoost.power} stronger and lasts ${rounds(def.burnBoost.rounds)} longer.`);

  if (def.tribeDmgAura)
    named("tribeDmgAura",
      `Aura: allied ${def.tribeDmgAura.tribe}s deal +${def.tribeDmgAura.dmg} DMG while this card lives.`,
    );
  if (def.summonScaleFromKin) {
    const k = def.summonScaleFromKin;
    const who = k.element ? `${k.element} ally` : "ally";
    const gains = [k.maxHp && `+${k.maxHp} max HP`, k.dmg && `+${k.dmg} DMG`].filter(Boolean).join(" and ");
    named("summonScaleFromKin", `On summon, ${gains} for every ${who} already on the board.`);
  }
  if (def.mounted)
    // NAMEABLE, like every other signature passive. This was a raw push, so a
    // card declaring a name for its mount had that name go nowhere — the same
    // fault as `summonSelfBuff`'s hardcoded "Ride or Die", one branch along.
    // Falls back to the plain "Mounted:" label when the card names nothing.
    named("mounted", (() => {
      // The mount's SP is stated because it is the half a player loses on a
      // dismount, and the stat panel gives no hint it was ever conditional.
      const body =
        `${def.mountedSp ? `+${def.mountedSp} SP from the mount, and it ` : "it "}`
        + `moves like a chess king — a diagonal step costs 1, not 2`
        + `${def.mountedSp ? " (both lost if it dismounts)." : " (lost if it dismounts)."}`;
      // A card that names its mount gets the name as the title; one that does
      // not keeps the generic label it always had.
      return def.passiveNames?.mounted
        ? body.charAt(0).toUpperCase() + body.slice(1)
        : `Mounted: ${body}`;
    })());
  if (def.dischargeRoundPower)
    named(
      "dischargeRoundPower",
      "End of round, the DMG it gained this round (from its kills) discharges into every opponent around it, then resets. No kill, no charge.",
    );
  if (def.electrifyOnHit)
    named("electrifyOnHit", `Its basic attack leaves a target with no status ELECTRIFIED (BOLT cards deal +${BOLT_VS_STATUS_DMG} DMG to it).`);
  if (def.basicLineReach)
    named(
      "basicLineReach",
      `Basic attacks reach up to ${def.basicLineReach} slots straight ahead, behind, or to either side (not diagonally). An enemy in the lane blocks it.`,
    );
  if (def.targetsOnSound)
    named("targetsOnSound", `Blind — it aims by sound. Its basic attack can only hit an enemy in king reach (right beside it) or one that MOVED this round; a stationary far enemy is silent and can't be targeted. Its board-wide Special is felt through the ground and ignores this.`);
  if (def.onlyAdjacentAttackers)
    passives.push(`Shadow: can only be attacked by adjacent opponents — ranged shots from afar miss.`);
  if (def.firstStrikeBonus && def.firstStrikeEnemySideOnly)
    named("firstStrikeBonus", `On the enemy battlefield: +${def.firstStrikeBonus} DMG on the first strike against each opponent.`);
  // What a broken shield does, in one place. It used to live INSIDE the
  // summonSelfShields branch, so a card that breaks a shield it did not raise on
  // summon — Velvolt Knight, Bastion — printed nothing at all about the payoff
  // its whole design is built on.
  const sb = def.onShieldBreak;
  let breakClause = "";
  if (sb) {
    const gains: string[] = [];
    if (sb.dmg) gains.push(`+${sb.dmg} DMG`);
    if (sb.sp) gains.push(`+${sb.sp} SP`);
    if (sb.status)
      breakClause = `${sb.status.kind}s the attacker${sb.status.duration ? ` for ${rounds(sb.status.duration)}` : ""}`;
    else if (gains.length) breakClause = `gains ${gains.join(" / ")} permanently`;
  }
  if (def.summonSelfShields)
    named(
      "summonSelfShields",
      `On summon, raises a ${def.summonSelfShields}-shield barrier${breakClause ? `; when it breaks, ${breakClause}` : ""}.`,
    );
  else if (breakClause)
    named("onShieldBreak", `The first time its shields are broken, it ${breakClause}.`);
  if (def.summonFog)
    named("summonFog", `On summon, fog rolls over your battlefield for ${rounds(def.summonFog)} — every enemy basic aimed at your cards has a ${MISTY_FOG_MISS_PCT}% chance to whiff (flat, no status).`);
  if (def.roundTick?.selfHpCost)
    named("selfHpCost", `Each round it pays ${def.roundTick.selfHpCost} of its own HP to do so (never lethal).`);
  if (def.roundTick?.spawnTriggerAt && def.special)
    named(
      "spawnTriggerAt",
      `Every ${def.roundTick.spawnTriggerAt} raised, ${def.special.name} fires free.`,
    );
  if (def.roundTick?.spawnMaxAlive)
    named(
      "spawnMaxAlive",
      `It won't raise another while ${def.roundTick.spawnMaxAlive} of its bodies still stand — clear one before it breeds again.`,
    );
  if (def.roundTick?.wardAllies)
    passives.push(`Radiant Ward: each round, allies get a barrier that absorbs the next negative status.`);
  if (def.roundTick?.cleanseAllies)
    passives.push(`Crowned: cleanses all negative statuses from allies each round.`);
  if (def.special?.params?.freeRecastOnKill)
    passives.push(
      `On Kill, its Special recasts free next round (ignores cost & cooldown).`,
    );
  // Through `named`, not a raw push: Hunter's Trapper, Scorch's Wildfire and
  // Velvolt Knight's Live Current all name their on-summon half in the data, and
  // the name was silently dropped here — so the same ability appeared once
  // titled and once anonymous, which read as two unrelated passives.
  if (def.onSummon) named("onSummon", withSelfCloak(def.onSummon, describeOnSummon(def.onSummon, def.vsTarget, def.element)));
  if (def.onDeath) {
    const od = def.onDeath;
    const parts: string[] = [];
    // The range gate is the difference between "never kill it" and "kill it from
    // two slots away", so it has to be on the card, not just in the code — and
    // it rides the clauses aimed at the KILLER, because those are the only ones
    // it gates (`reachable` in combat.ts). It used to trail the whole line, so
    // Aerostat's Burst read as a STUN that needed its killer close, when the
    // STUN always fires and it is the 6 back that needs the killer within 2.
    // Stated as the number the engine measures: 1 for melee, RANGED_REACH else.
    const deathReach = def.attackType === "Melee" ? 1 : RANGED_REACH;
    const gate = od.inRangeOnly
      ? ` if the killer is within ${deathReach} space${deathReach === 1 ? "" : "s"}` : "";
    if (od.inRangeDmg)
      parts.push(`deals ${od.inRangeDmg} damage to every opponent within its reach`);
    // Only claim damage when there IS damage — WarPhant carries dmg 0 purely to
    // hang a spawn off, and read as "deals 0 damage back to its killer".
    if (od.dmg > 0)
      parts.push(
        od.rowAhead
          ? `blasts the enemy row ahead for ${od.dmg}${od.pen ? " (PEN)" : ""}`
          : `deals ${od.dmg}${od.pen ? " piercing" : ""} damage back to its killer${gate}`,
      );
    if (od.spawnToken)
      parts.push(
        `raises ${od.spawnToken.count} ${getDef(od.spawnToken.token).name}${od.spawnToken.count > 1 ? "s" : ""}`,
      );
    if (od.aoeDmg) parts.push(`bursts for ${od.aoeDmg} DMG to every opponent`);
    if (od.boardBlast)
      parts.push(
        `explodes for ${od.boardBlast.dmg} DMG to every card ` +
          (od.boardBlast.radius === undefined
            ? "on the board"
            : od.boardBlast.radius === 1
              ? "beside it"
              : `within ${od.boardBlast.radius} squares`) +
          (od.boardBlast.exceptElement ? ` except ${od.boardBlast.exceptElement}` : ""),
      );
    if (od.farRowStatus) parts.push(`applies ${od.farRowStatus.kind} ${od.farRowStatus.power} to opponents in their far row for ${rounds(od.farRowStatus.duration)}`);
    if (od.roundEndAoe) parts.push(`calls down a meteor — ${od.roundEndAoe} DMG to every opponent at the end of next round`);
    if (od.passEnchant) parts.push("hands its armed Enchantment to the ally with the highest DMG");
    if (od.frightenInRange) parts.push(`FRIGHTENs nearby enemies for ${rounds(od.frightenInRange)}`);
    // ADJACENT, whatever the card's own reach: the burst catches the squares
    // around where it fell (chebyshev 1, combat.ts), and fires however it died.
    if (od.inRangeStatus)
      parts.push(`bursts open — ${od.inRangeStatus.kind} for ${rounds(od.inRangeStatus.duration)} on every adjacent opponent`);
    if (od.allyTribeBuffDmg)
      parts.push(`gives surviving ${od.allyTribeBuffDmg.tribe}s +${od.allyTribeBuffDmg.dmg} DMG permanently`);
    if (od.killerStatus)
      parts.push(
        `leaves its killer with ${od.killerStatus.kind} ${od.killerStatus.power} for ${rounds(od.killerStatus.duration)}${gate}`,
      );
    if (parts.length) named("onDeath", `On death, ${parts.join(" · ")}.`);
  }
  // ── passives that previously rendered NOTHING at all ──────────────────────
  if (def.meleeBonusDmg)
    named("meleeBonusDmg", `Basic attacks hit an ADJACENT target for +${def.meleeBonusDmg} DMG.`);
  if (def.onEnterEnemySide)
    named(
      "onEnterEnemySide",
      `On moving onto enemy ground: deal ${def.onEnterEnemySide.dmg}${def.onEnterEnemySide.pen ? " piercing" : ""} DMG to an opponent in range.`,
    );
  if (def.onEnterMidRow)
    named("onEnterMidRow", `On moving into a Mid row: gain +${def.onEnterMidRow.shields} shield.`);
  // Once per ATTACK on each target, not per hit: the shove sits at the end of
  // `resolveHit`, after the whole volley has landed. Zephyra's three jabs move
  // a body one slot, not three.
  if (def.onHitPush)
    named("onHitPush", def.onHitPush >= 5
      ? "Each attack that lands blows the target all the way back to its own Home row (as far as open slots allow)."
      : `Each attack that lands shoves the target back ${def.onHitPush} slot${def.onHitPush === 1 ? "" : "s"} (if open).`);
  if (def.roundTick?.enemyHomeRowStatus) {
    const st = def.roundTick.enemyHomeRowStatus;
    // Keyed on `roundTick`, which is what the DATA declares (Scorch names its
    // Wildfire that). Looking up "enemyHomeRowStatus" found nothing, so the
    // line rendered anonymous while the on-summon half carried the title — one
    // ability appearing as two, which is the shape this whole pass is removing.
    named(
      "roundTick",
      `The enemy Home row stays alight: each round it applies ${st.kind}${st.power ? ` ${st.power}` : ""} for ${st.duration} rounds to everything standing there.`,
    );
  }
  if (def.roundTick?.aoeElectrifiedDmg)
    named(
      "aoeElectrifiedDmg",
      `End of round: deals ${def.roundTick.aoeElectrifiedDmg} DMG to every ELECTRIFIED opponent in range.`,
    );
  // ALL of them: `applyStatus` refuses every kind on these cards before it even
  // asks whether the status is negative, so a granted STEALTH fizzles too.
  if (def.statusImmune) named("statusImmune", "Immune to all statuses.");
  if (def.ignoresHomeRule)
    named("ignoresHomeRule", "Can target the enemy Home row from anywhere.");
  // A MISS CHANCE THE CARD OWNS. Havoc buys its board-wide reach with a shakier
  // hand rather than with stats, and that half was invisible — the player saw
  // the reach and none of the price.
  if (def.basicMissPct)
    named("basicMissPct",
      `Its basic attacks are wild: each hit has a ${def.basicMissPct}% chance to miss.`);
  // EMPLACED. A card that cannot move at all is the single most important thing
  // to know about how to play around it, and it was nowhere on the face.
  if (def.holdsPosition)
    named("holdsPosition", "It never moves from where it stands.");
  // The ceiling on banked max HP (Violet). Same argument as Salvage's cap: a
  // bounded ramp whose bound is unprinted reads as an unbounded one.
  if (def.maxHpCap)
    named("maxHpCap", `Its own max HP cannot be banked past ${def.maxHpCap} (auras still stack on top).`);
  if (def.fullBoardBasic)
    named("fullBoardBasic", "Its basic attack reaches the whole board — bodies in the way still block the shot.");
  if (def.special?.ranged)
    passives.push("Its Special reaches any slot on the board.");
  // ANTI-AIR SAID NOTHING, on any of the dozen-plus Specials that carry it.
  // `antiAir` lifts the FLYING dodge for one ability — the answer a Melee card
  // needs to a flier it otherwise cannot touch at all — and the only way to find
  // out a card had it was to try. Drakonbane is the case that made this obvious:
  // it exists to kill Dragons, two of the biggest Dragons now fly, and its
  // Special has reached them since the day they got wings while its face said
  // nothing about it.
  //
  // Only when the Special is not already `ranged`: a Special that reaches the
  // whole board was never subject to the melee FLYING limit, so saying it can
  // hit fliers there is a second sentence for a rule the line above covers.
  if (!def.special?.ranged && Number(def.special?.params?.antiAir ?? 0) > 0)
    passives.push("Its Special can strike FLYING opponents, which its melee cannot reach.");

  // ── Previously undescribed passives ────────────────────────────────────────
  // These all had real mechanical effects but no card text, so the only way to
  // learn what a card did was to read the source. Wording matches the ACTUAL
  // behaviour, which in a few cases differs from the type comments: aoeDmg,
  // aoeStatus and pushEnemies hit the whole enemy board, not just what's in
  // range.
  if (def.summonSpawn) {
    const { token, count, adjacentOnly, spawnRadius } = def.summonSpawn;
    const tokName = (() => { try { return getDef(token).name; } catch { return "token"; } })();
    named(
      "summonSpawn",
      `On summon: brings ${count} ${tokName}${count > 1 ? "s" : ""} onto the board${adjacentOnly ? ", right beside it" : spawnRadius ? `, within ${spawnRadius} spaces of it` : ""}.`,
    );
  }
  // Neither of these produced a line of any kind — not an unnamed one either.
  // A card entering play wearing another card's face is the single most
  // surprising thing that can happen to a player, and it was undocumented.
  if (def.disguise)
    named(
      "disguise",
      `Enters play disguised as ${(() => { try { return getDef(def.disguise.as).name; } catch { return "another card"; } })()}. When the disguise is killed it does not die — it reverts to its true form at full HP${def.disguise.strikeKillerOnReveal ? " and casts its Special at whoever unmasked it, free" : ""}.`,
    );
  if (def.onOpponentDeath)
    named("onOpponentDeath", `Whenever an opponent dies, deals ${def.onOpponentDeath.dmg} DMG to the closest remaining foe.`);
  if (def.alwaysHit) {
    // The card's OWN name for it when it has declared one. This line used to
    // hardcode "Hot Shot", which meant a card naming the passive something else
    // had that name printed nowhere — Lassos only got away with it because
    // "Deadeye" also sits on its vsStatus line, and Umbranova's "Coronal" had
    // no second home to hide in. The sweep that checks every declared passive
    // name reaches the card face is what caught it.
    const nm = def.passiveNames?.alwaysHit ?? "Hot Shot";
    passives.push(`${nm}: its attacks never miss — ignores its own BLIND and the target's EVASION.`);
  }
  if (def.basicHealsAllies)
    passives.push("Its basic attack can be aimed at a wounded ally to heal them for its DMG instead of striking.");
  if (def.basicShieldsAllies)
    named("basicShieldsAllies", `Ice Armor: ${def.hits > 1 ? "each shot of its basic attack" : "its basic attack"} can be aimed at an ally in reach instead — +${def.basicShieldsAllies.shields} shields per shot.`);
  if (def.basicHealsTeam)
    named("basicHealsTeam", `Raising Star: a landed basic attack also heals every ally +${def.basicHealsTeam} HP.`);
  if (def.idleBuff)
    named("idleBuff", `Liquid Serenity: on a round it doesn't attack, heals +${def.idleBuff.heal} and gains +${def.idleBuff.dmg} DMG next round.`);
  if (def.pullOnAttack)
    named("pullOnAttack", `Harpoon Hook: a landed basic drags the struck enemy ${def.pullOnAttack} slot${def.pullOnAttack > 1 ? "s" : ""} toward it.`);
  if (def.reelOnAttack)
    named("reelOnAttack", `Tentacle Reel: a landed basic reels the struck enemy ${def.reelOnAttack} slot${def.reelOnAttack > 1 ? "s" : ""} toward it, from any side.`);
  if (def.healPerHit)
    named("healPerHit", `Liquification: heals ${def.healPerHit} HP for every basic hit it lands.`);
  if (def.onAllyHitShield)
    named("onAllyHitShield", `the first time each ally is hit, gives that ally +${def.onAllyHitShield} shield.`);
  if (def.summonScaleFromEnemy) {
    const sc = def.summonScaleFromEnemy;
    const gains = [sc.dmg && `+${sc.dmg} DMG`, sc.maxHp && `+${sc.maxHp} max HP`].filter(Boolean).join(" and ");
    passives.push(`Brightest Warrior: on summon, gains ${gains} for every ${sc.per} max HP the toughest opponent has.`);
  }
  if (def.furyBelowHp)
    named("furyBelowHp", `Below ${def.furyBelowHp.hp} HP it attacks for +${def.furyBelowHp.dmg} DMG.`);
  if (def.weakBelowHp)
    named("weakBelowHp", 
      `Below ${def.weakBelowHp.hp} HP its basic attacks are weakened${def.weakBelowHp.dmgMult === 0.5 ? " to half damage" : ` (×${def.weakBelowHp.dmgMult} DMG)`}.`,
    );

  if (def.windWarp)
    named(
      "windWarp",
      "Moves to any open slot on the board, at any distance — but still cannot cross from its own Home row to the enemy's in one move.",
    );
  if (def.diesAfterAttacking)
    named("diesAfterAttacking", "A one-shot: it dies at the end of any round it attacks.");

  return passives;
}

/** Only what makes THIS card different — everything `describePassives` returns
 *  minus the shared rules it opens with. */
/** How a Talent's prose opens in `describePassives`.
 *
 *  Exported because the card face draws the Talent as its own SECTION now —
 *  header, pill and text, exactly like a Special — and would otherwise print it
 *  twice, once properly and once buried in the passive list. A shared constant
 *  rather than the string typed out in both places, which is how the two would
 *  drift the first time the wording changed. */
export const TALENT_LINE_PREFIX = "Talent (free · once per game) — ";

/** A Talent's EFFECT, with the boilerplate opener trimmed off.
 *
 *  24 of the 28 talent texts begin "Once per game, free:" or "Once per game:"
 *  — which is the half every surface was already saying for itself, in a pill,
 *  a prefix or a parenthetical. Both forms are trimmed; the `free` is optional
 *  because four of them leave it out. So the card face read "Talent / Once per game, free: drag up
 *  to 3 opponents…", and the battle prompt solved the repetition by dropping
 *  the WRONG half: "Eye of the Gyre (Talent · free, once per game) — press
 *  Confirm to use it. There is no second one." — a description with no
 *  description in it, on the one screen where the player has to decide whether
 *  to spend a thing they get once.
 *
 *  Leading capital restored, so the remainder still opens a sentence. The four
 *  talents that carry no opener at all (Dartfrog, Hawk, Golden Eagle,
 *  Jellyfish) pass through untouched, which is why this trims a KNOWN prefix
 *  rather than assuming every text starts the same way. */
export function talentEffect(text: string): string {
  const out = text.replace(/^once per game(,?\s*free)?\s*:?\s*/i, "").trim();
  return out ? out[0].toUpperCase() + out.slice(1) : text;
}

export function describeOwnPassives(def: CardDef): string[] {
  return describePassives(def).slice(describeSharedPassives(def).length);
}

/** The card as THIS body plays it. A token raised at a fraction of its card
 *  lands with its raiser's arrival number (`CardInstance.arrivalDmg`), so its
 *  on-summon line reads that one: Kloud's storm says 8, not the Hurricane's 15. */
export function liveDef(card: CardInstance): CardDef {
  const def = getDef(card.defId);
  const os = def.onSummon;
  if (card.arrivalDmg == null || os?.params?.dmg == null) return def;
  return { ...def, onSummon: { ...os, params: { ...os.params, dmg: card.arrivalDmg } } };
}

// Plain-language blurb for each status kind, shown under a card's active effects.
export const STATUS_TEXT: Record<StatusKind, string> = {
  ROOT: "Rooted — can't move.",
  BLEED: "Bleeding — takes damage each round.",
  // Its POWER to HP, straight past shields, AND two shields melted a tick
  // (the DOT loop in phases.ts). "A shield, then HP" described neither half.
  BURN: "Burning — loses HP equal to its BURN each round, straight past shields, and melts 2 shields a tick.",
  SCALD: "Scalded — takes damage each round.",
  DOT: "Damaged over time each round.",
  // HALVES WHAT IT DEALS, not what it takes. This read "takes half damage
  // dealt", which is the opposite AND reads as a benefit — the one status text
  // a player might have been happy to see. `effectiveDmg` (state.ts) applies
  // the halving to the frozen card's own output.
  //
  // ...and only to its BASICS, like WEAKEN and BLIND below: `effectiveDmg` and
  // the accuracy rolls are what a basic reads, while a Special prints its own
  // number and never rolls for BLIND. The rules book already said so; these
  // three did not.
  FREEZE: "Frozen — SP 0, and its basic attacks deal half damage.",
  STUN: "Stunned — can't act.",
  WEAKEN: `Weakened — its basic attacks deal ${WEAKEN_PCT_PER_STACK}% less damage per stack (compounding, max ${WEAKEN_MAX_STACKS}). Re-applying deepens it instead of refreshing.`,
  // The cutoff is SP_SLOW_MAX, not a hardcoded 7. It said 7 while the constant
  // has been 5, so SP 6-7 cards were being slowed by a card that told the
  // player they were immune. Derived now, so the next change to the SP curve
  // cannot desync the text from it.
  //
  // The coin is on the BASIC, not the turn: a paralysed card still fires its
  // Special (basicAttack is the only place PARALYZE rolls). "Skip its action"
  // told the player the Special was off the table too.
  PARALYZE: `Paralyzed — each turn, a 50% chance it loses its basic attack — rolled as its turn starts, so you know before you choose (Specials still fire), and it moves only 1 space (no effect on movement at SP ${SP_SLOW_MAX} and under).`,
  MUTED: "Muted — can't fire its Special.",
  SLEEP: "Asleep — can't act until it wakes.",
  // Not just "forward": `canMove` refuses a FRIGHTENED card every move.
  FRIGHTEN: "Frightened — retreats a slot and can't move at all.",
  BLIND: "Blinded — each basic hit has a 50% chance to miss.",
  SEAL: "Bluflamed — cannot be healed.",
  ELECTRIFIED: "Electrified — BOLT cards deal +1 DMG to it.",
  STEALTH: "Stealthed — can't be targeted until it attacks this round; hides again next round.",
  EVASION: "Evasive — 50% chance to dodge each hit.",
};
