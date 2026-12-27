import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import type {
  RenderInput,
  renderAcoustics,
} from "../tests/browser/acoustics-harness.ts";

// Only the trusted checkout bundles the browser harness. The page never
// navigates to a consumer site or evaluates caller-supplied source.
export async function offlineRenderer(page: Page, rendererVersion: string) {
  const bundle = await build({
    entryPoints: [
      fileURLToPath(
        new URL("../tests/browser/acoustics-harness.ts", import.meta.url),
      ),
    ],
    bundle: true,
    write: false,
    platform: "browser",
    target: "es2022",
  });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  return async (input: RenderInput) => ({
    rendererVersion,
    ...(await page.evaluate(
      (data) =>
        (
          globalThis as unknown as { renderAcoustics: typeof renderAcoustics }
        ).renderAcoustics(data),
      input,
    )),
  });
}
