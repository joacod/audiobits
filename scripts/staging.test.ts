import type { Recipe } from "audiobits";
import { expect, test } from "vitest";
import {
  recipeHash,
  stagedCandidate,
  type StagedCandidate,
} from "./staging.ts";

const recipe = {
  schemaVersion: 1,
  kind: "one-shot",
  duration: 0.2,
  parameters: { pitch: { min: 0, max: 1, default: 0.5, mode: "play" } },
  layers: [
    {
      id: "tone",
      source: {
        type: "oscillator",
        waveform: "sine",
        frequency: { control: "pitch", range: [220, 440], scale: "linear" },
      },
      gainDb: -18,
      envelope: { attack: 0.01, decay: 0.04, sustain: 0.5, release: 0.05 },
    },
  ],
} as const satisfies Recipe;

const common = {
  version: 1,
  id: "fixture:tones:short",
  canonicalId: "tone",
  variantId: "short",
  provenance: {
    sourceRepo: "fixture",
    sourceRevision: "a".repeat(40),
    sourcePath: "src/tones.ts",
    exportName: "tones",
    sourceKey: "short",
    usageContext: "Synthetic test cue",
    usageEvidence: "declared-only",
    sourceHash: "b".repeat(64),
  },
  requiredCapabilities: [],
  curationStatus: "harvested",
};
const ready = { ...common, classification: "ready-schema-v1", recipe };

test("stages a frozen Schema v1 snapshot separately from provenance and playback", () => {
  const playbackPresets = [
    {
      parameters: { pitch: 0.25 },
      gainDb: -6,
      pan: -0.5,
      seed: 0,
      seedMode: "fixed",
      cooldownMs: 100,
    },
    { seedMode: "dynamic", dynamicRules: ["Use the event count as the seed."] },
  ];
  const candidate: StagedCandidate = stagedCandidate.parse({
    ...ready,
    playbackPresets,
  });
  expect(candidate.provenance.rightsStatus).toBe("unreviewed");
  if (candidate.classification !== "ready-schema-v1")
    throw new Error("Expected a recipe");
  expect(candidate.playbackPresets).toEqual(playbackPresets);
  expect(candidate.recipe).toEqual(recipe);
  expect(candidate.recipe).not.toBe(recipe);
  expect(Object.isFrozen(candidate)).toBe(true);
  expect(Object.isFrozen(candidate.recipe.layers[0])).toBe(true);
});

test("requires a valid recipe and bounded settings for its declared controls", () => {
  const invalid = { ...recipe, duration: -1 };
  for (const fields of [
    { recipe: undefined },
    { recipe: invalid },
    { recipe: { ...recipe, review: {} } },
    { editedRecipe: invalid },
    { playbackPresets: [{ parameters: { pitch: 2 } }] },
    { playbackPresets: [{ parameters: { unknown: 0 } }] },
    { playbackPresets: [{ pan: -2 }] },
    { playbackPresets: [{ seedMode: "fixed", seed: -1 }] },
    { playbackPresets: [{ seedMode: "dynamic" }] },
  ])
    expect(stagedCandidate.safeParse({ ...ready, ...fields }).success).toBe(
      false,
    );
});

test("rejects invalid provenance, including non-relative and ambiguous paths", () => {
  for (const fields of [
    { sourceRepo: "../fixture" },
    { sourceRevision: "main" },
    { sourcePath: "/tones.ts" },
    { sourcePath: "src/../tones.ts" },
    { sourcePath: "C:\\tones.ts" },
    { sourcePath: "src//tones.ts" },
    { sourceKey: " " },
    { sourceHash: "missing" },
    { usageEvidence: "unknown" },
    { rightsStatus: "approved-by-listening" },
  ])
    expect(
      stagedCandidate.safeParse({
        ...ready,
        provenance: { ...common.provenance, ...fields },
      }).success,
    ).toBe(false);
});

test("requires coordination or missing capabilities for non-recipe candidates", () => {
  const controller = { ...common, classification: "needs-controller" };
  const blocked = { ...common, classification: "blocked-by-engine" };
  const coordinated = {
    ...controller,
    coordination: "Alternate two tones on each trigger.",
  };
  expect(stagedCandidate.parse(coordinated)).toMatchObject(coordinated);
  const missing = { ...blocked, requiredCapabilities: ["synthetic-feature"] };
  expect(stagedCandidate.parse(missing)).toMatchObject(missing);
  for (const input of [
    controller,
    blocked,
    { ...coordinated, recipe },
    { ...missing, recipe },
  ])
    expect(stagedCandidate.safeParse(input).success).toBe(false);
});

test("preserves decisions and enforces curation status and a distinct merge target", () => {
  for (const fields of [
    {
      curationStatus: "needs-tuning",
      review: { decision: "tune", note: "Shorten release" },
    },
    {
      curationStatus: "merged",
      review: { decision: "merge", mergeTarget: "fixture:tones:long" },
    },
    { curationStatus: "harvested", review: { decision: "reject" } },
  ])
    expect(stagedCandidate.parse({ ...ready, ...fields })).toMatchObject(
      fields,
    );

  for (const fields of [
    { curationStatus: "rejected" },
    { curationStatus: "curated" },
    { curationStatus: "curated", review: { decision: "approve" } },
    { review: { decision: "skip" } },
    { review: { decision: "tune" } },
    { curationStatus: "merged", review: { decision: "merge" } },
    {
      curationStatus: "merged",
      review: { decision: "merge", mergeTarget: ready.id },
    },
  ])
    expect(stagedCandidate.safeParse({ ...ready, ...fields }).success).toBe(
      false,
    );
});

test("approval follows the exact reviewed recipe and never clears rights", () => {
  const approved = {
    ...ready,
    curationStatus: "curated",
    review: { decision: "approve", reviewedRecipeHash: recipeHash(recipe) },
  };
  expect(stagedCandidate.parse(approved).provenance.rightsStatus).toBe(
    "unreviewed",
  );
  const editedRecipe = { ...recipe, duration: 0.3 };
  expect(stagedCandidate.safeParse({ ...approved, editedRecipe }).success).toBe(
    false,
  );
  const review = {
    decision: "approve",
    reviewedRecipeHash: recipeHash(editedRecipe),
  };
  expect(
    stagedCandidate.parse({ ...approved, editedRecipe, review }),
  ).toMatchObject({
    recipe,
    editedRecipe,
    review,
  });
});
