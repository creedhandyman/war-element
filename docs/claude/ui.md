# UI, game feel and performance

Moved out of CLAUDE.md to keep it short. Same text, same rules — read it before working in this area.

## Game feel — sound, the win moment, the turn cue (2026-10-13)

Owner asked for the game to be as intuitive and as fun as it can be. A new
player played the first ten minutes at 375x812 (real taps, headless Edge over
CDP) and these came out of it. The funnel that prompted it (play_funnel, Oct
7-12): 18 new devices, 5 finished the scripted first battle.

- **The legendary entrance IS the battle card, and it is lowered onto the
  field** (owner, 2026-10-22). `SummonAnnounce.tsx` used to show the art square
  with its own name/stat layout under it — a card face the player saw nowhere
  else in the game, for two seconds, about a card they were about to be
  holding. It now wears `BattleFace` (`ui/BattleFace.tsx`): the exact markup of
  the hand card, extracted so there is ONE card face and the hand renders it
  too. `.hcard` is a container query, so the same markup is a 112px hand card
  and a 268px entrance with no second set of rules.
  Then it flies: at `HOLD_MS` (1.12s of the 2s `ANNOUNCE_MS`) the card is
  measured against the square it is landing on and transformed into it —
  centre to centre, scaled by the SMALLER axis ratio so it lands inside the
  slot. The maths is `dropOnto(card, slot)`, pure and exported because this
  repo has no DOM in its tests (`summon-announce.test.ts`). The square comes
  from App: my own summon resolves the landing row the same three-step way the
  SUMMON reducer does (`intent.row ?? summonLandingRow ?? homeRow`, so a full
  home row is handled), a staged opponent summon reads `next.cards[id].pos`,
  and a late-detected arrival is already standing on it. `data-pos` is LOGICAL,
  so the lookup is right on a flipped P2 board. No square, no board or reduced
  motion → it just fades, which is what it always did. The scrim clears at 56%
  of the run so the card is not being lowered into a dark pane, and the
  announce keyframes are its own now (`announce-in` / `announce-scrim`):
  `castflash-card` ends by puffing up and fading, which is right for a spell's
  art and wrong for a card that is about to go somewhere.
- **Sound** (`ui/sfx.ts`) — **deliberately sparse (2026-10-17)**. The first pass
  (2026-10-13) answered every tap, card landing, blow, turn and claim with a
  synthesized sound and the owner found it "very bad... just too much". Now
  only moments get one: the win fanfare (`Celebration`), and a pack card that is
  Epic/foil, Legendary or Mythic (`Shop`), each a soft bell phrase (sine + quiet
  octave, 30 ms attack, long fall, mid-range only). A loss, a Rare, a pack tear,
  taps, placements, hits, breaks, the turn cue and every claim are SILENT; the
  pre-existing level-up chime stays. `playSfx` has a 700 ms global gap. Do not add
  a per-action sound — `sfx.test.ts` pins the `Sfx` type and the call sites.
  Muted by the speaker toggle (`we_music_muted` / `we_sfx_muted`), never throws,
  `renderSfx(ctx, kind, t)` draws onto any context. `buzz()` = Android vibration
  on a win and big pulls only, off for reduced motion. The old per-step
  `match-sounds.ts` diff was deleted.
- **The win moment** (`ui/Celebration.tsx`): confetti (30 transform/opacity
  pieces, one burst, none for reduced motion) + fanfare + buzz on a win;
  just the low three-note sigh on a loss. Mounted INSIDE the `.overlay`, beside
  the modal (the modal scrolls and would clip it), in WinScreen, StoryResult
  and TutorialDone. Titles pop (`win-pop`), story recruits arrive one by one.
- **Turn cue** (`ui/turn-cue.ts`, `.turn-cue` in Hand.tsx): phones hide the
  hint line in every phase and the readout only speaks once a card is tapped,
  so the band above the hand was blank between taps. One pill there: "Lead
  with a card - your first is free" (opening deploy), "Your move - tap a
  glowing card to play it", "Not enough Gold yet - move a card, or Pass",
  "Their move...". Prep only; off in the scripted lessons and Training Ground
  (`cue={!tutDef && !trainingRun}`); quiet when the Home row is full (the hand
  already says so).
- **Tap, not click** (`ui/pointer.ts`): `tapWords(html)` rewrites click->tap on a
  coarse pointer; App's two `hint` render sites use it, RulesBook uses
  `tapVerb()`. Hover `title` tooltips keep "click" (desktop only).
- **Fewer popups after the first win (2026-10-15)**: the first level-up of a save
  that has never cleared a node is paid and shown as a toast (`LevelToast`,
  `quietLevel` in App) instead of a third card to dismiss after the victory card
  and the pack tally; one that carries a free pack, and every later one, keeps
  its full card. The tutorial's Skip is a quiet link INSIDE the instruction
  banner (`.tut-skip`), no longer a corner pill sitting on the phase ribbon.
- **Review pass (2026-10-16)**: the speaker button is three states now — all /
  effects only (🔉) / silent — via `we_music_muted` + `we_sfx_muted`
  (`nextSoundMode`, `useGameMusic`); a device that never set the effects key
  follows the music mute, as before. The tab bar shows a plain RED dot when
  something is waiting (`ui/nav-attention.ts`: Home = unclaimed daily reward or
  claimable achievements; Shop = free packs; the old rainbow dot still means
  unspent essence). The pack tally shows five full cards WITH NAMES (a title
  attribute does not exist on a phone); 54px so all five fit one row and the
  sheet keeps its gutters. **Pass guard (2026-10-16)**: `ui/pass-guard.ts`
  `shouldConfirmPass` — passing with NO card of yours on the board while a card
  in hand is summonable turns the button to "Pass anyway?" (4 s) and the second
  tap passes; once per round, never in the scripted lessons / Training Ground.
  Anyone with a card out, or nothing playable, passes silently. **NEW tags** were
  already in the Collection (`save.unseen`, `markUnseen` on every acquisition
  path, count on the Home tile); they now also show in the Deck Builder
  (`StoryBuildMode.unseen/onSeen`) and the story squad picker (`.sq-new`), and
  touching a card there clears it like opening it in the Collection. The badge
  background is solid (it was unreadable over bright art). NOT done, needs the owner: there is NO privacy-policy
  link anywhere in the game (Play's Data safety form needs one; telemetry is
  device id + app interactions), and the play_events funnel is polluted by
  automated opens (bursts of 20-30 devices an hour with zero engagement).
- **Retention pass (2026-10-17, from the retention review)**: (1) the daily
  reward no longer resets to day 1 on a missed day: a miss steps back one day
  (day 5 -> 4; a finished week just starts over; `LAPSE_DAYS` = 14 missed in a
  row starts the calendar from the top) — `dailyStatus` carries `steppedBack`,
  Home says "Welcome back — day N". (2) Once the first story node is cleared and
  nobody is signed in, Home shows a gold "Back up your cards" card
  (`ui/backup-nudge.ts`; "Not now" hides it a week, three refusals stop it,
  device-local `we_backup_nudge`, not in SAVE_KEYS) pointing at the account
  panel; telemetry `backup_shown` / `backup_tap`. (3) Analytics without the
  bots: telemetry skips `navigator.webdriver` browsers, and Supabase has views
  `play_humans` (devices that did more than open the app), `play_funnel_humans`
  and `play_retention` (cohort D1/D3/D7 among humans) — read those, not
  `play_funnel`, which counts the automated opens (169 devices ever vs 9 humans
  on 2026-10-17).
- **Daily goals (2026-10-17)**: three goals a day (`data/goals.ts`), shown as a
  Home card under the daily reward once the first node is cleared
  (`ui/DailyGoals.tsx`). WHICH three is a pure function of the date (one easy /
  medium / hard, never two on the same event; pool = play 2, win 1, win a story
  fight, win an Arena match, win 2, win 3, win 2 story, win 2 Arena), so nothing
  is stored or rolled. Progress and claims are ledgered in `save.gifts` for
  today only (`gc:<day>:<event>:<n>`, `gk:<day>:<goalId|bonus>`, other days swept
  on the next write) so an older build rewriting the save keeps them. Rewards
  10 / 15 / 20 (by tier) + `GOAL_BONUS` 15 once all three are claimed = 55 a day,
  about one pack — tune `GOAL_POOL` / `GOAL_BONUS`. Events come from ONE App effect
  on game-over (`goalSettled`), not the three settle paths; `goalEventsFor`
  decides what counts: nothing for a concession or a match under 3 rounds, never
  the tutorial / Training Ground / hot-seat; a story win is also `story_won`; an
  Arena win vs AI (not online, Void Tower or an event) is also `arena_won`. A
  claimable goal lights the Home tab dot (`navAttention`). Not done: goals about
  packs or crafting (they need shards to be possible), a streak across days.
- **Stalled fights (2026-10-17)**: a simulated first run had 13-27% of its story
  fights past round 30 (boards where both sides had played everything and sat at
  full health, or one card was slowly chipped down) — round 45 on a phone is
  not a game. Two OPT-IN engine rules (off unless set, so every other mode is
  byte-identical): `GameState.deadlockRounds` (the end-of-round board —
  `boardSignature`: who stands where at what HP, locked slots, hand/deck sizes,
  walls/traps/fields; NOT gold, Magic or round — unchanged that many rounds
  ends it on the board, `win.by = "deadlock"`) and `GameState.roundCap` (a
  shorter limit than `MAX_ROUNDS`; `decideOnTime`, same ladder: Home slots
  captured, then cards standing, then HP; a battle-log warning 5 rounds before).
  Both ignore Void Tower fights. Story fights set `STORY_DEADLOCK_ROUNDS = 4` and
  `STORY_ROUND_CAP = 30` in App's `fresh` state (data/story.ts has the
  measurement); StoryResult says "The fight stalled, and was decided on the
  board" instead of "won by elimination". Measured on 240 simulated fights
  (L2-L12, beginner dial on P2 via `weSetSkillSeat`): deadlock alone = 0 winner
  changes but catches only ~1 in 4 long fights (most are SLOW grinds, not
  frozen boards — LEAF regen and spawners keep the signature moving); with the
  cap, 2 fights changed hands (enemy win -> player win, a late landmark), mean
  20.4 -> 17.3 rounds, longest 50 -> 30. The Arena got the same two
  rules on 2026-12-23 (`limitStall`, data/stall.ts: 4 unchanged rounds, cap 40;
  every Arena deal, online included), because 7% of simulated Arena matches ran
  the full 50 rounds. The numbers behind 40 are in that file. The harness: a scratch AUDIT_RUN test (starter +
  5-card pack + 2 recruits per cleared node, P1 default AI, P2 `learning`).
- **Two see-through panels**: `.gd-tip` (the first-run guide card) had a 16%-
  alpha gradient and nothing under it, so the page behind collided with the
  first sentence a new player reads — it has a solid base now. The pack reveal
  (`.overlay.pack-overlay`) is a near-black vignette so the shop's prices do
  not read through. Gradient-over-nothing is the thing to grep for.
- **Pack pulls show what they do**: the reveal card carries DMG/HP/SP in the
  board's colours and "class - attack type - N Gold" (`.pack-stats`).
- **The guide tucks itself away** (`GuideOverlay.tsx`): with no spotlight on
  screen (the step lives on another tab) the card minimises to its pill after
  9 s; a new step always opens in full.
- **Testing this on a phone-size pane**: the Browser pane's clicks land at 1/4
  scale under mobile emulation (and `computer` coordinates are 2x), so use a
  CDP driver (headless Edge, `Emulation.setDeviceMetricsOverride` 375x812 @2x,
  real `Input.dispatchMouseEvent`, and `--disable-renderer-backgrounding` +
  `Emulation.setFocusEmulationEnabled` or the rail's rAF stalls). To catch a
  CSS animation mid-flight, pause `document.getAnimations()` and set
  `currentTime`; do not race the clock. Never run two driver loops against one
  browser (they toggle each other's selections).

## A big board lags on the GPU, not the engine — what repaints every frame

Owner report 2026-09-28: "trouble keeping up" in boss fights on a full 5x5 and
much worse on the 7x7. Measured before touching anything: the engine and AI
are about 1 ms per `advance()` even in a four-seat 7x7, and React's commit is
~2 ms. The GPU was the bottleneck — its main thread pinned near 100%, nearly
all of it re-rasterising page tiles at the phone's pixel density.

Two causes, both fixed in one change:

- **Always-on animations of paint properties** (`box-shadow`, `border-color`,
  `outline-color`, `text-shadow`, `background-position`) repaint their element
  every frame. A tile is not a layer, so a pulse on a tile re-rasterises the
  BOARD's layer, every frame, for as long as it is lit. The contested Points
  and the Well on the 7x7, a threatened Home slot, a boss's blast zone and
  clock, the speed queue's next row, the card awaiting your call, every
  playable card and ready button, and every FOIL's sweep did this. Each now
  keeps the dim end of its pulse still on the element and fades the bright end
  in on a child layer's `opacity` (`.slot-cue` in Slot.tsx for the tiles,
  pseudo-elements for the rest); the foil sheen is a 260% `.foil-sheen::before`
  that slides one tile on `transform`. `styles.test.ts` ratchets the repainting
  always-on animations down to four, all off the battle screen.
- **The tile sigil was an SVG mask** — vector paths (two dashed rings) re-run
  for every square in a tile every time the tile rasterised. It was over half
  the GPU raster work of a battle step. `public/tile-sigil.png` is the same
  shape as a 256px alpha PNG; the test pins the mask to it.

Measured in headless Edge at a 412x915 phone viewport, DPR 2.625, before ->
after: 7x7 four-way battle 31 -> 54 fps (GPU busy 98% -> 24%); full 5x5 boss
fight with foils 31 -> 54 fps (98% -> 36%); idle on YOUR turn, with foils,
25-33 fps with the GPU at 100% -> 56 fps at 10-12% and zero repaints. Every
pulse was screenshotted frozen at its dim and bright points on both builds;
they match (the one real difference, a ring on the closed citadels, is fixed).

**The rule going forward:** an animation that runs for more than a moment
animates `opacity` or `transform` only, on a layer of its own. Anything else
is a repaint per frame, and on the board that is a whole-board raster.

**The main thread, next (same day).** With the CPU throttled 4x (a phone) the
main thread was the limit, and a battle step made App render ~5 times — the
strike lit, the step landing, the effects' pacing tick, a nested update — each
redrawing every square, every card and the speed queue, and re-reading layout
mid-commit. `Board`, `Slot` and `SpeedQueue` are `memo` now; App hands the board
props that keep their identity (`boardAim`/`boardPickCounts` kept BY VALUE via
`useSameValue`, because the selection state is reset with a fresh `[]` all over
App; `boardHandlers` call the latest handler through refs); `Slot` compares the
three objects Board rebuilds per render (terrain, POI suit, strike) by value.
Board indexes cards by square once per render, its card-slide pass reads no
layout on a render of the same game, the spotlight keeps ONE ResizeObserver,
and `--bar-h` is measured only when the bar is a new node (its observer does the
rest) instead of on every App render. At 4x: React work per step roughly
halved, long-task time per step on a full 5x5 ~30 -> ~17 ms. `board-memo.test.ts`
guards the wiring — an inline array or arrow function handed to `<Board>`
silently switches the memo off.

**The effects draw from a worker (same day).** What was left after that was the
effects layer's render loop running ON the page: while the Pixi ticker ran, its
rAF made the page produce a main frame on every vsync, and each one re-styled
every running CSS animation on the board (~50 ms of style, ~30 of paint, ~30 of
layerize per step at 4x). Switching the layer off at 4x removed 40-50% of the
main thread's work per step, and most of that was NOT Pixi. (Stopping its
Graphics from re-tessellating every frame was tried first: ~7% of the layer's
own time, and a few pixels changed. Reverted.) The layer now draws from a Web
Worker:

- `ui/vfx/worker-layer.ts`, the page's side, makes the same `.vfx-layer`
  canvas, `transferControlToOffscreen()`s it, and stands in for the
  `ImpactLayer`: every call is a `postMessage` and nothing waits for an answer.
  The one synchronous question, a signature's shake and lunge, is a table the
  worker sends with `ready`. `ui/vfx/vfx-worker.ts` runs the SAME
  `createImpactLayer`, given a `LayerHost`: the OffscreenCanvas, the size, the
  density, and `setVisible`, which messages the page (the element is the
  page's). `worker-protocol.ts` holds the messages and the support check and
  imports no Pixi, because the page loads it eagerly.
- Whatever `impact()`/`play()` are handed crosses by structured clone: plain
  rects and numbers, never a function or a DOM object.
- **Fallback:** `workerLayerSupported()` needs a Worker, OffscreenCanvas and
  `transferControlToOffscreen`. Any failure to START rejects, and `loadLayer`
  (use-spell-impacts.ts) builds the layer on the page exactly as before: the
  worker saying `fail` (an older Safari: no WebGL on an OffscreenCanvas, or no
  rAF in a worker), a script error, no `ready` within 10 s, a canvas that
  cannot be handed over. After a good start a crash only logs; the effects
  stop and the game plays on. **Phones default to the page** (`isTouch()`, 2026-10-17: black frames on a real phone, the worker having only ever been checked in an emulated one); `?vfx=worker` / `we_vfx_worker` = "1" puts one back. **Kill switch:** `?vfx=page`, or localStorage
  `we_vfx_page` = "1".
- `vite.config.ts` `worker: { format: "es" }`: Pixi loads its renderer as a
  separate chunk, and only ES worker output can split.
- **Pixel-identical, proven:** the deterministic effects lab (fake clock,
  seeded random; every element look, ice, every signature; 3634 frames) hashed
  straight off the framebuffer with `gl.readPixels` matches page vs worker
  byte for byte. Read back through a 2D canvas (`drawImage` + `getImageData`)
  the two differ by 1 on faint pixels: un-premultiply rounding, not rendering.
- Measured on a 7x7 four-way battle: at 4x the main thread went 70-72% -> 56%
  busy and its JS time fell by a third (long-task time per step only ~8%
  less); at 1x the main thread is as idle while the worker draws as with the
  effects switched off (15.0% busy vs 15.4%; 20.6% before).
  `vfx-worker.test.ts` drives the page's side against a fake worker and pins
  the wiring.

### Black frames in battle — what was found (owner, 2026-10-15 and 2026-12-24)

Recorded frame by frame on a phone-sized window at 4x CPU slowdown. **Never
confirmed on a real phone**: the first cause was seen in the recording, the
second is reasoned from it.

- **The spell flash and the summon announcement cut to black.** Their first
  frame took longer to build than their 180 ms fade, so the board froze 0.4 s
  and then went to its darkest in ONE frame, round an empty hole where the art
  was still decoding. Now `use-flash-ready.ts` mounts them paused at opacity
  0.01 (at 0 the browser does not draw them, so nothing is warmed up), waits for
  the art (200 ms at most) and two frames, then runs. The wait comes out of the
  flash's own length, so it is never cut off. The dimming went from 82-94%
  black to 50-70%, and the bursts lost their `filter: blur`. After: the same
  flash fades over about six frames with its art in place.
- **The effects canvas left and rejoined the page on every hit** (4 times in 14
  s), a full-screen surface each time. On the page's path (phones) the WebGL
  canvas is now never on screen: a plain 2D canvas that is always there gets a
  copy of each finished frame (`present` in `impact-layer.ts`). The desktop
  worker path still hides and shows its own.
- **Do not** put a full-screen `filter: blur` or a near-black scrim back on
  something that appears mid-battle, and do not toggle a full-screen layer.

What the worker does NOT change: every main frame the page still makes (a
board step, a card sliding) re-styles each running CSS animation, so the rule
above stands.

### Epic Specials and rare Talents have their own animation (owner, 2026-12-24)

Owner: "create animations for each card's special attack ... the epic cards and
the rare cards that have talents." 123 epic Specials and 28 rare Talents, next to
the legendaries' and mythics' signatures. Visuals only.

- One file per element, `ui/vfx/signatures/<element>/epics.ts`: an object keyed
  by card id, spread into `SIGNATURES` in `signatures/index.ts`. The key is what
  turns it on. **A new epic, or a new rare with a Talent, needs an entry**, or
  `mythic-signature.test.ts` fails.
- They are drawn with `signatures/kit.ts`. `epic(move)` and `talent(move)` set
  the size and how long the game waits (0.9 s, 0.75 s), a step below a
  legendary's. The move gets a `Painter`: where the card stood (`me`) and ended
  (`end`), who it reached (`foes`, each with its square `r`, how hard it was hit `k`, `dead` and `to`, the
  square it was shoved to), who it helped (`aided`), what it raised (`spawned`),
  and shapes to draw with. Lengths are in squares (`p.s`), never pixels.
- **Anything that can hit somebody needs a `deliver`.** Without one the layer
  throws the element's plain shot first. `signature-draw.test.ts` checks it.
- **Never assume "up".** Aim along `p.ahead`: the AI casts down the screen.
- Light, not a cartoon (owner, on Sylvane: "like a kids game"): thin tapering
  ribbons, glow and a soft shadow, not an outline of the creature. Drawing is
  additive, so overlapping white cores blow out to a blob; use a deeper tone.
  `dark: true` draws solid (BORE's stone, smoke, shadow).
- GALE is air: thin streams, feathers and grit, no splash rings. It must not
  read as water.
- **Powder Keg (Scallywag) is drawn at Scallywag only.** The squares it trapped
  are a secret; the effect must never point at them. The same goes for any later
  move that sets a trap.
- `spell-fx.ts` decides who was "aided", "raised" or moved by comparing the board
  before and after. A move that helps in a new way (a new status, a new kind of
  buff) may need a line in `aidedBy` or `pressed`, or it plays to nobody.
- Tests: `cast-signature.ts` really casts every card's move on three boards
  (crowded, open, a kill) from both seats, and `signature-draw.test.ts` draws it
  and checks it ends in time.
- Cost, measured 2026-12-25 against the build before them: the effects chunk grew
  by about 48 kB gzipped (it loads once a match starts, not with the title). On
  `tools/bench.mjs` (3 reps) the battle scenes went 47.2 -> 44.8, 52.4 -> 55.4 and
  51.8 -> 55.4 fps, which is noise. Firing 41 of the moves one after another at 4x
  slowdown: 45.6 / 37.2 fps before, 49.1 / 39.3 after. Not checked on a real phone.

## The bundle — what is in it, and what is NOT in the first chunk

Read the composition off the build's own sourcemap rather than guessing (
`vite build --sourcemap`, then attribute each generated byte to its source).
The single 390 KB gz chunk every visitor used to download was:

| | |
| --- | --- |
| `src/data/*` | 380 KB raw — the card and campaign tables |
| `src/engine/*` | 239 KB — combat, phases, rules, ai |
| `src/ui/*` | 221 KB |
| `@supabase/*` | 204 KB — auth + realtime SDK |
| `react*` | 192 KB |

`deferred()` at the top of App.tsx (the render sites are unchanged) puts each
reachable-by-tapping screen in its own chunk: shop,
gallery, rules, campaign map/prep/collection, draft, profile, account, tower,
chat, builder. **The builder needed its own wrapper** — it renders ALWAYS and
hides itself on `open={false}`, so a plain lazy would fetch it on the first
frame exactly like a static import.

**Not `React.lazy` any more** (2026-09-26, "a black screen for about a second"
on every tab). A lazy component suspends on its first mount even when its module
is already in the page, and React holds a suspended boundary on its fallback for
its 300 ms reveal throttle, so the first open of each tab was ~300 ms of blank
on desktop even after the warm. `deferred` now remembers the module once `load`
resolves (the warm or an open), and a mount that finds it draws it in the tap's
own frame. One not yet loaded draws nothing until it lands (no throttle), and a
failed load is thrown in render for `ScreenBoundary`. The warm runs in declaration
order, so StoryMap, VoidTower and Shop are declared first. Measured on the
production build: first opens 25-37 ms (next frame) vs ~318 ms live before.

Supabase is fetched at the tap that hosts or joins a room, and from the auth
effect **only when a session exists** — supabase-js keeps it in localStorage as
`sb-<project>-auth-token`, so a signed-out visitor never downloads the SDK.
`onlineConfigured` lives in `net/net-config.ts` (two env reads, no SDK) so the
Arena can disable Online immediately. **First load: 390 -> 311 KB gz, and it is
the only request.**

What is still in the entry chunk is there for a reason: `data/cards` is read by
the engine and by every screen, and the engine runs the match App itself
drives. Splitting either means restructuring App, not moving an import.

Verify bundle changes against `vite preview` (the production build), never the
dev server, which serves modules unbundled and tells you nothing about chunks.

## Speed — the bench, the budgets, the first load (2026-12-23)

`tools/bench.mjs` plays the same fixed mid-match boards in two production builds,
on a 412x915 screen with the CPU slowed 4x, and prints fps, p95 frame, worst
frame, main-thread and GPU share. The header says how to run it. Use it before
and after anything that draws on the board; run nothing else meanwhile.

Budgets, at that 4x slowdown: idle boards 59+ fps, a fight in play 53+ fps,
p95 under 17 ms. One run, before the Forged Edge look (da648fee) -> after it and
the battlefields (24ca1692 + this change):

| scene | fps | worst frame, ms |
| --- | --- | --- |
| 4x4 in play | 53.1 -> 55.5 | 234 -> 184 |
| 5x5 in play | 57.1 -> 58.7 | 67 -> 33 |
| Domination in play | 58.7 -> 58.9 | 33 -> 34 |

Home and the idle boards sit at 59.5-59.9 in both. The one long frame left is in
4x4 play and is not fixed; a trace put the hitches in React layout effects and
`getBoundingClientRect` (`squareRect`), not in the painting.

**First load, new player** (1.6 Mbps, 150 ms latency, 4x CPU): title picture
9.4 -> about 6.9 s, download 1,644 -> 985 KB, Play still ready at about 3.8 s.
- `warmSoon` waits for the pictures on screen (capped at 10 s) before fetching
  the other screens. Its fixed 1.5 s delay had put twenty chunks ahead of the title.
- Home is not mounted behind the first-run title. It was fetching a 589 KB region
  map nobody could see.
- The name in type holds the picture's place (`.first-run-art`), so the splash
  hands over to a title and Play never moves.
- **Tried and dropped:** `<link rel="preload">` for the title. It landed at 5.3 s,
  but took bandwidth from the bundle and Play was ready at 5.0 s instead of 3.7.

## Card Gallery — the screen that shows what the other grids hide

`src/ui/CardGallery.tsx`. Every def in the game in one grid: **366 plates** —
339 CARDS (19 of them Void Tower bosses) + 27 TOKENS.

THE REASON IT EXISTS: the two card grids that already existed both filter, and
between them **46 finished paintings had nowhere to be looked at**. The deck
builder shows what you can draft; `StoryCollection` opens with
`CARDS.filter((d) => !d.boss)` and neither has ever touched the `TOKENS` array.
A player could only see a boss or a token by meeting one mid-match.

- **Reuses `CardView` in browse mode for the detail panel** rather than drawing
  a second one — that mode already renders Special, passives, keyword rules and
  lore from a bare `CardDef` with no `GameState` (its zones 3 / 3b / 2c). Two
  card panels is exactly how the pair this codebase used to have drifted apart.
- **Tokens need no special-casing.** Measured, not assumed: all 27 carry cost,
  rarity, cardClass, keywords, lore and every stat; 22 carry `tribe`; only 1
  has a `special`. So the same panel renders them.
- **No missing art, and it is test-enforced** — `art.test.ts` already covers
  `CARDS` *and* `TOKENS`. An audit across all 366 found 0 missing (and 18 orphan
  .webp files nothing points at). This grid is the only place all 366 render at
  once, so a hole here would be very visible.
- **`SPAWNED_BY` is derived, not authored**: a deep string scan of every def for
  a token id, because there are at least five fields that can spawn one
  (`summonSpawn`, `special.params.spawnToken`, `transformOnDefeat.into`,
  `reviveAs`, `onHitSpawn.token`) and a hand-written field list goes stale.
- **Tapping a tile opens the PAINTING, full screen** (`.gal-lightbox`), not a
  panel about the painting — the abilities are one more tap from there. Every
  other place this app draws a card uses `object-fit: cover` and crops it,
  including `CardView`'s own `.cd-art` (a 122x150 box); this is the one place
  the whole image is on screen. Arrow keys, swipe, and full-height tap columns
  page it; Escape steps back one layer (rules → painting → grid) rather than
  dumping you out and losing the filter.
- **A `contain` image in a `place-items: center` grid needs a DEFINITE track.**
  With `auto` rows the grid area sizes to its content, so the plate's own
  `max-height: 100%` resolved against a track the plate had already stretched:
  a 750x1000 card rendered at 750x1000 in a 720px viewport and hung off the
  bottom of the screen. Fixed with `grid-template-rows: minmax(0, 1fr)` plus
  viewport-unit maxes (`100dvh`, so a phone's retracting URL bar cannot crop
  it). Caught by measuring the DOM in a browser, not by reading the CSS.
- Perf for 366 tiles is `loading="lazy"` + `decoding="async"`, nothing more.
- Routed like `RulesBook`: a top-level boolean in App.tsx, mounted beside it,
  and added to the `!rulesOpen` guard that hides `BottomNav`. Opened from a
  third Home tile (`.home-tile.gal`). It never reads or writes the save.
- `.gal-grid` overrides `.db-grid`'s `max-height: 60vh` — that cap is a
  deck-builder PANEL rule and would box a full-screen gallery.

`src/engine/__tests__/card-gallery.test.ts` pins the ABSENCE of a filter (the
set is the whole set, bosses and tokens are non-empty, no duplicate ids) —
rendering is not tested because this repo has **no DOM test environment**
(`vite.config.ts`: `environment: "node"`) and no component tests at all.

## The UI after the mobile redesign

Eight landings took the phone match screen from a square board with 58x60 tiles
to a portrait board with 71x90 ones. If you are about to change layout, these
are the contracts that make it work — breaking one is easy and silent.

**Design tokens live in the ONE `:root` at the top of `styles.css`.** Type scale
`--fs-1..8` (10-34px), spacing `--sp-1..9`, radii, elevations. Do not paste a
second `:root` above it: for any duplicated name the LATER declaration wins, so
the new block loses and looks like it did nothing.

**The 10px floor.** No TEXT below 10px, anywhere. Glyph-only marks (status pips,
the auto letter) may sit at 9px because they are read as shapes. If something
will not fit at 10px it is DROPPED and rehoused, never shrunk — that rule is
what let four separate shrink mechanisms be deleted from the tile.

**The z-ladder is two bands, and the split is the point.** Band one (`--z-queue`
25 ... `--z-sheet` 62) is in-match chrome at its historical values — named, not
renumbered. Band two is full-screen surfaces: **overlay 300 < nav 350 < toast
400 < modal 500**. That ordering has been shipped wrong three times (nav at 60,
then 66, then 71 squeezed between 70 and 72). Raw `z-index` is legal ONLY as a
sort order inside a component that is already a stacking context — `.board` is
z-1 and owns the whole 0-11 ladder of slots, walls, tokens and damage floats,
whose ORDER carries meaning. `styles.test.ts` fails on any raw z-index >= 100.

**Every surface shown while the nav is up must pay for it in layout.** The nav
is deliberately above them, so clearance is `padding-bottom`/`margin-bottom`,
never a z-index argument. Missing it makes a button's centre untappable while
its corner still works — which reads as your thumb, not a bug.

**The board is no longer square.** `--board-size` is the WIDTH; `--board-h`
defaults to it and the compact tier overrides it to make the tile portrait.
`--hud-budget` is the single number for everything outside the board — lower it
and the board grows. Frame and seam are px, not %: a seam needs the same few
pixels at every size.

**`data-el` drives element colour.** Eight `[data-el="..."]` rules set
`--el-rim`, `--el` and the stripe pair. Do NOT re-add inline `style={{"--el":...}}`
— inline beats `[data-el]`, so a surviving one makes the whole block inert.
Alias `--el` INSIDE each rule, not once in `:root`: a custom property is
substituted at computed-value time on the element that DECLARES it, so a
`:root` alias freezes to the root value and every element goes gold.

**`CardView` is one component with a discriminated-union `mode` prop.** Both
modes reduce to a view-model BEFORE rendering, so no zone touches `game` — half
the engine calls it makes (effectiveDmg, cardMods, effectiveMaxHp) walk the
board and are unsafe in browse, where there is no GameState at all. Keep the
union; optional fields would let `props.game!` compile and crash five screens.
Pure def-to-text lives in `card-text.tsx` and is covered by a whole-pool test.

**A card next to the action ring opens on its SECOND tap** (owner, 2026-09-26).
The ring's chips are small (52x26) and sit on the squares around the acting
card, and `.wheel` itself is `pointer-events: none`, so a tap that just missed a
chip opened the card underneath. While the ring is up, `inspectTapped`
(App.tsx) only LINES UP a card within one square of the acting card, including
the acting card itself. The card is outlined via `selectedId`, and "Tap X again
to open it" is echoed into the phone's `.bp-hint`. A second tap opens it. A card
farther away opens on one tap, and a target pick never goes through it. The rule
is `underWheel` / `wheelTap` in ActionWheel.tsx; `linedUp` resets on a new acting
card, a verb armed or cancelled, or the ring going down.

**`HomeScreen.tsx` answers three questions in order** — where was I, what is on
right now, where do I prepare — ordered by what DECAYS. Home used to *be* the
collection, which was the right reaction to the landing card before it: a title
and two shortcuts, a menu pretending to be a destination. The rule that keeps
this from becoming that card again is that **every line is live state and every
tile carries a number that changed since you last looked**. The collection is
one tap down, from a tile, which is where the redesign puts it — building and
browsing happen BETWEEN fights and neither earns a permanent tab against four.

Two things to know before editing it. **The middle band has no event system
behind it.** The redesign proposes one (timed modifiers, "Double BORE essence
for 2d 04h") and says itself that it is a proposal; hardcoding that copy would
have put a pulsing LIVE dot next to content that never changes and never
expires. `buildLive()` reads real state instead — a Gauntlet run mid-flight, a
region at full Blight, shards that will buy a pack, essence that will buy a
card — ordered most-urgent-first, and the head of the list becomes the feature
card so the promotion cannot disagree with the ordering. Nothing true ⇒ the
band and its spacer both disappear, because a hole *between* content reads as a
failed load where a screen that simply ends reads as done.

**A number on a tile has to be about the place the tile opens.** The Collection
tile counts what is MISSING, not what is conjurable, because you conjure in the
Shop; the two rows that do send you to the Shop pass `openTab` so "Open" lands
on Packs and "Conjure" lands on the Crafter. Same reason the collected count is
`PLACED_CARDS ∩ collection` rather than `collection.length` — the collection
screen is one tap away and two screens disagreeing about how much you own reads
as a bug in both.

## The phone's back button — `ui/back-stack.ts`

Android's back gesture used to close the installed app from anywhere: every
screen here is state, and the browser only ever held one history entry. Now
every open layer owns an entry and every tab change records one, so back closes
whatever is on top, then retraces tabs, and leaves the app only from the screen
it opened on.

- **Anything drawn over something else registers itself** with
  `useBackLayer(isOpen, close)` (`ui/use-back-layer.ts`). App.tsx lists its own
  (sheets, full-screen tools, Story's sub-screens, the in-match overlays) in one
  block above its JSX; a component with a detail view of its own registers inside
  the component (DeckBuilder, CardGallery, StoryCollection, Shop, VoidTower). An
  overlay that skips this still works — back just closes whatever sat under it.
- **`isOpen` must be the same condition that draws it.** A layer registered while
  nothing shows eats a press that visibly does nothing.
- **Sticky layers keep the press**: a match (back opens the match menu, and does
  nothing once the result screen is up) and a draft (its exit discards a paid-for
  run). Surrender is never one back press away.
- A layer that closes itself rewinds its own entry, and anything recorded during
  that rewind waits for it to land — `history.back()` is asynchronous, and a tab
  switch in the same tap would otherwise be the entry that got rewound. Entries
  whose layer closed underneath another are skipped by back automatically.
- Tabs are recorded in a LAYOUT effect, so a child opening a layer in the same
  commit (Tower opening straight onto a just-tamed boss) stamps the right tab.
- The logic has no React in it and is tested against a fake history whose
  `back()` lands in a later task (`back-stack.test.ts`). Verified in the browser:
  tab back, overlay back, ✕-close without a wasted press, and back mid-match
  opening and closing the menu without leaving the match.

## One builder, one pool — what you build with is what you battle with

Two screens asked the player to build a squad: Home's collection screen and the
Arena's "Build a squad". Same component (`DeckBuilder.tsx`) mounted twice, but
with different props, which made them two different games — the Arena's was
bounded by the collection, Home's offered **every card in the set**. A squad
built at the entrance could therefore hold cards the player had never earned,
and nothing said so until the start button refused the fight. Unified in
October 2026 (owner, 2026-10-22: "the squad builder of the home page and the
other builder in the arena need to become one so that the player is not
confused").

They were never merged into a third screen. What was unified is the **pool and
the rules**:

- **`DeckBuilder` takes `owned`** (a plain id list) next to the existing
  `story.owned`. `ownedList = story?.owned ?? props.owned`, and when either is
  present the pool, the deck-code import and the squad library are all filtered
  through it. App passes `owned={story.collection}` at the Home entrance, so
  neither mount can offer a card the player does not have.
- **Your seat fields your squads; the premades are the opposition's.** The
  refusal lives in one pure function, `seatRefusal` in `data/squads.ts` — a
  premade is not yours whatever your collection covers, a squad with unearned
  cards names them ("3 cards in this squad are not yours — Emberwing, …"), an
  empty seat asks for a squad — and `startGate` calls it **before** the size
  check, so the reason you cannot start is the real one.
- **A draft and an event are exempt, by premise.** A draft deals you cards you
  do not own; that is the mode. An event brings its own deck. `exempt` carries
  both, and `twoPlayer` / online / story seats are not asked at all (one device,
  one collection; the other side of an online match is a person).
- **`DeckPickerSheet` grew `mine` and `unfieldable`.** `mine` drops the PREMADE
  fold entirely and says "Built from the cards you own." `unfieldable` is a
  Map id→reason built in App from `squadUsableIn`: those rows still appear,
  `disabled`, with the missing cards named in the note (`.dp-row.blocked`).
  Shown, marked, refused — deleting somebody's team to enforce a new rule is
  worse than explaining it.
- **A saved premade pick migrates.** `ArenaPrefs.deck` from before this change
  can hold one; an effect moves P1 onto the first fieldable custom squad. Only
  when there IS one — with no squad at all, the refusal is the honest state and
  "Build a new squad" sits one tap from it.

### A drafted team can be kept (owner, 2026-12-24)

"Save squad" on the draft's run panel (playing or over, because closing the run
throws the lineup away) and in the builder's Library, both through `saveDraft`
in `squads.ts`. It keeps the LINEUP, never the cards: the squad is listed, marked
and refused like any other holding cards the player has not earned. The builder
greys those tiles (`.db-tile.unowned`) and says how many to swap, and a save in
Story hands the campaign only the owned ones. "Already saved" is read off the
cards (`savedDraft`), so a rename does not offer it again.

### The counter stopped being a wall and became a guide

The builder used to hold the player at whichever format was toggled: exactly 18
or exactly 30, nothing in between saveable. But one squad is fielded in three
places that measure it differently — 18 on a 4x4, 30 on a 5x5, and whatever a
campaign node caps its fight at. So the ceiling is now the largest
(`BUILD_CEILING` = 30, or the node's cap when standing on one) and the formats
are **marks on the way there**, not gates.

`sizeGuide(count, { nodeCap?, node? })` in `custom-decks.ts` is the whole of the
counter, pure and tested (`deck-size-guide.test.ts`), so the surfaces that show
a count cannot drift into three different answers:

- **marks** — the node's cap first when there is one (it is the fight in front
  of you), then `4×4 · 18` and `5×5 · 30`, and only those that fit under the
  ceiling. `met` is EXACT for a format (28 has not "met" 18 — it has overshot
  it) and at-or-under for a node cap.
- **note** — one sentence: "Pick your first card", "6 more for a 5×5 squad — 6
  over a 4×4 one", "Ready for 4×4 — add 12 more for a 5×5 squad", "4 more will
  fit this fight", "2 over the 30-card ceiling — take 2 out".
- **over** — the only thing that blocks a save now. `validateDeck`'s exact-size
  check is gone from the builder; a squad saves at any size that fits, and the
  marks are what tell you what it is ready for.

Rendered in `.db-counter` (cells take `on / target / cap / met / over`) with
`.db-guide` under it. On a story node the cap moved OFF the format line and
onto the counter, where the count it constrains already is.

**Two deliberate non-changes.** The exact-size rule still stands in the SCORED
modes — Gauntlet, Streak and Draft refuse a squad that is not exactly the
format's size (`myDeckCheck`), which is what the 18/30 marks are guidance
toward; casual and story take what you bring. And `customDecksFor` still drops
only squads sized *exactly* for the other format, so an in-between squad (24,
say) lists in both lobbies rather than vanishing from each.

### The loaner seat — a new player can reach the Arena (owner, 2026-12-10)

A tester playing as a new player could not start any Arena fight: a fresh save
owns six cards after its free pack, a 4x4 squad is eighteen, the P1 seat
defaulted to a premade, and `seatRefusal` refused it ("That is a premade —
field a squad of your own"). The owner picked a LOANER over the other two
options (field a short squad of your own cards; grant enough cards for 18).

- **`loanerOffered`** (`data/squads.ts`, pure, tested in `squads.test.ts`): true
  only in a casual fight (Quick match / casual Domination — not Streak,
  Gauntlet, Draft, events, online or hot-seat) and only while the player has NO
  squad that is both fieldable (every card owned) and legal for the board. The
  first legal squad of their own ends the loan.
- **`seatRefusal(..., loaner)`** lifts the premade refusal and nothing else; a
  squad of your own with unowned cards is still refused.
- **It pays nothing.** `startArenaMatch` freezes `loanerMatch.current`; the
  arena settle effect returns after `reportSkillMatch` (the dial still learns),
  so no shards, run, ladder or achievements, and the daily-goals effect skips
  it too. The result screen's shard line reads the balance diff, so it shows 0
  without a special case.
- **Surfaces:** the deck sheet gets `loaners` (a "LOANERS · pay nothing" list,
  with a subhead that says why), and the Start button carries a note.

## Play-test fixes (2026-12-10) — where each one lives

From a written new-player play-test. Each is small; the reason is in a comment
at the site.

- **Touch drag-to-place** (`Hand.tsx` `startTouchDrag`): HTML5 `draggable`
  never fires from a finger. Pointer events (touch/pen only; a mouse keeps
  HTML5) arm the same `onDragStartCard`, float a clone (`.hcard-ghost`, named
  layer `--z-toast`), and drop through App's `onSlotDrop`. Props are read
  through a ref because the drop handler reads the drag armed a render later.
  `.hcard.summonable` is `touch-action: none` so the browser cannot cancel it.
- **No text selection in a match**: `.wrap:not(.pre-match)` is
  `user-select: none`.
- **Hand fan**: `--fan-m` was capped at -14px, so even two cards overlapped on
  a phone; it now spreads to a 3px gap and only overlaps when it must.
- **"Move: used" before turn 1**: the engine locks movement during the free
  opening deployment by setting `movedThisTurn`; the ⋯ readout says "Move: from
  round 1" while `game.opening` is set.
- **Story "Your squad here"** (home branch) drew `locals` only — the region's
  element — while its note says every card fights. It draws the collection.
- **Pack reveal**: one tap per card (a tap on a face-up card sends it away AND
  turns the next, via `autoTurn`); the tally prints each card's rarity and a
  "1 Legend · 1 Epic · 3 Rare" line.
- **Level-up over a face-down pack**: the Shop reports `packBusy` from an
  effect, one render after the save holds the pack, and the quiet level toast
  fired in that gap. The toast now renders only when `!packBusy`.
- **Achievement toast** stays 12s (was 5s).
- **How to Play**: a five-line Quick start on top, the full reference folded in
  a `<details>`; the speed-queue line no longer says "right-hand rail" to a
  phone.

## Play-test fixes, second round (2026-12-12)

- **Dragging cards.** `ui/board-drag.ts` handles the gesture and
  `ui/drag-intent.ts` decides what a drop does (it is pure and tested). In
  prep, drag a board card to move it. In battle, drag the acting card onto a
  target for a basic attack, with every hit on that target. The hand uses the
  same pointer route for mouse as well as touch, because HTML5 `draggable` was
  the route a tester still found broken. Lifting a card arms what a tap would,
  so the tutorial's beats advance mid-drag and its hole opens on the drop
  square. `.board .token.mine` has `touch-action: none`.
- **Auto.** The ⋯ menu's Manual / Basic / Full is three buttons, not a
  `<select>`. On a phone, the tap that picked an option carried through to
  Surrender. The choice is held for the match (`matchAuto`) and sent with
  every later SUMMON, ahead of a card's remembered default. It resets at the
  next mulligan or when the match is left.
- **Quick match header.** It reads `QUICK_LOANER_BLURB` on a loaner and
  `QUICK_EVENT_BLURB` for a seated event or boss (`arena-nav.ts`). The plain
  line promises shards for a premade win, which is false in both cases.
- **Tower.** `.vt-screen` is `min(720px, 100%)`, not `100vw`. The overlay
  scrolls, and `100vw` counts its scrollbar.
- **Achievement toast.** It goes when the player taps a different bottom-nav
  tab.
- **Not reproduced: "the match report listed my ThunderCat on the opponent's
  side."** 144 simulated matches with ThunderCat decks put every report row
  on its owner's side. A row's owner is fixed when the row is created, and
  twelve premades carry ThunderCat, so the opponent likely had one. If it
  comes back, ask for the replay (`data/match-history.ts`).

## Plain words on the match screen (2026-12-12)

Owner: keep the game simple to read and let it explain itself through play,
without flooding the screen. What changed, and where:

- **The Pass button says what the press does** (`passLabel`, App.tsx). It
  reads "Pass", or "Pass → Battle" when every other seat has already passed,
  or "Pass → Round 1" in the free opening deployment. It used to say "Pass
  Priority" next to two dots that filled as sides passed: jargon plus a code
  to learn. The dots and their CSS are gone, and every hint now says
  "**Pass**". The tutorials already said "Tap Pass", so their copy still
  fits.
- **Ribbon**: "PRIORITY ● YOU/OPP" became "● YOUR TURN / THEIR TURN". The
  battle line "Resolving the Speed Queue…" became "Battle — fastest cards act
  first…".
- **The turn cue (`turn-cue.ts`)**:
  - Once the free opening card is placed, it says "All set · Pass to start
    round 1". Movement is locked until round 1, and the old "move a card, or
    Pass" pointed at a tap that did nothing.
  - A board card picked up to move shows "Move X: tap a glowing square". The
    hand's "tap a glowing card" used to stay up, while on a phone the hint
    naming the move is hidden.
- **The phone turn-order strip shows names**: "7 ● Widowbite". It used to
  show only "7 ●", with no clue which card, or that it was the order.
- **Shop**: the Open button sits under the pack. The element lean, pull
  odds, foil rate and duplicate refund are folded into one "Odds, element
  lean & refunds" disclosure (`.pack-more`).
- **Fields** read "heal 1 HP each round", not "REGEN 1". `describeFieldBuff`
  moved to `ui/field-text.ts` so the tips can quote it.
- **First-time tips**: see docs/claude/tutorial.md, `ui/moments.ts`.

## Second simplification pass (2026-12-12)

- **Story map**:
  - "Your squad here" is gone. The strip was the old packing step, but
    `squadLimitFor` always returns null now (every card fights everywhere),
    so it was only a partial copy of the Collection. Owner: "obsolete". Its
    component (`StorySquad.tsx`) and CSS are deleted. `StoryMap`'s `onSave`
    is now optional and unused.
  - With nothing picked, the panel shows the next fight: the first open,
    uncleared node, with gates last. It used to open on "Pick a node".
  - The header reads "LEAF · Lushfield" and "0/16 fights won · 3/45 cards
    found · squad of up to 6". It used to say "4×4 · 5×5 set pieces /
    nodes / squad cap".
  - The fight panel's recruit and foil paragraphs are now one line: "Win
    these cards: every square of their red home row you take is a chance at
    one." The odds and foils are folded under it (`.np-more`).
  - `.np-fightbar` pads by `--guide-clear`. The minimised guide pill used to
    cover the Fight button.
- **Story win line**: "You took 2 squares of their home row: 2 chances to
  recruit a card." It used to read "padlocked 2 slots — 2 recruit rolls,
  each also a 1-in-100 foil roll". A foil that lands still gets its own line.
- **⋯ menu**:
  - "Clear" is gone; the ✕ beside Pass does the same thing.
  - Under Manual / Basic / Full, one line says what the picked mode does
    (`AUTO_NOTE`). On desktop it shows as the buttons' title.
- **Card panel**:
  - "What makes it different" is now "Passive ability" or "Passive
    abilities" (owner's wording).
  - The auto mode is "Basic", not "Auto", the same name as the ⋯ menu.
  - DAWN and DUSK read "Rivals with DUSK/DAWN", not "Strong vs DAWN · Weak
    vs DAWN".
- **Battle log** (`ui/log-words.ts`), display only:
  - "(you)" and "(enemy)", "You pass.", "Gold you +6, enemy +4 · Magic +2"
    for a two-seat match with a known viewer.
  - Hot seat and four-seat matches keep the seat names.
  - The "me" highlight now follows the viewer's seat, not a hard-coded P1.

## The ward over the enemy summon row (owner, 2026-12-13)

Owner: "The spells the can't target the home row are confusing is this rule
needed if so we should let it be known by showing protection over the enemy
home row". Owner chose to keep the rule (`canSpellHitEnemy` / `canAoeRow` /
`canPlaceWallRow` in rules.ts, unchanged) and make it visible.

- `App.tsx` `wardRow`: the enemy home row while a selected spell CANNOT reach
  it, two-seat prep only. Single-target enemy spells and walls always; row AoEs
  only when no legal aim would hit that row (so a "tworows" sweep, which may
  reach it since 2026-10-14, shows no ward). `area: "board"` spells: none.
- `Board.tsx` draws `.wardframe` + `.wardmark` ("Summon row · spells can't
  target here") inside that `.brow`. `pointer-events: none` — a tap on a
  warded card does what it did before.
- The shimmer is an OPACITY pulse on `::before`: a sliding background
  repainted the row every frame and `styles.test`'s repaint ratchet failed it.
  Specials are not spells and never ward (Mortar's blast reaches that row).

## The builder's squad is photos now (owner, 2026-12-16)

Owner: "show a square photo of each card in the deck like the story mode
when the filters are untoggled show the cost spread of the squad being built".

- Squad tab / desktop rail: `.db-tiles` grid of `.db-tile` wrappers, each
  holding Story's own `.sp-tile` squared (`aspect-ratio: 1`) — rarity rim,
  cost badge, name — plus a corner `.db-tile-x`. Photo opens the card, ✕ drops
  it. The wrapper keeps the `fresh` flash and the top-end `heavy` badge the old
  `.dbl-row` text list carried; those row styles are deleted.
- Cards tab: with Filters folded and a squad started, `.db-spread` shows
  "Squad costs" + `CostCurve` where the filter box would be. It is the only
  curve a landscape phone sees (the rail's `.dbs-mini` is hidden there).

## Home's squad builder is the Arena's (owner, 2026-12-16)

"The home tab limits you to the story cap." Home's Squads tile, the first-run
guide's squad step and Home's Collection screen opened the CAMPAIGN builder
(`navDo({ t: "builder" })`), which caps a squad at the current region's
travelling limit (`storyBuilderCap`). They now open the Arena builder
(`setBuilderOpen(true)`), with no story cap. Story's own screens (its
Collection and StoryPrep's Edit) still use the capped builder, which is right
there.

## The Forged Edge — the look of the whole UI (owner, 2026-12-21)

Owner: "update the whole game ui to be more sharp and eye catching". One
visual direction, set in tokens at the top of `styles.css`, so a new screen
gets it by using them. What was wrong before: navy film panels with navy
outlines, gold sitting in fog, thin serif titles, fully round pills next to
square cards, and body text too close to the background to read.

- **Panels are solid and lit from above.** `--plate` fill, `--lip` (a 1px top
  highlight), `--edge` or an element/gold hairline. No translucent washes over
  a dark page: they only make it muddier.
- **Gold is struck metal, not a glow.** `--gold-plate` + `--gold-foot` (a hard
  dark foot) + a `:active` that sinks onto it. It is the thing to PRESS, so keep
  it to about one per screen (`.lockin`, Home's Play, the current nav tab, the
  Arena's first icon). Every secondary action is an outline.
- **One signature shape: the cut corner.** Top-left and bottom-right sliced at
  45 degrees with `corner-shape: bevel`. The list of surfaces that wear it is
  ONE block at the very end of `styles.css` ("THE CUT CORNER"): add a surface
  there, never at its own rule. `corner-shape` bends the border, shadow, outline
  and clip together, so it needs no `clip-path` (which cuts the border off).
  Browsers without it (Safari, Firefox today) get a small round corner from
  `--cut`, set by the `@supports` block. It does NOT inherit: a layer with
  `border-radius: inherit` also needs `corner-shape: inherit`.
  Not cut, on purpose: board squares, tokens, card faces, avatars, dots.
- **Radii are three tokens**: `--r-chip` 4, `--r-panel` 5, `--r-sheet` 6. No
  999px pills.
- **Selected = a solid dark-gold fill with a lit 2px underline** (`.seg .on`,
  `.shop-tab.on`, `.db-size .act`), so tabs do not compete with the gold button.
- **Section heads** (`.home-lbl`, `.ach-sec-head`, `.trn-group`) share one rule:
  gold Cinzel with a slanted blade in front.
- **Art at full strength.** The Continue card, the Arena rows (`FACE` in
  `ArenaScreens.tsx`: one existing card thumb per mode, no new files) and the
  squad seats show the painting and fade it only under the text.
- **Digits are lining.** Alegreya Sans defaults to old-style figures, which made
  "181" and "640" bob up and down. `body` sets `lining-nums`; a rule that wants
  `tabular-nums` must write `lining-nums tabular-nums`, or it drops the first.
- **The phone nav is a full-width solid bar** (under 620px wide), the floating
  plate above that. Its height still fits the 74px that screens reserve.
- **The hand while you cannot afford it** is veiled at .34, not .5: the gold and
  red cost rings and the green "playable" glow carry the signal, and the card
  stays readable. The match column's fixed row heights (ribbon 35, queue 26, log
  24, hand 90) are unchanged and the board sits where it did; the action bar is
  8px shorter, so the hand sits 8px lower.
- **New motion is opacity/transform only** (the glint on Play, `plateGlint`) and
  is off under `prefers-reduced-motion`; `styles.test.ts` holds the line.

## The Flow Change menu waits for the summon — `ui/flow-hold.ts`, `ui/use-flow-hold.ts`

`pendingFlow` is set in the same step that summons an AQUA card, and that step
also carries its arrival hits, shoves, freezes and tokens. The menu's scrim is
nearly opaque, so opening it at once hid all of them (owner, 2026-12-22). It
now opens after `flowHoldMs`: 450ms when the card only landed, 1000ms and up
(2000 at most) when any OTHER card on the board changed, then once any flash,
announcement or effect still playing has cleared. "Did something happen" is a
diff of the two states, so a new arrival effect needs nothing added here. Until
it opens, `.flow-hold` covers the screen, clear but untappable: the reducer does
not refuse other intents while a pick is owed, so the overlay is the only guard.

## The battlefields: one scene under the grid (owner, 2026-12-22)

"Next upgrade the battlefields." Every tile used to repeat a patch of a ground
texture and the space round the board was near-black. Now:

- **`--field`** is one 3:4 picture per element (`public/field/<el>.webp`, about
  70-110KB each), and every tile shows its own slice of it: `--field-slice` on
  `.slot`, sized by `--cells`, slid by `--fx`/`--fy` from `Slot.tsx`. Those use
  the SCREEN row, so a P2 viewer does not see it upside down. Any board size
  works; nothing is keyed to 4x4. No element is the stone circle.
- **`--scene`** is the region's painting behind the whole match, on
  `.board-area::before`: `position: fixed; z-index: -1`. Do not make it a child
  or a `::before` of `.wrap`: that is a grid/flex item, and it pushed the phone
  column down 26px and broke the desktop columns.
- Both are set by `data-ground`, on `.board-area` (it used to be on `.board`).
- Fields are made by `tools/make-fields.py`: a crop of `public/maps/<el>.webp`
  with highlights compressed, detail softened, and `public/ground/<el>.webp`
  worked in as texture. `public/ground` is now only that tool's INPUT. Too
  bright or a bad crop: change `CROPS` there, not the CSS.
- Terrain painted over a scene needs a dark layer under its tint (`dom-road`,
  `dom-shrine`, `dom-well`): a faint tint alone vanished into aqua's blue.
- Home rows wear their red or blue as `--wash`. All of it is static, and the
  animated edge wisps are gone, so a match repaints less than it did.
