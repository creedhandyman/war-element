// Sign in with an email, and carry the save between devices.
//
// The whole screen is three states and one hard question:
//
//   SIGNED OUT     → email, then the six-digit code that arrives.
//   SIGNED IN      → what is on this device, what is in the cloud, and the two
//                    buttons that move a save one way or the other.
//   BOTH REAL      → the conflict. Two devices with genuine progress is the one
//                    case where guessing is unacceptable, so it asks.
//
// The conflict is the reason this is a panel and not a toggle. "Newest wins"
// is the obvious rule and it is the wrong one: a fresh install has a newer
// empty save than the two-month-old campaign in the cloud, so the rule that
// looks safest is precisely the one that deletes everything. What IS safe is
// automatic in one direction only — an empty side never overwrites a full one,
// and the player is asked whenever both sides have something to lose.
import { useEffect, useState } from "react";
import {
  accountConfigured, applyBundle, arrivedFromEmailLink, autosaveEnabled, clearPendingSignIn, currentUser,
  lastAutosave, localBundle, noteSynced, onAuthChange, pendingSignIn, pullSave, pushSave, requestCode, resendWaitMs,
  sameSave, setAutosave, signOut, summarize,
  type AccountUser, type SaveBundle, type SaveSummary,
} from "../net/account";
import { verifyCode } from "../net/account";

type Busy = null | "code" | "verify" | "pull" | "push";

function Summary(props: { title: string; s: SaveSummary; when?: string; device?: string }) {
  const { s } = props;
  return (
    <div className="acct-side">
      <span className="acct-side-h">{props.title}</span>
      {s.empty ? (
        <span className="acct-side-empty">Nothing saved</span>
      ) : (
        <ul className="acct-stats">
          <li><b>{s.cards}</b> cards</li>
          <li><b>{s.cleared}</b> nodes cleared</li>
          <li><b>{s.shards}</b> shards</li>
          <li><b>{s.squads}</b> squads</li>
        </ul>
      )}
      {props.when && (
        <span className="acct-when">
          {new Date(props.when).toLocaleString()}
          {props.device ? ` · ${props.device}` : ""}
        </span>
      )}
    </div>
  );
}

export function AccountPanel(props: {
  onClose: () => void;
  /** Re-read every save file from localStorage. Called after a restore, because
   *  the whole app is holding React state loaded at boot — writing localStorage
   *  underneath it changes nothing anyone can see until this runs. */
  onRestored: () => void;
}) {
  const [user, setUser] = useState<AccountUser | null>(null);
  // Seeded from the PERSISTED pending, so closing the panel to go and read the
  // email -- or iOS reloading the whole page while it is in the background --
  // comes back to the code box instead of to a blank email form. Coming back to
  // the blank form is what made people ask for a second code, trip the
  // one-a-minute limit, and conclude that signing in was broken.
  const [pending, setPending] = useState(() => pendingSignIn());
  const [email, setEmail] = useState(() => pending?.email ?? "");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(() => pending != null);
  /** Seconds until another code may be sent; 0 once it may. */
  const [wait, setWait] = useState(() => Math.ceil(resendWaitMs(pending) / 1000));
  const [busy, setBusy] = useState<Busy>(null);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [cloud, setCloud] = useState<SaveBundle | null>(null);
  const [loadedCloud, setLoadedCloud] = useState(false);
  /** This device's autosave switch (a device setting — see `autosaveOnce`). */
  const [auto, setAuto] = useState(() => autosaveEnabled());

  const local = localBundle();
  const localS = summarize(local);
  const cloudS = summarize(cloud);

  useEffect(() => {
    void currentUser().then(setUser);
    return onAuthChange(setUser);
  }, []);

  // Tick the cooldown down. A Resend that silently refuses is indistinguishable
  // from a broken one, and mashing it is what invalidates the code already
  // sitting in the player's inbox -- so the wait is shown, not just enforced.
  useEffect(() => {
    if (!pending) { setWait(0); return; }
    const tick = () => setWait(Math.ceil(resendWaitMs(pending) / 1000));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [pending]);

  // Whatever is in the cloud, fetched once per sign-in. Not on a timer: this
  // panel is the only thing that writes it, so it cannot go stale while open.
  useEffect(() => {
    if (!user) { setCloud(null); setLoadedCloud(false); return; }
    let live = true;
    void pullSave().then((r) => {
      if (!live) return;
      if (r.ok) {
        setCloud(r.bundle); setLoadedCloud(true);
        // Already the same save: that IS a sync, so autosave may build on it.
        if (r.bundle && sameSave(localBundle(), r.bundle)) noteSynced(r.bundle);
      }
      else setMsg({ text: r.error, bad: true });
    });
    return () => { live = false; };
  }, [user]);

  async function doRequest() {
    setBusy("code"); setMsg(null);
    const r = await requestCode(email);
    setBusy(null);
    setPending(pendingSignIn());
    // Deliberately vague about WHICH — the email is a link or a code depending on
    // whether the project has custom SMTP, and the app cannot tell from here.
    // Promising a code that does not arrive is what sent the last person hunting
    // through their inbox for six digits that were never in it.
    if (r.ok) {
      setSent(true);
      setMsg({ text: `Sent to ${email.trim()}. Tap the link in the email, or type the code below if it has one. Expires in an hour.` });
      return;
    }
    // A cooldown means the code they want is ALREADY in their inbox. Showing
    // that in red next to a dead form reads as "it failed"; the useful move is
    // to put them on the code box and say which code to use.
    if (r.cooldown) { setSent(true); setMsg({ text: r.error }); return; }
    setMsg({ text: r.error, bad: true });
  }

  /** Start over with a different address.
   *
   *  Without this the code screen is a trap: mistype the address and the only
   *  way out is to close the panel, which used to lose everything anyway. It is
   *  how one player ended up with two accounts — and two separate saves. */
  function useDifferentEmail() {
    clearPendingSignIn();
    setPending(null); setSent(false); setCode(""); setMsg(null);
  }

  async function doVerify() {
    setBusy("verify"); setMsg(null);
    const r = await verifyCode(email, code);
    setBusy(null);
    if (r.ok) { setUser(r.user); setCode(""); setSent(false); setPending(null); setMsg({ text: "Signed in." }); }
    else setMsg({ text: r.error, bad: true });
  }

  async function doUpload() {
    setBusy("push"); setMsg(null);
    const b = localBundle();
    const r = await pushSave(b);
    setBusy(null);
    if (r.ok) { noteSynced(b); setCloud(b); setMsg({ text: "This device's save is now in the cloud." }); }
    else setMsg({ text: r.error, bad: true });
  }

  function doRestore() {
    if (!cloud) return;
    if (!applyBundle(cloud)) {
      setMsg({ text: "There was no room on this device for the cloud save. Nothing was changed.", bad: true });
      return;
    }
    noteSynced(cloud);
    props.onRestored();
    setMsg({ text: "Restored from the cloud." });
  }

  if (!accountConfigured) {
    return (
      <div className="overlay on-top" onClick={props.onClose}>
        <div className="modal acct" onClick={(e) => e.stopPropagation()}>
          <h2>Account</h2>
          <p className="acct-note">
            This build has no server configured, so accounts and cloud saves are off.
            Your progress is saved on this device only.
          </p>
          <button className="lockin" onClick={props.onClose}>Close</button>
        </div>
      </div>
    );
  }

  // The two saves are the SAME save — normal right after an upload, and the
  // common case for someone who plays on one device. Said plainly, because the
  // alternative is a conflict warning about a conflict that does not exist.
  const inSync = !!user && loadedCloud && sameSave(local, cloud);
  // BOTH sides hold a real game AND they differ. The only state where this panel
  // refuses to act on its own — see the header.
  const conflict = !!user && loadedCloud && !localS.empty && !cloudS.empty && !inSync;

  return (
    <div className="overlay on-top" onClick={props.onClose}>
      <div className="modal acct" onClick={(e) => e.stopPropagation()}>
        <div className="acct-head">
          <h2>Account</h2>
          <button className="panel-close" onClick={props.onClose} aria-label="Close">✕</button>
        </div>

        {!user ? (
          <>
            <p className="acct-note">
              Sign in with an email to keep your progress and carry it to another phone.
              No password.
            </p>
            <label className="acct-field">
              <span>Email</span>
              <input
                type="email" inputMode="email" autoComplete="email"
                value={email} placeholder="you@example.com"
                onChange={(e) => { setEmail(e.target.value); setMsg(null); }}
              />
            </label>
            {!sent ? (
              <button className="lockin" disabled={busy !== null || !email.trim()} onClick={doRequest}>
                {busy === "code" ? "Sending…" : "Email me a code"}
              </button>
            ) : (
              <>
                <label className="acct-field">
                  <span>Code (only if the email has one)</span>
                  <input
                    inputMode="numeric" autoComplete="one-time-code" maxLength={8}
                    value={code} placeholder="123456"
                    onChange={(e) => { setCode(e.target.value); setMsg(null); }}
                  />
                </label>
                {/* ABOVE the buttons on purpose. Down at the bottom of the modal
                    it sat below the fold on a phone, so a rate-limit read as the
                    Sign in button doing nothing at all. */}
                {msg && <div className={`acct-msg ${msg.bad ? "bad" : ""}`}>{msg.text}</div>}
                <div className="acct-row">
                  <button className="lockin" disabled={busy !== null || code.trim().length < 4} onClick={doVerify}>
                    {busy === "verify" ? "Checking…" : "Sign in"}
                  </button>
                  <button
                    className="ghost" onClick={doRequest}
                    disabled={busy !== null || wait > 0}
                    title={wait > 0 ? "A code was just sent — use that one" : undefined}
                  >
                    {wait > 0 ? `Resend in ${wait}s` : "Resend"}
                  </button>
                </div>
                <p className="acct-note small">
                  Waiting on {email.trim() || "your email"} — check spam too. A new code cancels
                  the last one, so use the newest email you have.{" "}
                  <button className="acct-link" onClick={useDifferentEmail}>Use a different email</button>
                </p>
              </>
            )}
          </>
        ) : (
          <>
            <div className="acct-who">
              <span className="acct-email">{user.email}</span>
              <button className="ghost sm" onClick={() => void signOut()}>Sign out</button>
            </div>

            <div className="acct-compare">
              <Summary title="This device" s={localS} />
              <Summary
                title="In the cloud" s={cloudS}
                when={cloud?.savedAt} device={cloud?.device}
              />
            </div>

            {conflict && (
              <p className="acct-warn">
                Both have progress, and they are different. Whichever you choose replaces
                the other — pick the one you want to keep.
              </p>
            )}
            {inSync && !localS.empty && (
              <p className="acct-sync">This device and the cloud match. Nothing to do.</p>
            )}

            <div className="acct-row">
              <button
                className={`lockin ${conflict ? "" : "wide"}`}
                disabled={busy !== null || localS.empty}
                title={localS.empty ? "Nothing on this device to upload" : undefined}
                onClick={() => void doUpload()}
              >
                {busy === "push" ? "Uploading…" : "Save this device to the cloud"}
              </button>
              <button
                className={conflict ? "br" : "ghost"}
                disabled={busy !== null || !loadedCloud || cloudS.empty}
                title={cloudS.empty ? "Nothing in the cloud yet" : undefined}
                onClick={doRestore}
              >
                Restore onto this device
              </button>
            </div>

            <p className="acct-note small">
              Restoring replaces everything on this phone — campaign, collection, shards
              and squads. It does not merge.
            </p>

            {/* AUTOSAVE. One switch, this device only. It never decides a
                conflict: when another device has saved since this one last
                synced, it stops, and the choice above is the player's. */}
            <label className="acct-auto">
              <input
                type="checkbox" checked={auto}
                onChange={(e) => { setAutosave(e.target.checked); setAuto(e.target.checked); }}
              />
              <span>
                <b>Autosave to the cloud</b>
                <small>
                  {!auto
                    ? "Off on this device — use the buttons above to save."
                    : conflict
                      ? "Paused: another device has saved since this one. Choose above which to keep, and it picks up from there."
                      : lastAutosave()
                        ? `On — last saved ${new Date(lastAutosave()!).toLocaleString()}.`
                        : "On — saves your progress about once a minute, and when you leave the app."}
                </small>
              </span>
            </label>
          </>
        )}

        {/* Not while the code box is up — that branch renders `msg` itself, above
            its own buttons, and two copies is worse than none. */}
        {msg && !(!user && sent) && <div className={`acct-msg ${msg.bad ? "bad" : ""}`}>{msg.text}</div>}
        {arrivedFromEmailLink && !user && !msg && (
          /* The link brought them here and it did NOT sign them in — expired,
             already used, or an origin the project does not allow. Saying so
             beats a sign-in form that looks like nothing ever happened. */
          <div className="acct-msg bad">
            That sign-in link did not work — it may have expired or already been used.
            Ask for a new one.
          </div>
        )}
      </div>
    </div>
  );
}
