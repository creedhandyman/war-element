import { useRef, useState } from "react";
import { getSpell } from "../engine";
import { EL_SIGIL, spellArtSrc, spellThumbSrc } from "./shared";
import { useFlashReady } from "./use-flash-ready";

/** Full-screen cast animation. When the human casts a spell, App holds the
 *  intent, mounts this for ~2s (the art flashes up big + glows in the element
 *  color), then dispatches CAST_SPELL so the effect resolves. Art is optional —
 *  spells without art show an element sigil on a tinted card instead.
 *
 *  `ms`: how long it will be up, when that is not the usual 2s (a sprung
 *  trap's). Its animation is timed to it, so it has faded out by the time it
 *  is taken down instead of vanishing while the screen is still dark. */
export function SpellCastFlash({ spellId, ms = 2000 }: { spellId: string; ms?: number }) {
  const spell = getSpell(spellId);
  const [artOk, setArtOk] = useState(true);
  const root = useRef<HTMLDivElement | null>(null);
  // The caller takes it down `ms` after it mounted, so time spent waiting to
  // start comes out of the run: it must still have faded out by then.
  const held = useFlashReady(root);
  return (
    <div ref={root} className={`castflash${held === null ? "" : " go"}`} data-el={spell.element}
      style={{ ["--flash" as string]: `${ms - (held ?? 0)}ms` }}>
      <div className="castflash-burst" />
      {/* A round medallion, to match the spell art (painted for a circle):
          the picture in an element ring, a slow rune ring around it, the cost
          as a gem on the rim, and the name on a plaque hung beneath. */}
      <div className="castflash-card">
        <div className="castflash-medal">
          <span className="castflash-runes" aria-hidden="true" />
          {artOk ? (
            <img
              className="castflash-art"
              src={spellArtSrc(spellId)}
              alt={spell.name}
              // The tray's small copy holds the place until the picture is in.
              style={{ backgroundImage: `url(${spellThumbSrc(spellId)})` }}
              draggable={false}
              onError={() => setArtOk(false)}
            />
          ) : (
            <div className="castflash-art castflash-noart">
              <span>{EL_SIGIL[spell.element]}</span>
            </div>
          )}
          <div className="castflash-cost">{spell.cost}</div>
        </div>
        <div className="castflash-meta">
          <div className="castflash-name">{spell.name}</div>
          <div className="castflash-text">{spell.text}</div>
        </div>
      </div>
    </div>
  );
}
