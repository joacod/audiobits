import type { Recipe } from "audiobits";
import * as drums from "../../../catalog/recipes/rock-drum-kit/recipe";
import * as charge from "../../../catalog/experiences/energy-charge/recipe";
import * as thruster from "../../../catalog/experiences/reactive-thruster/recipe";
import * as blade from "../../../catalog/experiences/lightsaber/recipe";
import * as echo from "../../../catalog/experiences/echo-probe/recipe";
import * as rift from "../../../catalog/experiences/the-rift/recipe";
import {
  riffPad,
  riffArp,
  riffStab,
  riffRiser,
  riffLead,
  riffChoke,
} from "../../../catalog/experiences/riff-reactor/recipe";
import { catalogEntriesByCategory } from "./catalog";
import { sounds } from "./gallery";
import { registryItem } from "./registry";
import type { VisualFamily } from "./waveform-painter";

function parts(
  parent: string,
  module: Record<string, Recipe>,
  family: VisualFamily,
) {
  const item = registryItem(parent);
  const kit = parent === "rock-drum-kit";
  return Object.entries(module).map(([exportName, recipe]) => ({
    id: exportName,
    title: exportName
      .replace(/([A-Z])/g, " $1")
      .replace(/^./, (letter) => letter.toUpperCase()),
    recipe,
    family,
    group: item.title,
    category: kit ? "Kit voice" : "Experience part",
    domain: item.meta.tags.includes("music")
      ? "Music"
      : parent === "echo-probe"
        ? "Acoustic"
        : "Sci-fi",
    tags: item.meta.tags,
    source: { parent, exportName, original: recipe },
  }));
}

// Shared drums and bass in the band controllers keep their own installs.
export const publicSounds = [
  ...catalogEntriesByCategory("bundled")
    .filter((entry) => entry.slug !== "rock-drum-kit")
    .map((entry) => {
      const { slug, title, preview, source } = entry;
      const tags = registryItem(slug).meta.tags;
      return {
        id: slug,
        title,
        group: entry.use.replace(/ · (one-shot|sustained)$/, ""),
        recipe: sounds[slug],
        family: preview.family,
        category: "Standalone",
        domain: tags.includes("music")
          ? "Music"
          : ["impact", "thruster", "whoosh"].includes(slug)
            ? "Physical"
            : "Interface",
        tags,
        source: {
          parent: slug,
          exportName: source.exportName,
          original: sounds[slug],
        },
      };
    }),
  ...parts("rock-drum-kit", drums, "pulse"),
  ...parts("energy-charge", charge, "flow"),
  ...parts("reactive-thruster", thruster, "flow"),
  ...parts("lightsaber", blade, "flow"),
  ...parts("echo-probe", echo, "pulse"),
  ...parts("the-rift", rift, "flow"),
  ...parts(
    "riff-reactor",
    { riffPad, riffArp, riffStab, riffRiser, riffLead, riffChoke },
    "harmonic",
  ),
];
