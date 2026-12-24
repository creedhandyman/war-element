// ONLINE MATCHES OVER A BAD NETWORK, played out with the real engine.
//
// `online-rejoin.test.ts` pins single orderings by hand. This file plays whole
// matches between two and four clients over a simulated Realtime channel that
// loses, repeats and reorders messages, closes a player's app and lets them
// back in, and seats a build from before the light heartbeat beside a new one.
// Whatever the network does, two things must hold: the match goes on, and every
// client ends up looking at the same board.
//
// Time is virtual (vitest's fake timers), and every random choice comes from a
// seeded generator, so a failure names the seed that replays it.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ResumePoint, Room, StateMeta } from "../../net/online";
import { CORES } from "../../data/cards";
import { DOMINATION_7X7, newDomination } from "../../data/domination";
import { autoAllowedNow, withAuto } from "../../ui/auto-hold";
import { aiPrepIntent, chooseBattleAction } from "../ai";
import { advance, applyIntent, needsInput } from "../phases";
import { createInitialState } from "../state";
import type { GameState, PlayerId } from "../types";

// ── the network ──────────────────────────────────────────────────────────────
type Wire = { type: string; event: string; payload: Record<string, unknown> };
type Listener = { event: string; cb: (m: { payload: Record<string, unknown> }) => void };

const net = vi.hoisted(() => {
  class Channel {
    listeners: Listener[] = [];
    alive = true;
    constructor(public name: string, public hub: Hub) { hub.last = this; }
    on(_k: string, f: { event: string }, cb: Listener["cb"]) { this.listeners.push({ event: f.event, cb }); return this; }
    subscribe(cb: (s: string) => void) {
      setTimeout(() => { if (this.alive) { this.hub.channels.add(this); cb("SUBSCRIBED"); } }, 1);
      return this;
    }
    send(msg: Wire) { this.hub.deliver(this, msg); return Promise.resolve("ok"); }
  }
  class Hub {
    channels = new Set<Channel>();
    last!: Channel;
    log: { from: Channel; msg: Wire }[] = [];
    /** What happens to one delivery: how long each copy takes. [] = lost. */
    route: (from: Channel, to: Channel, msg: Wire) => number[] = () => [50];
    deliver(from: Channel, msg: Wire) {
      this.log.push({ from, msg });
      const text = JSON.stringify(msg.payload);
      for (const to of this.channels) {
        if (to === from || to.name !== from.name) continue;
        for (const ms of this.route(from, to, msg))
          setTimeout(() => {
            if (!to.alive) return;
            for (const l of to.listeners) if (l.event === msg.event) l.cb({ payload: JSON.parse(text) });
          }, ms);
      }
    }
    leave(ch: Channel) { ch.alive = false; this.channels.delete(ch); }
  }
  return { hub: new Hub(), Channel };
});
type Channel = InstanceType<typeof net.Channel>;

vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    channel: (name: string) => new net.Channel(name, net.hub),
    removeChannel: (ch: Channel) => { net.hub.leave(ch); return Promise.resolve("ok"); },
  }),
}));

type JoinRoom = typeof import("../../net/online").joinRoom;
let joinRoom: JoinRoom;
beforeAll(async () => {
  vi.stubEnv("VITE_SUPABASE_URL", "http://realtime.test");
  vi.stubEnv("VITE_SUPABASE_ANON_KEY", "anon");
  ({ joinRoom } = await import("../../net/online"));
});
beforeEach(() => { vi.useFakeTimers(); net.hub.route = () => [50]; net.hub.channels.clear(); net.hub.log = []; });
afterEach(() => { vi.useRealTimers(); });

/** THE BUILD FROM BEFORE THE LIGHT HEARTBEAT (9377f21c), boiled down to its
 *  rules: whole boards only, no name on the wire, strictly newer or ignored,
 *  and a `sync` answered under a fresh tick. */
const oldJoinRoom = ((code: string, _role: string, handlers: { onState: (s: GameState, m?: StateMeta) => void }, resume?: ResumePoint) => {
  const ch = new net.Channel(`we-room-${code}`, net.hub);
  let clock = resume?.clock ?? 0;
  let newest: ResumePoint | null = resume ? { ...resume } : null;
  const push = (p: ResumePoint) =>
    void ch.send({ type: "broadcast", event: "state", payload: { state: p.state, clock: p.clock, meta: p.meta } });
  const stamp = (state: GameState, meta?: StateMeta) => { newest = { state, clock: ++clock, meta }; push(newest); };
  ch.on("broadcast", { event: "state" }, ({ payload }) => {
    const theirs = typeof payload.clock === "number" ? payload.clock : clock + 1;
    if (theirs <= clock) return;
    clock = theirs;
    newest = { state: payload.state as GameState, clock, meta: payload.meta as StateMeta };
    handlers.onState(newest.state, newest.meta);
  });
  ch.on("broadcast", { event: "sync" }, ({ payload }) => {
    if (newest && ((payload?.clock as number) ?? 0) <= clock) stamp(newest.state, newest.meta);
  });
  ch.subscribe(() => {
    if (!newest) return;
    push(newest);
    void ch.send({ type: "broadcast", event: "sync", payload: { clock: newest.clock } });
  });
  return {
    sendState: stamp, resend: () => { if (newest) push(newest); },
    snapshot: () => (newest ? { ...newest } : null), quietFor: () => 0,
    close: () => net.hub.leave(ch),
  } as unknown as Room;
}) as unknown as JoinRoom;

/** Seeded randomness for the network and the players (mulberry32). */
const rng = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** One player: the parts of App.tsx that touch the room, and an AI's judgement
 *  standing in for the person. */
class Player {
  room!: Room;
  chan!: Channel;
  game: GameState | null = null;
  timers: ReturnType<typeof setTimeout>[] = [];
  beat?: ReturnType<typeof setInterval>;
  think = 300;
  auto: "manual" | "basic" | null = null;
  constructor(readonly code: string, readonly seat: PlayerId, readonly join: JoinRoom) { this.enter(); }
  get host() { return this.seat === "P1"; }
  enter(point?: ResumePoint) {
    this.game = point?.state ?? this.game;
    this.room = this.join(this.code, this.host ? "host" : "guest", { onState: (s) => this.show(s) }, point);
    this.chan = net.hub.last;
    this.beat = setInterval(() => { if (this.game && this.game.phase !== "gameover") this.room.resend(); }, 2500);
    if (point) this.show(point.state);
  }
  /** The app closes; what it saved is what `net/resume.ts` would have. */
  close(): ResumePoint | null {
    const point = this.room.snapshot();
    this.timers.forEach(clearTimeout); this.timers = [];
    clearInterval(this.beat);
    this.room.close();
    return point && (JSON.parse(JSON.stringify(point)) as ResumePoint);
  }
  show(s: GameState) {
    this.game = s;
    this.timers.forEach(clearTimeout); this.timers = [];
    if (this.auto && autoAllowedNow(s, { role: this.host ? "host" : "guest", myId: this.seat })) {
      const mode = this.auto; this.auto = null;
      const next = withAuto(s, this.seat, mode);
      if (next !== s) return this.play(next);
    }
    const actor = needsInput(s);
    if (actor === this.seat) this.timers.push(setTimeout(() => this.play(this.move(s)), this.think));
    else if (actor === null && this.host && s.phase !== "gameover")
      this.timers.push(setTimeout(() => this.play(advance(s)), 260));
  }
  play(next: GameState) { this.room.sendState(next); this.show(next); }
  tapAuto(mode: "manual" | "basic") { this.auto = mode; if (this.game) this.show(this.game); }
  move(s: GameState): GameState {
    if (s.phase === "mulligan") return applyIntent(s, { type: "MULLIGAN", player: this.seat, returnHandIds: [] });
    if (s.phase === "prep") return applyIntent(s, aiPrepIntent(s, this.seat));
    const c = chooseBattleAction(s, s.battle!.awaitingInput!);
    return applyIntent(s, { type: "BATTLE_ACTION", player: this.seat, action: c.action, targetIds: c.targetId ? [c.targetId] : undefined });
  }
}

const SEATS: PlayerId[] = ["P1", "P2", "P3", "P4"];
let rooms = 0;
function table(n: number, seed: number, old: PlayerId[] = []): Player[] {
  const code = `SIM${++rooms}`;
  const seats = SEATS.slice(0, n);
  const ps = seats.map((s) => new Player(code, s, old.includes(s) ? oldJoinRoom : joinRoom));
  const deck = (i: number) => CORES[(seed + i * 3) % CORES.length].cards;
  const g = createInitialState(seed, deck(0), deck(1), seats, undefined, undefined, n > 2 ? 7 : 4,
    undefined, undefined, undefined, seats.slice(2).map((id, i) => ({ id, deck: deck(i + 2) })));
  if (n > 2) g.domination = newDomination(DOMINATION_7X7);
  vi.advanceTimersByTime(5);
  ps[0].play(g);
  return ps;
}
const board = (p: Player) => JSON.stringify(p.room.snapshot()?.state);
const clockOf = (p: Player) => p.room.snapshot()?.clock ?? 0;
/** Everyone holds the same board. */
const agreed = (ps: Player[]) => ps.every((p) => board(p) === board(ps[0]));
/** A quiet, perfect network and time for the heartbeats: does the table heal? */
function settle(ps: Player[], ms = 12_000) {
  net.hub.route = () => [40];
  vi.advanceTimersByTime(ms);
  // Moves keep coming, so compare a table that has stopped to think.
  for (const p of ps) { p.timers.forEach(clearTimeout); p.timers = []; p.show = (s) => { p.game = s; }; }
  vi.advanceTimersByTime(15_000);
}
const alive = (ps: Player[], from: number) =>
  ps[0].game!.phase === "gameover" || clockOf(ps[0]) > from;

describe("a returning player who acts at once", () => {
  // The table answers a returning player's `sync`. That answer used to be the
  // OLD board under a NEW tick, so a move made while it was in flight carried
  // the very same tick, and each side took the other's board for a repeat.
  it("does not split the table in two", () => {
    for (const seat of [0, 1]) {
      const ps = table(2, 11);
      vi.advanceTimersByTime(6_000);
      // Close the player whose move it is, everyone level.
      const at = () => (needsInput(ps[seat].game!) === ps[seat].seat || (seat === 0 && needsInput(ps[0].game!) === null));
      for (let i = 0; i < 400 && !(at() && agreed(ps)); i++) vi.advanceTimersByTime(20);
      expect(at() && agreed(ps)).toBe(true);
      const point = ps[seat].close()!;
      vi.advanceTimersByTime(4_000);
      ps[seat].think = 20; // the move goes out before the answer (50 ms) lands
      ps[seat].enter(point);
      vi.advanceTimersByTime(45);
      if (seat === 0) { ps[0].timers.forEach(clearTimeout); ps[0].timers = []; ps[0].play(needsInput(ps[0].game!) === "P1" ? ps[0].move(ps[0].game!) : advance(ps[0].game!)); }
      ps[seat].think = 300;
      const from = Math.max(clockOf(ps[0]), clockOf(ps[1]));
      vi.advanceTimersByTime(20_000);
      expect(alive(ps, from + 5), `seat ${seat}: the match goes on`).toBe(true);
      settle(ps);
      expect(agreed(ps), `seat ${seat}`).toBe(true);
      ps.forEach((p) => p.close());
    }
  });

  it("a split between two new clients is noticed and healed, whoever caused it", () => {
    const ps = table(2, 4);
    vi.advanceTimersByTime(5_000);
    // Nobody moves from here: what is on the wire is only what is sent below.
    for (const p of ps) { p.timers.forEach(clearTimeout); p.timers = []; p.show = (s) => { p.game = s; }; }
    vi.advanceTimersByTime(4_000);
    // The same tick, two different boards: both sides moved from one parent.
    const base = ps[0].room.snapshot()!.state;
    const a = structuredClone(base), b = structuredClone(base);
    a.log.push("host's version"); b.log.push("guest's version");
    ps[0].room.sendState(a); ps[1].room.sendState(b);
    ps[0].game = a; ps[1].game = b;
    vi.advanceTimersByTime(8_000);
    expect(agreed(ps)).toBe(true);
    // The host's copy is the one that stands: it deals and it steps the battle.
    expect(board(ps[1])).toBe(JSON.stringify(a));
    expect(ps[1].game!.log.at(-1)).toBe("host's version");
    ps.forEach((p) => p.close());
  });
});

describe("Auto, tapped while somebody else is acting", () => {
  it("waits for a moment that is this player's to use", () => {
    const g = createInitialState(3, "leaf_pyro", "bore_dusk", ["P1", "P2"]);
    expect(needsInput(g)).toBe("P1");
    expect(autoAllowedNow(g, null)).toBe(true); // offline: always
    expect(autoAllowedNow(g, { role: "host", myId: "P1" })).toBe(true);
    expect(autoAllowedNow(g, { role: "guest", myId: "P2" })).toBe(false);
    // Nobody's input: the host is the one stepping, so only the host may write.
    const step = { ...g, phase: "draw" } as GameState;
    expect(needsInput(step)).toBeNull();
    expect(autoAllowedNow(step, { role: "host", myId: "P1" })).toBe(true);
    expect(autoAllowedNow(step, { role: "guest", myId: "P2" })).toBe(false);
  });
});

describe("a rematch over a bad network", () => {
  const over = (tag: string) => ({ phase: "gameover", tag, humans: ["P1", "P2"] }) as unknown as GameState;
  const deal = (tag: string) => ({ phase: "mulligan", tag, humans: ["P1", "P2"] }) as unknown as GameState;
  function pair() {
    const code = `RE${++rooms}`;
    const seen: (StateMeta | undefined)[] = [];
    let asks = 0;
    const host = joinRoom(code, "host", { onState: () => {}, onRematch: () => { asks++; } });
    const guest = joinRoom(code, "guest", { onState: (_s, m) => { seen.push(m); } });
    vi.advanceTimersByTime(5);
    return { host, guest, seen, asks: () => asks };
  }

  it("a new deal that was lost still arrives AS a new deal", () => {
    const { host, guest, seen } = pair();
    host.sendState(over("first"));
    vi.advanceTimersByTime(100);
    net.hub.route = () => []; // the deal itself is lost...
    host.sendState(deal("second"), { fresh: true });
    net.hub.route = () => [50];
    vi.advanceTimersByTime(3_000);
    host.resend(); // ...and the heartbeat brings the board
    guest.resend();
    vi.advanceTimersByTime(3_000);
    host.resend();
    vi.advanceTimersByTime(100);
    expect((guest.snapshot()?.state as unknown as { tag: string }).tag).toBe("second");
    expect(seen.at(-1)?.fresh).toBe(true);
    host.close(); guest.close();
  });

  it("an ask that lands after the new deal does not count towards the next one", () => {
    const { host, guest, asks } = pair();
    host.sendState(over("first"));
    vi.advanceTimersByTime(100);
    guest.sendRematch();
    vi.advanceTimersByTime(100);
    expect(asks()).toBe(1);
    guest.sendRematch(); // asked again, because nothing had come back yet
    host.sendState(deal("second"), { fresh: true });
    vi.advanceTimersByTime(100);
    expect(asks()).toBe(1);
    host.close(); guest.close();
  });
});

describe("whole matches over a bad network", () => {
  /** Play for a while under `mess`, then let the network recover. */
  function run(n: number, seed: number, opts: { old?: PlayerId[]; reopen?: boolean; auto?: boolean; ms?: number }) {
    const r = rng(seed * 7919 + n);
    const ps = table(n, seed, opts.old);
    // One in eight lost, one in eight doubled, and a spread wide enough that
    // two moves in a row often land in the wrong order.
    net.hub.route = () => {
      const lag = () => 20 + Math.floor(r() * r() * 1500);
      const x = r();
      return x < 0.125 ? [] : x < 0.25 ? [lag(), lag()] : [lag()];
    };
    const until = opts.ms ?? 90_000;
    for (let t = 0; t < until; t += 1_000) {
      vi.advanceTimersByTime(1_000);
      for (const p of ps) p.think = 20 + Math.floor(r() * 800);
      if (opts.auto && r() < 0.3) ps[Math.floor(r() * n)].tapAuto(r() < 0.5 ? "basic" : "manual");
      if (opts.reopen && r() < 0.06) {
        const p = ps[Math.floor(r() * n)];
        const point = p.close();
        vi.advanceTimersByTime(Math.floor(r() * 8_000));
        if (point) { p.think = 10; p.enter(point); }
      }
    }
    // It must not have been STUCK: with the network well again it moves on.
    net.hub.route = () => [40];
    vi.advanceTimersByTime(12_000);
    const from = clockOf(ps[0]);
    vi.advanceTimersByTime(20_000);
    const going = alive(ps, from);
    settle(ps);
    const same = agreed(ps);
    ps.forEach((p) => p.close());
    return { going, same, round: ps[0].game!.round };
  }
  const seeds = (k: number) => Array.from({ length: k }, (_, i) => i + 1);
  const failures = (k: number, n: number, opts: Parameters<typeof run>[2]) =>
    seeds(k).map((s) => ({ s, ...run(n, s, opts) })).filter((x) => !x.going || !x.same);

  it("two players", () => { expect(failures(6, 2, {})).toEqual([]); }, 60_000);
  it("two players, one closing the app and coming back", () => { expect(failures(8, 2, { reopen: true })).toEqual([]); }, 60_000);
  it("two players, tapping Auto whenever they like", () => { expect(failures(6, 2, { auto: true })).toEqual([]); }, 60_000);
  it("an old client hosting a new one, and the other way round", () => {
    expect(failures(4, 2, { old: ["P1"] })).toEqual([]);
    expect(failures(4, 2, { old: ["P2"] })).toEqual([]);
  }, 60_000);
  it("four players, with people dropping out and one on the old build", () => {
    expect(failures(2, 4, { reopen: true, auto: true, ms: 60_000 })).toEqual([]);
    expect(failures(1, 4, { old: ["P3"], ms: 60_000 })).toEqual([]);
  }, 90_000);
});
