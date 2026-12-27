import { z } from "zod";
import { timbreAttributes } from "./facets.js";

const text = z.string().min(1);
const stringList = z.array(text);
const version = z.number().int().positive();
// Schema documents, validated recipes and structured capability entries are
// owned by the selected installation, not by a bundled copy of the runtime.
const document = z.record(z.string(), z.unknown());
export const capabilitiesContract = z.strictObject({
  packageVersion: text,
  schemaVersion: version,
  status: text.optional(),
  recipe: z.record(text, z.union([stringList, document])),
  runtime: stringList,
  experimentalRuntime: stringList.optional(),
  browserGate: text,
  browserMatrix: stringList.optional(),
  schemaNote: text,
});
export type Capabilities = z.infer<typeof capabilitiesContract>;

export const validationContract = z.discriminatedUnion("ok", [
  z.strictObject({ ok: z.literal(true), recipe: document }),
  z.strictObject({
    ok: z.literal(false),
    issues: z
      .array(z.strictObject({ code: text, path: text, message: text }))
      .min(1)
      .max(100),
  }),
]);

const diagnostic = z.strictObject({ code: text, message: text, action: text });
export const errorOutput = z.strictObject({ diagnostic });
// An explicit object root keeps older MCP clients from wrapping union results.
function output(success: z.ZodObject) {
  return z.union([success, errorOutput]).meta({ type: "object" });
}

const inspection = z.strictObject({
  version: text,
  capabilities: capabilitiesContract,
  diagnostics: z.array(diagnostic),
});
export const inspectOutput = z
  .union([
    inspection.extend({
      projectPath: text,
      packagePath: text,
      schema: document,
    }),
    inspection,
    errorOutput,
  ])
  .meta({ type: "object" });
export const validateOutput = output(
  z.strictObject({
    runtimeVersion: text,
    schemaVersion: version,
    validation: validationContract,
    scope: text,
  }),
);

const label = text.max(100);
const kind = z.enum(["one-shot", "sustained"]);
const domain = z.enum(["solid", "aerodynamic", "liquid", "electronic/musical"]);
const ucs = z.strictObject({ version: label, catId: label });
const score = z.number().min(0).max(100);
const timbre = z.strictObject({
  basis: z.enum(["author-intent", "listening-panel"]),
  brightness: score,
  warmth: score,
  hardness: score,
  depth: score,
  roughness: score,
  sharpness: score,
  boominess: score,
  wetness: score,
});
export const briefContract = z.strictObject({
  version: z.literal(1),
  taxonomy: z.strictObject({
    category: z.enum([
      "ui",
      "motion",
      "foley",
      "gameplay",
      "mechanical",
      "ambience",
      "instrument",
    ]),
    roles: z.array(label).min(1),
    tags: z.array(label).min(1),
    ucs: ucs.optional(),
  }),
  source: z.strictObject({
    domain,
    material: label,
    excitation: label,
    size: label,
    mass: label,
    space: label,
  }),
  morphology: z.strictObject({
    archetype: z.enum([
      "attack-impulse",
      "attack-decay-closed",
      "attack-decay-open",
      "graduated-continuant",
    ]),
    onset: text,
    continuant: text,
    termination: text,
    noteToNoise: score,
  }),
  timbre,
});

export const searchInput = z.strictObject({
  query: z.string().max(1000).default(""),
  category: label.optional(),
  role: label.optional(),
  domain: domain.optional(),
  material: label.optional(),
  kind: kind.optional(),
  tags: z.array(label).min(1).max(20).optional(),
  timbre: z
    .enum(timbreAttributes)
    .optional()
    .describe("Target attribute rated at least 60 out of 100."),
  ucs: ucs.optional(),
  limit: z.number().int().min(1).max(10).default(10),
  cursor: text.max(128).optional(),
});
export type Search = z.infer<typeof searchInput>;
const revision = z.string().regex(/^[a-f0-9]{40}$/);
const summary = z.strictObject({
  name: text,
  title: text,
  description: text,
  categories: stringList,
});
export const searchOutput = output(
  z.strictObject({
    revision,
    total: z.number().int().nonnegative(),
    nextCursor: text.nullable(),
    items: z
      .array(
        summary.extend({
          tags: stringList,
          score: z.number().int().nonnegative(),
          matchReasons: stringList,
          matchingExports: stringList,
        }),
      )
      .max(10),
  }),
);

const requirements = z.strictObject({
  runtime: text,
  language: text,
  moduleResolution: text,
  browser: text,
  framework: text,
});
const checked = z.strictObject({
  compatible: z.boolean(),
  runtimeVersion: text,
  requiredSchemaVersion: version,
  issues: z.array(
    z.strictObject({
      code: z.enum(["schema-mismatch", "unsupported-capability"]),
      requirement: text,
      message: text,
    }),
  ),
  requirements,
  scope: text,
});
export const compatibilityOutput = output(checked.extend({ name: text }));
const file = z.strictObject({
  path: text,
  type: z.literal("registry:file"),
  target: text,
  bytes: z
    .number()
    .int()
    .nonnegative()
    .max(128 * 1024),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
});
export const metadataContract = z.strictObject({
  classification: z.enum(["recipe", "experience"]),
  tags: stringList,
  schemaVersion: version,
  compatibility: requirements,
  exportName: text,
  requiredCapabilities: z.strictObject({
    sources: stringList,
    filters: stringList,
    parameterModes: stringList,
    runtime: stringList,
    kinds: z.array(kind),
    waveforms: stringList,
    noiseColors: stringList,
    mappingScales: stringList,
    automationCurves: stringList,
    effects: stringList.optional(),
  }),
  brief: briefContract,
  voices: z
    .array(
      z.strictObject({
        exportName: label,
        kind,
        role: label,
        material: label,
        timbre,
      }),
    )
    .min(1)
    .optional(),
});
export const itemOutput = output(
  summary.extend({
    type: z.literal("registry:item"),
    dependencies: stringList,
    meta: metadataContract,
    files: z.array(file),
    docs: text,
    source: z.strictObject({ repository: text, revision }),
    installation: z.strictObject({
      inspect: text,
      install: text,
      guidance: text,
    }),
    compatibility: z.union([
      checked,
      z.strictObject({ compatible: z.null(), requirements, action: text }),
    ]),
    sources: z
      .array(file.extend({ origin: text, content: z.string() }))
      .min(1)
      .max(8)
      .optional(),
  }),
);

export interface RuntimeInfo {
  projectPath: string;
  packagePath: string;
  version: string;
  schema: Record<string, unknown>;
  capabilities: Capabilities;
}

export interface RuntimeRequest {
  projectPath: string;
  operation: "inspect" | "validate";
  recipe?: unknown;
}

export interface RuntimeResponse {
  runtime: RuntimeInfo;
  validation?: z.infer<typeof validationContract>;
}
