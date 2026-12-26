// Shared by the website and offline search. Scores describe intent, not measurements.
export const timbreAttributes = [
  "brightness",
  "warmth",
  "hardness",
  "depth",
  "roughness",
  "sharpness",
  "boominess",
  "wetness",
] as const;

type Timbre = Record<(typeof timbreAttributes)[number], number>;

type DiscoveryMetadata = {
  tags: string[];
  exportName: string;
  requiredCapabilities: { kinds: string[] };
  brief: {
    taxonomy: {
      category: string;
      roles: string[];
      tags: string[];
      ucs?: { version: string; catId: string };
    };
    source: { domain: string; material: string };
    timbre: Timbre;
  };
  voices?: {
    exportName: string;
    kind: string;
    role: string;
    material: string;
    timbre: Timbre;
  }[];
};

export function soundFacets(
  meta: DiscoveryMetadata,
  exportName = meta.exportName,
) {
  const { brief, voices } = meta;
  const voice = voices?.find((entry) => entry.exportName === exportName);
  const timbre = voice?.timbre ?? brief.timbre;
  return {
    category: brief.taxonomy.category,
    roles: [...brief.taxonomy.roles, ...(voice ? [voice.role] : [])],
    tags: [...new Set([...meta.tags, ...brief.taxonomy.tags])],
    ucs: brief.taxonomy.ucs,
    domain: brief.source.domain,
    material: voice?.material ?? brief.source.material,
    kinds: voice ? [voice.kind] : meta.requiredCapabilities.kinds,
    timbre: timbreAttributes.filter((key) => timbre[key] >= 60),
  };
}
