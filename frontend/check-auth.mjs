import { chromium } from "playwright";
import assert from "node:assert/strict";
const b = await chromium.launch({ args: ["--enable-unsafe-swiftshader"] });
try {
  const p = await b.newPage({ viewport: { width: 1366, height: 768 } });
  p.setDefaultTimeout(9000);
  const base = "http://localhost:5173/";
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.name));
  const loc = (s) => p.locator(s),
    click = (name) => p.getByRole("button", { name, exact: true }).click(),
    fill = (s, v) => loc(s).fill(v);
  const email = "test" + Date.now() + "@example.test",
    pw = "LocalTesting22";
  const login = async (pass) => {
    await fill("[type=email]", email);
    await fill("[type=password]", pass);
    await click("Sign In");
  };
  const otp = async () => {
    const code = await loc(".mockLabel b").innerText();
    await loc(".digits input").first().pressSequentially(code);
  };
  const menu = async (n) => {
    await click("Open profile");
    await click(n);
  };
  await p.goto(base);
  await loc(".mockLabel").waitFor();
  await p.waitForLoadState("networkidle");
  await p.waitForTimeout(600);
  await p.screenshot({ path: "../docs/login.png" });
  for (const phone of [false, true]) {
    await click("Create Account");
    if (phone) await click("Phone");
    await fill("[autocomplete=name]", "Road tester");
    await fill(
      phone ? "[type=tel]" : "[type=email]",
      phone ? "9" + String(Date.now()).slice(-9) : email,
    );
    await loc("[type=password]").first().fill(pw);
    await loc("[type=password]").last().fill(pw);
    await loc("[type=checkbox]").check();
    await click("Create Account");
    await otp();
    await click("Verify contact");
    await loc("[role=status]").waitFor();
    if (phone) {
      await fill("[type=password]", pw);
      await click("Sign In");
      await menu("Logout");
    }
  }
  await login("wrong");
  await loc("[role=alert]").waitFor();
  await click("Forgot password?");
  await click("Send code");
  await otp();
  await click("Continue");
  await loc("[type=password]")
    .first()
    .fill(pw + "Z");
  await loc("[type=password]")
    .last()
    .fill(pw + "Z");
  await click("Reset password");
  await loc("[role=status]").waitFor();
  await loc("[type=checkbox]").check();
  await login(pw + "Z");
  await loc(".profile").waitFor();
  await p.reload();
  await menu("My Profile");
  await fill(".accountBox input[required]", "Changed name");
  await loc(".accountBox input[type=file]").setInputFiles("../docs/login.png");
  await click("Save changes");
  await loc("[role=status]").waitFor();
  await loc(".portrait").waitFor();
  await click("Close settings");
  await menu("Security Settings");
  await loc(".accountBox input[type=password]")
    .nth(0)
    .fill(pw + "Z");
  await loc(".accountBox input[type=password]")
    .nth(1)
    .fill(pw + "YY");
  await loc(".accountBox input[type=password]")
    .nth(2)
    .fill(pw + "YY");
  await click("Change password");
  await loc(".accountBox [role=status]")
    .getByText("Password changed.")
    .or(p.getByText("Password changed."))
    .first()
    .waitFor();
  await click("Logout from all devices");
  await loc(".authPanel").waitFor();
  await login(pw + "YY");
  await menu("Security Settings");
  await fill(".accountBox input:not([type])", "DELETE");
  await click("Delete account");
  await click("Continue with Google");
  await loc(".profile").waitFor();
  assert.doesNotMatch(await loc(".profile").innerText(), /Changed name/);
  await menu("Logout");
  await p.setViewportSize({ width: 375, height: 812 });
  await loc(".authPanel").waitFor();
  assert(
    await loc(".authScene").evaluate((e) => e.scrollWidth <= e.clientWidth),
  );
  await click("Continue as Guest");
  await loc(".profile").waitFor();
  assert.equal((await p.request.get(base + "api/me")).status(), 401);
  assert.deepEqual(errors, []);
  console.log(
    "PASS: mock registration, OTP, phone login, bad login, reset, session, profile photo, password change, deletion, global logout, simulated Google, mobile guest and protected API",
  );
} finally {
  await b.close();
}
