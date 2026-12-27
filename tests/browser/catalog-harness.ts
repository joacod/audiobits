import {
  sounds,
  parametersFor,
  type SoundKind,
} from "../../apps/www/lib/gallery";
import { compile } from "../../packages/audiobits/src/compiler/plan";
import { createGraph } from "../../packages/audiobits/src/compiler/graph";
import { require } from "./runtime-harness";

async function catalogSignal(
  rate: number,
  kind: SoundKind,
  control: number,
  seed: number,
  action: "natural" | "early" | "live" | "cancel" = "natural",
) {
  const recipe = sounds[kind];
  async function render(dry = false) {
    const context = new OfflineAudioContext(1, rate * 2, rate);
    const plan = compile(recipe, parametersFor(recipe, control), seed);
    const graph = createGraph(
      context,
      context.destination,
      dry ? { ...plan, effectChain: [] } : plan,
      0.05,
      -12,
      0,
      () => {},
    );
    if (action === "cancel") graph.stop();
    const pauses: Promise<void>[] = [];
    if (action === "early")
      pauses.push(
        context.suspend(0.07).then(() => {
          graph.stop();
          return context.resume();
        }),
      );
    else if (recipe.kind === "sustained" && action !== "cancel") {
      if (action === "live")
        for (const [time, value] of [
          [0.3, 1],
          [0.32, 0],
          [0.34, 0.75],
          [0.6, 0.2],
        ])
          pauses.push(
            context.suspend(time).then(() => {
              graph.set(parametersFor(recipe, value));
              return context.resume();
            }),
          );
      pauses.push(
        context.suspend(1.2).then(() => {
          graph.stop();
          return context.resume();
        }),
      );
    }
    const rendering = context.startRendering();
    await Promise.all(pauses);
    const data = (await rendering).getChannelData(0);
    if ("ended" in graph) await graph.ended;
    return data;
  }
  const managed = await render(),
    replay = await render();
  // Chromium can sum three or more inputs in different orders. A shared
  // recursive filter amplifies that rounding. Compare the dry samples directly
  // and check both the waveform and sample-to-sample changes after filtering.
  const filteredMix =
    recipe.layers.length > 2 &&
    recipe.effects?.some((effect) => effect.type === "filter");
  const dry = filteredMix ? await render(true) : managed;
  const dryReplay = filteredMix ? await render(true) : replay;
  let difference = 0,
    errorEnergy = 0,
    previousError = 0,
    managedEnergy = 0,
    energy = 0,
    latePeak = 0;
  for (let i = 0; i < managed.length; i++) {
    require(Number.isFinite(replay[i]) &&
      Number.isFinite(managed[i]), "Nonfinite catalog signal");
    const error = managed[i] - replay[i];
    difference = Math.max(
      difference,
      Math.abs(dry[i] - dryReplay[i]),
      Math.abs(error - previousError),
    );
    previousError = error;
    errorEnergy += error ** 2;
    managedEnergy += managed[i] ** 2;
    energy += replay[i] ** 2;
    if (i > rate * 1.6)
      latePeak = Math.max(latePeak, Math.abs(managed[i]), Math.abs(replay[i]));
  }
  const scenario = `${kind} at ${rate} Hz, control ${control}, seed ${seed}, ${action}`;
  require(errorEnergy <= energy * 1e-8, `Replay waveform drift: ${scenario}`);
  require(Math.abs(managedEnergy - energy) <=
    energy * 1e-6, `Replay energy drift: ${scenario}`);
  return { difference, energy, latePeak, action, scenario };
}
Object.assign(globalThis, { catalogSignal });
