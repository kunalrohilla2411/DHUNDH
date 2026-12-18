// Exercise the installed Amplify redirect implementation against intercepted endpoints only.
import { createServer } from "vite";
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
const root = "http://localhost:5189/";
Object.assign(process.env, {
  VITE_MOCK_AUTH: "0",
  VITE_COGNITO_USER_POOL_ID: "ap-south-1_fixture",
  VITE_AWS_REGION: "ap-south-1",
  VITE_COGNITO_CLIENT_ID: "fixture",
  VITE_COGNITO_DOMAIN: "fixture.invalid",
  VITE_AUTH_GOOGLE: "1",
  VITE_AUTH_REDIRECT_URL: root,
  VITE_AUTH_LOGOUT_URL: root,
  VITE_API_URL: "",
});
const server = await createServer({
  envDir: false,
  server: { port: 5189, strictPort: true },
  cacheDir: "node_modules/.oauth-test",
});
await server.listen();
const browser = await chromium.launch();
try {
  const p = await browser.newPage();
  let challenge,
    exchanged = false;
  const payload = {
    username: "Google_fixture",
    sub: "fixture",
    iat: Math.floor(Date.now() / 1000),
    exp: Math.floor(Date.now() / 1000) + 900,
  };
  const dummy =
    "e30." +
    Buffer.from(JSON.stringify(payload)).toString("base64url") +
    ".fixture";
  await p.route("https://fixture.invalid/**", async (r) => {
    const url = new URL(r.request().url()),
      q = url.searchParams;
    if (url.pathname === "/oauth2/authorize") {
      assert.equal(q.get("identity_provider"), "Google");
      assert.equal(q.get("response_type"), "code");
      assert.equal(q.get("code_challenge_method"), "S256");
      assert.equal(q.get("redirect_uri"), root);
      challenge = q.get("code_challenge");
      return r.fulfill({
        status: 302,
        headers: {
          location:
            root + "?code=test&state=" + encodeURIComponent(q.get("state")),
        },
      });
    }
    const body = new URLSearchParams(r.request().postData());
    assert.equal(
      createHash("sha256")
        .update(body.get("code_verifier"))
        .digest("base64url"),
      challenge,
    );
    exchanged = true;
    return r.fulfill({
      json: {
        access_token: dummy,
        id_token: dummy,
        refresh_token: "fixture",
        token_type: "Bearer",
        expires_in: 900,
      },
    });
  });
  await p.route("**/api/**", (r) =>
    r.fulfill({
      json: r.request().url().endsWith("/me")
        ? {
            sub: "fixture",
            profile: { name: "Fixture user", vehicle: "SUV / Car" },
            data: { journeys: [], history: [] },
          }
        : [],
    }),
  );
  await p.goto(root);
  await p.getByText("Continue with Google").click();
  await p.locator(".profile").waitFor({ timeout: 12000 });
  assert.ok(exchanged);
  assert.equal(p.url(), root);
  assert.equal(
    await p.evaluate(() =>
      Object.keys(localStorage).some((k) => k.endsWith(".accessToken")),
    ),
    false,
  );
  console.log(
    "PASS: Amplify Google redirect, code callback, PKCE, session-only tokens (intercepted IdP and API)",
  );
} finally {
  await browser.close();
  await server.close();
}
