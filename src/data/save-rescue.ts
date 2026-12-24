/** A SAVE THIS BUILD CANNOT READ IS KEPT, NOT REPLACED.
 *
 *  `loadStory` answers an unreadable save with a fresh campaign, because the
 *  game has to open on something. The next thing that saves then writes that
 *  fresh campaign over `we_story_v1`, which until this file existed was the
 *  only copy of the old one. Squads did the same one key over: every squad save
 *  reads the list, changes one entry and writes it back. So the raw text is put
 *  aside first, exactly as it was found, and the player is told
 *  (`SaveNotice.tsx`).
 *
 *  Four rules, each of which is a way the copy itself could be lost:
 *    - One storage key PER COPY, holding the raw text and nothing else. A list
 *      in one key would be one more thing that can fail to parse.
 *    - A copy is never replaced and never dropped to make room for a newer one.
 *    - When a copy cannot be kept (storage full, or MAX_KEPT already here) the
 *      save is left where it is and its writer writes NOTHING (`mayWrite`)
 *      until the player has been told and chosen to go on.
 *    - Each kind of save is kept, told and blocked on its own: broken squads
 *      must not stop a good campaign being saved.
 *
 *  Not in account.ts's SAVE_KEYS: a broken save is a fact about this device,
 *  and must not travel to a good one.
 *
 *  What is NOT kept this way is everything a player would not miss: settings,
 *  auto-attack defaults, match history. */

/** The cloud save this device last synced with (see `autosaveOnce` in
 *  net/account.ts). It lives here because losing a local save has to spoil it:
 *  autosave pushes without asking when the cloud still holds that save, so a
 *  starter campaign would have gone straight over the good cloud copy. */
export const CLOUD_BASE_KEY = "we_cloud_base";
/** A baseline no cloud save can match, so autosave stops and the player is
 *  asked. NOT the same as having none: without a baseline, a campaign that
 *  merely continues the cloud's is pushed (`continuesSave`), and that test looks
 *  at the campaign alone, so lost squads would have gone up over good ones. */
const BASE_LOST = "lost";

/** The saves that are kept, in the order the player is told about them. */
const KINDS = ["story", "squads", "decks"] as const;
export type SaveKind = (typeof KINDS)[number];

const PREFIX: Record<SaveKind, string> = {
  story: "we_story_unreadable_",
  squads: "we_squads_unreadable_",
  decks: "we_custom_decks_unreadable_",
};
/** How many copies the player has already been told about. */
const toldKey = (what: SaveKind): string => `${PREFIX[what]}told`;
/** Enough for real accidents. A build that failed on EVERY load would otherwise
 *  put one aside per launch until the phone was full. */
export const MAX_KEPT = 5;

/** The save on disk that could not be put aside, while it must not be written
 *  over. Per page load: a reload finds the same save and decides again. */
const unkept = new Map<SaveKind, string>();
/** The one the player has said may go. Remembered for the page load because the
 *  same text is read again before it is replaced (`saveSquad` reads the list
 *  first), and asking again there would block every save without a word. */
const letGo = new Map<SaveKind, string>();

/** Every copy put aside on this device, oldest first. */
export function keptSaves(what: SaveKind = "story"): string[] {
  const out: string[] = [];
  try {
    for (let i = 1; i <= MAX_KEPT; i++) {
      const raw = localStorage.getItem(PREFIX[what] + i);
      if (raw == null) break;
      out.push(raw);
    }
  } catch { /* storage blocked: nothing to show */ }
  return out;
}

/** Put an unreadable save aside. Safe to call on every load: the same text is
 *  only ever kept once. */
export function keepUnreadable(raw: string, what: SaveKind = "story"): void {
  if (letGo.get(what) === raw) return;
  const kept = keptSaves(what);
  // Kept and told on an earlier launch, and nothing has replaced it since. The
  // player may have settled the cloud side after that, so leave it settled.
  if (kept.includes(raw) && kept.length <= toldCount(what)) { unkept.delete(what); return; }
  try {
    if (!kept.includes(raw)) {
      if (kept.length >= MAX_KEPT) throw new Error("no room for another copy");
      localStorage.setItem(PREFIX[what] + (kept.length + 1), raw);
    }
    unkept.delete(what);
  } catch {
    unkept.set(what, raw);
  }
  // Removed first: on a full disk the write may fail, and no baseline still
  // beats the old one.
  try { localStorage.removeItem(CLOUD_BASE_KEY); } catch { /* ignore */ }
  try { localStorage.setItem(CLOUD_BASE_KEY, BASE_LOST); } catch { /* ignore */ }
}

/** The save on disk was read without trouble. */
export function saveWasReadable(what: SaveKind = "story"): void {
  unkept.delete(what);
  letGo.delete(what);
}

/** False while writing would destroy a save nobody has a copy of. */
export const mayWrite = (what: SaveKind): boolean => !unkept.has(what);

const toldCount = (what: SaveKind): number => {
  try { return Number(localStorage.getItem(toldKey(what))) || 0; } catch { return 0; }
};

export interface UnreadNotice { what: SaveKind; raw: string; kept: boolean }

/** The next thing the player still has to be told, or null. `kept: false` means
 *  there is no copy and nothing is being saved until they answer. */
export function saveNotice(): UnreadNotice | null {
  for (const what of KINDS) {
    const raw = unkept.get(what);
    if (raw !== undefined) return { what, raw, kept: false };
    const kept = keptSaves(what);
    if (kept.length > toldCount(what)) return { what, raw: kept[kept.length - 1], kept: true };
  }
  return null;
}

/** The player has read the notice and chosen to play on. */
export function dismissSaveNotice(what: SaveKind = "story"): void {
  const raw = unkept.get(what);
  if (raw !== undefined) letGo.set(what, raw);
  unkept.delete(what);
  try { localStorage.setItem(toldKey(what), String(keptSaves(what).length)); } catch { /* asked again next launch */ }
}
