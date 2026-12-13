# LEAF vs GALE, and the bottom of the element table (2026-12-12 burn)

A report for the owner to decide on. Nothing here is on `main`. Branch
`burn/2026-12-12-leaf-gale` holds this file and, as a SEPARATE commit, the
recommended change (Option A, "Growth"), so either can be taken alone.

## How it was measured

The canonical harness from `docs/claude/balance.md` ("Pin the harness"),
verbatim in every choice that matters: the 8 solo element cores
(`CORES[i].cards`), `humans: []`, spells `undefined` (derived books), boards 4
and 5, seeds `k*31+7` for k = 0..49, both seat orders. **5,600 matches, n =
1,400 per element, about ±2.6 points at 95% on one reading.** Read at
`9cdd4a63` (main as of today, without the uncommitted work in the main
folder).

Because the seeds are fixed and every option below changes only LEAF's
behaviour, **every matchup that does not involve LEAF came back identical,
match for match, to the baseline** in all three option runs. That is a useful
check: the differences quoted are LEAF's games and nothing else.

## Current numbers (baseline)

```
dusk 66.6 · dawn 66.4 · bolt 56.1 · bore 52.1
aqua 40.8 · gale 40.4 · pyro 39.1 · leaf 38.5      spread 28.1
```

Three things in that line are news, and the first changes the question:

1. **LEAF vs GALE is no longer the problem.** It reads **47.0%** (n=200),
   inside noise of even. The 25.5% in balance.md was measured under the
   pre-income AI and never re-read; it has gone away on its own. Board 4 and
   board 5 both read 47.
2. **DUSK is not at the bottom, it is at the top**, tied with DAWN at ~66.5.
   The "bottom of the table (leaf, dusk)" in CLAUDE.md is stale.
3. **The spread is 28.1, double the 13.3 on record.** That table was read at
   `54b95b4` (September); dozens of card and engine changes since (the element
   wheel, Oct 8, among them) were never re-read against it. Games also run much
   longer now: LEAF's games average 18-25 rounds, against 11.3 in the old
   LEAF-v-GALE note.

The table is two clusters, not a ladder: **DAWN and DUSK at ~66, BOLT and
BORE at 52-56, and four elements (AQUA, GALE, PYRO, LEAF) packed within 2.3
points at 38.5-40.8.** LEAF is last, but only by noise against PYRO and GALE.

### LEAF's row (win % for LEAF; 4x4 / 5x5 split)

```
vs bolt  25.0   (37 / 13)
vs dusk  26.5   (32 / 21)
vs dawn  30.0   (47 / 13)
vs pyro  31.0   (40 / 22)     PYRO beats LEAF on the wheel
vs aqua  46.0   (46 / 46)
vs gale  47.0   (47 / 47)
vs bore  64.0   (56 / 72)     LEAF beats BORE on the wheel
```

How LEAF loses: **by capture, almost every time** (5,465 of all 5,600 games
end by capture; 116 by elimination). And it is far worse on the 5x5, where the
walk to the enemy Home row is a square longer: 13% into BOLT and DAWN. That is
the same diagnosis balance.md made for GALE, just wider: **LEAF loses races,
not fights.** 16 of LEAF's 45 cards move one square or none (4 at SP 0, 12 at
SP 1-5); GALE has none that slow, DUSK two.

DUSK's row for reference: `leaf 73.5 · pyro 79.0 · aqua 79.5 · dawn 49.5 ·
gale 65.5 · bolt 45.5 · bore 73.5`.

## The dead end, not repeated

balance.md records that taking away GALE's shove measured exactly zero
(25.5 -> 25.5), and the broader lesson that effects which only change how long
cards SURVIVE measure nothing while effects that change where they STAND do.
Nothing below touches GALE's shove, and nothing below is a survival buff.

## The three options, each measured on the full table

All three are LEAF-side, element-wide rules (auras/rules are the only levers
balance.md has ever seen move a number). Paired comparison against the
baseline, same seeds.

| | Option | LEAF | LEAF v GALE | spread | verdict |
| --- | --- | --- | --- | --- | --- |
| — | baseline | 38.5 | 47.0 | 28.1 | |
| **A** | **Growth**: LEAF cards gain +1 SP a round, up to SP 6. A card printed at SP 0 never moves. | **44.1 (+5.6)** | 55.0 | **27.1** | works |
| B | **Entangle**: an enemy that starts its move next to a LEAF card can only move 1 square. | 39.1 (+0.6) | 46.5 | 27.6 | nothing |
| C | **Deep Roots**: ROOT from a LEAF source lasts 1 round longer. | 43.4 (+4.9) | 56.0 | 27.7 | works |
| A+C | both (LEAF games only, rest = baseline) | 49.6 (+11.1) | 62.0 | 28.2 | overshoots into GALE |

Per matchup (LEAF's win %):

```
            bolt  dusk  dawn  pyro  aqua  gale  bore
baseline    25.0  26.5  30.0  31.0  46.0  47.0  64.0
A Growth    32.5  38.0  30.5  28.0  55.5  55.0  69.5
B Entangle  28.0  31.5  28.5  30.5  45.5  46.5  63.0
C Roots     34.0  32.0  30.0  34.0  51.5  56.0  66.5
A + C       38.0  43.5  30.5  38.0  59.5  62.0  75.5
```

What they mean:

- **A, Growth.** LEAF from last to fifth. The gain lands where the diagnosis
  says it should: on the 5x5 race (vs DUSK 21 -> 25, BOLT 13 -> 21) and
  against DUSK overall (+11.5), the element at the top. Spread narrows by 1.0.
  It does not touch DAWN (30.0 -> 30.5); DAWN's lead is a separate matter (see
  below). Cap 6 is the first SP that strides two squares, so a slow LEAF card
  grows into a normal walker within a round or two and stops. It never reaches
  the king-move tier (11+) that belongs to GALE. Oak, Oakgre, Dandelion and
  Walking Tree (printed SP 0) stay planted.
- **B, Entangle.** Measures as nothing, and it is the second time: slowing
  the enemy *near LEAF's bodies* does not help, because the race is lost in
  the lanes LEAF is not standing in. Same shape as the shove dead end. Don't
  reach for zone-of-control on LEAF again.
- **C, Deep Roots.** Nearly as good as A (+4.9). It is the same rule the
  Lushfield field already grants (+1 round on its owner's ROOT and BLEED), made
  permanent for LEAF's ROOT. It works because ROOT pins a card wherever it is,
  not only next to LEAF. It helps a little more against PYRO (+3) and a little
  less against DUSK (+5.5 vs A's +11.5).
- **A + C** stack almost additively (+11.1), taking LEAF to dead even. But
  LEAF then beats GALE 62% and BORE 75.5%, and GALE is already near the
  bottom at 40.4. It lifts one of four tied bottom elements by pushing the
  others down.

## Recommendation

**Take Option A (Growth), alone.** It is the biggest clean gain (+5.6, outside
the ~±3.7 band on a difference), it narrows the spread rather than widening it,
it is aimed at the measured cause (LEAF is out-walked, worst on the bigger
board), and it costs nothing in card text beyond one clause on the aura. It is
on the branch as its own commit: constants `LEAF_GROWTH_PER_ROUND = 1` and
`LEAF_GROWTH_CAP = 6` in `auras.ts`, the tick in the Photosynthesis block of
`phases.ts`, one sentence added to the aura's description, and a test in
`auras.test.ts`. Its committed form was re-run against the toggled
measurement: all 1,400 LEAF matches came back identical.

Keep **C** in your pocket. If LEAF still reads low after A has been live a
while, C is the next notch and it is already a rule players know from
Lushfield. Do not ship both at once.

## Bigger than LEAF: what this run says the real problem is

LEAF at 38.5 is one of **four** elements packed at 38-41, while DAWN and
DUSK sit at 66. A 28-point spread is the widest this file has recorded since
the 30.4 before the GALE/DAWN aura reworks. Lifting LEAF alone, by any option,
leaves that shape intact (spread 27.1 after A). The questions only you can
answer:

- **DAWN leads by choice** (balance.md: "the final boss"). Is ~66% the lead
  you want, or did it drift there? It was 55.0 in the last recorded table.
- **DUSK at 66.6 is new.** Something between September and now lifted it
  ~13 points. It would take a bisect (6 minutes a reading in parallel) to name
  the commit; the element wheel (Oct 8, DAWN and DUSK each get +25% against
  the other) and the four-card STEALTH pass (Oct 4) are the first suspects.
- Once those two are settled, re-read LEAF before pulling any lever on it.
  A round-robin sums to 50: bringing the top down lifts all four bottom
  elements at once.

## Not measured

- The 7x7 Domination board, where LEAF reads ~33% for reasons balance.md
  calls a property of the mode, not the element. Growth was not checked there.
- Premade and pair decks; only the 8 solo cores.
- Human play. Everything here is AI vs AI, and the AI's greedy buy rule shapes
  every number.
