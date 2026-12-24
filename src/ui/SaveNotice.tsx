/** A SAVE COULD NOT BE READ: said once, at launch, over everything. The
 *  campaign, the saved squads and the old deck list each get their own card.
 *
 *  The game opens on a fresh campaign when the save on this device is broken
 *  (`loadStory`), which to the player looks exactly like the game having thrown
 *  their progress away. This says what happened, that the old save is still
 *  here (save-rescue.ts keeps it), and where another copy may be. */
import { useState } from "react";
import { dismissSaveNotice, saveNotice, type SaveKind } from "../data/save-rescue";

const COPY: Record<SaveKind, { title: string; kept: string; lost: string; file: string }> = {
  story: {
    title: "Your saved game couldn\u2019t be read",
    kept: "The game has opened on a new campaign. Your old save has not been deleted: a copy is kept on this device.",
    lost: "The game has opened on a new campaign, and there was no room to keep a copy of your old save. Download it now: once you play on, the new campaign replaces it.",
    file: "war-element-old-save.txt",
  },
  squads: {
    title: "Some saved squads couldn\u2019t be read",
    kept: "Your campaign and cards are not affected. Any squad that could be read is still in your list, and nothing has been deleted: a copy is kept on this device.",
    lost: "Your campaign and cards are not affected, but there was no room to keep a copy of the squads. Download them now: the next squad you save replaces them.",
    file: "war-element-old-squads.txt",
  },
  decks: {
    title: "Some old decks couldn\u2019t be read",
    kept: "Your campaign and cards are not affected. These are decks from before squads, and nothing has been deleted: a copy is kept on this device.",
    lost: "Your campaign and cards are not affected, but there was no room to keep a copy of these older decks. Download them now to be safe.",
    file: "war-element-old-decks.txt",
  },
};

/** Hand the raw text over as a file, so it can leave this device. */
function download(raw: string, file: string): void {
  const url = URL.createObjectURL(new Blob([raw], { type: "text/plain" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = file;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function SaveNotice({ onAccount }: { onAccount?: () => void }) {
  const [notice, setNotice] = useState(saveNotice);
  if (!notice) return null;
  const copy = COPY[notice.what];
  // Then whatever else is waiting to be said.
  const close = () => { dismissSaveNotice(notice.what); setNotice(saveNotice()); };
  return (
    <div className="overlay on-top" role="alertdialog" aria-label={copy.title}>
      <div className="recover-card">
        <h2>{copy.title}</h2>
        <p>{notice.kept ? copy.kept : copy.lost}</p>
        {onAccount && <p>If you signed in before, {notice.what === "story" ? "your progress" : "they"} may also be in your cloud save.</p>}
        <div className="recover-row">
          <button type="button" className="bbtn" onClick={() => download(notice.raw, copy.file)}>{notice.what === "story" ? "Download old save" : "Download them"}</button>
          {onAccount && (
            <button type="button" className="bbtn" onClick={() => { close(); onAccount(); }}>Cloud save</button>
          )}
          <button type="button" className="lockin" onClick={close}>Play on</button>
        </div>
      </div>
    </div>
  );
}
