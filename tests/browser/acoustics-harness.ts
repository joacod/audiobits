import { validateRecipe } from "../../packages/audiobits/src/index";
import { compile } from "../../packages/audiobits/src/compiler/plan";
import { createGraph } from "../../packages/audiobits/src/compiler/graph";
import { version } from "../../packages/audiobits/package.json";
import { measureSignal } from "../../scripts/signal";
import { waitForCleanup } from "./offline-cleanup";

export interface RenderInput {
  recipe: unknown;
  parameters?: Record<string, number>;
  seed?: number;
  sampleRate?: 44100 | 48000;
}

export async function renderAcoustics({
  recipe: input,
  parameters,
  seed = 42,
  sampleRate = 48000,
}: RenderInput) {
  const checked = validateRecipe(input);
  if (!checked.ok || (sampleRate !== 44100 && sampleRate !== 48000))
    throw new Error("Invalid offline input");
  const recipe = checked.recipe;
  const plan = compile(recipe, parameters, seed);
  const gateSeconds = recipe.kind === "sustained" ? 2 : recipe.duration;
  // Use the compiler's finite lifetime calculation for sizing only. Schedule
  // the actual sustained graph's release on the audio clock.
  const lifetime =
    recipe.kind === "sustained"
      ? compile(
          { ...recipe, kind: "one-shot", duration: gateSeconds },
          parameters,
          seed,
        ).lifetime
      : plan.lifetime;
  const frames = Math.min(
    12 * sampleRate,
    Math.ceil(lifetime * sampleRate) + 512,
  );
  const truncated = frames < Math.ceil(lifetime * sampleRate) + 512;
  const context = new OfflineAudioContext(2, frames, sampleRate);
  const master = context.createGain();
  master.gain.value = 10 ** (-12 / 20);
  master.connect(context.destination);
  let finished = 0;
  let graph;
  try {
    graph = createGraph(context, master, plan, 0, 0, 0, () => {
      finished++;
    });
    if (recipe.kind === "sustained") graph.stop(undefined, gateSeconds);
    const buffer = await context.startRendering();
    if (truncated) graph.finish();
    await waitForCleanup(() => finished === 1);
    const metrics = measureSignal(
      [buffer.getChannelData(0), buffer.getChannelData(1)],
      sampleRate,
      gateSeconds,
    );
    if (truncated) metrics.warnings.push("window-limit");
    return {
      runtimeVersion: version,
      renderer: "Chromium OfflineAudioContext" as const,
      sampleRate,
      masterGainDb: -12 as const,
      gainDb: 0 as const,
      pan: 0 as const,
      seed,
      parameters: plan.controls,
      gateSeconds,
      renderSeconds: frames / sampleRate,
      truncated,
      ...metrics,
    };
  } finally {
    graph?.finish();
    master.disconnect();
  }
}

Object.assign(globalThis, { renderAcoustics });
