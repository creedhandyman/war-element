/** A CAMPAIGN SAVE THIS BUILD CANNOT READ IS KEPT, NOT REPLACED.
 *
 *  `loadStory` answers an unreadable save with a fresh campaign, because the
 *  game has to open on something. The next thing that saves then writes that
 *  fresh campaign over `we_story_v1`, which until this file existed was the
 *  only copy of the old one. So the raw text is put aside first, exactly as it
 *  was found, and the player is told (`SaveNotice.tsx`).
 *
 *  Three rules, each of which is a way the copy itself could be lost:
 *    - One storage key PER COPY, holding the raw text and nothing else. A list
 *      in one key would be one more thing that can fail to parse.
 *    - A copy is never replaced and never dropped to make room for a newer one.
 *    - When a copy cannot be kept (storage full, or MAX_KEPT already here) the
 *      save is left where it is and `saveStory` writes NOTHING until the player
 *      has been told and chosen to go on.
 *
 *  Not in account.ts's SAVE_KEYS: a broken save is a fact about this device,
 *  and must not travel to a good one. */

/** The cloud save this device last synced with (see `autosaveOnce` in
 *  net/account.ts). It lives here because losing the local save has to forget
 *  it: autosave pushes without asking when the cloud still holds that save, so
 *  a starter campaign would have gone straight over the good cloud copy.
 *  Without a baseline autosave stops and the player is asked. */
export const CLOUD_BASE_KEY = "we_cloud_base";

const COPY_PREFIX = "we_story_unreadable_";
/** How many copies the player has already been told about. */
const TOLD_KEY = "we_story_unreadable_told";
/** Enough for real accidents. A build that failed on EVERY load would otherwise
 *  put one aside per launch until the phone was full. */
export const MAX_KEPT = 5;

/** The save on disk that could not be put aside, while it must not be written
 *  over. Per page load: a reload finds the same save and decides again. */
let unkept: string | null = null;

/** Every copy put aside on this device, oldest first. */
export function keptSaves(): string[] {
  const out: string[] = [];
  try {
    for (let i = 1; i <= MAX_KEPT; i++) {
      const raw = localStorage.getItem(COPY_PREFIX + i);
      if (raw == null) break;
      out.push(raw);
    }
  } catch { /* storage blocked: nothing to show */ }
  return out;
}

/** Put an unreadable save aside. Safe to call on every load: the same text is
 *  only ever kept once. */
export function keepUnreadable(raw: string): void {
  const kept = keptSaves();
  try {
    if (!kept.includes(raw)) {
      if (kept.length >= MAX_KEPT) throw new Error("no room for another copy");
      localStorage.setItem(COPY_PREFIX + (kept.length + 1), raw);
    }
    unkept = null;
  } catch {
    unkept = raw;
  }
  try { localStorage.removeItem(CLOUD_BASE_KEY); } catch { /* ignore */ }
}

/** The save on disk was read without trouble. */
export function saveWasReadable(): void {
  unkept = null;
}

/** False while writing the campaign would destroy a save nobody has a copy of. */
export const mayWriteStory = (): boolean => unkept === null;

const toldCount = (): number => {
  try { return Number(localStorage.getItem(TOLD_KEY)) || 0; } catch { return 0; }
};

/** What the player still has to be told, or null. `kept: false` means there is
 *  no copy and nothing is being saved until they answer. */
export function saveNotice(): { raw: string; kept: boolean } | null {
  if (unkept !== null) return { raw: unkept, kept: false };
  const kept = keptSaves();
  return kept.length > toldCount() ? { raw: kept[kept.length - 1], kept: true } : null;
}

/** The player has read the notice and chosen to play on. */
export function dismissSaveNotice(): void {
  unkept = null;
  try { localStorage.setItem(TOLD_KEY, String(keptSaves().length)); } catch { /* asked again next launch */ }
}
