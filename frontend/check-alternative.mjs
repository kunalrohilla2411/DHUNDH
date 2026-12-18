import { chromium } from "playwright";
import assert from "node:assert/strict";
const b = await chromium.launch({ args: ["--enable-unsafe-swiftshader"] });
try {
  const p = await b.newPage({ viewport: { width: 390, height: 844 } });
  p.setDefaultTimeout(30000);
  p.on("pageerror", (e) => {
    throw e;
  });
  await p.route("**/api/places/config", (r) =>
    r.fulfill({ json: { google: false } }),
  );
  await p.goto(process.env.URL || "http://localhost:5173");
  await p.getByText("Continue as Guest").click();
  const input = p.getByRole("combobox", { name: "Destination", exact: true });
  await input.click();
  await input.fill("Udaipur");
  await p.locator(".placeMenu [role=option]").first().waitFor();
  const menu = await p.locator(".placeMenu").boundingBox();
  assert.ok(
    menu.x >= 0 &&
      menu.x + menu.width <= 390 &&
      menu.y >= 0 &&
      menu.y + menu.height <= 844,
  );
  const first = p.waitForResponse((r) => r.url().endsWith("route/analyze"));
  await p.locator(".placeMenu [role=option]").first().click();
  const main = await (await first).json();
  assert.ok(main.alternatives.length > 1);
  const next = p.waitForResponse((r) => r.url().endsWith("route/analyze"));
  await p.getByRole("combobox", { name: "Driving route" }).selectOption("1");
  const alt = await (await next).json();
  assert.notDeepEqual(main.line, alt.line);
  assert.notEqual(main.km, alt.km);
  assert.equal(alt.options[0].coverage, 100);
  assert.ok(alt.recommended !== null);
  console.log("Alternative route", main.km, alt.km, alt.minutes);
} finally {
  await b.close();
}
