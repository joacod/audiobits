import {
  sounds,
  parametersFor,
  type SoundKind,
} from "../../apps/www/lib/gallery";
import { compile } from "../../packages/audiobits/src/compiler/plan";
import { createGraph } from "../../packages/audiobits/src/compiler/graph";
import { require } from "./runtime-harness";

// Chromium can add three or more inputs in different orders across contexts.
// A shared IIR filter can amplify the resulting float32 rounding. Use native
// two-input sums in connection order for the offline replay comparison only.
function orderLayerSums(context: OfflineAudioContext) {
  const inputs = new WeakMap<GainNode, GainNode[]>();
  const createGain = context.createGain.bind(context);
  context.createGain = () => {
    const gain = createGain();
    gain.connect = new Proxy(gain.connect, {
      apply(connect, node, args) {
        const [target] = args;
        if (target instanceof GainNode && args.length === 1) {
          const sources = inputs.get(target) ?? [];
          if (sources.length === 2) {
            const pair = createGain();
            for (const source of sources) {
              source.disconnect(target);
              source.connect(pair);
            }
            pair.connect(target);
            sources.length = 0;
            sources.push(pair);
          }
          sources.push(gain);
          inputs.set(target, sources);
        }
        return Reflect.apply(connect, node, args);
      },
    });
    return gain;
  };
}

async function catalogSignal(
  rate: number,
  kind: SoundKind,
  control: number,
  seed: number,
  action: "natural" | "early" | "live" | "cancel" = "natural",
) {
  const recipe = sounds[kind];
  const filteredMix =
    recipe.layers.length > 2 &&
    recipe.effects?.some((effect) => effect.type === "filter");
  async function render(ordered: boolean) {
    const context = new OfflineAudioContext(1, rate * 2, rate);
    if (ordered && filteredMix) orderLayerSums(context);
    const plan = compile(recipe, parametersFor(recipe, control), seed);
    const graph = createGraph(
      context,
      context.destination,
      plan,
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
  const managed = await render(true);
  const replay = await render(true);
  // Also compare the unmodified production mix to the ordered reference.
  const native = filteredMix ? await render(false) : managed;
  let difference = 0,
    errorEnergy = 0,
    previousError = 0,
    managedEnergy = 0,
    energy = 0,
    latePeak = 0;
  for (let i = 0; i < managed.length; i++) {
    require(Number.isFinite(native[i]) &&
      Number.isFinite(replay[i]) &&
      Number.isFinite(managed[i]), "Nonfinite catalog signal");
    const error = native[i] - replay[i];
    difference = Math.max(
      difference,
      Math.abs(managed[i] - replay[i]),
      Math.abs(error - previousError),
    );
    previousError = error;
    errorEnergy += error ** 2;
    managedEnergy += managed[i] ** 2;
    energy += replay[i] ** 2;
    if (i > rate * 1.6)
      latePeak = Math.max(
        latePeak,
        Math.abs(native[i]),
        Math.abs(managed[i]),
        Math.abs(replay[i]),
      );
  }
  const scenario = `${kind} at ${rate} Hz, control ${control}, seed ${seed}, ${action}`;
  require(errorEnergy <= energy * 1e-8, `Replay waveform drift: ${scenario}`);
  require(Math.abs(managedEnergy - energy) <=
    energy * 1e-6, `Replay energy drift: ${scenario}`);
  return { difference, energy, latePeak, action, scenario };
}
Object.assign(globalThis, { catalogSignal });
