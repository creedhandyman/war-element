// War Element — engine types. Pure data, no React.

/** The four suits. Dealt per match and carrying the AI personality that seat
 *  plays — the styles themselves live in `suits.ts`, which imports this.
 *  Declared HERE because this file imports nothing on purpose, and the state
 *  has to name the type. */
export type Suit = "spade" | "club" | "heart" | "diamond";

/** How much of the game the AI opponent knows — the profiles themselves live in
 *  `skill.ts`, which imports this. Declared HERE for the same reason `Suit` is:
 *  this file imports nothing, and the state has to name the type. */
export type AiSkill = "learning" | "steady" | "sharp";

/** Four seats exist; a match uses as many as it seats. `GameState.seats` is
 *  the list actually playing, in turn order — two for every mode that shipped
 *  before Domination, up to four for that one.
 *
 *  Widened rather than parameterised because a seat is an IDENTITY here, not an
 *  index: cards, slots and captures all carry one, and they are compared, keyed
 *  and serialised by it everywhere. */
export type PlayerId = "P1" | "P2" | "P3" | "P4";

/** Every seat that exists, in seating order. NOT the seats in a given match —
 *  read `GameState.seats` (or `seatsOf`) for that. */
export const ALL_SEATS: readonly PlayerId[] = ["P1", "P2", "P3", "P4"];

export type Element =
  | "LEAF"
  | "AQUA"
  | "PYRO"
  | "BORE"
  | "GALE"
  | "BOLT"
  | "DUSK"
  | "DAWN"
  // The ninth, and the only one that is not a force of nature: VOID is what is
  // left when one is taken away. Black, one-eyed, and native to the Tower.
  | "VOID";

export type CardClass =
  | "Assassin"
  | "Warrior"
  | "Tank"
  | "Ranger"
  | "Mage"
  | "Support";

export type AttackType = "Melee" | "Ranged";

export type Keyword =
  | "CRIT"
  | "PEN"
  | "FLYING"
  | "STEALTH"
  | "LIFESTEAL"
  | "REGEN"
  | "BLOCK"
  | "REFLECT"
  | "EVASION"
  | "DRAIN"
  | "TRAMPLE";

/** Prism's four single-use weapon buffs. Each is spent by the next basic
 *  attack the holder makes, and only one can be armed at a time. */
export type EnchantMode = "freezing" | "burning" | "sleeping" | "sharpen";

export type StatusKind =
  | "ROOT"
  | "BLEED"
  | "BURN"
  | "SCALD"
  | "DOT" // generic, element-free
  | "FREEZE"
  | "STUN"
  | "WEAKEN"
  | "PARALYZE"
  | "MUTED"
  | "SLEEP"
  | "FRIGHTEN"
  | "BLIND"
  | "SEAL" // Bluflame (Sarra): cannot be healed while sealed
  /** Electrified (Jolt): inert on its own — it exists to BE a status, so BOLT's
   *  Electrify aura (+1 DMG vs any statused target) picks the marked card up. */
  | "ELECTRIFIED"
  // Buff statuses — a temporary grant of the like-named keyword, ticked down at
  // Cleanup (Dive Bomb → STEALTH, Shadow Charge → EVASION).
  | "STEALTH"
  | "EVASION";

/** Negative statuses — the ones Radiant Ward absorbs and Crowned cleanses.
 *  (STEALTH/EVASION are self-buffs and are excluded.) */
export const NEGATIVE_STATUSES: StatusKind[] = [
  "ROOT", "BLEED", "BURN", "SCALD", "DOT", "FREEZE", "STUN", "WEAKEN",
  "PARALYZE", "MUTED", "SLEEP", "FRIGHTEN", "BLIND", "SEAL", "ELECTRIFIED",
];

export interface StatusEffect {
  kind: StatusKind;
  duration: number; // rounds remaining; ticks down in Cleanup
  power: number; // DOT damage per round / stat delta; 0 when N/A
  source: Element;
  /** STEALTH only: the card has attacked since this cloak last hid it, so it
   *  is in the open for the rest of the round — the STEALTH keyword's rule
   *  (owner, 2026-10-04: "the stealth should all be the same as the keyword").
   *  Set by `revealStealth` on every attack, cleared at Cleanup and by a fresh
   *  grant. Read through `isStealthed`. */
  revealed?: boolean;
}

export interface SpecialDef {
  name: string;
  cost: number; // paid from the MAGIC pool in Battle Phase
  handler: string; // key into the handler registry in combat.ts
  params?: Record<string, number | string>;
  /** "self" = the caster is the only target. Use it for Specials whose handler
   *  ignores `targets` entirely (empower, spawn, burrow); marking those "ally"
   *  makes the UI demand a pick from every ally on the board for an effect that
   *  never touches them. */
  targetSide: "enemy" | "ally" | "self";
  /** This special reaches like a Ranged attack (any slot) even on a Melee
   *  card — for "hit anywhere on the board" specials. */
  ranged?: boolean;
  /** Rounds locked out after firing. Omit for the standard 1-round floor;
   *  a card may print a longer cooldown (2/3/5). */
  cooldown?: number;
  /** Talent mode: the Special is FREE and fires only ONCE per game (no magic
   *  cost, no cooldown, gone after one use). Used when an Epic is demoted to
   *  Rare — its Special becomes a one-shot Talent. Reuses `card.talentUsed`. */
  talent?: boolean;
  text: string; // human-readable card text
}

/** Status a basic attack applies. Optional gating restores the printed
 *  "50% chance", "first time only", or "on the 2nd hit" riders. */
export interface OnHitStatusDef {
  kind: StatusKind;
  duration: number;
  power: number;
  chance?: number; // 0–100; omit = always
  firstHitOnly?: boolean; // only the first basic hit vs a given target each round
  onSecondHit?: boolean; // only from the 2nd+ basic hit vs a target in a round
  /** ADD this power onto an existing same-kind status instead of replacing it
   *  (Thorn's cumulative BLEED — each basic deepens the wound). */
  stack?: boolean;
  stackCap?: number; // ceiling for the stacked power
}

/** Thorns / retaliation when this card is hit by a MELEE attacker. */
export interface OnHitByMeleeDef {
  /** Answer RANGED attackers too (Windsor's Right Through Me, Jolt's
   *  Electrifying). Default false keeps the classic melee-only thorns. */
  anyAttacker?: boolean;
  chance?: number; // 0–100; omit = always — gates the WHOLE retaliation
  dmg?: number; // direct damage back to the attacker
  pen?: boolean;
  status?: { kind: StatusKind; duration: number; power: number };
  /** A SECOND status with its own roll (Sand Trap: the rot always, the sleep
   *  half the time). Deliberately not `chance` + `status`: that one gates the
   *  entire retaliation, so putting the odds there would have made the damage
   *  a coin flip too — which is a different card. */
  chanceStatus?: { kind: StatusKind; duration: number; power: number; chance: number };
  doubleBurn?: boolean; // Hot Hot (Ingit): double the attacker's BURN power
  burnRounds?: number; // Hot Hot (Ingit): ...and add N rounds to that BURN
  spDrain?: number; // Fountain (Oxin): sap N SP from the melee attacker
}

/** Fires when this card's basic/special attack KILLS an enemy (per kill). */
export interface OnKillDef {
  /** Death Roll (Crock): drag the kill under and surface in its square — the
   *  passive form of Falcon Punch's `takeSpotOnKill`. Skipped when the square
   *  is already filled or the ground is closed, like every other take-the-spot. */
  takeSpot?: boolean;
  buffDmg?: number; // permanent +DMG (stacks)
  /** CEILING on that stack. Every other ramp in this file has one — `packDmg`,
   *  `momentum`, `vsFrozenRamp`, `onHitSpawn`, `spawnToken.maxAlive` — and an
   *  uncapped +DMG per kill was the odd one out rather than a decision. Absent
   *  = uncapped, so the fourteen cards carrying buffDmg 1-2 are unchanged.
   *  Counted against `dmgBonus`, the permanent-stack field, so auras and
   *  round-scoped buffs neither fill the cap nor are limited by it. */
  buffDmgMax?: number;
  buffDmgRound?: number; // +DMG for the rest of the round
  buffSp?: number; // permanent +SP
  buffHits?: number; // permanent +1 basic hit (stacks)
  buffMaxHp?: number; // permanent +max HP (Pyrogon)
  healSelf?: number; // heal self N
  gainShields?: number;
  /** CEILING on the shields `gainShields` can bank over a game, like
   *  `buffDmgMax` for DMG. Every shield point takes that much off EVERY hit, so
   *  an uncapped shield-per-kill snowballs into a body nothing can hurt:
   *  Badlands Bandits measured a peak of 38. Absent = uncapped. */
  gainShieldsMax?: number;
  aoeDmg?: number; // deal N to every reachable enemy
  blindInRange?: number; // Star Blaster (Zenith): BLIND every opponent touching the card it killed, N rounds
  /** Ember Splash (Ash Boar): BURN every opponent touching the card it killed —
   *  Star Blaster's shape with fire in it. */
  burnSplash?: { power: number; rounds: number };
  /** Perpetual Fog (Driftwraith): a kill cloaks it (and same-row same-element
   *  allies) in STEALTH for N rounds. */
  grantStealth?: number;
  /** Powertrip (Voltogon): deal N to every ELECTRIFIED enemy (= carrying any
   *  status, the BOLT proxy), at most once per round. */
  aoeDmgElectrified?: number;
  /** Harvester (Wedded Wraith): every kill raises another token. */
  spawnToken?: { token: string; count: number; maxAlive?: number; everyNKills?: number };
  /** Quadruple Strike (Birch): on a kill, hit the CLOSEST surviving enemy for
   *  dmg×hits (a shield-shredding follow-up, distinct from aoeDmg's spray). */
  nearestVolley?: { dmg: number; hits: number };
  /** `everyNKills`: raise one only on every Nth kill, not on all of them.
   *
   *  The DETERMINISTIC form of "sometimes". Void Tower requires its bosses to
   *  roll no dice (`chanceProblems` pins it, and the design doc replaced its own
   *  50% rolls with deterministic effects for exactly this reason), so a
   *  chance-based pack is not available here — but "every other kill" gives the
   *  same every-so-often feel and stays readable: the player can count it. */
  /** Infinite Serpent (Hydrogon): on a kill, snipe the LOWEST-HP surviving
   *  opponent for `lowestHpDmg` — the serpent finishes the weak. */
  lowestHpDmg?: number;
  /** ...and then CLOSE on it (Sapphire's Vaporizer). The killer steps into the
   *  square directly in front of the card it just sniped — one slot back from
   *  the prey, on the killer's own side — so the poke is an opening move rather
   *  than a parting shot.
   *
   *  Only with `lowestHpDmg`, since the prey is the one that shot picks. The
   *  destination is measured BEFORE the damage lands, so a prey that dies to the
   *  poke still decides where the killer ends up; the move is then skipped if
   *  that square is occupied or captured, the same way `takeSpotOnKill` and
   *  `retreatHome` refuse to phase through a body. */
  closeOnPrey?: boolean;
  coinBonusDmg?: number; // coin flip: +this or +this−1 permanent DMG
  /** King of Sunfall Harbor (Scallywag): a coin flip between two DIFFERENT
   *  stats — armour or teeth — where coinBonusDmg only ever chooses between two
   *  sizes of the same one. Both permanent, both stacking with every kill.
   *
   *  Its own field rather than a flag on coinBonusDmg because the two answer
   *  different questions: BlackBeard's coin is "how much DMG", this one is
   *  "which stat", and folding them together would make either card's number
   *  ambiguous to read off the data. */
  coinShieldOrDmg?: { shields: number; dmg: number };
  /** Level Up (Super Squad): a kill raises ONE stat by this much, chosen at
   *  random from DMG, max HP and SP. Permanent, and it stacks with every kill.
   *
   *  THREE stats, not four. Shields are excluded because they are worth two
   *  points of the stat budget (`dmg*hits + hp + shields*2 + sp`) where HP and
   *  SP are worth one, and folding them in would have made a quarter of the
   *  rolls silently worth double. `buffHits` is excluded for the same reason,
   *  harder: it multiplies the whole line and is worth `dmg` points.
   *
   *  THE ROLL IS NOT EVEN ON A MULTI-HIT CARD, and the first version of this
   *  comment claimed it was. A DMG roll is worth `hits` budget points, so it is
   *  even only on the members that strike once - worth 2 on Bluejay, Thunder
   *  and Stormcaller, and 4 on FireFly (2x4).
   *
   *  WHAT LEVEL UP ACTUALLY REACHES, over 1,568 matches - grants taken per
   *  appearance where it fired at all (mean / worst):
   *
   *    Bluejay 2.5/6 · Thunder 2.0/6 · Cloudburst 2.4/6 · Dynomight 2.0/6
   *    Fallow 1.8/5 · Dynamo 1.4/5 · FireFly 2.0/5 · Voltedge 1.4/4
   *    Chopper 1.5/4 · Stormcaller 1.4/3 · Ricochet 1.0/2 · ThunderCat 1.1/2
   *    Dyna 1.1/2
   *
   *  The whole tribe lives in a 2-6 band and NOTHING runs away with it -
   *  including FireFly, whose 4x multiplier barely matters because it rarely
   *  lives to collect on it.
   *
   *  A PREVIOUS VERSION OF THIS TABLE WAS MEASURED WRONG and named Cloudburst
   *  (18) and Bluejay (16) as runaways. It summed `dmgBonus + maxHp gain +
   *  spBonus`, which is EVERY permanent-stack source on the card rather than
   *  this one - GALE's Zephyr feeds spBonus by itself, and Storm's Supercell
   *  writes all three every round. The cards that looked like outliers were the
   *  cards with OTHER growth. That is the whole reason `levelUps` is its own
   *  counter on CardInstance: the honest instrument had to exist before the
   *  question could be answered.
   *
   *  Left as printed because it was MEASURED rather than argued: the canonical
   *  harness, 5,600 matches, run twice in one process with Ricochet, ThunderCat,
   *  Storm and Dynamo carrying Level Up and then not, put BOLT at +0.4 - inside
   *  the +/-2.6 confidence interval, i.e. nothing. That matches what four tribe
   *  auras across 29 cards measured earlier (0.0-0.3). A tribe-wide passive on a
   *  free stat is a texture change, not a power one, until a single card can
   *  farm it; Dynamo's roundTick is the only multi-kill engine among them, and
   *  it did not show either. */
  randomStat?: number;
  /** ...UP TO ITS CEILING, counted in GRANTS rather than points (the same thing
   *  while `randomStat` is 1). Absent = uncapped.
   *
   *  Level Up shipped without one, which is the exact mistake `buffDmgMax`
   *  exists to answer: every other ramp in this file is bounded - `packDmg`,
   *  `momentum`, `vsFrozenRamp`, `onHitSpawn`, `spawnToken.maxAlive` - and an
   *  uncapped one is the odd one out rather than a decision.
   *
   *  IT DOES NOT BIND TODAY, and that is stated rather than hidden: the highest
   *  grant count measured across 1,568 matches is 6 (see the table above), so 8
   *  is a guard rail two clear of the observed ceiling, not a nerf. It was added
   *  to clip Cloudburst and Bluejay and then measured to be unnecessary for
   *  them - the runaway those two looked like was a broken instrument. It stays
   *  because the convention is that a ramp has a bound, and because the day a
   *  member is printed with a multi-kill action that DOES farm this, the
   *  ceiling should already be there rather than be a reaction. */
  randomStatMax?: number;
  /** Perpetual Fog (Driftwraith): a kill leaves it EVASIVE for this many rounds.
   *
   *  Distinct from `grantStealth`, which cloaks the killer AND its same-row,
   *  same-element kin. This one is the killer alone, and EVASION rather than
   *  STEALTH — a dodge chance instead of untargetability. On a card that already
   *  prints the STEALTH keyword permanently, granting itself more STEALTH was
   *  close to a no-op; a dodge is something it did not already have. */
  grantEvasion?: number;
  reduceSpecialCost?: number; // King Me (Heir): shave N off this card's Special cost per kill
  /** Static Charge (Static): on a kill, extend the named status on every enemy
   *  that already carries it by `rounds` (deepen the crowd-control). */
  extendStatus?: { kind: StatusKind; rounds: number };
  /** Dark Hunting (Nightbriar): a kill lays a trap on the slot where the victim fell.
   *  The next enemy to MOVE onto it takes `dmg`, is ROOTed `rootDuration` rounds,
   *  and the killer LIFESTEALs the HP dealt — the same payload as his Special. */
  setTrap?: { dmg: number; rootDuration: number; lifesteal?: number };
}

/** A basic-attack conditional keyword that only applies vs a target already
 *  carrying `status` (e.g. LIFESTEAL vs ROOTed, CRIT vs PARALYZED). */
export interface VsStatusDef {
  status: StatusKind;
  /** Match ANY status instead of the named one — models "Electrified" (BOLT's
   *  "has a status") triggers, e.g. Ricochet's "vs Electrified OR PARALYZED". */
  anyStatus?: boolean;
  /** Bloodfire (leaf_pyro payoff): match only a target carrying BOTH BLEED and
   *  BURN (see isBloodfire). Amplify-style — the bonus applies while the DOTs
   *  persist; nothing is consumed. Overrides `status`/`anyStatus` matching. */
  bloodfire?: boolean;
  lifesteal?: boolean;
  crit?: boolean;
  bonusDmg?: number; // +DMG per hit
  dmgMult?: number; // multiply per-hit DMG (2 = double vs the status)
  healOnHit?: number; // heal self N when a hit lands on such a target
  pen?: boolean; // basic gains PEN vs such a target (Stingray's Piercing Pulse)
  /** A landed basic on such a target also puts this status on it (Prestige's
   *  Now You Don't: a MUTED target is STUNNED for a round as well). */
  inflict?: { kind: StatusKind; duration: number };
}

/** A periodic self-driven effect resolved in Cleanup (end of round). */
export interface RoundTickDef {
  /** Fire this tick ONCE — on the card's first end-of-round after it lands —
   *  instead of every round (Star's Raising Star). Gating on match round 1
   *  would be dead weight: Gold starts at 0, so nothing costing more
   *  than nothing is even on the board that round. */
  firstRoundOnly?: boolean;
  /** Scorched Fury (Magmadon): pay `hp` of its own each Cleanup to run `dmg`
   *  hotter for the NEXT round. Deliberately not RIP's `selfHpCost`, which is
   *  wired to the spawn clock — sharing that field would couple two unrelated
   *  cards' bleed rules. Floors at 1 HP: the passive is an engine, not a
   *  suicide timer. */
  selfBurnForDmg?: { hp: number; dmg: number };
  /** Meltdown (Magmadon): a SUSTAINED Special. Runs only while the card is
   *  channelling, costs `hpCost` every round it continues, and breaks on death
   *  or FREEZE — the Special says "until frozen", so hard control is the
   *  counterplay it is priced against. (ROOT broke it too, until the owner took
   *  that off: rooted, it still erupts where it stands.)
   *
   *  Its own field rather than a flag over the whole roundTick: Magmadon's
   *  Scorched Fury lives in that same tick and must keep running whether or not
   *  the Special is lit. Gating the tick wholesale silently switched the passive
   *  off, which is exactly what the first version did. */
  /** Meltdown (Magmadon): once lit, it erupts every Cleanup for `hpCost` of
   *  its own HP until it dies, is broken, or cannot pay. `inRangeDmg` is the
   *  same reach `roundTick.inRangeDmg` uses — everything this card can
   *  actually target — rather than the row directly ahead. */
  channel?: { hpCost: number; inRangeDmg: number };
  rootedDmg?: number; // Trapper (Fallow): damage every ROOTed enemy, range-free
  /** Constriction (Python): while adjacent to an opponent, drain N HP from it at
   *  end of round — deal N to the nearest adjacent enemy and heal that much. */
  drainAdjacent?: number;
  /** Overheating (Heatsink Golem): end of round, N DMG to the closest opponent;
   *  DOUBLED when it's the same target as last round (heat builds up). */
  overheatDmg?: number;
  /** Emergency Support (Vigil) / Rescue Pack (St. Bernard): heal every ally whose
   *  curHp is under `underHp` by `amount` at end of round. */
  healWoundedAllies?: { underHp: number; amount: number };
  /** Frosty Bites (Hibernal): at end of round, FREEZE one opponent whose
   *  effective SP is 0 for this many rounds.
   *
   *  It ROOTed until now, and the rename is the honest half of the change:
   *  FREEZE is a strictly heavier pin. Both hold SP at 0, so both stop a card
   *  moving; FREEZE also halves its damage. */
  freezeZeroSp?: number;
  /** Magic Ropes (Tether): each round, MUTE this many in-range opponents for
   *  the coming round. */
  lockEnemySpecials?: number;
  /** Draining Siphon (Violet): at end of round, DRAIN N max HP from every
   *  opponent within 1 space. */
  drainMaxAdjacent?: number;
  /** Grounded (Evera): ROOT the fastest opponent on the board for N rounds. */
  rootFastest?: number;
  /** Nature's Protection (Sylvane): refresh shields back UP TO N at end of round. */
  refreshShieldsTo?: number;
  /** Poisonous Roots (Ivey): apply this status to every ROOTed opponent each
   *  round (POISON on the rooted). */
  rootedStatus?: { kind: StatusKind; duration: number; power: number };
  /** Overload/Power Grid (Blackout): PARALYZE every opponent under `underHp` HP for
   *  `rounds` at end of round. */
  paralyzeLowHp?: { underHp: number; rounds: number };
  /** Twisted Rush (Wailverine): deal N DMG to the enemy directly ahead; if it
   *  dies, Wailverine advances into its slot. Pair with firstRoundOnly. */
  pokeAheadAdvance?: number;
  /** Morning Dew (Vernal): heal every ally of this element at end of round. */
  roundHealElement?: { element: Element; amount: number };
  aoeDmg?: number; // damage every enemy in range
  aoeStatus?: { kind: StatusKind; duration: number; power: number };
  lowestEnemyStatus?: { kind: StatusKind; duration: number; power: number };
  pokeDmg?: number; // damage the closest single enemy
  randomEnemyDmg?: number; // Elephlora's fruit — damage ONE random living enemy
  randomEnemyStatus?: { kind: StatusKind; duration: number; power: number }; // Static Cloud — status the SAME random enemy
  pokeStatus?: { kind: StatusKind; duration: number; power: number };
  healAllies?: number; // heal every ally N
  healLowestAlly?: number; // heal the lowest-HP ally N
  healHomeRow?: number; // Blessed Light (Halo): heal allies on the caster's home row N
  healHomeRowElement?: number; // Petalfall (Sakuroot): heal SAME-element allies on the home row N
  allyInRangeShields?: number; // Reflection: grant N shields to allies within range each round
  /** Snare Garden (Snapmaw): every ROOTed opponent — from ANY source, not just
   *  this card's — takes N BLEED at the end of the round.
   *
   *  For THAT ROUND ONLY: applied at duration 1 so the cleanup tick that
   *  follows expires it, and re-applied next round if the target is still
   *  rooted. So it neither stacks nor carries, and a target that breaks the
   *  root stops bleeding immediately — the garden is the damage, not the wound. */
  rootedBleed?: number;
  /** Dreamweaver (Dreamcatcher): at the end of the round, put a status on the
   *  single HIGHEST-DMG opponent this card can reach.
   *
   *  The opposite selection to `lowestEnemyStatus`, which picks the weakest
   *  thing on the board. A debuffer that softens whatever is nearly dead is
   *  wasting itself; this one always spends its round on the biggest threat in
   *  front of it, which is what makes a 4-DMG Support worth a slot. Range is
   *  `canTarget`'s, so a Ranged holder reaches and a Melee one has to stand in
   *  it. Effective DMG, so it reads buffs and auras rather than the printed
   *  number. */
  topDmgInRangeStatus?: { kind: StatusKind; duration: number; power: number };
  /** Forge Work (Smith): at the end of each round, plate and sharpen the single
   *  highest-DMG ALLY this card can reach.
   *
   *  The mirror of `topDmgInRangeStatus` above, pointed the other way: that one
   *  spends the round softening the biggest threat, this one spends it on the
   *  biggest asset. Same selection rule (effective DMG, so it reads buffs and
   *  auras rather than the printed number — note that is PER HIT, so a 4x1 body
   *  outranks a 2x4 one of equal output, which is the right way round here
   *  because the grant is +1 per hit and the 2x4 would bank four times as much) and the same reach rule (`canTarget`,
   *  so a Ranged smith reaches and a Melee one has to stand in the line it is
   *  arming). Itself excluded — a smith works on other people's steel.
   *
   *  `maxTicks` is not optional in practice. Every per-round DMG ramp on this
   *  roster carries one (`buffDmgEveryN`, nine cards, seven of them at 5),
   *  because an uncapped number that only ever goes up is the pattern the
   *  balance notes single out by name. Counted on the SMITH, in the same
   *  `rampTicks` the other ramp uses, because it is the smith's output that is
   *  limited rather than any one ally's capacity to be armed. */
  topDmgAllyForge?: { shields: number; dmg: number; maxTicks?: number };
  /** Butler's Service: heal every OTHER ally within this card's own attack
   *  range N HP each round. Range, not the whole board — the same reach
   *  `allyInRangeShields` uses (RANGED_REACH for a shooter, adjacent for
   *  everyone else), so a melee healer has to stand with the people it is
   *  keeping alive. */
  healAlliesInRange?: number;
  healSelfToFull?: boolean; // Dewling's Liquid Humidity — restore to full max HP
  /** +DMG (and optionally +SP) every Nth round, stacking (Dragon's Blade). */
  buffDmgEveryN?: { n: number; amount: number; sp?: number; hp?: number; maxTicks?: number };
  scaldFrozen?: number; // apply SCALD N to FROZEN enemies (Freezer Burn)
  paralyzeOne?: number; // PARALYZE one un-paralyzed enemy for N rounds
  pushEnemies?: number; // blow every enemy back N slots (Wind Guardian)
  /** A CADENCE on `pushEnemies` — fire it only when `round % n === 0`.
   *
   *  The Thundering Hurricane is why. A melee body that shoves the whole board
   *  away EVERY Cleanup spends every round pushing off the things its own basic
   *  needs to stand next to, so its attack never lands and nothing that scales
   *  that attack can matter — measured: giving it splash moved the fight 1
   *  point. On a two-beat it alternates instead: shove them off, then hit what
   *  walked back in.
   *
   *  Same `round % n` shape as `advanceEveryN`, `buffDmgEveryN`,
   *  `fireSpecialEveryN` and `spawnEveryN`, so every cadence in this file is
   *  read the same way. Absent = every round, as before. */
  pushEnemiesEveryN?: number;
  /** THE STORM AURA (Skybreaker): every opponent on the board loses N SP at the
   *  end of each round.
   *
   *  Not an `AuraBonusDef` — that shape buffs the holder's OWN side by
   *  tribe/class/element and has no enemy scope at all. This is a per-round
   *  timed debuff instead, applied through the same `applyTimedBuff` a −SP
   *  spell uses, so it decays on its own and never has to be unwound when the
   *  holder dies. Floored at the target's current SP: a card cannot be dragged
   *  below zero and then need several clean rounds to climb back to it. */
  slowEnemies?: number;
  /** HIGH-SPEED CYCLONE (Skybreaker): at the end of each round every opponent
   *  is dragged one slot AROUND the holder — to the diagonally adjacent slot
   *  that continues a clockwise turn about it.
   *
   *  Rotation, not a shove. `pushEnemies` moves a line straight back and a
   *  board answers it by walking forward again; this one keeps the distance and
   *  destroys the FORMATION, which is what a player spends their one move a
   *  turn rebuilding. Cards that cannot rotate (blocked, off-board, pushImmune)
   *  simply stay — the storm is weather, not a guaranteed relocation. */
  cycloneSpin?: number;
  /** DOWNDRAFT (Gyre): at the end of each round the CLOSEST opponent loses N SP
   *  for the next round. `slowEnemies` aimed at one body — the same timed −SP
   *  and the same floor at the target's current SP — picked by the `closest`
   *  rule the poke ticks use, so a tie breaks by board order and no dice roll. */
  slowNearest?: number;
  /** A body that arrives on a CLOCK rather than on a cast (Skybreaker's round-6
   *  hurricane): at the end of round `round`, drop `token` on the holder's side.
   *
   *  `minRow` keeps it off the boss's own back line, counted from the holder's
   *  home row — the storm forms out over the field, not behind the thing that
   *  called it. Fires once: `spawnMaxAlive` bounds how many may stand at a
   *  time, so a hurricane killed before the clock comes round again is replaced
   *  and one already standing is not doubled. */
  spawnOnRound?: { round: number; token: string; minRow?: number; spawnMaxAlive?: number };
  /** A body on a REPEATING clock (Continental's boulders): every `n` rounds,
   *  drop `token` in the row directly in front of the holder.
   *
   *  Distinct from `spawnOnRound`, which fires from one round onward and is
   *  bounded by a live-count. This one is a production line: it keeps arriving,
   *  and `spawnMaxAlive` is what stops it burying the board. The column is
   *  chosen by the seeded RNG — deterministic per match, so a replay is a
   *  replay, and `chanceProblems` is untroubled because that rule is about a
   *  card PRINTING a percentage, not about seeded selection. */
  spawnEveryN?: { n: number; token: string; spawnMaxAlive?: number };
  /** A trampling advance (the Rolling Boulder): roll one row forward THROUGH
   *  whatever is in the way, rather than stopping at it.
   *
   *  `advance` stops dead at the first occupied slot — correct for Acorn's Seed
   *  Roll and wrong for a boulder, whose whole point is what it rolls over.
   *  Routes through `chargeForward`, so the shove and its CRUSH damage
   *  (`trampleDmg`) are the same ones the Prep move and Hoarfell's gait use. */
  advanceTrample?: number;
  /** Hold the home row until the enemy's WALLS are gone, then advance.
   *
   *  A siege engine does not walk around a wall, it waits for the wall to fall.
   *  Gates the `advance`/`advanceTrample` ticks only — the lateral aim still
   *  runs, so the thing tracks its target along its own line while it waits. */
  advanceWhenWallsDown?: true;
  /** Hold the home row until round N, whatever else is true.
   *
   *  A HARD FLOOR on the forward gaits, and it COMPOSES with
   *  `advanceWhenWallsDown` rather than replacing it: a card carrying both
   *  stays home until the later of the two is satisfied. Continental carries
   *  both — it may not walk before round 15, and not until the player's walls
   *  are down either.
   *
   *  Gates the walk only. The lateral aim keeps running, so the thing spends
   *  the whole wait lining up on whatever hits hardest rather than idling —
   *  which is what makes a long hold a threat being wound up rather than a
   *  boss that is switched off. */
  advanceFromRound?: number;
  rowAheadDmg?: number; // deal N DMG to enemies in the row directly ahead (Sweeping Flames)
  inRangeDmg?: number; // deal N DMG to EVERY opponent this card can reach (Smog's Black Smoke)
  /** Electrifying (Jolt): apply a status to every opponent this card can REACH
   *  at end of round. Distinct from aoeStatus, which ignores range and marks the
   *  whole enemy board. */
  inRangeStatus?: { kind: StatusKind; duration: number; power: number };
  inRangeDmgPen?: boolean; // make inRangeDmg PENetrate shields (UFO's Radiation)
  selfShields?: number; // gain N shields each round (Heir's Royal Guard)
  selfShieldsMax?: number; // cap the self-shield stack (Bark Shield: max 5)
  pokeParalyzedDmg?: number; // deal N DMG to one PARALYZED enemy in range (Sentry's Volt Turret)
  aoeParalyzedDmg?: number; // deal N DMG to EVERY PARALYZED enemy in range (Lytning's Complete Circuit)
  wardAllies?: boolean; // refresh a status-absorbing barrier on all allies (Solstice's Radiant Ward)
  cleanseAllies?: boolean; // strip all negative statuses from allies (Imperator's Crowned)
  /** Seed Roll (Acorn token): roll forward N rows toward the enemy home each
   *  round, stopping at the first occupied/captured slot or the board edge. */
  advance?: number;
  /** THE PACK: this card's damage scales with how many living allies of `tribe`
   *  stand with it — `per` each, to `max` — RECOMPUTED every round.
   *
   *  Recomputed rather than accumulated, and that is the entire design. Every
   *  other boss in the tower teaches "kill the source, ignore the tokens"; this
   *  one inverts it. The number goes DOWN as the escorts die, in front of you,
   *  so the fight tells you what to do without a tutorial: thin the pack and
   *  the thing leading it stops being a problem. It is the one boss you are
   *  supposed to answer by clearing the board first. */
  packDmg?: { tribe: string; per: number; max: number };
  /** SIEGE AIM: slide one slot along the OWN home row toward the column holding
   *  the most opponents, one step a round.
   *
   *  THE TELEGRAPH IS THE BODY. A siege boss that simply picked a lane and fired
   *  would be a die roll with extra steps; this one walks to your lane in front
   *  of you, a square at a time, and its Special hits the column it is standing
   *  in. You can read where the shot is going two rounds before it lands, and
   *  the answer — move, or block the last square — is one you can actually
   *  execute. Ties go to the lowest column, because a tie broken at random is a
   *  telegraph that lies. */
  aimLateral?: true;
  /** How many columns `aimLateral` covers in one Cleanup. Default 1 (Helion's
   *  Traverse — a hundred tons of gold does not sidestep twice). */
  aimLateralSteps?: number;
  /** WHAT the lateral aim aims AT. "count" (the default, Helion/Skeleeze)
   *  slides toward the column holding the most opponents; "topDmg"
   *  (Continental) slides toward the single biggest hitter on the board.
   *
   *  A different question, and for a siege engine the right one: it is not
   *  looking for a crowd, it is looking for the thing that will hurt it. */
  aimLateralBy?: "count" | "topDmg";
  /** Skeleeze's Swiftshooter: it does not stop for bodies, it TRADES with them.
   *  An occupied slot in its path swaps the two cards rather than halting the
   *  slide, so a screen parked in front of the archer relocates the archer's
   *  problem instead of solving it. Captured slots still stop it — nothing may
   *  come to rest on one, the swap victim included. */
  aimLateralSwap?: true;
  /** JUGGERNAUT: advance one slot a round, and let the run build.
   *
   *  Each unobstructed step adds `per` DMG up to `max`; being stopped — by a
   *  body, a captured slot, or the board's edge — resets it to nothing. That is
   *  the whole puzzle in one field: standing in front of it costs you the
   *  blocker, and letting it run costs you the damage. */
  momentum?: { per: number; max: number };
  /** PROWL: a four-beat pacing pattern — forward, forward, back, hold — walked
   *  one slot at a time toward and away from the enemy home.
   *
   *  DETERMINISTIC, and that is the whole trick. It reads as a restless animal
   *  that cannot decide, which is exactly what it looked like when the AI was
   *  moving Basilisk around by accident and the owner liked it. But a Void
   *  Tower fight is a puzzle, and a puzzle cannot be solved against a coin —
   *  so this is a CYCLE you can count, not a roll. Watch two beats and you know
   *  where it will be on the fourth. */
  prowl?: true;
  /** Shamble: advance one slot every N rounds instead of every round. The slow
   *  half of `advance` — something that is coming for you, but not quickly. */
  advanceEveryN?: number;
  /** THE BOSS CLOCK: fire this card's Special FREE every N rounds, at Cleanup.
   *
   *  It is a clock rather than a discount, and that is the whole point — a Void
   *  Tower fight is a puzzle, and a puzzle needs a threat you can COUNT. Left to
   *  the ordinary path the same Special lands whenever the AI happens to be able
   *  to afford it, which is a different fight every time you retry and nothing a
   *  player can plan around.
   *
   *  A card carrying this cannot cast that Special the ordinary way at all (see
   *  `canFireSpecial`): the clock is the only way it fires, so what you count is
   *  what you get. It also never misses a beat for lack of magic — free means
   *  free — though MUTE and the action-blocking statuses still stop it, which is
   *  what keeps silencing a boss a real answer. */
  fireSpecialEveryN?: number;
  /** Swiftshooter (Skeleeze): slide one slot along the OWN home row each
   *  Cleanup, wrapping — to the NEXT OPEN slot, staying put when the row is
   *  full. Only fires while the card is standing in its home row: a boss that
   *  has been dragged off its rail stops sliding. Deterministic and
   *  telegraphed, which is the point — the rotating kill-column is a puzzle
   *  precisely because the player can read where it goes next. */
    /** PACK HUNTER (Thunderfangs): advance only when `need` living allies are
   *  level with it or further forward. A wolf does not charge alone — and the
   *  boss that most obviously should not was marching down the board by itself
   *  and dying, which is what the owner reported. */
  escortAdvance?: { need: number };
  /** SKITTISH (Nightshrike): once below `belowPct` of max HP, give ground —
   *  one slot back toward its own home row, if it is open. A glass cannon that
   *  never retreats is just a slow cannon. */
  kite?: { belowPct: number };
  /** ALOOF (Umbranova): slide along the row toward the EMPTIEST column — the
   *  mirror of `aimLateral`, which seeks the busiest. For a boss whose damage
   *  ignores position entirely, closing is pointless and staying out of reach
   *  is the whole game. */
  avoidLateral?: true;
shiftLateral?: number;
  /** Spawn a token each round (Trinezer's Reptilian Screech). adjacentOnly =
   *  only into an open king's-reach slot; no spawn if none is open. */
  /** Wildfire (Scorch): re-apply a status to every opponent standing in THEIR
   *  home row, each round. The on-summon burst only catches whoever happens to
   *  be there at that instant — and enemies summon INTO that row, so without
   *  this the ground never stays lit and the card reads as doing nothing. */
  enemyHomeRowStatus?: { kind: StatusKind; duration: number; power: number };
  /** Dynamo: damage every ELECTRIFIED opponent in range at end of round. Reads
   *  the literal ELECTRIFIED status (what its own Special applies), NOT the
   *  "carries any status" proxy that onKill.aoeDmgElectrified uses. */
  aoeElectrifiedDmg?: number;
  spawn?: { token: string; count: number; adjacentOnly?: boolean; spawnRadius?: number };
  /** Dead Clock (RIP): the tick costs the ticker HP. Never self-lethal — it
   *  floors at 1, so the clock stalls rather than killing its own owner. */
  selfHpCost?: number;
  /** Horde (RIP): once `spawn` has raised this many bodies in total, fire the
   *  card's Special for free and reset the tally. */
  spawnTriggerAt?: number;
  /** Dead Clock leash (RIP): the clock won't wind — and pays no HP — while this
   *  many of its own tokens are already standing. Without it the only limit was
   *  running out of board, which is how RIP reached 14 husks. Killing one is
   *  what buys the horde its next body. A Horde burst may still overshoot it;
   *  the clock then stays jammed until the count falls back under. */
  spawnMaxAlive?: number;
}

/** A persistent per-card aura (Brood Command, GALE +SP, …): a flat DMG/SP buff
 *  to living allies matching `scope`. `match` names the tribe/class for those
 *  scopes; the `element` scope uses the aura-holder's own element. */
export interface AuraBonusDef {
  /** `card` matches ONE card def by id — `match` is the id, not a tribe name.
   *  For an aura whose subject is a specific body rather than a category:
   *  Keeper's Hive Command powers ITS swarm, and inventing a one-token tribe to
   *  express that put a "Bot" pill in the tribe filter that meant nothing to a
   *  player and could be broken by any edit to the token's tribe line. */
  scope: "element" | "tribe" | "class" | "all" | "adjacent" | "card";
  match?: string;
  /** Narrow ANY scope to one element as well. Rodd's Conduction is a BOLT
   *  conduit: it powers the grid, not whatever happens to be standing beside
   *  it. Composes with `scope` rather than replacing it, so "adjacent BOLT
   *  allies" is expressible without a scope per combination. */
  element?: string;
  dmg?: number;
  sp?: number;
  maxHp?: number; // matching allies gain +N max HP while the holder lives (SeaC)
  pen?: boolean; // matching allies' basic attacks gain PEN (Blood Ruby)
  shields?: number; // matching allies are topped up to base+N shields each round (Pressure)
  /** Sandstorm (Dunewraith): a matching ally's landed basic also chips N to one
   *  opponent adjacent to its target.
   *
   *  The same effect `splashAura` grants, reached through the generic aura
   *  system instead — because `splashAura` is a flat TEAM aura (every card on
   *  your side, no scope field at all) and this one is a TRIBE's. Both feed the
   *  same resolution in combat.ts and the strongest source wins, so a Sand
   *  Village card standing next to Cloudburst does not splash twice. */
  splash?: number;
  /** Matching allies gain REFLECT N while the holder lives (Magnetite's
   *  Magnetic Field). Stacks the same way the keyword does — it is added to
   *  the target's own REFLECT rather than replacing it. */
  reflect?: number;
  /** Matching allies' DRAIN steals +N max HP per instance (Vesper's Sanguine
   *  Court). The aura twin of the `drainBonus` a DUSK field grants, read at the
   *  same choke-point so the keyword on a basic and the `drain` param on a
   *  Special both pick it up. Highest matching aura wins; they do not stack. */
  drain?: number;
}

/** A temporary flat DMG/SP modifier with a Cleanup countdown. Positive = a buff
 *  (Golden Courage team +DMG), negative = a debuff (Mighty Winds −SP). */
export interface TimedBuff {
  dmg: number;
  sp: number;
  /** The buffed basic PIERCES shields for the duration (Ariel's 100,000°).
   *  On the buff rather than the card because it is the BOOST that pierces, not
   *  Ariel — the +14 was being eaten whole by armour on a card whose text
   *  promised otherwise. */
  pen?: boolean;
  /** Extra BASIC hits for the duration (Totem's Rampage). Optional so every
   *  existing buff stays a two-stat buff; `effectiveBasicHits` sums it. Distinct
   *  from `loadedHits`, which is spent by the next basic rather than timed. */
  hits?: number;
  rounds: number;
}

/** On-death revival (Bearocks Hibernation): the first time this card would be
 *  defeated it instead survives at `heal` HP, optionally sleeping for `sleep`
 *  rounds. Once only. */
export interface OnReviveDef {
  heal: number;
  sleep?: number;
  /** Shields granted on the way back up (Fenix's Burning Ashes). A revive at
   *  1 HP is a body that dies again to anything; the armour is what buys the
   *  second life a round to matter, and it pairs with `sleep` — the card comes
   *  back protected but cannot act yet. */
  shields?: number;
  /** Zombie Husk's Reanimation: instead of a one-time revive, come back with
   *  every base stat (DMG/HP/SP) reduced by `decay`, until a stat would hit 0 —
   *  then it stays dead. Revives at its (now lower) full HP. */
  decay?: number;
  /** Hard ceiling on how many times a decaying revive may fire. Without it the
   *  only limit is the stat floor, which let a 1-cost token soak three lives. */
  maxRevives?: number;
  /** Offspring (Weeds): after the guaranteed first revive, a `secondChance`%
   *  coin flip on the NEXT death grants one more revive. */
  secondChance?: number;
}

/** HP-threshold transformation (Skelider Dismount): the first time this card
 *  drops below `threshold` HP it fires once — deal `dmg`, lose `loseSp` SP, and
 *  (if loseSpecial) can no longer cast its Special. */
export interface OnLowHpDef {
  threshold: number;
  dmg?: number;
  loseSp?: number;
  loseSpecial?: boolean;
  // One-time positive surge when first dropping below threshold (Kraken's
  // From the Deep). Permanent, fires once (guarded by `transformed`).
  buffDmg?: number;
  buffSp?: number;
  gainShields?: number;
}

export interface CardDef {
  id: string; // stable unique key, e.g. 'leaf_sumerose'
  /** Art filename stem under /cards (defaults to `id`). Set when the PNG is
   *  named differently from the id (e.g. token/underscore variants). */
  art?: string;
  /** Flavour text. Never authored here — it lives in data/lore/<element>.ts and is
   *  attached onto the def at load, so a lore pass is a diff in one prose file
   *  instead of nine thousand lines of mechanics. No engine effect. */
  lore?: string;
  name: string;
  /** Collector rarity. Cosmetic today (drives a deck-builder badge); no engine
   *  effect. Older alpha cards leave it undefined. */
  rarity?: "mythic" | "legendary" | "epic" | "rare" | "common";
  /** The most copies of this card one story FORMATION fields, overriding the
   *  rarity's `DUPLICATE_CAP` (story.ts `copyCapFor`). For a token whose copy
   *  count its rarity used to set by accident: the Totem Pole was Legendary, and
   *  that is what kept Stormwatch Cliffs to the one Pole its one Totem plants. */
  formationCap?: number;
  element: Element;
  cardClass: CardClass;
  attackType: AttackType; // derived from class, stored for clarity
  cost: number; // 1–10
  dmg: number; // base damage per hit
  hits: number; // multi-hit count (1 = single); dmg × hits
  hp: number;
  /** Ceiling on how far this card's max HP may GROW, in absolute HP.
   *
   *  For the handful of cards whose whole design is banking other cards' max HP
   *  — Violet drains on every basic, again every round from anything adjacent,
   *  and again in bulk off its Special — which otherwise compounds without any
   *  ceiling at all. Enforced in `gainMaxHp`, the one place growth happens, so
   *  no route around it exists.
   *
   *  Caps the card's OWN pool, not `effectiveMaxHp`: aura bonuses still layer
   *  on top, the same way they do for every other card. They are a property of
   *  the board rather than of the card, they come off when the holder dies, and
   *  they cannot compound — `auraPick` folds them non-stacking. The unbounded
   *  thing is the banking, so that is what this bounds. */
  maxHpCap?: number;
  sp: number; // 0–15 (GALE cap 21 out of alpha scope — no GALE cards)
  shields: number;
  keywords: Partial<Record<Keyword, number | true>>;
  /** Status applied by basic attacks that land at least one hit. */
  onHitStatus?: OnHitStatusDef;
  /** Hot Hot (Ingit): its own basics burn hotter. Scorch's BURN lands `power`
   *  stronger and lasts `rounds` longer (still under the stack cap). PYRO only:
   *  it reads Scorch, and a card without the aura has no burn to boost. */
  burnBoost?: { power: number; rounds: number };
  /** Spread (Weeds): a landed basic has `chance`% to put another body on the
   *  board beside the attacker.
   *
   *  Bounded twice over, because a card that copies itself is the classic
   *  runaway: `max` caps how many one body may ever put up, and every copy is
   *  born STERILE (its counter starts spent) so the second generation cannot
   *  spawn a third. Without the sterility a 15% roll compounds — each new body
   *  rolls too, and the board is the only limit. */
  onHitSpawn?: { token: string; chance: number; max: number };
  /** Thorns: retaliate when hit by a melee attacker. */
  onHitByMelee?: OnHitByMeleeDef;
  /** HOT PURSUIT (Police Car): shot from range, it CLOSES. When a RANGED
   *  attacker lands a hit on this card and it survives, it drives up to
   *  `steps` slots toward whoever fired.
   *
   *  The mirror of `onHitByMelee` — that one answers a melee attacker where it
   *  stands, this one answers a shooter by refusing to stay shot at. It deals
   *  no damage of its own: the whole effect is POSITION, which is the axis this
   *  game actually pays for.
   *
   *  `oncePerRound` is strongly recommended and is why this is an object rather
   *  than a bare number. Without it the move is per hit-EVENT, so a four-hit
   *  volley would drag the car four times in one attack and a focused back line
   *  could walk it across the whole board on someone else's turn. */
  onHitByRangedAdvance?: { steps: number; oncePerRound?: boolean };
  /** PAYOUT (Kingpin): this many GOLD to its owner whenever a MARKED opponent
   *  dies — the brand `markTarget` leaves (`hoaxMarked`), which is what makes
   *  this the second half of Contract Out rather than a bare on-kill rider.
   *
   *  Deliberately not tied to who lands the blow: any ally may fill the
   *  contract and the money still goes to the player. It does require the
   *  carrier to be alive when it is filled — no boss, no payroll. */
  contractPayout?: number;
  /** Gale Riposte (Kazehaya): a HEAVY blow answers itself. When one attack puts
   *  more than `over` damage on this card and it is still standing, every enemy
   *  within `reach` is shoved back `push` slots and takes `status`.
   *
   *  Distinct from `onHitZap`, which answers ANY landed hit with damage. This
   *  one deals none: it is a THRESHOLD reaction, and it moves the board instead.
   *  Chip damage passes through it untouched, so the answer to a card carrying
   *  this is to hit it small and often — a real decision, and one the printed
   *  number lets the player make on purpose. Shields do not hide the blow: the
   *  gate reads the whole swing, so parking damage on shields still trips it.
   *
   *  Deterministic (no chance field), which is what lets a boss carry it. */
  onHeavyHit?: {
    /** Strictly greater than this, in a single attack. */
    over: number;
    /** King-move radius around this card. */
    reach: number;
    /** Slots each caught enemy is shoved back. Omit for a pure debuff. */
    push?: number;
    status?: StatusKind;
    statusDuration?: number;
  };
  /** Jelly Shock (Jellyfish): discharge when HIT and still standing — `dmg` to
   *  the attacker plus every enemy adjacent to this card. Unlike thorns it
   *  answers RANGED attackers too, and it splashes rather than hitting one. */
  onHitZap?: {
    dmg: number;
    status?: { kind: StatusKind; duration: number; power: number };
  };
  /** SCENERY: this piece never takes a battle turn at all — it is skipped when
   *  the speed queue is built rather than queued and then refused.
   *
   *  For things that are furniture rather than combatants. The Fortress Gates
   *  put FIVE entries into every Void Tower queue reading "CAN'T ACT", one per
   *  column, every single round of a tower fight: a wall of noise in the one
   *  display whose entire job is telling the player what is about to happen and
   *  in what order.
   *
   *  Deliberately a DECLARED property and not "0 DMG with no Special", because
   *  those are two different statements. A 0-damage card that can still be
   *  STUNNED, cleansed, or buffed into relevance belongs in the queue showing
   *  why it cannot act — that is information. A gate belongs in the queue the
   *  way a rock does. Only a def that says it is scenery is treated as scenery.
   *
   *  Being out of the queue changes NOTHING else: it is still a board card, it
   *  still occupies its square, still screens what stands behind it, still takes
   *  damage and still has to be broken. */
  noBattleTurn?: boolean;
  /** EMPLACED: nothing may MOVE this card — not the AI, not its own side. Its
   *  `roundTick` gait is the whole of its movement.
   *
   *  For cards whose kit is a fixed weapon rather than a body. Helion is the
   *  case that produced it: a Ranged siege engine whose Special fires down the
   *  column it STANDS in, with `aimLateral` to line that column up, and a card
   *  comment promising "it barely moves". The generic AI marched it down the
   *  board anyway — closing on the enemy home row is what the mover wants for
   *  every card it owns — and a siege engine standing INSIDE your home row has
   *  no lane left in front of it, so Solar Lance fired into empty space every
   *  three rounds for the rest of the fight. It arrived, and then it had no kit.
   *
   *  Enforced in `canMove`, which the gaits deliberately bypass (they assign
   *  `pos` directly), so this stops everything except the movement the card was
   *  designed around. */
  holdsPosition?: true;
  /** SECOND FORM: once this card has made `kills` kills, it becomes `into`.
   *
   *  Thunderfangs is the first — a pack hunter that grows into the storm it has
   *  been carrying. The count is on the INSTANCE (`killCount`), so it is earned
   *  in one battle rather than banked across a run, and the transform runs the
   *  ordinary `transform` handler: fresh body from the new form, stat mods
   *  wiped, the new form's onSummon fired. */
  /** RISES AS SOMETHING ELSE: when this card would be defeated it becomes
   *  `into` instead, at the new form's full HP. The last form in the chain
   *  declares nothing and dies normally.
   *
   *  Forward, unlike the `transformedFrom` revert (Siren's Sea Terror), which
   *  sends a disguise BACK to what it really was — so this deliberately does NOT
   *  set `transformedFrom`, or the two would fight over the same death and the
   *  chain would bounce instead of advancing.
   *
   *  Each form is its own card with its own keywords, which is the point: Kato
   *  tramples as a beast, dodges as a machine, and flies as neither. Every form
   *  carries `boss: true`, so the slay-to-win check does not fire until the last
   *  one is actually gone. */
  transformOnDefeat?: {
    into: string;
    /** Fraction of the NEW form's printed HP to rise with. Omit for a fresh
     *  shell (Kato's chain, where each body is a whole new fight). Thunderfangs
     *  rises at 0.7: it is the same wolf getting back up, not a second boss. */
    hpPct?: number;
    /** A shockwave as it rises — this status on every enemy within `reach`.
     *  The moment a boss comes back is the moment the player has just committed
     *  everything to killing it, so it is also the moment their board is
     *  closest and most exposed. */
    burst?: { status: StatusKind; duration: number; reach: number };
  };
  transformAtKills?: { kills: number; into: string };
  /** WORTH NOTHING TO KILL. Defeating this card fires NO on-kill rider on the
   *  killer and does not advance its `killCount`.
   *
   *  The Fortress Gate is why: it stands in front of the player's home row to
   *  buy them a few rounds, and every Void Tower boss is built to be FED by
   *  kills — Vulcanyx grows +3 DMG and heals 10, Thunderfangs raises a wolf and
   *  counts toward Stormform, Cryovex grows a Blackice Crystal. A gate that
   *  handed all of that over on the way down would be worse than no gate at
   *  all: it would be a free meal parked within reach. So it is masonry, and
   *  masonry does not feed anything. */
  noKillReward?: true;
  /** A WALL: while this card stands, enemies cannot target anything in its
   *  owner's HOME ROW. They have to come through it first.
   *
   *  FLYING is the reason this is a targeting rule rather than a pathing one.
   *  `pathBlocker` already stops a ground card walking past a body, but it lets
   *  fliers over by design, and it says nothing about who may be SHOT — so a
   *  flying or ranged boss would simply reach over the gate and kill what it was
   *  built to protect. `canTarget` is the one door every attack, Special and
   *  spell passes through, so screening there covers all of them at once.
   *
   *  Scoped to the gate's own column and the two beside it — what is BEHIND it —
   *  rather than the whole row. Measured: screening all five squares took
   *  Permafrost from 77.1% to 27.1%, because a slow ranged boss had nothing it
   *  could legally touch. One column alone would be a decoration on a five-wide
   *  board; three is wide enough to matter and narrow enough that going around
   *  it is a real answer. */
  guardsHomeRow?: true;

  /** CRUSH: a TRAMPLE shove from this card also deals this much damage to what
   *  it bulls through, wherever the shove happens — the Prep move and the
   *  round-tick gait both.
   *
   *  Hoarfell is why. Shoving a Fortress Gate aside merely REARRANGES the wall:
   *  the gate lives, the line still stands, and the juggernaut has spent its
   *  round tidying. A thing whose whole identity is an unstoppable run should
   *  break what it runs over. */
  trampleDmg?: number;
  /** On-kill trigger (this card's attack defeats an enemy). */
  onKill?: OnKillDef;
  /** DEEP FREEZE (Cryovex): bonus damage against a FROZEN target that GROWS with
   *  how long it has been frozen — `per` for each round it has been held, capped
   *  at `max`. Reads the victim's `frozenRounds`, which the Cleanup tick keeps.
   *
   *  Distinct from `vsStatus`, which is a flat bonus for carrying a status at
   *  all: this one makes the freeze itself the threat, so the answer is to break
   *  it early rather than to play around a fixed number. */
  vsFrozenRamp?: { per: number; max: number };
  /** Conditional basic-attack keyword vs a target carrying a status. */
  vsStatus?: VsStatusDef;
  /** Dragon's Bane (Drakonbane): a bonus keyed on WHAT the target IS rather
   *  than what status it carries — a tribe, or simply a big enough body. The
   *  two conditions are OR'd: either one makes a target "bane-worthy".
   *
   *  `maxHpFrom` reads MAX HP, and inclusively — 25 means 25 counts.
   *
   *  It used to read CURRENT HP, on the argument that a wounded giant stops
   *  being the thing a bane hunter is built to kill, and that this is what kept
   *  a cost-5 card from carrying a permanent +2 against the whole top of the
   *  curve. That is a real cost and it is being paid deliberately: what it
   *  bought was a passive that turned itself off exactly when the fight got
   *  long, so the answer to Drakonbane was to let it hit the giant once. A bane
   *  hunter that stops working on a bleeding target is a strange kind of hunter.
   *
   *  The bound is ~10% of the pool — 30 of 330 cards print 25 or more, plus the
   *  13 Dragons that qualify by tribe whatever their HP.
   *
   *  Reads the INSTANCE's `maxHp`, so growth counts (Violet banking its way past
   *  25 becomes bane-worthy) but auras do not — `matchesVsTarget` has no state
   *  to resolve them against, and a target sliding in and out of range as an
   *  aura holder dies is the flicker this just moved away from. */
  vsTarget?: { tribe?: string; maxHpFrom?: number; bonusDmg?: number };
  /** Swamp Monster (Magalogoon): stealth as a CONDITIONAL passive, not a
   *  standing keyword. The card is hidden ONLY while it has neither moved nor
   *  attacked this round — so it is never "always" stealthed the way the STEALTH
   *  keyword is. Read exclusively through isStealthed(). */
  /** Sonar Ping: while a living card carrying this is on a side's board, that
   *  side ignores the STEALTH screen when picking targets. Read in `canTarget`,
   *  not `isStealthed` — the latter has no `state` and so cannot see a third
   *  card's flag. */
  revealsStealth?: boolean;
  /** Cave Guard (Rock Goblin): an opponent that MOVES into this card's reach
   *  takes `dmg` on the spot — a zone of control rather than a reaction to
   *  summoning. Fired from the MOVE intent once the step has resolved, so it
   *  reads the square the mover actually ended on. */
  /** Cave Guard (Rock Goblin): an opponent that MOVES into this card's reach is
   *  struck for `dmg` on the spot.
   *
   *  `onlyOnHomeRow` gates it to a holder standing on its OWN home row, which is
   *  what separates a guard from a chaser: it holds a line, and walking off that
   *  line switches it off. Optional, so a future card can carry the zone without
   *  the leash. */
  onOppMove?: { dmg: number; onlyOnHomeRow?: boolean };
  /** Ballista: extra king-steps of BASIC ranged reach. Ranged cards only (the
   *  melee branch never consults `rangedReachFor`), basics only — a Special
   *  carries its own reach through `validSpecialTargets`. Additive with the
   *  King-of-the-Hill +1. */
  /** Crank and Loose (Ballista): it may make a BASIC attack only on a round it
   *  did not attack on the round before — the off round is a reload.
   *
   *  Gated in `validTargets`, which is the one door the UI, the AI and
   *  `canBasicAttack` all go through, so nothing has to learn about it
   *  separately. It bounds BASICS ONLY: the card can still move, cast, use a
   *  Talent and take arrival strikes while reloading, so it keeps its battle
   *  turn (`noBattleTurn` would be wrong — that is for scenery that can NEVER
   *  act). */
  /** PLUMMET (Falcon): a fourth BATTLE ACTION, taken instead of a basic attack.
   *
   *  Drop onto an enemy within `reach` (default 1) whose CURRENT HP is strictly
   *  under this card's effective basic DMG, destroy it outright and take the
   *  slot it was standing in. The dive then costs `selfDmg` HP, unpreventable —
   *  shields and BLOCK do not absorb it, because the damage is the ground, not
   *  the enemy.
   *
   *  Deliberately NOT the TRAMPLE keyword, which is a different rule wearing a
   *  similar picture: TRAMPLE compares MAX-HP weight and SHOVES the victim aside,
   *  and needs `tramplesAnything` to ignore weight at all. This compares DMG to
   *  CURRENT HP and KILLS. Current, not max, on purpose — off max HP a 5-DMG
   *  cost-3 body could delete any 4-max-HP card on the board on sight, which is
   *  a far scarier card than a finisher that has to soften its prey first. */
  plummet?: { selfDmg: number; reach?: number };
  attackEveryOtherRound?: boolean;
  reachBonus?: number;
  stealthWhenIdle?: boolean;
  /** Stinger Buzz (Beebot): a one-shot. The round it ATTACKS, it dies at that
   *  round's Cleanup — the sting is spent and the bee is gone. Its on-hit DOT
   *  still lands and still ticks; the corpse just doesn't linger. */
  diesAfterAttacking?: boolean;
  /** Undertow (Harp) / Hooked Vine (Leafwind Guardian): after a landed basic
   *  attack, drag the struck enemy this many slots along its own column toward
   *  the attacker's side (`pullToward`) — reeling a backline target forward. */
  pullOnAttack?: number;
  /** Tentacle Reel (Octoirate): after a landed basic attack, reel the struck
   *  enemy this many king-steps toward the ATTACKER ITSELF, from any side
   *  (`reelToCaster`). Unlike `pullOnAttack` it closes both axes, so a target
   *  off to one side comes sideways, and it stops beside the attacker. */
  reelOnAttack?: number;
  /** Tail Drop (Gecko): a once-per-game cheat-death. The first lethal blow
   *  leaves it at 1 HP instead, cloaked in STEALTH and regenerating as the tail
   *  regrows. */
  deathSave?: { stealth?: number; regen?: { power: number; rounds: number } };
  /** Boomer (Firecrack): the second+ basic hit against a given opponent deals
   *  DOUBLE base damage — a delayed detonation on the repeat strike. */
  boomer?: boolean;
  /** Braced Stance (Stormhide Bison): immune to knockback / pull — it plants and
   *  the storms other GALE cards ride wash over it. */
  pushImmune?: boolean;
  /** TRAMPLE WITHOUT THE WEIGHT CHECK (the Rolling Boulder).
   *
   *  An ordinary trample only shoves a LIGHTER body — `shoveTarget` refuses
   *  when the victim's effective max HP is at least the trampler's, so a small
   *  card cannot bull a big one aside. That is the right rule for a creature
   *  and the wrong one for a rock: a 50-HP boulder would stop dead at almost
   *  every real card, and "35 DMG to anything trampled" would be an ability
   *  that never fired — this repo's whole "written but never read" bug class.
   *
   *  Narrow on purpose: it lifts the weight comparison and NOTHING else.
   *  `pushImmune` still refuses, the destination must still be open, and it is
   *  still one square. */
  tramplesAnything?: boolean;
  /** Flying Arrow (Ollie): also fires at whatever the ally directly BEHIND it
   *  just struck with a basic attack — the bird flies point and answers the
   *  shot called from behind it. */
  flyingArrow?: boolean;
  /** Sky Scout (Sightwing): entering a Mid row lets allied basics hit +1 adjacent
   *  target for the round. */
  skyScout?: boolean;
  /** Crack Shot (Sling): exempts this card's CRIT from the shield gate. A normal
   *  CRIT only rolls against an UNSHIELDED target; with this the coin is live
   *  regardless, and a landed crit PIERCES (doubles, skips the shield entirely).
   *  The exemption is the point — the piercing is what follows from it. */
  critPen?: boolean;
  /** Overcharge (Volta): basic attacks gain PEN while any allied card whose id is
   *  in this list is alive on the board. */
  penWhileAlly?: string[];
  /** Electro Surge (Surge): a reactive charge. Starts active on summon and is
   *  re-armed by the Special, which also grants +`shield` and +`dmgBoost` DMG
   *  for `boostRounds` rounds. While active the card is status-immune (Surge
   *  Protector); the first time it's hit while active it PARALYZEs the attacker
   *  `paralyze` rounds and deactivates. */
  /** A VOID TOWER BOSS. Structural, like `tribe` — not an ability.
   *
   *  Bosses live in CARDS so the inspector, lore and art pipelines all see
   *  them, but they are NOT part of the player's game: `isBuildable`, the shop
   *  pack/craft/collection pools, the element cores (`deckFor`) and
   *  `escalationPool` all refuse a `boss` card. The stat-budget test skips
   *  them too — a boss's body answers the Void Tower floor cap
   *  (`void-tower.ts`), not the cost curve. There is a test asserting a boss
   *  can be acquired nowhere. */
  boss?: true;
  /** Undead Resilience (Rotroot): while this card lives, a defeated ALLY (of
   *  `tribe`, when named) gets back up at `healFraction` of its max HP — once
   *  per card per battle, deterministically. The design doc wrote this as a
   *  50% roll; the Void Tower rule is no random percentages, and "once per
   *  card, at half HP" is its own stated replacement. */
  allyRevive?: { tribe?: string; healFraction: number };
  /** The first attack against this card each ROUND misses, whole — the
   *  deterministic replacement for a 55% EVASION (Xilty, Nightshrike). The
   *  attempt springs it whatever happens: an `alwaysHit` attacker or Blazing
   *  Sun connects, but the guard is still spent, so leading with the sure hit
   *  is the correct sequencing and is rewarded. Re-arms each Cleanup. */
  firstAttackMisses?: true;
  /** A PERMANENT accuracy penalty on this card's own basic attacks, in percent
   *  (15 = lands 85% of the time). Rolled per hit, like BLIND, and skipped by
   *  the same alwaysHit / neverMiss exemptions — a card that cannot miss still
   *  cannot miss. Distinct from the instance-level `attackMissPct`, which is a
   *  TIMED penalty a card inflicts on itself (Tide's Shell Tuck); this one is
   *  part of the card. Havoc is the first: reach across the whole board, bought
   *  with a shakier hand rather than with stats. */
  basicMissPct?: number;
  electroSurge?: {
    paralyze: number; shield: number; dmgBoost: number; boostRounds: number;
    /** Basics that fire at RANGE after the Special re-arms it (Surge). Casting a
     *  Special is the whole of that round's action, so a grant made here is
     *  always spent on a LATER round's attack — which is what "one ranged attack
     *  on the next turn" means, without needing to track a round number. */
    rangedShots?: number;
  };
  /** Magic Potion (Hexvial): a landed basic hurls a random potion at the target —
   *  Poison (DOT 1), Damage (3), or Sleep (FRIGHTEN 2). */
  potionOnHit?: boolean;
  /** High Voltage Sentry (Voltcher) / BlastOff (FireFly): auto-fires this card's
   *  own Special for free on a first hit, on death, and/or on a kill.
   *  `grantFlyingRounds` grants temporary FLYING after an on-kill fire. */
  firePassiveSpecial?: { onFirstHit?: boolean; onDeath?: boolean; onKill?: boolean; grantFlyingRounds?: number };
  /** Jackpot (Highroller): a basic CRIT auto-fires the Special free; `critsForBonus`
   *  crits in one round grants +bonusHp / +bonusDmg (once per round). */
  jackpot?: { critsForBonus: number; bonusHp: number; bonusDmg: number };
  /** Iron Ore (Bolder): take half damage (round down) from attackers of these
   *  classes. */
  blockVsClasses?: string[];
  /** Diamond's Edge (Kimberlite): basic attacks multiply their damage by this vs a
   *  SHIELDED target. */
  bonusVsShield?: number;
  /** Shell Cracker (Firecrack): a landed basic strips up to N more shields off
   *  the target, after the hit itself. */
  onHitStripShields?: number;
  /** Explosive Power (Dynomight): basics deal `mult`× damage vs any listed
   *  cardClass (e.g. Warrior/Tank). Stacks with bonusVsShield. */
  bonusVsClass?: { classes: string[]; mult: number };
  /** Icicle Weapon (Blackice): the card's basic DMG equals its CURRENT shields
   *  (its armour IS its weapon), instead of the printed dmg. */
  weaponFromShields?: boolean;
  /** Shatter (Coilblade): a landed basic on a FROZEN target shatters the ice —
   *  `shatterFrozen` splash damage to enemies adjacent to it. */
  shatterFrozen?: number;
  /** Bounty (Scallywag): when an OPPONENT fires a Special, this card answers with a
   *  status on the caster (reactive burn). */
  onEnemySpecial?: { status: { kind: StatusKind; duration: number; power: number } };
  /** Graveyard (Destro): +1 DMG for every allied card that has died this game. */
  graveyardDmg?: boolean;
  /** Gaslighting (Liza): when any ALLY lands a kill, that ally gains +`dmg` DMG
   *  for `rounds` (until end of next round). */
  allyKillBuff?: { dmg: number; rounds: number };
  /** Extra element/class/tribe auras beyond the primary `aura` (Kloud's
   *  Mage+Ranged buff). */
  auras?: AuraBonusDef[];
  /** Extra ELEMENT auras this card carries beyond its own element (SirCrest,
   *  a DAWN mage who also wields PYRO Scorch and AQUA Flow Change). The card
   *  behaves as if it belonged to each listed element for aura purposes — its
   *  basics apply that element's on-hit aura, and it runs that element's
   *  on-summon aura when it lands. */
  elementAuras?: Element[];
  /** Golden Resonance (Lithara): each successful Special use grants +shields and
   *  +DMG (stacking). */
  onSpecialUse?: {
    shields?: number;
    dmg?: number;
    /** Super Charger (Burnout): a TIMED speed burst rather than a permanent
     *  grant — `sp` for `spRounds` rounds after each cast, through the same
     *  `applyTimedBuff` every other temporary stat change uses. Lithara's
     *  shields/DMG stay permanent and stacking; both halves live here because
     *  they answer the same trigger and splitting them would mean two hooks on
     *  one line of the cast path. */
    sp?: number;
    spRounds?: number;
  };
  /** Brutal (Brute): a basic CRIT saps N DMG off the target's attacks for the
   *  round. */
  onCritDebuff?: number;
  /** Twin Strike (Twinbolt): landing a CRIT fires a bonus `hits`×`dmg` CRIT strike
   *  at the same target, once per round. */
  onCritBonus?: { dmg: number; hits: number };
  /** Unpredictable (Ender): a SLOWER attacker (lower effective SP) has only a
   *  50% chance to hit — a conditional EVASION. */
  evadeVsSlower?: boolean;
  /** Rolling Start (Rumbler): after each basic attack it rolls this many slots
   *  further toward the enemy home. */
  advanceOnBasic?: number;
  /** Wind-Driven (Tumbleweed): the wind owns it. At the TOP of every round it
   *  stumbles this many king-steps to a random free square beside it — no
   *  direction, no intent, and nothing the player spends to stop it.
   *
   *  Start of round, not Cleanup, where `roundTick.advance` lives. Both are one
   *  moment apart on the clock and a world apart to play against: drifting at
   *  the END of a round moves the card after its owner has committed to where
   *  it stood, so every plan is undone by a die roll they never saw. Drifting
   *  FIRST means the board you are looking at is the board you are playing. */
  driftEachRound?: number;
  /** False Head (Thorny Ripper): ONE free dodge for the whole game, against a
   *  BASIC attack — melee or ranged. Specials go straight through: a cost-2
   *  blocker should turn away a swing, not someone's once-a-game payoff.
   *
   *  Blanks the whole attack rather than one hit of it: a multi-hit volley is
   *  wasted entire, because it is one ATTACK that missed. */
  falseHead?: boolean;
  /** Ride or Die (Omega): Luna grants a permanent +dmg / +hp the moment it
   *  lands. Applied at instance creation so it never misses. */
  summonSelfBuff?: { dmg: number; hp: number };
  /** Lure (Anglerfish): on summon, attackers have `pct`% reduced accuracy against
   *  this card for `rounds` rounds. */
  lure?: { pct: number; rounds: number };
  /** Mega Push (Megair): ONCE PER GAME, the first basic it lands while below
   *  `belowHp` HP also deals `dmg` to every opponent and pushes them all back
   *  `push` spaces. Spent through `CardInstance.lowHpNovaUsed`. */
  lowHpNova?: { belowHp: number; dmg: number; push: number };
  /** Ariel's Last Light: whenever an OPPONENT dies — to anything, anywhere —
   *  this card strikes the nearest surviving opponent for `dmg`. Distinct from
   *  `onDeath`, which fires when THIS card dies. */
  onOpponentDeath?: { dmg: number };
  /** Nightfang's Butler: the card enters play wearing another def's face. When
   *  the disguise is killed it does not die — it reverts to its true form at
   *  full HP (the same path Siren's Sea Terror uses), and with
   *  `strikeKillerOnReveal` it answers whoever pulled the mask off by casting
   *  its own Special at them, free. */
  disguise?: { as: string; strikeKillerOnReveal?: boolean };
  /** Salvage (Vulture): whenever ANY card dies, gain `salvageOnDeath` max HP,
   *  at most `salvageMax` times. The cap is not optional in practice: a board
   *  sees a dozen deaths in a long game and this grows off EVERY one of them,
   *  either side, so uncapped it is the only stat line in the game with no
   *  ceiling at all. */
  salvageOnDeath?: number;
  salvageMax?: number;
  /** Blood Moon (Vesper): when an opponent dies while this card lives, heal it and
   *  all its allies `deathHealAura` HP. */
  deathHealAura?: number;
  /** Diamond Kingdom (Adamant): when an allied card of `element` dies while this
   *  card lives, grant the lowest-HP surviving ally BLOCK `block` for `rounds`. */
  blockOnAllyDeath?: { block: number; rounds: number; element?: string };
  /** Boom (Doom): a time bomb. After `afterRounds` Cleanups it detonates for
   *  `dmg` to every enemy, then dies. Inert until then (0 DMG on purpose). */
  boom?: { afterRounds: number; dmg: number };
  /** Unstable Core (Nitro): a final explosion — however this card dies, it
   *  deals `deathExplosion` to every opponent on the board. Handled in
   *  defeatCard (the ONE chokepoint every death path funnels through), so unlike
   *  onDeath.aoeDmg it also fires on tick / reflect / detonation deaths. */
  deathExplosion?: number;
  /** Acorn Drop (Oak): every landed hit it TAKES sprouts `count` token(s). */
  spawnOnHitTaken?: {
    token: string;
    count: number;
    /** Sprout at most ONE volley per round, however many hits land. Without it
     *  the spawn scales with `landedHits`, so a single four-hit attacker sprouts
     *  four — the card punishes being swung at, not being ground down. */
    oncePerRound?: boolean; /** Living-token ceiling. Absent = uncapped. */ maxAlive?: number };
  /** Rainstorm (Cloudburst): a landed basic also splashes N DMG to an enemy
   *  adjacent to the primary target — one of them, or ALL of them with
   *  `splashAll`. */
  basicSplash?: number;
  /** Cloudburst's storm hits the whole neighbourhood: every splash this card is
   *  responsible for — its own `basicSplash` AND the `splashAura` it grants its
   *  team — lands on EVERY opponent adjacent to the primary target instead of
   *  the first one found.
   *
   *  A property of the card, not of the mechanic, so Totem Spirit keeps clipping
   *  a single extra target. */
  splashAll?: boolean;
  /** Life Cycle (Aurora): this card fields Light Orbs — each incoming hit is
   *  absorbed by an orb that bursts its effect at the attacker, and every enemy
   *  death recharges one orb. */
  lightOrbs?: boolean;
  /** Vision Guard (Eagon): when hit, `onHitDeflect`% chance to take HALF damage
   *  and deal half that back to the attacker. */
  onHitDeflect?: number;
  /** King of the Wild (Leo): when an opponent is summoned (once/round), gain
   *  shields + DMG. */
  onOppSummonSelfBuff?: { shields: number; dmg: number };
  /** Power Grab (General): switchable basic-attack weapons. On move (once/round)
   *  it cycles to the next, paying that weapon's `spCost`, changing its basic's
   *  dmg × hits. Index 0 is the starting weapon. */
  weaponModes?: { name: string; dmg: number; hits: number; spCost: number }[];
  /** Raising Star (Star): a landed basic also heals every ally +N HP. */
  basicHealsTeam?: number;
  /** Liquid Serenity (Serenos): at end of a round in which it did NOT attack, heal
   *  `heal` and gain `dmg` DMG for the next round. */
  idleBuff?: { heal: number; dmg: number };
  /** Elemental Fury (Prism): lands with its Special already paid for, so the
   *  first Enchantment is free. */
  startsWithFreeSpecial?: boolean;
  /** Prism's Special arms an Enchantment rather than doing anything itself. */
  enchanter?: boolean;
  /** Contagion (Zombination): while THIS card lives, the death of any friendly
   *  Zombie sprays 2 DMG to opponents beside the corpse. It is Zombination's
   *  aura — strictly its effect — so it stops the moment Zombination is gone,
   *  unlike a trait baked into the tribe. */
  contagionAura?: boolean;
  /** Hive Mind (Keeper): living allies of `tribe` soak up to `pct`% of the HP
   *  damage aimed at this card. Applied AFTER the shield gate, so it splits
   *  what would actually have reached HP — and capped by what the swarm can
   *  actually take, since a 3 HP Beebot cannot absorb 20. */
  /** Exactly one of `tribe` / `defId` selects the swarm — a category of ally,
   *  or one specific card def by id. See `AuraBonusDef`'s "card" scope: the two
   *  fields exist for the same reason, and Keeper uses the id form so its Hive
   *  Mind is tied to the Beebot rather than to a tribe string. */
  hiveAbsorb?: { tribe?: string; defId?: string; pct: number };
  /** Periodic self effect resolved each Cleanup. */
  roundTick?: RoundTickDef;
  /** On-death revival (Bearocks). */
  onRevive?: OnReviveDef;
  /** Root Growth (Oak): all healing this card receives is multiplied by N. */
  healReceivedMult?: number;
  /** Carnage (Zhunk): when any card of `tribe` dies anywhere, this card gains
   *  the listed permanent stat bumps. */
  /** `max` is how many deaths it may feed on, for the same reason Salvage
   *  needs one — and it matters more here, because DUSK fields the token
   *  factories that produce the deaths, so the deck feeds its own scaler. */
  onTribeDeath?: { tribe: string; dmg?: number; hp?: number; sp?: number; max?: number };
  /** HP-threshold transformation (Skelider Dismount). */
  onLowHp?: OnLowHpDef;
  /** Reaction when an ENEMY card is summoned (Rock Goblin's Cave Guard,
   *  DrShock's Shocker): zap the newcomer with damage and/or a status. */
  onOppSummon?: {
    dmg?: number;
    /** The reaction shot can CRIT (Bluejay's Gustarrows). Same coin as any
     *  other CRIT — 50%, and only against an unshielded target. */
    crit?: boolean;
    status?: { kind: StatusKind; duration: number; power: number };
    /** Burning Bark (Sparky): first hop to the closest empty slot adjacent to
     *  the newcomer, then apply the reaction — chasing every fresh arrival. */
    chase?: boolean;
    /** Drone Sweep (Buzzard): instead of moving itself, drop this token into the
     *  closest empty slot beside the newcomer. The DRONE then deals `dmg` (it is
     *  adjacent by construction, so the guard's own reach never gates it). */
    spawnToken?: string;
    /** Ceiling on how many of `spawnToken` this card may have ALIVE at once.
     *
     *  `oncePerRound` is a RATE limit and does not bound the total: one drone a
     *  round across a fifteen-round match is fifteen drones, and they only ever
     *  leave the board by dying. This is the stock — Buzzard keeps one drone up,
     *  and the next summon it answers replaces nothing until that one falls. */
    spawnMaxAlive?: number;
    /** Answer at most ONE summon per round. Without it a wide summoning turn
     *  pays out a drone per body, which is the whole opponent's turn punished
     *  several times over by a single 3-cost card. */
    oncePerRound?: boolean;
    /** Ignore the reach gate — react to a newcomer ANYWHERE on the board
     *  (Velvolt Knight's Live Current).
     *
     *  The gate is right for a reaction that is a strike: something has to be
     *  in range to be hit. It is wrong for an aura, and every arrival lands in
     *  the summoning player's HOME ROW, which the Home Slot rule puts outside
     *  normal targeting entirely — so a range-gated reaction to a summon is
     *  close to a reaction to nothing. Opt-in rather than the default, because
     *  the existing carriers (Cave Guard, Shocker, Drone Sweep) are strikes and
     *  are balanced around having to reach. */
    boardWide?: boolean;
  };
  /** This card's attacks do NOT wake SLEEPING targets (Dunewraith's Nightmare —
   *  his hits ignore SLEEP's break-on-hit rule). */
  ignoresSleepWake?: boolean;
  /** Bonus DMG on the FIRST basic attack this card lands against each distinct
   *  opponent (Klipso's Harsh Winds), once per opponent for the game. */
  firstStrikeBonus?: number;
  /** A flat bonus added ONCE to the total after a basic attack resolves (not
   *  per hit), gated on board conditions (Dunewraith). Lands on the primary target. */
  basicBonus?: {
    midLane?: number; // +N while this card sits in a Mid row
    midLaneFull?: number; // +N when 4+ cards occupy the Mid rows
    vsSleeping?: number; // +N when the primary target is SLEEPING
    flat?: number; // Quartz Hound (Stone): an unconditional extra N added to the volley
  };
  /** Ethereal Trade (Ghastly): every ATTACK — basic AND an offensive Special —
   *  deals +bonusDmg but the attacker pays hpCost HP once per attack (can be
   *  lethal, like a self-damage Special). */
  attackTrade?: { bonusDmg: number; hpCost: number };
  /** On summon, spawn `count` token cards (one-shot). The token's def lives in
   *  CARD_INDEX but never appears in a deck. */
  summonSpawn?: { token: string; count: number; adjacentOnly?: boolean; spawnRadius?: number };
  /** WILD CHARGE (Golden Bull): the moment it arrives it BOLTS, straight up its
   *  column toward the enemy home row, and it does not stop for anyone.
   *
   *  Distinct from `summonAdvance`, which is the same idea for something that
   *  can be blocked: a Seed Roll halts at the first occupied slot. This one
   *  runs THROUGH — an enemy in the lane takes `dmg` PEN and is left standing
   *  where it was while the bull carries on past it, ending on the furthest
   *  open square it reached. It stops only at the board edge, a captured slot,
   *  or one of its OWN side's bodies, because a stampede that flattened its
   *  own line would be a drawback rather than a charge.
   *
   *  PEN because hooves do not care about armour — the same reasoning the
   *  `trampleDmg` rider carries. */
  summonCharge?: { dmg: number };
  /** Brightest Warrior (Radiance): on summon, scale up by the strongest foe —
   *  +`dmg` DMG and/or +`maxHp` max HP for each `per` max-HP the highest-HP
   *  opponent on the board has. */
  summonScaleFromEnemy?: { per: number; dmg?: number; maxHp?: number };
  /** Radiant Court (Imperator): on summon, scale off the ARMY already standing
   *  — `maxHp` / `dmg` per matching ally on the board.
   *
   *  The mirror of `summonScaleFromEnemy` above, pointed the other way: that one
   *  reads the strongest thing across the table, this one reads how many of your
   *  own are out. Which makes it a REWARD FOR ARRIVING LATE, and that is the
   *  point on a cost-10 body — an emperor summoned into an empty board is just
   *  an expensive card, and one summoned behind a standing court is worth the
   *  ten Gold it took to get there.
   *
   *  `element` filters who counts (omit to count every ally). The card itself is
   *  never counted: it is on the board by the time this resolves, and "+1 per
   *  ally" that silently includes yourself is a floor nobody asked for.
   *
   *  Fixed at summon, permanently — allies arriving or dying later do not move
   *  it. A live count would make a mythic's HP a moving target every time a
   *  1-cost token traded. */
  summonScaleFromKin?: { element?: string; maxHp?: number; dmg?: number };
  /** A permanent self-buff applied when a basic attack LANDS (once per attack):
   *  Volcanon's Bad Temper and the Rager Twins (+1 DMG on hit).
   *
   *  `max` caps the TOTAL permanent DMG this card may gain from its own growth —
   *  counting both this passive and any permanent `selfDmg` its Special grants,
   *  since on Volcanon both are Bad Temper and capping one would just move the
   *  ramp to the other. Cards that omit `max` are uncapped exactly as before. */
  onHitSelfBuff?: { dmg: number; max?: number };
  /** Regenerative (Squanch): a DEFENSIVE passive. At the end of each round it
   *  gains `shields` armor for every enemy hit it TOOK that round — one hit, one
   *  shield — until it is sitting on `maxShields` total. */
  shieldPerHitTaken?: { shields: number; maxShields?: number };
  /** Liquification (Bahari): heal N HP per landed basic hit (unconditional). */
  healPerHit?: number;
  /** Rager (Twins): while this card is below `hp` HP, its basic attacks deal
   *  `dmgMult`× damage (a rage downside). */
  weakBelowHp?: { hp: number; dmgMult: number };
  /** Scorched Fury's second half (Magmadon): a FLAT bonus once the card drops
   *  below `hp`. The mirror of weakBelowHp — a wounded volcano hits harder, not
   *  softer, which is what makes bleeding itself out a plan rather than a cost. */
  furyBelowHp?: { hp: number; dmg: number };
  /** Incinerate (Sol): consecutive hits on the same target within a round deal
   *  +1 DMG per hit (the ramp climbs with each landed hit). */
  incinerate?: boolean;
  /** High Speed Impact (Stormquill): +1 DMG per point of effective SP above 10. */
  /** High Speed Impact: +1 DMG per point of SP above 10, up to `cap`.
   *
   *  Both carriers are capped now — Stormquill +5, Tempest +10 — and each cap
   *  was picked from what that card's SP actually reaches in play rather than
   *  from its cost or rarity. `cap` stays OPTIONAL because unbounded is what
   *  this field used to mean, and a required cap would let a card added later
   *  inherit a ceiling nobody chose for it. Anything new carrying this passive
   *  should say a number; see either card for how to arrive at one. */
  highSpeedImpact?: { cap?: number };
  /** Apex Predator (Stormfang): +1 DMG for every `per` SP above `above`. */
  speedDmgTiered?: { above: number; per: number };
  /** Lurk (Liquark): while STEALTHed, gain +`dmg` DMG and +`sp` SP. Attacking
   *  breaks the STEALTH (so the buffs drop); Bloody Waters' kill re-applies it. */
  lurk?: { dmg: number; sp: number };
  /** Volcanic Fury (Valcana): each landed basic grows +`onHitRampUntilSpecial`
   *  DMG, accumulating in `rampDmg` — wiped the moment her Special fires. */
  onHitRampUntilSpecial?: number;
  /** Hot Shot (Eclipse): attacks never miss — ignores the caster's own BLIND
   *  and the target's EVASION (200% accuracy / ignore-evasion). */
  alwaysHit?: boolean;
  /** Shadow (Squall): can only be attacked by ADJACENT opponents — attackers a row
   *  or more away (incl. ranged) can't reach it. */
  onlyAdjacentAttackers?: boolean;
  /** This card rides something. Mounted cards move like a chess king in Prep —
   *  a diagonal costs one step, not two — the same footing FLYING already had.
   *  A mount that is LOST puts its rider back on foot: Skelider's Dismount sets
   *  `transformed`, and the king-move goes with it. */
  mounted?: boolean;
  /** SP the MOUNT provides, on top of the printed line (Thunder's bike).
   *
   *  Not baked into `sp`, and the difference is the whole point: this is the
   *  animal or machine moving, so it goes when the mount goes. `transformed` is
   *  the dismount flag — the same one that takes the king-move away — and this
   *  reads it, so a dismounted rider is back on its own legs at its printed
   *  speed.
   *
   *  It also keeps the stat formula honest. The printed line is what the card
   *  is costed on; a mount-carried bonus is an ABILITY, and abilities are what
   *  the ±2 band exists to leave room for. Baking the same points into `sp`
   *  would have put the card over the curve for something it does not always
   *  have. */
  mountedSp?: number;
  /** Long Reach (Shadow Horsemen): a MELEE card whose BASIC attack also reaches
   *  up to N along the four straight lines — ahead, behind, and to either side.
   *  Diagonals are NOT extended; those stay at the usual adjacent step, so the
   *  threat range is a cross laid over the king-move square rather than a bigger
   *  box. Enemy bodies in between block it, the same rule ranged shots follow —
   *  a rider reaches PAST its own allies but not through an enemy front line.
   *  Basics only: melee Specials keep their own reach. */
  basicLineReach?: number;
  /** Discharge (ARC): the power this card built up THIS ROUND — its round-only
   *  DMG bonus, which Hyper Power Surge's kills feed, Light Slasher's chain
   *  included — does not just expire at Cleanup. It discharges: that much
   *  damage to every opponent around it (adjacent), then resets with the round.
   *  No kill, no charge, nothing to discharge. Owner, 2026-12-14: "it's
   *  supposed to discharge the power gained in the round to everything around
   *  it". */
  dischargeRoundPower?: boolean;
  /** Zap (ARC): this card's basic attack leaves a clean target ELECTRIFIED,
   *  whether or not the element-wide BOLT_ELECTRIFY_ON_HIT is on. Owner,
   *  2026-12-14: "give arc the zap basic attack ... back. That was his
   *  specialty." */
  electrifyOnHit?: boolean;
  /** Echolocation (The Deepest): the card is BLIND and aims by sound. Its BASIC
   *  attack can only find a target that is either right beside it (king reach,
   *  chebyshev ≤ 1) or that MOVED this round — footsteps it can hear anywhere on
   *  the board. A stationary enemy out of arm's reach is silent and untargetable.
   *  Basics only; a board-wide Special (its Sinkhole quake) is felt through the
   *  ground and ignores this. */
  targetsOnSound?: boolean;
  /** Gate the firstStrikeBonus so it only applies while this card stands on the
   *  enemy battlefield (Squall's Shadow first-strike). */
  firstStrikeEnemySideOnly?: boolean;
  /** Shadow Haunter (Ravven): its EVASION is CONDITIONAL — live only while the
   *  card stands on the enemy battlefield. On its own ground it dodges nothing,
   *  so the keyword is a raider's reward, not a permanent shield. Read through
   *  `hasEvasion()`, never `keywords.EVASION` directly, or the gate is skipped. */
  evasionEnemySideOnly?: boolean;
  /** Fallow's trapper aura: a landed CRIT pins whatever it hits. */
  critStatus?: { kind: StatusKind; duration: number; power: number };
  /** Brightling Ball (Shine): when an ALLY of this card is killed, it answers
   *  the killer. `oneUse` spends it for the rest of the game. */
  onAllyKilled?: {
    dmg?: number;
    status?: { kind: StatusKind; duration: number; power: number };
    oneUse?: boolean;
    /** Hartwood's Overwatch: answer at most once per ROUND (not once per game). */
    oncePerRound?: boolean;
  };
  /** Obsidian Claws (Obsidian): SP is replaced by this while the card is
   *  STEALTHed — underground it moves far faster than it does in the open. */
  spWhileStealthed?: number;
  /** Pride Guardian (Monger): the first time each ALLY takes a hit, this card
   *  throws it `shields`. Once per ally, tracked on the ally itself. */
  onAllyHitShield?: number;
  /** Officer Down (Police Car): when a living ALLY takes a landed hit and
   *  survives, this card spawns `count` tokens beside itself.
   *
   *  The mirror of `onAllyHitShield` above. `oncePerRound` is gated on the
   *  HOLDER rather than the ally — two allies being hit in a round must not fire
   *  it twice — and `maxAlive` is a real ceiling, because a free body per ally
   *  hit is otherwise unbounded on a cheap card. */
  onAllyHitSpawn?: { token: string; count: number; oncePerRound?: boolean; maxAlive?: number };
  /** Morning Dew (Vernal): its basic attack may be aimed at an ALLY, healing
   *  them for its DMG instead of striking. Allies become legal basic targets. */
  basicHealsAllies?: boolean;
  /** Ice Armor (Glacius, owner 2026-10-03): its basic attack may be aimed at an
   *  ALLY in reach, granting it `shields` — ONCE PER SHOT aimed at an ally, so
   *  his two shots can plate two allies, one ally twice, or one ally and one
   *  foe (`plateAlly`, owner 2026-10-03). No status: it froze the ally too until the owner dropped that.
   *  Offered to the player only (`allyShieldTargets`): it is never in
   *  `validTargets`, so the AI, Auto and hit-spreading keep swinging at foes. */
  basicShieldsAllies?: { shields: number };
  /** Gate Keeper (Veil): grant this many shields to SELF on summon (a passive
   *  grant, not a base stat, so it stays off the cost curve). */
  /** Display names for this card's passives, keyed by the def field each one
   *  comes from. The card face prints "Wind Wake — every landed hit shoves…"
   *  instead of an unnamed sentence. Per-CARD, not per-field, because the same
   *  mechanic is named differently on different cards: summonSelfShields is
   *  "War Ready" on WarPhant and "War Mount" on Crystal Sabor. */
  passiveNames?: Record<string, string>;
  /** Intimidation (Oakgre): while this card lives, every ENEMY within `rows`
   *  rows of it whose own DMG is LOWER than this card's loses `dmg` from its
   *  BASIC attacks. Unlike `aura` — which buffs allies by tribe/class/element —
   *  this reaches across the board and is gated on a live stat comparison, so a
   *  card that grows past the intimidator stops being cowed by it.
   *
   *  Only basics: it is read inside effectiveDmg, and Specials carry their own
   *  printed damage rather than routing through it. */
  intimidate?: { dmg: number; rows: number };
  /** Broodmother (Aranea): a STANDING aura — allied cards of this tribe hit for
   *  +`dmg` while a living holder is on the board.
   *
   *  Not `onDeath.allyTribeBuffDmg`, which is the Wedded Wraith's parting gift
   *  and permanent. This one is rented: kill the queen and the brood goes back
   *  to normal, which is what makes her worth targeting. Read live in
   *  `dmgBeforeIntimidation`, so it follows tokens spawned after she landed. */
  tribeDmgAura?: { tribe: string; dmg: number };
  /** Blinding Star (Supernova): while this card lives, every OPPONENT's basic
   *  attack rolls a flat BLINDING_STAR_MISS_PCT chance to miss — board-wide,
   *  range-free, per hit.
   *
   *  It used to suppress the attacker's extra splash target instead, which only
   *  bit against the few cards carrying `basicSplash` or `splashAura` and was
   *  inert against everything else. See auras.ts for why 10%. */
  blindingStar?: boolean;
  /** A team aura: while this card lives, its side's basic attacks also clip ONE
   *  extra adjacent target.
   *
   *  `true` = the extra target takes FULL basic damage (Totem Spirit).
   *  A number = it takes that flat amount instead (Cloudburst's Downpour, which
   *  hands the whole team a chip rather than a second full hit).
   *  With both on the board the stronger one wins. */
  splashAura?: boolean | number;
  /** Equestrian's aura: while it lives, its allies can't be WEAKENed (immune to
   *  stat reduction). */
  statDropImmuneAura?: boolean;
  /** Purelight (Halo): while it lives, its DAWN allies can't be BLINDed, and
   *  their attacks pierce enemy EVASION (light always finds its mark). */
  purelightAura?: boolean;
  /** Totem Spirit (Totem): while it stands, THIS SIDE's basic attacks cannot
   *  miss, and they find what they should not be able to see — through STEALTH,
   *  and through the Home-Slot rule that otherwise blinds a card in its own home
   *  row to the enemy home row.
   *
   *  Team-wide and element-agnostic, unlike Purelight (DAWN allies only). Two
   *  dodges deliberately survive it, the same two that survive Blazing Sun: a
   *  banked guaranteed dodge (Hoax's Blur) and an intercepting Light Orb. Those
   *  are not the attack missing — they are a charge being spent to stop it. */
  totemSpiritAura?: boolean;
  summonSelfShields?: number;
  /** Fog Settlement (Misty): on summon, its owner's battlefield gains N rounds
   *  of the fog (see PlayerState.foggedRounds). */
  summonFog?: number;
  /** War Mount (Crystal Sabor): a mounted Ranger also mauls what it stands beside —
   *  its BASIC gains +N damage against a target inside melee reach. Modelled as
   *  a proximity bonus rather than a literal second attack, which keeps it on
   *  one damage path instead of inventing a dual-attack system. */
  meleeBonusDmg?: number;
  /** Stomp (Bootlegger): fires the moment this card MOVES onto the enemy half
   *  of the board (two-plus rows from its own home), once per crossing. */
  onEnterEnemySide?: { dmg: number; pen?: boolean };
  /** War Ready (WarPhant): shields gained on CROSSING into a Mid row. Read on
   *  both sides of the step like Stomp, so shuffling between two mid rows does
   *  not farm it. */
  onEnterMidRow?: { shields: number };
  /** Seed Roll (Oak): on summon, roll forward this many rows toward the enemy
   *  home, stopping at the first occupied/captured slot or the board edge. */
  summonAdvance?: number;
  /** Wind Wake (Zephyra): every landed hit shoves the victim back a slot. */
  onHitPush?: number;
  /** Gate Keeper (Veil): the first time this card's shields break to 0, gain
   *  these permanent buffs. */
  onShieldBreak?: { dmg?: number; sp?: number; status?: { kind: StatusKind; duration: number; power: number } };
  /** Rocky Force Field (Rhyolite): a coin-flip chance (0–100) to dodge a RANGED
   *  attacker's hit entirely. */
  blocksRangedChance?: number;
  /** Hastened Assault (WolfBane): basic attacks CRIT only when this card is
   *  faster (higher effective SP) than the target; `healPerCrit` heals on each
   *  critical hit landed. */
  critIfFaster?: boolean;
  healPerCrit?: number;
  /** Tribe tag (Reptile, Dragon, SeaC, Avian, …) — used by tribe-scoped auras
   *  and tribe payoffs. Free-text; no effect on its own. */
  tribe?: string | string[];
  /** A persistent per-card aura: while this card is alive on the board, it grants
   *  a flat DMG/SP bonus to matching living allies (incl. itself if it matches).
   *  Non-stacking — the single highest matching aura applies, never sums. */
  aura?: AuraBonusDef;
  /** A Talent: a FREE, once-per-game Battle-Phase ability (fired instead of a
   *  basic attack). After it fires the card reverts to passive-only. */
  talent?: {
    name: string; text: string; handler: string; params?: Record<string, number | string>;
    /** Who the Talent aims at. Specials have always declared this; Talents did
     *  not, so `talentTargets` handed every handler the ENEMY list and an
     *  ally-targeting Talent silently did nothing (Stone's Search and Rescue).
     *  Omitted = enemies, which is what every existing Talent wants. */
    targetSide?: "enemy" | "ally" | "self";
    /** Reaches like a Ranged attack (any slot) even on a Melee card — the same
     *  flag a Special carries. `talentTargets` used to measure every Talent by
     *  the card's SPECIAL, so a Talent on a card with no Special was always
     *  melee whatever it declared (Quasar's Starfall). */
    ranged?: boolean;
  };
  /** Wind Warp (Rayfen): distance is no object when it MOVES — it may step out
   *  of the wind onto any open slot on the board, however far.
   *
   *  Movement only. Every other rule still binds: it needs SP above zero, it
   *  cannot land on an occupied or captured slot, a pinning status still stops
   *  it, and — the one that matters — the home-to-home ban still holds, so it
   *  cannot leave its own home row and take an enemy home slot in a single move.
   *  That rule exists to stop a fast card stealing a capture before the opponent
   *  has a turn to answer, and a card that can cross the whole board is exactly
   *  what it was written for. */
  windWarp?: boolean;
  /** Catapult-style passives: this card may target the enemy Home row from
   *  anywhere (skips the Home Slot Targeting Rule). */
  ignoresHomeRule?: boolean;
  /** THE GIANTS (Floor 5): this card's BASIC attack reaches the whole board.
   *
   *  Reach only. `ignoresHomeRule` — Catapult's — is the neighbouring flag and
   *  does MORE than this: it also skips the sight screen and the enemy-home
   *  rule, so a card carrying it lobs over everything. A Floor-5 giant is tall,
   *  not omniscient: an enemy body on the straight line still blocks the shot,
   *  which is what keeps the player's free wall of Fortress Gates meaningful on
   *  the one floor where every boss outranges them.
   *
   *  Expressed as the same widening the home-defence branch already performs
   *  (`reach = state.boardSize`), so there is one idea of "the whole board" in
   *  the targeting code rather than two. */
  fullBoardBasic?: true;
  /** Hibernation-style passives: negative statuses never land on this card
   *  (ROOT/BURN/SLEEP/etc. are all refused). */
  statusImmune?: boolean;
  /** Transfusion (Thorn): at Cleanup, this card heals HP equal to the total
   *  BLEED damage dealt to its enemies that round (its own BLEED + any teammate
   *  BLEED). Capped at maxHp; no heal while dead. */
  healsFromBleed?: boolean;
  /** On-death retaliation (Lingering Venom / Bird Bomb): when this card is
   *  killed by an attack, deal dmg back to the killer. Direct damage — no
   *  evasion, no reflect chains. DOT/self-damage deaths have no killer.
   *  `rowAhead` (FireBird Burnout) instead blasts the enemy row directly ahead
   *  of where this card died, regardless of who the killer was. */
  onDeath?: {
    dmg: number;
    pen?: boolean;
    rowAhead?: boolean;
    /** Pop (Florence): as it dies, deal this to EVERY opponent immediately. */
    aoeDmg?: number;
    /** KaBoooom (Canister): on death, deal `dmg` to EVERY card on the board
     *  (both sides) except those of `exceptElement`. */
    /** A detonation on death. `radius` is a king-move distance from the body:
     *  1 = the eight squares around it. Omitted = the whole board, which is
     *  what this was before Canister's blast was given a blast radius. */
    boardBlast?: { dmg: number; exceptElement?: string; radius?: number };
    /** Out with a Bang (Taper): on death, apply a status to every opponent in
     *  their far (home) row. */
    farRowStatus?: { kind: StatusKind; duration: number; power: number };
    /** Meteor (Cosmic): as it dies it flags a strike that lands at the END of
     *  the round — `roundEndAoe` DMG to every opponent, fired from Cleanup. */
    roundEndAoe?: number;
    /** Last Waltz (Wedded Wraith): as she falls, every surviving ally of this
     *  tribe takes a permanent +DMG, and enemies in range are FRIGHTENed. */
    allyTribeBuffDmg?: { tribe: string; dmg: number };
    /** WarPhant: the rider survives the mount and keeps fighting. */
    spawnToken?: { token: string; count: number };
    frightenInRange?: number; // rounds of FRIGHTEN on reachable enemies
    /** SHATTER (Blackice Crystal): it bursts as it dies and applies a status to
     *  every opponent in the eight squares around it. The generic form of
     *  `frightenInRange` — kill the crystal and it still gets you. */
    inRangeStatus?: { kind: StatusKind; duration: number; power: number };
    /** Bird Bomb: the body detonates — this much to EVERY opponent inside the
     *  dying card's own attack reach, measured from the slot it fell on.
     *
     *  Distinct from `dmg` + `inRangeOnly`, which is a grudge against whoever
     *  landed the kill and hits exactly one card; and from `boardBlast`, whose
     *  radius is a fixed king-distance rather than the card's reach. A bomb does
     *  not care who set it off. */
    inRangeDmg?: number;
    /** Contagion (Zombination's zombies): damage to enemies ADJACENT TO THE
     *  SLOT IT FELL ON. Distinct from `dmg`, which retaliates against whoever
     *  landed the kill — a zombie bursting is not a grudge, so it hits whatever
     *  was standing next to it however it died. */
    /** Prism: as it falls it hands its armed Enchantment to an ally. Passes on
     *  whatever was actually loaded, or this mode when nothing was. */
    passEnchant?: EnchantMode;
    /** Lingering Venom (Widowbite): the killer is left carrying a status rather
     *  than just taking a hit back. Applied even when `dmg` is 0. */
    killerStatus?: { kind: StatusKind; duration: number; power: number };
    /** Gate the retaliation on the killer being within the DYING card's own
     *  attack reach, measured from the slot it fell on — a melee card's grudge
     *  can't cross the board, so a sniper picks it off unpunished. */
    inRangeOnly?: boolean;
  };
  /** On-summon passive (Fire Blast / Fury Unleashed): fires the moment the
   *  card lands, through the same handler registry as Specials. Free — not a
   *  Special, so no magic cost, no cooldown, no summon-turn lockout. Targets
   *  obey normal targeting rules; params.rowAhead=1 limits them to the row
   *  directly ahead of where it was summoned. */
  onSummon?: {
    /** Fire this card's OWN Special as it lands, free — no magic, no cooldown,
     *  no summon-turn lockout.
     *
     *  A flag rather than a copy of the Special's handler and params into the
     *  fields below, which is the obvious way to write it and the wrong one:
     *  two descriptions of one effect drift the first time the Special is
     *  retuned, and the card then does something its own text no longer says.
     *  Routed through `fireCardSpecial`, so target selection, `targetSide` and
     *  the re-entrancy guard are the same ones the ordinary cast uses. */
    castsOwnSpecial?: true;
    /** Optional — omit for a pure self-status on-summon (Frostveil's Icy Mist). */
    handler?: string;
    params?: Record<string, number | string>;
    /** Who the on-summon effect hits. Default "enemy". "ally" fires an ally
     *  handler (grantShield/buffSp/heal) on friendly cards in the forward area
     *  (Smith Reforged, Duster Dust Off). */
    targetSide?: "enemy" | "ally";
    /** A buff status the summoned card grants ITSELF (e.g. STEALTH for N rounds). */
    selfStatus?: StatusKind;
    selfStatusDuration?: number;
    /** Frostveil's Icy Mist: while the self-status (STEALTH) is up, each kill
     *  extends its duration by this many rounds. */
    extendSelfStatusOnKill?: number;
  };
  special?: SpecialDef;
  // future: spells / traps / talents / auras beyond the LEAF alpha aura
}

export type AutoMode = "manual" | "basic" | "full";

/** A board coordinate. Plain numbers, not a 0|1|2|3 literal union: the union
 *  pinned the whole game to a 4×4 grid at the TYPE level, so no larger board was
 *  expressible. Bounds are enforced at runtime against `state.boardSize`
 *  (canSummon / canMoveTo / the walkers all range-check), not by the type. */
export interface Pos {
  row: number;
  col: number;
}

export interface CardInstance {
  instanceId: string;
  defId: string;
  owner: PlayerId;
  curHp: number;
  maxHp: number; // can grow/shrink via DRAIN
  curShields: number;
  dmgBonus: number; // permanent DMG modifiers (DRAIN, on-kill buffs)
  /** Shields this body has banked from its own on-kill `gainShields`, for
   *  `gainShieldsMax`. Its own counter: `curShields` is spent and refilled by
   *  everything, so it cannot say how much the kills have already paid out. */
  killShields?: number;
  dmgBonusRound: number; // DMG buff that resets each Cleanup (on-kill "for the round")
  spBonus: number; // permanent SP modifiers (on-kill buffs, GALE Zephyr)
  /** SP First Light (DAWN) has added so far — capped at DAWN_SP_GROWTH. */
  dawnSpGrown?: number;
  /** Level Up grants taken, for `randomStatMax`. Its own counter rather than
   *  reading the three stats back: `dmgBonus` and `spBonus` are shared with
   *  every other permanent-stack source, so a member with a second one would
   *  have filled its own ceiling with points Level Up never granted. */
  levelUps: number;
  spBonusRound: number; // SP buff that resets each Cleanup (AQUA Flow Change Steam)
  hitsBonus: number; // permanent extra basic hits (Fenrir On Kill)
  /** The Flow this AQUA card picked at summon, kept so the tide can deepen it
   *  later (see `AQUA_TIDE_EVERY`). Set at the two PERMANENT `applyFlow` call
   *  sites; absent on anything that never chose one. */
  flowMode?: "water" | "ice" | "steam";   // mirrors auras.ts FlowMode
  /** How many tides this card has already taken, against `AQUA_TIDE_MAX`. */
  tideTicks?: number;
  /** Which beat of the four-beat `prowl` cycle this card is on. */
  prowlStep?: number;
  /** A boulder loosed during THIS Cleanup: hold its roll for one tick.
   *
   *  On the INSTANCE for the reason `roundTickFired` is — step 4 of Cleanup
   *  clears `summonedThisRound` just BEFORE the round ticks run, so "was this
   *  born a moment ago" cannot be asked of that flag. Without it a boulder
   *  lands in the row in front of the giant and is already past it before the
   *  player ever sees it there, which makes the card's own text a lie. */
  rollHeld?: boolean;
  /** How much of this card's `dmgBonus` is JUGGERNAUT momentum right now, so a
   *  reset takes back exactly what the run put on and nothing else. */
  momentumDmg?: number;
  /** …and the same bookkeeping for THE PACK, which recomputes every round and
   *  so has to be able to hand back exactly what it last gave. */
  packBonus?: number;
  /** A flat multiplier on THIS BODY's stats. Absent = 1 (every ordinary card).
   *
   *  The instance model has no printed base stats — DMG and SP exist only as
   *  deltas layered on the def at read time — so a card that is "half of what
   *  it says" cannot be expressed by editing the instance's numbers. Stamping a
   *  negative `dmgBonus` (the trick `onRevive.decay` uses) gets the first read
   *  right and every later one wrong: an on-kill buff then climbs back off the
   *  halved floor rather than a halved ceiling.
   *
   *  So it is a MULTIPLIER, read at the same three places the printed stats are:
   *  `effectiveDmg`, `effectiveSp`, and `resolveHit` for Special damage. HP and
   *  shields are absolute on the instance, so those are scaled once at
   *  placement instead (see `scaleInstance`).
   *
   *  Used by BOSS TAMING (0.5) and by an ENRAGED boss (>1). */
  statScale?: number;
  /** The arrival damage this body actually landed with, when whatever raised
   *  it overrode its card's own: Kloud's half-strength Thundering Hurricane
   *  lands for 8, not the full storm's 15. Absent = the card's own number.
   *  Read by the card view, so the storm's card says what it did. */
  arrivalDmg?: number;
  /** This body is a TAMED boss fighting for the player — a loaner, not a
   *  captured card. It is never in the collection.
   *
   *  Load-bearing beyond flavour: three rules scan the board for a boss-flagged
   *  card on EITHER side, and all three would misfire on a player-side boss.
   *  Slay-to-win would never trigger (a boss is still standing — yours), the
   *  home-row overrun check would count it, and the Void Tower deployment
   *  head-start reads whichever boss it finds first. Each of those now skips a
   *  tamed body, and this flag is how. */
  tamed?: boolean;
  /** ROUNDS THIS BODY HOLDS ITS OWN HOME ROW before it may step forward — the
   *  seated-boss opening, carried by the INSTANCE because it is a property of
   *  how the body was placed rather than of the card.
   *
   *  A Void Tower boss gets this from its `boss` flag and needs no stamp. A
   *  Throne's Mythic is an ownable card — it is the reward for clearing the
   *  node — so it cannot wear that flag, and the seat stamps the hold instead.
   *  See `bossHeldHome`, which is the one reader. */
  heldHomeRounds?: number;
  hitsBonusRound: number; // extra basic hits for the turn (Flow Change Liquid on multi-hit)
  tempShields: number; // shields granted "for the turn" (removed in Cleanup)
  /** Basic hits this card has LANDED on each target this round (keyed by target
   *  instanceId). Powers first-hit-only / on-second-hit riders; reset in Cleanup. */
  struckThisRound: Record<string, number>;
  /** Spread: how many bodies this one has already put up. Seeded at the card's
   *  `max` on a spawned copy, which is what makes clones sterile. */
  spawnedOnHit?: number;
  /** Instance ids this card has SPAWNED, for a per-card fleet cap
   *  (`onOppSummon.spawnMaxAlive`). Tokens are indistinguishable on the board —
   *  every drone is `bolt_drone_tok` — so counting the owner's side would make a
   *  second Buzzard dead weight, sharing one ceiling with the first. The ids are
   *  filtered against the living each time rather than decremented on death, so
   *  nothing has to hook into `defeatCard` to keep the count honest. */
  spawnedIds?: string[];
  /** Enemy hits this card has TAKEN this round — every attack that connected,
   *  including one fully soaked by shields. Powers Squanch's Regenerative, which
   *  cashes it in at Cleanup; reset there too. */
  hitsTakenThisRound: number;
  /** Nightfall (DUSK field): its EVASION covers only the FIRST hit taken each
   *  round, so the cover is spent on the first attempt — landed or dodged — and
   *  cleared again in Cleanup. */
  fieldEvasionUsed?: boolean;
  /** An ambush loaded into the NEXT basic attack (Obsidian's Dirt Driller): it
   *  overrides both DMG and hit count for that one attack, then clears. */
  loadedStrike?: { dmg: number; hits: number };
  /** An armed Enchantment (Prism). Spent by the next BASIC attack this card
   *  makes, whoever is holding it — Prism can hand one on as it dies. */
  enchant?: EnchantMode;
  /** The last mode this card CHOSE, so the round-start re-arm reaches for the
   *  same one rather than resetting to Sharpen every round. Set when the Special
   *  arms; never cleared, because "what was I last carrying" outlives the charge
   *  itself. */
  lastEnchant?: EnchantMode;
  /** A status riding the next `attacks` basic attacks (Emberclaw's Flaming
   *  Slasher). Decremented once per attack that lands, not per hit. */
  loadedOnHit?: { kind: StatusKind; duration: number; power: number; attacks: number };
  /** Sea Terror (Siren): while transformed into another card, the defId to
   *  revert to when this form dies. Set on transform, cleared on revert. */
  transformedFrom?: string;
  /** Consecutive rounds this card has spent FROZEN. Reset the moment the freeze
   *  lifts. Read by `vsFrozenRamp` — the longer you are held, the harder the
   *  thing holding you hits. */
  frozenRounds?: number;
  /** Kills this card has made THIS BATTLE. Drives `transformAtKills`. */
  killCount?: number;
  /** King of the Wild (Leo): its once-per-round on-opp-summon buff has fired. */
  kingWildFiredRound?: boolean;
  /** Life Cycle (Aurora): the queue of Light Orbs. Each incoming hit is absorbed
   *  by the front orb, which then bursts its effect and disappears. */
  orbs?: string[];
  /** Aurora's rotation index for the orb an enemy death recharges. */
  orbCycle?: number;
  /** Per-round guard for a `oncePerRound` onAllyKilled (Hartwood's Overwatch). */
  allyKilledFiredRound?: boolean;
  /** Per-round guard for Twin Strike (Twinbolt's onCritBonus). */
  twinStrikeFiredRound?: boolean;
  /** Drone Sweep (Buzzard): one reaction per round, however many bodies the
   *  opponent summons. Reset in Cleanup with the others. */
  oppSummonFiredRound?: boolean;
  /** Per-round guard for a `oncePerRound` spawnOnHitTaken (Oak's Acorn Drop). */
  /** The round this card last made a basic attack — `attackEveryOtherRound`
   *  reads it. Absent = never. */
  lastBasicRound?: number;
  hitSpawnFiredRound?: boolean;
  /** Hot Pursuit fired this round — see `onHitByRangedAdvance`. Reset in
   *  Cleanup alongside `hitSpawnFiredRound`. */
  hotPursuitFiredRound?: boolean;
  /** `onAllyHitSpawn`'s per-round gate. On the HOLDER, not the ally: two
   *  allies taking a hit in the same round must not fire it twice. */
  allyHitSpawnFiredRound?: boolean;
  /** Permanent DMG already taken from a capped `onHitSelfBuff` (Bad Temper).
   *  Never reset — the growth is permanent, so its ceiling has to be too. */
  selfBuffGained?: number;
  /** False Head (Thorny Ripper) has been spent. Once per GAME, so this is never
   *  reset — that is the whole difference between a decoy and a dodge. */
  falseHeadUsed?: boolean;
  /** Mega Push (Megair) has gone off. Once per GAME, so this is never reset. */
  lowHpNovaUsed?: boolean;
  /** Toxic Contagion (Venomarch): a body carrying the poison bursts when it dies,
   *  splashing its neighbours. `by` is the caster's instanceId so the splash is
   *  credited to whoever infected it, not to the corpse. Only pays out while
   *  the DOT is still on the card — "dies while affected". */
  toxicSplash?: { dmg: number; by: string };
  /** One-shot guard for a `oneUse` onAllyKilled (Shine's Brightling Ball). */
  allyKilledFired: boolean;
  /** Dead Clock (RIP): bodies raised so far, counted toward spawnTriggerAt. */
  spawnTally?: number;
  /** One-shot guard for a `firstRoundOnly` roundTick (Star's Raising Star). */
  roundTickFired?: boolean;
  /** Set once this card has been shielded by a Pride Guardian, so the guard
   *  spends itself once per ALLY rather than once per hit. */
  guardedByPride?: boolean;
  /** Every opponent this card has landed a basic attack on (instanceIds).
   *  Persistent — powers first-strike-per-opponent bonuses (Klipso Harsh Winds). */
  struckEver: string[];
  /** Timed DMG/SP modifiers (team buffs, −SP debuffs); tick down each Cleanup. */
  buffs: TimedBuff[];
  /** On-revive guard (Bearocks) — set once it has revived, so it can't again. */
  revived: boolean;
  /** Weeds Offspring: the coin-flip SECOND revive has been rolled (win or lose),
   *  so it never rolls again. */
  secondReviveUsed?: boolean;
  /** Gecko Tail Drop: the once-per-game cheat-death has fired. */
  deathSaveUsed?: boolean;
  /** Electro Surge (Surge): whether the reactive charge is currently armed. */
  electroSurgeActive?: boolean;
  /** Basic attacks that fire at RANGE while this is > 0, on a card that is
   *  otherwise Melee (Surge, after Electro Surge). Decremented as each one is
   *  thrown, so it is a count of SHOTS and not a count of rounds — a shot kept
   *  in the pocket is still there next round. */
  rangedShotsLeft?: number;
  /** BlastOff (FireFly): rounds of granted temporary FLIGHT remaining. */
  flyingRoundsLeft?: number;
  /** Power Grab (General): index of the current weapon; whether it already
   *  switched this round. */
  weaponMode?: number;
  weaponSwitchedRound?: boolean;
  /** High Voltage Sentry (Voltcher): its free first-hit Special has fired. */
  autoSpecialFired?: boolean;
  /** Jackpot (Highroller): basic crits landed so far this round. */
  critsThisRound?: number;
  /** Exostone (BORE): plates taken off opponents so far this round, capped by
   *  `EXOSTONE_STEAL_PER_ROUND`. Reset at Cleanup with the other round flags. */
  platesTakenThisRound?: number;
  /** Exostone (BORE): plates this card is wearing that it TOOK, as opposed to
   *  the ones it was printed or plated with.
   *
   *  Counted separately because the cap is on the LOOT, not on the armour. A
   *  BORE card shielded by a spell or an ally aura has not stolen anything, and
   *  reading `curShields` against a ceiling would have those gifts silently stop
   *  it looting — a rule the card never claimed and the player cannot see. */
  platesStolen?: number;
  /** HP lost this round (Bolder's Vengeance reflects it). Reset at Cleanup. */
  dmgTakenThisRound?: number;
  /** Diagnosis / Red Shift: rounds this card cannot fire Specials.
   *  Ticked down at Cleanup. */
  specialLockedRounds?: number;
  /** A granted heal-over-time (Tail Drop's regrow): heals `regenPower` at each
   *  Cleanup until `regenRoundsLeft` reaches 0. */
  regenRoundsLeft?: number;
  regenPower?: number;
  /** A granted, timed BLOCK X (Adamant's Adamantize / Diamond Kingdom): while
   *  `blockRoundsLeft` > 0 this card reduces every incoming hit by `blockPower`,
   *  stacking with its own BLOCK keyword. Counts down each Cleanup. */
  blockRoundsLeft?: number;
  blockPower?: number;
  /** Volcanic Fury (Valcana): DMG accumulated from on-hit ramp, reset on Special. */
  rampDmg?: number;
  /** ONE EYES (VOID aura), the thief's half: how much DMG this card has taken
   *  off other cards. Tracked separately from `dmgBonus` because the cap is on
   *  what was STOLEN, not on the card's total buffs — a Void card that is also
   *  being buffed by an ally has not thereby stolen more. */
  voidStolen?: number;
  /** ONE EYES, the eye's half: incoming hits taken, counted so every Nth can be
   *  deflected. A COUNT and not a die roll — see VOID_DEFLECT_EVERY. */
  voidHitsTaken?: number;
  /** Magnetic Shield (Magnetite): a granted, timed REFLECT — while `reflectRoundsLeft`
   *  > 0 this card reflects `reflectPower` back at attackers. Counts down at Cleanup. */
  reflectRoundsLeft?: number;
  reflectPower?: number;
  /** Boom (Doom): Cleanups survived so far; detonates once it reaches the def's
   *  `boom.afterRounds`. */
  boomTimer?: number;
  /** Mind Bubble Channeling (Serenos): each Cleanup while `channelBuffRounds` > 0,
   *  gain `channelBuffDmg` DMG, heal `channelBuffHeal`, and self-cleanse. */
  channelBuffRounds?: number;
  channelBuffDmg?: number;
  channelBuffHeal?: number;
  /** Overheating (Heatsink Golem): the target its coils discharged into last
   *  round — a repeat is what doubles the burst. */
  lastOverheatTargetId?: string;
  /** Boomer (Firecrack): opponents this card has already struck at least once —
   *  a second strike vs the same target detonates for double. */
  boomerStruck?: string[];
  /** Shell Tuck (Tide): while tucked in, this card's OWN basic attacks miss
   *  `attackMissPct`% of the time, for `attackMissRounds` more rounds. */
  attackMissPct?: number;
  attackMissRounds?: number;
  /** Lure (Anglerfish): INCOMING attacks miss `incomingMissPct`% of the time for
   *  `incomingMissRounds` more rounds — a flat accuracy debuff on its attackers. */
  incomingMissPct?: number;
  incomingMissRounds?: number;
  /** Mark of Hoax: while marked, EVERY basic attack against this card is a
   *  guaranteed CRIT. `hoaxMarkedBy` is the marking Hoax's id — when this card
   *  dies, that Hoax banks a guaranteed dodge. Persistent (no timer). */
  hoaxMarked?: boolean;
  hoaxMarkedBy?: string;
  /** Blur (Hoax): banked one-shot auto-dodges — the next `guaranteedDodge`
   *  incoming attacks miss outright (earned when a marked target falls). */
  guaranteedDodge?: number;
  /** How many times a `decay` reviver (Zombie Husk) has come back — drives the
   *  −1-per-death stat decay. */
  reviveDecay?: number;
  /** A flat one-shot penalty to this card's NEXT basic attack's damage (Sticks'
   *  Boon Striker — statusless). Consumed and cleared after that attack. */
  nextAttackDmgDebuff?: number;
  /** HP-threshold transform guard (Skelider) — set once Dismount has fired;
   *  blocks the Special thereafter. */
  transformed: boolean;
  /** A Talent fires once per game; set true after it's used. */
  talentUsed: boolean;
  /** The next Special use is free (no magic, no cooldown) — Volcanon's Eruption
   *  On Kill grants this for the following round. Consumed when the Special fires. */
  freeSpecial: boolean;
  /** Meltdown is running (Magmadon). Set when the Special is cast, cleared on
   *  FREEZE / ROOT / death. */
  channelOn?: boolean;
  /** Turret Mode (GigaVolt): rounds of end-of-round electrified volleys left,
   *  and the damage each fires. Set by the Special. */
  turretRoundsLeft?: number;
  turretDmg?: number;
  /** How many times a capped `buffDmgEveryN` ramp has fired (Storm's Supercell
   *  stops after `maxTicks` rounds). Absent = never ramped. */
  rampTicks?: number;
  /** Already dragged back up once by an ally's `allyRevive` — the once-per-card
   *  cap lives on the REVIVED card, so it survives the keeper dying later. */
  allyRevived?: boolean;
  /** `firstAttackMisses` has been sprung this round. Set by the first basic
   *  attack AGAINST this card whether or not the miss was overridden; cleared
   *  each Cleanup. */
  firstGuardUsedRound?: boolean;
  /** One-shot guard for Gate Keeper's shield-break buff (Veil). */
  shieldBroken: boolean;
  /** Per-round guard for Powertrip's once-per-round on-kill AoE (Voltogon).
   *  Reset each Cleanup. */
  onKillAoeFiredRound: boolean;
  /** Permanent reduction to this card's Special magic cost (Heir's King Me:
   *  each kill shaves 1 off Crowned). Floored at 0 when the cost is paid. */
  specialCostReduction: number;
  /** One-time guard for an onLowHp trigger (Kraken's From the Deep surge,
   *  Skelider's Dismount) — fires once when the card first drops below its
   *  threshold. Kept separate from `transformed` so a positive surge doesn't
   *  cost the card its Special. */
  onLowHpFired: boolean;
  /** UI-only transient combat counters — bumped when a hit on this card is
   *  dodged/missed (fxMiss) or crits (fxCrit). The renderer floats "MISS"/"CRIT"
   *  over the token when the count rises. No gameplay effect. */
  fxMiss?: number;
  fxCrit?: number;
  /** Bumped when this card lands an OUT-OF-TURN strike that has no attack
   *  animation of its own — currently DAWN's Awakening, which fires the instant
   *  the card is summoned. The renderer plays a quick lunge so the damage isn't
   *  unexplained. */
  fxLunge?: number;
  /** Bumped when this card is struck by a DYING card's parting shot (DUSK's
   *  Midnight Shade). The source is already off the board by then and cannot be
   *  animated, so the telegraph has to live on the card taking the hit. */
  fxRecoil?: number;
  /** Bumped whenever this card earns — or becomes able to earn — its home-slot
   *  coin: once per Resource phase while it stands on its own home row, and once
   *  the moment it steps onto that row. The renderer floats a +1 coin off it, so
   *  the income rule is something you watch happen rather than infer from the
   *  gold counter ticking. */
  fxCoin?: number;
  /** Bumped when one of this card's PASSIVES fires, with the passive's printed
   *  name alongside it. The renderer floats the name off the token for a beat.
   *
   *  Passives are the one part of a card that happens TO the board rather than
   *  being played, so they were the one part with nothing to watch: an ability
   *  fired, some numbers moved, and the only record was a line in a log nobody
   *  reads mid-fight. Naming the passive AND flashing it on the card answers
   *  both halves of "what just happened" — what fired, and who fired it.
   *
   *  The NAME comes from `passiveNames`, which means an unnamed passive stays
   *  silent rather than floating a field name at the player. That is deliberate:
   *  `passiveNames` is the set of abilities the cards themselves advertise, so
   *  it is exactly the set worth announcing. */
  fxPassive?: number;
  fxPassiveName?: string;
  /** Bumped when PARALYZE actually COSTS this card its attack — the renderer
   *  diffs it and floats "PARALYZED" over the token.
   *
   *  A counter rather than a boolean, because the interesting event is the
   *  ROLL, not the status: PARALYZE is a coin flipped at act time, so the card
   *  carries the icon whether or not it was stopped this turn, and the one
   *  thing the player could not see was which. The status pip says "might be
   *  stopped"; this says "was". */
  fxParalyzed?: number;
  /** Bumped when a never-miss source (Blazing Sun, Totem Spirit) SAVES a swing
   *  that would otherwise have been shrugged off — the renderer floats it.
   *
   *  Same reasoning as `fxParalyzed`, pointed the other way: the effect is the
   *  ABSENCE of a miss, which is invisible by construction. A card under
   *  Blazing Sun wears its BLIND pip exactly like one that is about to whiff,
   *  and the only difference between them is a branch that quietly does not
   *  run. Without this the field's whole promise is unobservable. */
  fxNeverMiss?: number;
  /** UI-only damage readout: every point of HP this card has lost, one entry
   *  per hit, most recent last — and a counter that ticks once per entry.
   *
   *  A whole volley resolves inside ONE engine step, so the renderer never sees
   *  the intermediate states; without a list it could only ever float the last
   *  number of a three-hit attack. The renderer diffs `fxDmgSeq` against what it
   *  last drew and floats the tail it hasn't shown yet.
   *
   *  Display state, not a ledger: the tail is capped (see FX_DMG_KEEP) so a long
   *  match can't grow it without bound. Damage credit lives in `stats`. */
  /** How many deaths each death-scaler has already fed on. Separate counters:
   *  no card carries both today, and one shared counter would silently make
   *  them compete if one ever did. */
  salvageStacks?: number;
  tribeFeedStacks?: number;
  fxDmgHits?: number[];
  fxDmgSeq?: number;
  /** UI-only: every shield a BLOW has knocked off this card — a hit, a spell's
   *  damage, a wall it crossed, a strike that cracks plating off or pulls it
   *  away (see `noteShieldFx`). The renderer diffs it to play the armour
   *  animation (the plate breaking, the "🛡−N" float), so that plays only for
   *  plating a blow TOOK — never for shields that ran out (a "for the round"
   *  plate expiring in Cleanup) or melted (BURN's shred, which its round-end
   *  tick draws). A running count, not a list: all the renderer needs is how
   *  many fell since it last looked. No gameplay effect. */
  fxShieldsKnocked?: number;
  /** Extra basic hits queued for the NEXT basic attack (Dart Frog's loaded
   *  darts). Consumed the next time this card basic-attacks. */
  loadedHits: number;
  /** Active statuses. DIFFERENT kinds coexist (a card can be ROOTed and
   *  BURNing); re-applying the SAME kind refreshes it instead of stacking —
   *  same-kind stacking only when a card explicitly states it (future flag). */
  statuses: StatusEffect[];
  summonedThisRound: boolean; // summon-turn Special lockout
  /** Specials have a one-round cooldown: firing sets 2, Cleanup ticks it down,
   *  and the Special is blocked while > 0 (so: skip one full round between uses). */
  specialCooldown: number;
  /** How many times this card has fired its Special this game. Only read by
   *  Specials that opt into a `maxStacks` limit — a permanent, stacking buff
   *  otherwise grows without bound on a card left alone in a corner. */
  specialCasts: number;
  attackedThisRound: boolean; // STEALTH break tracking; reset each Cleanup
  /** Swamp Monster (Magalogoon): moving breaks its STEALTH as surely as
   *  attacking does. Per-CARD, unlike prep.movedThisTurn which is the
   *  one-move-per-turn budget for the whole side. Reset each Cleanup. */
  movedThisRound?: boolean;
  /** Which way this card's last AIMED Special or Talent pointed, and how many
   *  it has aimed (Domination's four-way corridors, lanes and rows; see
   *  `specialAimable`). `specialAim` is gone the moment a cast resolves, so this
   *  is the trace the effects read (spell-fx.ts): a count that rose this step
   *  means this step's cast pointed `dr`/`dc`, and its signature faces that way. */
  fxAim?: { dr: number; dc: number; n: number };
  /** Idle stealth (Grizzly, Magalogoon): this card moved or attacked LAST
   *  round, so it stays in the open for all of this one. Set at Cleanup from
   *  the round that just ended, so acting costs the hide for the rest of that
   *  round AND the next; one round spent still brings it back. */
  exposedFromLastRound?: boolean;
  /** The largest max-HP AURA BONUS this card has ever stood under — the aura
   *  part alone, never the total.
   *
   *  The aura part ONLY, deliberately. A stored peak of the whole effective
   *  ceiling desyncs from every direct write to `maxHp` — transforms, Sea
   *  Terror's revert, `scaleInstance`, a drain — and each of those would then
   *  read as aura growth and pay a heal for it. The bonus is the only quantity
   *  this is actually about.
   *
   *  A HIGH-WATER MARK, because an aura can be REMOVED where a permanent gain
   *  cannot. Healing on every rise with no memory makes an aura holder a
   *  renewable heal: summon it, the line heals, let it die, summon it again.
   *  The mark means each genuine new height pays once. */
  hpAuraSeen?: number;
  autoMode: AutoMode;
  pos: Pos | null; // null only transiently (never for a living board card)
}

export interface HandCard {
  handId: string; // unique per dealt copy
  defId: string;
}

// ── Spells ───────────────────────────────────────────────────────────────────
// A Spell is not a Champion: no stats, no board slot, can't be attacked. It's a
// one-time Prep-Phase effect paid from the magic pool, once per game. (Canon
// rules put Spells in the same deck as Champions; for now each player carries a
// separate spellbook derived from their deck's elements — see spells.ts.)

// "choice" = a modal spell the caster resolves one of two ways at cast time
// (Chill: an attack on a foe, or a shield on an ally). It reuses the damage
// fields (dmg/status) for the attack mode and allyShield for the shield mode;
// the CAST_SPELL intent's `mode` picks which.
// "field" = a Cost-6 board-wide terrain buff (the mirror of a Wall): no target,
// empowers the caster's SAME-element allies for a few rounds. See FieldState.
// "trap" = a Cost-2/8 hidden mine on a single EMPTY slot. Unlike a wall (a
// whole row, visible, expiring) a trap is one square, concealed from the
// opponent, and waits indefinitely until an enemy MOVES onto it.
export type SpellKind =
  | "damage" | "heal" | "wall" | "aoe" | "choice" | "field" | "convert" | "trap";

/** A hidden mine on ONE slot, laid by a trap spell. Occupies no space and does
 *  not block movement or line of sight — it simply waits. Triggers when an
 *  ENEMY card MOVES onto its square (ranged attacks and adjacency do nothing),
 *  then is spent.
 *
 *  Distinct from a Wall in three ways: a single square rather than a row, no
 *  expiry, and CONCEALED — the UI shows it to its owner only, so walking into
 *  one is a real mistake rather than a visible toll. */
export interface TrapState {
  owner: PlayerId;
  /** Set for trap SPELLS (names/logs via getSpell). On-kill traps laid by a
   *  card (Nightbriar) leave this empty and carry `label` instead. */
  spellId?: string;
  /** Display name when there's no spell behind the trap (Nightbriar's Dark Hunting). */
  label?: string;
  element: Element;
  pos: Pos;
  dmg: number;
  pen?: boolean;
  status?: { kind: StatusKind; duration: number; power: number };
  /** A SECOND status riding along with `status`. Snare and Overgrowth print a
   *  ROOT and a BLEED, and declare them in two places — the ROOT inside `trap`,
   *  the BLEED as the spell's own top-level `status`. The trap branch only ever
   *  copied the first, so the BLEED half of both cards never happened. */
  extraStatus?: { kind: StatusKind; duration: number; power: number };
  /** Inferno Pit: the payload also hits opponents adjacent to the victim. */
  splash?: boolean;
  /** Dark Hunting: heal `sourceId` by the HP the primary victim loses when the
   *  trap springs (LIFESTEAL), mirroring Nightbriar's Special. */
  lifesteal?: number;
  sourceId?: string;
}

/** A row-level "wall" laid down by a Cost-4 spell. Occupies no slot; triggers
 *  only when an ENEMY card MOVES into its row (ranged attacks pass through). */
/** A buff granted to the wall owner's SAME-element allies while they stand in
 *  the wall's row (stacks additively with the card's own keywords). */
export interface WallAllyBuff {
  block?: number; // +BLOCK (Stone Wall)
  evasion?: boolean; // EVASION (Veil of Shadows)
  dmgReduction?: number; // flat −N incoming, unnamed (Radiant Barrier)
}

export interface WallState {
  owner: PlayerId;
  spellId: string;
  element: Element;
  row: number;
  dmg: number;
  status?: { kind: StatusKind; duration: number; power: number };
  push?: number;
  stripShields?: number; // strip N shields on entry, before the dmg (Stone Wall)
  allyBuff?: WallAllyBuff;
  /** Copied off the spell — see `SpellDef.wall.stopsFlying`. Stored on the wall
   *  rather than re-read from the spell so a wall behaves the way it did when it
   *  was raised, whatever the def says later. */
  stopsFlying?: boolean;
  roundsLeft: number;
}

/** A Cost-6 Field's buffs, granted to the caster's SAME-element allies while
 *  it's up. Per-round (applied at Cleanup): `regen` heals, `shield` adds armor.
 *  Passive-while-up (read live by the effective-stat / combat helpers):
 *  `sp`, `dmgBonus`, `block`, `reflect`. */
export interface FieldBuff {
  regen?: number;
  shield?: number;
  sp?: number;
  dmgBonus?: number;
  block?: number;
  reflect?: number;
  evasion?: boolean;      // element allies gain EVASION while up (Nightfall)
  /** Jetstream (owner, 2026-10-04): every element ally GAINS this much SP for
   *  good on the cast, and again at each Cleanup the field will still be up
   *  for — +3, +6, +9 over a 3-round field. Real gains (spBonus), so GALE's
   *  Zephyr counts them, held to GALE_SP_CAP like Zephyr's own ramp. */
  spPerRound?: number;
  specialDiscount?: number; // BOLT Specials cost −N while up (Power Grid), floors at 1
  electrify?: number;       // +N extra Electrify DMG vs statused foes (Power Grid)
  /** Dense Fog (AQUA): the only field that debuffs the OPPONENT rather than
   *  buffing its owner — every attack by the field owner's ENEMIES rolls to
   *  miss, the same coin the BLIND check uses. */
  enemyMissChance?: boolean;
  /** Downpour: at the start of every round the owner re-picks a Flow Change and
   *  it lands on ALL their element allies, not just a newly-summoned one. */
  flowRepick?: boolean;
  /** Blazing Sun: the field owner's element allies cannot miss — negates BLIND,
   *  the target's EVASION, and any other roll-to-hit. */
  neverMiss?: boolean;
  /** Blazing Sun: the field owner's element allies can see and target STEALTH
   *  cards, which are otherwise untargetable until they attack. */
  seeStealth?: boolean;
  /** Lushfield: statuses of these kinds, applied by the field owner's side,
   *  land with +`rounds` extra duration. Declared as data rather than hardcoded
   *  to BLEED/ROOT so another element's field can reuse the mechanic. */
  extendStatus?: { kinds: StatusKind[]; rounds: number };
  /** Nightfall: every DRAIN instance steals +N extra max HP. Element-matched
   *  like the other bonuses, so only DUSK cards under a DUSK field get it. */
  drainBonus?: number;
  /** Jetstream: every knockback the field OWNER causes travels +N further.
   *  Owner-scoped, not element-matched — the text reads "all knockback / push
   *  effects", and a push can come from a spell or a wall with no card behind
   *  it at all. */
  push?: number;
  /** Heatwave: BURN the field owner inflicted on its ENEMIES stops expiring
   *  while the field is up (their BURN durations don't tick down). */
  burnPersists?: boolean;
}

/** A live board-wide Field (the mirror of a WallState). No slot/row; buffs the
 *  owner's element allies for `roundsLeft` rounds, then lifts at Cleanup. */
export interface FieldState extends FieldBuff {
  owner: PlayerId;
  spellId: string;
  element: Element;
  roundsLeft: number;
  /** Standing terrain (§4): a region's Field spell runs for the WHOLE battle
   *  rather than a few rounds, so Cleanup neither ticks nor removes it. Cast
   *  fields leave this unset and expire normally. */
  permanent?: boolean;
  /** Downpour: the round its Flow re-pick was last offered. Without this the
   *  re-entrant check that catches a SECOND player in hot-seat immediately
   *  re-opens the prompt for the player who just answered — forever. */
  repickRound?: number;
}

export interface SpellDef {
  id: string;
  name: string;
  element: Element;
  cost: number;
  kind: SpellKind;
  text: string;
  /** Flavour text, attached at load from data/lore/. See CardDef.lore. */
  lore?: string;
  /** Borrow another spell's picture. Art is `/spells/<id>.webp` by default, so
   *  two spells that trade roles would otherwise have to trade FILES — and the
   *  next reader would find `leaf_sprout.webp` showing a bramble with nothing
   *  to say why. Naming the borrowed id keeps that visible in the data. */
  art?: string;
  /** Field spells (kind "field"): the board-wide buff + how long it lasts. */
  field?: FieldBuff & { rounds: number };
  /** Conversion spells (kind "convert"): the magic paid as `cost` comes back as
   *  N Gold. No target — it just moves value between the two resources. */
  gainGold?: number;
  // ── damage spells (need an enemy target) ──
  dmg?: number;
  pen?: boolean;
  status?: { kind: StatusKind; duration: number; power: number }; // onto the enemy target
  push?: number; // push the enemy target back N (if open)
  /** A single-target damage Spell that also catches everything packed around
   *  the victim — the eight squares surrounding it, same reading of "adjacent"
   *  the Inferno Pit trap uses.
   *
   *  ITS OWN NUMBERS, not the primary's. A splash that hit for the printed
   *  damage would not be a splash, it would be an area spell sold at
   *  single-target price; the whole shape is "the one you aimed at, and less to
   *  its neighbours". */
  splash?: { dmg: number; status?: { kind: StatusKind; duration: number; power: number } };
  /** AoE spells (kind "aoe"): which opponents the dmg/status hits. "board" = all
   *  (no pick); "row" = a picked row; "tworows" = the picked row + the one behind. */
  area?: "row" | "board" | "tworows";
  /** AoE double-damage rider: a target meeting this condition takes 2× the dmg
   *  (Maelstrom vs FREEZE, Dawn's Judgment vs BLIND, Tremor vs "noShields"). */
  doubleIf?: StatusKind | "noShields";
  /** Total Network Control: permanently discount the caster's BOLT Specials by N
   *  (min 1) for the rest of the game — applied after the AoE resolves. */
  grantBoltDiscount?: number;
  /** Total Network Control: hold the OPPOSING side muted for N rounds, arrivals
   *  included. See `PlayerState.networkLockUntilRound`. */
  networkLock?: number;
  /** Volcanic Eruption: permanently grant every SAME-element ally +N DMG for the
   *  rest of the game, applied after the AoE resolves. Unlike the BOLT discount
   *  this lands on the CARDS, so it also covers allies summoned later. */
  grantElementDmg?: number;
  /** The Cost-10 ultimates: a PERMANENT, element-wide grant for the rest of the
   *  game. Recorded on the player so allies summoned later inherit it too —
   *  "for the rest of the game" has to mean the game, not the board as it stood.
   *  The per-round halves (shield/heal) are paid out at Cleanup. */
  grantElementPerm?: {
    sp?: number;
    /** Heart of the Forest: every LEAF ally is permanently BIGGER, now and for
     *  the rest of the game. Granted through `gainMaxHp`, so the new ceiling
     *  arrives FILLED — the card makes the forest larger, it does not hand it a
     *  wound to heal. */
    maxHp?: number;
    shieldPerRound?: number;
    healPerRound?: number;
    /** Endless Night: DUSK allies gain the DRAIN keyword if they lack it. */
    drain?: boolean;
  };
  /** Sap N SP from every target for the round (99 = drop it to nothing).
   *  Round-scoped, so it wears off at Cleanup like Flow Change's boosts. */
  spDebuff?: number;
  /** Steam Vent: this status lands INSTEAD of the plain damage, and only when
   *  the target is already FROZEN — cold and heat refusing to cancel out. */
  statusIfFrozen?: { kind: StatusKind; duration: number; power: number };
  /** Withering Grasp: heal an element ally for the HP damage this spell dealt. */
  healAllyForDamage?: boolean;
  /** Bloodroot Surge: heal every element ally for the TOTAL DOT this spell just
   *  queued up across the enemy board (power x duration x targets). */
  healAlliesForStatus?: boolean;
  /** Heart of the Forest: restore every element ally to full HP. */
  healAlliesFull?: boolean;
  /** Glacial Wave / Landslide: element allies standing INSIDE the AoE's area
   *  gain shields — the area is the same one the enemies were hit in. */
  allyShieldInArea?: number;
  /** Heal same-element allies standing in the area for N. The ally half of an
   *  area spell, mirroring `allyShieldInArea` — and the whole of one, for a
   *  spell that hits no opponent at all. */
  allyHealInArea?: number;
  /** Harvest: DRAIN N max HP from every target, spread across the caster's
   *  surviving element allies. */
  drainMaxHpAll?: number;
  /** Shadow Step: +`dmg` on every hit the ally lands, for `rounds` rounds
   *  (counting the one it is cast in, as a status's duration does). */
  allyDmg?: { dmg: number; rounds: number };
  /** System Override: every Special the caster fires costs N less this round. */
  specialDiscountRound?: number;
  /** System Override: every ally's Special comes off cooldown at once. The
   *  discount alone did not fill a cost-9 slot — every other cost-9 in the
   *  game is a board wipe — and the rung is fixed, one spell per cost per
   *  element, so the effect had to grow rather than the price shrink. */
  clearCooldowns?: boolean;
  /** BATTLE COMMANDS (DAWN): an order given to your own army rather than an
   *  effect aimed at the enemy. One composable field instead of four bespoke
   *  mechanics, because the four DAWN commands differ only in which riders they
   *  carry — Retreat is step-back plus armour, Charge is step-forward plus a
   *  strike, Surprise Attack is the strike alone and capped.
   *
   *  Order of resolution is fixed and matters: MOVE, then STRIKE, so a charge
   *  hits from where it arrives rather than where it set off, and a retreat is
   *  out of reach before anything answers. */
  command?: {
    /** Slots each ordered ally steps. NEGATIVE retreats toward its own home row
     *  (through pushBack, so pushImmune cards hold the line); POSITIVE advances
     *  toward the enemy (through chargeForward, which stops at an occupied or
     *  captured square). */
    step?: number;
    /** After moving, each ordered ally fires a basic at the nearest foe it can
     *  actually reach. Cards that can reach nothing simply do not swing. */
    strike?: boolean;
    /** Armour handed out with the order. */
    shield?: number;
    /** Restrict the order to allies of the spell's own element — DAWN commands
     *  the DAWN line, not whatever else happens to share the board. */
    sameElement?: boolean;
    /** Cap on how many allies obey, nearest the enemy first. A raid is not a
     *  general order, and an uncapped free strike for every body on the board is
     *  the strongest thing a spell can do at any price. */
    max?: number;
  };
  /** Rewire: swap the board positions of two of the caster's own cards. */
  swapAllies?: boolean;
  /** Full Reroute: freely relocate up to N of the caster's cards to open slots,
   *  ignoring their SP movement tier for this cast. */
  rerouteCount?: number;
  /** Wake of the Dead: opponents killed for the REST OF THIS ROUND come back at
   *  the start of the next one as this token, under the caster's control. */
  reviveAsToken?: string;
  /** Recon Ping: reveal the opponent's hand for the rest of this round. */
  revealHand?: boolean;
  /** Trap spells: the payload delivered when an enemy steps on the square. */
  trap?: {
    dmg: number; pen?: boolean; status?: { kind: StatusKind; duration: number; power: number }; splash?: boolean;
    /** Lay one trap on EVERY empty, uncaptured, untrapped slot of the row the
     *  picked slot is in (Overgrowth). Each springs on its own, once. */
    row?: boolean;
  };
  /** Cleanse rider: remove up to N negative statuses from each of the caster's
   *  element allies (99 = all). Runs on support spells and on Judgment. */
  cleanse?: number;
  // ── ally rider / support (auto-picked ally of the spell's element) ──
  allyShield?: number;
  allyHeal?: number;
  allyHealIfRooted?: number; // heal this instead when any opponent is ROOTed
  allySp?: number; // grant the ally +N SP (Tailwind)
  /** Grant +N MAX HP permanently (Grove's Blessing). Current HP rises with it,
   *  so the card is bigger rather than freshly wounded — the same shape
   *  `summonScaleFromEnemy` uses. Honours `maxHpCap`. */
  allyMaxHp?: number;
  allyStatus?: { kind: StatusKind; duration: number; power: number }; // e.g. EVASION (Shadow Step)
  /** Apply the ally rider(s) to EVERY living ally of the spell's element instead
   *  of a single auto-picked one (Fortify, team heals). */
  allAllies?: boolean;
  drainMaxHp?: number; // steal N max HP from the enemy target → an ally
  // ── wall spells (need a target row) ──
  wall?: {
    dmg: number;
    status?: { kind: StatusKind; duration: number; power: number };
    push?: number;
    stripShields?: number;
    ownHomeOnly?: boolean;
    /** This wall catches FLIERS too. Off by default — the printed rule on every
     *  other wall is "Ranged attacks and FLYING cards pass over", and a wall of
     *  stone or thorns has an obvious top edge to fly over. Wind does not: a
     *  squall line is exactly the hazard a flying thing cannot climb above, so
     *  Squall Line is the one wall that reads wrong being dodged by wings. */
    stopsFlying?: boolean;
    allyBuff?: WallAllyBuff;
    rounds: number;
  };
}

/** One entry in a player's spellbook — castable once per game. */
export interface SpellSlot {
  defId: string;
  used: boolean;
}

export interface PlayerState {
  deck: string[]; // defIds, top of deck = index 0
  hand: HandCard[];
  /** SEEK'S VOUCHERS — what each found card has already had paid toward it,
   *  keyed by card id.
   *
   *  A card found by a Seek arrives in hand with its price already part-paid,
   *  and this is that promise: the `defId` it applies to and how much comes off.
   *  Consumed by the first summon of that card and then cleared, so a Seek is
   *  worth exactly one discounted body however many copies the format allowed
   *  (it allows one — decks are singleton).
   *
   *  KEYED BY defId RATHER THAN BY handId, deliberately. The card can be pushed
   *  back on top of the deck when the hand is at HAND_CAP, and it is a different
   *  hand entry when it is finally drawn — a handId voucher would evaporate in
   *  exactly the case the cap was meant to be a soft landing for.
   *
   *  A MAP RATHER THAN ONE SLOT, because a single slot made the printed text a
   *  lie. Two Seekers in a deck is legal and reachable in shipped premades, and
   *  the second one silently voided the first card's "costs 1 less" — a promise
   *  the player had already read and planned around, cancelled with no message
   *  and no way to see it had happened. Each found card now keeps its own.
   *
   *  WHY A VOUCHER AND NOT AN AURA: auras.ts records the measurement. A standing
   *  -1 Gold on an element's cheap cards moved it +41 points, and gold "has no
   *  granularity to offer" — every shape of standing discount is worth 40+. One
   *  card, once, is the narrowest form the lever has, and it is the only one
   *  that can be priced onto a cost-1 body. */
  seek?: Record<string, number>;
  /** Spells available to this player this game (each castable once). */
  spellbook: SpellSlot[];
  /** GOLD — the summoning resource. Gains = round # each round (cap 10
   *  carryover). Pays for
   *  summoning Champions only. */
  gold: number;
  /** Magic pool: starts at 3, +1 per round from round 2 (cap 10 carryover).
   *  Pays for Specials (and, post-alpha, Spells). Never drains the summon
   *  pool and vice-versa. */
  magicPool: number;
  mulliganDone: boolean;
  /** How many of this deck's CHEAPEST cards are dealt first — a pre-orchestrated
   *  opening. The rest of the deck stays shuffled.
   *
   *  A scripted opponent, used by the one-off events. Gold is tight for the
   *  first several rounds, so a top-heavy list drawn at random simply stands
   *  there — Darkest Night holds four 1-cost cards in thirty at an average cost
   *  of 4.27, against the six-to-eight the tuned 5x5 builds carry at ~3.1, and
   *  it opened unable to summon anything on round one almost half the time. A
   *  designed fight should not be decided by whether the AI happened to draw a
   *  1-drop.
   *
   *  A DEPTH, not a flag: sorting the whole deck is measurably worse for lists
   *  that are already cheap. See `restackByCost`.
   *
   *  Enforced next to EVERY shuffle rather than once at the deal, because the
   *  mulligan reshuffles: stacking only at deal time was undone the moment the
   *  AI tossed a card. */
  stackCheapest?: number;
  /** Hoist exactly THESE cards to the top of the deck, in this order, after
   *  every shuffle — one deck slot per entry, so duplicates in the list hoist
   *  duplicates. The sibling of `stackCheapest` for a fight that cares WHICH
   *  cards arrive rather than how cheap they are.
   *
   *  Void Tower is why it exists. A boss's budgeted formation is the fight —
   *  "kill the source, ignore the tokens" needs the source to turn up — but the
   *  formation is the EXPENSIVE half of a deck padded out with tribe chaff, so
   *  `stackCheapest` would reliably bury it under the chaff and guarantee the
   *  opposite of what was wanted.
   *
   *  Applied after the cheapest-stack when both are set, so the named cards end
   *  up on top; and beside every shuffle for the same reason as its sibling,
   *  because the mulligan reshuffles. */
  stackFirst?: readonly string[];
  /** Running tally of this player's cards that have died — feeds Destro's
   *  graveyard-scaling (its DMG grows with the fallen). */
  deaths?: number;
  /** Accelerator (Scorch): rounds remaining in which BURN this player inflicted
   *  on its ENEMIES deals double. Ticked down in Cleanup. */
  burnBoostRounds?: number;
  /** Fog Settlement (Misty) / Smog (Aftermath): rounds left of a board-wide
   *  accuracy penalty on attacks aimed at THIS player's cards. Flat, not a
   *  status — uncleansed. Decrements each Cleanup. */
  foggedRounds?: number;
  /** How thick the standing fog is — the miss chance the SOURCE laid it at.
   *  Absent = FOG_MISS_PCT.
   *
   *  On the player rather than folded into the mechanic because the two
   *  carriers are priced nothing alike: Misty is a cost-1 body that fogs for
   *  free the moment it lands, while Aftermath spends a cost-4 Special off a
   *  cost-6 card. One number for both meant tuning either one moved the other.
   *  Every application writes this, so a thin fog can never linger under a
   *  thick one laid afterwards. */
  foggedPct?: number;
  /** Sky Scout (Sightwing): rounds left in which this player's single-target
   *  basics also clip one enemy adjacent to their target. Ticked in Cleanup. */
  basicSplashRounds?: number;
  /** Midnight Shade (DUSK aura): one entry per fallen DUSK card whose shadow is
   *  still up — the last round it covers. Each is +5% dodge for this player's
   *  DUSK cards, capped at DUSK_SHADE_MAX_STACKS. A death writes `round + 1`, so
   *  its shadow covers the rest of the round the card fell in plus one whole
   *  round after — that is the "1 round" a player reads, since a death landing
   *  late in a battle queue would otherwise expire before anything could swing
   *  at the survivors. Each entry lifts ON ITS OWN in Cleanup once passed; a
   *  fresh death never extends an older one. Not a status — flat and
   *  uncleansed, like Misty's fog above. */
  shadeUntil?: number[];
  /** Orbital Shot (Zenith): delayed single-target strikes that land on a later
   *  round's Cleanup. */
  /** Orbital Shot (Zenith): arrows in the air, landing at the START of `round`.
   *  `sourceId` finds the live Zenith when it lands — `source` is the card as it
   *  was when it fired, kept only to credit the hit if she has since fallen. */
  pendingArrows?: { round: number; dmg: number; targetId: string; sourceId?: string; source: CardInstance }[];
  /** Radiant Ward (Solstice): a single team-wide barrier that absorbs the first
   *  negative status to hit any ally this round. Refreshed each round it's up. */
  statusWard?: boolean;
  /** Total Network Control (BOLT ultimate): a permanent −N to this player's BOLT
   *  Specials (min 1), applied to current AND future BOLT cards for the game. */
  boltDiscount?: number;
  /** System Override: EVERY Special this player casts costs N less, for THIS
   *  round only (boltDiscount is the permanent, BOLT-only version). Cleared at
   *  Cleanup. */
  specialDiscountRound?: number;
  /** Recon Ping: the round through which this player's hand is visible to the
   *  opponent. Information, not board state — the UI reads it. */
  handRevealedUntilRound?: number;
  /** Total Network Control: the last round in which THIS player's cards are all
   *  MUTED. A lock, not a status — so a card summoned after the spell landed is
   *  muted too, which is what "the network is down" should mean. */
  networkLockUntilRound?: number;
  /** Wake of the Dead, armed. `deaths` is the opponent's death count at the
   *  moment of casting, so only kills made AFTER it resolves are harvested —
   *  the spell says "killed this round", not "killed so far". */
  /** An armed "anything that dies becomes mine" harvest. `roundsLeft` lets it
   *  span several rounds (Toxic Eruption's DOT kills over 3) rather than only
   *  the round it was cast — each Start of Round it banks what died, re-arms
   *  with a fresh baseline, and counts down. */
  wakePending?: { round: number; deaths: number; token: string; roundsLeft?: number };
  /** Meteor (Cosmic): pending round-end strikes armed by a death this round.
   *  Each fires at the Cleanup of its `round`, hitting the owner's opponents.
   *  `source` is the (now-removed) caster, kept only for damage crediting. */
  pendingMeteors?: { round: number; dmg: number; source: CardInstance }[];
  /** Spiraling Root Coil (Evera): a next-round ROOT scheduled on the far row.
   *  `roundsLeft` counts down each Cleanup; at 0 it roots up to `count` opponents
   *  in the source's far row for `duration`. */
  pendingFarRoots?: {
    roundsLeft: number; source: CardInstance; count: number; duration: number;
    /** Which way the far row lies from the caster: the aim of the cast that
     *  scheduled it (Domination), absent = forward. */
    dir?: { dr: number; dc: number };
  }[];
  /** Volcanic Eruption: permanent +DMG for this player's cards of that element. */
  elementDmgBuff?: { element: Element; amount: number };
  /** The Cost-10 ultimates' lasting engines, keyed by element. Read at Cleanup
   *  (shield/heal), on summon (sp), and by the DRAIN keyword check. */
  /** Card ids this seat owns in FOIL. Read at summon to add the foil's one
   *  extra stat — see data/foils.ts for why the bonus is derived from the id
   *  rather than stored. Absent = no foils, which is every AI seat and every
   *  headless harness. */
  foils?: readonly string[];
  /** Foils this seat has REROLLED, by card id -> the stat it now carries
   *  (data/foils.ts). Absent for a card = its hashed stat. Lives in the state,
   *  so online it reaches every client inside the broadcast. */
  foilStats?: Readonly<Record<string, "dmg" | "hp" | "shield" | "sp">>;
  elementPerm?: {
    element: Element;
    sp?: number;
    maxHp?: number;
    shieldPerRound?: number;
    healPerRound?: number;
    drain?: boolean;
  };
}

export type Phase =
  | "mulligan"
  | "draw"
  | "resource"
  | "prep"
  | "battle"
  | "cleanup"
  | "gameover";

export interface PrepState {
  priority: PlayerId;
  consecutivePasses: number;
  movedThisTurn: boolean; // move ≤1 card per priority turn
}

export interface BattleState {
  queue: string[]; // instanceIds ordered SP 15→0, ties coin-flipped
  index: number; // next card to act
  /** Set when a P1 manual card is up and has at least one legal action. */
  awaitingInput: string | null; // instanceId
  /** PARALYZE's coin for the card whose turn it is, flipped when that turn
   *  STARTS (stepBattle) rather than at the swing. Rolled at the swing, the
   *  owner picked an attack and a target and only then learned the attack was
   *  gone; rolled up front, a lost basic is greyed out before they choose, and
   *  the Special or Talent (which PARALYZE never touched) is still there to
   *  take. Same 50%, same thing lost — only the timing moved. `at` is the queue
   *  index of that turn, so the roll can never leak onto a later one. */
  paraRoll?: { id: string; at: number; fizzle: boolean };
}

export interface SlotState {
  capturedBy: PlayerId | null; // permanent capture — no summons in/out, ever
}

export interface WinInfo {
  /** null only on a timeout that nothing could separate — a genuine draw. */
  winner: PlayerId | null;
  by: "capture" | "elimination" | "surrender" | "timeout" | "deadlock" | "slain" | "overrun" | "domination";
}

/** Post-match analytics, accumulated live in the reducer. `dmg` is HP damage
 *  dealt to enemies; `heal` is HP restored (self-sustain + support); `captures`
 *  are enemy Home slots locked; `kills` are enemy cards defeated. */
export interface CardStat {
  defId: string;
  name: string;
  owner: PlayerId;
  /** Offence: HP damage dealt to enemies. */
  dmg: number;
  /** Support: HP restored to others AND to itself — credited to the HEALER.
   *  See `healRecv` for the other half; conflating the two made a card that
   *  got healed look like the one doing the healing. */
  heal: number;
  captures: number;
  kills: number;
  /** Defence: HP damage this card absorbed. A tank's whole contribution was
   *  invisible in the report before this. */
  taken: number;
  /** Damage its SHIELDS ate before any of it reached HP. `taken` counts HP loss
   *  only, so without this an armour card looks like it barely defended — the
   *  damage it stopped never appeared anywhere. Shield-based elements (BORE,
   *  AQUA) are unmeasurable on `taken` alone. */
  shielded: number;
  /** HP restored TO this card, by anyone (including itself). */
  healRecv: number;
  /** Negative statuses landed on this card — how hard it got locked down. */
  debuffs: number;
  /** Times it was put down (a reviving card can do this more than once). */
  deaths: number;
}
export interface SideStat {
  dmg: number;
  heal: number;
  captures: number;
  kills: number;
  taken: number;
  shielded: number;
  healRecv: number;
  debuffs: number;
  deaths: number;
}
export interface MatchStats {
  /** Per source card, keyed by instanceId (survives the card's death). */
  byCard: Record<string, CardStat>;
  /** Per-side totals — includes spell/player-level contributions with no card. */
  byPlayer: Record<PlayerId, SideStat>;
}

export interface GameState {
  rngState: number; // seeded RNG cursor — all randomness flows through this
  round: number;
  phase: Phase;
  /** Opening deployment (§10.6). Present only while it is RUNNING; the numbers
   *  are how many more cards each side may place. Absent = ordinary round flow,
   *  which is what every non-story battle uses. */
  opening?: Partial<Record<PlayerId, number>>;
  /** Which players are human-controlled. ["P1"] = vs-AI (default); ["P1","P2"]
   *  = local hot-seat 2-player. The driver only auto-runs AI for players NOT
   *  in this list. */
  humans: PlayerId[];
  /** The seats playing this match, in turn order. Absent on a state built
   *  before seats existed, which `seatsOf` reads as the two-seat default. */
  seats?: PlayerId[];
  /** The suit dealt to each seat this match, and with it the AI personality
   *  that seat plays — see `suits.ts`. Dealt from the match seed, so a replay
   *  and an online client land on the same personalities.
   *
   *  Optional because a state built before the deal existed (a saved game, a
   *  hand-built fixture) has none; `styleOf` falls back to the seat's
   *  traditional suit so no reader has to check. */
  seatSuits?: Record<PlayerId, Suit>;
  /** The element this match's battlefield is painted as — the most common one
   *  across the seated decks, ties broken by the seed (`ground.ts`). Cosmetic
   *  only; a Story fight overrides it with its region in the UI. Absent on an
   *  older state, or when no card counts, which renders the stone. */
  ground?: string;
  /** How much of the game the AI seats know this match — see `skill.ts`.
   *
   *  A HANDICAP, and the only knob in the engine that exists to make the game
   *  EASIER rather than to make it different. The deck ladder was the only
   *  difficulty lever the Arena had, and a weak list piloted by an opponent that
   *  never misses a lethal is still an opponent that never misses a lethal.
   *
   *  Absent = `sharp`, the opponent that shipped, so every saved game, replay
   *  and test fixture faces exactly what it always faced. */
  aiSkill?: AiSkill;
  /** END A DEAD BOARD EARLY. When set (> 0), a match whose board is exactly the same
   *  at the end of this many rounds in a row — nobody hit, moved, summoned, healed
   *  net or captured anything — is decided on the board at once instead of being
   *  played out to `MAX_ROUNDS`, with the same ladder the round limit uses (captures,
   *  then bodies, then HP). Absent = off, so every mode that does not ask for it is
   *  byte-identical to before. See `boardSignature` in phases.ts. */
  deadlockRounds?: number;
  /** A SHORTER ROUND LIMIT than `MAX_ROUNDS` for this match (> 0 and below it). At that
   *  round the fight is decided on the board with the same ladder. For fights a phone
   *  player should not still be playing at round 40: a board that is not frozen but
   *  is only slowly grinding (one card chipped down by its neighbour, a spawner
   *  adding a body every other round) never trips `deadlockRounds`. Absent = off. */
  roundCap?: number;
  /** The deadlock detector's memory: last round's end-of-round board and how many
   *  rounds in a row it has repeated. Engine-owned; absent until the rule is on. */
  deadlock?: { sig: string; idle: number };
  firstPlayer: PlayerId; // coin-flip winner; preps first on ODD rounds (initiative alternates)
  players: Record<PlayerId, PlayerState>;
  /** All living board cards, keyed by instanceId. Board layout derived from pos. */
  cards: Record<string, CardInstance>;
  /** Width AND height of the square battlefield for THIS match. Lives on the
   *  state rather than as a module constant so more than one board size can
   *  exist at once (4×4 standard, 5×5 mode). `slots` is always boardSize². */
  boardSize: number;
  /** Slot metadata, [row][col]. `boardSize` × `boardSize`. */
  slots: SlotState[][];
  prep: PrepState | null;
  battle: BattleState | null;
  /** Active row-level Walls (Cost-4 spells). Empty until a wall is cast. */
  walls: WallState[];
  traps: TrapState[];
  /** Active board-wide Fields (Cost-6 spells). Empty until a field is cast. */
  fields: FieldState[];
  /** A human just summoned an AQUA card and must pick its Flow Change buff
   *  (instanceId). AI summons resolve immediately, so this only gates humans. */
  pendingFlow: string | null;
  /** Downpour re-pick: the pending choice applies to EVERY element ally of
   *  pendingFlow's owner, not just that card. pendingFlow still names one of
   *  them so the existing prompt has something to render. */
  pendingFlowAll?: boolean;
  /** A VOID TOWER boss fight, which is scored differently from every other
   *  match — see `slayWin` in phases.ts. Set by the encounter, never by a
   *  player choice, and inert everywhere else. */
  voidTower?: true;
  /** A SIDE PLAYING BELOW FULL STRENGTH: every card that seat brings onto the
   *  board — seated, summoned or spawned — is scaled through `scaleInstance` as
   *  it arrives (`summonCard`, the one door). Set only by a Hard-mode story
   *  border (`HARD_BORDER_SCALE`), where a Void Tower boss and its brood fight
   *  below their Tower strength; absent everywhere else. */
  sideScale?: Partial<Record<PlayerId, number>>;
  /** Round-1 gold paid to P1 against a body seated outside the economy.
   *
   *  A THRONE stands its Mythic on the board before round one, for nothing,
   *  while the player is still affording their first card — the same
   *  asymmetry Void Tower has, and Void Tower pays for it
   *  (`VOID_PLAYER_HEAD_START`). The Throne path simply never did, and it
   *  showed: measured across all seventeen, the player won 10.2% of them.
   *
   *  Carried on the STATE rather than derived from a node, because the
   *  engine does not know what a Throne is and should not learn. Paid as
   *  round-1 income rather than banked at setup for the reason the Void
   *  head start is: gold carries over capped at 10, so a grant made before
   *  the first Resource phase can be quietly shaved. */
  headStartP1?: number;
  /** A DOMINATION match: the board is the win condition. Present only in that
   *  mode, and like `voidTower` it switches the Home-row capture win OFF — see
   *  `src/data/domination.ts` for the map and the rules that ride on it.
   *
   *  Only the map ID travels, not the terrain: the map is static, so 49 slots
   *  of it on every relayed online message would be 49 slots of the same
   *  answer. What DOES change round to round is who holds each Point and how
   *  long they have held a majority, and that is all this carries. */
  /** WHICH WAY A SPECIAL IS POINTED while it resolves — set around the
   *  handler call for one caster and removed straight after (phases.ts), never
   *  saved. Only Domination sets it: every Special laid out "ahead" of its
   *  caster (a row, a lane, the far row, a charge) reads it through `aimOf`
   *  (rules.ts) and falls back to forward without it. */
  specialAim?: { id: string; dir: { dr: number; dc: number } };
  domination?: {
    mapId: string;
    /** Who holds each Point. Sticky — a tie leaves the previous holder. */
    held: Record<string, PlayerId | null>;
    /** Consecutive completed rounds each side has ended holding a majority. */
    streak: Record<PlayerId, number>;
  };
  /** Consecutive Cleanups the boss's side has held the player's ENTIRE home row.
   *  Reset the moment it does not. See OVERRUN_HOLD_ROUNDS. */
  overrunHeld?: number;
  win: WinInfo | null;
  log: string[];
  nextId: number; // instance/hand id counter
  stats: MatchStats; // post-match analytics (damage/heal/captures/kills)
}

export type Intent =
  | { type: "MULLIGAN"; player: PlayerId; returnHandIds: string[] }
  /** `autoMode` is the summoning player's remembered default for this card
   *  (see ui/auto-prefs). Carried ON THE INTENT rather than read from storage
   *  inside the engine: the engine is pure and replayable, and a value pulled
   *  out of one browser's localStorage mid-resolution would desync an online
   *  match and make a replay non-deterministic. */
  | {
      type: "SUMMON"; player: PlayerId; handId: string; col: number; autoMode?: AutoMode;
      /** DOMINATION shrines only. Summoning is column-addressed with the row
       *  implied to be your Home row; a shrine is a specific SQUARE that either
       *  side may deploy onto, so it needs to name one. Absent everywhere else,
       *  which keeps every existing summon byte-identical. */
      row?: number;
    }
  | { type: "MOVE"; player: PlayerId; instanceId: string; to: Pos }
  | {
      type: "CAST_SPELL";
      player: PlayerId;
      spellId: string;
      targetId?: string;
      row?: number;
      col?: number;
      mode?: "attack" | "shield";
      /** Rewire / Full Reroute: the caster's own cards being moved. Also the
       *  allies named to carry out a CAPPED battle command. */
      targetIds?: string[];
      /** Full Reroute: where each of `targetIds` is going, index-matched. */
      slots?: Pos[];
    }
  | { type: "PASS"; player: PlayerId }
  | { type: "SET_AUTO"; player: PlayerId; instanceId: string; mode: AutoMode }
  | { type: "SURRENDER"; player: PlayerId }
  | { type: "FLOW_CHANGE"; player: PlayerId; instanceId: string; mode: "water" | "ice" | "steam" }
  | {
      type: "BATTLE_ACTION";
      player: PlayerId;
      action: "basic" | "special" | "skip" | "talent" | "plummet";
      /** Prism's Enchantment: which of the four buffs the caster picked. */
      mode?: EnchantMode;
      /** Single target: the full volley lands on it. */
      targetId?: string;
      /** Multi-selection: one hit/strike per entry, in order; repeat an id to
       *  stack ("up to N targets, or stacked on fewer"). */
      targetIds?: string[];
    };

/** Handlers that aim at NOBODY — they read no target list and hit no square.
 *
 *  Lives here rather than beside the handlers in combat.ts because two modules
 *  need it and only one of them may import the other: combat.ts already imports
 *  rules.ts, so rules.ts asking combat.ts "is this handler harmless?" would
 *  close a cycle. types.ts imports nothing, which is exactly why the shared
 *  facts live in it. combat.ts re-exports this so no existing import moved. */
export const TARGETLESS_HANDLERS = new Set([
  "spawn", "surfsUp", "lockSpecials", "stormCall", "boulderThrow", "seek",
  // Its ally half (shields) lands with no opponent nearby, which is the usual
  // case for a card arriving on its own home row.
  "nearbyBurst",
]);

export const OPENING_HAND = 4;
/** Cost ceiling on the FREE opening placement (§10.6). Without it, "free" means
 *  cost stops being a brake for exactly one card and every side opens with the
 *  most expensive thing it drew — a Throne would lead with its Mythic on turn
 *  zero. A teammate, not a champion. Lives here rather than in phases.ts so
 *  rules.ts can read it without importing the phase machine. */
export const OPENING_COST_CAP = 3;

/** Rounds a Special sits out when its card does not print its own cooldown.
 *
 *  2, not 1. At 1 the 160 Specials that declare nothing fired every other round
 *  — for the cheap ones, effectively every turn the magic allowed — which made
 *  a Special the default action rather than a decision. The twelve cards that
 *  DO print a cooldown (3, and Leo's 5) override this and are unaffected. */
export const DEFAULT_SPECIAL_COOLDOWN = 2;
/** Max hand size — draws that would exceed this are skipped (the cards stay on
 *  top of the deck, not burned). Bonus-draw rounds (10/15) partially fizzle when
 *  you're near the cap; that's the intended cost of a hand limit. */
export const HAND_CAP = 7;
/** The per-round grant for BOTH pools, in five-round brackets: +1 through round
 *  5, +2 through 10, +3 through 15, +4 through 20, +5 from 21 on.
 *
 *  Gold adds one per home slot held on top of this (see `doResourcePhase`);
 *  magic takes it alone. They share the curve because they used not to, and the
 *  split pulled the game apart: magic climbed while gold sat at a flat 1, so a
 *  long game had Specials to spare and no way to replace a lost body. Summoning
 *  is what puts pieces back on the board, and it was the one income that never
 *  grew.
 *
 *  There is deliberately no GOLD_PER_ROUND constant any more — a single number
 *  cannot describe this, and leaving one named that would invite reading it as
 *  the whole story. */
export function poolGainForRound(round: number): number {
  return Math.min(5, Math.ceil(round / 5));
}
export const POOL_CARRYOVER_CAP = 10;
/** DEFAULT board size for a new match. The live value is `state.boardSize` —
 *  read that, not this, anywhere a GameState is in scope. This constant only
 *  seeds a new game and serves as the fallback for the handful of pure helpers
 *  that take an explicit size. */
export const BOARD_SIZE = 4;
/** Minimum printed hit count for the "gain +1 HIT instead of +1 DMG" rule
 *  (King-of-the-Hill mid row, Flow Change Liquid). Cards below this get the flat
 *  +DMG; only heavy multi-hit cards (4+) trade it for an extra hit. */
export const MULTI_HIT_BONUS_MIN = 4;
/** Which half of the King-of-the-Hill mid-row bonus a card takes: `true` = +1
 *  HIT (worth its DMG), `false` = +1 DMG (worth its hit count).
 *
 *  The +1 HIT branch exists so a heavy shredder doesn't balloon — Eclipse at
 *  1×7 would become 2×7 = 14 on a flat +1 DMG. But for a 1-damage card that
 *  branch is worth only +1, which made a 4th printed hit an actual DOWNGRADE:
 *  1×4 delivered 5 in a mid row while 1×3 delivered 6, so the card printing
 *  MORE raw damage hit for less. Low-damage cards up to 5 hits therefore keep
 *  the DMG branch; 6+ hits stay on the HIT branch, where ballooning is the real
 *  risk.
 *
 *  Both call sites (effectiveDmg, effectiveBasicHits) MUST read this one
 *  function — they are exact complements, and a card that satisfied both (or
 *  neither) would get a double bonus (or none). */
export function hillGivesHit(dmg: number, hits: number): boolean {
  return hits >= MULTI_HIT_BONUS_MIN && !(dmg === 1 && hits <= 5);
}
/** Hard ceiling on match length. Without one a match can run forever: two sides
 *  whose survivors can't reach each other, with per-round chip damage exactly
 *  offset by healing, sit frozen indefinitely. At the ceiling the match is
 *  decided on progress instead (see decideOnTime). */
export const MAX_ROUNDS = 50;

/** Rounds a Void Tower fight lasts. Slay the boss inside it or the floor keeps
 *  you.
 *
 *  WHY THE MODE NEEDS ITS OWN CLOCK. Once the slot race came off, the boss had
 *  no realistic way to win: the player wins by killing ONE card and the boss by
 *  eliminating thirty-one, so every fight was the player grinding it down. The
 *  three bosses that did "win" were not winning, they were OUTLASTING — running
 *  the 50-round global limit out at 43-48 rounds and taking it on the tiebreak.
 *  That made survival-to-50 the only dial, and it barely turned: scaling
 *  Permafrost's whole body by FIVE moved it from 10% to 20%, because a boss
 *  that survives 40 rounds and one that survives 20 both lose to a clock at 50.
 *
 *  The clock gives the boss a real win condition — hold out — which is exactly
 *  the shape the fights already had, at a length a phone can hold. It is also
 *  the number the mode was already telling you: the Special fires every 3
 *  rounds, so a Void Tower fight is eight casts, start to finish, and you can
 *  count them. */
/** Extra gold the BOSS's side earns each round in a Void Tower fight.
 *
 *  THE BUG THIS FIXES: "most boss battles end with a lot of its army left that
 *  was never used", from the device — and the instrumentation agreed. At the end
 *  of Prep, Thunderfangs and Umbranova spend 60-65% of rounds holding cards they
 *  cannot afford, while the AI leaves a legal summon on the table 0% of the time.
 *  It is not the AI. It is the economy.
 *
 *  The formation is priced as a BUILD-TIME budget — 28 gold on Floor 3, 36 on
 *  Floor 4 — and the doc is explicit that this "is a build-time cap on the
 *  formation's OPENING, not a runtime wallet". But Void Tower passes no opening
 *  deployment, so the boss buys its own army at retail on `min(5, ceil(r/5))`
 *  income: about 70 gold across a whole fight, against a deck whose formation
 *  alone can cost 36 and whose cheapest reinforcements cost 3 apiece. Umbranova
 *  fields 10/9/7/5/5 on pocket change. So the boss walks down alone, dies, and
 *  the army it was supposed to be leading is still in its hand.
 *
 *  Paid as income rather than a lump so it cannot be shaved by the carryover
 *  cap, and only to the boss's seat — P1 keeps `VOID_PLAYER_HEAD_START`. */
export const VOID_BOSS_INCOME = 2;

/** Consecutive Cleanups the boss's side must hold EVERY slot of the player's
 *  home row before the overrun lands.
 *
 *  Two, because at one the rule was being won by chaff. Overclock took 91.7% of
 *  its fights with 91% of those ending in an overrun: Production Run floods the
 *  board with drones, the drones walk into the back line, and the fight was over
 *  with the boss barely involved — which is the opposite of a mode whose premise
 *  is that you win by slaying the thing. Its own HP was irrelevant to that
 *  number (40, 45 and 50 all measured 91.7% to the decimal).
 *
 *  A hold turns "the board tipped over for one Cleanup" into "you had a full
 *  round to kill ONE body and did not". Same last-ditch ending, with the turn to
 *  answer it that every other threat in this mode gives you. */
export const OVERRUN_HOLD_ROUNDS = 2;

/** The clock a Void Tower fight is played against: slay the boss inside this
 *  many rounds or it wins by timeout.
 *
 *  24 -> 30 at the owner's call. Not a small dial — TIMEOUT is how most of the
 *  tower's bosses actually win (Kazehaya bare took 72 of its 96 wins that way,
 *  Kato 70), so six more rounds is six more chances at the kill on precisely
 *  the fights that were running out of clock. Measured after the change; see
 *  the Floor 3/4 table in CLAUDE.md. */
export const VOID_TOWER_ROUNDS = 30;

/** The back row a player summons into and defends. P2 is always row 0; P1 is
 *  the far edge, which depends on how big the board is — hence the required
 *  `boardSize`. It has NO default on purpose: a silent fallback to 4 would put
 *  P1's home in the middle of a 5×5 and leave the last row dead, which is
 *  exactly the bug this replaced. Pass `state.boardSize`. */
export function homeRow(player: PlayerId, boardSize: number): number {
  return player === "P1" ? boardSize - 1 : 0;
}

/** The contested middle — where King of the Hill pays out (+1 DMG or +1 HIT,
 *  and +1 ranged reach).
 *
 *  Rows 1 and 2 at BOTH board sizes. On a 5×5 that deliberately leaves row 3
 *  out: whether the large board's middle is rows 1–3 or just row 2 is an open
 *  design call, and widening it here would silently re-tune every hill bonus at
 *  once. This is the single definition — change it here and every consumer
 *  follows. */
/** Rounds a boss holds its own home row before it may take a step forward.
 *
 *  A boss is standing on the board from round one — placed outside the economy,
 *  while the player is still deploying their first one or two cards. Letting it
 *  walk immediately meant the fight was on top of you before you had a board to
 *  meet it with, and a puzzle you are supposed to read and answer has to give
 *  you the reading half first. Two rounds is the opening: it looms, its clock
 *  is visibly counting, and you get to choose your ground.
 *
 *  It HOLDS rather than freezes — attacks, Specials and the free clock all fire
 *  normally, and it may still slide ALONG its own home row (Skeleeze's
 *  Swiftshooter), because that is repositioning, not advancing. What it cannot
 *  do is leave the row.
 *
 *  A Throne's seated Mythic holds for longer and carries its own number — see
 *  `THRONE_HOLD_ROUNDS` in data/story.ts, and `heldHomeRounds` below for why
 *  that one rides on the body rather than on the card. */
export const BOSS_HOLD_ROUNDS = 2;

/** Is this BODY still held on its own home row?
 *
 *  One function, because there are two ways off that row — the AI moving it in
 *  Prep and `roundTick.advance` walking it at Cleanup — and a rule written
 *  twice is a rule that drifts. (See the ARC discharge passive, which was
 *  gated in the engine and ungated in the card text for a month.) */
export function bossHeldHome(state: GameState, card: CardInstance, def: CardDef): boolean {
  // The BODY's own hold wins, then the card's. A Void Tower boss is held by
  // what it IS; a Throne's Mythic by how it was seated — see `heldHomeRounds`,
  // which exists because that Mythic is an ownable card and can never carry the
  // `boss` flag. Both end up in one predicate so the two ways off the row (the
  // AI moving it in Prep, `roundTick.advance` walking it at Cleanup) still read
  // a single rule.
  //
  // ...and NOT a TAMED boss. The hold is the player's opening against the boss
  // they came to fight; asking only `def.boss` held their own loaner as well,
  // so for two rounds of a three-battle loan it refused their moves ("The boss
  // has not moved from its home row yet") and its gaits stood still. The same
  // question the board-scanning rules had to learn to ask — `c.tamed` in
  // phases.ts.
  const hold = card.heldHomeRounds ?? (def.boss === true && !card.tamed ? BOSS_HOLD_ROUNDS : 0);
  return hold > 0 && state.round <= hold;
}

/** The centre of a seat's own home row — where a boss stands.
 *
 *  One definition for the three bodies that are placed there outside the
 *  economy: the Void Tower boss, a tamed boss fighting for the player, and now
 *  a Throne's seated Mythic. It was arithmetic written out at each of them,
 *  which is how the tamed ally and the boss could have drifted onto different
 *  squares on an even board. */
export function centreHomeSeat(player: PlayerId, boardSize: number): Pos {
  return { row: homeRow(player, boardSize), col: Math.floor(boardSize / 2) } as Pos;
}

/** "THE MIDDLE" by rows: what War Ready, Sky Scout and Quartz Hound read, and
 *  King of the Hill's hill on the duel boards (Domination's hill is its Points
 *  — see `onHill` in state.ts).
 *
 *  Every row strictly BETWEEN the two Home rows — rows 1-2 on the 4x4, 1-3 on
 *  the 5x5 — so it is the same distance from either seat. It used to be a flat
 *  `row 1 or 2`, written when the 4x4 was the only board; on the 5x5 that is the
 *  centre row plus the row in front of P2's Home, so the top seat (the AI) stood
 *  on the hill one step out of its Home while P1 needed two, and could hold a
 *  full lane right in front of its own back line (owner, 2026-10-02). */
export function isMidRow(row: number, boardSize: number): boolean {
  return row > 0 && row < boardSize - 1;
}

/** THE other seat, in a two-seat match.
 *
 *  Still correct and still used wherever the question really is binary — a
 *  contested Home slot, a hot-seat viewer, the two-seat online protocol. It is
 *  NOT the way to ask "who am I fighting" any more: with three or four seats
 *  there is no single answer, and `enemyCards` / `opponentsOf` are how that gets
 *  asked. Kept honest by returning P1 for anything that is not P2, so a
 *  three-seat match cannot silently get a plausible wrong answer from it —
 *  callers that mattered were converted rather than left to find out. */
export function enemyOf(player: PlayerId): PlayerId {
  return player === "P1" ? "P2" : "P1";
}

/** The seats actually playing this match, in turn order.
 *
 *  Falls back to the two-seat default so a state serialised before seats
 *  existed — a saved match, an online payload from an older client — still
 *  reads correctly rather than coming back with no players at all. */
export function seatsOf(state: { seats?: readonly PlayerId[] }): readonly PlayerId[] {
  return state.seats && state.seats.length > 0 ? state.seats : ["P1", "P2"];
}

/** Everyone in this match who is not `player`. One opponent in a 1v1, three in
 *  a four-player free-for-all. */
export function opponentsOf(
  state: { seats?: readonly PlayerId[] }, player: PlayerId,
): readonly PlayerId[] {
  return seatsOf(state).filter((p) => p !== player);
}
