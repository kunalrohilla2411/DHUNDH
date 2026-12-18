import { Amplify } from "aws-amplify";
import "aws-amplify/auth/enable-oauth-listener";
import * as auth from "aws-amplify/auth";
import { cognitoUserPoolsTokenProvider } from "aws-amplify/auth/cognito";
import { defaultStorage } from "aws-amplify/utils";

const env = import.meta.env,
  pool = env.VITE_COGNITO_USER_POOL_ID,
  client = env.VITE_COGNITO_CLIENT_ID,
  domain = env.VITE_COGNITO_DOMAIN;
export const mock =
  import.meta.env.DEV &&
  env.VITE_MOCK_AUTH === "1" &&
  !pool &&
  !env.VITE_API_URL &&
  ["localhost", "127.0.0.1"].includes(location.hostname);
export const ready =
  mock || !!(pool && client && pool.startsWith(env.VITE_AWS_REGION + "_"));
export const sms = mock || env.VITE_AUTH_SMS === "1";
export const google =
  mock || !!(ready && domain && env.VITE_AUTH_GOOGLE === "1");
const sessionStore = {
  async getItem(k: string) {
    return sessionStorage.getItem(k);
  },
  async setItem(k: string, v: string) {
    sessionStorage.setItem(k, v);
  },
  async removeItem(k: string) {
    sessionStorage.removeItem(k);
  },
  async clear() {
    for (const k of Object.keys(sessionStorage))
      if (k.startsWith("CognitoIdentityServiceProvider." + client + "."))
        sessionStorage.removeItem(k);
  },
};
const flag = "dhundh.remember." + client;
function remember(on: boolean) {
  if (on) localStorage.setItem(flag, "1");
  else localStorage.removeItem(flag);
  if (!mock)
    cognitoUserPoolsTokenProvider.setKeyValueStorage(
      on ? defaultStorage : sessionStore,
    );
}
if (ready && !mock) {
  Amplify.configure({
    Auth: {
      Cognito: {
        userPoolId: pool,
        userPoolClientId: client,
        ...(google
          ? {
              loginWith: {
                oauth: {
                  domain,
                  scopes: [
                    "openid",
                    "email",
                    "profile",
                    "aws.cognito.signin.user.admin",
                  ],
                  redirectSignIn: [env.VITE_AUTH_REDIRECT_URL],
                  redirectSignOut: [env.VITE_AUTH_LOGOUT_URL],
                  responseType: "code",
                },
              },
            }
          : {}),
      },
    },
  });
  remember(localStorage.getItem(flag) === "1");
}
export type Profile = {
  name: string;
  home: string;
  unit: "C" | "F";
  vehicle: string;
  alerts: boolean;
  community: boolean;
};
export type Account = {
  sub: string;
  email: string;
  phone: string;
  google: boolean;
  authTime: number;
  hasPhoto: boolean;
  profile: Profile;
  data: Record<string, any[]>;
};
export let account: Account | null = null;
const devToken = "dhundh.dev.session";
let activeDevToken: string | null = null;
async function token() {
  if (mock) {
    const key =
      sessionStorage.getItem(devToken) || localStorage.getItem(devToken);
    if (account && key && key !== activeDevToken) {
      location.reload();
      throw Error("Account changed.");
    }
    return key;
  }
  const access = ready
    ? (await auth.fetchAuthSession()).tokens?.accessToken
    : null;
  if (account && access && access.payload.sub !== account.sub) {
    location.reload();
    throw Error("Account changed.");
  }
  return access?.toString();
}
const prefix = (env.VITE_API_URL || "") + "/api/";
export async function request(path: string, method = "GET", body?: unknown) {
  const owner = account?.sub;
  const bearer = await token();
  if (!bearer || account?.sub !== owner) {
    if (owner) expire();
    throw Error("Please sign in again.");
  }
  const file = body instanceof Blob;
  const r = await fetch(prefix + path, {
    method,
    credentials: "omit",
    redirect: "error",
    headers: {
      Authorization: "Bearer " + bearer,
      ...(file
        ? { "Content-Type": body.type }
        : { "Content-Type": "application/json" }),
    },
    body: file ? body : JSON.stringify(body),
  });
  if (!r.ok) {
    if (r.status === 401 && owner) expire();
    throw Error(
      r.status === 403
        ? "Sign in again to continue."
        : r.status === 429
          ? "Slow down and retry in a minute."
          : "Unable to complete request. Check your details and try again.",
    );
  }
  return r;
}
function expire() {
  window.dispatchEvent(new Event("dhundh-expired"));
}
export async function restore() {
  if (!ready || !(await token())) return null;
  if (mock) activeDevToken = (await token()) || null;
  account = (await (await request("me")).json()) as Account;
  return account;
}
export function unit() {
  return account?.profile.unit || "C";
}
export function temp(v: number | null | undefined) {
  return v == null ? "—" : unit() === "C" ? v : Math.round(v * 1.8 + 32);
}
const kind = (k: string) => k.replace("dhundh:", "").replace(":", "-");
export function list(k: string) {
  return account
    ? account.data[kind(k)] || []
    : JSON.parse(localStorage.getItem(k) || "[]");
}
let writes = Promise.resolve();
export function saveList(k: string, items: unknown[]) {
  if (!account) {
    localStorage.setItem(k, JSON.stringify(items));
    return;
  }
  const owner = account,
    key = kind(k);
  owner.data[key] = items.slice(0, 100);
  writes = writes
    .then(async () => {
      if (account === owner)
        await request("me/data/" + key, "PUT", { items: items.slice(0, 100) });
    })
    .catch(() => {
      window.dispatchEvent(new Event("dhundh-unsaved"));
    });
}
export async function logout(all = false, deleted = false) {
  await writes;
  try {
    if (mock && !deleted && (await token()))
      await request(all ? "dev/all" : "dev/logout", "POST", {});
    else if (!mock && ready) await auth.signOut({ global: all });
  } finally {
    localStorage.removeItem(devToken);
    sessionStorage.removeItem(devToken);
    sessionStorage.removeItem("guest");
    account = null;
  }
}
export type Inputs = {
  contact: string;
  password: string;
  name: string;
  code: string;
  remember: boolean;
  old?: string;
};
const pendingKey = "dhundh.pending";
export async function perform(action: string, v: Inputs): Promise<string> {
  if (!ready) throw Error("Sign-in is not configured. Continue as Guest.");
  const { contact: username, password, code: confirmationCode } = v;
  if (action === "login" || action === "google") remember(v.remember);
  if (mock) {
    const r =
      action === "change"
        ? await request("dev/change", "POST", v)
        : await fetch("/api/dev/" + action, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(v),
            redirect: "error",
          });
    const result = await r.json();
    if (!r.ok)
      throw Error(
        typeof result.detail === "string"
          ? result.detail
          : "Authentication failed.",
      );
    if (result.token)
      (v.remember ? localStorage : sessionStorage).setItem(
        devToken,
        result.token,
      );
    return result.testCode || "";
  }
  try {
    const pending = JSON.parse(sessionStorage.getItem(pendingKey) || "{}");
    switch (action) {
      case "google":
        await auth.signInWithRedirect({ provider: "Google" });
        break;
      case "register": {
        const id = crypto.randomUUID();
        await auth.signUp({
          username: id,
          password,
          options: {
            userAttributes: {
              name: v.name,
              ...(username.startsWith("+")
                ? { phone_number: username }
                : { email: username }),
            },
          },
        });
        sessionStorage.setItem(pendingKey, JSON.stringify({ id, username }));
        break;
      }
      case "verify":
        await auth.confirmSignUp({
          username: pending.id,
          confirmationCode,
          options: { forceAliasCreation: false },
        });
        sessionStorage.removeItem(pendingKey);
        break;
      case "resend":
        await auth.resendSignUpCode({ username: pending.id });
        break;
      case "login": {
        const result = await auth.signIn({ username, password });
        if (!result.isSignedIn) throw Error("Sign in incomplete");
        break;
      }
      case "forgot":
        await auth.resetPassword({ username });
        break;
      case "reset":
        await auth.confirmResetPassword({
          username,
          confirmationCode,
          newPassword: password,
        });
        break;
      case "change":
        await auth.updatePassword({
          oldPassword: v.old!,
          newPassword: password,
        });
        break;
    }
  } catch (e) {
    const name = (e as Error).name;
    if (["LimitExceededException", "TooManyRequestsException"].includes(name))
      throw Error("Too many attempts. Please wait and try again.");
    if (
      action === "forgot" &&
      [
        "UserNotFoundException",
        "InvalidParameterException",
        "NotAuthorizedException",
      ].includes(name)
    )
      return "";
    if (name === "ExpiredCodeException")
      throw Error("Code expired. Request a new one.");
    if (name === "CodeMismatchException")
      throw Error("Incorrect verification code.");
    if (["AliasExistsException", "UsernameExistsException"].includes(name))
      throw Error(
        "Cannot verify this contact. Try signing in or recovering your account.",
      );
    throw Error(
      action === "login"
        ? "Check your sign-in details or recover your account."
        : "Unable to continue. Check your details and try again.",
    );
  }
  return "";
}
