import { useState, useEffect, useRef, type ReactNode } from "react";
import {
  Mail,
  Phone,
  Eye,
  EyeOff,
  LockKeyhole,
  UserRound,
  ArrowRight,
  LoaderCircle,
  Navigation,
  ArrowLeft,
} from "lucide-react";
import {
  account,
  restore,
  logout,
  perform,
  mock,
  google,
  sms,
  ready,
  request,
} from "./auth";
import "./auth.css";

const titles = {
  login: "Welcome back",
  register: "Create account",
  verify: "Verify your contact",
  forgot: "Forgot password?",
  code: "Check your messages",
  reset: "Reset password",
};
type Step = keyof typeof titles;
export function strong(p: string) {
  return [
    p.length >= 10,
    /[A-Z]/.test(p),
    /[a-z]/.test(p),
    /[0-9]/.test(p),
  ].filter(Boolean).length;
}
export function Password({
  label = "Password",
  value,
  set,
  current = false,
}: {
  label?: string;
  value: string;
  set: (v: string) => void;
  current?: boolean;
}) {
  const [show, toggle] = useState(false);
  return (
    <div>
      <label>
        {label}
        <span className="entry">
          <LockKeyhole />
          <input
            required
            autoComplete={current ? "current-password" : "new-password"}
            maxLength={128}
            type={show ? "text" : "password"}
            value={value}
            onChange={(e) => set(e.target.value)}
            placeholder={"Enter " + label.toLowerCase()}
          />
          <button
            type="button"
            aria-label={(show ? "Hide " : "Show ") + label}
            onClick={() => toggle(!show)}
          >
            {show ? <EyeOff /> : <Eye />}
          </button>
        </span>
      </label>
    </div>
  );
}
function Otp({ code, set }: { code: string; set: (s: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const focus = (i: number) =>
    box.current
      ?.querySelectorAll("input")
      [Math.max(0, Math.min(i, 5))]?.focus();
  return (
    <div className="digits" ref={box}>
      {Array.from({ length: 6 }, (_, i) => (
        <input
          key={i}
          aria-label={"Digit " + (i + 1)}
          autoFocus={!i}
          autoComplete={i ? "off" : "one-time-code"}
          inputMode="numeric"
          value={code[i] || ""}
          onFocus={(e) => e.target.select()}
          onKeyDown={(e) => {
            if (e.key === "Backspace") {
              e.preventDefault();
              set(code.slice(0, code[i] ? i : i - 1));
              focus(code[i] ? i : i - 1);
            } else if (e.key.startsWith("Arrow"))
              focus(i + (e.key === "ArrowRight" ? 1 : -1));
          }}
          onPaste={(e) => {
            e.preventDefault();
            const digits = e.clipboardData
              .getData("text")
              .replace(/\D/g, "")
              .slice(0, 6);
            set(digits);
            focus(digits.length);
          }}
          onChange={(e) => {
            const d = e.target.value.replace(/\D/g, "");
            const next =
              d.length >= 6
                ? d.slice(0, 6)
                : code.slice(0, i) + d.slice(-1) + code.slice(i + 1);
            set(next);
            focus(Math.min(next.length, i + 1));
          }}
        />
      ))}
    </div>
  );
}
export function signInPage() {
  sessionStorage.removeItem("guest");
  location.replace(location.pathname);
}
export function AuthGate({ children }: { children: ReactNode }) {
  const [view, setView] = useState("loading"),
    [note, setNote] = useState("");
  const [step, setStep] = useState<Step>("login"),
    [phone, setPhone] = useState(false),
    [country, setCountry] = useState("+91"),
    [input, setInput] = useState(""),
    [name, setName] = useState(""),
    [password, setPassword] = useState(""),
    [confirm, setConfirm] = useState(""),
    [remember, setRemember] = useState(false),
    [code, setCode] = useState(""),
    [test, setTest] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [cool, setCool] = useState(0),
    [terms, setTerms] = useState(false);
  const contact =
    phone && input.startsWith("+")
      ? input
      : phone
        ? country + input.replace(/\D/g, "").replace(/^0/, "")
        : input.trim().toLowerCase();
  const login = step === "login",
    register = step === "register",
    otp = step === "verify" || step === "code",
    reset = step === "reset";
  const masked = phone
    ? country + " •••• " + contact.slice(-3)
    : contact.slice(0, 1) + "•••@" + contact.split("@")[1];
  function go(next: Step, msg = "") {
    if (next === "register" || next === "login")
      sessionStorage.removeItem("dhundh.pending");
    setError("");
    setNote(msg);
    setPassword("");
    setConfirm("");
    setTerms(false);
    setStep(next);
    if (next !== "reset") setCode("");
  }
  useEffect(() => {
    const callback = new URLSearchParams(location.search);
    const finish = async () => {
      try {
        if (await restore()) {
          setView("app");
          return;
        }
        if (callback.has("code") || callback.has("error"))
          setError("Google sign-in did not finish. Please try again.");
        const pending = sessionStorage.getItem("dhundh.pending");
        if (pending && !mock && !callback.has("code")) {
          const contact = JSON.parse(pending).username;
          setPhone(contact.startsWith("+"));
          setInput(contact);
          setStep("verify");
        }
        setView(sessionStorage.getItem("guest") ? "app" : "login");
      } catch {
        setView("login");
        setError("Unable to restore your account. Retry or sign out.");
      } finally {
        if (callback.has("code") || callback.has("error"))
          history.replaceState(null, "", location.pathname);
      }
    };
    finish();
    let ending = false;
    const expired = () => {
      if (!ending) {
        ending = true;
        logout()
          .catch(() => {})
          .finally(signInPage);
      }
    };
    window.addEventListener("dhundh-expired", expired);
    const check = setInterval(() => {
      if (account) request("me/status").catch(() => {});
    }, 240000);
    return () => {
      clearInterval(check);
      window.removeEventListener("dhundh-expired", expired);
    };
  }, []);
  useEffect(() => {
    if (cool) {
      const timer = setTimeout(() => setCool(cool - 1), 1000);
      return () => clearTimeout(timer);
    }
  }, [cool]);
  async function run(action: string) {
    if (busy) return;
    setError("");
    setNote("");
    if (
      action !== "google" &&
      !(phone ? /^\+[1-9]\d{7,14}$/ : /^[^\s@]+@[^\s@]+\.[^\s@]+$/).test(
        contact,
      )
    )
      return setError(
        "Enter a valid " + (phone ? "phone number." : "email address."),
      );
    if (register && action !== "google" && (!name.trim() || /[<>]/.test(name)))
      return setError("Enter your full name.");
    if (
      (register || reset) &&
      action !== "google" &&
      (strong(password) !== 4 || password !== confirm)
    )
      return setError(
        password !== confirm
          ? "Passwords do not match."
          : "Complete the password requirements.",
      );
    if (register && !terms)
      return setError("Please accept the terms and privacy notice.");
    if (otp && action !== "resend" && code.length !== 6)
      return setError("Enter all six digits.");
    if (action === "code") {
      go("reset");
      return;
    }
    setBusy(true);
    try {
      const result = await perform(
        action === "resend" && step === "code" ? "forgot" : action,
        { contact, password, name: name.trim(), code, remember },
      );
      if (action === "google" || action === "login") {
        if (action === "google" && !mock) return;
        if (!(await restore())) throw Error("Sign-in did not finish.");
        setPassword("");
        setInput("");
        setName("");
        setView("app");
      } else if (["forgot", "register", "resend"].includes(action)) {
        setTest(result);
        setCool(60);
        go(action === "resend" ? step : register ? "verify" : "code");
      } else
        go(
          "login",
          reset
            ? "Password reset. Sign in with your new password."
            : "Contact verified. You can now sign in.",
        );
    } catch (e) {
      if (reset) go("code");
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (view === "app") return <>{children}</>;
  return (
    <div className="authScene">
      <div className="haze" />
      <div className="headlights" />
      <div className="heroCopy">
        <div className="authBrand">
          <i />
          DHUNDH
        </div>
        <div className="slogan">
          <h1>
            See beyond
            <br />
            the <em>fog.</em>
          </h1>
          <p>
            Intelligent highway visibility forecasts
            <br />
            for smarter winter journeys.
          </p>
        </div>
        <div className="geo">
          <Navigation /> 27° 42′ N &nbsp; · &nbsp; 76° 12′ E <span />
        </div>
      </div>
      <div className="authSide">
        <div className="authPanel">
          {view === "loading" ? (
            <div role="status">
              <LoaderCircle className="spin" /> Restoring session…
            </div>
          ) : (
            <>
              <h2>{titles[step]}</h2>
              <p>
                {login
                  ? "Sign in to continue your journey."
                  : register
                    ? "Set up your DHUNDH account."
                    : otp
                      ? (step === "code"
                          ? "If eligible, a code was sent to "
                          : "Enter the six-digit code sent to ") + masked
                      : reset
                        ? "Choose a new password for your account."
                        : "Enter your email or phone to request a code."}
              </p>
              {mock && (
                <div className="mockLabel">
                  LOCAL MOCK · No real credentials or messages
                </div>
              )}
              {!ready && (
                <div className="mockLabel">
                  Sign-in not configured · Guest access available
                </div>
              )}
              <fieldset disabled={busy}>
                {(login || register) && (
                  <>
                    <button
                      className="googleBtn"
                      disabled={!google}
                      title={!google ? "Google sign-in is not configured" : ""}
                      onClick={() => run("google")}
                    >
                      <img src="/google-signin.svg" alt="" />
                      Continue with Google
                    </button>
                    <div className="or">or</div>
                  </>
                )}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    run(step);
                  }}
                >
                  {!otp && !reset && (
                    <>
                      <div className="authTabs">
                        {["Email", "Phone"].map((v, i) => (
                          <button
                            key={v}
                            type="button"
                            aria-pressed={phone === !!i}
                            onClick={() => {
                              if (phone !== !!i) {
                                setInput("");
                                setPhone(!!i);
                                setError("");
                              }
                            }}
                          >
                            {i ? <Phone /> : <Mail />}
                            {v}
                          </button>
                        ))}
                      </div>
                      {register && (
                        <label>
                          Full name
                          <span className="entry">
                            <UserRound />
                            <input
                              autoComplete="name"
                              placeholder="Your full name"
                              maxLength={80}
                              required
                              value={name}
                              onChange={(e) => setName(e.target.value)}
                            />
                          </span>
                        </label>
                      )}
                      <label>
                        {phone ? "Phone number" : "Email address"}
                        <span className="entry">
                          {phone ? (
                            <select
                              aria-label="Country code"
                              value={country}
                              onChange={(e) => setCountry(e.target.value)}
                            >
                              {[
                                "+91",
                                "+1",
                                "+44",
                                "+61",
                                "+971",
                                "+977",
                                "+880",
                                "+94",
                                "+65",
                                "+49",
                                "+33",
                                "+81",
                                "+86",
                                "+92",
                                "+975",
                              ].map((v) => (
                                <option key={v}>{v}</option>
                              ))}
                            </select>
                          ) : (
                            <Mail />
                          )}
                          <input
                            type={phone ? "tel" : "email"}
                            required
                            maxLength={phone ? 16 : 254}
                            autoComplete="username"
                            aria-label={
                              phone ? "Phone number" : "Email address"
                            }
                            value={input}
                            onChange={(e) => setInput(e.target.value)}
                            placeholder={
                              phone ? "Phone number" : "you@example.com"
                            }
                          />
                        </span>
                      </label>
                      {phone && !sms && !login && (
                        <p>SMS verification is disabled. Use email instead.</p>
                      )}
                    </>
                  )}
                  {otp && (
                    <>
                      <Otp code={code} set={setCode} />
                      {mock && test && (
                        <div className="mockLabel">
                          Local test code: <b>{test}</b>
                        </div>
                      )}
                      <div className="authRow">
                        <button
                          type="button"
                          onClick={() =>
                            go(step === "code" ? "forgot" : "register")
                          }
                        >
                          Change contact
                        </button>
                        <button
                          type="button"
                          disabled={!!cool}
                          onClick={() => run("resend")}
                        >
                          Resend{cool ? " in " + cool + "s" : " code"}
                        </button>
                      </div>
                    </>
                  )}
                  {(login || register || reset) && (
                    <Password
                      value={password}
                      set={setPassword}
                      current={login}
                    />
                  )}
                  {(register || reset) && (
                    <>
                      <div className="strength">
                        <i style={{ width: strong(password) * 25 + "%" }} />
                      </div>
                      <small>
                        10+ characters with upper and lowercase letters and a
                        number
                      </small>
                      <Password
                        label="Confirm password"
                        value={confirm}
                        set={setConfirm}
                      />
                    </>
                  )}
                  {register && (
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={terms}
                        onChange={(e) => setTerms(e.target.checked)}
                        required
                      />
                      I accept the{" "}
                      <a href="/terms.html" target="_blank" rel="noopener">
                        Terms &amp; Privacy Notice
                      </a>
                    </label>
                  )}
                  {login && (
                    <div className="authRow">
                      <label className="check">
                        <input
                          type="checkbox"
                          checked={remember}
                          onChange={(e) => setRemember(e.target.checked)}
                        />
                        Remember me
                      </label>
                      <button type="button" onClick={() => go("forgot")}>
                        Forgot password?
                      </button>
                    </div>
                  )}
                  {error && (
                    <div role="alert">
                      {error}{" "}
                      {error.includes("restore") && (
                        <button
                          type="button"
                          onClick={() => logout().finally(signInPage)}
                        >
                          Sign out
                        </button>
                      )}
                    </div>
                  )}
                  {note && <div role="status">{note}</div>}
                  <button
                    className="authPrimary"
                    disabled={!ready || (phone && !sms && !login)}
                  >
                    {busy ? (
                      <LoaderCircle className="spin" />
                    ) : login ? (
                      "Sign In"
                    ) : register ? (
                      "Create Account"
                    ) : step === "forgot" ? (
                      "Send code"
                    ) : reset ? (
                      "Reset password"
                    ) : step === "code" ? (
                      "Continue"
                    ) : (
                      "Verify contact"
                    )}
                    {!busy && <ArrowRight />}
                  </button>
                </form>
                {step === "forgot" && (
                  <p>
                    Google sign-in?{" "}
                    <a href="https://accounts.google.com/signin/recovery">
                      Recover your Google account
                    </a>
                  </p>
                )}
                <div className="authSwitch">
                  {login
                    ? "Don’t have an account? "
                    : register
                      ? "Already have an account? "
                      : ""}
                  <button onClick={() => go(login ? "register" : "login")}>
                    {login ? (
                      "Create Account"
                    ) : register ? (
                      "Sign In"
                    ) : (
                      <>
                        <ArrowLeft /> Back to sign in
                      </>
                    )}
                  </button>
                </div>
                <button
                  className="guestBtn"
                  onClick={() => {
                    sessionStorage.setItem("guest", "1");
                    setPassword("");
                    setConfirm("");
                    setCode("");
                    setView("app");
                  }}
                >
                  Continue as Guest <ArrowRight />
                </button>
              </fieldset>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
