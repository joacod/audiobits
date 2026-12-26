import { createHash } from "node:crypto";
import { validateRecipe, type Recipe } from "audiobits";
import { z } from "zod";

const id = z
  .string()
  .max(256)
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9._:-]*$/);
const description = z.string().max(2048).regex(/\S/);
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const capabilities = z.array(z.string().max(128).regex(/\S/)).max(32);

const provenance = z.strictObject({
  sourceRepo: z
    .string()
    .max(128)
    .regex(/^[\w-][\w.-]*$/),
  sourceRevision: z.string().regex(/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/),
  sourcePath: z
    .string()
    .max(512)
    .refine(
      (path) =>
        !/[:\\]/.test(path) &&
        !/\p{Cc}/u.test(path) &&
        path
          .split("/")
          .every((part) => part.trim() && part !== "." && part !== ".."),
      "Expected a repository-relative path with forward slashes",
    ),
  exportName: z.string().max(128).regex(/\S/),
  sourceKey: z.string().max(256).regex(/\S/),
  usageContext: description,
  usageEvidence: z.enum(["referenced", "declared-only"]),
  sourceHash: hash,
  rightsStatus: z
    .enum(["unreviewed", "cleared", "restricted"])
    .default("unreviewed"),
});

const recipe = z.unknown().transform((input, ctx) => {
  const result = validateRecipe(input);
  if (result.ok) return result.recipe;
  const issue = result.issues[0];
  ctx.addIssue({ code: "custom", message: `${issue.path}: ${issue.message}` });
  return z.NEVER;
});

// The public validator returns a frozen snapshot with sorted object keys.
export function recipeHash(input: Recipe): string {
  return createHash("sha256")
    .update(JSON.stringify(recipe.parse(input)))
    .digest("hex");
}

const playback = z
  .strictObject({
    parameters: z
      .record(z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,63}$/), z.number())
      .optional(),
    gainDb: z.number().min(-60).max(0).optional(),
    pan: z.number().min(-1).max(1).optional(),
    seed: z.uint32().optional(),
    seedMode: z.enum(["fixed", "random", "dynamic"]).optional(),
    cooldownMs: z.number().min(0).max(60_000).optional(),
    dynamicRules: z.array(description).min(1).max(32).optional(),
  })
  .refine(
    ({ seed, seedMode }) => (seedMode === "fixed") === (seed !== undefined),
    "Only a fixed seed mode takes a seed",
  )
  .refine(
    ({ seedMode, dynamicRules }) =>
      seedMode !== "dynamic" || dynamicRules !== undefined,
    "Describe the dynamic seed rule",
  );

const reviewFields = {
  note: description.optional(),
  reviewedRecipeHash: hash.optional(),
};
const review = z.discriminatedUnion("decision", [
  z.strictObject({
    ...reviewFields,
    decision: z.literal("approve"),
    reviewedRecipeHash: hash,
  }),
  z.strictObject({ ...reviewFields, decision: z.literal("tune") }),
  z.strictObject({
    ...reviewFields,
    decision: z.literal("merge"),
    mergeTarget: id,
  }),
  z.strictObject({ ...reviewFields, decision: z.literal("reject") }),
]);

const common = {
  version: z.literal(1),
  id,
  canonicalId: id,
  variantId: id,
  provenance,
  conversionNotes: description.optional(),
  requiredCapabilities: capabilities,
  brief: description.optional(),
  curationStatus: z.enum(["harvested", "needs-tuning", "curated", "merged"]),
  review: review.optional(),
};

export const stagedCandidate = z
  .discriminatedUnion("classification", [
    z.strictObject({
      ...common,
      classification: z.literal("ready-schema-v1"),
      recipe,
      editedRecipe: recipe.optional(),
      playbackPresets: z.array(playback).max(32).optional(),
    }),
    z.strictObject({
      ...common,
      classification: z.literal("needs-controller"),
      coordination: description,
    }),
    z.strictObject({
      ...common,
      classification: z.literal("blocked-by-engine"),
      requiredCapabilities: capabilities.min(1),
    }),
  ])
  .superRefine((candidate, ctx) => {
    const { review, curationStatus } = candidate;
    // Rejection retains the harvested entry and its decision.
    const status = {
      approve: "curated",
      tune: "needs-tuning",
      merge: "merged",
      reject: "harvested",
    };
    if (curationStatus !== (review ? status[review.decision] : "harvested"))
      ctx.addIssue({
        code: "custom",
        path: ["curationStatus"],
        message: "Status conflicts with review",
      });
    if (review?.decision === "merge" && review.mergeTarget === candidate.id)
      ctx.addIssue({
        code: "custom",
        path: ["review", "mergeTarget"],
        message: "Cannot merge into self",
      });
    if (
      review?.decision === "approve" &&
      (candidate.classification !== "ready-schema-v1" ||
        review.reviewedRecipeHash !==
          recipeHash(candidate.editedRecipe ?? candidate.recipe))
    )
      ctx.addIssue({
        code: "custom",
        path: ["review", "reviewedRecipeHash"],
        message: "Approval requires the current recipe",
      });

    if (candidate.classification !== "ready-schema-v1") return;
    for (const [index, preset] of (candidate.playbackPresets ?? []).entries()) {
      for (const [name, value] of Object.entries(preset.parameters ?? {})) {
        const parameter = candidate.recipe.parameters?.[name];
        if (!parameter || !(value >= parameter.min && value <= parameter.max))
          ctx.addIssue({
            code: "custom",
            path: ["playbackPresets", index, "parameters", name],
            message: "Expected a declared parameter within its original range",
          });
      }
    }
  })
  .readonly();

export type StagedCandidate = z.infer<typeof stagedCandidate>;
