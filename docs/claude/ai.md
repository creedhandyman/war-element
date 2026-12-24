# The AI

Moved out of CLAUDE.md to keep it short. Same text, same rules — read it before working in this area.

## The AI could not fire 38 of its own Specials

`chooseBattleAction` picks a Special through a chain of `sp.handler === "..."`
cases. A chain of named cases is a list that goes stale the moment a handler is
added, and it had — twice. The file's own comment records seven Specials once
falling through every branch and never being cast. An audit found the number had
grown to **41 handlers with no branch at all, against the 22 the chain knew**.

Of those 41:
- **~38 were a real gap** — ordinary cards whose Special the AI would never
  cast. They basic-attacked all game, and their Specials were invisible to every
  balance run ever recorded in this file.
- **3 were not**: `smite`, `polarShift` and `igniter` are CONDITIONAL (an
  ELECTRIFIED target, an HP line, something already burning) and the AI declines
  correctly when the condition is absent. A first cut of the coverage test
  flagged all three, and the test was wrong, not the AI.
- **Bosses were never in scope.** `canFireSpecial` refuses them outright —
  "Fires on its own clock" — because a boss that also cast whenever it could
  afford the magic would be a different fight on every retry. Both Floor-5
  bosses' Specials looked like AI gaps and were not.

THE FIX IS A SHAPE-DRIVEN FALLBACK, not 41 more cases: the last branch reads
who the Special targets and what its params say it does (damages / heals /
shields / self-or-targetless / control) and decides on that. A new handler is
fired by default now and only needs a named case when the generic read is wrong
for it. `ai-special-coverage.test.ts` asserts the OUTCOME — given a board built
to invite it, the AI takes the Special — so the gap cannot silently return.

**AND IT MOVED THE BALANCE LANDSCAPE.** Every number in this file was measured
against an AI that could not fire those Specials. Re-measuring Floor 5
immediately after: Skybreaker **96.9 -> 91.7** and Continental **74.0 -> 94.8**
(n=96). Skybreaker fell because the player side got better; Continental ROSE
twenty points because its own formation is AI-piloted too and gained more from
the fix than the player's cores did. Both now sit above the 80-90 band they were
tuned into. **Treat pre-fix readings as measurements of a different game.**

## The AI weighed a Special on its damage number alone

Found by the pre-beta card audit (every card forced into its own core's opening
hand, 280 AI-vs-AI matches each, outliers re-played on fresh seeds). Three rules
could see a Special or a spell only through its damage:

1. **A strike that matches the basic never fired.** The strike branch took a
   kill the basic could not make, a wide barrage, or strictly more RAW damage
   than the basic. 17 of the 43 strike Specials hit no harder than their own
   card's basic, and they are the ones carrying a SLEEP, a BLIND or a burst the
   rule never read: they fired on 2.4% of the boards they reached, against 21.8%
   for strikes priced above the basic. Valcana, whose Special also hits every
   other opponent for 2, fired 0 times in 171 games.
2. **A card with nothing in basic reach skipped its turn** even when its Special
   (a charge, a longer reach) could land: 45 of 1,071 castable turns across six
   cards. Dandelion has 0 SP, so its charge IS its movement: 18 of 51.
3. **Seven spells were never cast.** `findSpellCast` scored area spells on
   damage (Frost Patch, Downdraft, Sand Trap and Gale Force deal none), read
   Sprout's row heal as a sweep with nobody to hit, and looked for gold or a swap
   in Recon Ping and System Override. A player can cast all seven.

THE FIX IS A PRICE FOR THE RIDER, not more named cases. `statusValue` (ai.ts)
converts a status into HP from what it does to its victim — STUN a whole turn of
the victim's damage; SLEEP, FREEZE, PARALYZE and BLIND half of it; WEAKEN its
25%; a damage-over-time status its own damage; capped at two rounds — and
`strikeRiderValue` adds splash, splash-all, PEN through shields and lifesteal.
The strike branch fires when damage plus rider beats the basic, ADDED to the old
rule rather than replacing it, so nothing that fired before stops and a basic
kill still comes first. The same weights score a status sweep (which must clear
1.5x its cost in value); Sprout is scored on the HP it would mend and the
discounts on the magic they save this round. `rich` reads a Special's EFFECTIVE
cost, so a discount changes what the AI thinks it can afford. The skip fallback
fires only for skill profiles that read magic: `learning` and `steady` still
hoard, which is their handicap.

`ai-riders.test.ts` pairs every case that should fire with the nearest case that
should not. Run against the pre-fix ai.ts, all six "should fire" cases fail and
all seven "should not" cases pass.

## The AI did not farm its home row

Reported from play: "doesn't know how to farm gold properly, it's mostly all
attack". Gold is the round's base (1 a round for rounds 1-5, rising to 5) plus
**+1 for every card standing on your own home row**, carried over capped at 10.
Measured on the shipped AI — 512 sharp duels on the premade shelf, every suit
pairing, seats and decks both ways — it held **0.33 home slots on average
through rounds 1-5** and earned 3.3 gold a round. Two causes:

1. **The opening read as a standoff.** The stall-breaker fires when none of a
   seat's cards can reach anything, and moves regardless of the reserve. On the
   first rounds nothing can reach anything because the board is empty, so every
   seat — Defense and Control included — sprinted its first card across the
   board to take a slot. `OPENING_ROUNDS` (5, the first income bracket) gates it.
2. **The reserve was one slot, and only the ordinary advance honoured it.** The
   pathed press (Spades) and the flanking step (every sharp seat) walked home
   cards off regardless. Now `homeReserve` is every home slot but one for a seat
   that `farms` (steady, sharp) and one for `learning`, and a single `holdsHome`
   answers for all three movers. A capture, the jam release (`homeJammed`) and
   the post-opening stall-breaker still take a held card.

|                         | old AI | new AI |
|-------------------------|--------|--------|
| home slots held, rd 1-5 | 0.33   | 1.40   |
| gold per round          | 3.3    | 4.8    |
| head to head            | 23.2%  | 76.8% (4x4 75.8, 5x5 77.7) |

Parts, each vs its own control: the opening fix alone 65.9%, farming alone
64.9%, the bigger reserve with the sprint left in 59.8% — so the old note that
"higher values measured worse: the AI camped" does not reproduce. No camping:
timeouts 0 of 512; a sharp mirror runs 13.6 -> 18.0 rounds. Every suit gained,
Attack most (14% -> 84% head to head — it was the purest all-attack seat).

**THE SUIT MATRIX TIGHTENED.** The shipped AI's suits spread 27.1 points
(Defense 65.6, Attack 38.5) — nothing like the 4.2 suits.ts records, which
predates several changes. The new AI: 11.5 (Defense 55.2, Control 51.0, Attack
50.0, Hoard 43.8).

**THE DIAL WIDENED.** Learning vs sharp went 22.9% -> 7.0%. Learning itself is
exactly as strong as before (new vs old learning 51.2%, it only lost the
opening sprint); steady gained 16 points and sharp 27. Learning and steady
mirrors time out ~12% of the time on the old AI and the new alike — not this.

**THE TOWER BARELY MOVED** (brood switched, player AI held fixed, 16 seeds a
boss): bare 83.4 -> 85.0%, with a tamed Vulcanyx 53.9 -> 56.9%. Largest single
floors: Floor 2 bare +11 and Floor 3 with an ally +10 (n=64 / 48, borderline).

**Treat balance readings taken before this change as measurements of a
different game** — cards-plus-AI numbers all moved, as with the income fix.

## The third ledger's seven "rarely fires" flags — three AI gaps, one miscount, three cards (2026-12-12)

The third Balance Ledger (15 Oct, b0c1f9fd) flagged seven abilities that fired
on 0-12% of the boards they reached against a 37-55% norm for their cost.
Replaying every turn those cards stood at the front of the queue (140 games
each, the ledger's own setup — forced into the opening hand, all seven
opponents, both boards and seats) and asking `canFireSpecial` and
`chooseBattleAction` why, split them three ways:

- **A miscount — Canister's Detonate (0%).** It fires in 37% of games (21 of
  56). Detonate destroys the card and `defeatCard` deletes the instance in the
  same step, so a ledger that looks for `talentUsed` on the card never sees it.
  Any ledger rerun must count a self-destructing Talent from the log
  ("lights its own fuse") rather than from the card.
- **Three AI gaps, fixed.** The strike/barrage branch could not see what the
  Special was for. Voltogon's Gigavolt Strike heals 11 and Blackice's Avalanche
  plates every ally touching it in +3 shields — `castRiderValue` now prices
  both, once per cast (a barrage sums `strikeRiderValue` per target, so they do
  not belong there). Drakonbane's Sunlight Strike prints 10 and lands 14 on a
  Dragon or a 25+ max-HP body; the branch read 10 against a 10-DMG basic
  (9 + its tribe's +1). `dmgOn(t)` reads `dmgVsTarget` through the same
  `matchesVsTarget` combat uses. On the same 140 games: Drakonbane fired in
  4 -> 9 games, Blackice 7 -> 10, Voltogon 3 -> 4; wins 82 -> 82, 31 -> 32,
  53 -> 53. `ai-riders.test.ts` pairs each with a should-not case; on the old
  ai.ts the three should-fire cases fail.
- **Three card questions, not AI questions** (owner's call, untouched). Once
  the gaps were closed every remaining decline was correct play:
  - Squall's Extinguisher (8 PEN, foes under 9 HP) is weaker than Squall's
    own basic — 7, +2 Tailwind at SP 12, +1 Opening Gust on enemy ground — which already
    finishes what the execute is for. 50 castable turns, 13 casts.
  - Sarra's Bluflame Slashing reaches only the row directly ahead, on a
    Ranged Mage that stands back; when a target IS there it fires 9 of 16.
  - Spinosaur's Tail Spin (cost 4) fires every time two or more foes are
    adjacent (3 of 3); a single foe takes 6 against an 8-DMG basic.
  And after the fix Blackice's and Voltogon's own basics outgrow their
  Specials (Blackice's is its shield count, often 8-19; Voltogon's grows +1
  a kill) — the Special stays the weaker play on most turns.

**Magic, not policy, is the binding constraint.** "Not enough magic" was the
largest single refusal for six of the seven (Blackice 417 of 798 turns,
Sarra 187 of 413, Spinosaur 183 of 310), and among turns it could cast, most
declines were `rich` failing on the suit's `specialSurplus`. A card whose
Special costs 3-4 competes with every spell and Special in its core for one
pool; the rarely-fires list is partly a list of expensive Specials in
magic-hungry cores.

## Who a basic hits — value, not lowest HP (2026-12-18) — `engine/target-value.ts`

Owner: "It always attacks the lowest health card instead of taking out the
highest value card … it will deal 13 damage to something that has 1 HP instead
of saving that for a card that has more HP to get rid of … and then also the
same for the auto attack button."

Every picker read one number, current HP. The AI killed the lowest-HP card it
could finish, else the Assassin/Mage with the biggest damage number; the
auto-attack modes and the armed Attack button's auto-fire (`pickBasicTarget`)
killed the lowest-HP killable card, else the lowest-HP card; and a multi-hit
volley (`distributeBasicHits`) sent each hit to the lowest-HP body it could
finish.

Now all three go through `target-value.ts`:

- **Worth** of a card = its damage per round (`effectiveDmg` x hits) +
  `COST_WORTH` (1.5) per gold of cost + `INVADER_WORTH` (12) on our Home row
  (not in Domination; there `pointWorth` comes in as `POINT_WORTH` 10 a step).
- **A kill** is worth the card. **Damage short of a kill** is worth its share of
  the card's HP at `CHIP` (0.6). Damage past a kill is worth nothing.
- **A kill a teammate later in this round's queue can make** with its own basic
  is worth `COVERED` (0.4) to this attacker, so the big hitter goes elsewhere.
- **A multi-hit volley** is a knapsack: which bodies to finish with how many
  hits each, the rest on one more body. Hits on one card never change another,
  so subsets, not orders, are searched.

`learning` still swings at board order (`readsLethal`/`readsThreat` off). The
skip / Special / Talent decisions are untouched — this is only who the basic
hits.

Measured new vs old head to head (all 64 core pairings incl. mirrors, 4 seeds,
both seats, 512 matches a board): **55.7% on 4x4, 56.6% on 5x5**. Variants, same
setup, all within noise of that (±2.2): CHIP 0.8 56.1/57.4, CHIP 0.4 53.7/55.9,
COST_WORTH 3 54.3/56.4, COVERED off 52.9/55.7 (the teammate rule is the part
that clearly earns its place).

Both seats on the new picker, the 8-core table (20 seeds), before -> after:
4x4 spread 12.5 -> 10.7 (bolt 43.9 -> 42.9 low, dusk 56.4 -> 48.9, bore 53.6),
5x5 spread 28.6 -> 20.7 (dawn 68.6 -> 63.2, leaf 40.0 -> 42.5, gale 41.1 -> 45.7,
aqua 47.5 -> 43.9). The Tower and Story were not re-measured: bosses and story
formations are AI-piloted too, so a slightly harder tower is possible.

`target-value.test.ts` pins the owner's case (12 DMG into an 11-HP Skelider, not
a 1-HP Armadillo) for the AI, the auto-attack pick and the spread, each paired
with the board where the old answer is still right. NOTE: `targeting.test.ts` is
the unrelated rules.ts legality suite — don't put these in it.

## A full home row, and which column to summon into (2026-12-23)

Two complaints from the October review: the AI still passes with gold in hand and
nowhere to summon, and it always summons into the lowest open column, so a player
can aim at the next card before it lands. Rule for both: change it only if no
element's win rate moves beyond luck.

**The column: CHANGED** (`summonSquares`). Each open square is judged for this
card (something to hit from there, not dying on arrival, facing the fight), and
level squares are taken in an order that differs match to match without moving the
RNG cursor. It is not a buff: 51.3% head to head against the old AI (±3.5).
Element table, 11,200 matches old and new on the same seeds:

```
aqua -0.2 · bolt -1.2 · bore +1.7 · dawn -0.5 · dusk 0.0 · gale +0.1 · leaf +0.5 · pyro -0.3     (each ±1.9)
```

**Making room: MEASURED AND NOT CHANGED.** The jam release (`homeJammed`) lives
inside `findAdvance`, and Defense and Control seats (`advance: "reluctant"`) never
call it, so they never make room. Counted over 672 duels, 4,255 of the 5,623 turns
where a seat passed with a card to buy, a full row and a home card that could have
left were theirs. Letting them step one home card forward is a few lines, plays
better (53.6% head to head) and cuts all such turns to 3,199 (counted with the column change on). It also moves the table:

```
bore +4.5 · dawn +1.4 · aqua +0.5 · leaf +0.4 · bolt +0.3 · pyro -0.6 · dusk -1.4 · gale -5.1     (5,600 matches, each ±2.5)
```

GALE is already near the bottom, so it stays out until somebody is ready to
re-tune GALE and BORE with it. Do the two together, not this alone.

**Bodies that cannot leave** (stunned, 0 SP, boxed in) are the rest, about 1,400
turns. The old follow-up, letting `summonLandingRow` land past them, is NOT open in
a duel: the owner ruled that out ("reads as cheating"). It is Void Tower only.

**The Tower and Story, re-measured for the column change (2026-12-23).** Same seeds,
the player's seat on the new AI both times, only the ENEMY old or new:

```
Story, first run     player wins  61.8 -> 64.2    n=920    +2.4 ±2.6
Story, Hard          player wins  50.7 -> 50.0    n=920    -0.7 ±3.2
Tower, all floors    boss wins    60.3 -> 62.8    n=1,280  +2.5 ±2.4
  floors 1-4         each within its margin       n=256 a floor, ±5 to 7
  floor 5            78.4 -> 82.0  n=768, fresh seeds      +3.6 ±3.0
  Kheiringer         56.2 -> 72.4  n=192, fresh seeds     +16.1 ±7.5
```

So nothing to re-tune: the one boss that moved (Kheiringer) moved towards its
floor's 80-90. Swap only the enemy when asking this. With both seats swapped Story
read +5.8 for the player, most of it the stand-in player getting better.
