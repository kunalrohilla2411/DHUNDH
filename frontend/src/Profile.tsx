import { readJson } from "./api";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  UserRound,
  X,
  LogOut,
  Bookmark,
  History,
  Settings,
  ShieldCheck,
} from "lucide-react";
import { account, request, logout, perform, mock, type Profile } from "./auth";
import { Password, strong, signInPage } from "./AuthGate";

export default function UserMenu({
  saved,
  apply,
}: {
  saved: () => void;
  apply: (v: string) => void;
}) {
  const u = account;
  const [open, menu] = useState(false),
    [screen, show] = useState(""),
    [image, picture] = useState(""),
    [rev, refresh] = useState(0);
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    function outside(e: PointerEvent) {
      if (!wrap.current?.contains(e.target as Node)) menu(false);
    }
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape") {
        menu(false);
        show("");
      }
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, []);
  useEffect(() => {
    if (!u?.hasPhoto) return;
    let url = "",
      alive = true;
    request("me/photo")
      .then((r) => r.blob())
      .then((b) => {
        if (alive) {
          url = URL.createObjectURL(b);
          picture(url);
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
      URL.revokeObjectURL(url);
    };
  }, [rev, u]);
  if (!u)
    return (
      <button
        className="profile"
        aria-label="Sign in"
        title="Guest · Sign in"
        onClick={signInPage}
      >
        <UserRound />
        <span>Sign in</span>
      </button>
    );
  const avatar = image ? (
    <img className="avatar" alt="" src={image} />
  ) : (
    <UserRound />
  );
  return (
    <div ref={wrap} className="userWrap">
      <button
        className="profile"
        aria-label="Open profile"
        aria-expanded={open}
        onClick={() => menu(!open)}
      >
        {avatar}
        <span>{u.profile.name}</span>
      </button>
      {open && (
        <div className="userMenu">
          <div>
            {avatar}
            <b>{u.profile.name}</b>
          </div>
          <p>{u.email || u.phone || "Google account"}</p>
          {mock && <small>LOCAL MOCK</small>}
          {[
            "My Profile",
            "Saved Routes",
            "Journey History",
            "Account Settings",
            "Security Settings",
            "Logout",
          ].map((s, i) => {
            const Icon = [
              UserRound,
              Bookmark,
              History,
              Settings,
              ShieldCheck,
              LogOut,
            ][i];
            return (
              <button
                key={s}
                onClick={() => {
                  menu(false);
                  if (i === 1) saved();
                  else if (i === 5) logout().finally(signInPage);
                  else show(s);
                }}
              >
                <Icon />
                {s}
              </button>
            );
          })}
        </div>
      )}
      {screen &&
        createPortal(
          <SettingsPanel
            screen={screen}
            close={() => show("")}
            image={image}
            update={(p) => {
              u.profile = p;
              apply(p.vehicle);
              refresh((r) => r + 1);
            }}
          />,
          document.body,
        )}
    </div>
  );
}

function SettingsPanel({
  screen,
  close,
  update,
  image,
}: {
  screen: string;
  close: () => void;
  update: (p: Profile) => void;
  image: string;
}) {
  const [u] = useState(account!);
  const [p, set] = useState(u.profile),
    [file, upload] = useState<File>(),
    [error, fail] = useState(""),
    [message, note] = useState(""),
    [busy, wait] = useState(false),
    [old, setOld] = useState(""),
    [password, setPassword] = useState(""),
    [repeat, setRepeat] = useState(""),
    [remove, setRemove] = useState("");
  async function run(fn: () => Promise<void>) {
    wait(true);
    fail("");
    note("");
    try {
      await fn();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <div
      className="accountShade"
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div
        className="accountBox"
        role="dialog"
        aria-modal="true"
        aria-label={screen}
      >
        <button
          aria-label="Close settings"
          style={{ float: "right" }}
          autoFocus
          onClick={close}
        >
          <X />
        </button>
        <h2>{screen}</h2>
        <fieldset disabled={busy}>
          {screen === "Journey History" ? (
            <>
              <p>Recent analyses · India time</p>
              {u.data.history.map((h, i) => (
                <p key={i}>
                  <b>{h.label}</b>
                  <br />
                  {h.departure.replace("T", " ")} · {h.vehicle}
                </p>
              ))}
              {!u.data.history.length && <p>No journeys yet.</p>}
              <b>My community reports</b>
              {u.data.submissions.map((r, i) => (
                <p key={i}>
                  {r.condition} · {r.category} ·{" "}
                  {new Date(r.timestamp * 1000).toLocaleString()}
                  <br />
                  {r.description}
                </p>
              ))}
            </>
          ) : screen === "Security Settings" ? (
            <>
              <p>
                Current sign-in · {new Date(u.authTime * 1000).toLocaleString()}
              </p>
              {u.google ? (
                <a href="https://myaccount.google.com/security">
                  Manage your Google password
                </a>
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    run(async () => {
                      if (strong(password) !== 4 || password !== repeat)
                        throw Error(
                          "Check the password requirements and confirmation.",
                        );

                      await perform("change", {
                        old,
                        password,
                        remember: false,
                        contact: "",
                        code: "",
                        name: "",
                      });
                      setOld("");
                      setPassword("");
                      setRepeat("");
                      note("Password changed.");
                    });
                  }}
                >
                  <Password
                    label="Current password"
                    current
                    value={old}
                    set={setOld}
                  />
                  <Password
                    label="New password"
                    value={password}
                    set={setPassword}
                  />
                  <small>
                    10+ characters, uppercase, lowercase and a number
                  </small>
                  <Password
                    label="Confirm password"
                    value={repeat}
                    set={setRepeat}
                  />
                  <button className="authPrimary">Change password</button>
                </form>
              )}
              <hr />
              <button
                onClick={() =>
                  run(async () => {
                    await logout(true);
                    signInPage();
                  })
                }
              >
                Logout from all devices
              </button>
              <hr />
              <b>Delete account</b>
              <p>
                Deletes your profile, photo and private journeys. Public reports
                remain until expiry. Requires sign-in within the last five
                minutes.
              </p>
              <label>
                Type DELETE to confirm
                <input
                  value={remove}
                  onChange={(e) => setRemove(e.target.value)}
                />
              </label>
              <button
                className="danger"
                disabled={remove !== "DELETE"}
                onClick={() =>
                  run(async () => {
                    await request("me", "DELETE");
                    await logout(false, true);
                    signInPage();
                  })
                }
              >
                Delete account
              </button>
            </>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                run(async () => {
                  if (file) {
                    if (file.size > 2000000)
                      throw Error("Choose an image below 2 MB.");
                    await request("me/photo", "PUT", file);
                    u.hasPhoto = true;
                  }
                  const profile = await readJson(
                    await request("me/profile", "PUT", p)
                  );
                  update(profile);
                  set(profile);
                  upload(undefined);
                  note("Settings saved.");
                });
              }}
            >
              {image && <img className="portrait" src={image} alt="Profile" />}
              <label>
                Profile picture · JPEG, PNG or WebP under 2 MB
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => upload(e.target.files?.[0])}
                />
              </label>
              <label>
                Full name
                <input
                  required
                  maxLength={80}
                  value={p.name}
                  onChange={(e) => set({ ...p, name: e.target.value })}
                />
              </label>
              <p>
                Email · {u.email ? u.email + " ✓ Verified" : "Not verified"}
                <br />
                Phone · {u.phone ? u.phone + " ✓ Verified" : "Not verified"}
              </p>
              <label>
                Home location
                <input
                  maxLength={180}
                  value={p.home}
                  onChange={(e) => set({ ...p, home: e.target.value })}
                />
              </label>
              <label>
                Default vehicle
                <select
                  value={p.vehicle}
                  onChange={(e) => set({ ...p, vehicle: e.target.value })}
                >
                  {["SUV / Car", "Bus", "Truck", "Motorcycle"].map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
              <label>
                Temperature
                <select
                  value={p.unit}
                  onChange={(e) =>
                    set({ ...p, unit: e.target.value as Profile["unit"] })
                  }
                >
                  <option value="C">Celsius</option>
                  <option value="F">Fahrenheit</option>
                </select>
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  checked={p.alerts}
                  onChange={(e) => set({ ...p, alerts: e.target.checked })}
                />
                Weather alert indicator
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  checked={p.community}
                  onChange={(e) => set({ ...p, community: e.target.checked })}
                />
                Community updates on dashboard
              </label>
              <button className="authPrimary">Save changes</button>
            </form>
          )}
        </fieldset>
        {error && <div role="alert">{error}</div>}
        {message && <div role="status">{message}</div>}
        {busy && <div role="status">Working…</div>}
      </div>
    </div>
  );
}
