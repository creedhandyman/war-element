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

Answered the next day; see "DAWN and DUSK at 66" below. Owner, 2026-12-13:
DAWN and DUSK are the end-game elements and should sit **about 55%**, a
little better than the field, not 66%.

## DAWN and DUSK at 66: found (2026-12-13)

### One commit did it, and it was not a card change

Same harness, DAWN and DUSK games only (2,600 matches a reading, n=1,400 per
element), walked back through the 565 commits since the September reading.
The September commit `54b95b4` reproduces its recorded table **exactly**
(dawn 55.0 · bolt 53.7 · dusk 53.2 … spread 13.3), so old and new numbers
are comparable.

```
                                   DAWN   DUSK   rounds (DAWN's games)
54b95b4  09-13 (Sept reading)      55.0   53.2   12.9
#70      09-26                     53.6   50.3   13.0
#97      a25e5ff6 Exostone tally   54.2   50.0   13.0
#98      c3f7b7fb AI farms home    72.4   66.9   18.2     <- the step
#140     09-29                     72.6   66.9   18.3
#210     10-03                     65.9   58.9   18.5
#280     10-04                     67.7   65.5   18.4
#350-490 10-08 .. 10-10            ~66    ~66    18.4
today    9cdd4a63                  66.4   66.6   18.3
```

**`c3f7b7fb` "fix(ai): the AI farms its home row instead of sending
everything forward"** moved DAWN +18.2 and DUSK +16.9 in one commit. Nothing
after Oct 10 moved either. The AI now keeps its home row filled for gold
instead of rushing, so games run ~5 rounds longer, and DAWN's and DUSK's
auras both pay out EVERY ROUND. balance.md already noted this commit
"re-priced the whole table"; it never measured how much of that went to
these two.

Confirmed on today's code: switching the farming off (`farms: false` for
every skill) puts them back at **DAWN 55.0, DUSK 52.5**. The AI change is the
right AI (the owner asked for it, and it beats the old AI 76.8%), so the fix
belongs on the two auras, not on the AI.

### Which part of each aura the long games pay

Today's code, one part switched off at a time (DAWN+DUSK games):

```
change                                    DAWN   DUSK
none                                      66.4   66.6
DAWN speed growth off (+4 -> 0)           54.9   68.3
DAWN summon strike off (40% -> 0)         57.5   68.1
DUSK drain off (Creeping Dark)            68.4   54.7
DUSK dodge-on-death off (shade 5% -> 0)   68.9   54.0
DUSK death hit-back ~off                  67.1   65.0   noise
```

Half-measures do not get there; the response is not linear:

```
DAWN growth / strike   DUSK                 DAWN   DUSK
+2 / 40%               dodge cap 2 stacks   64.1   62.5
+1 / 40%               dodge 3%             60.5   62.7
+1 / 40%               dodge cap 2 stacks   60.5   63.3
+0 / 40%               dodge cap 1 stack    56.0   61.6
+2 / 0%                dodge cap 1 stack    54.9   61.5
+1 / 20%               dodge 2%             54.1   63.6
+0 / 40%               drain off            56.5   56.9
```

DAWN reaches 55 while keeping both of its parts. DUSK only reaches the
mid-50s by losing the drain (or the dodge, which the owner restored to 5% on
2026-10-01 after trying 3%; so the drain is the one to take). Creeping Dark
was added when DUSK sat last at 40.5% under the OLD AI; under the new AI it is
worth ~12 points, so the reason it was added no longer holds.

### Packages, full 8-element table (5,600 matches)

```
today          dusk 66.6 · dawn 66.4 · bolt 56.1 · bore 52.1 · aqua 40.8 · gale 40.4 · pyro 39.1 · leaf 38.5   spread 28.1
P1             bolt 59.2 · dusk 56.5 · bore 55.9 · dawn 55.6 · gale 45.3 · aqua 45.1 · pyro 42.3 · leaf 40.0   spread 19.2
P2             bolt 59.1 · dusk 57.4 · bore 56.0 · dawn 54.8 · aqua 44.6 · gale 44.6 · pyro 42.6 · leaf 40.8   spread 18.4
P2 + Growth    bolt 58.1 · dusk 56.3 · bore 55.2 · dawn 53.7 · leaf 46.9 · gale 43.4 · aqua 43.3 · pyro 43.1   spread 15.0
```

- **P1**: DAWN strike 40% -> 0 (`DAWN_STRIKE_PCT`), growth +4 -> +2
  (`DAWN_SP_GROWTH`); DUSK drain removed (`DUSK_DRAIN` 1 -> 0).
- **P2**: DAWN strike 40% -> 20%, growth +4 -> +1; DUSK drain removed.
- **Growth**: the LEAF change on this branch (commit `a9f5047e`).

**Recommendation: P2 + LEAF Growth.** Spread 28.1 -> 15.0, the tightest
reading since September, with DAWN 53.7 and DUSK 56.3 both near the owner's
55, and DAWN keeping both halves of its aura (the statues still wake, just
less). **Owner picked P2 (2026-12-13); committed on this branch as
`41be1171`.** The committed code reproduces the toggled run exactly (same
eight numbers). One side effect worth knowing: at 20% a DAWN card needs
printed DMG 5+ to strike at all, so 22 of 48 DAWN cards now strike for 0
on summon (13 did at 40%).

**What is left after that:** BOLT (58-59) and BORE (55-56) end up level with
or above the end-game elements, and PYRO/AQUA/GALE sit at 43. If DAWN/DUSK
should read as *the* top, BOLT is the next element to look at, and its
balance.md history says it is the one element that cares about board size.

## BOLT after P2 (2026-12-13)

Owner: "p2 bolt next". With P2 + Growth in, BOLT is the top element at 58.1,
above both end-game elements. Measured on `41be1171` with throwaway dials
(BOLT-only runs are 1,400 matches; full tables 5,600).

### BOLT's row (win % for BOLT; 4x4 / 5x5)

```
bolt v bore   16.0   14 / 18
bolt v dawn   46.0   49 / 43
bolt v aqua   64.5   49 / 80
bolt v dusk   65.0   55 / 75
bolt v leaf   67.5   56 / 79
bolt v gale   71.5   60 / 83
bolt v pyro   76.0   71 / 81
```

BORE hard-counters it; it beats five of the rest, mostly on the 5x5 board.
That board-size lean is old (balance.md, "BOLT is the one element that cares
which board it is on") and fits the cards: BOLT has the most Ranged cards
(30 of 45; the others 18-26) and the LOWEST printed damage per gold (1.52).
The aura is what turns that into damage.

### What each part is worth (BOLT-only, 1,400 matches)

```
as committed                        58.1
+1 DMG vs a statused target off     50.7   (-7.4)   BOLT_VS_STATUS_DMG 1 -> 0
ELECTRIFY-on-hit off                55.3   (-2.8)   basics no longer apply it
ARC Discharge off                   55.6   (-2.5)   Arc, GigaVolt, Jack Arc
ELECTRIFY off + Discharge off       52.8
ELECTRIFY off + Discharge halved    54.1   (ARC_DISCHARGE_DIVISOR 4 -> 8)
```

The +1 rider is most of it because the ELECTRIFY half makes it self-enabling:
from the second hit of any exchange the target always carries a status, so
the "conditional" +1 is really base damage (the same point the
BOLT_VS_STATUS_DMG comment already makes about the old +2).

### The two options, full 8-element table (5,600 matches)

```
P2 + Growth   bolt 58.1 · dusk 56.3 · bore 55.2 · dawn 53.7 · leaf 46.9 · gale 43.4 · aqua 43.3 · pyro 43.1   spread 15.0
+ B1          dusk 57.6 · bore 56.2 · dawn 54.6 · bolt 50.7 · leaf 48.5 · aqua 44.4 · pyro 44.0 · gale 44.0   spread 13.6
+ B2          dusk 57.8 · bore 56.1 · dawn 54.4 · bolt 52.8 · leaf 47.4 · aqua 44.1 · pyro 43.9 · gale 43.5   spread 14.3
```

- **B1**: drop the +1 (`BOLT_VS_STATUS_DMG` 1 -> 0). One number. BOLT's aura
  is left as "basic attacks leave the target ELECTRIFIED", a marker that only
  the cards that read it (GigaVolt, Dynamo, Powertrip, Storm Swarm) care
  about. BOLT v BORE falls to 9%.
- **B2**: keep the +1, but basics stop applying ELECTRIFIED, and ARC's
  Discharge comes off its three carriers. The +1 now needs a real status on
  the target, from BOLT's own status cards or a partner element's (PYRO's
  BURN, AQUA's FREEZE), which makes it a pairing reward instead of free
  damage. BOLT v BORE falls to 10%.

The two spreads (13.6 vs 14.3) are inside noise of each other. B2 lands BOLT
just under DAWN and DUSK, which is the shape the owner asked for. B1 lands it
four points under.

**Recommendation: B2.** BOLT drops to 52.8, under both end-game elements, and keeps
the +1 that the aura is named for. B1 is the simpler change if one number is
preferred over two edits.

**Owner picked B2 (2026-12-13); committed on this branch.** Two switches in
`auras.ts`, `BOLT_ELECTRIFY_ON_HIT` and `ARC_DISCHARGE_ON`, both `false`;
flipping either back to `true` restores that half, text and tests included.
The committed code reproduces the dial run exactly (same eight numbers).
BOLT's aura now reads "BOLT cards deal +1 DMG to any opponent carrying a
status", and Arc, GigaVolt and Jack Arc no longer show a Discharge line.

Where the branch ends up, against where it started:

```
start (9cdd4a63)  dusk 66.6 · dawn 66.4 · bolt 56.1 · bore 52.1 · aqua 40.8 · gale 40.4 · pyro 39.1 · leaf 38.5   spread 28.1
branch head       dusk 57.8 · bore 56.1 · dawn 54.4 · bolt 52.8 · leaf 47.4 · aqua 44.1 · pyro 43.9 · gale 43.5   spread 14.3
```

**What neither fixes:** BOLT's matchups stay lopsided: about 10% against BORE
and 55-71% against everything else, mostly on 5x5. That comes from the cards
(the Ranged count), not the aura, and an aura trim only moves the whole row
down. BORE (56) now sits level with the end-game elements too.

### ARC gets its specialty back (2026-12-14, `932e91ce`)

Owner: B2 took away what was ARC's own. "give arc the zap basic attack and
discharge back. That was his specialty", and Discharge is "supposed to
discharge the power gained in the round to everything around it".

- **Discharge** is now ARC's alone and works as described. Each kill gives
  +5 DMG for the round (Hyper Power Surge, Light Slasher's chain included),
  and at end of round that power goes into every enemy next to ARC instead
  of fading. No kill, no discharge. GigaVolt and Jack Arc stay without the
  old quarter-damage version.
- **Zap**: ARC's basic attack leaves the target ELECTRIFIED again.
- Fixed in the same commit: B2 had also taken Discharge off the Void Tower
  boss Overclock. Bosses keep it.

```
branch head   dusk 57.4 · bore 56.0 · dawn 54.4 · bolt 53.4 · leaf 47.4 · aqua 43.9 · pyro 43.9 · gale 43.6   spread 13.9
```

BOLT +0.6 (noise), still under DAWN and DUSK.

### DUSK and BORE tamed a little (2026-12-14)

Owner: "we need to tame Dusk and Bore a little bit". One-element runs
(1,400 matches each), from dusk 57.4 / bore 56.0:

```
DUSK  dodge stacks 5 -> 3 (DUSK_SHADE_MAX_STACKS)        53.4
DUSK  death hit-back half -> a third                     56.0
BORE  stolen-plate cap +10 -> +4 (EXOSTONE_STEAL_CAP)    52.9
BORE  plates stolen a round 2 -> 1                       54.4
BORE  Legendary/Mythic arrival plating -1                54.2
BORE  Rare/Epic arrival plating -1                       47.4   (far too much)
```

Full 8-element table, two pairs:

```
gentle  (stacks 4, cap +5)  dusk 55.6 · dawn 55.0 · bore 54.4 · bolt 54.1 · leaf 48.1 · aqua 45.1 · pyro 44.1 · gale 43.6   spread 12.1
firm    (stacks 3, cap +4)  dawn 55.4 · bolt 54.6 · bore 53.8 · dusk 53.6 · leaf 48.5 · aqua 45.6 · pyro 44.4 · gale 44.1   spread 11.3
```

**Committed: gentle.** The firm pair drops DUSK under BOLT and BORE, the wrong
order. The gentle one keeps the two end-game elements on top at ~55, with
BORE and BOLT just under them. DUSK's 5% a stack (owner-restored on
2026-10-01) is untouched; only the ceiling moved, from 25% to 20%.

## Not measured

- The 7x7 Domination board, where LEAF reads ~33% for reasons balance.md
  calls a property of the mode, not the element. Growth was not checked there.
- Premade and pair decks; only the 8 solo cores.
- Human play. Everything here is AI vs AI, and the AI's greedy buy rule shapes
  every number.
