/** The places you can be when you are not in a match.
 *
 *  War Element's front end was one screen: a title, a mode toggle, two deck
 *  pickers and a stack of ghost buttons, with Story Mode as one of those buttons
 *  and no home for a shop at all. That works while there are two things to do
 *  and stops working at four.
 *
 *  Deliberately hidden DURING a match. A bottom bar over a 5x5 board on a phone
 *  eats the row the player needs most, and there is nowhere to navigate to
 *  mid-fight anyway — Surrender is the exit and it already exists.
 */
import { Home, Swords, Map, Store, Landmark, Lock } from "lucide-react";

export type Tab = "home" | "arena" | "story" | "tower" | "shop";

/** Order is the order they sit in the bar. Home is in the MIDDLE (owner's
 *  call, 2026-10-02): the thumb rests there on a phone and Home is the one you
 *  reach for by reflex. Story sits beside Shop — what Story earns, Shop spends. */
const TABS: { id: Tab; label: string; Icon: typeof Home }[] = [
  { id: "arena", label: "Arena", Icon: Swords },
  { id: "tower", label: "Tower", Icon: Landmark },
  { id: "home", label: "Home", Icon: Home },
  { id: "story", label: "Story", Icon: Map },
  { id: "shop", label: "Shop", Icon: Store },
];

export function BottomNav(props: {
  tab: Tab;
  onTab: (t: Tab) => void;
  /** Unspent essence, summed. Shows as a dot on Shop so the player learns the
   *  currency exists without a tutorial — it is earned in Story and spent here,
   *  and nothing else in the UI connects those two places. */
  spendable?: number;
  /** Tabs with something waiting to be collected (nav-attention.ts): a dot, no number. */
  attention?: Partial<Record<Tab, boolean>>;
  /** Tabs not open yet (unlocks.ts), with what opens each. DIMMED, NOT HIDDEN:
   *  Home sits in the middle of five by the owner's call, and a four-tab bar
   *  would move it. Still tappable — the screen behind says the rest. */
  locked?: Partial<Record<Tab, string | null>>;
}) {
  return (
    <nav className="bnav" aria-label="Main">
      {TABS.map(({ id, label, Icon }) => {
        const on = props.tab === id;
        const lock = props.locked?.[id];
        return (
          <button
            key={id}
            className={`bnav-btn ${on ? "on" : ""}${lock ? " locked" : ""}`}
            title={lock ?? undefined}
            aria-current={on ? "page" : undefined}
            // The walkthrough spotlights these by name (`GuideOverlay`). Put on
            // every tab rather than the three it currently points at, so adding
            // a tour step never means coming back here to tag one.
            data-guide={`nav-${id}`}
            onClick={() => props.onTab(id)}
          >
            <span className="bnav-ico">
              <Icon size={22} strokeWidth={on ? 2.4 : 1.9} aria-hidden="true" />
              {lock && <Lock className="bnav-lock" size={11} strokeWidth={2.4} aria-hidden="true" />}
              {props.attention?.[id]
                ? <i className="bnav-dot attn" />
                : id === "shop" && (props.spendable ?? 0) > 0 && <i className="bnav-dot" />}
            </span>
            <span className="bnav-lbl">{label}</span>
          </button>
        );
      })}
    </nav>
  );
}
