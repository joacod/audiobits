// Optional local process. Only this checkout needs Playwright and Chromium.
import { chromium } from "@playwright/test";
import { stdin } from "node:process";
import { offlineRenderer } from "./acoustics.ts";
import manifest from "../packages/audiobits/package.json" with { type: "json" };

let input = "";
for await (const chunk of stdin.setEncoding("utf8")) {
  input += chunk;
  if (input.length > 65536) throw new Error("Oversized request");
}
const { protocol, runtimeVersion, ...settings } = JSON.parse(input);
if (
  protocol !== 1 ||
  (runtimeVersion !== undefined && runtimeVersion !== manifest.version)
)
  throw new Error("Incompatible renderer request");
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const render = await offlineRenderer(page, browser.version());
  const info = {
    protocol,
    schemaVersion: 1,
    runtimeVersion: manifest.version,
    renderer: "Chromium OfflineAudioContext",
    rendererVersion: browser.version(),
  };
  if (!(await page.evaluate(() => typeof OfflineAudioContext === "function")))
    throw new Error("Missing offline audio");
  const response =
    runtimeVersion === undefined
      ? info
      : { ...info, ...(await render(settings)) };
  process.stdout.write(JSON.stringify(response));
} finally {
  await browser.close();
}
