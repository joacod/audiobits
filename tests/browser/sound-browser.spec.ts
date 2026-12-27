import { expect, test } from "@playwright/test";
import { instrument, probe } from "./experience-probe";

const path = "/catalog/browse";
test("selection cancels a pending start without replay on return", async ({
  page,
}) => {
  await instrument(page, "held", path);
  const play = page.getByRole("button", { name: "Play", exact: true });
  await expect(play).toBeEnabled();
  expect((await probe(page)).contexts).toEqual([]);
  await page.keyboard.press("Space");
  await expect(
    page.getByRole("button", { name: "Stop", exact: true }),
  ).toBeVisible();
  await page.keyboard.press("j");
  await page.evaluate(() =>
    (
      window as unknown as { thrusterProbe: { releaseActivation(): void } }
    ).thrusterProbe.releaseActivation(),
  );
  await expect
    .poll(async () => (await probe(page)).contexts)
    .toEqual(["running"]);
  expect((await probe(page)).sources).toBe(0);
});

test("one audition engine retains edits, cuts tails and bounds holds and repetitions", async ({
  page,
}, info) => {
  await instrument(page, "normal", path);
  const queue = page.locator(".sound-queue button");
  await expect(queue).toHaveCount(44);
  const play = page.getByRole("button", { name: "Play", exact: true });
  await expect(play).toBeEnabled();
  await page.screenshot({ path: info.outputPath("browse.png") });
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("3");
  const seed = page.getByRole("spinbutton", { name: "Seed" });
  await seed.fill("197");
  await seed.press("ArrowUp");
  await expect(seed).toHaveValue("198");
  await play.click();
  await expect.poll(async () => (await probe(page)).sources).toBeGreaterThan(0);
  await page.keyboard.press("j");
  await expect.poll(async () => (await probe(page)).ownedSources).toBe(0);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.keyboard.press("Space");
  await expect(page.locator(".audition [role=status]").first()).toContainText(
    "running",
  );
  const estimates = page.getByRole("group", { name: "Live estimates" });
  await expect(estimates).toContainText(/-?\d+\.\d dBFS/);
  await expect(estimates.locator("dd")).toHaveText([
    /dBFS$/,
    /ms$/,
    /Hz$/,
    /%$/,
  ]);
  await expect(page.locator(".audition canvas")).toHaveAttribute(
    "data-peak",
    "0",
  );
  await expect(play).toBeVisible();
  await expect(estimates).toContainText(/\d+ ms/);
  await page.keyboard.press("k");
  await expect(estimates.locator("dd")).toHaveText([
    "N/A",
    "N/A",
    "N/A",
    "N/A",
  ]);
  await expect(seed).toHaveValue("198");
  await expect(page.getByRole("slider", { name: "intensity" })).toHaveValue(
    "1",
  );
  await page.getByLabel("Copy impact code").click();
  const copied = () =>
    page.evaluate(
      () => (window as unknown as { copiedSource: string }).copiedSource,
    );
  expect(await copied()).toContain('parameters: {"intensity":1}, seed: 198');
  await page.locator(".recipe-tools summary").click();
  await page.getByText("Edit recipe", { exact: true }).click();
  const editor = page.getByRole("textbox", { name: "impact recipe JSON" });
  const original = JSON.parse(await editor.inputValue());
  const apply = page.getByRole("button", { name: "Apply impact recipe" });
  await editor.fill("{}");
  await editor.press("j");
  await apply.click();
  await expect(page.locator(".recipe-tools [role=alert]")).toContainText(
    "Not applied",
  );
  original.parameters.intensity.default = 0.87;
  await editor.fill(JSON.stringify(original));
  await apply.click();
  await page.getByLabel("Copy impact recipe").click();
  expect(JSON.parse(await copied())).toEqual(original);
  await queue.first().click();
  await page.keyboard.press("l");
  const before = (await probe(page)).sources;
  await page.keyboard.press("Space");
  await expect
    .poll(async () => (await probe(page)).sources)
    .toBeGreaterThan(before);
  await expect(play).toBeVisible();
  const repeated = (await probe(page)).sources - before;
  await page.keyboard.press("l");
  await page.keyboard.press("Space");
  await expect(play).toBeVisible();
  expect(repeated).toBe(3 * ((await probe(page)).sources - before - repeated));
  await page.getByRole("button", { name: "Play on select" }).click();
  await page.keyboard.press("j");
  await expect(page.getByRole("slider", { name: "intensity" })).toHaveValue(
    "0.87",
  );
  await page.keyboard.press("j");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowUp");
  await expect(page.locator(".audition [role=status]").first()).toContainText(
    "running",
  );
  await page.evaluate(() =>
    window.dispatchEvent(
      new PageTransitionEvent("pagehide", { persisted: true }),
    ),
  );
  await expect.poll(async () => (await probe(page)).ownedSources).toBe(0);
  await page.evaluate(() =>
    window.dispatchEvent(
      new PageTransitionEvent("pageshow", { persisted: true }),
    ),
  );
  await expect(play).toBeVisible();
  expect((await probe(page)).contexts).toEqual(["running"]);
  await page.getByRole("link", { name: /Sound covers/ }).click();
  await expect
    .poll(async () => await probe(page))
    .toMatchObject({ contexts: ["closed"], connected: 0 });
});

test("mobile filters and parent sources stay usable", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await instrument(page, "normal", path);
  await expect(
    page.getByRole("button", { name: "Play", exact: true }),
  ).toBeEnabled();
  await page.keyboard.press("/");
  await page.keyboard.type("snare");
  await expect(page.locator(".sound-queue button")).toHaveCount(1);
  await expect(page.locator(".catalog-adoption")).toContainText(
    "audiobits/rock-drum-kit",
  );
  await expect(page.locator(".catalog-usage pre")).toContainText(
    "import { rockSnare }",
  );
  await page.getByRole("searchbox").fill("wood echo");
  for (const [label, value] of Object.entries({
    Function: "foley",
    Domain: "solid",
    Role: "echo",
    Material: "wood",
    Playback: "one-shot",
    Timbre: "warmth",
    Tag: "sonar",
  }))
    await page.getByLabel(label, { exact: true }).selectOption(value);
  await expect(page.locator(".sound-queue button")).toHaveCount(1);
  await page.getByLabel("Material", { exact: true }).selectOption("glass");
  await expect(page.locator(".sound-queue button")).toHaveCount(0);
  await page.getByLabel("Material", { exact: true }).selectOption("wood");
  await page
    .getByLabel("Category", { exact: true })
    .selectOption("Experience part");
  await page
    .locator(".sound-queue button")
    .filter({ hasText: "Wood Echo" })
    .click();
  await expect(page.locator(".catalog-usage pre")).toContainText(
    'import { woodEcho } from "./sounds/experiences/echo-probe/recipe"',
  );
  await page.screenshot({ path: info.outputPath("mobile.png") });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect.poll(async () => (await probe(page)).sources).toBeGreaterThan(0);
});

test("production does not serve the local queue or accept review requests", async ({
  request,
}) => {
  const url = "http://127.0.0.1:3100/triage";
  const headers = {
    "x-audiobits-triage": "1",
    origin: "http://127.0.0.1:3100",
  };
  for (const endpoint of [url, url + "/data"]) {
    const response = await request.get(endpoint, { headers, maxRedirects: 0 });
    expect(response.status()).toBe(404);
  }
  const write = await request.post(url + "/data", {
    headers,
    data: {},
    maxRedirects: 0,
  });
  expect(write.status()).toBe(404);
});
