/** Story Mode — the post-battle card.
 *
 *  On a WIN it has to answer two questions fast: what did I get, and why that
 *  much — hence the capture count is stated outright, since capture is what
 *  earns the rolls. On a LOSS it used to drop you straight back to the map with
 *  nothing at all, which told you neither what beat you nor how close it was.
 *
 *  Both endings now carry the match report. Story Mode is where a deck gets
 *  tested against a known formation, so the numbers are worth more here than
 *  anywhere else — it collapses by default so the recruit stays the headline.
 */
import { useState } from "react";
import type { GameState } from "../engine";
import { getDef } from "../data/cards";
import { isGate, type StoryNode } from "../data/story";
import { MatchReport, hasMatchReport } from "./MatchReport";
import { TrainingNudge } from "./TrainingGround";
import { Celebration } from "./Celebration";

export function StoryResult(props: {
  node: StoryNode;
  game: GameState;
  won: string[];
  captured: number;
  firstClear: boolean;
  /** True when the whole roster was already owned — "unlucky" would be a lie. */
  exhausted: boolean;
  /** The node beat you. Nothing is recruited and nothing is cleared. */
  lost?: boolean;
  /** Cards that came out SHINY this clear — including ones you already owned,
   *  which is the only way a finished node pays anything now. Those are not in
   *  `won`, so without this the rarest outcome in the game would land in the
   *  save with the screen saying "nothing joined this time". */
  shiny?: string[];
  /** Card ids held in foil. A recruit can arrive shiny — `applyClear` rolls it
   *  the same way a pack does — and this screen was the one place that could
   *  hand you your first foil without ever saying so. */
  foils?: ReadonlySet<string>;
  /** Hard mode: a foil roll on a card you own is 1 in 20 (`foilChanceFor`).
   *  No longer printed here; kept so callers need not change. */
  hard?: boolean;
  /** Shards this win paid. Shown inside the match report. */
  shards?: number;
  /** HARD MODE: the Void Tower boss that held this border, when one did. */
  boss?: string | null;
  /** A loss's way to the Training Ground; absent when there is no lesson left
   *  to win, or this was not a loss. */
  onTrain?: () => void;
  /** The region this win opened. Done takes you to its map, so the button says
   *  where it is going rather than "back". */
  opened?: string;
  onDone: () => void;
}) {
  const { node, game, won, captured, firstClear, lost } = props;
  const bossName = props.boss ? getDef(props.boss).name : null;
  const rolls = Math.max(1, captured);
  const [showReport, setShowReport] = useState(false);
  // A JSX element is always truthy, so ask the data — not the element — whether
  // there is a report, or the toggle appears above an empty panel.
  const hasReport = hasMatchReport(game);

  return (
    <div className="overlay on-top">
      <Celebration kind={lost ? "lose" : "win"} />
      <div className={`modal story-result ${showReport ? "wide" : ""}`}>
        <h1 className={lost ? "sr-lost" : "sr-won"}>
          {lost ? `${bossName ?? node.name} held` : isGate(node) ? "Border crossed" : `${node.name} cleared`}
        </h1>

        {lost ? (
          <p>
            They kept the field on round {game.round}. Nothing is lost but the time — the
            node is unchanged and you can walk back in whenever you like.
          </p>
        ) : isGate(node) ? (
          <p>
            {bossName ? <><b>{bossName}</b> is slain.</> : "The patrol is broken."}{" "}
            <b>{(node.opens ?? []).join(" and ").toUpperCase()}</b> is
            open, and this gate stays open behind you.
          </p>
        ) : (
          <p>
            {/* Every roll is a foil roll as well (`withFoils` in story.ts), and
                this line is where the player learns what the capture bought. */}
            {/* A stalled fight is decided on the board (STORY_ROUND_CAP / deadlock),
                so "won by elimination" would be a lie for it. */}
            {/* PLAIN WORDS, the match's own: a square of their home row TAKEN,
                a CHANCE at a card. It read "You padlocked 2 slots — 2 recruit
                rolls, each also a 1-in-100 foil roll": three terms to decode at
                the moment of winning. A foil that lands says so on its own line
                below, so the foil odds are not repeated here. */}
            {(game.win?.by === "deadlock" || game.win?.by === "timeout") && (
              <>The fight stalled, and was decided on the board on round {game.round}. </>
            )}
            {captured > 0
              ? <>You took <b>{captured}</b> {captured === 1 ? "square" : "squares"} of their home row: {rolls} {rolls === 1 ? "chance" : "chances"} to recruit a card.</>
              : game.win?.by === "deadlock" || game.win?.by === "timeout"
                ? <>No squares taken, so one chance to recruit a card.</>
                : <>Every enemy knocked out. One chance to recruit a card.</>}
          </p>
        )}

        {/* Shown above the recruit list and independently of it: a foil of a
            card you already owned is not a recruit, and it is the reason a
            finished node is still worth running. */}
        {!lost && (props.shiny?.length ?? 0) > 0 && (
          <p className="sr-shiny">
            <i className="foil-tag inline" aria-hidden="true">✦</i>
            {props.shiny!.length === 1 ? "Foil " : "Foils "}
            <b>{props.shiny!.map((id) => getDef(id).name).join(", ")}</b>
          </p>
        )}

        {lost || isGate(node) ? null : won.length > 0 ? (
          <>
            <div className="sr-label">Recruited</div>
            <ul className="sr-list">
              {won.map((id, i) => {
                const d = getDef(id);
                return (
                  <li key={id} className={props.foils?.has(id) ? "sr-foil" : undefined} style={{ "--i": i } as React.CSSProperties}>
                    <span className="sr-name">
                      {props.foils?.has(id) && <i className="foil-tag inline" title="Foil">✦</i>}
                      {d.name}
                    </span>
                    <span className={`npr-rar r-${d.rarity ?? "rare"}`}>{d.rarity ?? "rare"}</span>
                    <span className="sr-stats">{d.cost}◆ · {d.dmg}{(d.hits ?? 1) > 1 ? `×${d.hits}` : ""} · {d.hp} hp</span>
                  </li>
                );
              })}
            </ul>
            {node.kind === "throne" && firstClear && (
              <p className="sr-note">Throne bosses are a guaranteed recruit on first clear.</p>
            )}
          </>
        ) : (
          <p className="sr-empty">
            {props.exhausted
              ? "You already own every card here — nothing left to recruit."
              : "Nothing joined this time. Every dry clear raises the odds here — come back."}
          </p>
        )}

        {hasReport && (
          <>
            <button
              className="sr-toggle"
              onClick={() => setShowReport((v) => !v)}
              aria-expanded={showReport}
            >
              {showReport ? "Hide match report" : "Match report"}
              <span className="sr-toggle-sub">· {game.round} rounds</span>
            </button>
            {showReport && (
              <MatchReport game={game} heading={lost ? "What happened" : "Match Report"} shards={props.shards} />
            )}
          </>
        )}

        {lost && props.onTrain && <TrainingNudge onTrain={props.onTrain} />}
        <button className="lockin" onClick={props.onDone}>
          {props.opened ? `On to ${props.opened.toUpperCase()}` : "Back to the map"}
        </button>
      </div>
    </div>
  );
}
