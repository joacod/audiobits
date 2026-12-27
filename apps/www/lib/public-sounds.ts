import type { Recipe } from "audiobits";
import { soundFacets } from "../../../tools/mcp/facets";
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

function discovery(item: ReturnType<typeof registryItem>, exportName: string) {
  const { category, domain, material, roles, tags, timbre, ucs } = soundFacets(
    item.meta,
    exportName,
  );
  return {
    functionalCategory: category,
    domain,
    material,
    roles,
    tags,
    timbre,
    ucs: ucs ? [ucs.catId, ucs.version].join(" ") : undefined,
  };
}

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
    ...discovery(item, exportName),
    source: { parent, exportName, original: recipe },
  }));
}

// Shared drums and bass in the band controllers keep their own installs.
export const publicSounds = [
  ...catalogEntriesByCategory("bundled")
    .filter((entry) => entry.slug !== "rock-drum-kit")
    .map((entry) => {
      const { slug, title, preview, source } = entry;
      return {
        id: slug,
        title,
        group: entry.use.replace(/ · (one-shot|sustained)$/, ""),
        recipe: sounds[slug],
        family: preview.family,
        category: "Standalone",
        ...discovery(registryItem(slug), source.exportName),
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
