import { expect, test } from "vitest";
import { reconcileHarvest, verifyHarvest } from "./harvest.ts";
import { recipeHash, stagedCandidate } from "./staging.ts";

function source(key: string, duration = 0.2) {
  const parameter = { min: 0, max: 1, default: 0.5, mode: "play" } as const;
  const recipe = {
    schemaVersion: 1,
    kind: "one-shot",
    duration,
    parameters: { pitch: parameter, level: parameter },
    layers: [
      {
        id: "tone",
        source: {
          type: "oscillator",
          waveform: "sine",
          frequency: { control: "pitch", range: [200, 5000], scale: "linear" },
        },
        gainDb: { control: "level", range: [-36, -18], scale: "linear" },
        envelope: { attack: 0.01, decay: 0.04, sustain: 0.5, release: 0.05 },
      },
    ],
  } as const;
  return {
    version: 1,
    id: "fixture:tones:" + key,
    variantId: "tones:" + key,
    canonicalId: "tone",
    provenance: {
      sourceRepo: "fixture",
      sourcePath: "tones.ts",
      exportName: "tones",
      sourceKey: key,
      sourceRevision: "a".repeat(40),
      sourceHash: recipeHash(recipe),
      usageContext: "Synthetic cue",
      usageEvidence: "referenced",
      rightsStatus: "unreviewed",
    },
    curationStatus: "harvested",
    requiredCapabilities: [],
    classification: "ready-schema-v1",
    recipe,
    playbackPresets: [{ seedMode: "fixed", seed: 7 }],
  } as const;
}

test("keeps exact and near matches distinct across reordering and missing sources", () => {
  const a = source("a"),
    b = source("b"),
    c = source("c", 0.201);
  const initial = reconcileHarvest([a, b, c]);
  expect(initial.added).toEqual([a.id, b.id, c.id]);
  expect(verifyHarvest(initial.candidates)).toMatchObject({
    distinct: 2,
    duplicates: [[a.id, b.id]],
  });
  const partial = reconcileHarvest([c, a], initial);
  expect(partial.missing).toEqual([b.id]);
  expect(partial.candidates).toEqual([c, a, b]);
  expect(reconcileHarvest([a, b, c], partial)).toEqual({
    ...initial,
    added: [],
  });
  expect(() => reconcileHarvest([a, a])).toThrow(/duplicate source ID/);
  expect(() => reconcileHarvest([{ ...a, id: b.id }])).toThrow(
    /unexpected source ID/,
  );
  expect(() => reconcileHarvest([{ ...a, recipe: c.recipe }])).toThrow(
    /source hash mismatch/,
  );
});

test("re-import preserves critiques and edits, archiving approvals when the original changes", () => {
  const a = source("a"),
    b = source("b");
  const editedRecipe = source("a", 0.3).recipe;
  const approved = stagedCandidate.parse({
    ...a,
    editedRecipe,
    curationStatus: "curated",
    review: {
      decision: "approve",
      note: "Keep the longer tail",
      reviewedRecipeHash: recipeHash(editedRecipe),
    },
  });
  const tune = stagedCandidate.parse({
    ...b,
    curationStatus: "needs-tuning",
    review: { decision: "tune", note: "Too bright" },
  });
  const previous = { candidates: [approved, tune], history: [] };
  const unchanged = reconcileHarvest([a, b], previous);
  expect(unchanged).toMatchObject(previous);
  const fresh = [source("a", 0.4), source("b", 0.5)];
  const changed = reconcileHarvest(fresh, unchanged);
  expect(changed.changed).toEqual([a.id, b.id]);
  expect(changed.history).toEqual(previous.candidates);
  expect(changed.candidates[0]).toEqual({ ...fresh[0], editedRecipe });
  expect(changed.candidates[1]).toMatchObject({
    review: tune.review,
    curationStatus: "needs-tuning",
  });
  expect(reconcileHarvest(fresh, JSON.parse(JSON.stringify(changed)))).toEqual({
    ...changed,
    changed: [],
  });
});

test("checks defaults, individual and combined extremes with fixed and representative seeds", () => {
  const a = source("a");
  expect(verifyHarvest([a])).toMatchObject({
    states: 9,
    plans: 36,
    checks: 72,
  });
  expect(() => verifyHarvest([a], [8000])).toThrow(
    /fixture:tones:a.*seed.*8000.*Nyquist/,
  );
});

test("local decisions bind to one saved revision and export with preserved history", async () => {
  const {
    mkdirSync,
    mkdtempSync,
    readFileSync,
    readdirSync,
    rmSync,
    writeFileSync,
  } = await import("node:fs");
  const { join } = await import("node:path");
  const { triage, StaleReview } = await import("./triage.ts");
  mkdirSync(".audiobits-local", { recursive: true });
  const root = mkdtempSync(".audiobits-local/test-");
  try {
    const a = source("a"),
      b = source("b");
    mkdirSync(join(root, "harvest"));
    const file = join(root, "harvest", "candidates.json");
    const originals = JSON.stringify([a, b]);
    writeFileSync(file, originals);
    const settings = { seed: 0, parameters: { pitch: 0.25, level: 1 } };
    const [first] = triage(root);
    const approval = {
      action: "review",
      id: a.id,
      revision: first.revision,
      decision: "approve",
      note: "Shorten attack",
      settings,
    };
    expect(() =>
      triage(root, {
        ...approval,
        settings: { ...settings, parameters: { pitch: 2 } },
      }),
    ).toThrow();
    const [approved] = triage(root, approval);
    expect(triage(root)[0]).toEqual(approved);
    expect(approved.review?.reviewedRecipeHash).toBe(recipeHash(a.recipe));
    expect(() => triage(root, approval)).toThrow(StaleReview);
    const edit = {
      action: "edit",
      id: a.id,
      revision: approved.revision,
      recipe: source("a", 0.3).recipe,
      settings,
    };
    expect(() => triage(root, { ...edit, recipe: {} })).toThrow();
    const [edited] = triage(root, edit);
    expect(edited.review).toBeUndefined();
    expect(edited.editedRecipe).toEqual(edit.recipe);
    expect(edited.recipe).toEqual(a.recipe);
    expect(edited.history[0].review).toEqual(approved.review);
    const [reapproved] = triage(root, {
      ...approval,
      revision: edited.revision,
    });
    expect(reapproved.review?.reviewedRecipeHash).toBe(recipeHash(edit.recipe));
    expect(readFileSync(file, "utf8")).toBe(originals);
    writeFileSync(file, JSON.stringify([source("a", 0.5), b]));
    const [changed] = triage(root);
    expect(changed.editedRecipe).toEqual(edit.recipe);
    expect(changed.review).toBeUndefined();
    expect(changed.history.at(-1)?.review).toEqual(reapproved.review);
    expect(triage(root)[0]).toEqual(changed);
    const merge = {
      ...approval,
      decision: "merge",
      revision: changed.revision,
    };
    for (const mergeTarget of [a.id, "absent", undefined])
      expect(() => triage(root, { ...merge, mergeTarget })).toThrow();
    const [merged] = triage(root, { ...merge, mergeTarget: b.id });
    expect(merged.review).toMatchObject({
      decision: "merge",
      mergeTarget: b.id,
    });
    const [tuned] = triage(root, {
      ...approval,
      decision: "tune",
      revision: merged.revision,
    });
    const [rejected] = triage(root, {
      ...approval,
      decision: "reject",
      revision: tuned.revision,
    });
    expect(triage(root)[0]).toEqual(rejected);
    triage(root, { action: "export" });
    const reviews = join(root, "reviews");
    const exported = (ext: string) =>
      readFileSync(
        join(
          reviews,
          readdirSync(reviews).find(
            (name) => name.startsWith("critiques-") && name.endsWith(ext),
          )!,
        ),
        "utf8",
      );
    const json = JSON.parse(exported(".json"));
    expect(json.current[0]).toMatchObject({
      settings,
      candidate: { review: rejected.review },
    });
    expect(json.history).toHaveLength(rejected.history.length);
    expect(exported(".md")).toContain("Shorten attack");
    expect(exported(".md")).toContain(recipeHash(edit.recipe));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
