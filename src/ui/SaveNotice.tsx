/** THE CAMPAIGN COULD NOT BE READ: said once, at launch, over everything.
 *
 *  The game opens on a fresh campaign when the save on this device is broken
 *  (`loadStory`), which to the player looks exactly like the game having thrown
 *  their progress away. This says what happened, that the old save is still
 *  here (save-rescue.ts keeps it), and where another copy may be. */
import { useState } from "react";
import { dismissSaveNotice, saveNotice } from "../data/save-rescue";

/** Hand the raw text over as a file, so it can leave this device. */
function download(raw: string): void {
  const url = URL.createObjectURL(new Blob([raw], { type: "text/plain" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "war-element-old-save.txt";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function SaveNotice({ onAccount }: { onAccount?: () => void }) {
  const [notice, setNotice] = useState(saveNotice);
  if (!notice) return null;
  const close = () => { dismissSaveNotice(); setNotice(null); };
  return (
    <div className="overlay on-top" role="alertdialog" aria-label="Your saved game could not be read">
      <div className="recover-card">
        <h2>Your saved game couldn&rsquo;t be read</h2>
        <p>
          {notice.kept
            ? "The game has opened on a new campaign. Your old save has not been deleted: a copy is kept on this device."
            : "The game has opened on a new campaign, and there was no room to keep a copy of your old save. Download it now: once you play on, the new campaign replaces it."}
        </p>
        {onAccount && <p>If you signed in before, your progress may also be in your cloud save.</p>}
        <div className="recover-row">
          <button type="button" className="bbtn" onClick={() => download(notice.raw)}>Download old save</button>
          {onAccount && (
            <button type="button" className="bbtn" onClick={() => { close(); onAccount(); }}>Cloud save</button>
          )}
          <button type="button" className="lockin" onClick={close}>Play on</button>
        </div>
      </div>
    </div>
  );
}
