import { chromium } from "playwright";
const b = await chromium.launch({ args: ["--enable-unsafe-swiftshader"] });
const p = await b.newPage({ viewport: { width: 1366, height: 768 } });
p.on("pageerror", (e) => {
  throw e;
});
p.on("console", (m) => {
  if (m.type() === "error")
    (() => {
      throw Error(m.text().slice(0, 150));
    })();
});
await p.goto(process.env.URL || "http://localhost:5173");
await p.getByText("Continue as Guest").click();
await p.waitForTimeout(2200);
if (!process.env.SKIP_SCREENSHOTS) await p.screenshot({ path: "../docs/dashboard.png" });
import assert from "node:assert/strict";
p.setDefaultTimeout(8000);
assert.equal(await p.locator(".tag:visible").count(), 7);
await p.getByText("Neemrana •", { exact: false }).first().click();
assert.match(await p.locator(".details").innerText(), /ETA/);
const box = await p.locator(".plot").boundingBox();
await p.mouse.move(box.x + (box.width * 5) / 18, box.y + 20);
await p.mouse.down();
await p.mouse.move(box.x + (box.width * 12) / 18, box.y + 20, { steps: 5 });
await p.mouse.up();
assert.match(await p.locator(".metrics").innerText(), /15/);
await p.getByTitle("Play journey simulation").click();
await p.waitForTimeout(1200);
await p.getByTitle("Pause").click();
console.log(await p.locator(".simulation").innerText());
await p.getByTitle("End", { exact: true }).click();
for (const title of ["Zoom in", "Zoom out", "Fit route"])
  await p.getByTitle(title, { exact: true }).click();
await p.getByText("3D", { exact: true }).click();
await p.waitForTimeout(500);
await p.getByTitle("Reset map").click();
await p.getByText("Visibility", { exact: true }).first().click();
await p.getByText("Thermal", { exact: true }).click();
await p.getByText("Satellite", { exact: true }).click();
await p.locator(".mapmsg").click();
await p.getByText("Fog Density", { exact: true }).click();
await p.locator("nav button").nth(2).click();
await p.locator("table tbody tr").first().waitFor();
await p.locator("article h3 button").click();
await p.locator("nav button").nth(3).click();
await p.locator("article > select").selectOption("2");
assert.equal(await p.locator("article .report").count(), 1);
await p.locator("article h3 button").click();
await p.getByTitle("Save route").click();
await p.getByText("Reanalyze").click();
await p.locator(".shade").waitFor({ state: "hidden" });
await p.locator(".mode").click();
await p.getByText("LIVE MODE", { exact: true }).waitFor({ timeout: 30000 });
console.log("Live", await p.locator(".metrics").innerText());
const date = p.locator('input[type="date"]');
const clock = p.locator('input[type="time"]');
const today = await date.getAttribute("min");
const last = await date.getAttribute("max");
assert.equal(Date.parse(last) - Date.parse(today), 45 * 86400000);
await date.fill(today);
const previous = await clock.inputValue();
await clock.fill("00:00");
assert.equal(await clock.inputValue(), previous);
await date.fill(last);
const latest = await clock.getAttribute("max");
assert.ok(latest);
await clock.fill(latest);
const analyzed = p.waitForResponse((r) => r.url().endsWith("/route/analyze"));
await p.locator(".analyze").click();
assert.equal((await analyzed).status(), 200);
await p.getByText("HISTORY MODE", { exact: true }).waitFor();
assert.equal(await p.locator(".plot").getAttribute("aria-valuemax"), "0");
await p.locator("nav button").nth(2).click();
await p.getByText(/Archive estimates are not forecasts/).waitFor();
await p.locator("article h3 button").click();
await p.locator(".mode").click();
await p.getByText("DEMO MODE", { exact: true }).waitFor();
for (const [width, height] of [
  [2048, 1152],
  [1920, 1080],
  [1536, 864],
  [1440, 900],
  [390, 844],
]) {
  await p.setViewportSize({ width, height });
  await p.waitForTimeout(450);
  assert.equal(await p.locator(".tag:visible").count(), 7);
  assert.equal(
    await p.evaluate(() => document.documentElement.scrollWidth),
    width,
  );
  console.log(
    width,
    await p.evaluate(() => [
      document.body.scrollWidth,
      document.body.scrollHeight,
    ]),
    await p.locator(".tag:visible").count(),
  );
  if (!process.env.SKIP_SCREENSHOTS && (width === 390 || width === 2048))
    await p.screenshot({
      path: "../docs/view-" + width + ".png",
      fullPage: true,
    });
}
await b.close();
