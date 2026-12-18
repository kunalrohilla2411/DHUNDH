// Runs without a Google key or Google requests; provider responses are fixtures.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const browser = await chromium.launch({
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1366, height: 768 },
  });
  page.setDefaultTimeout(7000);
  const calls = [];
  const demo = JSON.parse(
    await readFile(new URL("./src/demo.json", import.meta.url), "utf8"),
  );
  await page.route("**/api/**", async (r) => {
    const path = new URL(r.request().url()).pathname;
    const data = r.request().postDataJSON();
    if (path.endsWith("/config"))
      return r.fulfill({ json: { google: true, demoKey: true } });
    if (path.endsWith("/reports")) return r.fulfill({ json: [] });
    calls.push({ path, data });
    if (path.endsWith("autocomplete"))
      return r.fulfill({
        json: [
          {
            id: "test-place",
            name: "Narnaul",
            address: "Haryana",
            provider: "google",
          },
        ],
      });
    if (path.endsWith("details"))
      return r.fulfill({
        json: {
          id: "test-place",
          name: "Narnaul",
          lat: 28.04,
          lng: 76.1,
          provider: "google",
        },
      });
    assert.equal(data.provider, "google");
    return r.fulfill({
      json: {
        ...demo,
        labels: [
          "Narnaul",
          "Km 45",
          "Km 90",
          "Km 135",
          "Km 180",
          "Km 225",
          "Delhi",
        ],
        provider: "google",
        source: "Open-Meteo / Google Maps",
        fetched: Date.now() / 1000,
      },
    });
  });
  await page.goto(process.env.URL || "http://localhost:5173");
  await page.getByText("Continue as Guest").click();
  await page.locator(".providerChoice").waitFor();
  const input = page.getByRole("combobox", { name: "Source", exact: true });
  await input.fill("Na");
  await page.waitForTimeout(600);
  assert.equal(calls.length, 0);
  await input.fill("Nar");
  await page.waitForTimeout(250);
  await input.fill("Narnaul");
  await page.waitForTimeout(350);
  assert.equal(calls.length, 0);
  await page.getByRole("option", { name: /Narnaul/ }).click();
  await page.locator(".profileView").waitFor();
  assert.equal(calls.length, 3);
  assert.equal(calls[0].data.token, calls[1].data.token);
  assert.equal(await page.locator(".maplibregl-map").count(), 0);
  await page.locator(".providerChoice").click();
  await page.locator(".maplibregl-map").waitFor();
  console.log(
    "Passed: minimum length, debounce, session, private route profile and fallback",
  );
} finally {
  await browser.close();
}
