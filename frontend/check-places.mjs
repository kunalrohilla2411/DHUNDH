import { chromium } from "playwright";
import assert from "node:assert/strict";
const b = await chromium.launch({ args: ["--enable-unsafe-swiftshader"] });
try {
  const p = await b.newPage({
    viewport: { width: 1366, height: 768 },
    permissions: ["geolocation"],
    geolocation: { latitude: 28.046, longitude: 76.11 },
  });
  p.setDefaultTimeout(28000);
  p.on("pageerror", (e) => {
    throw e;
  });
  p.on("console", (m) => {
    if (m.type() === "error") console.log(m.text().slice(0, 180));
  });
  p.on("response", (r) => {
    if (r.url().includes("/api/")) console.log(r.status(), r.url());
  });
  await p.route("**/api/places/config", (r) =>
    r.fulfill({ json: { google: false } }),
  );
  await p.goto(process.env.URL || "http://localhost:5173");
  await p.getByText("Continue as Guest").click();
  const source = p.getByRole("combobox", { name: "Source", exact: true }),
    dest = p.getByRole("combobox", { name: "Destination", exact: true });
  async function choose(input, name) {
    await input.click();
    await input.fill(name);
    await p.locator(".placeMenu [role=option]").first().waitFor();
    if (name === "Narnaul") await p.screenshot({ path: "../docs/search.png" });
    await input.press("ArrowDown");
    const res = p.waitForResponse((r) => r.url().endsWith("route/analyze"));
    await input.press("Enter");
    const response = await res;
    assert.equal(
      response.status(),
      200,
      await response.text().then((t) => t.slice(0, 100)),
    );
    await p.getByText("LIVE MODE", { exact: true }).waitFor();
    await p.waitForTimeout(1200);
    console.log(
      await p.locator(".chart h3").innerText(),
      await p.locator(".metrics").innerText(),
    );
  }
  await choose(source, "Narnaul");
  await choose(dest, "Jaipur");
  await p.screenshot({ path: "../docs/live-route.png" });
  assert.match(await p.locator(".chart h3").innerText(), /NARNAUL → JAIPUR/i);
  await p.getByTitle("Save Source", { exact: true }).click();
  await source.click();
  await p.locator(".placeMenu").getByText(/Saved/).first().waitFor();
  await source.press("Escape");
  const response = p.waitForResponse((r) => r.url().endsWith("route/analyze"));
  await p.getByTitle("Swap source and destination").click();
  await response;
  await p.waitForTimeout(500);
  assert.match(await p.locator(".chart h3").innerText(), /JAIPUR → NARNAUL/i);
  await source.click();
  await p.getByText("Pick on map", { exact: true }).click();
  await p.locator(".map .host").click({ position: { x: 670, y: 340 } });
  await p.waitForResponse((r) => r.url().endsWith("route/analyze"));
  await p.waitForTimeout(500);
  console.log("pin", await source.inputValue());
  await p.getByTitle("Clear Source").click();
  await source.fill("नारनौल");
  await p.locator(".placeMenu [role=option]").first().waitFor();
  assert.match(await p.locator(".placeMenu").innerText(), /Narnaul/);
  await source.press("Escape");
  await source.click();
  const current = p.waitForResponse((r) => r.url().endsWith("route/analyze"));
  await p.getByText("Current location", { exact: true }).click();
  assert.equal((await current).status(), 200);
  await p.waitForTimeout(500);
  assert.equal(await source.inputValue(), "Current location");
  console.log(
    "Saved places, swap, map selection, Hindi search and geolocation passed.",
  );
} finally {
  await b.close();
}
