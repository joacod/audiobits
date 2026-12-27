import { offlineRenderer } from "../../scripts/acoustics";
import { controlStates } from "../../scripts/control-states";
import manifest from "../../packages/audiobits/package.json" with { type: "json" };
import { requireOfflineCheckpoints } from "./offline-capabilities";
import { test, expect } from "@playwright/test";
import { resolve } from "node:path";
interface Measurements {
  peak: number;
  energy: number;
  tail: number;
  onset: number;
  maxDelta: number;
  finished: number;
}
interface Checks {
  signal(count: number, action?: "cancel"): Promise<Measurements>;
  stopSignal(): Promise<{
    energy: number;
    releaseEnergy: number;
    late: number;
    delta: number;
  }>;
  scheduledReleaseSignal(fallback: boolean): Promise<number[]>;
  detuneSignal(): Promise<{
    neutralDifference: number;
    nativeDifference: number;
    fallbackDifference: number;
    audibleDifference: number;
    tailEnergy: number;
  }>;
  lifecycle(): Promise<unknown>;
}

test("Native offline signal, overlap and cancellation", async ({
  page,
  browser,
  browserName,
}) => {
  console.log(`Audio checks: ${browserName} ${browser.version()}`);
  await page.goto("http://127.0.0.1:4173");
  await page.addScriptTag({
    path: resolve(
      "node_modules/.cache/audiobits-audio-tests/audio-harness.iife.js",
    ),
  });
  const output = await page.evaluate(async () => {
    const checks = (globalThis as unknown as { audioChecks: Checks })
      .audioChecks;
    return {
      single: await checks.signal(1),
      eight: await checks.signal(8),
      cancelled: await checks.signal(1, "cancel"),
    };
  });
  console.log(JSON.stringify(output));
  expect(output.single.energy).toBeGreaterThan(0.1);
  expect(output.single.peak).toBeGreaterThan(0.01);
  expect(output.single.peak).toBeLessThan(0.1);
  expect(output.eight.peak).toBeLessThan(1);
  expect(output.eight.peak).toBeCloseTo(output.single.peak * 8, 4);
  expect(output.single.onset).toBe(0);
  expect(output.single.tail).toBeLessThan(1e-6);
  expect(output.cancelled.energy).toBe(0);
});

test("native offline release during attack fades to silence", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:4173");
  await requireOfflineCheckpoints(page);
  await page.addScriptTag({
    path: resolve(
      "node_modules/.cache/audiobits-audio-tests/audio-harness.iife.js",
    ),
  });
  const output = await page.evaluate(() =>
    (globalThis as unknown as { audioChecks: Checks }).audioChecks.stopSignal(),
  );
  expect(output.energy).toBeGreaterThan(0);
  expect(output.releaseEnergy).toBeGreaterThan(0.0001);
  expect(output.late).toBe(0);
  expect(output.delta).toBeLessThan(0.001);
});

test("scheduled release preserves attack, decay, live controls and tails with earlier overrides", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:4173");
  await requireOfflineCheckpoints(page);
  await page.addScriptTag({
    path: resolve(
      "node_modules/.cache/audiobits-audio-tests/audio-harness.iife.js",
    ),
  });
  const differences = await page.evaluate(async () => {
    const checks = (globalThis as unknown as { audioChecks: Checks })
      .audioChecks;
    return [
      ...(await checks.scheduledReleaseSignal(false)),
      ...(await checks.scheduledReleaseSignal(true)),
    ];
  });
  for (const difference of differences)
    expect(difference).toBeLessThan(0.000001);
});

test("Native lifecycle and simulated failed activation retry", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:4173");
  await page.addScriptTag({
    path: resolve(
      "node_modules/.cache/audiobits-audio-tests/audio-harness.iife.js",
    ),
  });
  await page.evaluate(() => {
    const button = document.createElement("button");
    button.textContent = "Run lifecycle";
    button.onclick = () => {
      const checks = (globalThis as unknown as { audioChecks: Checks })
        .audioChecks;
      void checks
        .lifecycle()
        .then((result) => {
          button.textContent = JSON.stringify(result);
        })
        .catch((error: Error) => {
          button.textContent = `FAIL: ${error.message}`;
        });
    };
    document.body.append(button);
  });
  const button = page.getByRole("button", { name: "Run lifecycle" });
  await button.click();
  await expect(
    page.getByRole("button", { name: /"state":"disposed"/ }),
  ).toBeVisible();
});

test("actual Chromium autoplay block times out and retries from a gesture", async ({
  browserName,
}) => {
  test.skip(
    browserName !== "chromium",
    "Chromium-specific autoplay launch policy",
  );
  const { chromium } = await import("@playwright/test");
  const { readFile } = await import("node:fs/promises");
  const browser = await chromium.launch({
    args: ["--autoplay-policy=document-user-activation-required"],
  });
  try {
    const page = await browser.newPage();
    await page.route("**/audio-harness.js", async (route) => {
      await route.fulfill({
        contentType: "text/javascript",
        body: await readFile(
          resolve(
            "node_modules/.cache/audiobits-audio-tests/audio-harness.iife.js",
          ),
          "utf8",
        ),
      });
    });
    await page.route("**/autoplay.html", async (route) => {
      await route.fulfill({
        contentType: "text/html",
        body: `<!doctype html><title>Activation test</title><p id="result">Starting</p><button id="retry">Retry activation</button><script src="/audio-harness.js"></script><script>
      blockedActivation().then(result => document.querySelector('#result').textContent = JSON.stringify(result));
      document.querySelector('#retry').onclick = () => retryActivation().then(result => document.querySelector('#result').textContent = JSON.stringify(result)).catch(error => document.querySelector('#result').textContent = 'FAIL: ' + error.message);
    </script>`,
      });
    });
    await page.goto("http://127.0.0.1:4173/autoplay.html");
    await expect(page.locator("#result")).toHaveText(
      JSON.stringify({
        rejected: true,
        state: "suspended",
        nativeState: "suspended",
        counts: { active: 0, retiring: 0 },
      }),
    );
    await page.getByRole("button", { name: "Retry activation" }).click();
    await expect(page.locator("#result")).toHaveText(
      JSON.stringify({
        state: "disposed",
        nativeState: "closed",
        counts: { active: 0, retiring: 0 },
      }),
    );
  } finally {
    await browser.close();
  }
});

// Missing native contract: a live offset must not cancel an authored pitch ramp.
test("independent detune preserves contours, neutral sound, smooth retargeting and scheduled tails", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:4173");
  await requireOfflineCheckpoints(page);
  await page.addScriptTag({
    path: resolve(
      "node_modules/.cache/audiobits-audio-tests/audio-harness.iife.js",
    ),
  });
  const result = await page.evaluate(() =>
    (
      globalThis as unknown as { audioChecks: Checks }
    ).audioChecks.detuneSignal(),
  );
  expect(result.neutralDifference).toBe(0);
  expect(result.nativeDifference).toBeLessThan(1e-6);
  expect(result.fallbackDifference).toBeLessThan(1e-6);
  expect(result.audibleDifference).toBeGreaterThan(0.01);
  expect(result.tailEnergy).toBeGreaterThan(0.001);
});

// The aggregate runtime checks do not exercise the per-state analysis report.
test("offline reports cover control combinations, seeded noise and scheduled tails", async ({
  browser,
  page,
}) => {
  const render = await offlineRenderer(page, browser.version());
  const recipe = {
    schemaVersion: 1,
    kind: "one-shot",
    duration: 0.2,
    parameters: {
      pitch: { min: 0, max: 1, default: 0.4, mode: "play" },
      level: { min: 0, max: 1, default: 0.5, mode: "play" },
    },
    layers: [
      {
        id: "tone",
        source: {
          type: "oscillator",
          waveform: "sine",
          frequency: { control: "pitch", range: [100, 5000], scale: "linear" },
        },
        gainDb: { control: "level", range: [-24, -6], scale: "linear" },
        envelope: { attack: 0.04, decay: 0, sustain: 1, release: 0.05 },
      },
    ],
  } as const;
  const states = controlStates(recipe);
  expect(states).toHaveLength(9);
  for (const parameters of states) {
    const result = await render({ recipe, parameters, sampleRate: 44100 });
    const { pitch, level } = result.parameters;
    expect(result.rendererVersion).toBe(browser.version());
    expect(result.runtimeVersion).toBe(manifest.version);
    expect(result.parameters).toEqual({
      pitch: 0.4,
      level: 0.5,
      ...parameters,
    });
    expect(result.spectrum!.centroidHz).toBeCloseTo(100 + 4900 * pitch, 0);
    expect(result.peakDbfs).toBeCloseTo(-12 - 3.01 - 24 + 18 * level, 1);
    expect(result.attackSeconds).toBeCloseTo(0.036, 2);
    expect(result.renderSeconds).toBeCloseTo(0.25 + 512 / 44100, 5);
    // The final 5 ms output fade multiplies the linear release. The last
    // above-threshold sample lies within half a sine period of crossing.
    const ratio = 0.001 / 10 ** (result.peakDbfs! / 20);
    const crossing = 0.05 - Math.sqrt(ratio * 0.05 * 0.005);
    expect(result.tailSeconds).toBeLessThanOrEqual(crossing + 1 / 44100);
    expect(result.tailSeconds).toBeGreaterThan(
      crossing - 0.5 / (100 + 4900 * pitch) - 1 / 44100,
    );
    expect(result.warnings).toEqual([]);
  }
  const noise = {
    schemaVersion: 1,
    kind: "sustained",
    layers: [
      {
        ...recipe.layers[0],
        gainDb: -6,
        source: { type: "noise", color: "white" },
      },
    ],
  };
  const a = await render({ recipe: noise, seed: 0 });
  const replay = await render({ recipe: noise, seed: 0 });
  const b = await render({ recipe: noise, seed: 0xffffffff });
  expect(a.spectrum!.centroidHz).toBeCloseTo(replay.spectrum!.centroidHz, 3);
  expect(a.peakDbfs).toBeCloseTo(replay.peakDbfs!, 5);
  expect(a.spectrum!.centroidHz).not.toBeCloseTo(b.spectrum!.centroidHz, 3);
  expect(a.spectrum!.spreadHz).toBeGreaterThan(6000);
  expect(a.spectrum!.flatness).toBeGreaterThan(0.9);
  // Sustained Stop fades the envelope and output together.
  const threshold = 0.05 * (1 - Math.sqrt(0.001 / 10 ** (a.peakDbfs! / 20)));
  expect(a.tailSeconds).toBeCloseTo(threshold, 3);
  const delay = { type: "delay", time: 0.2, mix: 0.5 };
  const wet = await render({ recipe: { ...noise, effects: [delay] } });
  expect(wet.tailSeconds).toBeCloseTo(0.25, 2);
  expect(wet.truncated).toBe(false);
  const long = await render({
    recipe: { ...noise, effects: [{ ...delay, time: 1, feedback: 0.8 }] },
  });
  expect(long.renderSeconds).toBe(12);
  expect(long.warnings).toContain("window-limit");
  await expect(render({ recipe, parameters: { pitch: 2 } })).rejects.toThrow(
    /control/,
  );
});
