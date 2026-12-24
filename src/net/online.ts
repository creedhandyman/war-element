// Minimal online PvP over Supabase Realtime "broadcast" — no DB, no auth.
//
// The engine is a pure reducer with a fully-serializable `game` state, so
// "online" is just: whoever produced a new state broadcasts it on a room-code
// channel, and the other client replaces its state. The host (P1) also owns
// advancing the non-interactive phase steps. See App.tsx for the sync loop.
//
// A client whose app closed mid-match can take its seat back: App keeps a save
// of the newest state and its clock (`net/resume.ts`), hands it to `joinRoom`,
// and the `sync` handshake below catches it up with whoever stayed.
//
// Requires two env vars (Vite): VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY.
// Get them from any free Supabase project → Settings → API. No tables needed.

import { createClient, type RealtimeChannel } from "@supabase/supabase-js";
import type { GameState, PlayerId } from "../engine";

const URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const ANON = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

// Defined in net-config.ts so a caller can ask whether online play EXISTS
// without dragging the 204 KB SDK into the first-load bundle; re-exported here
// because this is where callers already look for it.
export { onlineConfigured } from "./net-config";
const configured = Boolean(URL && ANON);

const supabase = configured ? createClient(URL!, ANON!) : null;

export type Role = "host" | "guest";

/** One line of the PREGAME LOBBY, as the host sees it and everyone renders it.
 *
 *  The roster is host-authoritative for the same reason the seating is: only the
 *  host learns every arrival, so only the host can say who is in the room. A
 *  guest never builds this, it only receives it. */
export interface LobbySeat {
  seat: PlayerId;
  /** The deck this player currently has selected. */
  name: string;
  ready: boolean;
  host?: boolean;
}

/** Table dressing that rides along with the state.
 *
 *  The deck NAMES, which the engine does not carry and cannot be derived: a
 *  GameState holds card ids, and two players running the same eighteen cards
 *  under different names are indistinguishable inside it. The versus screen
 *  needs them on BOTH clients, and only the host ever learns both (its own from
 *  its picker, the guest's from the join), so the host relays them. */
export interface StateMeta {
  names?: Partial<Record<PlayerId, string>>;
  /** Which cards each SEAT holds in foil. Relayed for the same reason the names
   *  are: a foil lives in a player's collection, not in the GameState, so the
   *  other client has no way to know a card on the board is shiny. Without this
   *  every online board looked plain on both sides — you could not see your own
   *  foils in the one mode where somebody else is watching. */
  foils?: Partial<Record<PlayerId, string[]>>;
  /** This state is a freshly dealt match, not a step within one. Set on a
   *  rematch so the guest knows to clear its rematch flags and replay the
   *  versus screen, rather than having to infer a new match from the shape of
   *  a state it did not ask for. */
  fresh?: boolean;
}

/** Where a client picks a match back up after its app closed — see
 *  `net/resume.ts`. The newest state it held, the Lamport clock that state came
 *  under, and the table dressing that rode along with it. The clock is not
 *  garnish: a client that came back without it would take any stale heartbeat
 *  as news and rewind itself. */
export interface ResumePoint {
  state: GameState;
  clock: number;
  meta?: StateMeta;
  /** Which SEND this state came from, unique per tick of any client's clock. Two
   *  boards under one clock are told apart by it. Absent on a state from an older
   *  build, and in a save one wrote. */
  id?: string;
}

/** One line of BATTLE CHAT.
 *
 *  Deliberately NOT part of GameState, and this is the whole design. A lockstep
 *  game desyncs when two clients disagree about the state, so the dangerous way
 *  to build chat is to put messages in it: every line would advance the Lamport
 *  clock, re-enter the state machine, and ride along in every heartbeat and
 *  every replay. Chat gets its own broadcast event instead. A message cannot
 *  affect the match, and a dropped message costs a line of banter rather than
 *  the game. */
export interface ChatMsg {
  /** Sender-generated, so a duplicated delivery can be recognised and dropped. */
  id: string;
  seat: PlayerId;
  /** The sender's display name, if it has one. */
  name?: string;
  text: string;
  /** The sender's wall clock. For display order only — it is not authoritative
   *  and is never compared across clients for anything that matters. */
  at: number;
}

/** Longest single message. Short on purpose: this is table talk during a turn,
 *  not a text box, and a cap is also the cheapest defence against one player
 *  pushing everyone else's log off the screen. */
export const CHAT_MAX = 160;

const CHAT_SEATS: PlayerId[] = ["P1", "P2", "P3", "P4"];

/** Strip a wire message down to something safe to render, or null.
 *
 *  Everything arriving here is another player's typing, so it is treated as
 *  data and never as markup: React escapes it on render, and this pass fixes
 *  the shape. It runs on RECEIPT rather than only on send, because the sender's
 *  cap is a courtesy and the receiver's is the rule — the peer is a browser
 *  somebody else controls, and the channel is joinable by anyone with the code.
 *
 *  Control characters and newlines collapse to spaces: one message is one line,
 *  and a pasted thousand line breaks is a way to blank the log. */
export function sanitizeChat(payload: unknown): ChatMsg | null {
  if (!payload || typeof payload !== "object") return null;
  const p = payload as Partial<ChatMsg>;
  if (typeof p.seat !== "string" || !CHAT_SEATS.includes(p.seat)) return null;
  const clean = (v: unknown, cap: number) =>
    typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, cap) : "";
  const text = clean(p.text, CHAT_MAX);
  if (!text) return null;
  const name = clean(p.name, 24);
  return {
    id: typeof p.id === "string" && p.id ? p.id.slice(0, 48) : `${p.seat}-${p.at ?? 0}-${text.length}`,
    seat: p.seat,
    name: name || undefined,
    text,
    at: typeof p.at === "number" && Number.isFinite(p.at) ? p.at : 0,
  };
}

export interface Room {
  /** Broadcast a freshly-produced game state to the other client. Stamps it
   *  with the next clock tick — see `resend`. */
  sendState: (state: GameState, meta?: StateMeta) => void;
  /** The reliability heartbeat; a no-op before the first state. Sends the NEWEST
   *  state this client holds — sent or received — unchanged and with its original
   *  clock, to anyone who may be missing it. When everyone is known to hold it
   *  already, sends only the clock (see THE LIGHT BEAT in `joinRoom`).
   *
   *  It used to repeat only this client's own last SEND, which goes stale the
   *  moment the other side moves: a player who came back on an older save would
   *  hear the host repeat a state it already had, forever. The newest state is
   *  news to exactly the clients that missed it, and the clock makes it a no-op
   *  for everyone else. */
  resend: () => void;
  /** The newest state this client holds and the clock it came under — what a
   *  save needs to rejoin from (`net/resume.ts`). Null before the first state. */
  snapshot: () => ResumePoint | null;
  /** Milliseconds since anything last arrived from the room. Every client in a
   *  live match heartbeats, so a long silence is a player who has dropped. */
  quietFor: () => number;
  /** Guest → host: announce arrival with the guest's resolved deck (card ids),
   *  hand-picked spellbook (spell ids; empty = auto-from-elements), the deck's
   *  display name and the card ids it holds in FOIL — the host is the only side
   *  that can see both collections, so it is the only side that can relay them
   *  back.
   *
   *  Sent on arrival AND again whenever this player changes deck or readiness
   *  in the lobby: the host keys on `clientId`, so a re-send UPDATES that seat
   *  rather than taking another one.
   *
   *  `foilStats`: the foils this player has REROLLED (data/foils.ts), card id
   *  -> stat. Optional on the wire, so a client too old to send it simply
   *  plays its foils at their default stat. */
  sendJoin: (
    clientId: string, cards: string[], spells?: string[], name?: string, foils?: string[],
    ready?: boolean, foilStats?: Record<string, string>,
  ) => void;
  /** Host → the room: the whole lobby, every time it changes. */
  sendLobby: (seats: LobbySeat[], need: number) => void;
  /** Host → the room: "the client with this id is sitting in this seat".
   *
   *  A two-seat room never needed this — the guest WAS P2 and could assume it.
   *  With up to four, only the host knows the arrival order, so it has to say.
   *  Broadcast rather than addressed because the channel has no addressing;
   *  each guest picks out its own id and ignores the rest.
   *
   *  `have`/`need` ride along so a waiting guest can show "3 of 4 seated"
   *  without the host inventing a second message for it. */
  sendSeat: (clientId: string, seat: PlayerId, have: number, need: number) => void;
  /** "I want to run it back." Both sides must ask before the host re-deals —
   *  a one-tap rematch would yank the other player off a result screen they
   *  are still reading. */
  sendRematch: () => void;
  /** Say something to the room. Fire-and-forget: chat has no acknowledgement,
   *  no retry and no heartbeat, because a line that arrives late is worse than
   *  one that never arrives. */
  sendChat: (msg: ChatMsg) => void;
  /** Leave + tear down the channel. */
  close: () => void;
}

/** Heard from within this long counts as still at the table. Four heartbeats. */
const PEER_FRESH_MS = 10_000;
/** The least time between two unasked-for copies of the board, and how long a
 *  new state is given to arrive before a peer that lacks it is sent another. */
const REPEAT_MS = 1_500;
/** Heartbeats that carry the whole board to a player nobody has heard from,
 *  before easing off to one in EASED_EVERY. Thirty seconds, then every ten. */
const FULL_BEATS = 12;
const EASED_EVERY = 4;

/** A meta fit to REPEAT. `fresh` is an EVENT, not a property of the state — it
 *  means "a new match was just dealt" — so a heartbeat or a catch-up that
 *  re-announced it would be a lie the second time. */
function durable(meta?: StateMeta): StateMeta | undefined {
  if (!meta) return undefined;
  const { fresh: _fresh, ...rest } = meta;
  return rest;
}

/**
 * Join (or create) a room channel keyed by `code`. Both players call this with
 * the SAME code; the host also handles `onJoin`. `broadcast.self:false` means we
 * never receive our own messages, so there's no echo loop.
 *
 * `resume` is a match this client is taking back up after its app closed. The
 * client starts from that state and clock instead of from nothing, and on
 * subscribing puts its copy back on the wire and asks the room for anything
 * newer — see the `sync` handler below.
 */
export function joinRoom(
  code: string,
  role: Role,
  handlers: {
    onState: (state: GameState, meta?: StateMeta) => void;
    onJoin?: (
      clientId: string, cards: string[], spells?: string[], name?: string, foils?: string[],
      ready?: boolean, foilStats?: Record<string, string>,
    ) => void; // host only
    onLobby?: (seats: LobbySeat[], need: number) => void; // guests
    onSeat?: (clientId: string, seat: PlayerId, have: number, need: number) => void; // guests
    onRematch?: () => void;
    /** Everyone, both roles: the channel is a room, not a pair of pipes. */
    onChat?: (msg: ChatMsg) => void;
    onSubscribed?: () => void;
  },
  resume?: ResumePoint,
): Room {
  if (!supabase) throw new Error("Online is not configured (missing Supabase env vars).");
  const channel: RealtimeChannel = supabase.channel(`we-room-${code}`, {
    config: { broadcast: { self: false } },
  });

  /** LAMPORT CLOCK — what makes it safe for BOTH sides to heartbeat.
   *
   *  Before this, the newest state was identified by "whoever currently owns the
   *  turn", and that rule had a hole at every hand-off: the player who has just
   *  acted no longer owns the turn, so it stopped re-broadcasting at the exact
   *  moment its copy was the only one in existence. If that single message
   *  dropped, the game deadlocked forever — observed live at the mulligan, where
   *  the guest always acts last (`needsInput` returns P1 first), so the guest
   *  held the only both-mulliganed state and neither side would re-send it.
   *
   *  Naively letting both sides heartbeat swaps a deadlock for a rewind: a stale
   *  copy would overwrite a newer one. A clock fixes that — a state is accepted
   *  only when it is STRICTLY newer than the newest one seen, so a resend of
   *  something already applied is a cheap no-op and a stale copy is ignored.
   *
   *  Ticks are per-send, not per-resend: a heartbeat carries the same clock it
   *  was first sent with, so it can never look newer than it is. */
  let clock = resume?.clock ?? 0;
  /** The newest state this client holds, SENT OR RECEIVED, with the clock it
   *  came under. What the heartbeat repeats, what a `sync` is answered with, and
   *  what a save writes down. */
  let newest: ResumePoint | null = resume
    ? { state: resume.state, clock: resume.clock, meta: durable(resume.meta), id: resume.id }
    : null;
  /** THE LIGHT BEAT — what a heartbeat costs when nobody is missing anything.
   *
   *  Both sides used to repeat the whole board every 2.5 seconds for as long as
   *  the match lasted, about 66 KB a time, almost always to a player who already
   *  had it. Now a client says which clock it holds, and the board is repeated
   *  only to somebody who is behind or has not said.
   *
   *  It travels as a `state` message with clock 0 and no state in it, and that is
   *  for the OLDER CLIENT: a build from before this reads clock 0 as "not newer",
   *  drops it, and counts it as contact, which is all a heartbeat between two
   *  matching boards ever did. An event of its own would have gone unheard there
   *  and put "the table went quiet" on that player's screen. An older client's own
   *  heartbeats are whole states with no `from`, and those carry its clock, so
   *  this side knows when one of those is behind too.
   *
   *  `from` is this client's name on the wire for one visit to the room. */
  const me = Math.random().toString(36).slice(2, 10);
  const peers = new Map<string, { clock: number; at: number }>();
  /** Where every older client is filed: they cannot be told apart. */
  const UNNAMED = "";
  /** When `newest` last changed, when the board was last repeated, and how many
   *  heartbeats have gone by since `newest` changed. */
  let newestAt = 0, repeatedAt = 0, beats = 0, saidBehindAt = 0, saidSplitAt = 0;
  let sends = 0;
  const hear = (from: unknown, theirs: number) => {
    heard = Date.now();
    peers.set(typeof from === "string" ? from : UNNAMED, { clock: theirs, at: heard });
  };
  const hold = (point: ResumePoint) => {
    newest = point;
    clock = point.clock;
    newestAt = Date.now();
    beats = 0;
  };
  /** THE TABLE HAS SPLIT: two different boards under one clock. Each side reads
   *  the other's as a repeat of its own, so neither would ever take the other's
   *  and the match would stop with both players waiting. It takes two clients
   *  acting on the same parent state — a player back from a closed app who moves
   *  before the room has answered, or an older build's out-of-turn Auto.
   *
   *  The HOST's board stands: it deals, it steps the battle, and every split has
   *  the host on one side of it or the other. It says so with a new tick, which
   *  an older client understands too. A guest only makes sure the host hears. */
  const split = () => {
    if (!newest) return;
    if (role === "host") { stamp(newest.state, newest.meta); return; }
    if (Date.now() - saidSplitAt < REPEAT_MS) return;
    saidSplitAt = Date.now();
    beat();
  };
  /** Are these two different sends? Only when both say which one they are. */
  const differs = (id: unknown) =>
    typeof id === "string" && newest?.id !== undefined && id !== newest.id;
  /** Does the next heartbeat have to carry the board? */
  const someoneNeedsIt = (point: ResumePoint): boolean => {
    const now = Date.now();
    const here = [...peers.values()].filter((p) => now - p.at < PEER_FRESH_MS);
    if (here.some((p) => p.clock < point.clock)) return true;
    // Every client at the table is a human seat. Older clients share one entry,
    // so two of them count as one here and the board keeps going out.
    const others = (point.state.humans?.length ?? 2) - 1;
    if (here.length >= others) return false;
    // Somebody has not been heard from: gone, or never got a first state and so
    // has nothing to say. One who comes back asks for the board (`sync`).
    return beats <= FULL_BEATS || beats % EASED_EVERY === 0;
  };
  /** When anything last arrived from the room — the liveness read. Starts at the
   *  join, so a room nobody answers goes quiet from then rather than from 1970. */
  let heard = Date.now();

  channel.on("broadcast", { event: "state" }, ({ payload }) => {
    const light = !payload.state;
    const theirs = light
      ? (typeof payload.at === "number" ? payload.at : 0)
      : typeof payload.clock === "number" ? payload.clock : clock + 1;
    // Heard even when it is a repeat: a heartbeat of a state this client already
    // holds is still the other side saying it is there.
    hear(payload.from, theirs);
    if (theirs < clock) {
      // THEY ARE BEHIND. Answered here as well as on the heartbeat, because the
      // heartbeat stops at game over: a winning move lost on the way used to
      // leave the loser on a live board for good.
      const now = Date.now();
      if (newest && now - newestAt >= REPEAT_MS && now - repeatedAt >= REPEAT_MS) repeat(newest);
      return;
    }
    if (theirs === clock && differs(payload.id)) { split(); return; }
    if (light) {
      // THIS CLIENT IS BEHIND and was only told so. Saying which clock it holds
      // is what gets it the board, first state included.
      if (theirs > clock && Date.now() - saidBehindAt >= REPEAT_MS) {
        saidBehindAt = Date.now();
        beat();
      }
      return;
    }
    // STRICTLY newer, for both roles. The first cut let an EQUAL clock through
    // on the guest (it only skipped ties on the host, meaning to give the host
    // the win in a genuine race) — but every heartbeat is a resend carrying its
    // ORIGINAL clock, so on the guest each one re-delivered a state it had
    // already applied, every 2.5s. Same state, so mostly invisible, except that
    // one-shot side effects keyed off arrival — the rematch's `fresh` flag —
    // fired again on every beat.
    //
    // Two different boards CAN share a clock, and those were settled above.
    if (theirs <= clock) return;
    const state = payload.state as GameState;
    let meta = payload.meta as StateMeta | undefined;
    // A NEW DEAL IS KNOWN BY SIGHT as well as by its flag. `fresh` goes out once,
    // so a rematch whose one message was lost arrived on a heartbeat as an
    // ordinary step: no versus screen, and "I want a rematch" still standing for
    // the match after it. Nothing but a deal follows a finished match.
    if (newest?.state.phase === "gameover" && state.phase !== "gameover") meta = { ...meta, fresh: true };
    hold({
      state,
      clock: theirs,
      meta: durable(meta),
      id: typeof payload.id === "string" ? payload.id : undefined,
    });
    // Got it: the sender's next heartbeat need not carry it again. Only to a
    // client that can read that; an older one learns nothing from it.
    if (typeof payload.from === "string") beat();
    handlers.onState(state, meta);
  });
  if (role === "host") {
    channel.on("broadcast", { event: "join" }, ({ payload }) => {
      // A deck arrives as a LIST of cards. Anything else would be read as a deck
      // id and stop the deal, with the host's room already marked as started.
      if (!Array.isArray(payload.cards)) {
        console.warn("Online: ignored a join that carried no deck list.");
        return;
      }
      handlers.onJoin?.(
        payload.clientId as string,
        payload.cards as string[],
        payload.spells as string[] | undefined,
        payload.name as string | undefined,
        payload.foils as string[] | undefined,
        payload.ready as boolean | undefined,
        payload.foilStats as Record<string, string> | undefined,
      );
    });
  }
  if (role === "guest") {
    channel.on("broadcast", { event: "lobby" }, ({ payload }) =>
      handlers.onLobby?.(payload.seats as LobbySeat[], payload.need as number),
    );
    channel.on("broadcast", { event: "seat" }, ({ payload }) =>
      handlers.onSeat?.(
        payload.clientId as string,
        payload.seat as PlayerId,
        payload.have as number,
        payload.need as number,
      ),
    );
  }
  channel.on("broadcast", { event: "rematch" }, () => {
    heard = Date.now();
    // An ask is repeated until it is answered (App), so the last one can land
    // after the new deal. It was about the match that just ended.
    if (newest && newest.state.phase !== "gameover") return;
    handlers.onRematch?.();
  });
  channel.on("broadcast", { event: "chat" }, ({ payload }) => {
    heard = Date.now();
    const msg = sanitizeChat(payload);
    if (msg) handlers.onChat?.(msg);
  });

  const push = (state: GameState, at: number, meta?: StateMeta, id?: string) =>
    void channel.send({ type: "broadcast", event: "state", payload: { state, clock: at, meta, from: me, id } });
  /** The board again, unchanged, for somebody who missed it. */
  const repeat = (point: ResumePoint) => {
    repeatedAt = Date.now();
    push(point.state, point.clock, point.meta, point.id);
  };
  const beat = () =>
    void channel.send({ type: "broadcast", event: "state", payload: { clock: 0, at: clock, from: me, id: newest?.id } });
  /** Tick the clock and send. Every state that is NEWS goes out through here. */
  const stamp = (state: GameState, meta?: StateMeta) => {
    const id = `${me}.${++sends}`;
    hold({ state, clock: clock + 1, meta: durable(meta), id });
    push(state, clock, meta, id);
  };

  // THE REJOIN HANDSHAKE. A client that subscribes WITH a match in hand — back
  // after its app closed, or after its socket dropped — puts its copy back on the
  // wire and asks the room for the newest state, saying which clock it holds.
  //
  // A client that is AHEAD of the asker repeats its newest state under the clock
  // it already has: strictly newer to the asker, so it is taken. It used to go out
  // under a fresh tick, which put an OLD board one ahead of the table — and a move
  // made while that answer was on its way carried the very same tick.
  //
  // At the SAME clock the send ids decide. The same send means nothing was missed,
  // and a beat says so. A different one means the asker came back on a board the
  // table never saw, and a fresh tick is the only thing it will take.
  //
  // An asker that names no send is an older build, or back on a save one wrote.
  // It is answered the old way, under a fresh tick.
  //
  // A client that IS behind the asker stays quiet. The asker holds the newer copy
  // (its last move never made it out) and has already sent it, and an answer
  // would spend the very tick that copy needs: if the ask landed first, the copy
  // would then arrive "not newer" and the two boards would split for good.
  // Quiet is right in either order — the copy lands, or its next heartbeat does,
  // and is simply taken.
  //
  // Answered with the meta minus `fresh`: a catch-up is not a new deal.
  channel.on("broadcast", { event: "sync" }, ({ payload }) => {
    const theirs = typeof payload?.clock === "number" ? payload.clock : 0;
    hear(payload?.from, theirs);
    if (!newest || theirs > clock) return;
    if (typeof payload?.id !== "string" || newest.id === undefined) stamp(newest.state, newest.meta);
    else if (theirs < clock) repeat(newest);
    else if (differs(payload.id)) stamp(newest.state, newest.meta);
    else beat();
  });
  channel.subscribe((status) => {
    if (status !== "SUBSCRIBED") return;
    handlers.onSubscribed?.();
    // No match in hand (a player walking into a lobby) means nothing to resume
    // and nobody to wake.
    if (newest) {
      push(newest.state, newest.clock, newest.meta, newest.id);
      void channel.send({ type: "broadcast", event: "sync", payload: { clock: newest.clock, from: me, id: newest.id } });
    }
  });

  return {
    // `fresh` goes out once, with the send itself, and is dropped from what gets
    // repeated — see `durable`.
    sendState: (state, meta) => stamp(state, meta),
    resend: () => {
      if (!newest) return;
      beats++;
      if (someoneNeedsIt(newest)) repeat(newest);
      else beat();
    },
    snapshot: () => (newest ? { ...newest } : null),
    quietFor: () => Date.now() - heard,
    sendJoin: (clientId, cards, spells, name, foils, ready, foilStats) =>
      void channel.send({
        type: "broadcast", event: "join",
        payload: { clientId, cards, spells, name, foils, ready, foilStats },
      }),
    sendLobby: (seats, need) =>
      void channel.send({ type: "broadcast", event: "lobby", payload: { seats, need } }),
    sendSeat: (clientId, seat, have, need) =>
      void channel.send({
        type: "broadcast", event: "seat", payload: { clientId, seat, have, need },
      }),
    sendRematch: () => void channel.send({ type: "broadcast", event: "rematch", payload: {} }),
    // Sanitised on the way OUT as well, so a sender cannot put on the wire
    // something its own client would refuse to render.
    sendChat: (msg) => {
      const safe = sanitizeChat(msg);
      if (safe) void channel.send({ type: "broadcast", event: "chat", payload: safe });
    },
    close: () => void supabase.removeChannel(channel),
  };
}
