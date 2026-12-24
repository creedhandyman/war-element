import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
import type { ComponentProps, PointerEvent as ReactPointerEvent, ReactNode } from "react";
import type { AutoMode, CardInstance, EnchantMode, GameState, Intent, PlayerId, Pos } from "../engine";
import {
  applyIntent,
  canCastSpell,
  canFireSpecial,
  canFireTalent,
  talentAllyChoices,
  talentTargets,
  talentIsPicked,
  talentNeedsTarget,
  talentShotsStack,
  talentPickCap,
  canPlummet,
  plummetTargets,
  canMove,
  canSummon,
  cardAt,
  createInitialState,
  effectiveBasicHits,
  effectiveDmg,
  effectiveSpecialCost,
  enemyOf,
  getDef,
  getSpell,
  spellPickKind,
  homeRow,
  centreHomeSeat,
  legalMoves,
  legalWallRows,
  needsInput,
  needsP1Input,
  homeSlots,
  openHomeSlots,
  summonLandingRow,
  summonSquare,
  previewSpecialAim,
  previewSpecialArea,
  previewSpecialFarRow,
  previewSpecialWaveRow,
  previewSpecialZoneAhead,
  specialIsZone,
  specialAimable,
  specialAreaShape,
  specialIsPicked,
  specialShotsStack,
  aoeRowsHit,
  previewOnSummonArea,
  arrivalStrike,
  spellEnemyTargets,
  spellAllyTargets,
  spellCommandTargets,
  specialTargets,
  validAllyTargets,
  validTargets,
  paralyzedThisTurn,
  distributeBasicHits,
  boardCards,
  isCaptured,
  SPELLS,
  spellbookFor, summonCard,
  // The boss clock, made visible.
  bossTelegraphs, telegraphBlast,
  seatsOf, effectiveSummonCost,
} from "../engine";
import { allyShieldTargets } from "../engine/rules";
import { spellCapForBoard } from "../engine/spells";
import {
  boardOfRun, nextSeat, runComplete, runOver, runReward, runRewardOf, seatExtras, seatFoes, settleArena, startRun,
} from "../data/gauntlet";
import { dealExtras, extrasFit, tableWinPay } from "../data/dom-ladder";
import {
  afterMatch, recordLadderMatch, tierForStreak, winsToNextRung, WINS_PER_RUNG,
} from "../data/matchmaker";
import type { ChatMsg, LobbySeat, Role, Room, StateMeta } from "../net/online";
// The flag, not the module: see net-config.ts. `joinRoom` is fetched at the
// moment a room is hosted or joined, which keeps the Supabase SDK — 204 KB of
// the first-load bundle — out of the menu.
import { onlineConfigured } from "../net/net-config";
import {
  clearOnlineMatch, loadOnlineMatch, saveOnlineMatch, savedMatchLabel, type SavedOnlineMatch,
} from "../net/resume";
import { Board } from "./Board";
import { friendlyLine } from "./log-words";
import { startBoardDrag, type BoardDrag } from "./board-drag";
import { dragDropIntent } from "./drag-intent";
import { ScreenBoundary } from "./Recover";
import { SaveNotice } from "./SaveNotice";
import { rememberPlace, resilient, resumePlace, setMatchLive, warmLater } from "./stale-chunks";
import { seatedDeck } from "../data/deck-lookup";
/** SCREENS THAT SHIP IN THEIR OWN CHUNK.
 *
 *  Everything below is a whole screen you reach by tapping something — the
 *  shop, the gallery, the rules, the campaign map, the builder. None of it is
 *  needed to draw the menu or play a match, and together they were about a
 *  third of a single 390 KB bundle that every visitor downloaded before the
 *  first frame. Each one is fetched the first time it actually renders.
 *
 *  Nothing is drawn while one loads, not a spinner: these are already gated
 *  behind their own `open` state, the chunk is tens of KB off the same origin,
 *  and a flashed loading card would be on screen for less time than it takes
 *  to read.
 *
 *  NOT `React.lazy`, which suspends on a screen's first mount even when its
 *  module is already in the page. React then holds the suspended screen on its
 *  fallback for its 300 ms reveal throttle, so the first open of every tab was
 *  a blank dark screen whether it had been warmed or not. That measured 300 ms
 *  on desktop and was reported from a phone as "a black screen for about a
 *  second". So the module is remembered once it arrives (warmed or opened), a
 *  screen whose module is in the page renders in the same frame as the tap,
 *  and one still on its way appears the moment it lands.
 *
 *  The names are unchanged, so every render site below reads exactly as it did
 *  when these were plain imports.
 *
 *  The loaders are `async`, not `import(...).then(...)`: `then`'s second type
 *  parameter is the REJECTION result, and against a generic target it infers
 *  from the target instead of defaulting to never, so every call came out as a
 *  union with `(props: never)` in it and failed to type.
 *
 *  A CHUNK CAN BE GONE. Every deploy renames them, and a phone that loaded the
 *  game before one asks for last build's name and gets a 404 — which, with
 *  nothing to catch it, unmounted the whole app to the page's bare background
 *  ("selecting Collection or Draft, this screen covers it"). So the load is
 *  `resilient` (reloads onto the new build when that is safe) and the screen
 *  sits in a `ScreenBoundary` (says so, with a button, when it is not) — see
 *  stale-chunks.ts and Recover.tsx.
 *
 *  ...but that reload landed the player on Home instead of the screen they
 *  tapped ("the game restarts instead of going where you want"). So each screen
 *  is also queued for a background fetch once the menu is up (`warmLater`,
 *  started by main.tsx), which puts every chunk in the page before a deploy can
 *  rename it — and a reload that happens anyway goes back to where the player
 *  was going (`rememberPlace` / `resumePlace` below).
 *
 *  `warm: false` for the two screens that pull in the Supabase SDK (chat, via
 *  `net/online`; the account panel, via `net/account`). Loading `net/online`
 *  creates a live client, and the SDK is the 204 KB kept off the page until a
 *  player actually goes online — a background fetch for everyone would undo
 *  that. Those two still resume after a reload like the rest. */
function deferred<P extends object>(fetchScreen: () => Promise<{ default: (props: P) => ReactNode }>, warm = true) {
  /** The screen once its module is in the page, for every later mount. */
  let loaded: ((props: P) => ReactNode) | null = null;
  const load = async () => {
    const m = await fetchScreen();
    loaded = m.default;
    return m;
  };
  if (warm) warmLater(load);
  const open = resilient(load);
  function Screen(props: P) {
    // Decided at mount: a module already in the page is drawn now, in the
    // tap's own frame; otherwise nothing is drawn until it lands.
    const [got, setGot] = useState<{ view: (props: P) => ReactNode } | { error: unknown } | null>(
      () => (loaded ? { view: loaded } : null),
    );
    useEffect(() => {
      if (got) return;
      let live = true;
      open().then(
        (m) => { if (live) setGot({ view: m.default }); },
        (error: unknown) => { if (live) setGot({ error }); },
      );
      return () => { live = false; };
      // Mount only: `got` is what this effect fills in.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    // A load that failed and could not reload is the boundary's to explain.
    if (got && "error" in got) throw got.error;
    const View = got ? got.view : null;
    return View ? <View {...props} /> : null;
  }
  return (props: P) => (
    <ScreenBoundary onClose={(props as { onClose?: () => void }).onClose}>
      <Screen {...props} />
    </ScreenBoundary>
  );
}

const ChatPanel = deferred(async () => ({ default: (await import("./ChatPanel")).ChatPanel }), false);
// Warmed in this order, one at a time, so the three bottom-nav destinations go
// first: a tab tapped in the first seconds is the open likeliest to beat the
// warm. Home's Collection tile is next.
const StoryMap = deferred(async () => ({ default: (await import("./StoryMap")).StoryMap }));
const VoidTower = deferred(async () => ({ default: (await import("./VoidTower")).VoidTower }));
const Shop = deferred(async () => ({ default: (await import("./Shop")).Shop }));
const StoryCollection = deferred(async () => ({ default: (await import("./StoryCollection")).StoryCollection }));
const Achievements = deferred(async () => ({ default: (await import("./Achievements")).Achievements }));
const DraftScreen = deferred(async () => ({ default: (await import("./DraftScreen")).DraftScreen }));
const ProfilePanel = deferred(async () => ({ default: (await import("./ProfilePanel")).ProfilePanel }));
const RulesBook = deferred(async () => ({ default: (await import("./RulesBook")).RulesBook }));
const CardGallery = deferred(async () => ({ default: (await import("./CardGallery")).CardGallery }));
const StoryPrep = deferred(async () => ({ default: (await import("./StoryPrep")).StoryPrep }));
const AccountPanel = deferred(async () => ({ default: (await import("./AccountPanel")).AccountPanel }), false);

const LoadedDeckBuilder = deferred(async () => ({ default: (await import("./DeckBuilder")).DeckBuilder }));
/** `net/online` — and with it the Supabase SDK — fetched when a room is
 *  actually hosted, joined or rejoined.
 *
 *  Returns a null `joinRoom` when a fetch is ALREADY in flight, and the caller
 *  gives up: hosting is now a network hop later than the tap, so without this
 *  an impatient second tap on Host would open a second room. Once the module
 *  is cached the import resolves in a microtask and the guard never bites. */
let roomApiLoading = false;
async function loadRoomApi(): Promise<{ joinRoom: typeof import("../net/online").joinRoom | null }> {
  if (roomApiLoading) return { joinRoom: null };
  roomApiLoading = true;
  try {
    return { joinRoom: (await resilient(() => import("../net/online"))()).joinRoom };
  } finally {
    roomApiLoading = false;
  }
}


/** The builder is the one screen that is RENDERED ALWAYS and hides itself on
 *  `open={false}`, so a plain `lazy` would fetch it on the first frame like a
 *  static import and save nothing. This mounts it the first time it opens and
 *  then leaves it mounted, which is what it was before: closing it returns
 *  null from inside, and whatever it is holding survives until reload. */
function DeckBuilder(props: ComponentProps<typeof LoadedDeckBuilder>) {
  const [everOpened, setEverOpened] = useState(props.open);
  useEffect(() => {
    if (props.open) setEverOpened(true);
  }, [props.open]);
  return everOpened ? <LoadedDeckBuilder {...props} /> : null;
}

import { CardView } from "./CardView";
import { talentEffect } from "./card-text";
import { LevelUpModal } from "./LevelUpModal";
import { claimLevelUp, pendingLevelUp } from "../data/levels";
import {
  DRAFT_DECK_ID, DRAFT_ENTRY, DRAFT_LOSSES, DRAFT_MAX_WINS, dealDraftSeat, draftComplete, draftLosses,
  draftPlaying, draftReward, draftRunOver, draftSize, draftWins, pickGroup, pickSpell,
  settleDraft, startDraft, pickCard, picksLeft, SINGLE_PICKS,
} from "../data/draft";
import { autoPrefFor } from "./auto-prefs";
import { DOMINATION_7X7, newDomination } from "../data/domination";
import { FOIL_STATS, foilStatsFromLedger, type FoilStat } from "../data/foils";
import { deckCodeFromUrl } from "../data/deck-code";
import {
  absorbLegacy, legacyPending, loadSquads, loanerOffered, saveDraft, savedDraft, seatRefusal, squadUsableIn, type Squad,
} from "../data/squads";
import { STORY_DEADLOCK_ROUNDS, STORY_ROUND_CAP, markSeen, newHero, rawStoredLoadouts } from "../data/story";
import { limitStall } from "../data/stall";
import { EVENT_DECKS, completeEvent, eventForDeck, type GameEvent } from "../data/events";
import { buildVoidEncounter, voidBossById, voidBossElements } from "../data/void-tower";
import { seatTamedAlly, seatVoidBoss } from "./void-seat";
import { battlePlaylist, REGION_TRACK, useGameMusic, type MusicTrack } from "./useGameMusic";
import { FIRST_NODE, onboardingPips, onboardingStep } from "./Onboarding";
import { GuideOverlay } from "./GuideOverlay";
import { StruggleTip } from "./StruggleTip";
import { tipMark } from "./struggle";
import { LessonCoach } from "./LessonCoach";
import { TrainingGround } from "./TrainingGround";
import { FirstRun, TutorialDone, TutorialRail } from "./TutorialRail";
import { tapWords } from "./pointer";
import { navAttention } from "./nav-attention";
import { claimGoal, goalEventsFor, recordGoalEvent } from "../data/goals";
import { shouldConfirmPass } from "./pass-guard";
import { playLevelUp } from "./sfx";
import { TUT_SKIP, beatIndex, needsFirstRun, type TutorialId, type TutUi } from "./tutorial";
import { TUTORIALS } from "./tutorials";
import { track } from "../net/telemetry";
import { LESSONS, LESSON_BOARD, completeLesson, lessonDone, type Lesson } from "./training";
import {
  customDecksFor, deckSizeFor, loadCustomDecks, PREMADE_DECKS, premadeDecksFor, rollOpponent, scriptedOpeningFor, TIER_LABEL, tierOf, tiersFor,
  validateDeck, type CustomDeck, type DeckTier,
} from "../data/custom-decks";
import { Hand } from "./Hand";
import { PhaseRibbon } from "./PhaseRibbon";
import { ResourcePool } from "./ResourcePool";
import { SpeedQueue } from "./SpeedQueue";
import { useCloudAutosave } from "./cloud-autosave";
import { SpellTray } from "./SpellTray";
import { ArenaHeader, ArenaHub, ArenaSettings } from "./ArenaScreens";
import {
  BOARD_LABEL, QUICK_EVENT_BLURB, QUICK_LOANER_BLURB, VIEW_HEAD, VIEW_SETUP, boardForView, isDomView, loadArenaPrefs, openingDeck, saveArenaPrefs, viewForEntry, viewOpen,
  type ArenaPrefs, type ArenaView, type Board as ArenaBoard, type DomView, type HubStatus, type ModeView,
} from "./arena-nav";
import { announces, SummonAnnounce } from "./SummonAnnounce";
import { arenaLocks, unlocked, unlockNote } from "./unlocks";
import { SpellCastFlash } from "./SpellCastFlash";
import {
  attackDeliveryMs, boardIncomingMs, effectsBacklogMs, playAttack, playBoardIncoming, useSpellImpacts,
} from "./vfx/use-spell-impacts";
import { useFlowReady } from "./use-flow-hold";
import { arrivals } from "./vfx/spell-fx";
import { spellCast, strikeZone, type StrikeZone } from "./attack-zone";
import { createRemoteQueue, type StageShow } from "./remote-queue";
import { autoAllowedNow, withAuto } from "./auto-hold";
import { dealFromSetup, type MatchSetup } from "../data/rematch";
import { WinScreen, type NextUp } from "./WinScreen";
import { MatchRecorder, recAdvance, recApply } from "./replay-recorder";
import { ReplayViewer, type ReplayMeta } from "./ReplayViewer";
import { MatchHistory } from "./MatchHistory";
import { mvpScore } from "./MatchReport";
import { hasReplay, loadReplay, newMatchId, saveMatch } from "../data/match-history";
import type { Replay } from "../engine/replay";
import { cardArtSrc, cardThumbSrc, EL_COLOR, EL_ICON, SEAT_SUIT, spellThumbSrc, type PendingBattle, type Selection } from "./shared";
import { EdgeName, EdgeRim, EdgeStats } from "./EdgeFace";
import { AI_SKILLS, SKILL_PROFILES } from "../engine/skill";
import type { AiSkill } from "../engine/skill";
import { aiSkillIsAuto, clearAiSkill, loadAiSkill, loadAiTrack, recordAiMatch, saveAiSkill } from "../data/prefs";
import { StoryRegions } from "./StoryRegions";
import { DeckPickerSheet, DeckSeat } from "./DeckPickerSheet";
import { MatchLayout } from "./MatchLayout";
import { initialStoryNav, storyNav } from "./story-nav";
import { StoryResult } from "./StoryResult";
import { BottomNav, type Tab } from "./BottomNav";
import { HomeScreen } from "./HomeScreen";
import { AchievementToast, LevelToast } from "./AchievementToast";
import { claimAchievement, claimAllAchievements, claimableAchievements, tallyMatch } from "../data/achievements";
import { claimDaily } from "../data/daily";
import { VersusIntro } from "./VersusIntro";
import { FlowChangeModal } from "./FlowChangeModal";
import { ActionWheel, underWheel, wheelTap, type WheelVerb } from "./ActionWheel";
import { diveHint } from "./turn-cue";
import { browserBackStack } from "./back-stack";
import { useBackLayer } from "./use-back-layer";
import { RotateGate, usePortraitGate } from "./PortraitLock";
import {
  PLAYER_DEPLOY, ENEMY_DEPLOY, REGIONS, applyClear, boardForNode, buildFormation, playerCapForNode,
  THRONE_HEAD_START, THRONE_HOLD_ROUNDS, throneSeatedCard,
  loadStory, isFirstBattle, addShards, awardShards, heroBookFor, SHARDS_PER_WIN, onlineMatchShards,
  everCleared, freePacks, isHard, borderBossFor, borderBossScale, startHardMode, resumeHardMode, fightBoardFor,
  type StoryNode,
  isRegionOpen, poolForRegion, recruitablePool,
  regionOfNode, regionsOpenedBy, rollRecruits, saveStory, THRONE_OPENING_STACK, type StorySave, heroSpellShelf,
  tameBoss, spendTame,
  PLACED_CARDS, ALL_NODES,
} from "../data/story";

function newSeed(): number {
  return (Math.random() * 0x7fffffff) | 0;
}

/** The map to open on, from the save alone.
 *
 *  The furthest OPEN region that still has something to clear, falling back to
 *  the last open one (everything done) and then to the first (nothing done).
 *  Regions are declared in campaign order, so "furthest" is just the last match.
 *  Deliberately derived rather than stored: a `lastRegionId` field would be a
 *  fifth thing to keep in step with `cleared`, and this cannot drift from it. */
function lastRegionId(save: StorySave): string {
  const open = REGIONS.filter((r) => isRegionOpen(save, r));
  if (!open.length) return REGIONS[0].id;
  const unfinished = open.filter((r) => r.nodes.some((n) => !save.cleared.includes(n.id)));
  return (unfinished[unfinished.length - 1] ?? open[open.length - 1]).id;
}

/** The STACKED tier, mirroring the CSS query EXACTLY.
 *
 *  Needed because the Battle Log is two different things on the two tiers: a
 *  full scrollable rail on desktop, and a one-line strip that opens that rail
 *  on tap when stacked. Only the strip should be a button — announcing a
 *  scrollable panel as a button to a screen reader on desktop is a lie, and
 *  putting a click handler on it there would swallow text selection.
 *
 *  "EXACTLY" is load-bearing and this drifted the moment the CSS tier widened
 *  from 760px to the grid's real minimum: an 853px-wide phone rendered the log
 *  as a strip (CSS said stacked) with no click handler (this said desktop), so
 *  tapping it did nothing at all. `styles.test.ts` compares the two literals
 *  now, because a comment saying "keep these in step" demonstrably did not.
 *
 *  The `or` arm carries the SHORT-AND-NARROW case: a phone with its keyboard up
 *  is still stacked, because the three-column grid has never fit 375px however
 *  short the screen gets. Without it that viewport fell into the landscape tier
 *  and the board rendered at 39x39.
 *
 *  Subscribed, not read once: the app is one page and a rotation has to move
 *  the affordance with the layout. (App's own `logCollapsed` initializer reads
 *  matchMedia without a listener, which is why THAT one goes stale on rotate.) */
export const PORTRAIT_QUERY = "(max-width: 1179px) and ((min-height: 541px) or (max-width: 499px))";
function usePortraitPhone(): boolean {
  const [on, setOn] = useState(
    () => typeof window !== "undefined" && (window.matchMedia?.(PORTRAIT_QUERY).matches ?? false),
  );
  useEffect(() => {
    const mq = window.matchMedia?.(PORTRAIT_QUERY);
    if (!mq) return;
    const sync = () => setOn(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);
  return on;
}

/** Turn-taking noise ("P1 passes.", "Battle! Queue: 4 card(s).") that floods the
 *  rail and buries the events players actually care about. Matched lines are
 *  dimmed; everything else (summons, kills, damage, statuses) reads as an event. */
/** How long a row/column attack's line stays lit before the attack lands.
 *  Long enough to read which line, short enough that a battle with three of
 *  them in it does not drag: the ordinary battle step is 480ms. */
const STRIKE_HOLD_MS = 750;
/** ...and how long any OTHER aimed action's targets stay lit: a basic attack,
 *  a single-target or splash Special, a spell, a pounce on arrival. Just over
 *  the ordinary 480ms battle step, which it replaces rather than adds to — the
 *  target is lit during the wait that step already had. */
const TARGET_HOLD_MS = 600;
/** The spell cast-flash's length. The AI's spells now play theirs BEFORE they
 *  land (see `stagedCast`), the same order a human cast has always had. */
const CAST_FLASH_MS = 2000;
/** A legendary summon's announcement — the same 2s a player's own gets. */
const ANNOUNCE_MS = 2000;
/** A sprung trap's flash is shorter. Its animation is handed the same length
 *  (SpellCastFlash `ms`): at the 2s default it was taken down at 1.4s while its
 *  scrim was still fully dark — the screen snapped from black to the board. */
const TRAP_FLASH_MS = 1400;
/** A LEGENDARY+ card that arrived in the step, from a seat `whose` accepts —
 *  the summon that gets announced before it lands. */
function bigArrival(before: GameState, next: GameState, whose: (seat: PlayerId) => boolean): StageShow | null {
  const c = arrivals(before, next).find((x) => whose(x.owner) && announces(x.defId));
  return c ? { summonDefId: c.defId, instanceId: c.instanceId } : null;
}
/** A zone's hold: a line or the end of a round is a shape to read, a target
 *  is a card to spot. */
const holdFor = (zone: StrikeZone) => (zone.kind === "target" ? TARGET_HOLD_MS : STRIKE_HOLD_MS);

/** How many raw log lines the battle-log panel keeps — several whole rounds. */
const LOG_KEEP = 400;
const LOG_CHATTER = /\bpasses\b|priority|^Battle! Queue|preps first|Opening hands|draws \d|mulligans/i;

/** Collapse CONSECUTIVE identical log lines into one row with a ×N counter, so a
 *  run of "P1 passes. P2 passes. P1 passes." reads as a single line. */
function condenseLog(lines: string[]): { text: string; count: number; chatter: boolean }[] {
  const out: { text: string; count: number; chatter: boolean }[] = [];
  for (const text of lines) {
    const last = out[out.length - 1];
    if (last && last.text === text) last.count++;
    else out.push({ text, count: 1, chatter: LOG_CHATTER.test(text) });
  }
  return out;
}

/** The previous value for as long as the new one is equal to it BY VALUE.
 *
 *  For the props the memoized Board is handed that App rebuilds with the same
 *  contents: the selection state is reset with a fresh `[]` in some twenty
 *  places, so a list derived from it was a new array on renders where nothing
 *  on the board had changed — and that alone redrew every square. The ref is
 *  written during render, the same way `VersusIntro` keeps its latest callback. */
function useSameValue<T>(value: T, same: (a: T, b: T) => boolean): T {
  const ref = useRef(value);
  if (ref.current !== value && !same(ref.current, value)) ref.current = value;
  return ref.current;
}
const samePositions = (a: readonly Pos[], b: readonly Pos[]) =>
  a.length === b.length && a.every((p, i) => p.row === b[i].row && p.col === b[i].col);
const sameCounts = (a: Record<string, number>, b: Record<string, number>) => {
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => a[k] === b[k]);
};

/** Where the player is in the menus — as much of it as an update reload can
 *  put back (stale-chunks.ts `resumePlace`). */
interface ResumePlace {
  tab: Tab;
  homeCollection: boolean;
  homeAchievements: boolean;
  homeTraining?: boolean;
  shopTab: "packs" | "crafter";
  profileOpen: boolean;
  rulesOpen: boolean;
  galleryOpen: boolean;
  accountOpen: boolean;
  builderOpen: boolean;
}

/** One line on what each match-wide auto mode does (the ⋯ menu). */
const AUTO_NOTE: Record<AutoMode | "none", string> = {
  none: "How your cards act in battle. Each card keeps its own setting until you pick one.",
  manual: "Manual: every card asks you what to do.",
  basic: "Basic: cards attack on their own. Specials wait for you.",
  full: "Full: cards attack and use Specials on their own (Specials cost Magic).",
};

/** The Pass button's label, which says what pressing it does: hands the turn
 *  over, or — when every other seat has already passed — starts the battle
 *  (or, in the free opening deployment, round one). */
function passLabel(game: GameState): string {
  const passes = game.prep?.consecutivePasses ?? 0;
  if (passes + 1 < seatsOf(game).length) return "Pass";
  return game.opening ? "Pass → Round 1" : "Pass → Battle";
}

export function App() {
  const [game, setGame] = useState<GameState>(() => createInitialState(newSeed()));
  const [sel, setSel] = useState<Selection>(null);
  const [pending, setPending] = useState<PendingBattle>(null);
  const [picks, setPicks] = useState<string[]>([]);
  // A summon awaiting confirmation: the chosen hand card + home column. While
  // set, the board previews the on-summon damage area (red) and shows a confirm.
  // `row` is set ONLY for a Domination shrine — an ordinary summon is
  // column-addressed with the row implied to be your Home row.
  const [staged, setStaged] = useState<{ handId: string; col: number; row?: number } | null>(null);
  // Drag-to-summon: the hand card being dragged + the home column under the
  // cursor. Drives a LIVE on-summon area preview (red) as you drag over slots.
  const [drag, setDrag] = useState<string | null>(null);
  const [dragCol, setDragCol] = useState<number | null>(null);
  // ...and the ROW it was over. A column was enough while every summon landed
  // on the Home row; Domination deploys at named squares, and a Home row that
  // has been captured end to end lands the card forward of it.
  const [dragRow, setDragRow] = useState<number | null>(null);
  // Mobile: which edge panel is open (Battle Log left / Spells right). Desktop
  // shows both inline, so this stays null there.
  const [mobilePanel, setMobilePanel] = useState<"log" | "spells" | null>(null);
  const [hint, setHint] = useState<string>(
    "Mulligan: click cards to send back, then confirm.",
  );
  const [mullToss, setMullToss] = useState<string[]>([]);
  /** A mulligan the player has CONFIRMED but that has not been applied yet.
   *
   *  Online, both seats mulligan at the same time — nobody waits for a stranger
   *  to read four cards. But the two applies cannot BOTH happen: `applyMulligan`
   *  reshuffles through `shuffle(draft, ...)`, which advances the state's shared
   *  `rngState`, and this transport syncs whole STATES under a Lamport clock
   *  that keeps only the strictly-newer one. Two seats acting on the same parent
   *  is the one case `online.ts` says cannot happen ("the game is turn-based, so
   *  two states never share a parent") — and the loser does not merely lose its
   *  mulligan, it ends up on a different RNG cursor from its opponent, which
   *  desyncs every coin flip and crit roll for the rest of the match.
   *
   *  So the CHOOSING is simultaneous and the APPLYING is serialised: confirm
   *  whenever you like, and the intent goes out when the seat order reaches you.
   *  `needsInput` already returns the first seat that has not gone, so it is the
   *  turnstile; nothing new has to agree about ordering. */
  const [mullHeld, setMullHeld] = useState<string[] | null>(null);
  const [surrenderArmed, setSurrenderArmed] = useState(false);
  /** Drop everything in flight: the selected card, a half-built battle action,
   *  the targets armed for it, and a primed Surrender. One function so the bar's
   *  ✕ and the overflow menu's "Clear" can never come to mean different things. */
  const clearAction = () => {
    setSel(null);
    setPending(null);
    setPicks([]);
    setAimedSpellRow(null);
    setSurrenderArmed(false);
  };
  /** The action bar's overflow menu. Shut by default — the bar is one row. */
  const [barMenu, setBarMenu] = useState(false);
  /** The ⋯ menu's "All Manual / Auto-Basic / Full-Auto" for this match, or null
   *  if the player has not picked one. It used to set only the cards already on
   *  the board, so every card summoned afterwards still stopped for "Attack" and
   *  a target (tester, 2026-12-12: "Full-Auto only covers cards that were
   *  already on the board when you set it"). Now it is also the mode every card
   *  summoned for the rest of the match arrives on. */
  const [matchAuto, setMatchAuto] = useState<AutoMode | null>(null);
  /** ONLINE: auto changes tapped while somebody else was acting, by card. Sent
   *  when it is this player's moment again (ui/auto-hold.ts). */
  const [autoHeld, setAutoHeld] = useState<Record<string, AutoMode>>({});
  // Shut it when the phase moves on. Mid-battle CSS hides the whole block, the
  // scrim included, so an open menu would come back the next prep turn over a
  // board the player has already changed their mind about.
  const phaseNow = game.phase;
  useEffect(() => { setBarMenu(false); }, [phaseNow]);
  // Battle Log collapses to a thin strip to give the battlefield more room.
  // Defaults collapsed on short (landscape-phone) viewports, open on desktop.
  const [logCollapsed, setLogCollapsed] = useState(
    () => typeof window !== "undefined" && (window.matchMedia?.("(max-height: 540px)").matches ?? false),
  );

  // The log is a tap-to-open STRIP only on the portrait tier; everywhere else it
  // is already the full rail and must stay a plain scrollable panel.
  const portrait = usePortraitPhone();
  const logIsStrip = portrait && mobilePanel !== "log";
  // Card inspector: clicking a played card opens a read-only detail panel.
  const [detailId, setDetailId] = useState<string | null>(null);
  /** A card next to the action ring that one tap has LINED UP to open: the
   *  second tap on it opens it (`inspectTapped`). Null otherwise. */
  const [linedUp, setLinedUp] = useState<string | null>(null);
  /** The hint that was up before a card was lined up, put back when it opens. */
  const hintBeforeLineUp = useRef("");
  // Spell cast animation: when I cast, we hold the intent, flash the spell art
  // full-screen for ~2s, then dispatch so the effect resolves. `castTimerRef`
  // guards against a second cast landing mid-flash + clears on unmount.
  const [castFlash, setCastFlash] = useState<{ spellId: string; ms?: number } | null>(null);
  /** A row/column attack about to land — lit on the board while its step is
   *  held. See `strikeZone` and the auto-advance effect. */
  const [strike, setStrike] = useState<StrikeZone | null>(null);
  /** An AI spell computed but NOT YET APPLIED: its art flashes, then its
   *  targets light, then it lands. The AI's state used to land first and the
   *  flash played on top of it — so its damage numbers ran underneath the
   *  near-opaque scrim, where nobody saw them. */
  const [stagedCast, setStagedCast] = useState<{
    /** The game it was computed from — it lands only onto that one. Null for a
     *  state that arrived over the wire, which is authoritative and lands. */
    from: GameState | null;
    /** The state the spell is read against — what was on screen when it was
     *  staged. For the AI's cast that is `from`; for a state off the wire it
     *  is the shown one. */
    before: GameState;
    next: GameState;
    zone: StrikeZone | null;
    /** What plays first: a spell's art, or a legendary summon's announcement.
     *  Either way BEFORE the step lands — the opponent's used to land first and
     *  play on top, hiding everything that landed underneath. */
    show: StageShow;
    /** Called once it has landed (the online queue waits on it). */
    onLand?: () => void;
  } | null>(null);
  /** A zone lit by a state arriving over the wire. Its own slot, so the local
   *  auto-advance clearing ITS highlight cannot blank the remote one. */
  const [remoteStrike, setRemoteStrike] = useState<StrikeZone | null>(null);
  /** The game on screen, for code that runs outside a render (the net
   *  callbacks are created once, when the room is joined). */
  const shownGameRef = useRef<GameState | null>(null);
  /** STATES FROM THE OTHER PLAYER, shown before they land (ui/remote-queue.ts).
   *  Built once from stable setters and refs, because the net callbacks that
   *  feed it are created when the room is joined and never refreshed. */
  const remoteQueue = useMemo(() => createRemoteQueue({
    shown: () => shownGameRef.current,
    land: (next) => {
      shownGameRef.current = next;
      setGame(next);
    },
    light: setRemoteStrike,
    stage: (before, next, zone, show, landed) => setStagedCast({
      from: null, before, next, zone, show,
      onLand: () => {
        shownGameRef.current = next;
        landed();
      },
    }),
    announcing: (before, next) => bigArrival(before, next, () => true),
    wait: (ms, fn) => {
      const t = window.setTimeout(fn, ms);
      return () => clearTimeout(t);
    },
    holdFor,
    animate: playAttack,
  }), []);
  /** The spell `staged` already flashed. The opponent-flash effect diffs
   *  spent spells after the fact, and would otherwise flash it a second time
   *  the moment the staged state lands. */
  const preFlashedRef = useRef<string | null>(null);
  const castTimerRef = useRef<number | null>(null);
  /** A player's own attack between its delivery and its landing. */
  const attackTimerRef = useRef<number | null>(null);
  /** A player's own DELIVERY IN FLIGHT — an attack or a summon's strike
   *  winding up, a board spell rolling in. The action is spent, only not yet
   *  landed, so the controls stand down and an input shield takes every tap:
   *  a second action now would be applied to the state this one is about to
   *  replace, and then overwritten when it lands. */
  const [delivering, setDelivering] = useState(false);
  /** Bumped when the auto-advance has waited out effects still playing, to
   *  re-run it (see KEEP TO THE EFFECTS' PACE below). */
  const [paceTick, setPaceTick] = useState(0);
  // Opponent casts (AI / online-remote) resolve outside castSpell, so we detect
  // a newly-used spell in their book and flash its art too — with its own timer
  // so it never clobbers a local flash-then-cast in flight.
  const oppFlashTimerRef = useRef<number | null>(null);
  // A SPRUNG TRAP flashes its art too. Traps are hidden — the whole point — so
  // walking into one is the moment the player has least idea what just hit
  // them, and the log line scrolls past. `draft.traps.splice` on trigger is the
  // ONLY place a trap leaves the board (no expiry, no dispel), so a trap that
  // vanishes between renders detonated, and there is no false positive to
  // guard against. Its own timer, so it cannot clobber a cast mid-flight.
  const trapFlashTimerRef = useRef<number | null>(null);
  const prevTrapsRef = useRef<string[]>([]);
  const prevOppUsedRef = useRef<Map<string, number>>(new Map());
  /** WHICH SEAT that baseline was taken from. The opponent is not always the
   *  same seat — vs AI it is P2, and as an online GUEST it is P1 — so a
   *  baseline taken against one is meaningless against the other. */
  // The opponent SET, joined — see the flash effect. Was a single seat id.
  const prevOppSeatRef = useRef<string | null>(null);
  // Powerful-creature entrance: legendary and above get their art announced
  // full-screen. My own summon holds the intent and dispatches AFTER the
  // announcement (a true preview); the opponent's resolves outside our dispatch,
  // so those are detected on arrival — see the effect below.
  // `at` is the square it is landing on — the entrance is LOWERED onto it (see
  // SummonAnnounce). Known in all three paths: my own summon resolves the same
  // landing row the engine will, and an opponent's is already placed by the
  // state the announcement is being played against.
  const [announce, setAnnounce] = useState<
    { defId: string; mine: boolean; at?: { row: number; col: number } | null } | null
  >(null);
  const announceTimerRef = useRef<number | null>(null);
  const seenBigRef = useRef<Set<string>>(new Set());
  // A modal "choice" spell (Chill) awaiting its mode pick (attack vs shield).
  const [spellChoice, setSpellChoice] = useState<string | null>(null);
  // Prism's Enchantment: the instanceId waiting on a four-way pick. Without a
  // picker the Special is literally uncastable by hand — the same shape as the
  // trap column and Rewire's card picks, both of which shipped unreachable.
  const [enchantFor, setEnchantFor] = useState<string | null>(null);
  // Rewire / Full Reroute: the only spells that pick more than one thing.
  // `ids` are the cards being moved; `slots` their destinations, index-matched.
  // Reroute alternates card -> slot -> card -> slot; Rewire collects two cards
  // and no slots, because the pair simply trade squares.
  const [spellPicks, setSpellPicks] = useState<{ ids: string[]; slots: Pos[] }>({ ids: [], slots: [] });
  /** THE AIMED ROW of a two-row Spell, held between the pick and the cast.
   *
   *  A "tworows" sweep (Glacial Wave, Gale Force, Landslide — all cost 8) hits
   *  the row you click AND the one behind it, and the click used to cast on the
   *  spot. Four candidate rows glowed, one was clicked, and a row that had
   *  never been drawn took the FREEZE — while the same area decides which of
   *  the caster's OWN cards get the shield (`allyShieldInArea`), so the
   *  invisible half was picking friendly targets too. Now the click aims and
   *  the cast is a second, separate press, like an area Special's FIRE. */
  const [aimedSpellRow, setAimedSpellRow] = useState<number | null>(null);
  // Pre-game deck selection — the match doesn't run until Start.
  const [started, setStarted] = useState(false);
  /** WHO IS PLAYING — one value, not two booleans.
   *
   *  This was `twoPlayer` and `onlineMode`, which is a three-way choice encoded
   *  as four states: `twoPlayer && onlineMode` was representable and meant
   *  nothing, and every read had to spell out the precedence —
   *  `!twoPlayer && !onlineMode` for vs-AI, `twoPlayer && !onlineMode` for
   *  hot-seat, `onlineMode` for the rest. Same shape of bug as the story
   *  screens, same fix.
   *
   *  The two booleans stay as DERIVED values because roughly twenty reads want
   *  the question they answer ("is this a hot-seat match?") rather than the
   *  mode, and several of them are mid-match rather than in the lobby. What is
   *  gone is the ability to set them into disagreement. */
  const [arenaMode, setArenaMode] = useState<"ai" | "local" | "online">("ai");
  const twoPlayer = arenaMode === "local";
  const onlineMode = arenaMode === "online";

  /** Battlefield size for the NEXT match. 4 = standard, 5 = the large board.
   *  Online: only the host's choice counts — the guest receives the host's whole
   *  state, board size included, so there is nothing to agree on. */
  const [boardSize, setBoardSize] = useState(4);
  /** The profile overlay — name, trophies, all-time stats. */
  const [profileOpen, setProfileOpen] = useState(false);
  /** Both write STRAIGHT to disk: a name or a trophy that survived until reload
   *  and then vanished is worse than one that could not be set. `ownsAvatar` is
   *  re-checked on read (see `activeAvatar`), so persisting an id here can never
   *  grant a head the save has not earned. */
  const patchHero = (patch: Partial<NonNullable<StorySave["hero"]>>) => {
    const next = { ...story, hero: { ...(story.hero ?? newHero()), ...patch } };
    setStory(next); saveStory(next);
  };
  /** How many seats a Domination match deals. Two everywhere else — the other
   *  battlefields have one Home row per side and nowhere to put a third. */
  const [seatCount, setSeatCount] = useState(2);
  // Online PvP over Supabase Realtime. `online` is set once a room is live.
  const [online, setOnline] = useState<{ role: Role; code: string; myId: PlayerId } | null>(null);
  const [onlineRole, setOnlineRole] = useState<Role>("host");
  const [roomCode, setRoomCode] = useState("");
  const [netStatus, setNetStatus] = useState("");
  /** The versus screen, up between the deal and the first mulligan.
   *
   *  IT WAS ONLINE-ONLY, on the reasoning that PvP is the one mode where the
   *  opposing deck is a stranger's. That stopped being the whole story when the
   *  suits started carrying the AI's personality: the opponent's SUIT is dealt
   *  fresh every match and decides how it plays, and this screen is the only
   *  place in the game that says what a dealt suit means. Against an AI the
   *  deck was never the secret — the playstyle is — so a tell that only ever
   *  showed against other humans was a tell nobody could read where it counted.
   *
   *  A curtain, not a gate: it sits over a mulligan that is already live, holds
   *  for `HOLD_MS`, and takes a tap to skip. */
  const [matchIntro, setMatchIntro] = useState(false);
  /** Seat names for the intro in the OFFLINE modes, where no host relays them.
   *
   *  Deliberately not `seatNames`: that one is the online name channel and is
   *  read by the board and the result screen as well, so filling it in for a
   *  campaign fight would put a node's name on surfaces that have never shown
   *  one. This feeds the intro and nothing else. */
  const [introNames, setIntroNames] = useState<Partial<Record<PlayerId, string>> | null>(null);
  /** Both seats' deck names. Not derivable from the state — see `StateMeta` —
   *  so the host relays them and every broadcast carries them, which also means
   *  a client that missed the opening message still gets them on the next one.
   *  Held in a ref as well because `broadcast` reads it outside React's flow. */
  const [seatNames, setSeatNames] = useState<Partial<Record<PlayerId, string>> | null>(null);
  const seatNamesRef = useRef<Partial<Record<PlayerId, string>> | null>(null);
  /** Both seats' foils, relayed exactly like the names above and for the same
   *  reason: a foil is a fact about a COLLECTION, and the GameState carries
   *  card ids. Null offline, where only the local player can have any. */
  const [seatFoils, setSeatFoils] = useState<Partial<Record<PlayerId, string[]>> | null>(null);
  const seatFoilsRef = useRef<Partial<Record<PlayerId, string[]>> | null>(null);
  /** Online, each seat's REROLLED foil stats, as the host dealt them (null
   *  offline). Kept for the rematch, which deals a fresh state. */
  const seatFoilStatsRef = useRef<Partial<Record<PlayerId, Record<string, FoilStat>>> | null>(null);
  /** What this match was dealt FROM, kept so a rematch can run the same two
   *  decks back. Not derivable from the finished state — by the end the decks
   *  are drawn down and the cards are dead or scattered. */
  const setupRef = useRef<MatchSetup | null>(null);
  /** Rematch handshake. BOTH sides must ask before the host re-deals, so a
   *  rematch can't yank someone off a result screen they are still reading. */
  const [rematchMine, setRematchMine] = useState(false);
  const [rematchTheirs, setRematchTheirs] = useState(false);
  const roomRef = useRef<Room | null>(null);
  // BATTLE CHAT. Held here and nowhere near the GameState: see ChatMsg. Capped
  // so a long match cannot grow an unbounded array behind the panel.
  const [chat, setChat] = useState<ChatMsg[]>([]);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatUnread, setChatUnread] = useState(0);
  // Read by the room callbacks, which close over the render that created them
  // and would otherwise test a permanently stale `chatOpen`.
  const chatOpenRef = useRef(false);
  useEffect(() => { chatOpenRef.current = chatOpen; }, [chatOpen]);

  const CHAT_KEEP = 60;
  /** Say something. The channel is `self:false`, so this never comes back to
   *  us — the local copy is appended here or the sender would watch their own
   *  messages vanish. */
  function sendChat(text: string) {
    const seat = online?.myId;
    if (!roomRef.current || !seat) return;
    const msg: ChatMsg = {
      id: `${seat}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      seat,
      name: seatNamesRef.current?.[seat],
      text,
      at: Date.now(),
    };
    roomRef.current.sendChat(msg);
    receiveChat(msg);
  }

  /** One arrival, from either role. Deduped by id: the channel is
   *  `broadcast.self:false`, so an echo means a genuine redelivery. */
  function receiveChat(msg: ChatMsg) {
    setChat((prev) => (prev.some((m) => m.id === msg.id)
      ? prev
      : [...prev, msg].slice(-CHAT_KEEP)));
    if (!chatOpenRef.current) setChatUnread((n) => n + 1);
  }
  /** HOST: everyone who has joined, in arrival order — one entry per seat after
   *  P1. Kept in a ref because `onJoin` fires from a channel callback that
   *  closed over the first render, so React state would be stale by the second
   *  arrival and the third player would overwrite the second. */
  const lobbyRef = useRef<{
    clientId: string; seat: PlayerId; cards: string[];
    spells?: string[]; name?: string; foils: string[]; ready: boolean;
    /** The guest's rerolled foil stats, as it sent them. */
    foilStats?: Record<string, string>;
  }[]>([]);
  /** GUEST: this client's id, and the seat the host gave it. A two-seat room
   *  never needed either — the guest WAS P2 — and with four the host is the
   *  only side that knows the arrival order. */
  const clientIdRef = useRef<string>("");
  const mySeatRef = useRef<PlayerId>("P2");
  /** THE PREGAME LOBBY, as everyone renders it. Host-authoritative: only the
   *  host learns every arrival, so only the host builds this and the guests
   *  receive it. Null until a room is open. */
  const [lobby, setLobby] = useState<{ seats: LobbySeat[]; need: number } | null>(null);
  const [iAmReady, setIAmReady] = useState(false);
  const hostReadyRef = useRef(false);
  const hostSeatCountRef = useRef(2);
  const hostBoardRef = useRef(4);
  /** The decks as they are RIGHT NOW, for the callbacks.
   *
   *  `onJoin` and the start button both fire from closures created when the
   *  room opened, so reading the deck ids from there would deal whatever was
   *  picked at that moment — which is the whole thing a lobby exists to let you
   *  change. Refreshed every render, so it is never stale. */
  const deckNowRef = useRef<{
    id: string; cards: string[]; spells?: string[]; name: string;
  }>({ id: "", cards: [], name: "" });
  const onlineStartedRef = useRef(false);
  /** A match this device was in when the app last closed, offered back until it
   *  is taken, left or expired — see `net/resume.ts`. Read once, at boot: the
   *  save is rewritten all through a live match, and only a fresh load needs to
   *  ask what the last session left behind. */
  const [savedOnline, setSavedOnline] = useState<SavedOnlineMatch | null>(
    () => (onlineConfigured ? loadOnlineMatch() : null),
  );
  /** Nothing has arrived from the room for long enough that it is not a slow
   *  message — the other side has dropped. */
  const [tableQuiet, setTableQuiet] = useState(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const [customDecks, setCustomDecks] = useState<Squad[]>(() => {
    // Fold the two old libraries into the one squad store, once. Runs before the
    // first read so nothing is ever shown from the pre-merge world, and stamps
    // itself so a deleted squad cannot be resurrected on the next boot.
    // RAW, not loadStory(): that one trims a team to the cards you currently own,
    // which would delete from the merge the very lineups the merge exists to keep.
    if (legacyPending()) absorbLegacy(loadCustomDecks(), rawStoredLoadouts());
    return loadSquads();
  });
  const [builderOpen, setBuilderOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  // The card gallery is a reference book, not a destination: it opens over
  // whatever you were looking at and touches no save state, so a plain boolean
  // beside `rulesOpen` is the whole of its routing.
  const [galleryOpen, setGalleryOpen] = useState(false);
  // A deck arriving by shared link (?deck=WE1-...). Read ONCE, on the first
  // render, and stripped from the address bar immediately: leaving it there
  // would re-import the same deck on every refresh and would follow the player
  // around as they navigate.
  const [linkedDeck, setLinkedDeck] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    const code = deckCodeFromUrl(window.location.search);
    if (code) {
      const clean = window.location.pathname + window.location.hash;
      window.history.replaceState(null, "", clean || "/");
    }
    return code;
  });
  // Open the builder for it, once. The deck is NOT auto-saved: the player sees
  // what they were sent and decides whether to keep it.
  useEffect(() => {
    if (linkedDeck) setBuilderOpen(true);
  }, [linkedDeck]);
  // ── Story Mode ──────────────────────────────────────────────────────────
  // `storyNode` is the node the CURRENT match was launched from; it's what turns
  // a win into a recruitment roll. Null means this is an ordinary skirmish and
  // nothing should be recruited from it.
  const [story, setStory] = useState<StorySave>(() => loadStory());
  /** HOW MUCH OF THE GAME THE OPPONENT KNOWS — the Arena's only handicap.
   *
   *  The deck ladder was the difficulty dial the Arena shipped with, and it
   *  moves the wrong thing: the easiest list in the game is still piloted by an
   *  opponent that never misses a lethal and never wastes a Special, which is
   *  what a player learning the rules is actually losing to. See `skill.ts`.
   *
   *  Seeded from whether this save has cleared anything, so a fresh install
   *  opens gentle and an established one opens on the opponent it has always
   *  played. Read once — a default that re-derived itself mid-session would
   *  change the fight under a player who had just picked. */
  const [skillAuto, setSkillAuto] = useState<boolean>(() => aiSkillIsAuto());
  const [aiSkill, setAiSkill] = useState<AiSkill>(
    () => loadAiSkill(everCleared(loadStory()).length > 0),
  );
  /** THE RUNG THE PLAYER HAS ACTUALLY EARNED, with any manual pin ignored.
   *
   *  Identical to `aiSkill` while the dial is on Auto, and the two part company
   *  the moment someone pins one — which is exactly when the difference
   *  matters. A pin is a CASUAL setting (see `pinApplies`), so every scored
   *  fight reads this instead and a hand-picked `learning` cannot be carried
   *  into a Gauntlet run, a Streak ladder or the campaign. */
  const [autoRung, setAutoRung] = useState<AiSkill>(
    () => loadAiTrack(everCleared(loadStory()).length > 0).skill,
  );
  /** Which of the four out-of-match destinations is showing. Story keeps its
   *  own `open` flag inside `nav` because the map owns the whole screen when it
   *  is up; the tab just drives it. */
  const [tab, setTab] = useState<Tab>("home");
  /** Home's one sub-screen: the collection, opened from its tile. A boolean
   *  rather than a nav view because it belongs to the Home TAB — leaving for
   *  the Arena and coming back should land on Home, not on whatever was open
   *  over it, so the tab switch below clears it. */
  const [homeCollection, setHomeCollection] = useState(false);
  /** Home's other sub-screen, Achievements — the same shape as the collection. */
  const [homeAchievements, setHomeAchievements] = useState(false);
  /** Home's Training Ground screen (TrainingGround.tsx). */
  const [homeTraining, setHomeTraining] = useState(false);
  /** The lesson being fought while a Training Ground match is on, else null.
   *  Stated rather than derived: a lesson is not a deck in the Arena's chair,
   *  so nothing about the lobby can say that this match is one. */
  const [trainingRun, setTrainingRun] = useState<Lesson | null>(null);
  /** The scripted first battle in progress (ui/tutorial.ts), and where it was
   *  started from: the first-run screen, or the Training Ground's Basics. */
  const [tutorialRun, setTutorialRun] = useState<{ id: TutorialId; from: "first" | "training" } | null>(null);
  const tutDef = tutorialRun ? TUTORIALS[tutorialRun.id] : null;
  // ...and a soft tick when you pick something up, so a tap always answers.
  // ANONYMOUS PLAY EVENTS (net/telemetry.ts): a device's first open — a fresh
  // save or one from before — and one open a day. Read once, at launch.
  useEffect(() => {
    track("first_open", everCleared(story).length === 0 && freePacks(story) > 0 ? "new" : "returning");
    track("day_open");
    // eslint-disable-next-line react-hooks/exhaustive-deps -- launch only
  }, []);
  /** Bumped on every lesson deal, so the coach starts fresh on a refight. */
  const [trainingDeal, setTrainingDeal] = useState(0);
  /** Which Shop economy to open on, when Home sent you there for a reason. */
  const [shopTab, setShopTab] = useState<"packs" | "crafter">("packs");
  /** WHERE YOU ARE IN STORY MODE, as one value — see `story-nav.ts`. This was
   *  nine hooks that were never nine independent facts: the three screens were
   *  two booleans (so `collectionOpen && regionsOpen` was representable and
   *  every render site had to spell out which wins), and a jump from the
   *  collection to a card's source node meant setting four of them in the right
   *  order at the call site. The save itself stays a plain `useState` below —
   *  that is the campaign, not a screen. */
  // Seeded from the SAVE, not from REGIONS[0]. `regionId` is written only by
  // picking a map or jumping to a node, so a cold start always said LEAF — and
  // Home's CONTINUE card reads this. Four regions in, a reload offered
  // "CONTINUE · FOUR SEASONS MEGA FOREST", a full progress bar and "Every node
  // cleared", confidently walking you back into a region you finished hours ago.
  const [nav, navDo] = useReducer(storyNav, lastRegionId(story), initialStoryNav);
  const storyOpen = nav.open;
  const region = REGIONS.find((r) => r.id === nav.regionId) ?? REGIONS[0];
  const storyNode = nav.fightNode;
  const prepNode = nav.prepNode;
  const storyResult = nav.result;
  // Away from a region you hold, the builder may only offer the squad you
  // packed — otherwise a team could be built here out of cards that are a
  // border away, and the squad would only bind at the prep screen. Falls back
  // to the collection when nothing is packed for here, so the builder is never
  // an empty shelf.
  /** The local player's foils, as a set for the board to test against. Derived
   *  from the campaign save even in the Arena: a shiny is yours wherever you
   *  play it, and the Arena deck is drawn from the same cards. */
  const foilIds = useMemo(() => new Set(story.hero?.shiny ?? []), [story.hero?.shiny]);
  /** The foils you have REROLLED (data/foils.ts), card id -> the stat each now
   *  carries. Recorded in the save's gifts ledger, so it is read from there. */
  const myFoilStats = useMemo(() => foilStatsFromLedger(story.gifts), [story.gifts]);
  /** Stamp your rerolled stats onto the seats of a new match that hold YOUR
   *  foils. The foil lists themselves go in through `createInitialState`; the
   *  stats ride beside them on the seat, where `summonCard` reads them. */
  const stampFoilStats = (g: GameState, seats: readonly PlayerId[]) => {
    if (Object.keys(myFoilStats).length === 0) return;
    for (const seat of seats) if (g.players[seat]) g.players[seat].foilStats = { ...myFoilStats };
  };
  /** The foils to hand a new match, by seat.
   *
   *  Hot-seat is why this is a function rather than `{ P1: foils }`: both
   *  chairs are the same person's collection, so both get them. Online is
   *  handled where the host builds the room's seat map — it knows the guest's
   *  too, and the guest plays the state the host broadcasts. */
  const seatFoilsFor = (): Partial<Record<PlayerId, readonly string[]>> => {
    const mine = [...foilIds];
    return twoPlayer ? { P1: mine, P2: mine } : { P1: mine };
  };
  const storyPool = poolForRegion(story, region);
  const storyBuilderOwned = storyPool.length ? storyPool : story.collection;
  const storyUnseen = useMemo(() => new Set(story.unseen ?? []), [story.unseen]);
  // Clamped by the POOL, not by the squad limit. The squad counts only what
  // you carry from ELSEWHERE — the region's own element travels free and is
  // already in the pool — so clamping deck size by it capped a deck at the
  // number of foreigners in it and ignored every local. Standing in PYRO with
  // four Thrones taken, that read "carry up to 20" against a ladder of 22 and
  // a pool far larger, and no amount of progress moved it.
  //
  // `capForNode` dropped this same clamp for the same reason and left a
  // comment saying so; this call site was missed. It now matches `fightCap`,
  // which is the number prep actually fights at.
  // The biggest fight this REGION can ask for, which is what a deck built here
  // should be allowed to fill: the ladder, clamped per node by that node's
  // board, maxed across the region — so a region with a 5x5 set piece in it
  // builds to the set piece. A flat `max(STANDARD_CAP, …)` floor said 20 in
  // Act I while every Act I fight fields 12.
  const storyBuilderCap = Math.min(
    Math.max(...region.nodes.map((n) => playerCapForNode(story, region, n))),
    storyBuilderOwned.length || Number.POSITIVE_INFINITY,
  );
  /** The biggest BOARD this region can ask for, by the same reasoning as the
   *  cap above: a region with a 5x5 set piece in it builds to the set piece.
   *
   *  This was never passed, so the campaign builder defaulted to 4x4 and with
   *  it to a FIVE-spell book — you could not pick the eight a large board
   *  allows, on any node, ever. The Arena builder passed its board and had the
   *  right cap the whole time, which is why it never showed up there. */
  const storyBuilderBoard = Math.max(...region.nodes.map((n) => boardForNode(region, n)));
  /** …UNLESS prep is open on a specific node, in which case build for THAT
   *  fight.
   *
   *  The region-wide figures above are right for the Home and Collection
   *  entrances, where there is no node in mind. Opened from prep there is one,
   *  and the two answers were quietly different: the builder painted a 20-card
   *  squad legal against the region's biggest set piece, and the 12-cap node
   *  you were standing in front of then rendered it over-cap. Same for the
   *  board — an eight-spell book chosen against a 5x5 set piece was silently
   *  trimmed to five by `spellCapForBoard` on arriving at a 4x4 node.
   *
   *  Building for the fight you are looking at is the less surprising of the
   *  two, and it is the only one where the number on screen is the number the
   *  fight will use. */
  const prepRegion = prepNode ? (regionOfNode(prepNode.id) ?? region) : null;
  // Hard's 5x5 fights and border bosses take a full deck whatever the ladder
  // says (`playerCapForNode`), and a builder sized by the ladder would not let
  // that deck be built.
  const builderCap = prepNode && prepRegion
    ? Math.min(
        playerCapForNode(story, prepRegion, prepNode),
        storyBuilderOwned.length || Number.POSITIVE_INFINITY,
      )
    : storyBuilderCap;
  const builderBoard = prepNode && prepRegion ? fightBoardFor(story, prepRegion, prepNode) : storyBuilderBoard;

  // Deck selection = a premade or custom deck (the old two-core pairing is gone).
  // Each side defaults to a different premade so a match is one tap away.
  // Seeded from the STANDARD builds — boardSize starts at 4, and the remap
  // effect below re-points these if the player switches battlefield.
  // ...except YOUR chair, which opens on the squad you last took into an Arena
  // fight on this device (owner's call; `rememberMyDeck` writes it), as long as
  // it is still a premade or a squad you have not deleted.
  const [p1DeckId, setP1DeckId] = useState(() => openingDeck(
    loadArenaPrefs().deck,
    [...PREMADE_DECKS, ...customDecks].map((d) => d.id),
    premadeDecksFor(4)[0].id,
  ));
  const [p2DeckId, setP2DeckId] = useState(premadeDecksFor(4)[1].id);
  // THE THIRD AND FOURTH SEATS (Domination only). They used to be chosen FOR
  // the player — the first two premades not already seated — so a free-for-all
  // was three decks the player could not see and one they could. Seated here
  // like the other two, defaulted to distinct decks off the large shelf (which
  // is the 7x7's shelf too, see `premadeDecksFor`) so a fresh lobby still deals
  // four different armies without anyone touching them.
  const [p3DeckId, setP3DeckId] = useState(premadeDecksFor(5)[2].id);
  const [p4DeckId, setP4DeckId] = useState(premadeDecksFor(5)[3].id);
  // ...and a DOMINATION STREAK's other decks at the table, beside the dealt
  // seat: dealt by the matchmaker, never these pickers (dom-ladder.ts). Null is
  // "not dealt for this table yet", distinct from an empty table — a Domination
  // fight is a duel half the time, and a dealt duel must not be dealt again.
  const [streakExtras, setStreakExtras] = useState<string[] | null>(null);
  // WHAT KIND of AI match this is — a MODE, not a selection buried in the
  // lobby. Three, and they no longer bleed into each other: Casual picks its
  // own fight and scores nothing, Streak climbs the ladder, Gauntlet runs the
  // four seats. A run now survives you playing the other two, which is the
  // reported bug: with a run armed, ANY match advanced it and a loss ENDED it.
  const [arenaGame, setArenaGame] = useState<"casual" | "streak" | "gauntlet" | "draft">("casual");
  /** WHICH SCREEN of the Arena is up — the list, or one way to play — and the
   *  two choices worth carrying between visits. See `arena-nav.ts`. Remembered
   *  on this device, so a returning player lands where they last played. */
  const [arenaPrefs, setArenaPrefs] = useState<ArenaPrefs>(() => loadArenaPrefs());
  const arenaView: ArenaView = arenaPrefs.view;
  /** The settings row, open or shut. Shut again on every screen change: it is
   *  a place you visit, not a state a screen stays in. */
  const [arenaSettingsOpen, setArenaSettingsOpen] = useState(false);
  const gauntletRun = story.gauntlet?.run;
  const draftRun = story.draft;
  /** THE DRAFTED DECK, as a pool entry.
   *
   *  Registering it rather than special-casing the seat is what keeps this
   *  wiring small: the label, the spellbook (absent = derived from its own
   *  elements, which is exactly right for a mixed draft), validation and the
   *  match-start call all go through `deckPool` already, and none of them needs
   *  to learn what a draft is. It exists only while a run is PLAYING, so the
   *  entry cannot be selected out of a picker between runs. */
  /** The finished lineup, playing or over: what "Save squad" keeps. */
  const draftedTeam = draftRun && draftComplete(draftRun) ? draftRun : undefined;
  const draftDeck: CustomDeck | null = draftPlaying(draftRun)
    ? { id: DRAFT_DECK_ID, name: "Your draft", cards: draftRun!.picks, spells: draftRun!.spells }
    : null;
  /** The run is holding YOUR chair — so the lobby must not offer to change it.
   *  Only while the mode is draft AND the run is playing: a draft parked while
   *  you play Casual leaves your own deck yours, the same way it leaves the
   *  opponent chair alone. */
  const draftOwnsMySeat = arenaGame === "draft" && !!draftDeck && !onlineMode && !twoPlayer;
  /** The event being fought, DERIVED from the opponent seat rather than stored.
   *
   *  Storing it would mean owning a lifecycle — set it on the Home tap, clear it
   *  on leaving, on picking another deck, on settling — and every one of those
   *  is a chance for the flag and the seat to disagree about which fight this
   *  is. The deck in the chair already answers the question, and it answers it
   *  correctly for free: pick any other deck and this goes null on its own. */
  const eventRun: GameEvent | null = eventForDeck(p2DeckId) ?? null;

  // ── REPLAYS + MATCH HISTORY (owner's call, 2026-10-02) ────────────────────
  // Every state that lands on screen is shown to the recorder, which keeps the
  // match's recipe (ui/replay-recorder.ts). When the match ends it is saved to
  // the history with its replay; online matches are listed without one, since
  // the other player's moves arrive as finished states, not as steps.
  const recorderRef = useRef(new MatchRecorder());
  const savedMatchRef = useRef(0);
  /** The id the match just finished was saved under (the result screen's
   *  "Watch replay"), or null. */
  const [lastMatchId, setLastMatchId] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [watching, setWatching] = useState<{ replay: Replay; meta: ReplayMeta } | null>(null);
  useEffect(() => {
    if (!started) return;
    const rec = recorderRef.current;
    rec.observe(game);
    if (online) rec.markUnreplayable();
    if (tutorialRun) return; // a lesson on rails, not a match for the history
    if (game.phase !== "gameover" || !game.win || savedMatchRef.current === rec.matchNo) return;
    savedMatchRef.current = rec.matchNo;
    const me: PlayerId = online?.myId ?? "P1";
    const ranked = Object.values(game.stats.byCard).sort((a, b) => mvpScore(b) - mvpScore(a));
    const mode = trainingRun ? `Training · ${trainingRun.title}`
      : storyNode ? `Story · ${storyNode.name}`
      : eventRun ? eventRun.name
      : online ? "Online"
      : twoPlayer ? "Hot seat"
      : game.domination ? "Domination"
      : "Arena";
    const id = newMatchId();
    const names = { ...((online ? seatNames : introNames) ?? {}) };
    const replay = rec.finish(game);
    if (replay) replay.meta = { title: mode, names, me };
    saveMatch({
      id, at: Date.now(), mode, names,
      me, winner: game.win.winner, by: game.win.by, rounds: game.round,
      mvp: ranked[0] && mvpScore(ranked[0]) > 0 ? ranked[0].name : undefined,
      replayable: replay !== null,
    }, replay);
    setLastMatchId(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the labels are read at the moment the match ends
  }, [game, started]);
  const watchMatch = (id: string) => {
    const r = loadReplay(id);
    if (r) setWatching({ replay: r, meta: r.meta ?? { title: "Last match", me: online?.myId ?? "P1" } });
  };
  /** DOES A HAND-PICKED RUNG APPLY TO THIS FIGHT? Casual only.
   *
   *  Casual is the sandbox — an opponent you chose, a deck you chose, nothing
   *  scored — and the same argument `startGate` already makes about letting an
   *  unfinished squad through there applies to letting a chosen difficulty
   *  through it. Streak, Gauntlet and Draft are not that: they pay shards, move
   *  a ladder and end runs, and a rung the player set for themselves would stop
   *  two players' streaks — or two of their own runs — meaning the same thing.
   *  An EVENT is not casual either, whatever the lobby happens to be set to: a
   *  Void Trial is a designed encounter reached from Home and it keeps its own
   *  shape.
   *
   *  THE DIAL ITSELF STILL APPLIES EVERYWHERE. What is refused here is only the
   *  PICKING of it — a scored fight is played at the rung the player has
   *  actually earned (`autoRung`), which is the whole point of there being one
   *  to earn. */
  const pinApplies = arenaGame === "casual" && !eventRun;
  /** The rung THIS match is seated at. */
  const matchSkill: AiSkill = pinApplies ? aiSkill : autoRung;
  /** How the opponent seat's opening is scripted: an event carries its own, an
   *  elite premade carries the rung's. A NUMBER is a depth of cheapest cards; a
   *  LIST names the exact cards to hoist (Void Trials, whose formation is the
   *  expensive half of a padded deck). One value so the match-start call has a
   *  single thing to pass, and so a deck that is somehow both cannot script the
   *  seat twice. */
  const scriptedP2: number | readonly string[] | undefined =
    eventRun?.scriptedOpening ?? scriptedOpeningFor(p2DeckId);
  /** The rung a new run is dealt from — PICKED, on its own control.
   *
   *  It used to be `tierOf(p2DeckId) ?? "mid"`: read off whichever deck happened
   *  to be sitting in the opponent chair. That was already oblique — nothing
   *  said the seat was steering the difficulty — and it stopped working
   *  entirely once the chair was locked, which it has to be, because a mode
   *  that deals your opponents cannot also let you choose them.
   *
   *  So difficulty is the one thing gauntlet mode DOES ask you, and it asks it
   *  outright. Clamped to the rungs this board actually has. */
  const [runTierPick, setRunTierPick] = useState<DeckTier>("mid");
  const runTier: DeckTier = tiersFor(boardSize).includes(runTierPick) ? runTierPick : "mid";
  /** The Gauntlet's current seat, when a run is live. While it is, the AI's
   *  deck is not the player's to set — that is the whole point of a run. */
  const gauntletSeat =
    // vs-AI only. A run left open and then a switch to hot-seat or online used
    // to leave the other seat locked to "GAUNTLET · SEAT 1" with no panel on
    // screen to explain it or to give the run up — a dead control and a lie
    // about what you were about to play.
    // An event is not a seat. A run left open used to seize the opponent chair
    // unconditionally, so tapping the Home event card while one was live handed
    // you the gauntlet deck instead — and then settled the result against the
    // run. An event does not touch the run, in either direction.
    // And only in GAUNTLET MODE. A run is a thing you can walk away from and
    // come back to now, so while you are in Casual or Streak the run is parked:
    // it neither fills the opponent chair nor is scored by what happens in it.
    arenaGame === "gauntlet" && arenaMode === "ai" && !eventRun && gauntletRun && !runOver(gauntletRun)
      ? nextSeat(gauntletRun, boardSize)
      : null;
  /** THE RUN OWNS THE OPPONENT DECK while it is live.
   *
   *  `gauntletSeat` used to drive only the seat's label and its lock, and
   *  nothing re-pointed `p2DeckId` — so a run advanced its counter, the flag
   *  read "SEAT 2", and you fought the seat-1 deck again. Four times, with the
   *  label contradicting the deck name printed directly under it.
   *
   *  Keyed on the ID rather than the object: `nextSeat` looks the deck up
   *  fresh each render, so depending on the object would re-run every time.
   *  Also the single place the run sets the seat — starting a run no longer
   *  sets it by hand, because two writers is how they drift apart. */
  const gauntletSeatId = gauntletSeat?.id ?? null;
  useEffect(() => {
    if (gauntletSeatId && gauntletSeatId !== p2DeckId) setP2DeckId(gauntletSeatId);
  }, [gauntletSeatId, p2DeckId]);
  /** A DOMINATION TABLE's other decks, beside the seat, in the scored mode on
   *  screen: the run's stored table for a gauntlet seat, the matchmaker's deal
   *  for a streak fight, and none anywhere else — a duel, a casual game, or a
   *  run left parked. The picker seats (P3/P4) are casual Domination's alone. */
  const ladderExtras: string[] = gauntletSeat
    ? seatExtras(gauntletRun, boardSize).map((d) => d.id)
    : arenaGame === "streak" && arenaMode === "ai" && !eventRun && boardSize === DOMINATION_7X7.boardSize
      ? streakExtras ?? []
      : [];
  /** The draft's opponent, dealt from the rung its win count has earned.
   *
   *  Gated exactly like `gauntletSeat` above, and for the same reasons written
   *  there: vs-AI only, never over an event, and only while the mode is the one
   *  the run belongs to — so a draft parked mid-run neither seizes the opponent
   *  chair nor is scored by whatever you play instead. */
  // Read off the run rather than rolled here: a roll evaluated during render
  // re-rolls on every render, and the opponent would change while you looked at
  // it. `recordDraftResult` deals the next one as it scores the last.
  const draftSeat = arenaGame === "draft" && arenaMode === "ai" && !eventRun && draftPlaying(draftRun)
    ? PREMADE_DECKS.find((d) => d.id === draftRun!.seat) ?? null
    : null;
  const draftSeatId = draftSeat?.id ?? null;
  useEffect(() => {
    if (draftSeatId && draftSeatId !== p2DeckId) setP2DeckId(draftSeatId);
  }, [draftSeatId, p2DeckId]);
  // A PLAYING RUN ALWAYS HAS A SEAT, and this is what guarantees it. Two ways
  // it can be without one: a run saved before the seat was dealt at all (phase
  // 3 wrote no `seat`), or a stored id that no longer names a premade. Either
  // way the run would sit in the lobby with no opponent and no way to get one,
  // which is a dead save rather than a bad match. Re-dealing costs nothing and
  // fixes both.
  useEffect(() => {
    if (arenaGame !== "draft" || !draftPlaying(draftRun)) return;
    if (PREMADE_DECKS.some((d) => d.id === draftRun!.seat)) return;
    setStory((prev) => {
      if (!draftPlaying(prev.draft)) return prev;
      const next = { ...prev, draft: dealDraftSeat(prev.draft!) };
      if (next.draft === prev.draft) return prev;
      saveStory(next);
      return next;
    });
  }, [arenaGame, draftRun]);
  // ...and the drafted deck takes YOUR chair while its run is live, for the
  // same reason: a run deals both seats or it is not a run.
  useEffect(() => {
    if (draftDeck && arenaGame === "draft" && p1DeckId !== DRAFT_DECK_ID) setP1DeckId(DRAFT_DECK_ID);
  }, [draftDeck, arenaGame, p1DeckId]);
  /** Levels earned but not yet shown, or null.
   *
   *  Read straight off the save every render rather than latched into state:
   *  the level is derived from the collection, so the only honest source is the
   *  save itself, and a latch would need clearing on every path that changes it
   *  (a pack, a boss, a story clear, a restore). `claimLevelUp` writes the mark
   *  it just paid, so this goes null on its own the moment it is collected. */
  const levelUp = useMemo(() => pendingLevelUp(story), [story]);
  /** True while the Shop is tearing or revealing a pack. Reported by the Shop
   *  rather than inferred here, because "the shop screen is open" is not the
   *  same question — you can stand in the shop for a minute after the cards are
   *  turned, and the level-up should not wait for you to leave. */
  const [packBusy, setPackBusy] = useState(false);
  /** ONE POPUP AT A TIME (owner, 2026-10-04): the level-up waits for the pack
   *  reveal, and for the match and its result screen to be closed. It used to
   *  land on top of the story result the moment a fight was won. */
  const showLevelUp = Boolean(levelUp && !packBusy && !started && !storyResult);
  /** THE FIRST ONE IS A LINE, NOT A CARD. Between the first win and the first story
   *  fight a new player met a victory card, the pack tally and then a level-up card
   *  for the five levels the pack itself paid (owner asked for fewer popups in a
   *  row). On a save that has never cleared a node the level-up is paid and
   *  announced as a toast (`LevelToast`); every later one keeps its full card, and
   *  one that carries a free pack always does. */
  const quietLevel = Boolean(levelUp && levelUp.packs === 0 && everCleared(story).length === 0 && !tutorialRun);
  const [levelNote, setLevelNote] = useState<{ to: number; shards: number } | null>(null);
  useEffect(() => {
    if (!showLevelUp || !levelUp || !quietLevel) return;
    claimLevel();
    playLevelUp();
    setLevelNote({ to: levelUp.to, shards: levelUp.shards });
  }, [showLevelUp, quietLevel]); // eslint-disable-line react-hooks/exhaustive-deps

  /** ACHIEVEMENTS EARNED WHILE PLAYING, queued for the toast.
   *
   *  Whatever is claimable at boot is taken as already known — a veteran
   *  opening the build this shipped in has a dozen, and the Home tile's count
   *  says so without a dozen toasts. After that, anything that newly becomes
   *  claimable is queued, whatever moved it: a fight, a pack, a craft, a cloud
   *  restore. The queue is shown as ONE toast (the first named, the rest
   *  counted), so even a restore that unlocks twenty is a single line. */
  const claimableKey = useMemo(() => claimableAchievements(story).map((a) => a.id).join(","), [story]);
  const achAnnounced = useRef<Set<string> | null>(null);
  const [achToast, setAchToast] = useState<string[]>([]);
  useEffect(() => {
    const ids = claimableKey ? claimableKey.split(",") : [];
    const known = achAnnounced.current;
    if (!known) { achAnnounced.current = new Set(ids); return; }
    const fresh = ids.filter((id) => !known.has(id));
    if (!fresh.length) return;
    for (const id of fresh) known.add(id);
    setAchToast((q) => [...q, ...fresh]);
  }, [claimableKey]);
  /** The queue less anything claimed since it was queued — a toast held
   *  behind a screen must not come up for a reward already collected. */
  const achToastIds = useMemo(() => {
    const still = new Set(claimableKey.split(","));
    return achToast.filter((id) => still.has(id));
  }, [achToast, claimableKey]);

  /** The account panel (email sign-in + cloud save). */
  const [accountOpen, setAccountOpen] = useState(false);
  const [accountEmail, setAccountEmail] = useState<string | null>(null);
  useEffect(() => {
    // Imported here rather than at the top of the file: `net/account` builds a
    // Supabase client on load, and whether someone is signed in is not needed
    // to draw the first frame — the email appears a moment after it.
    //
    // And usually NOT AT ALL: supabase-js keeps its session in localStorage
    // under `sb-<project>-auth-token`, so no such key means there is nobody to
    // look up and the 204 KB SDK is never fetched. The hash/search test is the
    // other way a session can exist — a just-clicked email link carries its
    // tokens in the URL, and the same shapes `arrivedFromEmailLink` matches,
    // so a failed link still loads the module and reports itself.
    const hasSession = (() => {
      try {
        return Object.keys(localStorage).some((k) => k.startsWith("sb-") && k.endsWith("-auth-token"));
      } catch {
        return true; // storage blocked: fall back to asking properly
      }
    })();
    const fromLink = /access_token=|refresh_token=|type=(magiclink|signup|recovery)|error_code=|error_description=/
      .test(window.location.hash + window.location.search);
    if (!hasSession && !fromLink) return;
    let stop: (() => void) | undefined;
    let dead = false;
    void import("../net/account").then((account) => {
      if (dead) return;
      void account.currentUser().then((u) => setAccountEmail(u?.email ?? null));
      stop = account.onAuthChange((u) => setAccountEmail(u?.email ?? null));
    });
    return () => {
      dead = true;
      stop?.();
    };
  }, []);

  // Cloud autosave for a signed-in device (cloud-autosave.ts).
  useCloudAutosave();

  // ── THE FOIL MARKET: collecting what you are owed ──────────────────────────
  // A sale, a returned foil or a purchase is recorded on the server; this
  // applies it to the save (data/market.ts `applySettlements`, once per
  // listing), SAVES, and only then tells the server it is done — so a crash in
  // between is retried next time, never lost or paid twice. Runs when a
  // signed-in player opens the game and after every Market action. Loaded on
  // demand, like the account module, to keep it out of the first download.
  const [marketNotes, setMarketNotes] = useState<string[]>([]);
  const marketStoryRef = useRef(story);
  marketStoryRef.current = story;
  const marketSettling = useRef(false);
  const runMarketSettle = useCallback(async () => {
    if (marketSettling.current) return;
    marketSettling.current = true;
    try {
      const [net, rules] = await Promise.all([import("../net/market"), import("../data/market")]);
      const owed = await net.pendingSettlements();
      if (!owed.ok || owed.value.length === 0) return;
      const r = rules.applySettlements(marketStoryRef.current, owed.value);
      if (r.save !== marketStoryRef.current) {
        marketStoryRef.current = r.save;
        setStory(r.save);
        saveStory(r.save);
      }
      await net.ackSettlements(owed.value.map((s) => s.id));
      if (r.notes.length) setMarketNotes((n) => [...n, ...r.notes]);
    } finally {
      marketSettling.current = false;
    }
  }, []);
  useEffect(() => {
    if (accountEmail) void runMarketSettle();
  }, [accountEmail, runMarketSettle]);

  /** Which seat the deck sheet is filling, or null when it is shut. */
  const [pickSeat, setPickSeat] = useState<"p1" | "p2" | "p3" | "p4" | null>(null);
  // Premade builds sized for the CHOSEN battlefield — a 30-card large build must
  // never show up in a 4x4 picker, and vice versa.
  const modePremades = premadeDecksFor(boardSize);
  /** …and YOUR squads, same filter. The premades have been board-filtered
   *  since they shipped; the half a player actually scrolls was not, so a
   *  4x4 lobby listed every 30-card build under "30/18 — not legal yet".
   *  A deck that is merely UNFINISHED for THIS board still shows — see
   *  `customDecksFor`. */
  const modeCustoms = customDecksFor(customDecks, boardSize);
  /** YOUR SIDE FIELDS WHAT YOU OWN (owner, 2026-10-22).
   *
   *  The premades are the opposition's decks — every rung the Arena, the
   *  Gauntlet and the matchmaker pit you against — and they stay exactly that.
   *  What changed is your seat: it lists your squads, and a squad built before
   *  the collection was the pool says which cards are not yours instead of
   *  failing at the start button.
   *
   *  A DRAFT is the deliberate exception and always was: its whole premise is
   *  fielding cards you were dealt rather than ones you own, so a draft seat
   *  never asks this question (see `ownedGate`). */
  const unfieldableSquads = useMemo(() => {
    const owned = story.collection;
    const out = new Map<string, string>();
    for (const d of customDecks) {
      const r = squadUsableIn({ id: d.id, name: d.name, cards: d.cards }, { owned });
      if (!r.ok && r.missing.length) out.set(d.id, `${r.reason} — ${r.missing.slice(0, 3).map((id: string) => getDef(id).name).join(", ")}${r.missing.length > 3 ? "…" : ""}`);
    }
    return out;
  }, [customDecks, story.collection]);
  // Selectable decks = those + the player's own custom decks. Custom decks have
  // no board size of their own and are offered in both modes; the engine never
  // enforces deck length at match start, so a short deck simply runs out sooner.
  // Event decks are in the RESOLVER but never in a picker — `modePremades` and
  // `customDecks` are what the deck sheet is handed, and this list is not one of
  // them. Without them here the event seat resolved through the `?? modePremades[0]`
  // fallback and you fought Inferno Blitz under the event's name.
  const deckPool: CustomDeck[] = [...modePremades, ...customDecks, ...EVENT_DECKS, ...(draftDeck ? [draftDeck] : [])];
  // Resolve a side's card list / label; fall back to the first premade, logged,
  // if a selection ever goes missing (e.g. a custom deck deleted mid-session).
  const deckInSeat = (deckId: string): CustomDeck => seatedDeck(deckId, deckPool, modePremades[0]);
  const resolveDeckCards = (deckId: string): string[] => deckInSeat(deckId).cards;
  // A deck's hand-picked spellbook. `undefined` is passed through UNCHANGED so
  // the engine can tell "this deck never picked spells" (derive from elements)
  // from "it picked none" (play with none). Flattening both to [] here is what
  // gave a spell-less deck the whole elemental set in battle.
  const resolveDeckSpells = (deckId: string): string[] | undefined => deckInSeat(deckId).spells;

  // MOVED DOWN from the top of the component, because the Arena's battle
  // playlist is built from the decks in the seats and those are declared here.
  // Nothing else about it changed.
  // Background music. A story region owns the sound for BOTH its map and its
  // battles, so the region reads as a place rather than a series of fights; a
  // story battle therefore keeps its region theme instead of dropping to Rival.
  // Everything outside Story Mode is the old menu/battle pair.
  const storyRegionId = storyNode ? regionOfNode(storyNode.id)?.id : storyOpen ? region.id : undefined;
  // Elements play IN THE FIGHT, and only there — the playlist is the elements
  // actually on the table, so a match sounds like the decks in it. Everything
  // outside a match keeps Growth, the Arena lobby included: it briefly cycled
  // all eight there, which made the menu theme something you only heard on the
  // way past and turned a screen you are meant to leave into a jukebox.
  //
  // Built from the deck ids rather than from `game`, which holds only what has
  // been summoned so far — the music would arrive one element at a time as
  // cards hit the board, and change under the player mid-match.
  const musicTrack: MusicTrack | MusicTrack[] =
    (storyRegionId ? REGION_TRACK[storyRegionId] : undefined) ??
    (started && game.phase !== "gameover"
      ? battlePlaylist(resolveDeckCards(p1DeckId), resolveDeckCards(p2DeckId))
      : "menu");
  const { muted: musicMuted, mode: soundMode, toggle: toggleMusic } = useGameMusic(musicTrack);
  /** The deck the LOCAL player holds. Online, a guest sits in the P2 seat, so
   *  "your deck" is not always P1's — the versus card must not show the host's
   *  deck as yours. */
  const mySeatDeckId = onlineMode && onlineRole === "guest" ? p2DeckId : p1DeckId;
  const deckLabel = (deckId: string): string => deckInSeat(deckId).name;
  // Refreshed every render so the room callbacks never deal a stale deck — see
  // `deckNowRef`. Cheap: three lookups against an array already in memory.
  deckNowRef.current = {
    id: mySeatDeckId,
    cards: resolveDeckCards(mySeatDeckId),
    spells: resolveDeckSpells(mySeatDeckId),
    name: deckLabel(mySeatDeckId),
  };

  /** The battlefield is the RUN's while one is live — it was dealt for a board
   *  and pays that board's rate. */
  // A run OWNS the battlefield it was dealt for, and a draft owns it hardest: a
  // run drafted on 4x4 holds eighteen cards and the big board wants thirty, so
  // a size change mid-run does not make the match harder, it makes the deck
  // illegal.
  const draftLocked = arenaGame === "draft" && !!draftRun && !draftRunOver(draftRun);
  const boardLocked = (arenaGame === "gauntlet" && !!gauntletRun && !runOver(gauntletRun)) || draftLocked;
  const runBoard = gauntletRun && !runOver(gauntletRun) ? boardOfRun(gauntletRun) : null;
  useEffect(() => {
    // Coming back to a run started on the other board, the lobby would show the
    // run's seats against the wrong field until you noticed. It snaps.
    if (arenaGame === "gauntlet" && runBoard && runBoard !== boardSize) setBoardSize(runBoard);
    if (draftLocked && draftRun!.board !== boardSize) setBoardSize(draftRun!.board);
  }, [arenaGame, runBoard, boardSize, draftLocked, draftRun]);

  /** MAY THIS MATCH START, and if not, what is wrong.
   *
   *  Two rules, both from the same principle: a mode that picks your opponent
   *  is a CHALLENGE, and a challenge you can bend the terms of is a sandbox
   *  wearing a challenge's name.
   *
   *    THE FORMAT. A 5x5 squad is thirty cards and a 4x4 squad is eighteen; the
   *    engine enforces neither, so a thirty-card squad would happily walk into a
   *    4x4 gauntlet with twelve extra cards of depth. Blocked in Streak and
   *    Gauntlet. Casual only WARNS — an unfinished squad against a deck you
   *    chose yourself is a sandbox, and that is what casual is for.
   *
   *    THE OPPONENT. Streak and Gauntlet do not start "a normal match". The
   *    seat is dealt, and with no run lined up there is nothing to fight yet —
   *    the button says so rather than quietly starting a fight that scores
   *    nothing against a deck you picked.
   *
   *  Online and hot-seat are neither: the other seat is a person. */
  /** A SAVED PREMADE IS NOT A SQUAD ANY MORE. Arena prefs from before this
   *  change hold one, and the player should find their own team selected rather
   *  than a refusal they did not cause. Only when they have a fieldable squad
   *  to move to: with none, the refusal is the honest state and the picker's
   *  "Build a new squad" is one tap from it. */
  useEffect(() => {
    if (onlineMode || storyNode || draftSeat || eventRun) return;
    if (!PREMADE_DECKS.some((d) => d.id === p1DeckId)) return;
    const mine = modeCustoms.find((d) => d.cards.length > 0 && !unfieldableSquads.has(d.id));
    if (mine) setP1DeckId(mine.id);
  }, [p1DeckId, modeCustoms, unfieldableSquads, onlineMode, storyNode, draftSeat, eventRun]);
  const myDeckCheck = validateDeck(resolveDeckCards(mySeatDeckId), boardSize);
  /** A LOANER SEAT (owner, 2026-12-10). A new save owns six cards and a squad
   *  is eighteen, so "your side fields what you own" shut every new player out
   *  of the Arena. In a casual fight, until they have a legal squad of their
   *  own, the premades are lent — the fight plays the same and pays nothing
   *  (no shards, no achievements, no daily goals; see the settle effect). */
  const loanerOpen = loanerOffered({
    casual: arenaGame === "casual" && !onlineMode && !twoPlayer && !storyNode && !eventRun && !draftSeat,
    squads: modeCustoms.map((d) => ({ cards: d.cards, fieldable: !unfieldableSquads.has(d.id) })),
    legal: (cards) => validateDeck(cards as string[], boardSize).ok,
  });
  const onLoaner = loanerOpen && PREMADE_DECKS.some((d) => d.id === mySeatDeckId);
  const startGate: { ok: boolean; why?: string; warn?: string } = (() => {
    if (onlineMode || twoPlayer || storyNode) return { ok: true };
    const challenge = arenaGame === "gauntlet" || arenaGame === "streak" || arenaGame === "draft";
    // OWNERSHIP, BEFORE SIZE. The rule is pure (`seatRefusal`): a premade is
    // the opposition's deck whatever your collection covers, and a squad
    // holding cards you have not earned NAMES them — which is the difference
    // between a rule and a wall. A draft is dealt cards you do not own (that
    // is the mode) and an event is a designed encounter, so neither is asked.
    const refusal = seatRefusal({
      cards: resolveDeckCards(mySeatDeckId),
      owned: story.collection,
      premade: PREMADE_DECKS.some((d) => d.id === mySeatDeckId),
      exempt: !!draftSeat || !!eventRun,
      loaner: onLoaner,
      nameOf: (id) => getDef(id).name,
    });
    if (refusal) return { ok: false, why: refusal };
    if (challenge && !myDeckCheck.ok) {
      return {
        ok: false,
        why: `Your squad is not a ${boardSize}×${boardSize} squad — ${myDeckCheck.reason?.toLowerCase()}`,
      };
    }
    if (arenaGame === "gauntlet" && (!gauntletRun || runOver(gauntletRun)))
      return { ok: false, why: "Line up a gauntlet above to begin a run." };
    // Draft has one more state than the others: a run that exists but is still
    // CHOOSING has no deck to seat yet, so it needs its own sentence rather
    // than falling through to "your squad is not a 4x4 squad".
    if (arenaGame === "draft" && !draftRun)
      return { ok: false, why: "Draft a squad above to begin a run." };
    if (arenaGame === "draft" && !draftComplete(draftRun!))
      return { ok: false, why: `Finish your draft — ${draftSize(draftRun!) - draftRun!.picks.length} picks left.` };
    if (arenaGame === "draft" && draftRunOver(draftRun))
      return { ok: false, why: "That run is over. Draft again above." };
    return { ok: true, warn: myDeckCheck.ok ? undefined : myDeckCheck.reason };
  })();

  /** THE ONE THING A MODE SCREEN ASKS YOU TO DO NEXT, and where it always is.
   *
   *  Gauntlet, Draft and Online each used to put their real action mid-screen —
   *  "Line up", "Draft a squad", "Create room" — and leave a disabled button at
   *  the bottom saying to go and press it. The bottom button IS that action now,
   *  whatever it is, so the next step is always in the same place and never
   *  greyed out for a reason written somewhere else. Null where a screen's
   *  actions live on it: the list, and an online lobby. */
  const shards = story.hero?.shards ?? 0;
  const arenaPrimary: {
    label: string; onClick?: () => void; disabled?: boolean; gold?: boolean; start?: boolean;
  } | null = (() => {
    if (arenaView === "hub") return null;
    if (onlineMode) {
      if (online) return null;
      return {
        label: onlineRole === "host" ? "Create room" : "Join room",
        onClick: onlineRole === "host" ? hostCreateRoom : guestJoinRoom,
        disabled: !onlineConfigured,
      };
    }
    if (arenaView === "gauntlet" && !eventRun && (!gauntletRun || runOver(gauntletRun)))
      return { label: `Line up the ${TIER_LABEL[runTier]} gauntlet`, onClick: lineUpGauntlet, gold: true };
    // A FINISHED DRAFT is not a dead end: "Draft again" replaces it in the same
    // write that pays for the next one, and a player short of the entry can
    // still close it — the button never points at a panel instead of acting.
    if (arenaView === "draft" && !eventRun && (!draftRun || draftRunOver(draftRun))) {
      if (shards >= DRAFT_ENTRY)
        return { label: `${draftRun ? "Draft again" : "Begin a draft"} · ${DRAFT_ENTRY} shards`, onClick: beginDraft, gold: true };
      return draftRun
        ? { label: "Close the run", onClick: clearDraft }
        : { label: `Needs ${DRAFT_ENTRY} shards — you have ${shards}`, disabled: true };
    }
    // One button, very different commitments: with a run armed this begins a
    // GAUNTLET SEAT, and a loss ends four matches' progress — so the label
    // names which fight you are agreeing to, and where you are in it.
    const gauntletLive = arenaGame === "gauntlet" && !!gauntletRun && !runOver(gauntletRun) && !eventRun;
    return {
      label: !startGate.ok
        ? startGate.why ?? "Not ready"
        : gauntletLive
          ? `Start Gauntlet · Seat ${gauntletRun!.won + 1} of ${gauntletRun!.seats.length}`
          : arenaGame === "streak"
            ? `Start Streak Match · ${TIER_LABEL[tierForStreak(story.ladder?.streak ?? 0, boardSize)]}`
            : arenaGame === "draft" && draftSeat
              ? "Start Draft Match"
              : "Start Match",
      onClick: startArenaMatch,
      disabled: !startGate.ok,
      gold: gauntletLive,
      start: true,
    };
  })();
  /** What the Arena's list says about each mode right now — see `hubBadge`. */
  const hubStatus: HubStatus = {
    streak: story.ladder?.streak ?? 0,
    rung: TIER_LABEL[tierForStreak(story.ladder?.streak ?? 0, arenaPrefs.duel)],
    gauntlet: !gauntletRun ? null
      : runOver(gauntletRun) ? "over"
        : { seat: gauntletRun.won + 1, of: gauntletRun.seats.length },
    draft: !draftRun ? null
      : !draftComplete(draftRun) ? { picksLeft: picksLeft(draftRun) }
        : draftRunOver(draftRun) ? "over"
          : { wins: draftWins(draftRun), livesLeft: DRAFT_LOSSES - draftLosses(draftRun) },
    shards,
    draftCost: DRAFT_ENTRY,
    roomOpen: !!online,
    // What this save has not opened yet (unlocks.ts): dimmed or hidden rows.
    ...arenaLocks(story),
  };
  /** The settings row's one line: the battlefield, and who decides the AI. */
  const arenaSettingsSummary = [
    arenaView === "domination" ? null : BOARD_LABEL[boardSize as ArenaBoard]?.size,
    pinApplies
      ? (skillAuto ? "AI adapts to you" : `AI: ${SKILL_PROFILES[aiSkill].name}`)
      : eventRun ? "Difficulty set by this encounter" : `AI: ${SKILL_PROFILES[matchSkill].name}, earned`,
  ].filter(Boolean).join(" · ");

  /** THE FIGHT ALREADY LINED UP, for the win screen.
   *
   *  Streak and Gauntlet both deal their own next opponent, so the moment a
   *  match ends there is a real, named, already-seated fight waiting. Showing
   *  it on the result screen is what turns "the mode picked for you" from a
   *  thing that happens to you into a thing you agree to — and it is the only
   *  place where leaving is offered as an equal option to continuing, which is
   *  what makes a saved run mean anything.
   *
   *  Null in every other case: story battles settle their own way, events are
   *  fought once, and two of the three Arena modes have nothing queued. */
  /** The seat's deck, and how many more share its table — "Stormcall + 2 more". */
  const tableLabel = (id: string, extras: readonly string[]) =>
    extras.length ? `${deckLabel(id)} + ${extras.length} more` : deckLabel(id);
  const nextUp: NextUp | null = (() => {
    if (storyNode || eventRun || twoPlayer || onlineMode || trainingRun || tutorialRun) return null;
    if (game.phase !== "gameover") return null;
    const elements = [...new Set(resolveDeckCards(p2DeckId).map((id) => getDef(id).element))];
    const foes = 1 + ladderExtras.length;
    if (arenaGame === "gauntlet") {
      const run = gauntletRun;
      // A finished run has nothing next — the panel in the lobby says what
      // happened, and this would be a button to fight a seat that does not
      // exist. Only a LIVE run queues a seat.
      if (!run || runOver(run)) return null;
      return {
        flag: `GAUNTLET · SEAT ${run.won + 1} OF ${run.seats.length}${foes > 1 ? ` · ${foes} OPPONENTS` : ""}`,
        label: tableLabel(p2DeckId, ladderExtras),
        elements,
        sub: `${run.seats.length - run.won} left · clear the run for ${runRewardOf(run)} shards. `
          + "A loss ends it.",
        goLabel: `Fight seat ${run.won + 1}`,
        leaveLabel: "Leave — run is saved",
        onGo: startArenaMatch,
      };
    }
    if (arenaGame === "streak") {
      const streak = story.ladder?.streak ?? 0;
      const tier = tierForStreak(streak, boardSize);
      const pay = tableWinPay(SHARDS_PER_WIN.arena
        + recordLadderMatch({ streak, best: streak }, { won: true, tier, boardSize }).bonus, boardSize, foes);
      return {
        flag: streak > 0 ? `STREAK · ${streak} IN A ROW` : "STREAK · NEXT UP",
        label: tableLabel(p2DeckId, ladderExtras),
        elements,
        sub: `${TIER_LABEL[tier]} rung${foes > 1 ? ` · ${foes} opponents` : ""} · a win pays ${pay} shards`
          + (streak > 0 ? ` · a loss drops you to ${TIER_LABEL[tierForStreak(afterMatch(streak, false, boardSize), boardSize)]}` : ""),
        goLabel: "Fight next opponent",
        leaveLabel: "Leave the streak",
        onGo: startArenaMatch,
      };
    }
    return null;
  })();

  // Switching battlefield re-points a premade selection at the same archetype's
  // build for the new size (Inferno Blitz 4x4 <-> Inferno Blitz 5x5) rather than
  // dumping the player back to the first deck. Custom decks are left alone.
  useEffect(() => {
    const remap = (id: string): string => {
      if (modePremades.some((d) => d.id === id)) return id;
      if (customDecks.some((d) => d.id === id)) return id;
      // An event deck is sized for ONE board and has no sibling build to swap
      // to. It also arrives together with a `setBoardSize`, so this effect fires
      // immediately after Home seats it — and without this line the lookup for
      // a non-existent `…_5` variant fell through to `modePremades[0]` and threw
      // the event opponent away between the tap and the match.
      if (EVENT_DECKS.some((d) => d.id === id)) return id;
      const base = id.endsWith("_5") ? id.slice(0, -2) : id;
      // 7 shares the large board's builds — see premadeDecksFor.
      const want = boardSize >= 5 ? `${base}_5` : base;
      return modePremades.some((d) => d.id === want) ? want : modePremades[0].id;
    };
    setP1DeckId(remap);
    setP2DeckId(remap);
    // modePremades is derived from boardSize; depending on it directly would
    // re-run every render since it's a fresh array each time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boardSize, customDecks]);

  // The human who must act right now (null while an AI acts or a phase
  // animates). `view` holds the last active human so the hand/pools/labels
  // don't flicker between turns; in vs-AI mode it's always P1.
  // Whose input the game needs; online, I only act on MY turn (else null).
  const actor = started ? needsInput(game) : null;
  // In the tutorial both seats are "human" so the script can play the enemy;
  // the screen still only ever acts, and looks, as P1.
  const me = online ? (actor === online.myId ? online.myId : null)
    : tutorialRun ? (actor === "P1" ? "P1" : null)
    : actor;
  const [viewSide, setViewSide] = useState<PlayerId>("P1");
  // THE SOUND OF A MATCH: a thud when a card lands, a crack when one is hit, glass
  // when one falls, two soft notes when the move comes back to you — read off the
  // state diff (match-sounds.ts), so it covers the player, the AI, an online
  // opponent and the scripted lessons alike.

  /** TELL THE DIAL HOW THAT WENT — see `recordSkillMatch` in engine/skill.ts.
   *
   *  A no-op while the player has pinned a rung by hand; `recordAiMatch` owns
   *  that check so neither caller has to remember it. It hands back the rung
   *  for the NEXT match, which is put straight into state — the Arena's picker
   *  reads it, and the next `createInitialState` stamps it onto the game.
   *
   *  ONE funnel for both settle points, because what COUNTS is the whole
   *  signal and two copies of that judgement is two chances to disagree about
   *  it. What counts is: a match the AI actually played with the dial on.
   *  Everything excluded here is excluded because it would LIE to the tracker
   *  rather than because it does not matter. */
  const reportSkillMatch = useCallback((won: boolean) => {
    if (!skillAuto) return;
    const next = recordAiMatch(won, everCleared(loadStory()).length > 0);
    setAiSkill(next);
    setAutoRung(next);
  }, [skillAuto]);

  // A story battle resolves into recruitment rather than the normal win screen.
  // A LOSS costs nothing but time — Story Mode is where you experiment, and Void
  // Tower owns run-loss stakes — so it drops back to the map with no roll.
  useEffect(() => {
    if (!started || !storyNode || game.phase !== "gameover" || storyResult) return;
    if (game.win?.winner !== "P1") {
      // A loss still stops on the result card. It used to bounce straight to the
      // map, which told you neither what beat you nor how close it was — and the
      // match report is the whole reason to re-fight a node differently.
      reportSkillMatch(false);
      track("story_loss", storyNode.id);
      navDo({ t: "result", result: { node: storyNode, won: [], captured: 0, lost: true } });
      return;
    }
    // THE CAMPAIGN IS WHERE THE DIAL EARNS ITS KEEP. It is where a new player
    // actually plays, so it is where "learning" has to notice it has been
    // outgrown — reporting only Arena matches would leave the one player the
    // handicap was built for on the gentlest opponent forever, because they
    // have no reason to walk into the Arena at all.
    reportSkillMatch(true);
    track("story_win", storyNode.id);
    setShardMark({ game, before: story.hero?.shards ?? 0 });
    const captured = game.slots.flat().filter((sl) => sl.capturedBy === "P1").length;
    const result = rollRecruits(story, storyNode, captured);
    // Read off the save BEFORE the clear lands: what this border opens is what
    // was shut until now (a region with another road in is already open).
    const opened = regionsOpenedBy(story, storyNode)[0]?.id;
    setStory((prev) => {
      // Shards for the win, then the clear. The Arena pays too (below) — shards
      // are the one currency you can earn without walking the campaign.
      const next = applyClear(awardShards(prev, "story"), storyNode, result);
      saveStory(next);
      return next;
    });
    navDo({ t: "result", result: { node: storyNode, won: result.won, shiny: result.shiny, captured, opened } });
  }, [started, storyNode, game, storyResult, story]);
  // An Arena match settles up here: shards for the win, and the Gauntlet run
  // advances or ends.
  //
  // The win no longer pays against a deck you BUILT. Eighteen of your worst
  // cards in the opponent's seat was two shards a match for as long as you
  // cared to click, which made the honest path the slow one. A premade is an
  // opponent somebody else chose; your own deck is a mirror you can rig.
  //
  // A LOSS is recorded, not just a win — and before anything else — because a
  // run you can close the tab on is a run you cannot lose.
  const settledMatch = useRef<GameState | null>(null);
  /** The match in progress was started on a LOANER seat — see `onLoaner`. */
  const loanerMatch = useRef(false);
  // The shard balance the moment a match settled. The result screen shows what
  // the match PAID, and the payers are many (arena, online, events, the ladder,
  // a run clear, a story win) - so rather than re-derive each rate it reads the
  // balance before and after. Keyed by the game so a mark left by the last match
  // can never be subtracted from this one.
  const [shardMark, setShardMark] = useState<{ game: GameState; before: number } | null>(null);
  const shardsWon = shardMark?.game === game ? Math.max(0, (story.hero?.shards ?? 0) - shardMark.before) : 0;
  useEffect(() => {
    if (!started || storyNode) return;                 // story pays on its own path
    if (game.phase !== "gameover") return;
    if (settledMatch.current === game) return;         // one settlement per match
    settledMatch.current = game;
    setShardMark({ game, before: story.hero?.shards ?? 0 });
    // A LESSON settles on its own: a first win pays (completeLesson), a loss or
    // a refight records nothing. Before everything below, because a lesson is
    // not an Arena match — it must not move the skill dial, a run, the ladder
    // or the Arena achievements, whatever deck the lobby still has seated.
    if (trainingRun) {
      if (game.win?.winner !== "P1") return;
      setStory((prev) => {
        const next = completeLesson(prev, trainingRun.id);
        if (next !== prev) saveStory(next);
        return next;
      });
      return;
    }
    // THE TUTORIAL pays nothing and moves nothing: it is a lesson on rails.
    // Winning it is recorded here, not on its Continue button, so closing the
    // app on the victory screen still counts — from either door.
    if (tutDef) {
      if (game.win?.winner === "P1") {
        markTaught(tutDef.mark);
        track(tutDef.id === "magic" ? "magic_done" : "tutorial_done", tutorialRun?.from);
      }
      return;
    }
    // ONLINE settles on its own short path and never touches the arena's.
    //
    // It used to fall straight through this effect, which got both halves
    // wrong: `won` was hardcoded to P1, so a GUEST — who sits in P2 — was paid
    // for losing and paid nothing for winning; and if the opponent happened to
    // have picked a premade, `againstPremade` was true and an online match
    // quietly paid arena rates. Neither the ladder nor a run may move here at
    // all: there is no rung behind a human, and a run is not something a
    // stranger's deck can spend.
    if (online) {
      const iWon = game.win?.winner === online.myId;
      // A surrender pays the surrenderer nothing. The consolation is for
      // showing up and losing a real match, and without this line the fastest
      // way to earn in the game is two people conceding to each other on
      // repeat — 15 shards a round trip, for no game.
      const surrendered = game.win?.by === "surrender" && !iWon;
      const paid = onlineMatchShards({ won: iWon, surrendered });
      // Counted for the Online achievements in the same write that pays —
      // except a match this side conceded, which pays nothing either.
      setStory((prev) => {
        const next = tallyMatch(paid ? addShards(prev, paid) : prev, { kind: "online", won: iWon, surrendered });
        if (next !== prev) saveStory(next);
        return next;
      });
      return;
    }
    const won = game.win?.winner === "P1";
    const againstPremade = PREMADE_DECKS.some((d) => d.id === p2DeckId);
    const event = eventForDeck(p2DeckId);
    // A BOSS IS SUPPOSED TO BEAT YOU FIRST. Void Tower floors are designed to
    // be lost to several times before they are solved — that is the mode — so
    // three honest attempts at one would read here as a player who had got
    // worse and would quietly hand them an easier opponent everywhere else.
    // The dial still APPLIES in a boss fight (see `fresh.aiSkill` below); it
    // just does not learn from one.
    //
    // Hot-seat is excluded upstream: this effect only reaches here when the
    // match was not online, and a two-human match never had the dial on.
    if (!event?.bossId && !twoPlayer) reportSkillMatch(won);
    // A DOMINATION TABLE pays its size (dom-ladder.ts): what a win there adds
    // above its duel price. Read off the FINISHED match rather than the lobby —
    // the seats that played are the table that was won at, whatever the screen
    // has dealt since — and zero on every duel board.
    const foes = seatsOf(game).length - 1;
    const tableExtra = (duelPay: number) => tableWinPay(duelPay, game.boardSize, foes) - duelPay;
    setStory((prev) => {
      // A LOANER pays nothing and counts for nothing — no shards, no run, no
      // ladder, no achievements. The dial above still learned: it is a real
      // fight and the AI should keep tracking the player through it.
      if (loanerMatch.current && !event) return prev;
      // An event settles on its OWN path and never through `settleArena`, which
      // advances or ends a live Gauntlet run unconditionally — so routing an
      // event through it would burn a seat you never fought, or end the run
      // outright on a loss. It pays no arena shards either way: an event deck is
      // not in PREMADE_DECKS, so there was nothing for `settleArena` to award.
      //
      // The first clear's reward is paid inside the same set-membership check
      // that records it, so the two cannot come apart, and a loss records
      // nothing, leaving the event open.
      //
      // A REFIGHT pays too, for the events that carry `replayShards` — Void
      // Tower trials do. That means a repeated settle is no longer the no-op it
      // used to be, and what keeps it honest is the `settledMatch` ref above:
      // one settlement per match, the same guard the Arena's per-win shards
      // have always run on.
      // TAMING. Beating a boss while it is ENRAGED brings it over to your side
      // for the next three battles. Folded into the event settle rather than
      // bolted beside it so it rides the same `settledMatch` guard — one
      // settlement per match, so a re-render cannot re-tame. Read through
      // `bossFight`, so the boss tamed is the one in the seat.
      const tamedSave = (sv: StorySave) => {
        if (!won || !bossFight?.enraged) return sv;
        // Queue the reveal for the tower. Set here rather than in the win
        // screen because this is the only place that knows both that the match
        // was won and which boss it was against.
        setTowerOpenOn({ cardId: bossFight.cardId, justTamed: true });
        return tameBoss(sv, bossFight.cardId);
      };
      const settled = event
        ? (won ? tamedSave(completeEvent(prev, event.id)) : prev)
        : settleArena(
            prev,
            // The mode decides whether this match belongs to the run at all —
            // and so whether its table's bonus is paid: a live seat's only.
            {
              won, againstPremade, gauntletSeat: arenaGame === "gauntlet",
              tableBonus: tableExtra(SHARDS_PER_WIN.arena),
            },
            (sv) => awardShards(sv, "arena"),
          );
      // The draft run is a FOURTH axis, settled the same way and on the same
      // one-per-match guard. `draftSeat` is stated rather than inferred — see
      // settleDraft, and the Gauntlet bug it is copied from.
      const drafted = event
        ? settled
        : settleDraft(settled, { won, draftSeat: arenaGame === "draft" }, (sv, n) => addShards(sv, n));
      // The ladder is a THIRD axis, independent of both shards and the run: it
      // moves on any match against the rung it asked for — a matchmade fight or
      // a Gauntlet seat, both are premade decks at a known difficulty — and
      // never for an event, which has no rung and is fought once.
      // `recordLadderMatch` returns the same object when the seat was off-rung,
      // so hand-picking an easier opponent settles to `settled` untouched.
      // The ladder pays as well as tracking: a win on-rung banks bonus shards on
      // top of the Arena's flat rate, scaled by the rung faced and the streak
      // held. Both come from the one call, so the money and the streak can never
      // disagree about whether the match counted.
      // STREAK MODE ONLY. It used to move on any on-rung match, which meant a
      // casual fight against the right difficulty silently counted — and a
      // Gauntlet seat did too, scoring one match on two ladders at once.
      const climb = event || arenaGame !== "streak"
        ? null
        : recordLadderMatch(drafted.ladder, { won, tier: tierOf(p2DeckId), boardSize });
      const paidOut = !climb || climb.ladder === drafted.ladder
        ? drafted
        // ...and a counted WIN at a Domination table pays the whole duel price
        // (flat win + ladder bonus) scaled to the table: the number the
        // matchmaker quoted before the fight, from the same function.
        : addShards(
            { ...drafted, ladder: climb.ladder },
            climb.bonus + (won ? tableExtra(SHARDS_PER_WIN.arena + climb.bonus) : 0),
          );
      // The Arena achievements' counts, on the same one-per-match guard. Not an
      // event (those count as events) and not hot-seat, where one player can
      // win both sides.
      const next = event || twoPlayer
        ? paidOut
        : tallyMatch(paidOut, {
            kind: "arena", won, againstPremade, foes,
            draftWins: arenaGame === "draft" ? draftWins(drafted.draft) : undefined,
          });
      if (next !== prev) saveStory(next);
      return next;
    });
    // STREAK deals the next opponent itself, the moment this one falls.
    //
    // Two reasons it cannot wait for the lobby. You had to walk back and press
    // "Find a match" to get a fight the mode had already decided the shape of,
    // and — because a reroll excludes only the deck currently seated — the
    // opponent you had just beaten was as likely as any other to come straight
    // back. `rollOpponent`'s exclusion is what makes the run feel like a ladder
    // rather than the same three decks shuffled.
    //
    // The rung is read from the ladder AFTER this match, not before: winning
    // the fifth in a row moves you up, and the next opponent should already be
    // standing on the new rung when the win screen names it.
    if (arenaGame === "streak" && !event) {
      const climbed = recordLadderMatch(story.ladder, { won, tier: tierOf(p2DeckId), boardSize });
      dealStreakFight(tierForStreak(climbed.ladder.streak, boardSize), boardSize, p2DeckId);
    }
  }, [started, storyNode, game, p2DeckId, boardSize, arenaGame, story, online, trainingRun]);

  // DAILY GOALS (data/goals.ts): what a finished match adds to today's goals. Its own
  // effect rather than another branch of the three settle paths above, so story,
  // arena, tower and online all count the same way and once per match. Not the
  // tutorial or a lesson, not hot-seat (one player can win both sides), and not a
  // match that was conceded or never got going — conceding on round 1 must not be
  // the fastest way to a goal.
  const goalSettled = useRef<GameState | null>(null);
  useEffect(() => {
    if (!started || game.phase !== "gameover" || goalSettled.current === game) return;
    goalSettled.current = game;
    if (tutorialRun || trainingRun || twoPlayer || !game.win) return;
    if (loanerMatch.current && !storyNode && !online) return;   // a loaner earns nothing
    const events = goalEventsFor({
      won: game.win.winner === (online ? online.myId : "P1"),
      by: game.win.by,
      round: game.round,
      story: !!storyNode,
      online: !!online,
      tower: !!game.voidTower,
      event: !!eventForDeck(p2DeckId),
    });
    if (!events.length) return;
    setStory((prev) => {
      const next = events.reduce((s, ev) => recordGoalEvent(s, ev), prev);
      saveStory(next);
      return next;
    });
  }, [started, game, tutorialRun, trainingRun, twoPlayer, online, storyNode, p2DeckId]);

  useEffect(() => {
    if (me) setViewSide(me);
  }, [me]);
  // Online: the board is always shown from MY side; local: follow the active human.
  const view: PlayerId = online ? online.myId : (me ?? viewSide);

  // THE TUTORIAL (ui/tutorial.ts). Its enemy seat is "human", so the AI loop
  // leaves it alone; the enemy's scripted turn is played here, after a pause
  // long enough to see that it is the enemy's turn.
  useEffect(() => {
    if (!started || !tutDef || game.phase === "gameover" || needsInput(game) !== "P2") return;
    const t = window.setTimeout(() => {
      const next = tutDef.enemyStep(game);
      if (next) setGame((cur) => (cur === game ? next : cur));
    }, 1100);
    return () => window.clearTimeout(t);
  }, [started, tutDef, game]);
  // Which beat the player is on: read off the board and what is selected, from
  // the first beat every time, so letting go of a card steps back to "tap it".
  const tutUi: TutUi = {
    handDef: sel?.kind === "hand" ? (game.players.P1?.hand.find((h) => h.handId === sel.handId)?.defId ?? null) : null,
    cardId: sel?.kind === "card" ? sel.instanceId : null,
    pending,
    // While a cast's art flashes the selection is already cleared; the spell
    // is still on its way, so the beat that armed it stays done.
    spellId: sel?.kind === "spell" ? sel.spellId : castFlash?.spellId ?? null,
  };
  const tutBeat = tutDef ? beatIndex(game, tutUi, 0, tutDef.beats) : 0;
  // WHERE A NEW PLAYER STOPS (net/telemetry.ts): each beat the first-run lesson
  // reaches is noted once per device, so the furthest beat reached is the exit.
  const tutBeatId = tutDef && tutorialRun?.from === "first" && started && game.phase !== "gameover"
    ? tutDef.beats[tutBeat]?.id ?? null : null;
  useEffect(() => { if (tutBeatId) track("tutorial_beat", tutBeatId); }, [tutBeatId]);
  // ...and the fight after it: started, not necessarily finished.
  useEffect(() => { if (started && storyNode) track("story_start", storyNode.id); }, [started, storyNode?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  /** A save that has done nothing yet opens on the title and one Play button. */
  const showFirstRun = !started && !tutorialRun && needsFirstRun(story);
  // Spell effects on the WebGL effects layer, held while any flash covers the
  // board (see use-spell-impacts.ts). `view` decides whether a trap being
  // hidden may be drawn at all — only when it is this screen's own.
  useSpellImpacts(game, started, castFlash !== null, view);
  // The small copy of every spell in the match, fetched before one is cast: it
  // is what the cast flash shows while the full picture is still on its way.
  useEffect(() => {
    if (!started) return;
    const ids = new Set(Object.values(game.players).flatMap((p) => p?.spellbook.map((s) => s.defId) ?? []));
    for (const id of ids) new Image().src = spellThumbSrc(id);
  }, [started]); // eslint-disable-line react-hooks/exhaustive-deps -- the books are dealt once, at the start
  /** The Flow Change menu waits for what the summon did to be seen. */
  const flowReady = useFlowReady(game, castFlash !== null || announce !== null || strike !== null);
  /** The board reads foils per SEAT. Online both seats are known because the
   *  host relays them; offline only the viewer can have any, so the other side
   *  is empty rather than absent — a missing set and an empty one render the
   *  same, and one of them is a lie about the opponent. */
  const boardFoils = useMemo<{ P1?: ReadonlySet<string>; P2?: ReadonlySet<string> }>(() => {
    if (seatFoils) return { P1: new Set(seatFoils.P1), P2: new Set(seatFoils.P2) };
    return view === "P1" ? { P1: foilIds, P2: new Set() } : { P1: new Set(), P2: foilIds };
  }, [seatFoils, view, foilIds]);

  // A reload onto a new build (stale-chunks.ts) must never end a match: a
  // local one lives only in memory.
  useEffect(() => {
    setMatchLive(started && game.phase !== "gameover");
  }, [started, game.phase]);

  // Battles on a phone are portrait (PortraitLock.tsx): locked where the
  // platform allows it, and behind a turn-it-upright cover where it does not.
  const rotateGated = usePortraitGate(started && game.phase !== "gameover");

  // Auto-advance the non-interactive steps. Local: whoever's driving advances
  // whenever no human is needed. Online: ONLY the host advances the shared
  // no-input steps (and broadcasts) so the two clients never double-apply.
  useEffect(() => {
    if (!started || game.phase === "gameover") return;
    if (stagedCast) return; // an AI spell is being shown before it lands
    // A phone held sideways sits behind the rotate cover: hold a LOCAL match
    // there, so the AI does not play out turns nobody can see. Not online —
    // holding the host would stall the other player's game too.
    if (rotateGated && !online) return;
    if (online) {
      if (online.role !== "host" || needsInput(game) !== null) return;
    } else if (needsP1Input(game)) {
      return;
    }
    // Pace the AI to the on-screen theatrics: while a summon announcement or a
    // spell cast-flash is playing, hold the next step until it clears. The AI
    // used to fire every ~480ms regardless, so back-to-back announce-worthy
    // plays landed on top of each other — the second got skipped or clobbered
    // mid-flight. Waiting the full overlay out lets each entrance actually show.
    const showing = announce !== null || castFlash !== null;
    const delay = showing ? 2200 : game.phase === "battle" ? 480 : 260;
    const commitNow = (next: GameState) => {
      setStrike(null);
      setGame(next);
      if (online) broadcast(next);
    };
    if (showing) {
      // An overlay is up. The deps re-run this the moment it clears, and that
      // run shows the step properly; this timer is only the old fallback in
      // case one ever outstays its welcome.
      const t = setTimeout(() => commitNow(recAdvance(game)), delay);
      return () => clearTimeout(t);
    }
    // KEEP TO THE EFFECTS' PACE. With several AI seats (Domination) the steps
    // came faster than a landing plays out, so every throw went up on top of
    // the last one's burst, a round's end fired over the next round's first
    // moves, and the effects stacked until the game stuttered. What is still
    // playing is waited out first — bounded, and the next step may overlap its
    // tail (effectsBacklogMs) — and only then is the next step lit and thrown.
    const backlog = effectsBacklogMs();
    if (backlog > 0) {
      const t = window.setTimeout(() => setPaceTick((n) => n + 1), backlog);
      return () => clearTimeout(t);
    }
    // LOOK AHEAD, THEN SHOW, THEN LAND. The step is computed NOW with the pure
    // `advance()`, and what it was aimed at is lit during the wait the step
    // had anyway; the computed state is then applied as-is. What lights up is
    // therefore what actually happens (ui/attack-zone.ts), and an ordinary
    // targeted step costs ~120ms, not a second pause.
    const next = recAdvance(game);
    const zone = strikeZone(game, next);
    const cast = spellCast(game, next);
    let t: number;
    if (cast && !game.humans.includes(cast.seat)) {
      // An AI spell: flash, then targets, then land — the staged-step effect.
      t = window.setTimeout(() => setStagedCast({ from: game, before: game, next, zone, show: { spellId: cast.spellId } }), delay);
    } else if (bigArrival(game, next, (seat) => !game.humans.includes(seat))) {
      // An AI legendary: announced, then its strike delivered, then it lands —
      // the order a player's own summon has always had.
      const show = bigArrival(game, next, (seat) => !game.humans.includes(seat))!;
      t = window.setTimeout(() => setStagedCast({ from: game, before: game, next, zone, show }), delay);
    } else if (zone) {
      setStrike(zone);
      const hold = Math.max(delay, holdFor(zone));
      // A battle turn's attack is delivered in this same pause — the wind-up
      // and the throw, or the lunge — timed to arrive as it lands.
      playAttack(game, next, hold);
      t = window.setTimeout(() => commitNow(next), hold);
    } else {
      t = window.setTimeout(() => commitNow(next), delay);
    }
    return () => {
      clearTimeout(t);
      // Interrupted (an announce or flash started): drop the highlight; the
      // re-run computes the same step and lights it again.
      setStrike(null);
    };
  }, [game, started, online, announce, castFlash, stagedCast, paceTick, rotateGated]);

  // THE AI'S SPELL, SHOWN BEFORE IT LANDS: its art flashes (the board is under
  // a near-opaque scrim while it does), then the flash clears onto its targets
  // lit, then the computed state lands — damage numbers, burst and all, on a
  // screen the player can see. The auto-advance effect stands down meanwhile.
  useEffect(() => {
    if (!stagedCast) return;
    const timers: number[] = [];
    const { show } = stagedCast;
    const isSpell = "spellId" in show;
    if (isSpell) {
      preFlashedRef.current = show.spellId;
      setCastFlash({ spellId: show.spellId });
    } else {
      // Marked seen BEFORE it lands, so the opponent-announce effect does not
      // announce it a second time once it is on the board.
      seenBigRef.current.add(show.instanceId);
      setAnnounce({
        defId: show.summonDefId, mine: false,
        // Where it is about to be standing — `next` is the state this
        // announcement is holding back, so the square is already decided.
        at: stagedCast.next.cards[show.instanceId]?.pos ?? null,
      });
    }
    timers.push(window.setTimeout(() => {
      if (isSpell) setCastFlash(null);
      else setAnnounce(null);
      if (stagedCast.zone) setStrike(stagedCast.zone);
      // The pause before it lands: long enough to read the targets, and long
      // enough for whatever is thrown — a board spell's incoming half, a
      // summon's strike — each told the pause's exact length, so it lands
      // with the state.
      const hold = Math.max(
        stagedCast.zone ? holdFor(stagedCast.zone) : 0,
        boardIncomingMs(stagedCast.before, stagedCast.next),
        attackDeliveryMs(stagedCast.before, stagedCast.next),
      );
      playBoardIncoming(stagedCast.before, stagedCast.next, hold);
      playAttack(stagedCast.before, stagedCast.next, hold);
      timers.push(window.setTimeout(() => {
        setStrike(null);
        // Only onto the game it was computed from: a player who quit or
        // restarted during the flash must not get this match's state back.
        const { from, next } = stagedCast;
        setGame((cur) => (from === null || cur === from ? next : cur));
        setStagedCast(null);
        stagedCast.onLand?.();
      }, hold));
    }, isSpell ? CAST_FLASH_MS : ANNOUNCE_MS));
    return () => timers.forEach((id) => clearTimeout(id));
  }, [stagedCast]);
  // Leaving the match drops anything still being shown, so the next match
  // cannot start with its auto-advance parked behind a stale staged spell.
  useEffect(() => {
    if (started) return;
    setStagedCast(null);
    setCastFlash(null); // a staged spell's timers died with it, including the one that clears this
    setStrike(null);
    // A cast or an attack still in the air would otherwise land the match just
    // left: their timers dispatch against the state they were thrown from.
    if (castTimerRef.current !== null) window.clearTimeout(castTimerRef.current);
    castTimerRef.current = null;
    if (attackTimerRef.current !== null) window.clearTimeout(attackTimerRef.current);
    attackTimerRef.current = null;
    setDelivering(false);
    setAnnounce(null); // a staged summon's timers died with it too
    setRemoteStrike(null);
    remoteQueue.clear();
  }, [started, remoteQueue]);
  useEffect(() => {
    shownGameRef.current = game;
  }, [game]);

  // Reliability heartbeat: BOTH sides say every few seconds which state they
  // hold, and repeat it to anyone behind, so a dropped or slow Realtime message
  // self-heals. The whole board goes out only when somebody needs it.
  //
  // This used to fire only for whichever side "owned" the state — the player who
  // must act, or the host during a no-input step — to stop the two fighting over
  // it. That rule had a hole at every hand-off: the player who has just acted no
  // longer owns the turn, so it went quiet at the exact moment its copy was the
  // only one that existed. Watched it deadlock live at the mulligan, where the
  // guest is always last to act (`needsInput` returns P1 first): the guest held
  // the only both-mulliganed state, the host was still waiting on P2, and by
  // that rule NEITHER side re-sent. Nothing recovered it.
  //
  // Both can heartbeat safely now because `resend` carries a Lamport clock and
  // the receiver takes only strictly-newer states — a stale copy can no longer
  // overwrite a fresh one, which is what the ownership rule was really guarding
  // against. See `net/online.ts`.
  useEffect(() => {
    if (!online || !started || game.phase === "gameover") return;
    const t = setInterval(() => roomRef.current?.resend(), 2500);
    return () => clearInterval(t);
  }, [online, started, game.phase]);

  // REJOIN: write down every state of a live online match, so a closed tab or a
  // killed app can take its seat back (`net/resume.ts`). Read from the ROOM, not
  // from `game`: a rejoin needs the state together with the clock it came under,
  // and only the transport knows the clock. A finished match clears the save
  // instead — there is nothing to come back to.
  useEffect(() => {
    if (!online || !started || !onlineStartedRef.current) return;
    if (game.phase === "gameover") { clearOnlineMatch(); return; }
    const point = roomRef.current?.snapshot();
    if (!point) return;
    saveOnlineMatch({
      code: online.code, role: online.role, seat: online.myId, clientId: clientIdRef.current,
      point, setup: online.role === "host" ? setupRef.current ?? undefined : undefined,
    });
  }, [game, online, started]);

  // THE TABLE WENT QUIET. Every client in a live match heartbeats every 2.5s, so
  // four missed beats is a player who has dropped rather than a slow message.
  // Worth saying out loud: the one thing the player still at the table should
  // not do is leave while the other one is finding their way back.
  useEffect(() => {
    if (!online || !started || game.phase === "gameover") { setTableQuiet(false); return; }
    const t = setInterval(() => {
      const quiet = (roomRef.current?.quietFor() ?? 0) > 10_000;
      setTableQuiet((was) => (was === quiet ? was : quiet));
    }, 2000);
    return () => clearInterval(t);
  }, [online, started, game.phase]);

  // Keep the hint fresh on phase/priority flips.
  const phaseKey = `${game.phase}:${game.prep?.priority ?? ""}:${game.battle?.awaitingInput ?? ""}`;
  const prevPhaseKey = useRef(phaseKey);
  useEffect(() => {
    if (prevPhaseKey.current === phaseKey) return;
    prevPhaseKey.current = phaseKey;
    setSel(null);
    setPending(null);
    setPicks([]);
    // A staged summon does not survive the turn it was staged in. It never
    // should have — the column it points at may be taken by the time priority
    // comes back — and now that it blocks Pass, a stale one would leave the
    // button reading "Confirm your summon first" over a summon that no longer
    // makes sense, with no way to clear it.
    setStaged(null);
    setSurrenderArmed(false);
    setDetailId(null);
    setMobilePanel(null); // close any mobile edge panel on a phase/turn flip
    const actor = needsInput(game);
    // Online: it's "my turn" only when the actor is my own side.
    const mine = online ? actor === online.myId : true;
    if (game.opening && actor && mine)
      // Deployment reuses the prep phase, so without this the player is told to
      // "move one board card" during the one turn where nothing may move.
      setHint(
        `<b>Lead with a teammate.</b> Place <b>${game.opening[actor]}</b> more — it's free. ` +
        `Nothing moves yet. Then Pass and the round begins.`,
      );
    else if (game.phase === "prep" && actor && mine)
      setHint(
        `<b>${!online && twoPlayer ? `${actor} prep turn` : "Your prep turn"}.</b> Click a glowing hand card to summon (any number), move one board card, then Pass.`,
      );
    else if (game.phase === "prep") setHint(online ? "⏳ Waiting for your opponent…" : "Opponent has priority…");
    else if (game.battle?.awaitingInput) {
      const card = game.cards[game.battle.awaitingInput];
      const def = getDef(card.defId);
      if (online && !mine) setHint(`⏳ ${def.name} (opponent) is up…`);
      else
        setHint(
          `<b>${def.name} is up${!online && twoPlayer ? ` (${card.owner})` : ""}.</b> Choose Basic, Special, or Skip.`,
        );
    }
  }, [phaseKey, game, twoPlayer, online]);

  // Trap sprung → flash its art. Keyed on spellId, so a card-laid trap with no
  // spell behind it (Nightbriar's Dark Hunting) is silently skipped rather than
  // flashing a blank card.
  useEffect(() => {
    const now = game.traps.map((tr) => `${tr.pos.row},${tr.pos.col}:${tr.spellId ?? ""}`);
    const gone = prevTrapsRef.current.filter((k) => !now.includes(k));
    prevTrapsRef.current = now;
    // A FRESH MATCH is not four traps springing at once. `createInitialState`
    // opens in mulligan with an empty trap list, and the ref is still holding
    // the LAST match's board — the game object survives in the lobby, so the
    // baseline never got a chance to clear. Every trap from the game you just
    // finished would detonate on screen the moment you started the next one.
    // Nothing can spring during a mulligan (no movement, no battle), so this
    // suppresses no real trigger.
    if (game.phase === "mulligan") return;
    if (!started || trapFlashTimerRef.current !== null) return;
    const sprung = gone.map((k) => k.split(":")[1]).find(Boolean);
    if (!sprung) return;
    setCastFlash({ spellId: sprung, ms: TRAP_FLASH_MS });
    trapFlashTimerRef.current = window.setTimeout(() => {
      trapFlashTimerRef.current = null;
      setCastFlash(null);
    }, TRAP_FLASH_MS);
  }, [game.traps, started]);
  useEffect(() => () => {
    if (trapFlashTimerRef.current !== null) window.clearTimeout(trapFlashTimerRef.current);
  }, []);

  function broadcast(state: GameState) {
    roomRef.current?.sendState(state, (seatNamesRef.current || seatFoilsRef.current)
      ? { names: seatNamesRef.current ?? undefined, foils: seatFoilsRef.current ?? undefined }
      : undefined);
  }

  /** Deal a fresh match from the remembered setup and drop straight into it.
   *
   *  Shared by every mode. Online it is the HOST that deals — the guest asks and
   *  waits — because one side has to own the seed or the two would deal
   *  different games. `fresh` tells the guest this is a new match rather than a
   *  step inside the old one, so it can clear its own handshake and replay the
   *  versus screen without having to infer either. */
  function dealRematch() {
    const s = setupRef.current;
    if (!s) return;
    const g = dealFromSetup(s, newSeed()); // every seat, and the mode (data/rematch.ts)
    limitStall(g);
    // SAME OPPONENT, NEW DEAL: the AI skill carries over, and everything else
    // about the deal is fresh — the suits included.
    g.aiSkill = s.skill;
    // ...and the same FOILS. A rematch used to deal none at all, so every foil
    // in the match went plain the moment you asked to play it again. Online,
    // the seat map the first deal relayed; offline, yours as the first deal had.
    const seatFoils = seatFoilsRef.current ?? seatFoilsFor();
    for (const seat of Object.keys(seatFoils) as PlayerId[])
      if (g.players[seat] && seatFoils[seat]?.length) g.players[seat].foils = [...seatFoils[seat]!];
    const seatStats = seatFoilStatsRef.current;
    if (seatStats) {
      for (const seat of Object.keys(seatStats) as PlayerId[])
        if (g.players[seat] && seatStats[seat]) g.players[seat].foilStats = { ...seatStats[seat]! };
    } else stampFoilStats(g, Object.keys(seatFoils) as PlayerId[]);
    setGame(g);
    setViewSide(online?.myId ?? "P1");
    setSel(null); setPending(null); setPicks([]); setMullToss([]); setStaged(null);
    setRematchMine(false); setRematchTheirs(false);
    setHint("Mulligan: click cards to send back, then confirm.");
    setStarted(true);
    // AND THE INTRO REPLAYS, offline as well as on. A rematch re-deals the
    // suits, so the seat you just learned to read is not the seat you are about
    // to face — showing the tell only on the first match of a set would be
    // showing it exactly when it is least likely to have changed. The names are
    // whatever the last deal set: a rematch is the same two decks by
    // definition, so they are still correct.
    setMatchIntro(true);
    if (online) {
      roomRef.current?.sendState(g, {
        names: seatNamesRef.current ?? undefined,
        foils: seatFoilsRef.current ?? undefined,
        fresh: true,
      });
    }
  }

  /** Deal an Arena match with whatever the two seats currently hold.
   *
   *  Lifted out of the Start Match button because the WIN SCREEN now starts
   *  matches too: Streak and Gauntlet deal your next opponent as soon as the
   *  last one falls, and "fight it" there has to mean exactly what the lobby
   *  button means — same seats, same setup, same remembered rematch. */
  /** Seat an event (or Void Trial) and drop the player in the Arena on its
   *  board, ready to start. Not auto-started: the fight is fought with YOUR
   *  deck and the Arena is where you pick it — walking in without that step
   *  would be fighting a designed puzzle with whatever was last selected.
   *  Shared by Home's event cards and the Void Tower's Fight buttons, so the
   *  two entry points cannot drift. */
  /** BOSS TAMING, in flight. Set when a fight is seated from the boss detail
   *  screen and read in two later places that cannot see that screen: match
   *  START (scale the boss up if enraged, place the tamed ally) and match
   *  SETTLE (a win over an enraged boss tames it).
   *
   *  It is not derivable from `p2DeckId` the way `eventRun` is, because the
   *  same trial event now seats two different fights — ordinary and enraged —
   *  and the choice of ally is not in the event at all. */
  const [bossRun, setBossRun] = useState<{
    cardId: string;
    enraged: boolean;
    ally: string | null;
  } | null>(null);
  /** ...AND IT ONLY COUNTS WHILE ITS BOSS IS IN THE CHAIR. Both readers go
   *  through this, never through `bossRun` itself.
   *
   *  Being stored is what let it outlive its fight. Picking another opponent on
   *  Quick match is how you back out of an event, and `eventRun` followed the
   *  seat to null while the run stayed — so the next match, against an ordinary
   *  deck, spent the tamed ally's use without ever placing it. Checked against
   *  the seat here rather than cleared by each writer of `p2DeckId`, for the
   *  reason `eventRun` is derived: the deck in the chair already says which
   *  fight this is, and a run for any other boss is not this fight's. */
  const bossFight = bossRun && eventRun?.bossId === bossRun.cardId ? bossRun : null;
  /** The boss the tower should open on next time it is shown, and whether the
   *  player has just tamed it. The win screen has no idea which boss the match
   *  was against — it is handed a GameState, not a trial — so the moment a boss
   *  changes sides is recorded here and spent when the player leaves the
   *  result screen. */
  const [towerOpenOn, setTowerOpenOn] = useState<{ cardId: string; justTamed: boolean } | null>(null);

  /** Note which screen of the Arena is up, and remember it on this device. The
   *  settings row shuts on every change. Used alone where the caller sets the
   *  match up itself (an event, a rejoin); `enterArenaView` pairs it with the
   *  setup the screen implies. */
  function markArenaView(v: ArenaView) {
    setArenaSettingsOpen(false);
    setArenaPrefs((p) => {
      const next: ArenaPrefs = { ...p, view: v, friend: v === "local" || v === "online" ? v : p.friend };
      saveArenaPrefs(next);
      return next;
    });
  }

  /** Remember the squad YOU just took into an Arena fight, so the Arena opens
   *  on it next time (owner's call). Called where a fight is dealt, never at a
   *  pick: it is the team you battled with, not the last one you looked at.
   *  A draft run's deck is skipped (it owns the chair only while its run plays)
   *  and so is an event deck, which is never yours. Reads nothing from the
   *  render, so a room callback's stale closure can call it safely. */
  function rememberMyDeck(id: string) {
    if (!id || id === DRAFT_DECK_ID || eventForDeck(id)) return;
    setArenaPrefs((p) => {
      if (p.deck === id) return p;
      const next: ArenaPrefs = { ...p, deck: id };
      saveArenaPrefs(next);
      return next;
    });
  }

  /** GO TO A SCREEN OF THE ARENA, and set up what that screen implies: who is in
   *  the other seat, the kind of match, and a battlefield it offers. Every way
   *  into a mode screen comes through here — the list, the back button, the
   *  friend toggle, Home's run card, the restore at boot — so the screen and the
   *  match settings under it cannot disagree. */
  function enterArenaView(v: ArenaView) {
    // A screen this save has not opened (unlocks.ts) — remembered from before
    // the lock, or reached by a stale back entry — lands on the list instead.
    if (!viewOpen(v, arenaLocks(story))) v = "hub";
    markArenaView(v);
    if (v === "hub") return;
    const setup = VIEW_SETUP[v];
    setArenaMode(setup.mode);
    setArenaGame(setup.game);
    const duel: 4 | 5 = boardSize === 4 || boardSize === 5 ? boardSize : arenaPrefs.duel;
    // A scored mode last played on the 7x7, from its own screen, opens on it.
    const board = boardForView(v, boardSize, duel, arenaView, isDomView(v) && arenaPrefs.dom[v]);
    if (board !== boardSize) setBoardSize(board);
    // AN EVENT BELONGS TO QUICK MATCH. It is seated from Home or the Tower onto
    // that screen, and carried anywhere else it parks a run behind a fight the
    // run can never score — so any other screen gives the seat back, and the
    // boss's ally and rage go with it.
    let seat = p2DeckId;
    if (v !== "quick" && eventRun) {
      seat = premadeDecksFor(board)[1].id;
      setP2DeckId(seat);
      setBossRun(null);
    }
    if (v === "streak") reseatStreak(board, seat);
  }

  /** STREAK DEALS ITS OWN OPPONENT, from the rung the streak is on and the board
   *  it is played on. Re-dealt when the seat is off the rung — so "Start Streak
   *  Match · Even" is not sitting over whatever the last fight left behind — and
   *  when it holds a deck from the other board's shelf, which would resolve to a
   *  different army entirely. On the 7x7 the rest of the TABLE is held to the
   *  same standard: dealt again when the one it has no longer fits the rung, the
   *  board or the seat — and dealt for the first time when there is none. */
  //
  // NO REROLLS (owner, 2026-10-04). The seat comes from the SAVED deal for this
  // board (`StorySave.streakDeal`), never from whatever the seat last held: a
  // deck hand-picked in Quick match, or a board flipped and flipped back, used
  // to walk straight into the streak. Only a deal that no longer fits — the
  // rung moved, the deck left the shelf — is replaced.
  function reseatStreak(board: number, seat: string) {
    const tier = tierForStreak(story.ladder?.streak ?? 0, board);
    const dealt = story.streakDeal?.[String(board)];
    if (!dealt || tierOf(dealt.id) !== tier || !premadeDecksFor(board).some((d) => d.id === dealt.id)) {
      dealStreakFight(tier, board, seat);
      return;
    }
    setP2DeckId(dealt.id);
    if (board < DOMINATION_7X7.boardSize) setStreakExtras(null);
    else if (dealt.extras && extrasFit(dealt.extras, tier, board, dealt.id)) setStreakExtras(dealt.extras);
    else {
      const extras = dealExtras(tier, board, dealt.id);
      setStreakExtras(extras);
      saveStreakDeal(board, dealt.id, extras);
    }
  }

  /** Keep a streak deal in the save. Functional, because the post-match deal
   *  lands in the same tick as the match's own payout write. */
  function saveStreakDeal(board: number, id: string, extras: string[] | null) {
    setStory((prev) => {
      const next: StorySave = {
        ...prev,
        streakDeal: { ...prev.streakDeal, [String(board)]: extras?.length ? { id, extras } : { id } },
      };
      saveStory(next);
      return next;
    });
  }

  /** THE STREAK'S NEXT FIGHT, dealt whole: a deck from the rung and, on the 7x7,
   *  the rest of its table. One function for every deal — the matchmaker's
   *  button, the re-deal after a match, a seat that fell off the rung — so a new
   *  opponent can never sit down at the last one's table. */
  /** QUICK MATCH'S REROLL (owner, 2026-10-04/05: the reroll belongs to casual
   *  play, not to Streak). A random premade from the picked rung for this
   *  board, never the one already seated. */
  function rerollQuick(tier: DeckTier) {
    const pick = rollOpponent(tier, boardSize, p2DeckId);
    if (pick) setP2DeckId(pick.id);
  }

  function dealStreakFight(tier: DeckTier, board: number, avoid: string) {
    const pick = rollOpponent(tier, board, avoid);
    if (!pick) return;
    const extras = board >= DOMINATION_7X7.boardSize ? dealExtras(tier, board, pick.id) : null;
    setP2DeckId(pick.id);
    setStreakExtras(extras);
    saveStreakDeal(board, pick.id, extras);
  }

  /** A battlefield picked on an Arena screen. Remembered as the duel board when
   *  it is one — and in Streak and Gauntlet whether it is the 7x7, per screen,
   *  so a Streak played as Domination opens as Domination next time. In Streak
   *  the seat (and on the 7x7 its table) is re-dealt for the new board. */
  function pickArenaBoard(b: ArenaBoard) {
    setBoardSize(b);
    const scored: DomView | null = isDomView(arenaView) ? arenaView : null;
    if (b === 4 || b === 5 || scored) {
      setArenaPrefs((p) => {
        const next: ArenaPrefs = {
          ...p,
          ...(b === 4 || b === 5 ? { duel: b } : {}),
          ...(scored ? { dom: { ...p.dom, [scored]: b === DOMINATION_7X7.boardSize } } : {}),
        };
        saveArenaPrefs(next);
        return next;
      });
    }
    if (arenaView === "streak") reseatStreak(b, p2DeckId);
  }

  /** LINE UP A GAUNTLET: the run is dealt and its first seat takes the chair —
   *  the seat-sync effect does that, so there is one writer. A finished run is
   *  replaced in the same write, so going again is one tap. */
  function lineUpGauntlet() {
    const run = startRun(runTier, boardSize);
    const next = { ...story, gauntlet: { ...(story.gauntlet ?? {}), run } };
    setStory(next); saveStory(next);
  }

  /** BEGIN A DRAFT. The entry is charged in the same write that creates the run,
   *  so a draft can never exist unpaid — the pattern the money path uses
   *  everywhere else. A finished run is replaced the same way. */
  function beginDraft() {
    if ((story.hero?.shards ?? 0) < DRAFT_ENTRY) return;
    const next = { ...addShards(story, -DRAFT_ENTRY), draft: startDraft(boardSize) };
    setStory(next); saveStory(next);
  }

  /** Give up a draft, or close one that is over. */
  function clearDraft() {
    const next = { ...story, draft: undefined };
    setStory(next); saveStory(next);
  }

  // The remembered screen's match settings, applied once at boot. The SCREEN is
  // what is stored; the mode, match and board it implies are derived from it, so
  // the two cannot drift apart in storage.
  useEffect(() => {
    if (arenaPrefs.view !== "hub") enterArenaView(arenaPrefs.view);
    // Mount only: this restores a choice, it does not follow one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function seatEventFight(e: GameEvent, opts?: { enraged?: boolean; ally?: string | null }) {
    setBossRun(e.bossId
      ? { cardId: e.bossId, enraged: !!opts?.enraged, ally: opts?.ally ?? null }
      : null);

    setArenaMode("ai");
    // BACK TO CASUAL. An event is not a Gauntlet seat and not a Streak match,
    // and leaving the mode where it was presented a Void Trial as one: the run
    // banner read "Seat 1 of 4 · Nightshrike's brood" and the start button said
    // "Start Gauntlet · Seat 1 of 4" over a boss fight that could not advance
    // the run in either direction. Casual is where a run is PARKED (see
    // `gauntletSeat`), so this leaves it intact and waiting rather than
    // spending or ending it — the same state as tapping Casual yourself.
    setArenaGame("casual");
    setBoardSize(e.boardSize);
    setP2DeckId(e.deck.id);
    // ...onto the Quick match screen, which is where a fight you chose is shown.
    markArenaView("quick");
    setTab("arena");
  }

  function startArenaMatch() {
    setTrainingRun(null);
    // Frozen at the start: the settle effect must pay what the fight was agreed
    // as, whatever the lobby has changed to by the time it ends. A Rematch runs
    // the same seats back, so it keeps this value.
    loanerMatch.current = onLoaner;
    const humans: PlayerId[] = twoPlayer ? ["P1", "P2"] : ["P1"];
    // Only Domination seats more than two, and only against AI: hot-seat and
    // online both hand the other seat to a person, and there is one other
    // person. Clamped here rather than in the picker so a leftover 4 from a
    // previous match cannot deal a four-way on a 5x5.
    // ...and a LADDER's table is DEALT, never picked. Casual Domination asks how
    // many opponents; a Streak or Gauntlet fight on the 7x7 seats whatever the
    // matchmaker or the run dealt (`ladderExtras`, dom-ladder.ts) — the seat's
    // own deck, and sometimes one or two more from its rung, paid for as the
    // bigger table it is. A duel board is still one opponent, as it always was.
    const ladder = arenaGame === "gauntlet" || arenaGame === "streak";
    const domSeats = boardSize === DOMINATION_7X7.boardSize && !twoPlayer && !onlineMode
      ? (ladder ? 2 + ladderExtras.length : seatCount)
      : 2;
    const p1Cards = resolveDeckCards(p1DeckId);
    const p2Cards = resolveDeckCards(p2DeckId);
    rememberMyDeck(p1DeckId);
    // Remembered so Rematch can run the same two decks back — under the same
    // rules, which is the part it used to lose.
    setupRef.current = {
      p1: p1Cards, p1s: resolveDeckSpells(p1DeckId),
      p2: p2Cards, p2s: resolveDeckSpells(p2DeckId),
      board: boardSize, humans,
      skill: matchSkill,
    };
    // EXTRA SEATS (Domination free-for-all), now the PLAYER's choice rather
    // than the lobby's. They resolve through the same two helpers the first two
    // seats use, so a custom deck is legal in seat three and an id left over
    // from another battlefield degrades to this board's shelf exactly as P1's
    // and P2's do.
    const extraDeckIds = ladder ? ladderExtras : [p3DeckId, p4DeckId];
    const extraSeats = domSeats > 2
      ? (["P3", "P4"] as const).slice(0, domSeats - 2).map((id, i) => ({
          id,
          deck: resolveDeckCards(extraDeckIds[i]),
          spells: resolveDeckSpells(extraDeckIds[i]),
        }))
      : undefined;
    setupRef.current.extra = extraSeats;
    const fresh = createInitialState(
      newSeed(), p1Cards, p2Cards, humans,
      resolveDeckSpells(p1DeckId), resolveDeckSpells(p2DeckId),
      boardSize,
      // No opening allowance and no terrain in the Arena; the positions are
      // held so the scripted flag lands on the right parameter.
      undefined, undefined,
      // Only the EVENT seat is scripted. Your own deck is never reordered —
      // the ramp is the boss's, not a rule change. …and the ELITE rung, which
      // buys its difficulty the same way: an opening it cannot stumble on.
      scriptedP2 ? { P2: scriptedP2 } : undefined,
      extraSeats,
      // THE FOILS YOU BROUGHT. Keyed by seat rather than assumed to be P1: in
      // hot-seat both chairs are this same collection, and a foil is a property
      // of the owner, not of the deck. An AI seat has none.
      seatFoilsFor(),
    );
    stampFoilStats(fresh, Object.keys(seatFoilsFor()) as PlayerId[]);
    // THE HANDICAP, on every Arena match including the tuned ones. An event or a
    // Void Trial is a designed encounter, but it is designed around the same
    // opponent everything else faces — and a player who needs the handicap needs
    // it most against the fight built to be hard.
    fresh.aiSkill = matchSkill;
    limitStall(fresh);
    // DOMINATION: the 7x7 is the map, so picking that battlefield IS picking
    // the mode. Stamped here rather than plumbed through createInitialState
    // because it is a scoring rule, not a board dimension — everything else
    // about the match is built the ordinary way.
    if (boardSize === DOMINATION_7X7.boardSize) fresh.domination = newDomination(DOMINATION_7X7);
    // A Void Trial seats its BOSS directly on the board, outside the economy —
    // with its wall, the player's Fortress Gates and any tamed ally. One door,
    // shared with the campaign's Hard-mode border bosses: see `seatVoidBoss`.
    if (eventRun?.bossId)
      seatVoidBoss(fresh, eventRun.bossId, { enraged: bossFight?.enraged, ally: bossFight?.ally });
    // A use is spent on ENTERING, win or lose. Done here rather than at settle
    // deliberately: settling only runs when a match reaches gameover, so paying
    // there would make backing out of a fight free and a taming farmable by
    // conceding at round one.
    //
    // ...and only on entering the fight the ally was brought to. This sits
    // outside the boss block above, so it is the one read with nothing else
    // guarding it: a trial seated with an ally and then swapped for an ordinary
    // deck spent a use here on a match the ally never appeared in.
    if (bossFight?.ally) {
      const spendId = bossFight.ally;
      setStory((prev) => {
        const next = spendTame(prev, spendId);
        if (next !== prev) saveStory(next);
        return next;
      });
    }
    setGame(fresh);
    // THE OPPONENT, NAMED — you picked both decks here, so the intro can say so
    // rather than falling back to "Their deck". A Void Trial is named for its
    // BOSS, not for the shelf its summons came off.
    setIntroNames({
      P1: deckLabel(p1DeckId),
      P2: eventRun?.bossId ? getDef(eventRun.bossId).name : deckLabel(p2DeckId),
      ...(domSeats > 2 ? { P3: deckLabel(p3DeckId) } : {}),
      ...(domSeats > 3 ? { P4: deckLabel(p4DeckId) } : {}),
    });
    setMatchIntro(true);
    setViewSide("P1");
    setSel(null);
    setPending(null);
    setPicks([]);
    setMullToss([]);
    setHint("Mulligan: click cards to send back, then confirm.");
    setStarted(true);
  }

  /** Put a built story fight on the table: a node's battle, or a Hard border's
   *  boss. The one tail both share, so the two cannot drift apart. */
  function enterStoryFight(fresh: GameState, node: StoryNode, foeName: string) {
    setTrainingRun(null);
    setGame(fresh);
    // The campaign gets the tell too. Its foes are AI seats with a
    // dealt suit exactly as the Arena's are, and a node you have never
    // fought before is where knowing the playstyle is worth the most.
    setIntroNames({ P2: foeName });
    setMatchIntro(true);
    navDo({ t: "fight", node });
    setViewSide("P1");
    setSel(null);
    setPending(null);
    setPicks([]);
    setMullToss([]);
    setHint("Mulligan: click cards to send back, then confirm.");
    setStarted(true);
  }

  /** Deal a Training Ground lesson and put it on the table: both decks are the
   *  lesson's, its subject is stacked into the opening hands, no spells (the
   *  lesson is the cards), and the gentlest AI. */
  function startLesson(lesson: Lesson) {
    const fresh = createInitialState(
      newSeed(), [...lesson.you], [...lesson.foe], ["P1"], [], [], LESSON_BOARD,
      undefined, undefined,
      { P1: lesson.youFirst, ...(lesson.foeFirst ? { P2: lesson.foeFirst } : {}) },
    );
    fresh.aiSkill = "learning";
    // A lesson is fought against the AI, and the lobby's hot-seat switch would
    // otherwise hand this screen to two people.
    setArenaMode("ai");
    setTrainingRun(lesson);
    setTrainingDeal((n) => n + 1);
    setGame(fresh);
    setIntroNames({ P1: "Training deck", P2: lesson.foeName });
    setMatchIntro(true);
    setViewSide("P1");
    setSel(null); setPending(null); setPicks([]); setMullToss([]); setStaged(null);
    setRematchMine(false); setRematchTheirs(false);
    setHint("Mulligan: click cards to send back, then confirm.");
    setStarted(true);
  }

  /** Add marks to the save's `taught` list (idempotent). */
  const markTaught = (...ids: string[]) => setStory((prev) => {
    const have = prev.taught ?? [];
    if (ids.every((id) => have.includes(id))) return prev;
    const next = { ...prev, taught: [...new Set([...have, ...ids])] };
    saveStory(next);
    return next;
  });

  /** Deal a scripted battle (ui/tutorials.ts). */
  function startTutorial(id: TutorialId, from: "first" | "training") {
    if (from === "first") track("tutorial_start");
    setArenaMode("ai");
    setTrainingRun(null);
    setTutorialRun({ id, from });
    setGame(TUTORIALS[id].create());
    setIntroNames(null);
    setMatchIntro(false);
    setViewSide("P1");
    setSel(null); setPending(null); setPicks([]); setMullToss([]); setStaged(null);
    setRematchMine(false); setRematchTheirs(false);
    setHint("");
    setStarted(true);
  }

  /** Leave the tutorial: finished, or skipped from its corner button. From the
   *  first-run screen a finish goes straight to the free pack; a skip goes Home,
   *  where the ordinary walkthrough takes over. From the Training Ground, back
   *  to the Training Ground. */
  function endTutorial(skipped: boolean) {
    const from = tutorialRun?.from ?? null;
    setTutorialRun(null);
    setStarted(false);
    setSel(null); setPending(null); setPicks([]); setStaged(null);
    if (from === "first") {
      // A win was already marked as it landed (the settle effect).
      if (skipped) { markTaught(TUT_SKIP); track("tutorial_skip", "mid"); goTab("home"); }
      else goTab("shop"); // the Shop opens on Packs, the free pack ringed
    } else {
      goTab("home");
      setHomeTraining(true);
    }
  }

  /** The Rematch button. Offline it just re-deals; online it is a handshake. */
  function askRematch() {
    if (!online) { dealRematch(); return; }
    setRematchMine(true);
    roomRef.current?.sendRematch();
  }

  // ASK AGAIN until it is answered. The ask went out once, and one lost message
  // left this player on "Waiting for opponent…" with the button switched off and
  // the other side never told. The host stops asking when it deals; the new deal
  // clears the guest's.
  useEffect(() => {
    if (!online || !rematchMine || game.phase !== "gameover") return;
    const t = setInterval(() => roomRef.current?.sendRematch(), 2500);
    return () => clearInterval(t);
  }, [online, rematchMine, game.phase]);

  // Both sides have asked — the host deals. Runs on the host only, so there is
  // exactly one dealer and one seed.
  useEffect(() => {
    if (!online || online.role !== "host") return;
    if (rematchMine && rematchTheirs) dealRematch();
    // dealRematch reads refs and setters that are stable enough for this; the
    // guard above is what actually gates it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rematchMine, rematchTheirs, online]);

  /** `doneHint` is a FUNCTION of the resulting state, not a string, because the
   *  useful thing to say after a move is usually a fact about the board it left
   *  behind — "keep going" is a lie if the move just spent the last Gold. The
   *  reducer is pure and hands `next` back synchronously, so the honest version
   *  costs nothing: ask the same engine questions the UI already asks, against
   *  the state the player is about to be looking at. */
  function dispatch(intent: Intent, doneHint?: (next: GameState) => string) {
    try {
      const next = recApply(game, intent);
      setGame(next);
      setSel(null);
      setPending(null);
      setPicks([]);
      setSpellPicks({ ids: [], slots: [] }); // never carry a half-built cast over
      setStaged(null);
      if (doneHint) setHint(doneHint(next));
      if (online) broadcast(next); // sync my move to the other client
    } catch (e) {
      setHint(`⚠ ${(e as Error).message}`);
    }
  }

  // Cast a spell with a 2-second art flash, THEN resolve it. Every human cast
  // (heal/board-AoE on pick; wall/row-AoE + damage on slot-click) routes through
  // here so the spell's art gets its moment before the board changes. The intent
  // is captured now and dispatched against the same (still-my-priority) state.
  function castSpell(intent: Extract<Intent, { type: "CAST_SPELL" }>, doneHint: string) {
    if (castTimerRef.current !== null) return; // a cast is already flashing
    const spell = getSpell(intent.spellId);
    setSel(null);
    setPending(null);
    setPicks([]);
    setCastFlash({ spellId: spell.id });
    setHint(`Casting <b>${spell.name}</b>…`);
    castTimerRef.current = window.setTimeout(() => {
      setCastFlash(null);
      const land = () => {
        castTimerRef.current = null;
        setDelivering(false);
        dispatch(intent);
        setHint(doneHint);
      };
      // A WHOLE-BOARD spell rolls in before it lands — the meteors fall, the
      // wave comes across — so it gets the same short pause the AI's casts
      // have, and its incoming half is timed to it. `dispatch` applies the
      // same intent to the same state, so what lands is what was thrown.
      // `castTimerRef` stays set through the pause: still one cast at a time.
      let next: GameState | null = null;
      try {
        next = applyIntent(game, intent);
      } catch {
        next = null; // dispatch reports it
      }
      const incoming = next ? boardIncomingMs(game, next) : 0;
      if (next && incoming > 0) {
        setDelivering(true);
        playBoardIncoming(game, next, incoming);
        castTimerRef.current = window.setTimeout(land, incoming);
      } else {
        land();
      }
    }, 2000);
  }
  // Clear pending flash timers if the app unmounts mid-cast.
  useEffect(() => () => {
    if (castTimerRef.current !== null) window.clearTimeout(castTimerRef.current);
    if (attackTimerRef.current !== null) window.clearTimeout(attackTimerRef.current);
    if (oppFlashTimerRef.current !== null) window.clearTimeout(oppFlashTimerRef.current);
    if (announceTimerRef.current !== null) window.clearTimeout(announceTimerRef.current);
  }, []);

  // Show the opponent's spell casts too. Their book's `used` flags flip when the
  // AI/remote casts (outside castSpell), so diff for a freshly-used spell and
  // flash its art. Hot-seat: both sides cast locally, so castSpell already covers
  // it. Skipped while a local flash-then-cast is mid-flight (don't interrupt it).
  useEffect(() => {
    // EVERY opponent, not one of them. This read a single seat — `enemyOf` —
    // which is the whole story in a 1v1 and a third of it in a four-player
    // free-for-all: P3 and P4 could cast anything they liked and the board
    // never flashed it, so two of your three opponents played invisibly.
    const opps: PlayerId[] = online
      ? seatsOf(game).filter((p) => p !== online.myId)
      : twoPlayer ? [] : ["P2"];
    const oppKey = opps.join(",");
    if (opps.length === 0) { prevOppSeatRef.current = null; return; }
    // COUNTED, not a set of ids: a book can hold two of a cheap spell, and with
    // a set the opponent's second cast of one changed nothing and never flashed.
    // Counted ACROSS the seats too, so two opponents casting the same spell in
    // one round reads as two casts rather than one.
    const nowUsed = new Map<string, number>();
    for (const p of opps)
      for (const sl of game.players[p]?.spellbook ?? [])
        if (sl.used) nowUsed.set(sl.defId, (nowUsed.get(sl.defId) ?? 0) + 1);
    // RE-BASELINE INSTEAD OF FLASHING, in the three cases where a difference in
    // this set is not somebody casting a spell. Same bug the trap flash above
    // already carries a guard for, and the same cause: the finished game object
    // SURVIVES INTO THE LOBBY, so a diff taken there is against last match.
    //
    //   · not in a match — the lobby, where nothing should flash at all. This
    //     effect never had the `started` gate its two neighbours do.
    //   · a fresh deal (mulligan) — nothing can have been cast yet.
    //   · THE OPPONENT'S SEAT CHANGED, which is the one that actually bit.
    //     Vs the AI the opponent is P2; as an online GUEST it is P1. Joining a
    //     room flips `online` while `game` is still the last match, so the diff
    //     switched to reading the seat the PLAYER had been sitting in — and
    //     every spell they cast last game read as freshly used and flashed, in
    //     the lobby, on top of the versus screen.
    if (!started || game.phase === "mulligan" || prevOppSeatRef.current !== oppKey) {
      prevOppSeatRef.current = oppKey;
      prevOppUsedRef.current = nowUsed;
      return;
    }
    let fresh: string | null = null;
    for (const [id, n] of nowUsed)
      if (n > (prevOppUsedRef.current.get(id) ?? 0)) { fresh = id; break; }
    prevOppUsedRef.current = nowUsed;
    if (fresh !== null && fresh === preFlashedRef.current) {
      preFlashedRef.current = null; // shown BEFORE it landed — see `stagedCast`
      return;
    }
    if (fresh && castTimerRef.current === null) {
      setCastFlash({ spellId: fresh });
      if (oppFlashTimerRef.current !== null) window.clearTimeout(oppFlashTimerRef.current);
      oppFlashTimerRef.current = window.setTimeout(() => { oppFlashTimerRef.current = null; setCastFlash(null); }, 2000);
    }
  }, [game, online, twoPlayer, started]);

  // Announce the OPPONENT's powerful creatures. Their summons resolve outside
  // confirmSummon (AI / remote), so we diff the board for a legendary+ instance
  // we have not seen before. Keyed by instanceId, which is unique per summon, so
  // a card that leaves and is re-summoned announces again — but the same card
  // sitting on the board across renders never re-fires. Skipped while a local
  // announcement or cast flash is mid-flight so nothing gets clobbered.
  useEffect(() => {
    if (!started) return;
    // Every opponent, for the same reason the spell flash needed it: a
    // legendary walking onto the board is the loudest thing that happens in a
    // round, and two of three opponents were doing it silently.
    const opps: PlayerId[] = online
      ? seatsOf(game).filter((p) => p !== online.myId)
      : twoPlayer ? [] : ["P2"];
    let fresh: { defId: string; at: { row: number; col: number } | null } | null = null;
    for (const c of Object.values(game.cards)) {
      if (!c.pos) continue;
      // Keyed by instanceId (unique per summon), so a card sitting on the board
      // across renders never re-fires, while a re-summoned one announces again.
      // EVERY new card is marked seen, mine included — my own already got its
      // preview in confirmSummon, and the owner check below skips it regardless.
      if (seenBigRef.current.has(c.instanceId)) continue;
      seenBigRef.current.add(c.instanceId);
      if (opps.includes(c.owner) && announces(c.defId) && fresh === null)
        fresh = { defId: c.defId, at: c.pos ?? null };
    }
    if (fresh && announceTimerRef.current === null && castTimerRef.current === null) {
      setAnnounce({ defId: fresh.defId, mine: false, at: fresh.at });
      announceTimerRef.current = window.setTimeout(() => {
        announceTimerRef.current = null;
        setAnnounce(null);
      }, 2000);
    }
  }, [game, online, twoPlayer, started]);

  // A new match wipes the board; forget what we announced so the next game's
  // legendaries get their entrance too.
  useEffect(() => {
    if (!started) seenBigRef.current = new Set();
  }, [started]);

  /** Tell the room what I am bringing.
   *
   *  The host updates its own roster directly; a guest re-sends its join, which
   *  the host keys on `clientId` and treats as an update to that seat. Same
   *  message either way, so there is one path for "this is my deck now". */
  function announceMe(ready: boolean) {
    if (!roomRef.current || onlineStartedRef.current) return;
    if (onlineRole === "host") {
      hostReadyRef.current = ready;
      publishLobby();
    } else {
      roomRef.current.sendJoin(
        clientIdRef.current, deckNowRef.current.cards, deckNowRef.current.spells,
        deckNowRef.current.name, [...foilIds], ready, myFoilStats);
    }
  }

  // Changing deck in the lobby re-announces it AND un-readies you — agreeing to
  // start and then swapping your list underneath everyone is exactly what a
  // ready flag is there to prevent.
  const lobbyDeckId = mySeatDeckId;
  useEffect(() => {
    if (!roomRef.current || onlineStartedRef.current || !lobby) return;
    setIAmReady(false);
    announceMe(false);
    // announceMe reads refs that are fresh every render; re-running on the deck
    // id alone is the intent.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lobbyDeckId]);

  // ── online rooms ──────────────────────────────────────────────────────────
  async function hostCreateRoom() {
    if (!onlineConfigured) {
      setNetStatus("⚠ Online isn't configured — set VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY.");
      return;
    }
    const code = (roomCode.trim() || Math.random().toString(36).slice(2, 7)).toUpperCase();
    setRoomCode(code);
    // Opening a new room is a decision to move on from a match left open.
    dropSavedOnline();
    // NOT snapshotted any more: the lobby exists so the host can still change
    // deck after opening the room, and `deckNowRef` is read when it deals.
    // Snapshotted like the deck above: onJoin fires much later, and reading
    // `boardSize` from the closure then would take whatever the picker showed
    // at join time rather than what the host actually opened the room with.
    const hostBoardSize = boardSize;
    const hostName = deckLabel(p1DeckId); // snapshotted with the deck, same reason
    // How many seats this room is for, snapshotted with everything else. Only
    // the Domination board can seat more than two.
    const hostSeatCount = hostBoardSize === DOMINATION_7X7.boardSize ? seatCount : 2;
    lobbyRef.current = [];
    hostSeatCountRef.current = hostSeatCount;
    hostBoardRef.current = hostBoardSize;
    setIAmReady(false);
    setLobby({ seats: [{ seat: "P1", name: hostName, ready: false, host: true }], need: hostSeatCount });
    setNetStatus(hostSeatCount > 2
      ? `Room ${code} open — share this code. 1 of ${hostSeatCount} seated…`
      : `Room ${code} open — share this code. Waiting for your buddy…`);
    onlineStartedRef.current = false;
    const { joinRoom } = await loadRoomApi();
    if (!joinRoom) return;
    roomRef.current = joinRoom(code, "host", {
      onState: (state) => remoteQueue.receive(state),
      onRematch: () => setRematchTheirs(true),
      onChat: receiveChat,
      onJoin: (clientId, guestCards, guestSpells, guestName, guestFoils, guestReady, guestFoilStats) => {
        if (onlineStartedRef.current) return; // already playing — ignore re-joins
        const lobby = lobbyRef.current;
        // A REJOIN keeps its seat. `sendJoin` fires on every subscribe, and a
        // flaky connection can subscribe twice — without this the same person
        // would take two seats and the room would never fill.
        const already = lobby.find((e) => e.clientId === clientId);
        const seat: PlayerId = already?.seat
          ?? (["P2", "P3", "P4"] as const)[lobby.length]
          ?? "P4";
        if (already) {
          // A LOBBY UPDATE: this player changed deck or readiness. Same seat,
          // new contents — which is what makes the lobby a lobby rather than a
          // waiting room.
          already.cards = guestCards;
          already.spells = guestSpells;
          already.name = guestName;
          already.foils = guestFoils ?? [];
          already.foilStats = guestFoilStats;
          already.ready = !!guestReady;
        } else {
          if (lobby.length >= hostSeatCount - 1) return; // room is full
          lobby.push({
            clientId, seat, cards: guestCards, spells: guestSpells,
            name: guestName, foils: guestFoils ?? [], ready: !!guestReady,
            foilStats: guestFoilStats,
          });
        }
        // Tell them which seat they are in, and how full the room is. Sent on a
        // rejoin too, so a guest that missed the first one still learns it.
        roomRef.current?.sendSeat(clientId, seat, lobby.length + 1, hostSeatCount);
        setNetStatus(`Room ${code} — ${lobby.length + 1} of ${hostSeatCount} seated…`);
        publishLobby();
      },
    });
    setOnline({ role: "host", code, myId: "P1" });
  }

  /** HOST: publish the roster so every client renders the same lobby. */
  function publishLobby() {
    const seats: LobbySeat[] = [
      {
        seat: "P1", name: deckNowRef.current.name, ready: hostReadyRef.current,
        host: true,
      },
      ...lobbyRef.current.map((e) => ({
        seat: e.seat, name: e.name?.trim() || "Their deck", ready: e.ready,
      })),
    ];
    setLobby({ seats, need: hostSeatCountRef.current });
    roomRef.current?.sendLobby(seats, hostSeatCountRef.current);
  }

  /** HOST: deal the match everyone in the lobby agreed to.
   *
   *  Separated from `onJoin` on purpose. Dealing the instant the last seat
   *  filled meant the room was never a lobby — nobody could change a deck,
   *  because the game had already started by the time they saw who they were
   *  playing. */
  function hostStartMatch() {
    const lobby = lobbyRef.current;
    const code = roomCode;
    const hostBoardSize = hostBoardRef.current;
    if (onlineStartedRef.current || lobby.length < hostSeatCountRef.current - 1) return;
    onlineStartedRef.current = true;
    const hostCards = deckNowRef.current.cards;
    const hostSpells = deckNowRef.current.spells;
    const hostName = deckNowRef.current.name;
    rememberMyDeck(deckNowRef.current.id);
    const seats: PlayerId[] = ["P1", ...lobby.map((e) => e.seat)];
    const extra = lobby.slice(1).map((e) => ({ id: e.seat as "P3" | "P4", deck: e.cards, spells: e.spells }));
    const g = createInitialState(
      newSeed(), hostCards, lobby[0].cards, seats,
      hostSpells, lobby[0].spells, hostBoardSize,
      undefined, undefined, undefined,
      extra,
    );
    limitStall(g);
    if (hostBoardSize === DOMINATION_7X7.boardSize) g.domination = newDomination(DOMINATION_7X7);
    // The host is the only side that knows EVERY name, so it names the seats
    // and relays them; the others read them off the state message.
    const names: Partial<Record<PlayerId, string>> = { P1: hostName };
    const foils: Partial<Record<PlayerId, string[]>> = { P1: [...foilIds] };
    for (const e of lobby) {
      names[e.seat] = e.name?.trim() || "Their deck";
      foils[e.seat] = e.foils;
    }
    seatNamesRef.current = names;
    setSeatNames(names);
    seatFoilsRef.current = foils;
    setSeatFoils(foils);
    // ...and the same map goes into the STATE, not just the display layer.
    // The host builds the board and broadcasts it, so writing both seats'
    // foils here is what makes the guest's foils real for both clients — the
    // bonus is stamped at summon inside the shared state, and derived from the
    // card id, so neither side has to trust a number the other sent.
    for (const seat of Object.keys(foils) as PlayerId[])
      if (foils[seat]?.length) g.players[seat].foils = [...foils[seat]!];
    // ...and the stats each player REROLLED their foils to, the same way:
    // stamped into the state the host broadcasts, so a guest's rerolls are real
    // on every client. A stat that is not one of the four is dropped, not
    // trusted — it arrived over the wire.
    const seatStats: Partial<Record<PlayerId, Record<string, FoilStat>>> = { P1: { ...myFoilStats } };
    for (const e of lobby) {
      const clean: Record<string, FoilStat> = {};
      for (const [id, st] of Object.entries(e.foilStats ?? {}))
        if ((FOIL_STATS as readonly string[]).includes(st)) clean[id] = st as FoilStat;
      seatStats[e.seat] = clean;
    }
    for (const seat of Object.keys(seatStats) as PlayerId[])
      if (g.players[seat] && Object.keys(seatStats[seat]!).length) g.players[seat].foilStats = seatStats[seat];
    seatFoilStatsRef.current = seatStats;
    setupRef.current = {
      p1: hostCards, p1s: hostSpells, p2: lobby[0].cards, p2s: lobby[0].spells, extra,
      board: hostBoardSize, humans: seats,
    };
    setRematchMine(false); setRematchTheirs(false);
    setGame(g);
    setViewSide("P1");
    setSel(null); setPending(null); setPicks([]); setMullToss([]);
    setHint(seats.length > 2
      ? `All ${seats.length} seated! Mulligan: click cards to send back, then confirm.`
      : "Buddy joined! Mulligan: click cards to send back, then confirm.");
    setOnline({ role: "host", code, myId: "P1" });
    setStarted(true);
    setMatchIntro(true);
    roomRef.current?.sendState(g, { names, foils }); // deal the opening state
  }

  async function guestJoinRoom() {
    if (!onlineConfigured) {
      setNetStatus("⚠ Online isn't configured — set VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY.");
      return;
    }
    const code = roomCode.trim().toUpperCase();
    if (!code) { setNetStatus("Enter the room code your buddy shared."); return; }
    const guestCards = resolveDeckCards(p2DeckId);
    const guestSpells = resolveDeckSpells(p2DeckId);
    const guestName = deckLabel(p2DeckId);
    setNetStatus(`Joining ${code}…`);
    dropSavedOnline(); // same as opening one: this is a different table
    onlineStartedRef.current = false;
    // One id per join attempt. It is what lets the host hand this client a seat
    // and recognise it again if the connection blips and it re-subscribes.
    clientIdRef.current = Math.random().toString(36).slice(2) + Date.now().toString(36);
    mySeatRef.current = "P2";
    const { joinRoom } = await loadRoomApi();
    if (!joinRoom) return;
    roomRef.current = joinRoom(code, "guest", {
      onLobby: (seats, need) => setLobby({ seats, need }),
      onSeat: (clientId, seat, have, need) => {
        if (clientId !== clientIdRef.current) return; // somebody else's seat
        mySeatRef.current = seat;
        setOnline({ role: "guest", code, myId: seat });
        setNetStatus(need > 2
          ? `Seated as ${seat} — ${have} of ${need} in the room…`
          : `Seated as ${seat} — waiting for the host…`);
      },
      onState: guestOnState(code),
      onRematch: () => setRematchTheirs(true),
      onChat: receiveChat,
      onSubscribed: () => roomRef.current?.sendJoin(
        clientIdRef.current, guestCards, guestSpells, guestName, [...foilIds], false, myFoilStats),
    });
    setOnline({ role: "guest", code, myId: "P2" });
  }

  function leaveOnline() {
    roomRef.current?.close();
    roomRef.current = null;
    // Leaving is leaving: the match is not offered back.
    dropSavedOnline();
    // The log belongs to the room, not to the app. Carrying it into the next
    // match would show a stranger the last table's conversation.
    setChat([]); setChatOpen(false); setChatUnread(0);
    onlineStartedRef.current = false;
    setLobby(null);
    setIAmReady(false);
    hostReadyRef.current = false;
    lobbyRef.current = [];
    setOnline(null);
    setNetStatus("");
    setMatchIntro(false); // else it reappears over the next room's deal
    seatNamesRef.current = null;
    setSeatNames(null);
    setRematchMine(false);
    setRematchTheirs(false);
  }
  // Tear the channel down if the tab closes / component unmounts.
  useEffect(() => () => roomRef.current?.close(), []);

  /** Forget the match this device could have rejoined: the offer on screen and
   *  the save behind it. */
  function dropSavedOnline() {
    clearOnlineMatch();
    setSavedOnline(null);
  }

  /** GUEST: what to do with a state from the table. Shared by a first join and a
   *  rejoin, so the two cannot drift on how names, foils or a rematch land. */
  function guestOnState(code: string) {
    return (state: GameState, meta?: StateMeta) => {
      remoteQueue.receive(state);
      // Every state carries them, so a missed opening message is not a
      // permanently nameless versus screen.
      if (meta?.names) { seatNamesRef.current = meta.names; setSeatNames(meta.names); }
      if (meta?.foils) { seatFoilsRef.current = meta.foils; setSeatFoils(meta.foils); }
      // A rematch the host has dealt: clear the handshake and replay the
      // versus screen, rather than leaving the guest on a stale result.
      if (meta?.fresh && onlineStartedRef.current) {
        setRematchMine(false); setRematchTheirs(false);
        setSel(null); setPending(null); setPicks([]); setMullToss([]); setStaged(null);
        setHint("Mulligan: click cards to send back, then confirm.");
        setMatchIntro(true);
      }
      if (!onlineStartedRef.current) {
        onlineStartedRef.current = true;
        // The seat the host gave us, from the ref rather than state: `onSeat`
        // and this callback both close over the same render, so the state set
        // there is not visible here yet.
        setViewSide(mySeatRef.current);
        setSel(null); setPending(null); setPicks([]); setMullToss([]);
        setHint("Connected! Mulligan: click cards to send back, then confirm.");
        setOnline({ role: "guest", code, myId: mySeatRef.current });
        // The deck this guest announced last, from the ref: the lobby let it
        // change after joining, and this closure is from the join.
        rememberMyDeck(deckNowRef.current.id);
        setStarted(true);
        setMatchIntro(true);
      }
    };
  }

  /** TAKE THE SEAT BACK after the app closed mid-match.
   *
   *  The board comes straight up on the saved state, and `joinRoom` is handed
   *  that state WITH its clock: on subscribing it puts the copy back on the wire
   *  and asks the room for anything newer, so whichever side holds the newest
   *  state wins and neither can rewind the other (`net/online.ts`). A host gets
   *  its rematch setup back too — it is the dealer, and without it the match
   *  could be finished but never run back. */
  async function rejoinOnline() {
    if (!onlineConfigured) {
      setNetStatus("⚠ Online isn't configured — set VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY.");
      return;
    }
    // Read AGAIN at the tap rather than trusting the copy loaded at boot. The
    // prompt can sit on Home for longer than a table waits, and another tab may
    // have taken the seat, finished the match or left it since — the save on
    // disk is the only copy that knows.
    const saved = loadOnlineMatch();
    if (!saved) { setSavedOnline(null); return; }
    const { code, role, seat, point } = saved;
    roomRef.current?.close();
    setSavedOnline(null);
    setTab("arena"); // where New Match lands afterwards, as if it started there
    setArenaMode("online");
    markArenaView("online");
    setOnlineRole(role);
    setRoomCode(code);
    clientIdRef.current = saved.clientId;
    mySeatRef.current = seat;
    onlineStartedRef.current = true;
    lobbyRef.current = [];
    setLobby(null);
    setIAmReady(false);
    hostReadyRef.current = false;
    setupRef.current = role === "host" && saved.setup ? { ...saved.setup } : null;
    const names = point.meta?.names ?? null;
    seatNamesRef.current = names;
    setSeatNames(names);
    const foils = point.meta?.foils ?? null;
    seatFoilsRef.current = foils;
    setSeatFoils(foils);
    setChat([]); setChatOpen(false); setChatUnread(0);
    setRematchMine(false); setRematchTheirs(false);
    setGame(point.state);
    setViewSide(seat);
    setSel(null); setPending(null); setPicks([]); setMullToss([]); setStaged(null);
    setMullHeld(null); setSurrenderArmed(false);
    setMatchIntro(false); // a catch-up, not a new deal
    setHint("Rejoined — catching up with the table…");
    setNetStatus(`Rejoined room ${code}.`);
    const { joinRoom } = await loadRoomApi();
    if (!joinRoom) return;
    roomRef.current = joinRoom(code, role, {
      onState: role === "host" ? (state) => remoteQueue.receive(state) : guestOnState(code),
      onRematch: () => setRematchTheirs(true),
      onChat: receiveChat,
    }, point);
    setOnline({ role, code, myId: seat });
    setStarted(true);
  }

  // Publish the live height of the bottom control bar as `--bar-h` on :root. The
  // mobile floating hand anchors above it (calc(var(--bar-h) + …)), so it clears
  // the bar no matter how tall it renders (button wrap, safe-area, phone size).
  // The bar remounts across phases, so each render checks it is still the node
  // being watched — and only a NEW node is measured here, before paint. After
  // that its ResizeObserver does the following: its height flipping with the
  // compact class, a button wrapping, an orientation change or the mobile
  // address bar are all resizes, and an observer reports those before the
  // frame is painted.
  //
  // It used to measure on EVERY render and write the property every time, even
  // unchanged: a forced layout in the middle of each commit, and a new
  // observer, several times per battle step.
  const barRoRef = useRef<ResizeObserver | null>(null);
  const barNodeRef = useRef<HTMLElement | null>(null);
  const barHRef = useRef("");
  useLayoutEffect(() => {
    const bar = bottomRef.current;
    if (!bar || bar === barNodeRef.current) return;
    barNodeRef.current = bar;
    const apply = () => {
      const h = `${Math.round(bar.getBoundingClientRect().height)}px`;
      if (h === barHRef.current) return;
      barHRef.current = h;
      document.documentElement.style.setProperty("--bar-h", h);
    };
    apply();
    barRoRef.current?.disconnect();
    if (typeof ResizeObserver !== "undefined") {
      barRoRef.current = new ResizeObserver(apply);
      barRoRef.current.observe(bar);
    }
  });
  useEffect(() => () => barRoRef.current?.disconnect(), []);

  /** Where a card summoned into this column ACTUALLY lands — the same
   *  resolution `stagedSlot` does, pulled out so the click handlers can ask the
   *  question before anything is staged. */
  function landingSlotFor(col: number, row?: number): Pos | null {
    if (me === null) return null;
    if (game.domination) return row === undefined ? null : ({ row, col } as Pos);
    return { row: summonLandingRow(game, me, col) ?? homeRow(me, game.boardSize), col } as Pos;
  }

  /** DOES THIS PLACEMENT HAVE ANYTHING TO CONFIRM?
   *
   *  The confirm step exists for ONE reason: a card with a hostile on-summon
   *  effect paints a red area when it is staged, and that area is information
   *  the player did not have when they picked the square. Committing before
   *  they can read it would be asking them to agree to something unseen.
   *
   *  A card with no such effect paints nothing. For those the confirm was a
   *  second press that added no fact — and it charged for it: three taps per
   *  card, a bar over the hand, and a full opening deploy costing eighteen
   *  presses instead of twelve. Note that moving a card on the board has never
   *  asked twice, so the summon was also the odd one out.
   *
   *  So: confirm when there is a picture to read, place when there is not. */
  function needsConfirm(handId: string, col: number, row?: number): boolean {
    if (me === null) return false;
    const h = game.players[me].hand.find((c) => c.handId === handId);
    const slot = landingSlotFor(col, row);
    if (!h || !slot) return true; // unknown = ask; never commit on a guess
    // ...and a card with an ARRIVAL STRIKE asks too, whenever there is an enemy
    // on the board for it to be about: the shaded reach is the fact the player
    // needs, even when nobody is standing in it yet.
    const a = arrivalStrike(game, getDef(h.defId), me, slot);
    if (!a) return false;
    return a.victims.length > 0
      || (a.reach.length > 0 && Object.values(game.cards).some((c) => c.pos && c.owner !== me && c.curHp > 0));
  }

  /** WHAT TO SAY AFTER A SUMMON LANDS.
   *
   *  It used to be the flat "Summoned. Keep going, or Pass Priority." every
   *  time — including when the summon had just spent the last Gold, which is
   *  the first thing a new player reads after their opening deploy. "Keep
   *  going" then sends them tapping at a hand where nothing is playable, and
   *  the game looks broken rather than finished.
   *
   *  `summonSquare` is the same question the hand's own glow asks, so this
   *  cannot disagree with which cards are lit. */
  function summonHint(next: GameState): string {
    if (me === null) return "Summoned.";
    const verb = next.opening ? "Deployed" : "Summoned";
    if (next.players[me].hand.some((h) => summonSquare(next, me, h.handId)))
      return `${verb}. Keep going, or <b>Pass</b>.`;
    // Nothing else is playable — say WHICH wall was hit, because the two have
    // opposite answers: a full row wants a card moved forward, an empty purse
    // wants the round to end.
    const roomLeft = next.domination
      ? homeSlots(next, me).some((sq) => !cardAt(next, sq.row, sq.col))
      : openHomeSlots(next, me).length > 0;
    if (!roomLeft) return `${verb}. Your Home row is full — <b>Pass</b>.`;
    return next.opening
      ? `${verb}. Nothing else fits your opening — <b>Pass</b>.`
      : `${verb}. Nothing else in hand is affordable yet — <b>Pass</b>.`;
  }

  /** Stage for confirm, or just place it — see `needsConfirm`. */
  function stageOrPlace(handId: string, col: number, row?: number) {
    if (needsConfirm(handId, col, row)) {
      setStaged({ handId, col, row });
      const h = me !== null ? game.players[me].hand.find((c) => c.handId === handId) : undefined;
      const slot = landingSlotFor(col, row);
      const a = h && slot && me !== null ? arrivalStrike(game, getDef(h.defId), me, slot) : null;
      setHint(a
        ? `Confirm placement — ${a.says}. <b>Red</b> marks what it hits; the faint red is everything it can reach from there.`
        : "Confirm placement — <b>red</b> marks where its on-summon effect lands.");
      return;
    }
    placeSummon(handId, col, row);
  }

  // Confirm / cancel a staged summon placement.
  function confirmSummon() {
    if (!staged) return;
    placeSummon(staged.handId, staged.col, staged.row);
  }

  /** Commit a summon. Reached from the confirm bar, and directly from the slot
   *  click / drop for the placements that have nothing to confirm. */
  function placeSummon(handId: string, col: number, row?: number) {
    if (me === null) return;
    const staging = game.players[me].hand.find((h) => h.handId === handId);
    const intent: Intent = {
      type: "SUMMON", player: me, handId, col, row,
      // The player's remembered default for this card, if they set one. Read
      // here and sent WITH the intent, so the engine stays pure and an online
      // peer replaying it lands on the same mode.
      // The match-wide choice wins over a card's remembered default: it is the
      // later, broader decision, and "All Full-Auto" means all of them.
      autoMode: matchAuto ?? (staging ? autoPrefFor(staging.defId) : undefined),
    };
    const card = staging;
    // A legendary+ gets its art up BEFORE it lands, the same hold-then-dispatch
    // the spell flash uses. Guarded on the timer so a second summon can't land
    // mid-announcement and dispatch out of order.
    if (card && announces(card.defId) && announceTimerRef.current === null) {
      const defId = card.defId;
      setStaged(null);
      setSel(null);
      // The same three-step resolve as the SUMMON reducer (phases.ts): the row
      // asked for, else the first open one up the column, else the home row.
      // Reading it here rather than guessing the home row means the card is
      // lowered onto the square it actually takes when the home row is full.
      const landing = row ?? summonLandingRow(game, me, col) ?? homeRow(me, game.boardSize);
      setAnnounce({ defId, mine: true, at: { row: landing, col } });
      setHint(`Summoning <b>${getDef(defId).name}</b>…`);
      announceTimerRef.current = window.setTimeout(() => {
        announceTimerRef.current = null;
        setAnnounce(null);
        dispatchStrike(intent, summonHint);
      }, 2000);
      return;
    }
    // A summon that strikes as it lands is delivered first (dispatchStrike);
    // one that does not lands at once.
    dispatchStrike(intent, summonHint);
  }
  function cancelSummon() {
    setStaged(null);
    setHint("Placement cancelled — pick another slot, or a different card.");
  }

  // Drag-to-summon: grab a hand card, drag over a home slot (live red preview),
  // drop to stage it for confirm.
  function onDragStartCard(handId: string) {
    if (me === null || game.phase !== "prep" || game.prep?.priority !== me) return;
    // Same gate as the tap, and now literally the same call: some SQUARE has to
    // be willing to take the card, otherwise the drag arms a summon with nowhere
    // to drop it.
    if (!summonSquare(game, me, handId)) return;
    setSel({ kind: "hand", handId }); // arm so the legal home slots light up
    setStaged(null);
    setDrag(handId);
    setDragCol(null);
    setDragRow(null);
  }
  function onDragEndCard() {
    setDrag(null);
    setDragCol(null);
    setDragRow(null);
  }
  function onSlotDragOver(row: number, col: number) {
    if (dragCol !== col) setDragCol(col);
    if (dragRow !== row) setDragRow(row);
  }
  function onSlotDrop(_row: number, col: number) {
    if (drag === null || me === null) return;
    // Try the square itself first (a Domination shrine), then the column.
    if (game.domination && canSummon(game, me, drag, col, _row).ok) {
      const handId = drag;
      setDrag(null);
      setDragCol(null);
      setDragRow(null);
      stageOrPlace(handId, col, _row);
      return;
    }
    const chk = canSummon(game, me, drag, col);
    if (!chk.ok) {
      setHint(`⚠ ${chk.reason ?? "Home row only."}`);
      setDrag(null);
      setDragCol(null);
      setDragRow(null);
      return;
    }
    const handId = drag;
    setDrag(null);
    setDragCol(null);
    setDragRow(null);
    // A DROP IS ALREADY A DELIBERATE, AIMED GESTURE — and the drag painted the
    // red area live the whole way in, so for these there is even less left to
    // confirm than for a tap. It still asks when there IS an area, because the
    // finger is over the square and the picture is under it.
    stageOrPlace(handId, col);
  }

  // ── legality highlights ───────────────────────────────────────────────────
  /** Home-row columns that could take a summon at all. Empty = the row is full
   *  (or captured/contested) end to end, so nothing in hand is placeable no
   *  matter what it costs — a board problem, not a Gold problem. */
  // "Is there anywhere to put a card" — the Home row's open columns on a
  // standard board, the free shrines in Domination.
  const openSlots = useMemo(
    () => (game.domination
      ? homeSlots(game, view).filter((sq) => !cardAt(game, sq.row, sq.col))
      : openHomeSlots(game, view)),
    [game, view]);

  /** Which hand cards can actually be summoned right now, asked of the engine
   *  card-by-card over every column — the SAME canSummon that decides which
   *  slots glow. The hand used to answer this itself with `cost <= gold`, which
   *  drifted from the real rule in both directions: with a full home row every
   *  affordable card still lit up and armed a summon no slot would accept (tap
   *  it and the board just sits there), and during the FREE opening deployment
   *  — where Gold is 0 and slots are the currency — every card read as broke. */
  const summonableHandIds = useMemo(() => {
    const out = new Set<string>();
    for (const h of game.players[view].hand)
      if (summonSquare(game, view, h.handId)) out.add(h.handId);
    return out;
  }, [game, view]);

  const legalSlots: Pos[] = useMemo(() => {
    if (game.phase !== "prep") return [];
    const hr = homeRow(view, game.boardSize);
    if (sel?.kind === "hand") {
      const out: Pos[] = [];
      for (let col = 0; col < game.boardSize; col++)
        if (canSummon(game, view, sel.handId, col).ok)
          // The LANDING square, which is the Home row until the Home row has
          // been captured out from under this side — then it is forward of it,
          // and lighting the padlocked square instead sent the player clicking
          // at a slot nothing can stand on.
          out.push({ row: summonLandingRow(game, view, col) ?? hr, col } as Pos);
      // DOMINATION deploy squares: the four neutral shrines, plus the rings of
      // any Point this side holds. Read from `homeSlots` rather than the map's
      // shrine list, so a Point that flips takes its landing squares with it
      // without this having to know the rule.
      if (game.domination)
        for (const sq of homeSlots(game, view))
          if (canSummon(game, view, sel.handId, sq.col, sq.row).ok)
            out.push({ row: sq.row, col: sq.col } as Pos);
      return out;
    }
    if (sel?.kind === "card") return legalMoves(game, view, sel.instanceId);
    if (sel?.kind === "spell") {
      const spell = getSpell(sel.spellId);
      // Full Reroute alternates: after picking a card, every open slot lights up.
      if (spell.rerouteCount && spellPicks.ids.length > spellPicks.slots.length) {
        const open: Pos[] = [];
        for (let r = 0; r < game.boardSize; r++)
          for (let c = 0; c < game.boardSize; c++) {
            const occ = cardAt(game, r, c);
            const vacating = occ != null && spellPicks.ids.includes(occ.instanceId);
            const taken = spellPicks.slots.some((o) => o.row === r && o.col === c);
            if ((!occ || vacating) && !isCaptured(game, r, c) && !taken)
              open.push({ row: r, col: c } as Pos);
          }
        return open;
      }
      if (spell.kind === "trap") {
        // Any empty, uncaptured, untrapped square — anywhere on the board. Range
        // is not the constraint for a mine; the opponent's movement is.
        const slots: Pos[] = [];
        for (let r = 0; r < game.boardSize; r++)
          for (let c = 0; c < game.boardSize; c++)
            if (canCastSpell(game, view, spell.id, { row: r, col: c }).ok)
              slots.push({ row: r, col: c } as Pos);
        return slots;
      }
      if (spell.kind === "wall") {
        // Highlight every slot of each legal row so the whole row glows.
        const out: Pos[] = [];
        for (const r of legalWallRows(game, view, spell))
          for (let col = 0; col < game.boardSize; col++) out.push({ row: r, col } as Pos);
        return out;
      }
      if (spell.kind === "aoe" && spell.area !== "board") {
        // Row / two-row AoE: glow every legal target row. Asking canCastSpell
        // rather than re-deriving the rule here is the point — a two-row sweep
        // has to clear the Home-slot gate on the row it SPILLS into as well,
        // and a second copy of that check is a second chance to get it wrong.
        const out: Pos[] = [];
        for (let r = 0; r < game.boardSize; r++) {
          if (!canCastSpell(game, view, spell.id, { row: r }).ok) continue;
          for (let col = 0; col < game.boardSize; col++) out.push({ row: r, col } as Pos);
        }
        return out;
      }
    }
    return [];
    // spellPicks: the reroute glow above flips between "pick a card" and "pick
    // its square" on every pick, so it must recompute on one. It was missing,
    // and Flanking Order / Full Reroute lit no destinations after a card pick.
  }, [game, sel, view, spellPicks]);

  // Which SIDE the armed spell is asking the caster to click, if it wants a card
  // at all. Three separate things read this — which cards glow, what colour they
  // glow, and whether the opponent's team is dimmed — and they each used to
  // re-derive it from `spell.kind`, which is why they disagreed. One answer.
  const armedPickSide = useMemo<"enemy" | "ally" | null>(() => {
    if (sel?.kind !== "spell") return null;
    const spell = getSpell(sel.spellId);
    switch (spellPickKind(spell)) {
      case "enemy": return "enemy";
      case "ally":
      case "command":
      case "cards": return "ally";
      // A modal spell asks for its mode first; the mode decides the side.
      case "mode": return sel.mode === "shield" ? "ally" : sel.mode ? "enemy" : null;
      default: return null; // row / slot / nothing — not a card pick
    }
  }, [sel]);

  // THE WARD. Spells that pick a card or a row cannot touch the opponent's home
  // (summon) row (rules.ts `canAoeRow` / `canSpellHitEnemy` / `canPlaceWallRow`);
  // board-wide sweeps and two-row sweeps can. Nothing said so: the row simply
  // never lit, and a player aiming at the card sitting there read it as a bug
  // (owner, 2026-12-13). So while a spell is armed that cannot reach that row,
  // the row wears a visible ward and says why. Asked through the same legality
  // checks the glow uses, so the ward and the rule cannot disagree.
  const wardRow = useMemo<number | null>(() => {
    if (sel?.kind !== "spell" || game.phase !== "prep" || seatsOf(game).length !== 2) return null;
    const spell = getSpell(sel.spellId);
    const enemyHome = homeRow(enemyOf(view), game.boardSize);
    if (armedPickSide === "enemy") return enemyHome;
    if (spell.kind === "wall") return enemyHome;
    if (spell.kind === "aoe" && spell.area !== "board") {
      for (let r = 0; r < game.boardSize; r++)
        if (aoeRowsHit(spell, r).includes(enemyHome) && canCastSpell(game, view, spell.id, { row: r }).ok) return null;
      return enemyHome;
    }
    return null;
  }, [sel, game, view, armedPickSide]);

  // A reroute spell with at least one card already given its new square — the
  // Pass button becomes "Move N" and casts what has been placed so far.
  const rerouteReady = sel?.kind === "spell" && !!getSpell(sel.spellId).rerouteCount
    && spellPicks.slots.length > 0;

  const awaitingId = game.battle?.awaitingInput ?? null;
  const legalTargetIds: string[] = useMemo(() => {
    // Prep-phase damage spell armed → its legal enemy targets glow.
    if (sel?.kind === "spell") {
      const spell = getSpell(sel.spellId);
      // Rewire / Full Reroute pick the caster's OWN cards — the ones not yet
      // chosen glow, so the second pick cannot repeat the first.
      if (spell.swapAllies || (spell.rerouteCount && spellPicks.ids.length === spellPicks.slots.length))
        return boardCards(game, view)
          .filter((c) => c.curHp > 0 && !spellPicks.ids.includes(c.instanceId))
          .map((c) => c.instanceId);
      // A capped battle command names its own: every kin that can still be
      // given the order, minus the ones already holding it.
      if (spell.command)
        return spellCommandTargets(game, view, spell)
          .filter((c) => !spellPicks.ids.includes(c.instanceId))
          .map((c) => c.instanceId);
      if (armedPickSide === "ally")
        return spellAllyTargets(game, view, spell).map((c) => c.instanceId);
      return armedPickSide === "enemy"
        ? spellEnemyTargets(game, view).map((t) => t.instanceId)
        : [];
    }
    if (!awaitingId || !pending) return [];
    if (pending === "special") {
      const def = getDef(game.cards[awaitingId].defId);
      if (!def.special) return [];
      const list =
        def.special.targetSide === "ally"
          ? validAllyTargets(game, awaitingId)
          : specialTargets(game, awaitingId);
      return list.map((t) => t.instanceId);
    }
    // A DIVE is not a swing. `plummetTargets` keeps only the bodies the drop can
    // actually FINISH (curHp strictly under the dive’s DMG), and the basic list
    // is by construction a strict SUPERSET of it. Falling through to
    // `validTargets` here lit up every enemy in reach — including the fat ones
    // the dive cannot kill — and the engine then slid the pick onto the first
    // legal victim, so tapping the 12 HP body killed the 3 HP one beside it.
    if (pending === "plummet")
      return plummetTargets(game, awaitingId).map((t) => t.instanceId);
    // SEARCH AND RESCUE names its ally, so the allies it can trade places with
    // glow (not the enemies a basic would hit). A tap picks one; CONFIRM sends it.
    if (pending === "talent") {
      const allies = talentAllyChoices(game, awaitingId);
      if (allies.length > 0) return allies.map((t) => t.instanceId);
      // A PICKED Talent glows what IT can reach — Starfall's whole board, a
      // corridor's four ways on Domination — not what a basic could.
      if (game.cards[awaitingId] && talentIsPicked(game, getDef(game.cards[awaitingId].defId).talent))
        return talentTargets(game, awaitingId).map((t) => t.instanceId);
    }
    // Ice Armor (Glacius): its allies in reach glow too — never part of
    // `validTargets`, so only the player is ever offered them.
    return [...validTargets(game, awaitingId), ...allyShieldTargets(game, awaitingId)].map((t) => t.instanceId);
  }, [game, awaitingId, pending, sel, view, armedPickSide, spellPicks]);

  // Enemy targets (basics / attack-specials / damage spells) glow RED; friendly
  // (ally-target heal specials) stay green.
  const targetsAreEnemies = useMemo(() => {
    if (legalTargetIds.length === 0) return false;
    if (sel?.kind === "spell") return armedPickSide === "enemy";
    if (pending === "special" && awaitingId) {
      const side = getDef(game.cards[awaitingId].defId).special?.targetSide;
      return side !== "ally" && side !== "self"; // self-buffs aren't hostile targets
    }
    // An ally-picking Talent's glow is friendly, like an ally Special's.
    if (pending === "talent" && awaitingId && talentAllyChoices(game, awaitingId).length > 0) return false;
    return true; // basic attack
  }, [legalTargetIds, sel, pending, awaitingId, game, armedPickSide]);

  // The active placement — either a card being DRAGGED over a home column (live
  // preview) or a STAGED summon awaiting confirm. Both drive the same red
  // on-summon area preview + green "place here" slot.
  const activeHandId = staged?.handId ?? drag ?? null;
  const activeCol = staged ? staged.col : dragCol;
  // WHERE THE CARD ACTUALLY ARRIVES — resolved exactly as the reducer resolves
  // it, rather than assumed to be the Home row. Both of the places that assumed
  // it drew the ghost and the red on-summon area on the wrong square:
  //
  //   • a Domination summon names its own SQUARE (a shrine, or a ring of a Point
  //     this side holds) and the ghost appeared on the Home row — a row that mode
  //     does not even use.
  //   • a Home row captured end to end lands the card FORWARD of it
  //     (`summonLandingRow`), and the preview still pointed at the padlocked
  //     square the card could not occupy.
  //
  // A staged square names its own row; a drag reads the square it is hovering.
  const activeRow = staged?.row ?? dragRow ?? null;
  const stagedSlot: Pos | null = useMemo(() => {
    if (activeHandId === null || activeCol === null || me === null) return null;
    if (game.domination) {
      // No Home row to fall back to — the square is the address, so an unknown
      // one means there is nothing honest to draw.
      return activeRow === null ? null : ({ row: activeRow, col: activeCol } as Pos);
    }
    const row = summonLandingRow(game, me, activeCol) ?? homeRow(me, game.boardSize);
    return { row, col: activeCol } as Pos;
  }, [activeHandId, activeCol, activeRow, me, game]);
  /** The staged summon's arrival strike: who it hits (`previewArea`, solid
   *  red) and how far it reaches (`previewReach`, faint) — see `arrivalStrike`. */
  const arrival = useMemo(() => {
    if (activeHandId === null || stagedSlot === null || me === null) return null;
    const h = game.players[me].hand.find((c) => c.handId === activeHandId);
    if (!h) return null;
    return arrivalStrike(game, getDef(h.defId), me, stagedSlot);
  }, [activeHandId, stagedSlot, me, game]);
  const previewArea: Pos[] = useMemo(() => {
    if (activeHandId === null || stagedSlot === null || me === null) return [];
    const h = game.players[me].hand.find((c) => c.handId === activeHandId);
    if (!h) return [];
    const own = previewOnSummonArea(game, getDef(h.defId), me, stagedSlot);
    const extra = (arrival?.victims ?? []).filter((v) => !own.some((p) => p.row === v.row && p.col === v.col));
    return [...own, ...extra];
  }, [activeHandId, stagedSlot, me, game, arrival]);
  const previewReach: Pos[] = useMemo(() => arrival?.reach ?? [], [arrival]);
  // THE BOSS TELEGRAPH — the countdown badges, and the red zone under the
  // Special that lands at the end of this round. Both come back empty for any
  // fight without a boss clock in it, so every other mode is untouched.
  const telegraphs = useMemo(() => bossTelegraphs(game), [game]);
  const blast = useMemo(() => (view === null ? [] : telegraphBlast(game, view)), [game, view]);
  // Drop a stale stage if the context changes (different card, phase, priority).
  useEffect(() => {
    if (!staged) return;
    const ok =
      me !== null && game.phase === "prep" && game.prep?.priority === me &&
      sel?.kind === "hand" && sel.handId === staged.handId &&
      game.players[me].hand.some((h) => h.handId === staged.handId);
    if (!ok) setStaged(null);
  }, [staged, me, game, sel]);

  // ── interactions ──────────────────────────────────────────────────────────
  function onPickHand(handId: string) {
    if (!me || game.phase !== "prep" || game.prep?.priority !== me) {
      setHint("You can summon during your prep priority turn.");
      return;
    }
    const p = game.players[me];
    const def = getDef(p.hand.find((h) => h.handId === handId)!.defId);
    // Never arm a summon that no square would take: the hint would send the
    // player hunting for a glowing slot that doesn't exist. Ask the engine
    // about a square that IS open, so its refusal is about the card (Gold, the
    // opening ceiling) rather than about whichever square happens to be first.
    //
    // `homeSlots` rather than the Home row, because Domination has no Home row
    // — it deploys at the four shrines. Asking the old column-addressed
    // question there refused every card before it could even be armed, which
    // is a hand you cannot play at all.
    const dom = !!game.domination;
    const spots = homeSlots(game, me);
    // ONE CAPTURED SQUARE USED TO LOCK THE WHOLE HAND. "Open" was read as
    // `!cardAt` — occupancy and nothing else — and the engine was then asked
    // about `open[0]` ALONE. A captured Home slot holds no card once its captor
    // walks off, so it passed that filter, sorted first by column, and answered
    // "Slot is permanently captured" for every card the player tapped, with the
    // rest of the Home row standing wide open. Measured on both duel boards:
    // one captured slot at column 0, engine says yes on columns 1..n-1, the
    // hand strip lights the card as playable — and tapping it is refused.
    //
    // It only ever bit HERE, which is why it looked so arbitrary: the drag path
    // and `summonableHandIds` both loop every square already, so the card lit
    // up, dragged fine, and refused the tap. And it only bit in the 4x4/5x5
    // duel, because that is the only mode where slots are captured at all
    // (Void Tower and Domination both switch capture off) — on a four-wide
    // Home row, one lost square is a quarter of the deployment.
    //
    // So ask about EVERY square and arm if any one of them will take the card.
    if (!summonSquare(game, me, handId)) {
      // The card tapped is the one on show now (Hand's readout). Stand down a
      // different card left armed, or the Home row keeps glowing for a card
      // the player is no longer looking at — and a tap on it would summon that.
      if (sel?.kind === "hand") {
        setSel(null);
        setStaged(null);
      }
      // Nothing takes it. To say WHY, ask a square that is genuinely free —
      // `openHomeSlots` is the engine's own answer to that, capture and contest
      // included — because canSummon tests the card before it tests the square,
      // so a free square's refusal is about the card (Gold, the opening
      // ceiling). No free square at all means the board is the problem.
      const free = dom
        ? spots.find((sq) => !cardAt(game, sq.row, sq.col) && !isCaptured(game, sq.row, sq.col))
        : openHomeSlots(game, me).map((col) => ({ row: homeRow(me, game.boardSize), col }))[0];
      if (!free) {
        setHint(dom
          ? "⚠ All four shrines are taken — move a card off one, or wait."
          : "⚠ Your Home row is full — move a card forward, or wait for a slot to clear.");
        return;
      }
      const chk = canSummon(game, me, handId, free.col, dom ? free.row : undefined);
      setHint(
        chk.reason === "Not enough Gold"
          ? `⚠ Not enough Gold for ${def.name} (costs ${effectiveSummonCost(game, view, def.id)}).`
          : `⚠ ${chk.reason ?? `Can't summon ${def.name} right now.`}`,
      );
      return;
    }
    setSel({ kind: "hand", handId });
    setHint(`Summoning <b>${def.name}</b> — tap a glowing ${dom ? "shrine" : "Home slot"}.`);
  }

  function onPickSpell(spellId: string) {
    if (!me || game.phase !== "prep" || game.prep?.priority !== me) {
      setHint("You can cast spells during your prep priority turn.");
      return;
    }
    const spell = getSpell(spellId);
    // Modal "choice" spell (Chill): pick attack vs shield before targeting.
    if (spell.kind === "choice") {
      setSpellChoice(spellId);
      setHint(`<b>${spell.name}</b> — choose how to cast.`);
      return;
    }
    // A capped BATTLE COMMAND: the caster names who carries the order out.
    //
    // When the cap is at or above the number of kin actually standing, every one
    // of them obeys and there is nothing to choose — fire on the spot rather
    // than walk the player through a decision with exactly one outcome. That
    // also keeps the common early-board case (one or two DAWN cards down) a
    // single tap, the way it has always been.
    if (spellPickKind(spell) === "command") {
      const kin = spellCommandTargets(game, me, spell);
      const max = spell.command?.max ?? kin.length;
      if (kin.length === 0) {
        setHint(`⚠ No ${spell.element} card to command.`);
        return;
      }
      if (kin.length <= max) {
        const ids = kin.map((c) => c.instanceId);
        const chk = canCastSpell(game, me, spellId, { targetIds: ids });
        if (chk.ok) {
          castSpell({ type: "CAST_SPELL", player: me, spellId, targetIds: ids }, `Cast <b>${spell.name}</b>.`);
        } else {
          setHint(`⚠ ${chk.reason}`);
        }
        return;
      }
      setSel({ kind: "spell", spellId });
      setPending(null);
      setPicks([]);
      setSpellPicks({ ids: [], slots: [] });
      setAimedSpellRow(null);
      setHint(`Casting <b>${spell.name}</b> — click ${max} ${spell.element} allies to carry out the order.`);
      return;
    }
    // Anything that asks the player for nothing resolves on the spot. Read from
    // spellPickKind rather than re-derived here — this decision is duplicated in
    // the highlight and the click handler, and getting it wrong makes a spell
    // uncastable by hand (which it did, twice).
    if (spellPickKind(spell) === "none") {
      const chk = canCastSpell(game, me, spellId, {});
      if (chk.ok) {
        castSpell({ type: "CAST_SPELL", player: me, spellId }, `Cast <b>${spell.name}</b>.`);
      } else {
        setHint(`⚠ ${chk.reason}`);
      }
      return;
    }
    setSel({ kind: "spell", spellId });
    setPending(null);
    setPicks([]);
    setSpellPicks({ ids: [], slots: [] });
    setAimedSpellRow(null);
    // Walls + row/two-row AoE pick a row; traps pick a single empty SLOT;
    // damage spells pick an enemy.
    const picksRow = spell.kind === "wall" || spell.kind === "aoe";
    setHint(
      spell.swapAllies
        ? `Casting <b>${spell.name}</b> — click two of your own cards to swap them.`
      : spell.rerouteCount
        ? `Casting <b>${spell.name}</b> — click one of your cards, then where it should go.`
      : spell.kind === "trap"
        ? `Setting <b>${spell.name}</b> — click a glowing empty slot. Only you will see it.`
        : spell.kind === "aoe" && spell.area === "tworows"
          ? `Casting <b>${spell.name}</b> — click a glowing row to <b>aim</b> it; the two rows it sweeps light up, then press <b>Cast</b>.`
        : picksRow
          ? `Casting <b>${spell.name}</b> — click a glowing row.`
        : spellPickKind(spell) === "ally"
          ? `Casting <b>${spell.name}</b> — click the ${spell.element} ally to bolster.`
          : `Casting <b>${spell.name}</b> — click a glowing enemy target.`,
    );
  }

  // Resolve a modal "choice" spell's mode. EITHER mode then arms a card pick —
  // shield used to fire immediately at whichever ally had the lowest HP, which
  // took the decision away from the caster in the one spell built around making
  // a decision.
  function chooseSpellMode(mode: "attack" | "shield") {
    if (!me || !spellChoice) return;
    const spellId = spellChoice;
    const spell = getSpell(spellId);
    setSpellChoice(null);
    // Fail early only if there is NOTHING to aim this mode at — check
    // AVAILABILITY, not a specific pick. canCastSpell({ mode }) demands a
    // targetId a choice spell can't have yet (the player clicks it next), so it
    // always failed here and the targeting never armed.
    const available =
      mode === "shield"
        ? spellAllyTargets(game, me, spell).length > 0
        : spellEnemyTargets(game, me).length > 0;
    if (!available) {
      setHint(mode === "shield" ? `⚠ No ${spell.element} ally to shield.` : "⚠ No enemy in range.");
      return;
    }
    setSel({ kind: "spell", spellId, mode });
    setPending(null);
    setPicks([]);
    setSpellPicks({ ids: [], slots: [] });
    setAimedSpellRow(null);
    setHint(
      mode === "shield"
        ? `Casting <b>${spell.name}</b> — click the ${spell.element} ally to shield.`
        : `Casting <b>${spell.name}</b> — click a glowing enemy to freeze.`,
    );
  }

  // Max target picks for the armed action. Basics: assign each of the card's
  // hits (repeats stack). Specials: the `targets` param, but capped at how many
  // valid targets actually exist — a "hit all" sentinel (99) never means "click
  // 99 times", it means "everyone in range".
  const maxPicks = (() => {
    if (!awaitingId || !pending) return 1;
    const def = getDef(game.cards[awaitingId].defId);
    if (pending === "basic") return effectiveBasicHits(game.cards[awaitingId], game);
    // A Talent places its shots as a Special does (see talentPickCap).
    if (pending === "talent") {
      const cap = talentPickCap(def.talent);
      return talentShotsStack(def.talent) ? cap : Math.max(1, Math.min(cap, legalTargetIds.length));
    }
    // An aimed corridor takes exactly ONE pick, because the pick is a DIRECTION
    // rather than a victim — the engine fills the rest of the lane in itself.
    if (pending === "special" && game.domination && specialAimable(def.special)) return 1;
    // An anchored AREA takes exactly one pick too: the pick is the near corner
    // of the footprint, and the engine fills the square in behind it. Without
    // this Airburst's `targets: 99` became a one-click-per-body volley.
    if (pending === "special" && specialAreaShape(def.special)) return 1;
    const cap = Number(def.special?.params?.targets ?? 1);
    // Shots that stack can all go on one card, so the cap is the shot count
    // itself rather than how many cards are in reach.
    if (pending === "special" && specialShotsStack(def.special)) return Math.max(1, cap);
    return Math.max(1, Math.min(cap, legalTargetIds.length));
  })();

  /** A PLAYER'S OWN BATTLE ACTION, delivered before it lands: the card winds
   *  up and throws, or lunges, for ATTACK_MS, then the turn is dispatched and
   *  the hit lands with its numbers. The same pause the AI's turns already
   *  had. `dispatch` applies the same intent to the same state, so what was
   *  thrown is what lands; an action that attacks nothing (a skip, a buff)
   *  dispatches at once. */
  function dispatchStrike(intent: Intent, doneHint?: (next: GameState) => string) {
    if (attackTimerRef.current !== null) return; // one strike at a time
    let next: GameState | null = null;
    try {
      next = applyIntent(game, intent);
    } catch {
      next = null; // dispatch reports it
    }
    const ms = next ? attackDeliveryMs(game, next) : 0;
    if (!next || ms === 0) {
      dispatch(intent, doneHint);
      return;
    }
    // Disarm the prompt and the staged summon now: the action is committed,
    // and nothing should still be asking for it during the delivery.
    setPending(null);
    setPicks([]);
    setSel(null);
    setStaged(null);
    setDelivering(true);
    playAttack(game, next, ms);
    attackTimerRef.current = window.setTimeout(() => {
      attackTimerRef.current = null;
      setDelivering(false);
      dispatch(intent, doneHint);
    }, ms);
  }

  function firePicks(finalPicks: string[]) {
    if (!awaitingId) return;
    const owner = game.cards[awaitingId].owner;
    // Never issue an action for a card I don't control (online opponent / AI).
    if (me !== owner) return;
    dispatchStrike({
      type: "BATTLE_ACTION",
      player: owner,
      action: pending!,
      targetIds: finalPicks,
    });
  }

  /** Open a tapped card, unless it is under the action ring, where a tap that
   *  missed a chip lands on the card beneath it (owner's call). There the first
   *  tap only lines the card up (outlined, with a hint) and a second tap on it
   *  opens it. Anywhere else, or with no ring up, one tap opens as it always
   *  did. Only the battle taps that INSPECT come through here; a target pick
   *  stays one tap. */
  function inspectTapped(card: CardInstance) {
    const acting = awaitingId ? game.cards[awaitingId]?.pos : null;
    const near = wheelUp && underWheel(acting, card.pos);
    if (wheelTap(linedUp, card.instanceId, near) === "open") {
      if (linedUp === card.instanceId) setHint(hintBeforeLineUp.current);
      setLinedUp(null);
      setDetailId(card.instanceId);
      return;
    }
    if (linedUp === null) hintBeforeLineUp.current = hint;
    setLinedUp(card.instanceId);
    setHint(`Tap <b>${getDef(card.defId).name}</b> again to open it.`);
  }

  function onSlotClick(row: number, col: number) {
    const clicked = cardAt(game, row, col);

    // Battle-phase target pick — click up to maxPicks targets (repeat a
    // target to stack hits on it); fires automatically at the cap. A click on a
    // non-target card just inspects it (the pick prompt stays armed).
    if (awaitingId && pending) {
      // Area Special previewed: its zone is fixed, so a click just inspects —
      // press Confirm to fire.
      if (pending === "special" && specialAoE) {
        if (clicked) inspectTapped(clicked);
        return;
      }
      // An armed Talent takes no target, so nothing on the board is glowing and
      // "pick a glowing card" would be a lie. A click inspects; the board is not
      // where the decision is.
      //
      // ...EXCEPT Search and Rescue, which trades places with an ally the player
      // names. Its allies glow (`legalTargetIds`), a tap picks one (and a later
      // tap re-picks), and CONFIRM sends that ally. Picking only aims it: the
      // Talent is spent once per game, so it never fires on the tap itself.
      if (pending === "talent") {
        if (clicked && talentAllyChoices(game, awaitingId).some((a) => a.instanceId === clicked.instanceId)) {
          setPicks([clicked.instanceId]);
          setHint(`Trade places with <b>${getDef(clicked.defId).name}</b>? Press <b>Confirm</b>, or tap another ally.`);
          return;
        }
        const tal = getDef(game.cards[awaitingId].defId).talent;
        const picked = talentIsPicked(game, tal);
        if (clicked && picked && legalTargetIds.includes(clicked.instanceId)) {
          // One shot replaces the pick; more add to it, stacking when the shots
          // can share a card, and a second tap takes back one that cannot.
          const next = maxPicks <= 1
            ? [clicked.instanceId]
            : picks.includes(clicked.instanceId) && !talentShotsStack(tal)
              ? picks.filter((id) => id !== clicked.instanceId)
              : picks.length < maxPicks ? [...picks, clicked.instanceId] : picks;
          setPicks(next);
          setHint(maxPicks <= 1
            ? `${tal!.name} on <b>${getDef(clicked.defId).name}</b>? Press <b>Confirm</b>, or tap another opponent.`
            : `${tal!.name}: ${next.length}/${maxPicks} placed. Press <b>Confirm</b> when you are done.`);
          return;
        }
        if (clicked) inspectTapped(clicked);
        else if (picked)
          setHint(`Tap a <b>glowing opponent</b> for ${tal!.name}, then press <b>Confirm</b>.`);
        else if (talentAllyChoices(game, awaitingId).length > 0)
          setHint("Tap a <b>glowing ally</b>: the one to trade places with.");
        else setHint("This Talent takes no target — press <b>CONFIRM</b> to use it, or <b>CANCEL</b> to back out.");
        return;
      }
      // AN ANCHORED AREA IS AIMED, NOT FIRED, BY THE PICK. Every other pick
      // auto-fires the moment it reaches the cap, which is exactly why the
      // corridor precedent shows nothing before it commits. Here the tap sets
      // the anchor, the footprint lights up, and FIRE is a separate press — so
      // the player sees the 4x4 before it lands. A second tap on a different
      // card RE-AIMS (replaces the pick) rather than appending, because the
      // engine anchors on targets[0] and a two-element list would leave the
      // first, stale pick in charge of where the shell goes.
      if (pending === "special" && aimedArea && clicked && legalTargetIds.includes(clicked.instanceId)) {
        setPicks([clicked.instanceId]);
        setHint(`Aimed — the lit squares are what it covers. Press <b>Fire</b>, or tap another target to re-aim.`);
        return;
      }
      // Ice Armor (Glacius): an ally is picked like any target now — each shot
      // placed on one plates it (owner, 2026-10-03), so it goes through the
      // ordinary pick-and-stack below instead of firing on the first tap.
      if (clicked && legalTargetIds.includes(clicked.instanceId)) {
        const armed = pending === "special" ? getDef(game.cards[awaitingId].defId).special : undefined;
        // A status nova lands once per card, so a second pick on the same card
        // would be a shot thrown away.
        if (armed && picks.includes(clicked.instanceId) && !specialShotsStack(armed)) {
          setHint("Already picked: this one lands once per card. Pick another, or press <b>Fire</b>.");
          return;
        }
        const next = [...picks, clicked.instanceId];
        if (next.length >= maxPicks) {
          firePicks(next);
        } else {
          setPicks(next);
          setHint(armed
            ? `<b>${next.length}/${maxPicks}</b> shots placed. Tap more targets${specialShotsStack(armed) ? " (tap one again to stack)" : ""}, or press <b>Fire</b> to send the rest to the nearest others.`
            : `<b>${next.length}/${maxPicks}</b> hits assigned — click more targets (repeat to stack), or press <b>Fire</b>.`,
          );
        }
      } else if (clicked) {
        inspectTapped(clicked);
      } else {
        setHint("⚠ Not a legal target — glowing cards only.");
      }
      return;
    }

    // Spell cast — a spell is armed. Damage spells hit a glowing enemy; wall
    // spells drop onto any slot of a glowing row (a wall occupies no slot).
    if (me && game.phase === "prep" && game.prep?.priority === me && sel?.kind === "spell") {
      const spell = getSpell(sel.spellId);
      // BATTLE COMMAND: name the allies who obey, then it fires on the last
      // pick — the same way Rewire fires on its second.
      if (spell.command) {
        const max = spell.command.max ?? 0;
        const kin = spellCommandTargets(game, me, spell);
        if (!clicked || !kin.some((c) => c.instanceId === clicked.instanceId)) {
          setHint(`⚠ Pick one of your own ${spell.element} cards.`);
          return;
        }
        if (spellPicks.ids.includes(clicked.instanceId)) {
          setHint("⚠ That one already has the order — pick a different card.");
          return;
        }
        const ids = [...spellPicks.ids, clicked.instanceId];
        if (ids.length < max) {
          setSpellPicks({ ids, slots: [] });
          setHint(`<b>${getDef(clicked.defId).name}</b> has the order — pick ${max - ids.length} more.`);
          return;
        }
        const chk = canCastSpell(game, me, sel.spellId, { targetIds: ids });
        setSpellPicks({ ids: [], slots: [] });
        if (chk.ok) {
          castSpell(
            { type: "CAST_SPELL", player: me, spellId: sel.spellId, targetIds: ids },
            `${spell.name} cast. Keep going, or <b>Pass</b>.`,
          );
        } else {
          setHint(`⚠ ${chk.reason}`);
        }
        return;
      }
      // Rewire: two of your own cards, then they trade squares.
      if (spell.swapAllies) {
        if (!clicked || clicked.owner !== me) {
          setHint("⚠ Pick one of your own cards.");
          return;
        }
        if (spellPicks.ids.includes(clicked.instanceId)) {
          setHint("⚠ Pick a DIFFERENT second card.");
          return;
        }
        const ids = [...spellPicks.ids, clicked.instanceId];
        if (ids.length < 2) {
          setSpellPicks({ ids, slots: [] });
          setHint(`<b>${getDef(clicked.defId).name}</b> selected — now click the card to swap it with.`);
          return;
        }
        const chk = canCastSpell(game, me, sel.spellId, { targetIds: ids });
        if (chk.ok) {
          setSpellPicks({ ids: [], slots: [] });
          castSpell(
            { type: "CAST_SPELL", player: me, spellId: sel.spellId, targetIds: ids },
            `${spell.name} cast. Keep going, or <b>Pass</b>.`,
          );
        } else {
          setSpellPicks({ ids: [], slots: [] });
          setHint(`⚠ ${chk.reason}`);
        }
        return;
      }
      // Full Reroute: alternate card -> destination, up to its limit. It fires
      // as soon as the last pair is complete.
      if (spell.rerouteCount) {
        const needCard = spellPicks.ids.length === spellPicks.slots.length;
        if (needCard) {
          if (!clicked || clicked.owner !== me) {
            setHint("⚠ Pick one of your own cards to move.");
            return;
          }
          if (spellPicks.ids.includes(clicked.instanceId)) {
            setHint("⚠ That card is already being moved.");
            return;
          }
          setSpellPicks({ ids: [...spellPicks.ids, clicked.instanceId], slots: spellPicks.slots });
          setHint(`<b>${getDef(clicked.defId).name}</b> selected — now click where it should go.`);
          return;
        }
        // Placing. The square may be one an earlier pick is vacating.
        const vacating = clicked != null && spellPicks.ids.includes(clicked.instanceId);
        if ((clicked && !vacating) || isCaptured(game, row, col)) {
          setHint("⚠ Pick an open slot.");
          return;
        }
        const slots = [...spellPicks.slots, { row, col } as Pos];
        const ids = spellPicks.ids;
        const done = slots.length >= (spell.rerouteCount ?? 1) || boardCards(game, me).length <= slots.length;
        if (!done) {
          setSpellPicks({ ids, slots });
          setHint(`Placed. Pick another card to move, or <b>Move ${slots.length}</b> to cast it now.`);
          return;
        }
        const chk = canCastSpell(game, me, sel.spellId, { targetIds: ids, slots });
        setSpellPicks({ ids: [], slots: [] });
        if (chk.ok) {
          castSpell(
            { type: "CAST_SPELL", player: me, spellId: sel.spellId, targetIds: ids, slots },
            `${spell.name} cast. Keep going, or <b>Pass</b>.`,
          );
        } else {
          setHint(`⚠ ${chk.reason}`);
        }
        return;
      }
      // Traps take a single SLOT, not a row — the whole point is the one square.
      if (spell.kind === "trap") {
        const chk = canCastSpell(game, me, sel.spellId, { row, col });
        if (chk.ok) {
          castSpell(
            { type: "CAST_SPELL", player: me, spellId: sel.spellId, row, col },
            spell.trap?.row
              ? `${spell.name} set on every empty slot of row ${row + 1}. Keep going, or <b>Pass</b>.`
              : `${spell.name} set. Keep going, or <b>Pass</b>.`,
          );
        } else {
          setHint(`⚠ ${chk.reason}`);
        }
        return;
      }
      // A TWO-ROW SWEEP IS AIMED, NOT CAST, BY THE CLICK — the same rule an
      // anchored area Special follows, and for the same reason. `aoeRowsHit`
      // spills the blast into row+1, the UI lit only the legal CANDIDATE rows,
      // and the click fired: the player saw four glowing rows, clicked one, and
      // a row they had never been shown was frozen. The spill is asymmetric
      // (rules.ts: it always runs toward +1), so it is not something a player
      // can infer from which seat they hold either. Now the click lights both
      // rows and Cast is a separate press.
      if (spell.kind === "aoe" && spell.area === "tworows") {
        const chk = canCastSpell(game, me, sel.spellId, { row });
        if (!chk.ok) {
          if (clicked) setDetailId(clicked.instanceId);
          else setHint(`⚠ ${chk.reason}`);
          return;
        }
        setAimedSpellRow(row);
        const rows = aoeRowsHit(spell, row).map((r) => r + 1).join(" and ");
        setHint(`Aimed at rows <b>${rows}</b> — the lit rows are the sweep. Press <b>Cast</b>, or click another row to re-aim.`);
        return;
      }
      // Walls + single-row AoE spells drop onto any slot of a glowing row. No
      // aim step: the row they land on is the row that was clicked, and it is
      // already lit.
      if (spell.kind === "wall" || (spell.kind === "aoe" && spell.area !== "board")) {
        const chk = canCastSpell(game, me, sel.spellId, { row });
        if (chk.ok) {
          castSpell({ type: "CAST_SPELL", player: me, spellId: sel.spellId, row }, `${spell.name} cast. Keep going, or <b>Pass</b>.`);
        } else if (clicked) {
          setDetailId(clicked.instanceId);
        } else {
          setHint(`⚠ ${chk.reason}`);
        }
        return;
      }
      // Single-card spells — a damage spell's enemy, or a support spell's ally
      // (including both of Chill's modes). Same shape either way: the click IS
      // the target, and canCastSpell decides whether it's a legal one.
      if (clicked && canCastSpell(game, me, sel.spellId, { targetId: clicked.instanceId, mode: sel.mode }).ok) {
        castSpell({ type: "CAST_SPELL", player: me, spellId: sel.spellId, targetId: clicked.instanceId, mode: sel.mode }, `${spell.name} cast. Keep going, or <b>Pass</b>.`);
      } else if (clicked) {
        setDetailId(clicked.instanceId);
      } else {
        setHint(armedPickSide === "ally" ? "⚠ Pick a glowing ally." : "⚠ Pick a glowing enemy target.");
      }
      return;
    }

    // Summon placement — a hand card is armed; empty Home slots STAGE the summon
    // (a confirm + red on-summon area preview), occupied slots inspect instead.
    if (me && game.phase === "prep" && game.prep?.priority === me && sel?.kind === "hand") {
      if (clicked) {
        setDetailId(clicked.instanceId);
      } else if (game.domination && canSummon(game, me, sel.handId, col, row).ok) {
        // A shrine names its own square, so the placement carries the row.
        stageOrPlace(sel.handId, col, row);
      } else if (canSummon(game, me, sel.handId, col).ok
        && row === (summonLandingRow(game, me, col) ?? homeRow(me, game.boardSize))) {
        stageOrPlace(sel.handId, col);
      } else {
        // No reason means the COLUMN is fine and the square is not — the card
        // lands somewhere else in it, and the glow is already showing where.
        setHint(`⚠ ${canSummon(game, me, sel.handId, col).reason ?? "Tap a glowing slot."}`);
      }
      return;
    }

    // Move destination — a board card is armed; green slots complete the move,
    // clicking anything else opens its detail (its Move button re-arms it).
    if (me && game.phase === "prep" && game.prep?.priority === me && sel?.kind === "card") {
      // Try the MOVE before falling back to the inspector, even on an occupied
      // slot. This used to open the card detail for any occupied square and
      // return — written when no move could ever target one. Trample Through
      // (WarPhant) broke that assumption: shoving a weaker enemy makes ITS slot
      // a legal destination, so the shove was unreachable by hand — the square
      // glowed green and clicking it just opened the victim's card.
      const check = canMove(game, me, sel.instanceId, { row, col } as Pos);
      if (clicked && !check.ok) {
        setDetailId(clicked.instanceId);
        return;
      }
      if (check.ok) {
        dispatch({ type: "MOVE", player: me, instanceId: sel.instanceId, to: { row, col } as Pos });
        setHint("Moved (one move per turn). Summon more, or <b>Pass</b>.");
      } else {
        setHint(`⚠ ${check.reason}`);
        setSel(null);
      }
      return;
    }

    // Default: one of your cards that can move THIS turn jumps straight to its
    // movement options (green slots); tap it again to inspect. Anything else
    // (enemy cards, already-moved cards, other phases) opens the inspector.
    if (clicked) {
      const readyToMove =
        me !== null &&
        game.phase === "prep" &&
        game.prep?.priority === me &&
        !game.prep.movedThisTurn &&
        clicked.owner === me &&
        legalMoves(game, me, clicked.instanceId).length > 0;
      if (readyToMove) {
        setSel({ kind: "card", instanceId: clicked.instanceId });
        setHint(
          `Moving <b>${getDef(clicked.defId).name}</b> — tap a green slot, or tap the card again to inspect it.`,
        );
      } else {
        inspectTapped(clicked);
      }
    }
  }

  // Arm a move from the detail panel (own card, our prep, move still available).
  function armMoveFromDetail(instanceId: string) {
    setDetailId(null);
    if (game.prep?.movedThisTurn) {
      setHint("⚠ Already moved a card this turn. Summon or Pass.");
      return;
    }
    setSel({ kind: "card", instanceId });
    setHint(
      `Moving <b>${getDef(game.cards[instanceId].defId).name}</b> — green slots are in reach.`,
    );
  }

  /** Set one card's auto mode outright. Was a cycler driven by a badge on the
   *  board token; the card panel offers the three modes as named buttons, so
   *  there is nothing left to cycle through blindly. */
  function setCardAuto(instanceId: string, mode: AutoMode) {
    const owner = game.cards[instanceId]?.owner ?? view;
    // Only ever change your OWN cards' auto mode — never the opponent's.
    if (owner !== view) return;
    if (!autoAllowedNow(game, online)) { holdAuto({ [instanceId]: mode }); return; }
    dispatch({ type: "SET_AUTO", player: owner, instanceId, mode });
  }

  /** Keep an auto change for this player's own next moment (ui/auto-hold.ts). */
  function holdAuto(modes: Record<string, AutoMode>) {
    setAutoHeld((was) => ({ ...was, ...modes }));
    setHint("Auto set. It starts on your next turn.");
  }

  function setGlobalAuto(mode: "manual" | "basic" | "full") {
    setMatchAuto(mode);
    if (!autoAllowedNow(game, online)) {
      holdAuto(Object.fromEntries(Object.values(game.cards)
        .filter((c) => c.owner === view && c.pos).map((c) => [c.instanceId, mode])));
      return;
    }
    const next = withAuto(game, view, mode, recApply);
    if (next === game) return;
    setGame(next);
    if (online) broadcast(next); // keep the other client in sync
  }

  // Send what was held, at the first moment nobody else can be writing.
  useEffect(() => {
    if (!Object.keys(autoHeld).length) return;
    if (!online || !started || game.phase === "gameover") { setAutoHeld({}); return; }
    if (!autoAllowedNow(game, online)) return;
    setAutoHeld({});
    const next = withAuto(game, online.myId, autoHeld, recApply);
    if (next === game) return;
    setGame(next);
    broadcast(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game, autoHeld, online, started]);

  // A new match starts with no match-wide auto choice.
  useEffect(() => { if (!started || game.phase === "mulligan") setMatchAuto(null); }, [started, game.phase]);

  /** Send a mulligan that was confirmed before this seat's turn came round.
   *
   *  Runs on every state change, so the trigger is the opponent's own mulligan
   *  arriving. Guarded on still being in the phase and still not done, because a
   *  resend of an already-applied state must not fire a second MULLIGAN —
   *  `applyMulligan` throws on a repeat, which `dispatch` would show as an error
   *  hint for something the player did correctly. */
  useEffect(() => {
    if (!online || mullHeld === null || me === null) return;
    if (game.phase !== "mulligan" || game.players[me].mulliganDone) { setMullHeld(null); return; }
    if (needsInput(game) !== me) return;
    setMullHeld(null);
    setMullToss([]);
    dispatch({ type: "MULLIGAN", player: me, returnHandIds: mullHeld });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game, mullHeld, me, online]);

  // ── mulligan ──────────────────────────────────────────────────────────────
  const inMulligan =
    started &&
    game.phase === "mulligan" &&
    me !== null &&
    !game.players[me].mulliganDone &&
    // A held pick is a decision already made: the sheet comes down when the
    // player commits, not when the engine gets round to it. Leaving it up would
    // show four cards they have finished with and invite a second confirm.
    mullHeld === null;

  // ── battle prompt ─────────────────────────────────────────────────────────
  const activeCard = awaitingId ? game.cards[awaitingId] : null;
  const activeDef = activeCard ? getDef(activeCard.defId) : null;
  const specialCheck = awaitingId ? canFireSpecial(game, awaitingId) : { ok: false };
  // What the Special ACTUALLY costs right now — after King Me, Power Grid, and
  // Total Network Control. The engine charges this, so the UI must show it too.
  const specCost =
    activeCard && activeDef?.special ? effectiveSpecialCost(game, activeCard, activeDef.special.cost) : 0;
  const talentCheck = awaitingId ? canFireTalent(game, awaitingId) : { ok: false };
  const plummetCheck = awaitingId ? canPlummet(game, awaitingId) : { ok: false };
  // Ice Armor counts: Glacius can attack to plate an ally with no enemy in reach.
  const basicOk = awaitingId
    ? validTargets(game, awaitingId).length > 0 || allyShieldTargets(game, awaitingId).length > 0
    : false;
  // An area Special with no manual pick to make (hits everything it reaches):
  // it's previewed on the first click and fired on a Confirm.
  const specialValid =
    awaitingId && activeDef?.special
      ? activeDef.special.targetSide === "ally"
        ? validAllyTargets(game, awaitingId)
        : specialTargets(game, awaitingId)
      : [];
  // An AIMED SPECIAL is not an area Special, however much `targets: 99` makes
  // it look like one. On a Domination board `specialTargets` deliberately offers
  // every victim in all FOUR directions for anything laid out ahead of its
  // caster (`specialAimable`: a corridor, the row ahead, a lane, the far row,
  // the wave, a column charge) so the caster can point it; if the board then
  // treated that list as a fixed zone and fired the lot, the aiming would not
  // merely be unreachable — the Special would quadruple in size. One pick names
  // the direction; the engine fills the shape in behind it.
  const aimedDir = !!game.domination && specialAimable(activeDef?.special);
  // An ANCHORED AREA is not an area Special either, for the same reason:
  // `targets: 99` on Airburst Shell made the board treat it as a fixed zone
  // with only a Confirm, and the engine then anchored the 4x4 on whatever
  // happened to be first in the list. One pick names the corner.
  //
  // Both are AIMED, and aimed the same way on the board: a tap aims, what it
  // will cover lights up, and FIRE is a separate press.
  const aimedArea = aimedDir || (!!activeDef?.special && specialAreaShape(activeDef.special) !== null);
  // A SMITE HAS NOTHING TO AIM. `smite` reads neither the pick nor the range:
  // it takes every living opponent carrying the required status and hits them,
  // wherever they stand. `specialTargets` now says so (rules.ts), and the whole
  // set glows — so asking the player to choose one of them would be asking for
  // a decision the Special does not have. It is a fixed zone with a Confirm,
  // exactly like the board-wide volleys already treated as one.
  //
  // Surfs Up is the same shape: the wave takes every opponent in the row
  // directly ahead and reads no pick, yet it asked the player to choose one.
  // `specialIsZone` is the one list of zones, shared with the engine.
  const zoneSpecial = specialIsZone(activeDef?.special);
  // EVERY SHOT IS THE PLAYER'S TO PLACE (owner's call). This used to read "an
  // area whenever it has as many shots as there are targets": three shots and
  // three opponents in reach meant each of them hit once on a Confirm, so the
  // one choice that mattered, all three on the card that has to die, could not
  // be made. Now only a Special with nothing to place is a Confirm
  // (`specialIsPicked`); everything else is picked, shot by shot.
  const specialAoE =
    !aimedArea &&
    !!activeDef?.special &&
    (zoneSpecial || !specialIsPicked(activeDef.special) || specialValid.length === 0);
  /** THE FOOTPRINT UNDER THE ARMED SPECIAL — every square it covers, drawn
   *  before it fires.
   *
   *  Two halves, and they arrive at different moments:
   *
   *  · the ANCHORED area (Airburst's N x N, Mega Icicle's 2x2, a splash ring)
   *    needs a pick, because the pick IS the anchor. Empty until then — there
   *    is nothing honest to draw yet.
   *  · the FAR ROW (Aftermath's Explosion, Evera's Spiraling Root Coil) is
   *    fixed by where the CASTER stands, so it is known the instant the Special
   *    is armed and lights up then. It was drawn nowhere at all: the row two
   *    ahead took damage, or next round's ROOT, out of squares that had never
   *    been marked.
   *
   *  Both computed by the functions the engine itself reads, so neither can
   *  disagree with where the blast actually lands. */
  const aimArea: Pos[] = useMemo(() => {
    if (pending !== "special" || !awaitingId) return [];
    // A wave's row is fixed by where the caster stands, exactly like a far row.
    const far = [...previewSpecialFarRow(game, awaitingId), ...previewSpecialWaveRow(game, awaitingId),
      ...previewSpecialZoneAhead(game, awaitingId)];
    if (!aimedArea || picks.length === 0) return far;
    const anchor = game.cards[picks[0]];
    if (!anchor?.pos) return far;
    // Pointed by the pick: the row, lane, edge or corridor it will sweep.
    if (aimedDir) return previewSpecialAim(game, awaitingId, anchor) ?? far;
    return [...(previewSpecialArea(game, awaitingId, anchor.pos) ?? []), ...far];
  }, [pending, awaitingId, aimedArea, aimedDir, picks, game]);
  /** The two rows an aimed sweep will land on — the spill row included, which
   *  is the entire point of the aim step. */
  const aimSpellRows: number[] = useMemo(() => {
    if (sel?.kind !== "spell" || aimedSpellRow === null) return [];
    const spell = getSpell(sel.spellId);
    if (spell.kind !== "aoe" || spell.area !== "tworows") return [];
    return aoeRowsHit(spell, aimedSpellRow).filter((r) => r >= 0 && r < game.boardSize);
  }, [sel, aimedSpellRow, game.boardSize]);
  const aimSpellCells: Pos[] = useMemo(() => {
    const out: Pos[] = [];
    for (const r of aimSpellRows)
      for (let c = 0; c < game.boardSize; c++) out.push({ row: r, col: c } as Pos);
    return out;
  }, [aimSpellRows, game.boardSize]);

  /* ── the four battle verbs, in one place ──────────────────────────────────
     Hoisted out of the buttons because they are now rendered TWICE: as the
     action row on desktop and as the ring around the acting card on a phone.
     Two copies of "is the Special affordable and what does the second press
     do" is how the two renderings start disagreeing, and the arming rules here
     are exactly the sort of thing nobody re-checks in the second copy. The
     buttons and the wheel are presentation; this is the behaviour. */
  function actBasic() {
    if (!activeCard) return;
    // Don't let a stray tap on Attack wipe targets already picked for a Special
    // (choosing allies to assist / enemies to hit). Keep the selection and say
    // how to switch on purpose.
    if (pending === "special" && picks.length > 0) {
      setHint("⚠ Special targets are still armed — press <b>CANCEL</b> first to switch to a basic attack.");
      return;
    }
    if (pending === "basic") {
      // Second tap. Targets picked → fire them. None picked → AUTO-FIRE: lowest-
      // HP enemy for a single hit, or a smart spread for a multi-hit volley (no
      // overkill — the same engine helper the AI uses).
      if (picks.length > 0) { firePicks(picks); return; }
      const enemies = validTargets(game, awaitingId!).filter((t) => t.owner !== activeCard.owner);
      firePicks(enemies.length ? distributeBasicHits(game, activeCard, enemies) : []);
      return;
    }
    setPending("basic");
    setPicks([]);
    setHint(
      effectiveBasicHits(activeCard, game) > 1
        // "Auto" because that is what the armed button SAYS — AUTO on the ring,
        // "Auto-fire" on the bar. This named "Basic Attack", a label neither
        // shows once armed, and "the nearest", which is not how it picks.
        ? `Basic attack: <b>${effectiveBasicHits(activeCard, game)} hits × ${effectiveDmg(game, activeCard)} DMG</b> — tap up to ${effectiveBasicHits(activeCard, game)} glowing targets (repeat to stack), or tap <b>Auto</b> to spread them for you.`
        : "Tap a glowing target, or tap <b>Auto</b> and it picks one for you.",
    );
  }

  function actSpecial() {
    if (!activeCard || !activeDef?.special) return;
    const spec = activeDef.special;
    // Symmetric to Attack: don't let a stray tap wipe basic-attack targets.
    if (pending === "basic" && picks.length > 0) {
      setHint("⚠ Basic-attack targets are still armed — press <b>CANCEL</b> first to switch to the Special.");
      return;
    }
    if (pending === "special") {
      // Second press = fire. Area Specials hit the whole previewed zone;
      // targeted ones fire the picks assigned so far.
      if (specialAoE) {
        // The whole lit set, when the Special can take it as picks. One that
        // picks its own victims is sent none: it reads no list, and naming more
        // cards than its `targets` is refused as too many.
        const cap = Number(spec.params?.targets ?? 1);
        dispatchStrike({
          type: "BATTLE_ACTION", player: activeCard.owner, action: "special",
          targetIds: zoneSpecial || specialValid.length <= cap ? specialValid.map((t) => t.instanceId) : [],
        });
      } else if (picks.length > 0) {
        firePicks(withUnplacedShots(picks));
      } else if (aimedArea) {
        setHint(aimedDir
          ? "⚠ Aim it first — tap a glowing target to point it."
          : "⚠ Aim it first — tap a glowing target to place the burst.");
      } else {
        setHint("Tap a glowing target first: each tap places one shot.");
      }
      return;
    }
    // Prism: the Special asks WHICH enchantment before anything else, and takes
    // no target at all.
    if (activeDef.enchanter) {
      setEnchantFor(activeCard.instanceId);
      setHint(`<b>${spec.name}</b> — choose an enchantment.`);
      return;
    }
    const cap = Number(spec.params?.targets ?? 1);
    setPending("special");
    setPicks([]);
    setHint(
      specialAoE
        ? specialValid.length === 0 && Number(spec.params?.moveIfNoTarget ?? 0) > 0
          ? `<b>${spec.name}</b>: nobody in range yet. Press <b>Confirm</b> to step forward and rake anyone the step brings into reach.`
          : `<b>${spec.name}</b> hits the glowing area — press <b>Confirm</b> to fire.`
        : aimedArea
          ? `<b>${spec.name}</b>${spec.talent ? " (Talent · once per game)" : ` (✦ ${specCost} Magic)`} — tap a glowing target to <b>aim</b>; the squares it will cover light up, then press <b>Fire</b>.`
          : `<b>${spec.name}</b>${spec.talent ? " (Talent · once per game)" : ` (✦ ${specCost} Magic)`} — ${cap > 1
            ? `up to ${cap} shots: tap a glowing target for each${specialShotsStack(spec) ? " (tap one again to stack)" : ""}, or press <b>Fire</b> after the first to send the rest to the nearest others.`
            : "tap a glowing target."}`,
    );
  }

  /** FIRE before every shot is placed: the rest go to the others in reach,
   *  nearest first, one each. Never stacked FOR the player (which card deserves
   *  two is their call). A lone pick already spread this way in the engine, so
   *  this makes two picks behave like one. */
  function withUnplacedShots(placed: string[]): string[] {
    const spec = activeDef?.special;
    const from = activeCard?.pos;
    if (!spec || !from || !specialIsPicked(spec)) return placed;
    const spare = Number(spec.params?.targets ?? 1) - placed.length;
    if (spare <= 0) return placed;
    const dist = (p: Pos) => Math.abs(p.row - from.row) + Math.abs(p.col - from.col);
    const rest = specialValid
      .filter((t) => t.pos && !placed.includes(t.instanceId))
      .sort((a, b) => dist(a.pos!) - dist(b.pos!))
      .slice(0, spare)
      .map((t) => t.instanceId);
    return [...placed, ...rest];
  }

  function actPlummet() {
    if (!activeCard || !activeDef?.plummet) return;
    // Two presses, like the Talent and the Special beside it. A dive KILLS
    // outright and moves the card, so a misfire is a body and a position — not
    // something to hand to a single tap.
    if (pending === "plummet") {
      dispatchStrike({
        type: "BATTLE_ACTION", player: activeCard.owner, action: "plummet",
        targetId: picks[0],
      });
      setPending(null);
      setPicks([]);
      return;
    }
    setPending("plummet");
    setPicks([]);
    const prey = plummetTargets(game, activeCard.instanceId);
    setHint(diveHint(prey.length, activeDef.plummet.selfDmg));
  }

  function actTalent() {
    if (!activeCard || !activeDef?.talent) return;
    // Two presses, exactly like the Special beside it. This used to fire on the
    // first — on a button whose effect is free, once per game, and gone the
    // moment it resolves. A Special you misfire costs magic you get back next
    // round; a Talent you misfire is spent for the rest of the match.
    // An ally-picking Talent (Search and Rescue) goes to the ally the player
    // TAPPED. Without a pick it waits rather than firing: the engine would
    // otherwise hand the swap to whichever ally it lists first.
    const picksAlly = talentAllyChoices(game, activeCard.instanceId).length > 0;
    // A picked Talent is aimed by the player — without a pick the engine would
    // take the first opponent it lists.
    // ...but only when there IS one to pick. A Talent that works on an empty
    // board (Canister's Rollout, Tumbleweed's Roll Through: `talentNeedsTarget`
    // false) waited for a tap on a glowing opponent that did not exist, so it
    // could never fire with nothing in range (owner, 2026-10-03). With no
    // opponent to aim at, Confirm fires it unaimed and it simply rolls.
    const picksFoe = !picksAlly && talentIsPicked(game, activeDef.talent)
      && (talentNeedsTarget(activeDef) || talentTargets(game, activeCard.instanceId).length > 0);
    if (pending === "talent") {
      if (picksAlly && picks.length === 0) {
        setHint("Tap a <b>glowing ally</b> first: the one to trade places with. Then press <b>Confirm</b>.");
        return;
      }
      if (picksFoe && picks.length === 0) {
        setHint(`Tap a <b>glowing opponent</b> first: the one ${activeDef.talent.name} lands on. Then press <b>Confirm</b>.`);
        return;
      }
      dispatch({
        type: "BATTLE_ACTION", player: activeCard.owner, action: "talent",
        ...(picksAlly ? { targetIds: picks.slice(0, 1) } : picksFoe ? { targetIds: picks.slice(0, maxPicks) } : {}),
      });
      setPending(null);
      return;
    }
    if (pending !== null && picks.length > 0) {
      setHint("⚠ Targets are still armed — press <b>CANCEL</b> first to switch to the Talent.");
      return;
    }
    setPending("talent");
    setPicks([]);
    setHint(
      // SAY WHAT IT DOES. This read "(Talent · free, once per game) — press
      // Confirm to use it. There is no second one." on the one screen where the
      // player has to decide whether to spend a thing they get once, and the
      // Talent's own text only ever reached a `title=` tooltip — invisible on
      // touch, which is where this prompt lives (`.bp-hint`).
      `<b>${activeDef.talent.name}</b> (Talent) — ` +
      `${talentEffect(activeDef.talent.text)} ` +
      (picksAlly
        ? `Tap the <b>glowing ally</b> to trade places with, then press <b>Confirm</b>. Free, but there is no second one.`
        : picksFoe
          ? (talentPickCap(activeDef.talent) > 1
            ? `Tap where each of its ${talentPickCap(activeDef.talent)} shots goes, then press <b>Confirm</b>. Free, but there is no second one.`
            : `Tap the <b>glowing opponent</b> it lands on, then press <b>Confirm</b>. Free, but there is no second one.`)
          : `Free, but press <b>Confirm</b> to spend it: there is no second one.`),
    );
  }

  function actSkip() {
    if (!activeCard) return;
    dispatch({ type: "BATTLE_ACTION", player: activeCard.owner, action: "skip" });
  }


  const myPrep = me !== null && game.phase === "prep" && game.prep?.priority === me;
  // Gentle nudge: on your prep turn, before you've spent your one move and while
  // nothing else is armed, softly ring the cards that can actually move so a new
  // player can see there's a move to make (and which pieces it's open to). It
  // yields the moment you arm anything — the specific action's green slots take
  // over — so it never fights the targeting UI.
  const movableIds = useMemo(() => {
    const ids = new Set<string>();
    if (!myPrep || me === null || sel !== null || game.prep?.movedThisTurn) return ids;
    for (const c of Object.values(game.cards))
      if (c.owner === me && c.pos && legalMoves(game, me, c.instanceId).length > 0) ids.add(c.instanceId);
    return ids;
  }, [game, myPrep, me, sel]);
  // Idle-turn prompt: on your prep turn, is there ANY play left — a move you
  // haven't spent, a summon you can afford, or a spell you can cast? If not, the
  // only thing to do is Pass, so we nudge that button (below). Computed raw
  // (ignores `sel`) — it's about what's possible this turn, not what's armed.
  const hasAnyPlay = useMemo(() => {
    if (!myPrep || me === null) return true; // never prompt when it isn't my turn
    if (!game.prep?.movedThisTurn)
      for (const c of Object.values(game.cards))
        if (c.owner === me && c.pos && legalMoves(game, me, c.instanceId).length > 0) return true;
    // ...through the same authority as the other three. Asked by COLUMN, this
    // was a fourth private copy of the question and it got Domination wrong in
    // the other direction from the hand strip: `canSummon` refuses every
    // column-addressed request on that map ("Summon at a shrine"), so the
    // summon leg could never return true and the 7x7 nudged the player toward
    // Pass while a full hand of affordable cards had four open shrines.
    for (const h of game.players[me].hand)
      if (summonSquare(game, me, h.handId)) return true;
    for (const s of game.players[me].spellbook ?? [])
      if (!s.used && game.players[me].magicPool >= getSpell(s.defId).cost) return true;
    return false;
  }, [game, myPrep, me]);
  // PASSING WITH AN EMPTY BOARD AND A PLAYABLE HAND asks first (pass-guard.ts): the
  // button turns to "Pass anyway?" for four seconds and the second tap goes
  // through. Once a round, never in the scripted lessons.
  const [passAsk, setPassAsk] = useState(false);
  const passAskedRound = useRef(-1);
  useEffect(() => {
    if (!passAsk) return;
    const t = window.setTimeout(() => setPassAsk(false), 4000);
    return () => window.clearTimeout(t);
  }, [passAsk]);
  useEffect(() => { setPassAsk(false); }, [game.round, game.phase, sel]);
  // I may drive the battle action panel ONLY when the card that's up is mine —
  // never the opponent's (online) or the AI's. This is the single gate that
  // stops "attacking as the opponent's card".
  const iActBattle = activeCard !== null && me !== null && activeCard.owner === me;

  /** Where the acting card is, so the ring can orbit it.
   *
   *  Measured from the DOM rather than derived from the grid, because the board
   *  is sized by a chain of variables (--board-size, the frame, the seams) and
   *  recomputing that here would be a second source of truth for the same
   *  pixels — one that goes wrong the next time a tier is retuned. The slot
   *  knows where it is; ask it.
   *
   *  Re-measured whenever the acting card changes or the viewport does — in a
   *  LAYOUT effect, before the browser paints. In a passive one, the commit
   *  that handed the turn from one of my cards to the next was painted first
   *  with the ring still at the PREVIOUS card's square: its dark disc flashed
   *  there for a frame at every hand-off, and the frame a ring first went up
   *  showed the tall action bar it replaces. */
  const [wheelAt, setWheelAt] = useState<{ x: number; y: number } | null>(null);
  useLayoutEffect(() => {
    if (!iActBattle || !awaitingId) { setWheelAt(null); return; }
    let live = true;
    const measure = () => {
      if (!live) return;
      const el = document.querySelector(".slot.acting") ?? document.querySelector(".token.acting");
      if (!el) { setWheelAt(null); return; }
      const r = el.getBoundingClientRect();
      setWheelAt({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
    };
    // Measure NOW, not in a rAF. A layout effect already runs after the DOM is
    // committed, so the acting slot is there — and rAF does not fire at all
    // while the page is not painting (a backgrounded tab, or a devtools pane
    // that is not compositing), which would leave the ring unpositioned and
    // therefore unmounted for the whole turn. The rAF is kept only as a second
    // pass for the case where layout settles a frame late.
    measure();
    const raf = requestAnimationFrame(measure);
    window.addEventListener("resize", measure);
    return () => { live = false; cancelAnimationFrame(raf); window.removeEventListener("resize", measure); };
  }, [iActBattle, awaitingId, game]);

  /** The same four verbs the action row renders, shortened for a 52px chip.
   *  Seats are top / right / bottom / left in this order — Skip sits at the top
   *  because it is the one you reach for when nothing else is possible, and it
   *  must never be the hardest to find again. */
  /** The ring is actually on screen. The action row keys its own hiding on
   *  this, so if the ring fails to mount for any reason the buttons stay.
   *
   *  NOT gated on `portrait` any more. The wheel was built for the phone and is
   *  simply the better control everywhere: the verbs sit around the card they
   *  act with, instead of in a row at the bottom of the screen that you have to
   *  look away from the board to read. One interaction to learn, on every size.
   *  `.wrap.wheel-up` still hides the button row, so the two never both show. */
  const wheelUp = iActBattle && wheelAt !== null && !delivering;
  /** The action bar stays tucked for the whole of your card's turn, its
   *  attack's flight included. Keyed on `wheelUp` alone, it grew back for the
   *  ~450ms the ring stands down while the attack is delivered, and folded
   *  away again as the next card's ring came up — a bounce between every one
   *  of your actions. Nothing can be pressed in that flight anyway (the input
   *  shield), so hiding the row through it hides nothing usable. */
  const barTucked = iActBattle && wheelAt !== null;
  // A lined-up card belongs to one moment of one card's turn. A new acting
  // card, a verb armed or cancelled, or the ring going down drops it, so a
  // later tap cannot open a card on the strength of one made before.
  useEffect(() => { setLinedUp(null); }, [awaitingId, pending, wheelUp]);

  const wheelVerbs: WheelVerb[] = activeCard && activeDef
    ? [
        { key: "skip", short: "SKIP", tone: "#8b8fa3", onClick: actSkip,
          title: "Skip this card's turn" },
        { key: "basic", short: pending === "basic" ? (picks.length > 0 ? `FIRE ${picks.length}` : "AUTO") : "ATTACK",
          tone: "#e5533d", disabled: !basicOk, armed: pending === "basic", onClick: actBasic,
          title: basicOk ? "Basic attack" : awaitingId && paralyzedThisTurn(game, awaitingId) ? "Paralyzed this turn" : "Nothing in reach" },
        // PLUMMET takes the SPECIAL seat, and only on a card that has no Special
        // to be displaced — the ring holds four and the Talent is not the one to
        // give up. On a diving Rare that seat was a permanently disabled
        // "SPECIAL" doing nothing anyway.
        activeDef.plummet && !activeDef.special
          ? { key: "plummet", short: pending === "plummet" ? "CONFIRM" : "DIVE", tone: "#4fb0c6",
              disabled: !plummetCheck.ok, armed: pending === "plummet", onClick: actPlummet,
              title: plummetCheck.ok
                ? `Plummet: destroy an opponent under ${activeDef.dmg} HP and take its square (costs ${activeDef.plummet.selfDmg} HP)`
                : plummetCheck.reason ?? "Cannot dive" }
          : { key: "special", short: pending === "special" ? (specialAoE ? "CONFIRM" : picks.length > 0 ? (aimedArea ? "FIRE" : `FIRE ${picks.length}`) : aimedArea ? "AIM" : "SPECIAL") : "SPECIAL",
              tone: "#c9a24b", disabled: !specialCheck.ok, armed: pending === "special", onClick: actSpecial,
              title: activeDef.special
                ? `${activeDef.special.name}: ${activeDef.special.text}`
                : "No special" },
        activeDef.talent
          ? { key: "talent", short: pending === "talent" ? "CONFIRM" : "TALENT", tone: "#9575ff",
              disabled: !talentCheck.ok, armed: pending === "talent", onClick: actTalent,
              title: `${activeDef.talent.name} (free, once per game): ${activeDef.talent.text}` }
          : { key: "card", short: "CARD", tone: "#5b74d8",
              onClick: () => setDetailId(activeCard.instanceId),
              title: "Open this card" },
      ]
    : [];
  /** THE WAY OUT OF AN ARMED ACTION, on the ring itself.
   *
   *  Cancelling existed — the bar's ✕ — but not where the phone could reach it:
   *  `.bottom.acting .controls > *:not(.panel-crystals)` hides the whole control
   *  strip on the portrait tier while a card is acting, which is the exact
   *  moment something is armed. Three hints told the player to press a button
   *  that was not on their screen. On the ring it sits where the action was
   *  chosen, which is where changing your mind about it happens.
   *
   *  It clears the armed verb and every target picked for it, and says so —
   *  silence after a tap that removes chips reads as a misfire. */
  const cancelVerb: WheelVerb = {
    key: "cancel",
    short: "CANCEL",
    tone: "#8b8fa3",
    onClick: () => {
      clearAction();
      setHint("Cancelled — the card is still up. Pick an action.");
    },
    title: "Cancel this action and drop any targets picked for it",
  };

  // Online only: an opponent is mid-decision — either they hold prep priority,
  // or their card is the one awaiting a battle action. Drives the waiting panel.
  // "Not me" rather than one named seat: a room can hold four.
  const oppDeciding =
    !!online &&
    ((game.phase === "prep" && !!game.prep && game.prep.priority !== online.myId) ||
      (activeCard !== null && activeCard.owner !== online.myId));

  // ── the first-run walkthrough ─────────────────────────────────────────────
  // The step is DERIVED from the save (see `Onboarding.tsx`), so there is no
  // cursor here to fall out of sync — doing a step's deed by any route simply
  // makes the next one due on the following render.
  const guideStep = onboardingStep(story);
  /** Is there a lesson still to win? Then a loss points at the Training Ground. */
  const trainLeft = LESSONS.some((l) => !lessonDone(story, l.id));
  /** Is the step's anchor on the surface that is currently up? A spotlight is
   *  only honest when the thing it rings is visible, and the guide's CTA is what
   *  changes tabs — so until it is pressed the card shows centred with no ring
   *  rather than pointing confidently at nothing. */
  const guideOnTab = guideStep
    ? guideStep.tab === (storyOpen ? "story" : tab) && !homeCollection && !homeAchievements && !homeTraining
    : false;

  /** The step's button. It GOES there rather than merely pointing: the whole
   *  complaint about the old guide was that it named a control on another
   *  screen and left the player to find it. */
  const runGuideStep = () => {
    if (!guideStep) return;
    switch (guideStep.id) {
      case "pack":
        setShopTab("packs"); setHomeCollection(false); setHomeAchievements(false); setHomeTraining(false); navDo({ t: "close" }); setTab("shop");
        break;
      case "squad":
        // Straight into the builder. The anchor is the Home tile, but the tile
        // is a door and standing in front of it is not the step — and it is the
        // TILE'S builder, the uncapped one (see `onBuilder`).
        setBuilderOpen(true);
        break;
      case "fight":
        // Focus the node, then open the map on it — landing on the region and
        // leaving the player to find L1 is the exact hand-off this closes.
        navDo({ t: "goToNode", nodeId: FIRST_NODE, regionId: regionOfNode(FIRST_NODE)?.id });
        navDo({ t: "open" });
        break;
    }
  };

  // ── THE PHONE'S BACK BUTTON ─────────────────────────────────────────────────
  // Android's back gesture used to close the installed app from anywhere, because
  // every screen here is state and the browser only ever held one entry. Now it
  // closes whatever is on top, then retraces tabs, and only leaves the app from the
  // screen it opened on. The machinery and its rules are in back-stack.ts; this is
  // the list of what counts as "on top".
  const goTab = (t: Tab) => {
    setTab(t);
    // Home's collection is a sub-screen of the tab, not a destination
    // of its own: tapping Home from anywhere has to land on Home.
    setHomeCollection(false);
    setHomeAchievements(false);
    setHomeTraining(false);
    // Likewise the Shop opens on Packs unless Home had a reason to
    // send you to the Crafter. Reaching it from the nav is not one.
    setShopTab("packs");
    // Story owns the whole screen when it is up, so entering and leaving
    // it is a real transition rather than just a tab swap.
    navDo({ t: t === "story" ? "open" : "close" });
  };
  const finishStoryResult = () => {
    setStarted(false);
    navDo({ t: "closeResult" });
  };
  const claimLevel = () => {
    setStory((prev) => {
      const next = claimLevelUp(prev);
      if (next === prev) return prev;
      saveStory(next);
      return next;
    });
  };
  /** Achievement and daily-login claims. Through `prev`, like the level-up,
   *  so a double tap reads the save the first tap wrote and pays once. */
  const payOut = (claim: (s: StorySave) => StorySave) => {
    setStory((prev) => {
      const next = claim(prev);
      if (next === prev) return prev;
      saveStory(next);
      return next;
    });
  };
  const claimAch = (id: string) => payOut((s) => claimAchievement(s, id));
  const claimAllAch = () => payOut(claimAllAchievements);
  const claimToday = () => payOut((s) => claimDaily(s));
  const claimGoalNow = (id: string) => payOut((s) => claimGoal(s, id));
  const shownTab: Tab = storyOpen ? "story" : tab;
  const shownTabRef = useRef(shownTab);
  const goTabRef = useRef(goTab);
  // LAYOUT effects, so the tab is recorded before any child opens a layer in the
  // same commit. A child's plain effects run before this component's, and a Tower
  // opening straight onto a just-tamed boss would otherwise stamp its entry with
  // the tab the player came from.
  useLayoutEffect(() => {
    shownTabRef.current = shownTab;
    goTabRef.current = goTab;
  });
  useLayoutEffect(() => {
    browserBackStack().attach({
      currentTab: () => shownTabRef.current,
      restoreTab: (t) => goTabRef.current(t as Tab),
    });
  }, []);
  useLayoutEffect(() => {
    browserBackStack().tab(shownTab);
  }, [shownTab]);

  // ── WHERE THE PLAYER IS, for an update reload that could not be avoided ────
  // A screen whose code is gone after a deploy reloads the page onto the new
  // build (stale-chunks.ts). The screen that failed is the one just opened, so
  // what this reports at that moment IS where the player was going, and the
  // boot after the reload puts them there instead of on Home. Only the menus: a
  // match is never reloaded away, and a draft is on the save already.
  const placeRef = useRef<ResumePlace | null>(null);
  useLayoutEffect(() => {
    placeRef.current = {
      tab: shownTab, homeCollection, homeAchievements, homeTraining, shopTab,
      profileOpen, rulesOpen, galleryOpen, accountOpen, builderOpen,
    };
  });
  useLayoutEffect(() => {
    rememberPlace(() => placeRef.current);
  }, []);
  useEffect(() => {
    const p = resumePlace<ResumePlace>();
    if (!p) return;
    goTab(p.tab);
    // goTab lands on each tab's front door; put back what was open over it.
    if (p.tab === "home" && p.homeCollection) setHomeCollection(true);
    if (p.tab === "home" && p.homeAchievements) setHomeAchievements(true);
    if (p.tab === "home" && p.homeTraining) setHomeTraining(true);
    if (p.tab === "shop") setShopTab(p.shopTab);
    if (p.profileOpen) setProfileOpen(true);
    if (p.rulesOpen) setRulesOpen(true);
    if (p.galleryOpen) setGalleryOpen(true);
    if (p.accountOpen) setAccountOpen(true);
    if (p.builderOpen) setBuilderOpen(true);
    // Once, at boot: the note is spent on first read (see resumePlace).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A MATCH is sticky: back never walks out of one. Mid-match it opens the match
  // menu, where Surrender sits behind its own confirm. Once the result screen is
  // up it does nothing, because that screen's buttons (a rematch offer, leaving an
  // online room) are the only honest ways out.
  useBackLayer(started, () => { if (game.phase !== "gameover") setBarMenu(true); }, true);
  // A DRAFT is sticky too: its only exit discards a run the entry fee already paid for.
  useBackLayer(Boolean(draftRun && !draftComplete(draftRun)), () => {}, true);
  // Story's result screen only ever moves on: what it pays was settled before it showed.
  useBackLayer(Boolean(storyResult), finishStoryResult);
  useBackLayer(showLevelUp, claimLevel);
  // In a match, what is drawn over the board.
  useBackLayer(barMenu, () => { setBarMenu(false); setSurrenderArmed(false); });
  useBackLayer(mobilePanel !== null, () => setMobilePanel(null));
  useBackLayer(Boolean(detailId && game.cards[detailId]), () => setDetailId(null));
  useBackLayer(chatOpen, () => setChatOpen(false));
  useBackLayer(wheelAt !== null, () => setWheelAt(null));
  // Story's screens over its map.
  useBackLayer(storyOpen && !started && nav.view !== "map", () => navDo({ t: "view", view: "map" }));
  useBackLayer(storyOpen && !started && nav.view !== "collection" && !!prepNode, () => navDo({ t: "prep", node: null }));
  useBackLayer(nav.builder, () => navDo({ t: "builder", open: false }));
  // The menus' sheets and full-screen tools.
  useBackLayer(!started && !storyOpen && tab === "arena" && pickSeat !== null, () => setPickSeat(null));
  // A mode screen is a layer over the Arena's list, the way Home's collection
  // is over Home: back returns to the list instead of leaving the tab.
  useBackLayer(!started && !storyOpen && tab === "arena" && arenaView !== "hub", () => enterArenaView("hub"));
  useBackLayer(!started && !storyOpen && tab === "home" && homeCollection, () => setHomeCollection(false));
  useBackLayer(!started && !storyOpen && tab === "home" && homeAchievements, () => setHomeAchievements(false));
  useBackLayer(!started && !storyOpen && tab === "home" && homeTraining, () => setHomeTraining(false));
  useBackLayer(builderOpen, () => { setBuilderOpen(false); setLinkedDeck(null); });
  useBackLayer(profileOpen, () => setProfileOpen(false));
  useBackLayer(accountOpen, () => setAccountOpen(false));
  useBackLayer(rulesOpen, () => setRulesOpen(false));
  useBackLayer(galleryOpen, () => setGalleryOpen(false));

  // THE BOARD IS MEMOIZED (Board.tsx), so what it is handed has to keep its
  // identity through the renders that change nothing on it. These were built
  // inline in the JSX below — a new array, a new object, three new functions on
  // every render — and every render App made for anything at all redrew all of
  // the squares. A battle step makes about five.
  const boardAim = useSameValue(
    useMemo(() => [...aimArea, ...aimSpellCells], [aimArea, aimSpellCells]), samePositions);
  // An aim anchor is a crosshair, not a hit count: "x1 · 1 hit(s) assigned" on
  // the corner of a burst about to hit four bodies is the wrong noun and the
  // wrong number, so the badge stays off.
  const boardPickCounts = useSameValue(useMemo(() => (aimedArea ? {} : picks.reduce<Record<string, number>>((acc, id) => {
    acc[id] = (acc[id] ?? 0) + 1;
    return acc;
  }, {})), [aimedArea, picks]), sameCounts);
  // The handlers keep one identity and call this render's function, so what a
  // tap does is exactly what it was — only the redraw is gone.
  const slotClickRef = useRef(onSlotClick);
  slotClickRef.current = onSlotClick;
  const slotOverRef = useRef(onSlotDragOver);
  slotOverRef.current = onSlotDragOver;
  const slotDropRef = useRef(onSlotDrop);
  slotDropRef.current = onSlotDrop;
  // DRAG A CARD ON THE BOARD (ui/board-drag.ts; owner, 2026-12-12). In prep,
  // drag your card onto a green square to move it. In battle, on its turn,
  // drag it onto a glowing target for a basic attack, every hit on that one
  // target, the same as tapping it and then Fire. Lifting arms exactly what a
  // tap on the card arms, so the same squares light up, and the drop is
  // checked by the same rules as a tap. Specials and spells stay on the ring:
  // a drag cannot make the choices they need. Tap-then-tap still works.
  const boardDrag = useRef<BoardDrag>(null!);
  boardDrag.current = {
    canLift: (row, col) => {
      const c = cardAt(game, row, col);
      if (!c || me === null || c.owner !== me) return false;
      if (game.phase === "prep")
        return game.prep?.priority === me && !game.prep.movedThisTurn && sel?.kind !== "spell" &&
          legalMoves(game, me, c.instanceId).length > 0;
      return awaitingId === c.instanceId && basicOk && picks.length === 0 &&
        (pending === null || pending === "basic") && attackTimerRef.current === null;
    },
    onLift: (row, col) => {
      const c = cardAt(game, row, col);
      if (!c) return;
      const name = getDef(c.defId).name;
      if (game.phase === "prep") {
        setStaged(null);
        setSel({ kind: "card", instanceId: c.instanceId });
        setHint(`Moving <b>${name}</b> — drop it on a green square.`);
      } else {
        setLinedUp(null);
        setPending("basic");
        setPicks([]);
        setHint(`Drop <b>${name}</b> on a glowing target to attack it.`);
      }
    },
    onDrop: (from, to) => {
      if (me === null) return;
      const r = dragDropIntent(game, me, from, to);
      if ("back" in r) {
        setHint(game.phase === "prep"
          ? "Tap or drop on a green square to move — or tap the card to inspect it."
          : "Drop it on a glowing target, tap one, or tap <b>Auto</b>.");
      } else if ("reason" in r) {
        setHint(`⚠ ${r.reason}`);
      } else if (r.intent.type === "MOVE") {
        dispatch(r.intent);
        setHint("Moved (one move per turn). Summon more, or <b>Pass</b>.");
      } else {
        dispatchStrike(r.intent);
      }
    },
  };
  const boardHandlers = useMemo(() => ({
    click: (row: number, col: number) => slotClickRef.current(row, col),
    over: (row: number, col: number) => slotOverRef.current(row, col),
    drop: (row: number, col: number) => slotDropRef.current(row, col),
    press: (e: ReactPointerEvent<HTMLElement>) => startBoardDrag(e, boardDrag),
  }), []);
  // The log panel's rows only change when the log does. LOG_KEEP lines, not
  // 60: a round on the bigger boards runs well past 60, so the panel could not
  // hold one whole round (owner, 2026-10-03). The list sticks to its newest
  // line as the fight runs (LogList in MatchLayout).
  // Shown in the player's words (ui/log-words.ts): "(you)", "The enemy passes.",
  // "Gold" — not the seat names the engine writes. Hot seat keeps the seats.
  // The "me" highlight reads the VIEWER's seat, not a hard-coded P1, so an
  // online player sitting P2 has their own lines lit.
  const logViewer = twoPlayer ? null : view;
  const logSeats = seatsOf(game);
  const logEntries = useMemo(() => condenseLog(game.log.slice(-LOG_KEEP)).map((e, i) => (
    <div
      key={i}
      className={[e.text.includes(`(${logViewer ?? "P1"})`) ? "me" : "", e.chatter ? "log-chatter" : "log-event"].filter(Boolean).join(" ")}
    >
      {friendlyLine(e.text, logViewer, logSeats)}
      {e.count > 1 && <span className="log-x">×{e.count}</span>}
    </div>
    // eslint-disable-next-line react-hooks/exhaustive-deps
  )), [game.log, logViewer, logSeats.length]);

  return (
    // `pre-match`: the battle chrome renders unconditionally — it always has —
    // so before a match there was an empty board, an empty log and an idle
    // phase ribbon sitting behind the menus. Harmless when the only menu was a
    // deck picker you passed through in seconds; wrong now that Home, Shop and
    // Story are places you STAY, and leaving Story dropped you onto a deserted
    // battlefield. Hidden by class rather than unmounted so nothing that
    // measures the board on mount has to learn a new lifecycle.
    <MatchLayout
      logCollapsed={logCollapsed}
      preMatch={!started}
      wheelUp={barTucked}
      cells={game.boardSize}
      mobilePanel={mobilePanel}
      setMobilePanel={setMobilePanel}
      logIsStrip={logIsStrip}
      onToggleLogRail={() => setLogCollapsed((v) => !v)}
      musicMuted={musicMuted}
      soundMode={soundMode}
      onToggleMusic={toggleMusic}
      ribbon={<PhaseRibbon game={game} />}
      logEntries={logEntries}
      board={
        <>
          <Board
            game={game}
            foils={boardFoils}
            legalSlots={legalSlots}
            legalTargetIds={legalTargetIds}
            targetsAreEnemies={targetsAreEnemies}
            previewArea={previewArea}
            previewReach={previewReach}
            aimArea={boardAim}
            wardRow={wardRow}
            blast={blast}
            strike={remoteStrike ?? strike}
            telegraphs={telegraphs}
            stagedSlot={stagedSlot}
            pickCounts={boardPickCounts}
            hasSelection={sel !== null}
            movableIds={movableIds}
            // ...or, mid-battle, the card next to the ring that one tap has lined
            // up to open (`inspectTapped`): the outline is what the tap did.
            selectedId={sel?.kind === "card" ? sel.instanceId : linedUp}
            actingId={awaitingId}
            grayAllBut={
              // ONLY WHILE YOU ARE PICKING ON YOUR OWN SIDE (owner, 2026-10-07).
              // The opponent's team used to be grayed for the whole of your prep
              // turn, which just dulled their cards; whose card is whose is the
              // suit glyph, the seat-tinted name and the red outer glow. The gray
              // is kept for the moment it helps: a card of yours selected to
              // move or summon, or an ally spell / Special / Talent being aimed.
              // Aiming at the enemy keeps them lit, as it always did.
              me !== null && (
                (game.phase === "prep" && game.prep?.priority === me &&
                  sel !== null && armedPickSide !== "enemy")
                || (legalTargetIds.length > 0 && !targetsAreEnemies)
              )
                ? me
                : null
            }
            viewPlayer={view}
            // A Story fight stands on its region; anything else on the element
            // its decks are mostly made of (engine/ground.ts, picked at setup).
            ground={(storyNode ? regionOfNode(storyNode.id)?.element : game.ground)?.toLowerCase()}
            onSlotClick={boardHandlers.click}
            onSlotDragOver={boardHandlers.over}
            onSlotDrop={boardHandlers.drop}
            onBoardPointerDown={boardHandlers.press}
          />

          {/* THE SECOND PRESS for a two-row sweep. Same shape and same place as
              the staged-summon confirm above it: the footprint is on the board,
              and the commit is a deliberate, separate tap. */}
          {myPrep && sel?.kind === "spell" && aimedSpellRow !== null && aimSpellRows.length > 0 && me !== null && (() => {
            const spell = getSpell(sel.spellId);
            const rows = aimSpellRows.map((r) => r + 1).join(" and ");
            return (
              <div className="summon-confirm spell-aim">
                <span className="sc-text">
                  <b>{spell.name}</b> sweeps rows {rows} · <span className="sc-gold">gold = the whole area</span>
                </span>
                <button
                  className="lockin sc-yes"
                  onClick={() => {
                    const chk = canCastSpell(game, me, sel.spellId, { row: aimedSpellRow });
                    if (!chk.ok) { setHint(`⚠ ${chk.reason}`); return; }
                    setAimedSpellRow(null);
                    castSpell(
                      { type: "CAST_SPELL", player: me, spellId: sel.spellId, row: aimedSpellRow },
                      `${spell.name} cast. Keep going, or <b>Pass</b>.`,
                    );
                  }}
                >
                  Cast
                </button>
                <button className="ghost sc-no" onClick={clearAction}>Cancel</button>
              </div>
            );
          })()}

          {staged && me !== null && (() => {
            const h = game.players[me].hand.find((c) => c.handId === staged.handId);
            const name = h ? getDef(h.defId).name : "card";
            return (
              <div className="summon-confirm">
                <span className="sc-text">
                  Place <b>{name}</b> at column {staged.col + 1}
                  {arrival
                    ? <> · <span className="sc-red">{arrival.says}</span></>
                    : previewArea.length > 0 && <> · <span className="sc-red">red = on-summon strike area</span></>}?
                </span>
                <button className="lockin sc-yes" onClick={confirmSummon}>Confirm</button>
                <button className="ghost sc-no" onClick={cancelSummon}>Cancel</button>
              </div>
            );
          })()}
        </>
      }
      rightCol={
        <div className="rightcol">
          {game.phase === "prep" && (
            <SpellTray
              game={game}
              player={view}
              armedSpellId={sel?.kind === "spell" ? sel.spellId : null}
              myTurn={myPrep}
              onPick={onPickSpell}
              vertical
            />
          )}
          <SpeedQueue game={game} />
        </div>
      }
      spellSheet={
        game.phase === "prep" ? (
          <SpellTray
            game={game}
            player={view}
            armedSpellId={sel?.kind === "spell" ? sel.spellId : null}
            myTurn={myPrep}
            onPick={(id) => { onPickSpell(id); setMobilePanel(null); }}
            vertical
          />
        ) : (
          <div className="sheet-empty">Spells can only be cast during your Prep turn.</div>
        )
      }
      bottom={
        <div ref={bottomRef} className={`bottom${!myPrep && !iActBattle && !oppDeciding && activeCard === null ? " compact" : ""}${iActBattle || oppDeciding ? " acting" : ""}${oppDeciding ? " waiting" : ""}`}>
          <ResourcePool game={game} player={view} />

          <div className="handcol">
          {oppDeciding ? (
            <div className="bprompt oppwait">
              <div className="bp-title">⏳ Waiting for your opponent…</div>
              <div className="bp-text">
                {activeCard && activeDef
                  ? `${activeDef.name} is choosing its action.`
                  : "They're taking their prep turn."}
              </div>
            </div>
          ) : iActBattle && activeCard && activeDef ? (
            <div className={`bprompt${delivering ? " delivering" : ""}`}>
              <div className="bp-title">
                {activeDef.name} is up{" "}
                <small>
                  ⚔{effectiveBasicHits(activeCard, game) > 1 ? `${effectiveBasicHits(activeCard, game)}×` : ""}
                  {effectiveDmg(game, activeCard) + (activeCard.enchant === "sharpen" ? 5 : 0)} · {activeDef.attackType}
                </small>
                {activeCard.enchant && (
                  <span className="ench-chip" title="Enchantment armed — rides the next basic attack">
                    🗡 {activeCard.enchant}
                    {activeCard.enchant === "sharpen" ? " +5 DMG" : activeCard.enchant === "burning" ? " · 2 DOT" : activeCard.enchant === "freezing" ? " · −5 SP" : " · SLEEP 1"}
                  </span>
                )}
              </div>
              <div className="bp-actions">
                <button
                  className={`bbtn atk ${pending === "basic" ? "armed" : ""}`}
                  disabled={!basicOk}
                  onClick={actBasic}
                >
                  {pending === "basic"
                    ? picks.length > 0
                      ? `🔥 Fire (${picks.length}/${maxPicks})`
                      : "⚔ Auto-fire"
                    : "⚔ Basic Attack"}
                </button>
                <button
                  className={`bbtn ${activeDef.special?.talent ? "tal" : "spec"} ${pending === "special" ? "armed" : ""} ${specialCheck.ok && pending === null ? "ready" : ""}`}
                  disabled={!specialCheck.ok}
                  title={
                    activeDef.special
                      ? activeDef.special.talent
                        ? `${activeDef.special.name} (Talent, free · once per game): ${activeDef.special.text}`
                        : `${activeDef.special.name} (✦ ${specCost} Magic): ${activeDef.special.text}`
                      : "No special"
                  }
                  onClick={actSpecial}
                >
                  {(() => {
                    const rest = activeDef.special?.talent
                      ? `★ ${activeDef.special.name}`
                      : `✦ Special${activeDef.special ? ` (${specCost})` : ""}`;
                    if (pending === "special")
                      return specialAoE ? "✦ Confirm"
                        : picks.length > 0 ? (aimedArea ? "🔥 Fire the burst" : `🔥 Fire (${picks.length}/${maxPicks})`)
                        : aimedArea ? "🎯 Aim…" : rest;
                    return rest;
                  })()}
                </button>
                {activeDef.talent && (
                  <button
                    className={`bbtn tal ${pending === "talent" ? "armed" : ""}`}
                    disabled={!talentCheck.ok}
                    title={`${activeDef.talent.name} (Talent, free · once per game): ${activeDef.talent.text}`}
                    onClick={actTalent}
                  >
                    {pending === "talent" ? "★ Confirm" : `★ ${activeDef.talent.name}`}
                  </button>
                )}
                <button
                  className="bbtn skip"
                  onClick={actSkip}
                >
                  Skip
                </button>
              </div>
              {/* Armed special → show what it does (the hover title is invisible on
                  touch, and the hint row is hidden mid-battle on mobile). */}
              {pending === "special" && activeDef.special && (
                <div className="bp-text spec-desc">
                  <b>{activeDef.special.name}</b>
                  {/* MAGIC, not SP: a Special is paid from the Magic pool. This read
                      "2 SP" — SP is the speed stat, a different number entirely. */}
                  {activeDef.special.talent
                    ? <span className="spec-cost"> · Talent · once per game</span>
                    : <span className="spec-cost magic"> · ✦ {specCost} Magic</span>} — {activeDef.special.text}
                </div>
              )}
              {pending !== "special" && !specialCheck.ok && activeDef.special && (
                <div className="bp-text bp-unavail">
                  Special unavailable: {"reason" in specialCheck ? specialCheck.reason : ""}
                </div>
              )}
              {/* WHAT THE VERBS DO, the moment the card is up (owner, 2026-10-04:
                  "show the description as soon as the card is up replacing the
                  battle buttons in battle phase"). The wheel carries the verbs,
                  so the button row it hides (`.wrap.wheel-up ... .bp-actions`)
                  gives its place to this — shown by the same class, so it can
                  never stand in for buttons that are still there. Once a verb is
                  armed, `.spec-desc` / `.bp-hint` say the rest, so it steps out. */}
              {pending === null && (activeDef.special || activeDef.talent) && (
                <div className="bp-verbs">
                  {activeDef.special && (
                    <div className={`bp-text bp-verb${specialCheck.ok ? "" : " off"}`}>
                      <b>{activeDef.special.talent ? "★" : "✦"} {activeDef.special.name}</b>
                      {activeDef.special.talent
                        ? <span className="spec-cost"> · Talent · once per game</span>
                        : <span className="spec-cost magic"> · {specCost} Magic</span>} — {activeDef.special.text}
                      {!specialCheck.ok && "reason" in specialCheck && specialCheck.reason && (
                        <em> Unavailable: {specialCheck.reason}</em>
                      )}
                    </div>
                  )}
                  {activeDef.talent && (
                    <div className={`bp-text bp-verb tal${talentCheck.ok ? "" : " off"}`}>
                      <b>★ {activeDef.talent.name}</b>
                      <span className="spec-cost"> · Talent · once per game</span> — {talentEffect(activeDef.talent.text)}
                      {!talentCheck.ok && "reason" in talentCheck && talentCheck.reason && (
                        <em> Unavailable: {talentCheck.reason}</em>
                      )}
                    </div>
                  )}
                </div>
              )}
              {/* THE HINT, WHERE A PHONE CAN ACTUALLY READ IT.
                  `.hint` is not merely hidden mid-action — it is `display: none`
                  on the portrait and short-landscape tiers in EVERY phase (see
                  the two rules it is paired with in styles.css). That is a
                  deliberate trade: the row costs ~28px and a phone would rather
                  have the board. It is the right call for idle chatter and the
                  wrong one for the sentence that tells you how to get out of an
                  action you have armed — "press CANCEL first to switch to the
                  Special" is unreadable on the only device where CANCEL is
                  hard to find.
                  So the hint is echoed HERE, into the prompt the phone does
                  show, and only when it is load-bearing: something is armed, or
                  the line is a warning. Desktop never sees this copy — `.bp-hint`
                  is hidden exactly where `.hint` is shown, so the pair can never
                  both be on screen. */}
              {/* ...and "tap again to open it" is load-bearing too: without it a
                  phone's first tap next to the ring would seem to do nothing. */}
              {(pending !== null || hint.startsWith("⚠") || linedUp !== null) && (
                <div className="bp-text bp-hint" dangerouslySetInnerHTML={{ __html: tapWords(hint) }} />
              )}
            </div>
          ) : null}
          </div>

          <div className="controls">
            {/* THE COACH IS NOT IN HERE ANY MORE — it is mounted at the top
                level with the other floating surfaces. It is `position: fixed`,
                so it never drew inside this column anyway, but it was still a
                CHILD of it, and on a phone this bar switches its own children
                off wholesale while one of your cards is up
                (`.bottom.acting .controls > *:not(.panel-crystals)`). Being out
                of FLOW is not being out of the DOM: the lesson vanished on
                every single action and came back between them, which during the
                Battle phase — the one phase its last lesson is about — is a
                flicker rather than a sentence. See the mount site below. */}
            <div className="hint" dangerouslySetInnerHTML={{ __html: tapWords(hint) }} />
            {/* Portrait: surface the spellbook right in the action panel (desktop
                keeps its own tray in the right rail; this one is CSS-hidden there).
                Prep-only — otherwise the book shows behind the pre-game menu and
                during battle, where spells can't be cast. */}
            {game.phase === "prep" && (
              <div className="panel-spells">
                <SpellTray
                  game={game}
                  player={view}
                  armedSpellId={sel?.kind === "spell" ? sel.spellId : null}
                  myTurn={myPrep}
                  onPick={onPickSpell}
                  collapsible
                />
              </div>
            )}
            {/* Portrait: a copy of the crystals down here in the action panel, clear
                of the hand (the top .resource is CSS-hidden in portrait). Desktop
                hides THIS one and keeps the top one. */}
            <div className="panel-crystals">
              <ResourcePool game={game} player={view} />
            </div>
            {/* Pass Priority is the primary action; secondary controls stack
                underneath it so the hand keeps its width. */}
            {/* A STAGED SUMMON BLOCKS THE PASS. Picking a card and a column only
                previews the placement — it is not on the board until Confirm —
                so passing here silently threw the summon away, and did it at the
                one moment the player was most sure they had just played a card.
                Two consecutive passes start the Battle, so the mistake could
                also end the whole prep phase a card down.

                The button says which of the two things to do rather than going
                quietly dead, because a disabled control with no reason on it is
                the same trap one step later. A half-built SPELL is deliberately
                NOT blocked — passing is how you stop placing, and the hint for
                it says so. */}
            <button
              className={`lockin pass-btn ${myPrep && !staged && sel === null && !hasAnyPlay ? "nudge" : ""}`}
              disabled={!myPrep || staged !== null}
              title={staged ? "Confirm or cancel your placement before passing" : undefined}
              onClick={() => {
                if (!me || staged) return;
                // A reroute (Flanking Order, Full Reroute) with at least one
                // card placed: this button casts the moves made so far instead
                // of passing — "stop placing" must not throw them away.
                if (rerouteReady && sel?.kind === "spell") {
                  const slots = spellPicks.slots;
                  const ids = spellPicks.ids.slice(0, slots.length);
                  const spell = getSpell(sel.spellId);
                  const chk = canCastSpell(game, me, sel.spellId, { targetIds: ids, slots });
                  setSpellPicks({ ids: [], slots: [] });
                  if (chk.ok)
                    castSpell(
                      { type: "CAST_SPELL", player: me, spellId: sel.spellId, targetIds: ids, slots },
                      `${spell.name} cast. Keep going, or <b>Pass</b>.`,
                    );
                  else setHint(`⚠ ${chk.reason}`);
                  return;
                }
                // PASSING INTO AN EMPTY BOARD (pass-guard.ts): ask once a round.
                if (!passAsk && !tutDef && !trainingRun && passAskedRound.current !== game.round && shouldConfirmPass(game, me)) {
                  passAskedRound.current = game.round;
                  setPassAsk(true);
                  return;
                }
                setPassAsk(false);
                dispatch({ type: "PASS", player: me });
              }}
            >
              {!myPrep ? (
                "Waiting…"
              ) : rerouteReady ? (
                `Move ${spellPicks.slots.length}`
              ) : staged ? (
                // Shorter than "Pass → Battle" on purpose: the phone rule is
                // `white-space: nowrap; overflow: hidden`, so a longer label
                // clips. The full sentence is in the title and in the hint,
                // which already reads "Confirm placement — …".
                "Confirm first"
              ) : (
                // SAY WHAT THE PRESS DOES. It read "Pass Priority" with two dots
                // that filled as the sides passed — jargon plus a code to learn,
                // to answer the one question a new player has about this button:
                // does pressing it start the fight? Now the label says so.
                passAsk ? "Pass anyway?" : passLabel(game)
              )}
            </button>
            {/* CANCEL, in the bar and not behind a menu.
                This action existed the whole time — as "Clear", inside the ⋯
                overflow, next to Auto and Surrender, on the reasoning that it
                is "something you do once or twice a match". Targeting proved
                that wrong: arm an attack, change your mind, and the way out was
                two taps into a menu you had no reason to think held it. Nothing
                on screen said so, and the hints that named it were telling you
                to press a button you could not see.
                
                Only rendered when there IS something to cancel, so the bar is
                unchanged the rest of the time. */}
            {(sel !== null || pending !== null || picks.length > 0 || surrenderArmed) && (
              <button
                className="ctl-cancel"
                aria-label="Cancel"
                title="Cancel — drop the selection and any armed targets"
                onClick={clearAction}
              >
                ✕
              </button>
            )}
            {/* Everything that is not the committing action, behind one button.
                Auto / Clear / Surrender are things you do once or twice a match,
                and as a second full-width row they cost 34px of every screen for
                the whole game — on a phone that is board. */}
            <button
              className={`ctl-more ${barMenu ? "on" : ""}`}
              aria-label="More actions"
              aria-expanded={barMenu}
              onClick={() => setBarMenu((v) => !v)}
            >
              ⋯
            </button>
            {barMenu && <button className="ctl-scrim" aria-label="Close" onClick={() => setBarMenu(false)} />}
            <div className={`ctl-sub ${barMenu ? "open" : ""}`}>
              {/* Whether the turn's one move is spent is a readout, not an action,
                  but it belongs with the actions it constrains. */}
              {/* During the free opening deployment the engine LOCKS movement by
                  marking the move spent (phases.ts), so the plain readout said
                  "Move: used" before the player had taken a turn. */}
              {myPrep && (
                <span className={`mv ${game.opening ? "locked" : game.prep?.movedThisTurn ? "used" : "ready"}`}>
                  {game.opening ? "Move: from round 1" : game.prep?.movedThisTurn ? "Move: used" : "Move: available"}
                </span>
              )}
              {/* THREE BUTTONS, NOT A <select>. A native dropdown's list opens over
                  the menu, and on a phone the tap that picked an option went on
                  to land on Surrender beneath it once the menu closed (tester,
                  2026-12-12). A button consumes its own click. */}
              <div
                className="ctl-auto"
                role="group"
                aria-label="Auto mode for all your cards"
                title="Sets every card of yours on the board, and every card you summon for the rest of the match"
              >
                <span>Auto</span>
                {(["manual", "basic", "full"] as const).map((m) => (
                  <button
                    key={m}
                    className={`ghost sm${matchAuto === m ? " on" : ""}`}
                    aria-pressed={matchAuto === m}
                    title={AUTO_NOTE[m]}
                    onClick={() => { setGlobalAuto(m); setBarMenu(false); }}
                  >
                    {m === "manual" ? "Manual" : m === "basic" ? "Basic" : "Full"}
                  </button>
                ))}
              </div>
              {/* No "Clear" here any more: the ✕ beside Pass does the same thing,
                  and shows exactly when there is something to clear. Two buttons
                  for one action made the menu read longer than it is. */}
              {/* WHAT THE AUTO MODES DO, in one line under them. Three bare words
                  on a phone (no hover, so no title) gave a player no way to know
                  that Full also spends Magic on Specials. */}
              <span className="ctl-auto-note">{AUTO_NOTE[matchAuto ?? "none"]}</span>
              {game.win === null && me !== null && (
                <button
                  className={`ghost sm ${surrenderArmed ? "warn" : ""}`}
                  title="Concede the match"
                  onClick={() => {
                    if (surrenderArmed) {
                      dispatch({ type: "SURRENDER", player: me });
                      setSurrenderArmed(false);
                      setBarMenu(false);
                    } else {
                      setSurrenderArmed(true);
                      setHint("⚠ Surrender? Click again to confirm, or ✕ to cancel.");
                    }
                  }}
                >
                  {surrenderArmed ? "Confirm?" : twoPlayer ? `${me} surrender` : "Surrender"}
                </button>
              )}
              {/* HOW TO PLAY, in the match. It had exactly one entry point in the
                  whole app — the Arena lobby — which is the one place you are
                  NOT when the question comes up. Every rule it explains (the
                  capture win, the SP queue, King of the Hill, what a status
                  does) is asked mid-fight, and the onboarding card on Home
                  promises "you can still read How to play any time" while
                  offering no route to it. The sheet is already mounted at the
                  top level and its `.overlay` sits at z 300, well clear of the
                  in-match chrome's 62, so it opens over the board cleanly. */}
              <button
                className="ghost sm"
                title="The rules — win conditions, phases, keywords and statuses"
                onClick={() => { setBarMenu(false); setRulesOpen(true); }}
              >
                How to play
              </button>
            </div>
          </div>
        </div>
      }
    >

      {/* The hand floats over the bottom edge of the board — popped up when it's
          your turn to act, tucked low otherwise — so the bar stays thin.

          Rendered for the WHOLE match, not only while no card is acting. On a
          phone this element is `position: static` — it is a row in the flow
          column — so mounting and unmounting it between every activation moved
          everything above it, which is the board going up and down all through
          the battle phase. Whether it is SEEN during battle is now a CSS
          question (`.bottom.acting ~ .hand-float`), which is where it belongs:
          desktop hides it, portrait keeps the row and dims it. */}
      {started && game.phase !== "mulligan" && (
        // `placing` = a hand card is armed (choosing a Home slot). In the short
        // landscape layout the fan overlaps the board, so CSS makes it pass taps
        // through to the slots underneath while placing.
        <div className={`hand-float${myPrep ? " up" : ""}${sel?.kind === "hand" ? " placing" : ""}`}>
          <Hand
            game={game}
            player={view}
            summonableHandIds={summonableHandIds}
            homeRowOpen={openSlots.length > 0}
            selectedHandId={sel?.kind === "hand" ? sel.handId : null}
            stagedHandId={staged?.handId ?? null}
            // Same set the board gets. A foil that shines on the field and not
            // in the hand is the same card looking like two.
            foils={foilIds}
            // The scripted lessons speak in their own voice; the cue would talk over it.
            cue={!tutDef && !trainingRun}
            moving={sel?.kind === "card" && game.cards[sel.instanceId] ? getDef(game.cards[sel.instanceId].defId).name : null}
            onPick={onPickHand}
            onDragStartCard={onDragStartCard}
            onDragEndCard={onDragEndCard}
            onDragOverSquare={onSlotDragOver}
            onDropSquare={onSlotDrop}
          />
        </div>
      )}

      {/* The floating coaches. MOUNTED HERE, with the overlays, and not in
          `.controls`: they float (`position: fixed`) and measure their own
          clearance, so their DOM parent should be something that never hides,
          never reflows and never moves them. `.controls` is none of those on a
          phone. */}
      {started && trainingRun && <LessonCoach key={trainingDeal} game={game} lesson={trainingRun} />}
      {started && tutDef && game.phase !== "gameover" && (
        <TutorialRail
          beat={tutDef.beats[tutBeat] ?? null}
          // Not while a spell's art is flashing: the cast is already on its way.
          actionable={needsInput(game) === "P1" && !castFlash}
          onSkip={() => endTutorial(true)}
        />
      )}
      {started && tutDef && tutorialRun && game.phase === "gameover" && (
        <TutorialDone def={tutDef} firstRun={tutorialRun.from === "first"} onContinue={() => endTutorial(false)} />
      )}
      {/* NO LECTURES IN A MATCH (owner, 2026-10-04): one small line, only when
          the board shows the player is stuck (ui/struggle.ts). The teaching is
          the Training Ground's. "SKIP" is the old coach's Skip all, kept as the
          off switch. */}
      {started && !online && !twoPlayer && !trainingRun && !tutorialRun && game.humans.length === 1
        && !(story.taught ?? []).includes("SKIP") && (
        <StruggleTip
          game={game}
          seat={game.humans[0]}
          taught={story.taught ?? []}
          midAction={sel !== null || pending !== null || staged !== null}
          onShown={(id) => setStory((prev) => {
            const next = { ...prev, taught: [...(prev.taught ?? []), tipMark(prev.taught ?? [], id)] };
            saveStory(next);
            return next;
          })}
          onOff={() => markTaught("SKIP")}
        />
      )}

      {inMulligan && me && (
        <div className="overlay">
          <div className="modal">
            <h1>{twoPlayer ? `${me}: your starting hand` : "Your starting hand"}</h1>
            {/* THE MULLIGAN LESSON LIVES HERE, not in a coach card floating over
                this modal. The tutorial used to print "Your opening hand" on top
                of this sheet, which made a new player's first two seconds of the
                game two panels saying the same thing. A modal that owns the
                screen should own the lesson too — so the WHY moved in here and
                the coach step went away. */}
            {/* SAID AS WHAT THE PLAYER DOES (owner, 2026-10-04). "Send it back
                and redraw to 4" described the engine's step, and a tester read
                it as a rule they had to work out. The engine returns the tapped
                cards, shuffles, and draws as many new ones (applyMulligan). */}
            {twoPlayer && <p>Player {me}: hand the device over.</p>}
            <p className="mull-lead">Tap a card to swap it for a new one.</p>
            <p>Swap the expensive ones: Gold comes in slowly at the start.</p>
            <div className="mull-cards">
              {game.players[me].hand.map((h) => {
                const def = getDef(h.defId);
                const toss = mullToss.includes(h.handId);
                return (
                  <div
                    key={h.handId}
                    className={`mull-card carded ${toss ? "toss" : ""}`}
                    data-el={def.element}
                    onClick={() =>
                      setMullToss((cur) =>
                        toss ? cur.filter((x) => x !== h.handId) : [...cur, h.handId],
                      )
                    }
                  >
                    <img
                      className="card-art"
                      src={cardThumbSrc(def)}
                      alt=""
                      onError={(e) => {
                        e.currentTarget.style.display = "none";
                      }}
                    />
                    <EdgeRim />
                    {/* Same merge as the hand and the thumbs: the sigil is the
                        badge and the cost rides on it. */}
                    <div className="hc-top">
                      <div className="mull-cost" title={`${def.element} · cost ${def.cost}`}
                        style={{ borderColor: EL_COLOR[def.element], backgroundImage: `url(${EL_ICON[def.element]})` }}>
                        <b>{def.cost}</b>
                      </div>
                    </div>
                    <EdgeName name={def.name} className="hc-name" />
                    <EdgeStats className="mull-stats" dmg={def.dmg} hits={def.hits} hp={def.hp} sp={def.sp} />
                    <div className="hc-class">{def.cardClass}</div>
                  </div>
                );
              })}
            </div>
            <button
              className="lockin"
              onClick={() => {
                if (!me) return;
                // Hot-seat and solo are already serial — one device, one actor —
                // so only the online race needs the turnstile.
                if (online && needsInput(game) !== me) {
                  setMullHeld(mullToss);
                  setHint("Locked in — waiting for your opponent's hand.");
                  return;
                }
                dispatch({ type: "MULLIGAN", player: me, returnHandIds: mullToss });
                setMullToss([]);
              }}
            >
              {mullToss.length > 0 ? `Swap ${mullToss.length} card${mullToss.length === 1 ? "" : "s"}` : "Keep this hand"}
            </button>
          </div>
        </div>
      )}

      {/* Over the mulligan, not instead of it — the deal has already happened
          and the host may already be advancing, so this is a curtain rather
          than a gate. Rendered out here with the other overlays so it paints
          above the board and the mulligan sheet both. */}
      {started && matchIntro && (
        <VersusIntro
          game={game}
          me={online?.myId ?? "P1"}
          names={online ? seatNames : introNames}
          onDone={() => setMatchIntro(false)}
        />
      )}

      {game.pendingFlow && game.cards[game.pendingFlow] && (() => {
        const flowCard = game.cards[game.pendingFlow!];
        // The summon's own hits, shoves and freezes play out first, on a board
        // that can be seen but not touched: the game is already waiting on the
        // pick, so a tap here must not start something else.
        if (!flowReady) return <div className="flow-hold" aria-hidden="true" />;
        return (
          <FlowChangeModal
            game={game}
            card={flowCard}
            // Only the card's OWNER resolves its Flow Change. Online, the other
            // player must not be able to pick for it — they see it waiting.
            mine={!online || flowCard.owner === online.myId}
            onPick={(mode) =>
              dispatch({ type: "FLOW_CHANGE", player: flowCard.owner, instanceId: flowCard.instanceId, mode })
            }
          />
        );
      })()}

      {detailId && game.cards[detailId] && (
        <CardView
          mode="inspect"
          game={game}
          card={autoHeld[detailId] ? { ...game.cards[detailId], autoMode: autoHeld[detailId] } : game.cards[detailId]}
          viewer={view}
          canMove={
            me !== null &&
            game.cards[detailId].owner === me &&
            game.phase === "prep" &&
            game.prep?.priority === me &&
            !game.prep.movedThisTurn &&
            legalMoves(game, me, detailId).length > 0
          }
          onMove={() => armMoveFromDetail(detailId)}
          onSetAuto={(mode) => setCardAuto(detailId, mode)}
          onClose={() => setDetailId(null)}
        />
      )}

      {/* Modal "choice" spell (Chill) — strike a foe or shield an ally. */}
      {spellChoice && (() => {
        const spell = getSpell(spellChoice);
        const cancel = () => { setSpellChoice(null); setHint("Cast cancelled."); };
        return (
          <div className="overlay spellchoice-overlay" onClick={cancel}>
            <div className="spellchoice" onClick={(e) => e.stopPropagation()} data-el={spell.element}>
              <div className="spellchoice-name">{spell.name}</div>
              <div className="spellchoice-sub">Choose how to cast</div>
              <div className="spellchoice-opts">
                <button className="spellchoice-opt atk" onClick={() => chooseSpellMode("attack")}>
                  <span className="sco-ico">⚔️</span>
                  <span className="sco-name">Strike a foe</span>
                  <span className="sco-desc">{spell.dmg} DMG{spell.status ? ` · FREEZE ${spell.status.duration}` : ""}</span>
                </button>
                <button className="spellchoice-opt def" onClick={() => chooseSpellMode("shield")}>
                  <span className="sco-ico">🛡️</span>
                  <span className="sco-name">Shield an ally</span>
                  <span className="sco-desc">+{spell.allyShield} shield</span>
                </button>
              </div>
              <button className="spellchoice-cancel" onClick={cancel}>Cancel</button>
            </div>
          </div>
        );
      })()}

      {enchantFor && (() => {
        const card = game.cards[enchantFor];
        const cancel = () => { setEnchantFor(null); setHint("Enchantment cancelled."); };
        const pick = (mode: EnchantMode, label: string) => {
          setEnchantFor(null);
          setPending(null);
          setPicks([]);
          dispatch({ type: "BATTLE_ACTION", player: card.owner, action: "special", mode });
          setHint(`Weapon enchanted — <b>${label}</b> rides the next basic attack.`);
        };
        const OPTS: [EnchantMode, string, string, string][] = [
          ["sharpen", "🗡️", "Sharpen", "+5 DMG"],
          ["burning", "🔥", "Burning", "2 DOT for 2 rounds"],
          ["freezing", "❄️", "Freezing", "−5 SP for 2 rounds"],
          ["sleeping", "😴", "Sleeping", "SLEEP 1 round"],
        ];
        return (
          <div className="overlay spellchoice-overlay" onClick={cancel}>
            <div className="spellchoice" onClick={(e) => e.stopPropagation()} data-el={getDef(card.defId).element}>
              <div className="spellchoice-name">Enchantment</div>
              <div className="spellchoice-sub">Choose one — it rides the next basic attack</div>
              <div className="spellchoice-opts ench">
                {OPTS.map(([mode, ico, name, desc]) => (
                  <button key={mode} className="spellchoice-opt atk" onClick={() => pick(mode, name)}>
                    <span className="sco-ico">{ico}</span>
                    <span className="sco-name">{name}</span>
                    <span className="sco-desc">{desc}</span>
                  </button>
                ))}
              </div>
              <button className="spellchoice-cancel" onClick={cancel}>Cancel</button>
            </div>
          </div>
        );
      })()}

      {/* 2-second spell-cast flash — art blows up big before the effect resolves. */}
      {/* The verbs, orbiting the card they belong to. Phone only: on desktop the
          action row has room and a ring over a 120px tile would be smaller than
          the buttons it replaced. Mounted here, outside .board, so it is not
          clipped by the board frame and cannot be caught by the slot's own
          stacking context. */}
      {wheelUp && (
        <ActionWheel verbs={wheelVerbs} at={wheelAt} armedKey={pending} cancel={cancelVerb} />
      )}

      {castFlash && <SpellCastFlash spellId={castFlash.spellId} ms={castFlash.ms} />}
      {delivering && <div className="input-shield" aria-hidden="true" />}
      {announce && <SummonAnnounce defId={announce.defId} mine={announce.mine} at={announce.at} />}

      {/* THE SAVE COULD NOT BE READ, and the copy that was kept of it. */}
      <SaveNotice onAccount={onlineConfigured ? () => setAccountOpen(true) : undefined} />

      {/* REJOIN. A match this device was in when the app closed, offered on
          whatever screen the player lands on — an app reopens where it starts,
          not in the Arena's online panel. Hidden while a match is running:
          taking the seat back means finishing that one first. */}
      {savedOnline && !started && (
        <div className="rejoin-prompt" role="status">
          <div className="rejoin-text">
            <b>Your online match is still open</b>
            <span>{savedMatchLabel(savedOnline)}</span>
          </div>
          <div className="rejoin-actions">
            <button className="lockin sm" onClick={rejoinOnline}>Rejoin</button>
            <button className="ghost sm" onClick={dropSavedOnline}>Leave</button>
          </div>
        </div>
      )}

      {/* ACHIEVEMENT UNLOCKED. Held while anything owns the screen — a match
          (and its result), the level-up card, a pack being opened, a builder, a
          draft — and shown when that is done, so it never lands on top of the
          moment that earned it. Tapping goes to the Achievements screen; it is
          claimed there. */}
      {/* FOIL MARKET NEWS — a sale, a returned foil, a purchase collected
          (runMarketSettle). Held during a match, like the achievement toast. */}
      {marketNotes.length > 0 && !started && (
        <div className="mkt-toast" role="status">
          <div className="mkt-toast-head">MARKET</div>
          {marketNotes.map((n, i) => <p key={i}>{n}</p>)}
          <button className="lockin" onClick={() => setMarketNotes([])}>OK</button>
        </div>
      )}
      {/* Not while a pack is being turned. The Shop reports the reveal from an
          effect, one render AFTER the save already holds the pack — so the
          quiet level-up fired in that gap and a new player read "level 6"
          over a pack still face down (tester, 2026-12-10). The level is paid
          either way; the line waits for the cards, and its timer starts then. */}
      {levelNote && !started && !packBusy && (
        <LevelToast to={levelNote.to} shards={levelNote.shards} onDone={() => setLevelNote(null)} />
      )}
      {achToastIds.length > 0 && !started && !levelUp && !levelNote && !packBusy && !builderOpen && !nav.builder
        && !(draftRun && !draftComplete(draftRun)) && !(tab === "home" && homeAchievements) && (
        <AchievementToast
          ids={achToastIds}
          onDone={() => setAchToast([])}
          onOpen={() => {
            setAchToast([]);
            // The panels drawn over every tab would sit on top of the screen.
            setProfileOpen(false); setRulesOpen(false); setGalleryOpen(false); setAccountOpen(false);
            goTab("home");
            setHomeAchievements(true);
          }}
        />
      )}

      {/* THE TABLE WENT QUIET — see the effect. Takes no input, so it never
          sits between the player and the board. */}
      {online && started && tableQuiet && game.phase !== "gameover" && (
        <div className="table-quiet" role="status">
          Lost contact with {seatsOf(game).length > 2 ? "a player" : "your opponent"} — waiting for them to rejoin…
        </div>
      )}

      {/* BATTLE CHAT — online only, and only once there is a match to talk
          about. There is nobody to talk to in a solo game, and an empty chat
          button on every screen is clutter that has to be explained. */}
      {online && started && (
        <ChatPanel
          messages={chat}
          mySeat={online.myId}
          seatNames={seatNames ?? undefined}
          onSend={sendChat}
          open={chatOpen}
          onOpenChange={(v) => { setChatOpen(v); if (v) setChatUnread(0); }}
          unread={chatUnread}
        />
      )}

      {historyOpen && (
        <MatchHistory onWatch={(replay, meta) => setWatching({ replay, meta })} onClose={() => setHistoryOpen(false)} />
      )}
      {watching && <ReplayViewer replay={watching.replay} meta={watching.meta} onClose={() => setWatching(null)} />}

      {/* Only during a match — New Match sets started=false, which hides this and
          reveals the deck picker (game.win stays set until Start Match resets it). */}
      {started && !storyNode && !tutorialRun && (
        <WinScreen
          game={game}
          // Viewer-relative: online the guest sits in P2 and was being shown
          // VICTORY for a match it had just lost.
          me={online?.myId ?? "P1"}
          // Online, the GUEST has no setup of its own — the host deals, and the
          // guest only has to ask. Gating this on `setupRef` left the guest
          // with nothing but Leave, so a rematch could only ever be started by
          // one of the two players.
          //
          // ...and NEVER AFTER AN EVENT (owner's call): Darkest Night, Brightest
          // Day, or a Void Tower boss. A rematch re-deals the two remembered
          // decks and nothing else. It drops the event's scripted opening, and
          // after a boss fight it brings back the summons without the boss, the
          // gates or a tamed ally. It still settled as the event, so an easier
          // refight could clear it, pay the boss refight, or tame an enraged
          // boss for beating its deck alone. An event is fought again from the
          // Arena, where New Match leaves it seated and Start Match deals it
          // properly. Gated on `eventRun`, the deck in the chair, which is the
          // same read that makes a result settle as the event.
          // A lesson's rematch deals the LESSON again — setupRef holds the
          // last Arena match, which is not what was just played.
          onRematch={trainingRun ? () => startLesson(trainingRun)
            : (online || setupRef.current) && !eventRun ? askRematch : undefined}
          rematch={{ mine: rematchMine, theirs: rematchTheirs, online: !!online }}
          next={nextUp ?? undefined}
          onReplay={lastMatchId && hasReplay(lastMatchId) ? () => watchMatch(lastMatchId) : undefined}
          // Online is the only mode that pays on the result screen's own terms
          // — every other one banks quietly into the shop's counter.
          earned={shardsWon}
          onNewGame={() => {
            if (online) leaveOnline(); // tear down the room before returning
            setStarted(false); // back to the deck picker
            setSel(null);
            setPending(null);
            setMullToss([]);
            // A boss just changed sides — go and look at it. Leaving a taming
            // to be discovered later in a menu would waste the one moment the
            // whole loop is built around; the Arena's deck picker is not where
            // you find out you now own a dragon.
            if (towerOpenOn) setTab("tower");
            // ...and a lesson goes back to the lesson list, ticked.
            if (trainingRun) { setTrainingRun(null); setTab("home"); setHomeTraining(true); }
          }}
          onTrain={trainLeft && !online && !twoPlayer && !trainingRun ? () => {
            setStarted(false); setSel(null); setPending(null); setMullToss([]);
            goTab("home"); setHomeTraining(true);
          } : undefined}
        />
      )}

      {storyResult && (
        <StoryResult
          node={storyResult.node}
          game={game}
          lost={storyResult.lost}
          won={storyResult.won}
          shiny={storyResult.shiny}
          captured={storyResult.captured}
          firstClear={!story.cleared.includes(storyResult.node.id)}
          boss={borderBossFor(story, storyResult.node)}
          exhausted={recruitablePool(storyResult.node).every((id) => story.collection.includes(id))}
          foils={foilIds}
          hard={isHard(story)}
          opened={storyResult.opened}
          shards={shardsWon}
          onDone={finishStoryResult}
          onTrain={trainLeft ? () => { finishStoryResult(); goTab("home"); setHomeTraining(true); } : undefined}
        />
      )}

      {storyOpen && !started && nav.view === "collection" && (
        <StoryCollection
          save={story}
          onSave={(next) => { setStory(next); saveStory(next); }}
          onClose={() => navDo({ t: "view", view: "map" })}
          element={region.element}
          onOpenBuilder={() => navDo({ t: "builder", open: true })}
          onGoToNode={(id) =>
            // A card's source can live in a region the map isn't showing; the
            // reducer owns what a jump involves.
            navDo({ t: "goToNode", nodeId: id, regionId: regionOfNode(id)?.id })
          }
        />
      )}

      {storyOpen && !started && nav.view === "regions" && (
        <StoryRegions
          save={story}
          currentId={nav.regionId}
          onPick={(id) => navDo({ t: "pickRegion", regionId: id })}
          onClose={() => navDo({ t: "view", view: "map" })}
        />
      )}

      {storyOpen && !started && nav.view === "map" && (
        <StoryMap
          region={region}
          save={story}
          onSave={(next) => { setStory(next); saveStory(next); }}
          onOpenRegions={() => navDo({ t: "view", view: "regions" })}
          onOpenCollection={() => navDo({ t: "view", view: "collection" })}
          focusNodeId={nav.focusNodeId}
          onFocusHandled={() => navDo({ t: "focusHandled" })}
          onFight={(node) => navDo({ t: "prep", node })}
          onStartHard={() => {
            const next = startHardMode(story);
            if (next === story) return;
            setStory(next); saveStory(next);
            // Back to where the campaign opens: the map just reset, and the only
            // node open anywhere is the first region's first.
            navDo({ t: "pickRegion", regionId: REGIONS[0].id });
          }}
          onResumeHard={() => {
            const next = resumeHardMode(story);
            if (next === story) return;
            setStory(next); saveStory(next);
          }}
        />
      )}

      {storyOpen && !started && nav.view !== "collection" && prepNode && (
        <StoryPrep
          region={regionOfNode(prepNode.id) ?? region}
          node={prepNode}
          save={story}
          onSave={(next) => { setStory(next); saveStory(next); }}
          squads={customDecks}
          onSquads={setCustomDecks}
          onEditDeck={() => navDo({ t: "builder", open: true })}
          onCancel={() => navDo({ t: "prep", node: null })}
          onFight={(deck, book, ally) => {
            const node = prepNode;
            // A TAMED BOSS spends one of its battles on ENTERING, win or lose —
            // the Tower's rule, which cannot be farmed by conceding — and only
            // when it was actually seated.
            const spendAlly = (seatedAlly: boolean) => {
              if (!ally || !seatedAlly) return;
              setStory((prev) => {
                const next = spendTame(prev, ally);
                if (next !== prev) saveStory(next);
                return next;
              });
            };
            // The node's own region decides the board and the Blight, not
            // whichever map happens to be on screen.
            const home = regionOfNode(node.id) ?? region;
            // HARD MODE: a Void Tower boss holds this border (`borderBossFor`),
            // and the crossing is its Void Trial — the tower's encounter and
            // board and rules, seated through the tower's own door — fought
            // with the story deck. Slay it and the border is open.
            const borderBoss = borderBossFor(story, node);
            if (borderBoss) {
              const enc = buildVoidEncounter(voidBossById(borderBoss)!);
              const bossBook = book.length
                ? book.slice(0, spellCapForBoard(enc.boardSize))
                : heroBookFor(story, enc.boardSize);
              const trial = createInitialState(newSeed(), deck, enc.deck, ["P1"], bossBook, enc.spells,
                enc.boardSize, undefined, undefined, { P2: enc.stacked.P2 },
                undefined, { P1: [...foilIds] });
              stampFoilStats(trial, ["P1"]);
              trial.aiSkill = autoRung;
              seatVoidBoss(trial, borderBoss, { scale: borderBossScale(node) });
              spendAlly(!!ally && seatTamedAlly(trial, ally));
              enterStoryFight(trial, node, getDef(borderBoss).name);
              return;
            }
            // A formation, not a deck: duplicates fill it out to the tier's
            // target so a 3-card roster still fields a full board (§10.7).
            const squad = buildFormation(story, home, node);
            const board = boardForNode(home, node);
            // A THRONE OPENS SEATED. Its Mythic is the card the node is named
            // for, and it was arriving like any other body — bottom of a
            // cheapest-first stack, affordable somewhere past round ten, often
            // never. It is placed on the board below instead, so exactly one
            // copy comes OUT of the formation here. Splice, not filter: the
            // duplicate caps put one Mythic in a formation today, and a filter
            // would quietly delete a second the day that changes.
            const seated = throneSeatedCard(node);
            const seatedAt = seated ? squad.indexOf(seated) : -1;
            if (seatedAt >= 0) squad.splice(seatedAt, 1);
            // §4: the region's Field spell runs the whole battle, both sides.
            // Matched by NAME rather than element — an element can have more
            // than one field spell, and `region.terrain` names the exact one.
            const terrain = SPELLS.find(
              (sp) => sp.kind === "field" && sp.name === home.terrain,
            )?.id;
            // The free opening placement is the campaign's FIRST fight only —
            // Sakuroot alone needing to choose her ground. Every later node,
            // and every other mode (skirmish, online, Void Tower), uses the
            // ordinary summon ramp.
            // ...and the first run's only: a Hard run arrives with a collection.
            const deploy = isFirstBattle(home, node) && !isHard(story)
              ? { P1: PLAYER_DEPLOY, P2: ENEMY_DEPLOY }
              : undefined;
            // Spells reach the campaign. Story matches passed EMPTY spellbooks
            // for both sides, so 80 spells — a whole resource, its UI, its AI
            // and the magic pool that pays for them — existed only in skirmish.
            // The hero carries what they have unlocked, trimmed to the board's
            // cap; the enemy gets its region's own book so the fight is not
            // one-sided.
            // The team's own book if it saved one, else the hero's shelf —
            // `bookForLoadout` owns that fallback and the board-cap trim.
            const heroBook = book.length ? book.slice(0, spellCapForBoard(board)) : heroBookFor(story, board);
            const foeBook = spellbookFor(squad).map((sl) => sl.defId);
            // A Throne opens on its cheapest cards so the region's climax can
            // actually act while gold is tight — see `THRONE_OPENING_STACK`.
            // Only the ENEMY seat; the player's own draw is never touched.
            const fresh = createInitialState(newSeed(), deck, squad, ["P1"], heroBook, foeBook, board,
              deploy, terrain,
              node.kind === "throne" ? { P2: THRONE_OPENING_STACK } : undefined,
              undefined, { P1: [...foilIds] });
            stampFoilStats(fresh, ["P1"]);
            // THE DIAL, IN THE CAMPAIGN. Story fights have always been played
            // against the full opponent — nothing ever set this here — while
            // Story is precisely where a new player learns the game and where
            // "learning" has to be able to notice it has been outgrown. The
            // rung is the EARNED one, never a hand-picked one: the campaign is
            // not a sandbox, it hands out cards.
            fresh.aiSkill = autoRung;
            // A story fight is decided on the board when it stalls (see STORY_ROUND_CAP).
            fresh.deadlockRounds = STORY_DEADLOCK_ROUNDS;
            fresh.roundCap = STORY_ROUND_CAP;
            // THE THRONE'S DEBT. Its Mythic stands on the board below before
            // round one, outside the economy — the same thing a Void Tower boss
            // does, and Void Tower pays the player for it. This path did not,
            // and the player won 10.2% of Thrones. See `THRONE_HEAD_START`.
            if (node.kind === "throne") fresh.headStartP1 = THRONE_HEAD_START;
            // A 7x7 is only DOMINATION if the mode is stamped on. Without this
            // line a border gate is an oversized duel on a map whose middle is
            // impassable and whose home rows are not the win condition -- the
            // same trap the balance harness hit.
            if (board === DOMINATION_7X7.boardSize) fresh.domination = newDomination(DOMINATION_7X7);
            // THE THRONE, standing when you arrive. Same door and same square
            // as a Void Tower boss: `summonCard` so auras and on-summon hooks
            // all fire, `summonedThisRound` cleared so it can act from round
            // one, and the centre of its own home row.
            //
            // It is NOT flagged `boss` — it cannot be, that flag means "fought,
            // never owned" and this Mythic is the reward for clearing the node
            // — so the hold is stamped on the body instead. Three rounds of
            // holding the row is the opening: it looms, it shoots, and you get
            // to put a board down before it walks.
            if (seated) {
              const seat = centreHomeSeat("P2", fresh.boardSize);
              if (cardAt(fresh, seat.row, seat.col)) {
                // Unreachable today — a Throne is never the campaign's first
                // battle, so nothing is pre-deployed and this square is empty.
                // Handled anyway because the alternative failure is silent and
                // total: the Mythic was spliced out of the formation above, so
                // a skipped seat would leave the region's climax in NEITHER the
                // deck nor the board. Put it back on top of the deck instead.
                fresh.players.P2.deck.unshift(seated);
              } else {
                const throned = summonCard(fresh, "P2", seated, seat as never);
                throned.summonedThisRound = false;
                throned.heldHomeRounds = THRONE_HOLD_ROUNDS;
              }
            }
            // ...and the player's tamed boss, if they brought one: their own
            // centre home slot, free, as in a Void Trial.
            spendAlly(!!ally && seatTamedAlly(fresh, ally));
            enterStoryFight(fresh, node, node.name);
          }}
        />
      )}

      {!started && !storyOpen && tab === "arena" && (
        <div className="overlay arena-wrap">
          <div className="arena">
            {arenaView === "hub" ? (
              <>
                {/* The title art carries the screen instead of a logo floating over
                    a form. The ribbon names the mode so the art can be art. On the
                    list only: on a mode screen that height belongs to the matchup. */}
                <div className="ar-hero">
                  <picture>
                    <source srcSet="/title.webp" type="image/webp" />
                    <img src="/title.jpg" alt="War Element" />
                  </picture>
                  <span className="ar-fade" aria-hidden="true" />
                  <span className="ar-ribbon">
                    <i aria-hidden="true" />
                    ARENA
                  </span>
                </div>
                {/* THE FIRST LEVEL: every way to play, and nothing asked yet. The
                    Arena used to stack four or five rows of choices above the
                    matchup — who you play, the battlefield, the mode, the AI's
                    skill — rows that came and went as you picked. Each way to play
                    has its own screen now; see arena-nav.ts. */}
                <ArenaHub
                  status={hubStatus}
                  onPick={(id) => enterArenaView(viewForEntry(id, arenaPrefs.friend))}
                  onBuild={() => setBuilderOpen(true)}
                  onRules={() => setRulesOpen(true)}
                  onHistory={() => setHistoryOpen(true)}
                />
              </>
            ) : (
              <>
                <ArenaHeader
                  title={VIEW_HEAD[arenaView as ModeView].title}
                  blurb={arenaView === "quick" && eventRun ? QUICK_EVENT_BLURB : arenaView === "quick" && onLoaner ? QUICK_LOANER_BLURB : VIEW_HEAD[arenaView as ModeView].blurb}
                  onBack={() => enterArenaView("hub")}
                />

                {/* THE LOBBY'S THREE GROUPS — the questions, the versus card
                    (with its reroll and the rest of the table), and the
                    settings + Start. On a phone all four wrappers are
                    `display: contents`, so the column is exactly the order
                    below; on a desktop window the versus card takes the left
                    and the questions, settings and Start stack on the right.
                    `solo` when there is no versus card to show (a draft before
                    its squad exists), so the right column does not sit beside
                    an empty one. */}
                <div className={`ar-lobby${arenaView === "draft" && !draftSeat ? " solo" : ""}`}>
                <div className="ar-lobby-pre">
                {/* PLAY A FRIEND is one door with two rooms behind it, and which
                    room is the first thing that screen asks — before the
                    battlefield, because a player JOINING a game chooses no
                    battlefield at all. Asked the other way round, a joiner set a
                    battlefield the join then threw away. */}
                {(arenaView === "local" || arenaView === "online") && (
                  <div className="ar-field">
                    <div className="seg">
                      <button
                        className={arenaView === "local" ? "on" : ""}
                        disabled={!!online}
                        title={online ? "Leave the room first" : undefined}
                        onClick={() => enterArenaView("local")}
                      >Same device</button>
                      <button
                        className={arenaView === "online" ? "on blue" : ""}
                        onClick={() => enterArenaView("online")}
                      >Online</button>
                    </div>
                  </div>
                )}

                {onlineMode && (
                  <div className="ar-field roles">
                    <div className="seg">
                      <button
                        className={onlineRole === "host" ? "on blue" : ""}
                        disabled={!!online}
                        onClick={() => setOnlineRole("host")}
                      >Host game</button>
                      <button
                        className={onlineRole === "guest" ? "on blue" : ""}
                        disabled={!!online}
                        onClick={() => setOnlineRole("guest")}
                      >Join game</button>
                    </div>
                  </div>
                )}

                {/* A FRIEND'S TABLE IS THEIRS TO SET, so its battlefield is asked
                    outright rather than tucked into settings — for the hot-seat pair
                    and for the host. Hidden for an online GUEST: the host deals the
                    whole state, board size included, so the guest has no say. */}
                {(twoPlayer || (onlineMode && onlineRole === "host" && !online)) && (
                  <div className="ar-field">
                    <span className="ar-flabel">BATTLEFIELD</span>
                    <div className="seg as-seg">
                      {([4, 5, 7] as const).map((sz) => (
                        <button
                          key={sz}
                          className={boardSize === sz ? "on" : ""}
                          onClick={() => pickArenaBoard(sz)}
                        >
                          <b>{BOARD_LABEL[sz].size}</b>
                          <span>{BOARD_LABEL[sz].name}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* HOW MANY SEATS. Domination only, and that is a rule rather than
                    a restriction of the picker: the other battlefields seat two
                    because they are won by taking the opponent's Home row, and a
                    square board has exactly two of those to hand out. This map is
                    won by holding Points, has four of them and four shrines in
                    rotational symmetry, and so has somewhere for everyone to come
                    in from. Hot-seat never shows it: one device, two players. */}
                {(arenaView === "domination"
                  || (onlineMode && onlineRole === "host" && !online && boardSize === DOMINATION_7X7.boardSize)) && (
                  <div className="ar-field">
                    <span className="ar-flabel">{onlineMode ? "PLAYERS" : "OPPONENTS"}</span>
                    <div className="seg">
                      {([2, 3, 4] as const).map((n) => (
                        <button
                          key={n}
                          className={seatCount === n ? "on" : ""}
                          onClick={() => setSeatCount(n)}
                        >
                          {/* vs AI you are choosing how many OPPONENTS to face, and
                              saying "4 players" for three of them is a counting
                              puzzle in the middle of a lobby. Online really is a
                              seat count, so it keeps "players". */}
                          {onlineMode
                            ? `${n} players`
                            : `${n - 1} opponent${n - 1 === 1 ? "" : "s"}`}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {(arenaView === "domination" || (onlineMode && onlineRole === "host" && !online))
                  && boardSize === DOMINATION_7X7.boardSize && seatCount > 2 && (
                  <div className="ar-modes">
                    <p className="ar-mode-note">
                      Free-for-all — every seat for itself, and everyone deploys at the
                      four shrines.{onlineMode ? "" : ` You against ${seatCount - 1} AI.`}
                    </p>
                  </div>
                )}

                {/* THE STREAK'S MATCHMAKER. The rung is the streak's to decide and
                    the seat is dealt — choosing your own fight is what Quick match
                    is for — so this NAMES what it dealt before you agree to the
                    fight, and nothing more. It used to be a button that rerolled
                    the seat (owner, 2026-10-04: no rerolls in Streak). */}
                {/* A STREAK ON THE 7x7 — picked in the settings row, beside the
                    4x4 and 5x5 — says what changes, above the fight it dealt. */}
                {arenaView === "streak" && !eventRun && boardSize === DOMINATION_7X7.boardSize && (
                  <div className="ar-modes">
                    <p className="ar-mode-note">
                      Domination: fought on the 7×7 and won on Points, for double the pay.
                      Sometimes one or two more decks from your rung share the table — every
                      opponent past the first adds half again.
                    </p>
                  </div>
                )}

                {arenaView === "streak" && (() => {
                  const streak = story.ladder?.streak ?? 0;
                  const tier = tierForStreak(streak, boardSize);
                  const owed = winsToNextRung(streak, boardSize);
                  // What the NEXT win is worth, stated before you agree to the
                  // fight. The ladder pays by rung and streak, so "wins pay 12" is
                  // the whole reason to be up here rather than farming Easy — and
                  // it is invisible unless the lobby says it. On the 7x7 it is
                  // scaled to the table dealt, by the function the settlement uses.
                  const foes = 1 + ladderExtras.length;
                  const winPay = tableWinPay(SHARDS_PER_WIN.arena
                    + recordLadderMatch({ streak, best: streak },
                        { won: true, tier, boardSize }).bonus, boardSize, foes);
                  const pays = `${foes > 1 ? `${foes} opponents · ` : ""}wins pay ${winPay}`;
                  return (
                    <div className="ar-gauntlet mm">
                      <div className="gt-start dealt">
                        <span className="gt-start-main">
                          Your {TIER_LABEL[tier]} match
                          <em className="gt-pay mm-streak">{streak}<i aria-hidden="true">&#9650;</i></em>
                        </span>
                        <span className="gt-sub">
                          {streak === 0
                            ? `A random ${TIER_LABEL[tier]} deck · ${pays}. Win ${WINS_PER_RUNG} in a row to move up a rung.`
                            : owed > 0
                              ? `${streak} in a row · ${pays} · ${owed} more to reach ${TIER_LABEL[tierForStreak(streak + owed, boardSize)]}`
                              : `${streak} in a row · ${pays} · top rung, a loss drops you to ${TIER_LABEL[tierForStreak(afterMatch(streak, false, boardSize), boardSize)]}`}
                          {(story.ladder?.best ?? 0) > streak && ` · best ${story.ladder!.best}`}
                        </span>
                      </div>
                    </div>
                  );
                })()}

                {/* THE GAUNTLET'S RUN: four seats from one rung, dealt rather than
                    chosen, and a single loss ends it. A run left standing here is
                    still standing when you come back — see `settleArena`'s
                    `gauntletSeat`. Shown for a finished run too, so the result
                    stays on screen until the next one is lined up. */}
                {arenaView === "gauntlet" && gauntletRun && (
                  <div className="ar-gauntlet">
                    <div className="gt-head">
                      <span className="ar-flabel">
                        GAUNTLET · {gauntletRun.tier === "mid" ? "EVEN" : gauntletRun.tier.toUpperCase()}
                        {boardOfRun(gauntletRun) >= DOMINATION_7X7.boardSize && " · DOMINATION"}
                      </span>
                      <span className="gt-sub">
                        {runComplete(gauntletRun)
                          ? `Run cleared — +${runRewardOf(gauntletRun)} shards banked.`
                          : gauntletRun.lost
                            ? `Beaten on seat ${gauntletRun.won + 1}. The run is over.`
                            : `Seat ${gauntletRun.won + 1} of ${gauntletRun.seats.length}${
                                // Only name the deck when the RUN put it there.
                                // `p2DeckId` is whatever is in the chair, so with a
                                // run parked behind an event this read "Seat 1 of 4
                                // · Nightshrike's brood" — the run announcing an
                                // opponent it never dealt and would never score.
                                gauntletSeat ? ` · ${tableLabel(p2DeckId, ladderExtras)}` : " · parked"}`}
                      </span>
                    </div>
                    {/* One pip per seat: what you have banked and what is left,
                        without a sentence. */}
                    <div className="gt-pips">
                      {gauntletRun.seats.map((id, i) => (
                        <i
                          key={id}
                          className={
                            i < gauntletRun.won ? "won"
                              : gauntletRun.lost && i === gauntletRun.won ? "lost"
                                : i === gauntletRun.won ? "now" : ""
                          }
                        />
                      ))}
                    </div>
                    {/* A DOMINATION RUN'S TABLES, one under each pip. Dealt with
                        the run and fixed, so there is nothing to hide: knowing
                        seat three is a table of three is part of the run. */}
                    {gauntletRun.extras && (
                      <div className="gt-tables" aria-label="Opponents at each seat">
                        {gauntletRun.seats.map((id, i) => (
                          <span key={id}>{seatFoes(gauntletRun, i) === 1 ? "1 foe" : `${seatFoes(gauntletRun, i)} foes`}</span>
                        ))}
                      </div>
                    )}
                    {!runOver(gauntletRun) && (
                      <button
                        className="ghost sm gt-quit"
                        onClick={() => {
                          const next = { ...story, gauntlet: { ...(story.gauntlet ?? {}), run: undefined } };
                          setStory(next); saveStory(next);
                        }}
                      >
                        Give up the run
                      </button>
                    )}
                  </div>
                )}

                {/* DIFFICULTY, asked outright — the one thing a gauntlet asks you,
                    because a mode that deals your opponents cannot also let you
                    choose them. Only while there is no run to play: mid-run the
                    rung is settled, and a live control that cannot change
                    anything is a lie. The button at the bottom lines it up. */}
                {arenaView === "gauntlet" && (!gauntletRun || runOver(gauntletRun)) && (
                  <>
                    <div className="ar-field">
                      <span className="ar-flabel">DIFFICULTY</span>
                      <div className="seg">
                        {tiersFor(boardSize).map((rung) => (
                          <button
                            key={rung}
                            className={runTier === rung ? "on" : ""}
                            title={`Four ${TIER_LABEL[rung]} decks · clears for ${
                              boardSize === DOMINATION_7X7.boardSize ? "at least " : ""}${runReward(rung, boardSize)} shards`}
                            onClick={() => setRunTierPick(rung)}
                          >
                            {TIER_LABEL[rung]}
                            {(story.gauntlet?.cleared ?? []).includes(rung) && (
                              <i className="rung-done" title="Cleared before" aria-hidden="true">✓</i>
                            )}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="ar-modes">
                      {boardSize === DOMINATION_7X7.boardSize ? (
                        // THE RUN'S TABLES ARE NOT DEALT YET, so the price is a
                        // floor: a run of four duels pays it, and every bigger
                        // table the deal brings adds to it (`runReward`).
                        <p className="ar-mode-note">
                          Four {TIER_LABEL[runTier]} seats on the 7×7, dealt one at a time — some put
                          two or three decks at the table at once. Clearing all four pays{" "}
                          {runReward(runTier, boardSize)} shards, and more for every bigger table
                          {(story.gauntlet?.cleared ?? []).includes(runTier) ? " — you have cleared this one before." : "."}
                        </p>
                      ) : (
                        <p className="ar-mode-note">
                          Four {TIER_LABEL[runTier]} decks, dealt one at a time. Clearing all four pays{" "}
                          {runReward(runTier, boardSize)} shards
                          {(story.gauntlet?.cleared ?? []).includes(runTier) ? " — you have cleared this one before." : "."}
                        </p>
                      )}
                    </div>
                  </>
                )}

                {/* DRAFT, before a run: what it is and what it costs, said plainly.
                    The entry is charged by the button at the bottom, in the same
                    write that creates the run, so a draft can never exist unpaid. */}
                {arenaView === "draft" && !draftRun && (
                  <div className="ar-modes">
                    <p className="ar-mode-note">
                      {/* The board's real number, not a hardcoded eighteen: Draft
                          runs on the 30-card board too. Names the shape as well,
                          because warbands-then-singles is the thing a drafter
                          wants to know before paying. */}
                      Draft {deckSizeFor(boardSize)} cards you do not own — warbands first, then{" "}
                      {SINGLE_PICKS} one at a time — then play them until {DRAFT_LOSSES} losses
                      or {DRAFT_MAX_WINS} wins.{" "}
                      Entry {DRAFT_ENTRY} shards; you have {shards}.
                    </p>
                  </div>
                )}

                {/* THE DRAFT'S RUN PANEL. A finished run stays on screen with its
                    payout until the button at the bottom starts the next one or
                    closes it — the run is a dead end otherwise, with no deck in
                    your chair and nothing to press. */}
                {arenaView === "draft" && draftRun && draftComplete(draftRun) && (
                  <div className="ar-gauntlet">
                    <div className="gt-head">
                      <span className="ar-flabel">
                        DRAFT · {draftWins(draftRun)} WIN{draftWins(draftRun) === 1 ? "" : "S"}
                      </span>
                      <span className="gt-sub">
                        {draftRunOver(draftRun)
                          ? `Run over — +${draftReward(draftRun)} shards banked.`
                          : `${DRAFT_LOSSES - draftLosses(draftRun)} ${
                              DRAFT_LOSSES - draftLosses(draftRun) === 1 ? "life" : "lives"
                            } left${
                              // Only name the deck when the RUN put it there — the
                              // same rule the gauntlet panel follows, so a draft
                              // parked behind an event cannot announce an opponent
                              // it never dealt.
                              draftSeat ? ` · ${deckLabel(p2DeckId)}` : " · parked"}`}
                      </span>
                    </div>
                    {/* One pip per life, spent left to right. Lives rather than
                        wins: the wins are in the label above, and what makes the
                        next match tense is what is left. */}
                    <div className="gt-pips">
                      {Array.from({ length: DRAFT_LOSSES }, (_, i) => (
                        <i key={i} className={i < draftLosses(draftRun) ? "lost" : "won"} />
                      ))}
                    </div>
                    {/* KEEP THE TEAM (owner, 2026-12-24). Here while the run
                        lasts and after it is over, because closing the run is
                        what throws the lineup away. */}
                    <div className="gt-acts">
                      {savedDraft(customDecks, draftRun)
                        ? <span className="gt-sub">Saved as “{savedDraft(customDecks, draftRun)!.name}”</span>
                        : (
                          <button className="ghost sm" onClick={() => setCustomDecks(saveDraft(draftRun))}>
                            Save squad
                          </button>
                        )}
                      {!draftRunOver(draftRun) && (
                        <button className="ghost sm" onClick={clearDraft}>
                          Give up the run
                        </button>
                      )}
                    </div>
                  </div>
                )}

                </div>

                <div className="ar-lobby-vs">
                {/* THE VERSUS CARD. Two decks, viewer-relative — yours blue and the
                    opponent's red, the same pairing the board uses, so the seats
                    read the same way in the lobby as they do in the match.

                    NOT BEFORE A DRAFT EXISTS: the run deals both chairs, so until a
                    squad is drafted the card could only show two decks the run will
                    not use — yours, and whatever the last fight left in the other. */}
                {!(arenaView === "draft" && !draftSeat) && (
                <div className="ar-vs">
                  <DeckSeat
                    side="mine"
                    flag={onlineMode
                      ? (onlineRole === "host" ? "YOU · HOST · P1" : "YOU · GUEST · P2")
                      : draftOwnsMySeat ? "YOU · P1 · DRAFT" : "YOU · P1"}
                    label={deckLabel(mySeatDeckId)}
                    cards={resolveDeckCards(mySeatDeckId)}
                    /* A DRAFT OWNS BOTH SEATS. The opponent's has been locked since
                       the mode was written; this one was left changeable, so the
                       lobby offered a deck sheet over a squad you are not allowed
                       to swap — and picking from it did nothing, because the effect
                       that seats the drafted deck put it straight back. A control
                       that fights an effect is worse than no control. `DeckSeat`
                       already draws an absent `onChange` as a locked panel; it was
                       only ever the Gauntlet that used it. */
                    onChange={draftOwnsMySeat
                      ? undefined
                      : () => setPickSeat(onlineMode && onlineRole === "guest" ? "p2" : "p1")}
                  />

                  <div className="ar-vsline"><span /><em>VS</em><span /></div>

                  {onlineMode && !online ? (
                    /* The room code belongs INSIDE the empty seat: the code is the
                       thing that fills it. The button that uses it is the one at
                       the bottom of the screen, where every screen's next step is. */
                    <div className="ar-seat empty">
                      <span className="ar-flag dim">
                        {onlineRole === "host" ? "GUEST · P2 · EMPTY SEAT" : "HOST · P1 · JOIN A ROOM"}
                      </span>
                      <input
                        className="ar-code"
                        placeholder={onlineRole === "host" ? "AUTO" : "CODE"}
                        value={roomCode}
                        onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
                        maxLength={12}
                      />
                      <span className="ar-codehint">
                        {onlineRole === "host"
                          ? "Leave it on AUTO, or type your own — then share it"
                          : "Enter your buddy's room code"}
                      </span>
                    </div>
                  ) : onlineMode ? (
                    /* THE PREGAME LOBBY. Everyone in the room, what they are
                       bringing, and whether they have agreed to start. The host
                       builds this list and relays it, because it is the only side
                       that learns every arrival. */
                    <div className="ar-seat empty live lobby">
                      <span className="ar-flag dim">
                        ROOM · {(lobby?.seats.length ?? 1)} of {lobby?.need ?? 2}
                      </span>
                      <span className="ar-code live">{roomCode || "—"}</span>
                      <div className="lob-list">
                        {Array.from({ length: lobby?.need ?? 2 }, (_, i) => {
                          const seat = (["P1", "P2", "P3", "P4"] as const)[i];
                          const row = lobby?.seats.find((x) => x.seat === seat);
                          const isMe = seat === (online?.myId ?? (onlineRole === "host" ? "P1" : null));
                          return (
                            <div key={seat} className={`lob-row${row ? "" : " open"}${isMe ? " me" : ""}`}>
                              <span className={`lob-seat seat-${seat.toLowerCase()}`}>
                                {SEAT_SUIT[seat].glyph} {seat}
                              </span>
                              <span className="lob-name">
                                {row ? row.name : "waiting for a player…"}
                                {row?.host && <i className="lob-tag">host</i>}
                                {isMe && <i className="lob-tag you">you</i>}
                              </span>
                              {row
                                ? <span className={`lob-ready${row.ready ? " on" : ""}`}>
                                    {row.ready ? "READY" : "picking"}
                                  </span>
                                : <span className="lob-ready open">—</span>}
                            </div>
                          );
                        })}
                      </div>
                      <span className="ar-codehint">
                        {netStatus || "Waiting for players to join…"}
                      </span>
                      <div className="lob-actions">
                        <button
                          className={iAmReady ? "ghost sm" : "lockin sm"}
                          onClick={() => { const next = !iAmReady; setIAmReady(next); announceMe(next); }}
                        >
                          {iAmReady ? "Not ready" : "I'm ready"}
                        </button>
                        {onlineRole === "host" && (
                          <button
                            className="lockin sm"
                            disabled={!lobby
                              || lobby.seats.length < lobby.need
                              || !lobby.seats.every((x) => x.ready)}
                            title={!lobby || lobby.seats.length < lobby.need
                              ? "Every seat has to be filled first"
                              : !lobby.seats.every((x) => x.ready)
                                ? "Everyone has to be ready"
                                : undefined}
                            onClick={hostStartMatch}
                          >
                            Start match
                          </button>
                        )}
                        <button className="ghost sm" onClick={leaveOnline}>Leave</button>
                      </div>
                    </div>
                  ) : arenaView === "gauntlet" && !gauntletSeat ? (
                    /* NOBODY IS IN THIS CHAIR YET. A gauntlet deals its four seats
                       when it is lined up, so before that the card showed whatever
                       deck the last fight left here — an opponent the run was never
                       going to put in front of you. */
                    <div className="ar-seat empty pending">
                      <span className="ar-flag dim">GAUNTLET · FOUR SEATS</span>
                      <span className="ar-codehint">
                        {boardSize === DOMINATION_7X7.boardSize
                          ? `Four ${TIER_LABEL[runTier]} seats and their tables are dealt when you line up the run.`
                          : `Four ${TIER_LABEL[runTier]} opponents are dealt when you line up the run.`}
                      </span>
                    </div>
                  ) : (
                    <DeckSeat
                      side="foe"
                      /* The seat says which fight this is. Without the event case
                         the flag read a flat "AI · P2" over a deck called "Darkest
                         night" — nothing on the screen said a pack was riding on
                         it. The seat stays CHANGEABLE (unlike a run's): picking
                         another deck is how you back out, and `eventRun` derives
                         from this seat, so doing so ends the event cleanly.

                         A VOID TRIAL'S SEAT IS THE BOSS. The deck in the chair is
                         only its summons, so left alone the seat wore the brood's
                         finisher ("Rotroot's brood", Zombination's face) — the one
                         card that is NOT in the deck is the whole fight. Name, face
                         and flag all come from the boss; the chips below still show
                         what it brings. */
                      flag={eventRun?.bossId ? "VOID TOWER · BOSS" : eventRun ? "EVENT · ONE TIME ONLY" : gauntletSeat ? `GAUNTLET · SEAT ${(gauntletRun?.won ?? 0) + 1}` : twoPlayer ? "P2 · SECOND PLAYER" : "AI · P2"}
                      label={eventRun?.bossId ? getDef(eventRun.bossId).name : deckLabel(p2DeckId)}
                      artOverride={eventRun?.bossId ? cardArtSrc(getDef(eventRun.bossId)) : undefined}
                      /* The DUEL, not the brood. A boss fight is pitched as two
                         elements — the tribe's and the mechanic's — and that pair
                         is what the puzzle is built on; counting the summons in the
                         chair instead described the wrong half of the fight. */
                      elements={eventRun?.bossId ? voidBossElements(eventRun.bossId) : undefined}
                      cards={resolveDeckCards(p2DeckId)}
                      /* DEALT, NOT CHOSEN — in either challenge mode. A run's seat
                         was already locked (opening the sheet is the re-roll the run
                         exists to prevent), but STREAK's was not: you could hand
                         yourself the softest deck on the rung and climb on it. The
                         point of both modes is that the opponent is picked FOR you,
                         and Quick match is where picking your own fight lives. */
                      onChange={
                        gauntletSeat || arenaGame !== "casual" ? undefined : () => setPickSeat("p2")
                      }
                    />
                  )}
                </div>
                )}

                {/* REROLL — Quick match only. A random opponent from the rung you
                    tap; "change" on the seat still picks one by hand. The rung
                    the seat is on now is lit. */}
                {arenaView === "quick" && !eventRun && (
                  <div className="ar-field ar-reroll">
                    <span className="ar-flabel">REROLL</span>
                    <div className="seg">
                      {tiersFor(boardSize).map((rung) => (
                        <button
                          key={rung}
                          className={tierOf(p2DeckId) === rung ? "on" : ""}
                          title={`Deal a random ${TIER_LABEL[rung]} opponent`}
                          onClick={() => rerollQuick(rung)}
                        >{TIER_LABEL[rung]}</button>
                      ))}
                    </div>
                  </div>
                )}

                {/* THE OTHER SEATS AT THE TABLE. Domination is the only mode that
                    deals more than two, and these are the rest of the table: below
                    the versus card rather than inside it, because the versus card
                    is a DUEL and a free-for-all is not that shape. */}
                {arenaView === "domination" && seatCount > 2 && (
                  <div className="ar-table">
                    <span className="ar-flabel">
                      {seatCount === 3 ? "THIRD SEAT" : "THE OTHER SEATS"}
                    </span>
                    <div className="ar-table-seats">
                      {(["p3", "p4"] as const).slice(0, seatCount - 2).map((seat, i) => {
                        const id = seat === "p3" ? p3DeckId : p4DeckId;
                        return (
                          <DeckSeat
                            key={seat}
                            side="foe"
                            flag={`AI · P${i + 3}`}
                            label={deckLabel(id)}
                            cards={resolveDeckCards(id)}
                            onChange={() => setPickSeat(seat)}
                          />
                        );
                      })}
                    </div>
                  </div>
                )}
                {/* ...and a SCORED Domination table's, the same row read-only:
                    the matchmaker or the run dealt these, and a picker on a dealt
                    seat is the reroll the mode exists to prevent. */}
                {(arenaView === "streak" || arenaView === "gauntlet") && ladderExtras.length > 0 && (
                  <div className="ar-table">
                    <span className="ar-flabel">ALSO AT THE TABLE · FREE-FOR-ALL</span>
                    <div className="ar-table-seats">
                      {ladderExtras.map((id, i) => (
                        <DeckSeat
                          key={id}
                          side="foe"
                          flag={`AI · P${i + 3}`}
                          label={deckLabel(id)}
                          cards={resolveDeckCards(id)}
                        />
                      ))}
                    </div>
                  </div>
                )}
                </div>

                <div className="ar-lobby-post">
                {/* THE THIRD LEVEL — the choices a match rarely needs, behind one
                    summary line: the battlefield, and how much the AI knows. AI
                    screens only; a friend's screen asks its one question outright. */}
                {!onlineMode && !twoPlayer && (
                  <ArenaSettings
                    summary={arenaSettingsSummary}
                    open={arenaSettingsOpen}
                    onToggle={() => setArenaSettingsOpen((o) => !o)}
                    // No battlefield on casual Domination: that screen IS the 7x7.
                    // Streak and Gauntlet list it here, beside the 4x4 and 5x5.
                    board={arenaView === "domination" ? null : {
                      boards: VIEW_SETUP[arenaView as ModeView].boards,
                      value: boardSize,
                      // LOCKED while a run is live. A run is dealt for a board — it
                      // stores which one and pays that board's rate — so switching
                      // underneath it would leave four 4x4 opponents waiting on a
                      // 5x5 field, and your squad the wrong size for both.
                      locked: boardLocked
                        ? "This run was dealt for this battlefield — it is yours to change again when the run ends."
                        : eventRun ? "This encounter is fought on this battlefield." : undefined,
                      onPick: pickArenaBoard,
                    }}
                    // HOW MUCH THE AI KNOWS. Only against an AI, and only picked in
                    // a Quick match or Domination — a scored mode is played at the
                    // level you have earned, so there it is shown and not offered.
                    skill={pinApplies ? {
                      // AUTO FIRST, and it is the default. The dial moves itself
                      // off your results, so the AI tracks you from learning to
                      // steady to sharp without anyone opening this. The three
                      // levels beside it PIN it — the escape hatch for a player
                      // showing someone the game, or one who wants the hardest AI
                      // every time.
                      options: [
                        { id: "auto", label: "Auto" },
                        ...AI_SKILLS.map((k) => ({ id: k, label: SKILL_PROFILES[k].name })),
                      ],
                      value: skillAuto ? "auto" : aiSkill,
                      // The blurb is the point, not decoration: a handicap whose
                      // shape the player cannot see is one they cannot decide to
                      // give up. On Auto it names the level it has put you on.
                      note: (
                        <>
                          {skillAuto && <b>{SKILL_PROFILES[aiSkill].name} — adjusting as you play. </b>}
                          {SKILL_PROFILES[aiSkill].blurb}
                        </>
                      ),
                      onPick: (id) => {
                        if (id === "auto") {
                          setSkillAuto(true); clearAiSkill(); setAiSkill(loadAiSkill(everCleared(story).length > 0));
                        } else {
                          const k = id as AiSkill;
                          setSkillAuto(false); setAiSkill(k); saveAiSkill(k);
                        }
                      },
                    } : null}
                    // ...AND IT STILL SAYS WHICH AI YOU ARE ABOUT TO FIGHT when the
                    // picking is refused. A scored mode takes the level away as a
                    // CHOICE, not as information.
                    skillNote={pinApplies ? undefined : (
                      <>
                        <b>{SKILL_PROFILES[matchSkill].name}.</b>{" "}
                        {eventRun
                          ? "A designed encounter sets its own difficulty."
                          : "Scored modes are played at the level you have earned, not one you pick."}
                      </>
                    )}
                  />
                )}

                {/* THE NEXT STEP, always here and always the whole of it — see
                    `arenaPrimary`. Null on an online lobby, whose actions live on
                    the lobby itself. */}
                {arenaPrimary && (
                  <div className="ar-foot">
                    <button
                      className={`lockin ar-start${arenaPrimary.gold ? " gauntlet" : ""}`}
                      disabled={!!arenaPrimary.disabled}
                      onClick={arenaPrimary.onClick}
                    >
                      {arenaPrimary.label}
                    </button>
                    {arenaPrimary.start && onLoaner && (
                      /* Said at the button, because it is a condition of the
                         fight you are agreeing to, not a footnote. */
                      <div className="ar-warn">
                        Loaner squad · this match pays nothing. Build your own squad of {deckSizeFor(boardSize)} to earn shards.
                      </div>
                    )}
                    {arenaPrimary.start && startGate.warn && !onLoaner && (
                      /* Quick match lets a half-built squad fight — that is what a
                         sandbox is for — but the engine never enforces deck size,
                         so "why did I run out of cards" had no answer anywhere on
                         the screen. */
                      <div className="ar-warn">{startGate.warn} · fine here, not in Streak or Gauntlet.</div>
                    )}
                    {onlineMode && !onlineConfigured && (
                      <div className="net-status warn">
                        Online needs VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY — see README.
                      </div>
                    )}
                  </div>
                )}
                </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* OUTSIDE `.overlay`, deliberately. `.overlay` is a stacking context at
          --z-overlay (300), so the sheet's own --z-modal (500) is scoped inside
          it and loses to the bottom nav at 350 — "Build a new deck" was painted
          under the nav and unclickable. A fragment creates no stacking context,
          so out here the 500 competes at the top level and wins. */}
      {!started && !storyOpen && tab === "arena" && pickSeat && (
            <DeckPickerSheet
              title={
                pickSeat === "p3" ? "Third squad"
                : pickSeat === "p4" ? "Fourth squad"
                : pickSeat === "p1"
                  ? (onlineMode || !twoPlayer ? "Your squad" : "Player 1 squad")
                  : (onlineMode ? "Your squad" : twoPlayer ? "Player 2 squad" : "Opponent squad")
              }
              boardSize={boardSize}
              // YOUR seat, or the other human's in hot-seat — one device, one
              // collection, so both are yours. An AI seat still fields the
              // premades: they are the opposition, and that never changed.
              mine={pickSeat === "p1" || (twoPlayer && pickSeat === "p2")}
              premades={modePremades}
              customs={modeCustoms}
              loaners={loanerOpen && pickSeat === "p1" ? modePremades : undefined}
              unfieldable={unfieldableSquads}
              value={pickSeat === "p1" ? p1DeckId
                : pickSeat === "p2" ? p2DeckId
                : pickSeat === "p3" ? p3DeckId : p4DeckId}
              onPick={(id) => {
                if (pickSeat === "p1") setP1DeckId(id);
                else if (pickSeat === "p3") setP3DeckId(id);
                else if (pickSeat === "p4") setP4DeckId(id);
                else setP2DeckId(id);
              }}
              onClose={() => setPickSeat(null)}
              onBuild={() => setBuilderOpen(true)}
            />
      )}

      {/* Campaign team builder: the same screen as the sandbox, with the pool
          cut to what you own and the ceiling set by the campaign. */}
      {/* ── the four destinations ─────────────────────────────────────────── */}
      {/* Home WAS the collection, and that call was right about the thing it
          was reacting to: the landing card it replaced was a title and two
          shortcuts, a menu pretending to be a destination. `HomeScreen` is not
          that card back again — every line on it is live state and every tile
          carries a number that changed since you last looked. The collection
          keeps its place, one tap down, which is where the redesign puts it:
          building and browsing are things you do BETWEEN fights and neither
          earns a permanent tab against four. */}
      {/* Not behind a new player's title screen: that covers all of it, and Home
          fetched a 589 KB region map nobody could see, ahead of the title. */}
      {!started && !showFirstRun && !storyOpen && tab === "home" && !homeCollection && !homeAchievements && !homeTraining && (
        <HomeScreen
          save={story}
          regionId={nav.regionId}
          onProfile={() => setProfileOpen(true)}
          onStory={(rid) => {
            setTab("story");
            // A row that names a region has to open THAT map — `open` alone
            // leaves `regionId` untouched, so a Blight card about PYRO landed
            // you on whatever map you last read.
            if (rid && rid !== nav.regionId) navDo({ t: "pickRegion", regionId: rid });
            navDo({ t: "open" });
          }}
          // Home's run card — "Fight", shown only while a gauntlet is live —
          // opens the GAUNTLET screen, not just the Arena. It used to set
          // vs-AI and nothing else, so arriving from Casual or Streak left the
          // run parked and its panel hidden behind a different mode.
          onArena={() => { enterArenaView("gauntlet"); setTab("arena"); }}
          // Seats the event and drops you in the Arena on its board, ready to
          // start. Not auto-started: the event is fought with YOUR deck and the
          // Arena is where you pick it, so walking in without that step would be
          // fighting a 30-card DUSK build with whatever was last selected.
          onEvent={seatEventFight}
          onTraining={() => setHomeTraining(true)}
          onShop={(t) => { setShopTab(t); setTab("shop"); }}
          // HOME OPENS THE ARENA'S BUILDER (owner, 2026-12-16: "the squad
          // builder in the home tab and the squad builder in the arena are
          // different — the home tab limits you to the story cap"). The
          // campaign builder (`nav.builder`) caps a squad at the region's
          // travelling limit, which is right on Story's screens and wrong at
          // the front door. Same collection, same library either way.
          onBuilder={() => setBuilderOpen(true)}
          onCollection={() => setHomeCollection(true)}
          onGallery={() => setGalleryOpen(true)}
          // The first-run guide's last step. Same jump the Collection's
          // "where does it drop?" link makes — focus the node, then open the
          // map on it — because landing on the region and leaving the player
          // to find L1 is the exact hand-off this guide exists to close.
          onFightFirst={() => {
            navDo({ t: "goToNode", nodeId: FIRST_NODE, regionId: regionOfNode(FIRST_NODE)?.id });
            navDo({ t: "open" });
          }}
          onAccount={() => setAccountOpen(true)}
          onRules={() => setRulesOpen(true)}
          onAchievements={() => setHomeAchievements(true)}
          onClaimDaily={claimToday}
          onClaimGoal={claimGoalNow}
          accountEmail={accountEmail}
        />
      )}

      {!started && !storyOpen && tab === "home" && homeTraining && (
        <TrainingGround
          save={story}
          onStart={startLesson}
          onBasics={(id) => startTutorial(id, "training")}
          onClose={() => setHomeTraining(false)}
        />
      )}

      {!started && !storyOpen && tab === "home" && homeAchievements && (
        <Achievements
          save={story}
          onClaim={claimAch}
          onClaimAll={claimAllAch}
          onClose={() => setHomeAchievements(false)}
        />
      )}

      {!started && !storyOpen && tab === "home" && homeCollection && (
        <StoryCollection
          save={story}
          onSave={(next) => { setStory(next); saveStory(next); }}
          onClose={() => setHomeCollection(false)}
          closeLabel="Back to Home"
          // Without this the per-card "where does it drop?" jump silently
          // vanishes (the prop is optional), which is the one thing the
          // Collection tile's MISSING count promises.
          onGoToNode={(nodeId) => {
            setHomeCollection(false);
            setTab("story");
            navDo({ t: "goToNode", nodeId, regionId: regionOfNode(nodeId)?.id });
            navDo({ t: "open" });
          }}
          // Home's door, so Home's builder (uncapped; see `onBuilder`).
          onOpenBuilder={() => setBuilderOpen(true)}
        />
      )}

      {/* THE PROFILE. Rendered outside the `tab === "home"` gate so it survives
          a tab change behind it, the same shape the other overlays use. Totals
          come from here rather than from inside the panel because App already
          owns them and two sources would disagree about "how many cards exist". */}
      {profileOpen && (
        <ProfilePanel
          save={story}
          totalCards={PLACED_CARDS.length}
          totalNodes={ALL_NODES.length}
          onName={(name) => patchHero({ name })}
          onAvatar={(avatar) => patchHero({ avatar })}
          onClose={() => setProfileOpen(false)}
        />
      )}

      {!started && !storyOpen && tab === "tower" && (
        // Inside an `.overlay` like every other destination — the pre-match
        // battle chrome hides by class but its GRID does not, so a bare child
        // here lands in the 194px log column. Home hit the same wall and the
        // overlay is how it climbed out.
        <div className="overlay arena-wrap vt-overlay">
          <VoidTower
          save={story}
          onFight={seatEventFight}
          openOnMount={towerOpenOn}
          onOpenConsumed={() => setTowerOpenOn(null)}
          lockNote={unlockNote(story, "tower")}
        />
        </div>
      )}

      {!started && !storyOpen && tab === "shop" && (
        <div className="overlay">
          <div className="modal picker shop-modal">
            {/* Keyed, because `openTab` seeds `useState` and only runs on
                MOUNT. Tapping the already-active Shop icon changes the prop
                without unmounting Shop, so the reset below never happened. */}
            <Shop key={shopTab} save={story} openTab={shopTab}
              onBusy={setPackBusy}
              onSquads={setCustomDecks}
              onMarketSettle={runMarketSettle}
              onSignIn={() => setAccountOpen(true)}
              onSave={(next) => { setStory(next); saveStory(next); }} />
          </div>
        </div>
      )}

      {/* LEVEL UP. Derived from the save rather than fired by an event, because
          `playerLevel` has no event to fire — whatever moved the collection
          (a pack, a boss, a story clear) moved the level as a side effect, and
          this notices on the next render. One card for the whole span; both
          buttons pay, because `claimLevelUp` is what closes it either way.

          HELD WHILE A PACK IS STILL OPENING. A five-card pack is the commonest
          way to cross a level, and the save is written the moment it is applied
          — so without this the level-up landed ON TOP of the tear, over cards
          the player had not turned over yet, and stole the reveal it was
          celebrating. It waits for the pack to finish and then says its piece.
          Nothing is lost by waiting: the levels are owed on the save, not held
          in this component. */}
      {showLevelUp && levelUp && !quietLevel && (
        <LevelUpModal
          reward={levelUp}
          onClose={claimLevel}
        />
      )}

      {/* THE PICK SCREEN. Mounted only while a run is still choosing cards, so
          the moment the eighteenth lands it falls away and the run is a deck in
          your chair like any other. It owns nothing: every pick comes back here
          and is written to the save immediately, because a draft interrupted by
          a closed tab should resume on the pick it was on. */}
      {draftRun && !draftComplete(draftRun) && (
        <DraftScreen
          run={draftRun}
          onPickGroup={(label) => {
            setStory((prev) => {
              if (!prev.draft) return prev;
              const next = { ...prev, draft: pickGroup(prev.draft, label) };
              saveStory(next);
              return next;
            });
          }}
          onPickCard={(id) => {
            setStory((prev) => {
              if (!prev.draft) return prev;
              const next = { ...prev, draft: pickCard(prev.draft, id) };
              saveStory(next);
              return next;
            });
          }}
          onPickSpell={(id) => {
            setStory((prev) => {
              if (!prev.draft) return prev;
              const next = { ...prev, draft: pickSpell(prev.draft, id) };
              saveStory(next);
              return next;
            });
          }}
          onExit={() => {
            // Abandoning DISCARDS the run — the entry was already paid, and a
            // draft you can walk out of and back into at will is a way to shop
            // for an opening hand rather than a run.
            setStory((prev) => {
              const next = { ...prev, draft: undefined };
              saveStory(next);
              return next;
            });
            setArenaGame("casual");
            // ...and on the Arena's list, not a Draft screen with no draft on it.
            markArenaView("hub");
          }}
        />
      )}

      <DeckBuilder
        open={nav.builder}
        onClose={() => navDo({ t: "builder", open: false })}
        // Not a no-op any more: the campaign and the Arena share one library, so
        // a squad saved in here has to reach the shelf on the prep screen this
        // opened on top of.
        onChange={setCustomDecks}
        draft={draftedTeam}
        boardSize={builderBoard}
        foilStats={myFoilStats}
        story={{
          owned: storyBuilderOwned,
          unseen: storyUnseen,
          // Through `prev`, like the level-up claim: two quick taps read the save the
          // first one wrote.
          onSeen: (id) => setStory((prev) => {
            const next = markSeen(prev, id);
            if (next === prev) return prev;
            saveStory(next);
            return next;
          }),
          cap: builderCap,
          forNode: prepNode?.name,
          element: region.element,
          spellPool: heroSpellShelf(story),
          foils: foilIds,
          // The squad itself went to the shared library. What belongs in the
          // SAVE is what you are HOLDING and which squad it came from — the
          // campaign's pointer, not a second copy of the library. `loadouts` is
          // read-only legacy from here on: `absorbLegacy` migrates it on boot
          // and nothing writes it again.
          onSaved: (cards, squadId) => {
            const next = { ...story, deck: cards, lastTeamId: squadId ?? story.lastTeamId };
            setStory(next);
            saveStory(next);
          },
          onDeleted: (id) => {
            if (story.lastTeamId !== id) return;
            const next = { ...story, lastTeamId: undefined };
            setStory(next);
            saveStory(next);
          },
        }}
      />

      <DeckBuilder
        boardSize={boardSize}
        open={builderOpen}
        // The squad builder off the main menu is the same tool over the same
        // collection as the campaign one above, so it shines the same cards.
        // It has no `story` prop — it is not building a campaign team — and the
        // foil set used to ride on that prop, which is the whole reason a foil
        // went plain here.
        foils={foilIds}
        // ...AND THE SAME POOL (owner, 2026-10-22). This entrance used to offer
        // every card in the game, which is what made it a second builder rather
        // than the same one: a squad built here could hold cards the player had
        // never earned, and nothing said so until the start button refused it.
        // What you build with is what you can battle with.
        owned={story.collection}
        draft={draftedTeam}
        foilStats={myFoilStats}
        incomingCode={linkedDeck}
        onIncomingConsumed={() => setLinkedDeck(null)}
        onClose={() => { setBuilderOpen(false); setLinkedDeck(null); }}
        onChange={(decks) => {
          setCustomDecks(decks);
          // If a side's custom deck was deleted, fall back to the first premade
          // (premades live in code, so they always stay valid).
          const stillValid = new Set([...PREMADE_DECKS.map((d) => d.id), ...decks.map((d) => d.id)]);
          // Fall back within the CURRENT battlefield, not to a 4x4 build while
          // the player is set up for 5x5.
          if (!stillValid.has(p1DeckId)) setP1DeckId(modePremades[0].id);
          if (!stillValid.has(p2DeckId)) setP2DeckId(modePremades[0].id);
        }}
      />
      {rulesOpen && <RulesBook onClose={() => setRulesOpen(false)} />}
      {galleryOpen && <CardGallery onClose={() => setGalleryOpen(false)} />}
      {accountOpen && (
        <AccountPanel
          onClose={() => setAccountOpen(false)}
          // A restore rewrites localStorage under an app that read it at boot,
          // so nothing on screen would change without this. A full reload is
          // the honest way to re-read EVERY save file at once — the campaign,
          // the squads, the deck library and the auto defaults are loaded by
          // four different modules, and re-seeding them by hand would be four
          // chances to miss one and leave the player looking at a mixture.
          onRestored={() => window.location.reload()}
        />
      )}

      {/* Hidden during a match: a bottom bar over a 5x5 board eats the row the
          player needs most, and there is nowhere to navigate to mid-fight. */}
      {!started && !builderOpen && !rulesOpen && !galleryOpen && (
        <BottomNav
          tab={storyOpen ? "story" : tab}
          // The essence dot points at the Crafter, which waits for the first
          // story win (unlocks.ts) — a duplicate in the first pack refunds
          // essence before it.
          spendable={unlocked(story, "shopExtras") ? Object.values(story.hero?.essence ?? {}).reduce((a, b) => a + b, 0) : 0}
          attention={navAttention(story)}
          locked={{ tower: unlockNote(story, "tower") }}
          // Tapping Arena while already in it returns to the list. Here and
          // not in `goTab`, which the back button also calls to restore a tab —
          // that must land on the screen it left, not reset it.
          // Moving to another tab also puts away an achievement toast: it was
          // following the player from screen to screen for its whole 12 s
          // (tester, 2026-12-12). The Home tile keeps the count.
          onTab={(t) => {
            if (t !== shownTab) setAchToast([]);
            if (t === "arena" && shownTab === "arena") markArenaView("hub");
            goTab(t);
          }}
        />
      )}

      {/* THE WALKTHROUGH, over whatever shell is up. Mounted here rather than
          inside Home because that is the point of the rewrite: the step that
          says "open your free pack" now points at the pack, which is on another
          tab, and a guide that only exists on Home cannot do that.
          Suppressed during a match and behind the full-screen surfaces for the
          same reason the nav is — there is nothing to walk you through mid-fight,
          and a spotlight over a board covers the board. */}
      {showFirstRun && (
        <FirstRun onPlay={() => startTutorial("basics", "first")}
          onSkip={() => { markTaught(TUT_SKIP); track("tutorial_skip", "start"); }} />
      )}
      {!started && !showFirstRun && !packBusy && !levelUp && !builderOpen && !rulesOpen && !galleryOpen && guideStep && (
        <GuideOverlay
          anchor={guideOnTab ? guideStep.anchor : null}
          title={guideStep.title}
          body={guideStep.body}
          cta={guideStep.cta}
          onCta={runGuideStep}
          ctaOffTargetOnly
          stepIndex={onboardingPips(guideStep)!.index}
          stepCount={onboardingPips(guideStep)!.count}
        />
      )}
      {rotateGated && <RotateGate />}
    </MatchLayout>
  );
}
