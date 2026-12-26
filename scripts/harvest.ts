import assert from "node:assert/strict";
import { checkNyquist } from "../packages/audiobits/src/compiler/graph";
import { compile } from "../packages/audiobits/src/compiler/plan";
import {
  recipeHash,
  stagedCandidate,
  type StagedCandidate,
} from "./staging.ts";

type Candidate = Extract<
  StagedCandidate,
  { classification: "ready-schema-v1" }
>;

function indexRecipes(rows: readonly unknown[]) {
  const entries = new Map<string, Candidate>();
  for (const [i, row] of rows.entries()) {
    const result = stagedCandidate.safeParse(row);
    if (!result.success)
      throw new Error(`Candidate [${i}]: ${result.error.message}`);
    const candidate = result.data;
    const { id, provenance } = candidate;
    const { sourceRepo, exportName, sourceKey, sourceHash } = provenance;
    const variant = `${exportName}:${sourceKey}`;
    assert(
      candidate.classification === "ready-schema-v1",
      `${id}: expected a recipe`,
    );
    assert.equal(candidate.variantId, variant, `${id}: unexpected variant ID`);
    assert.equal(id, `${sourceRepo}:${variant}`, `${id}: unexpected source ID`);
    assert(!entries.has(id), `${id}: duplicate source ID`);
    assert.equal(
      recipeHash(candidate.recipe),
      sourceHash,
      `${id}: source hash mismatch`,
    );
    entries.set(id, candidate);
  }
  return entries;
}

// Missing sources stay available for review. Keep the previous snapshot whenever
// an original changes, including the critique and the exact definition it covered.
export function reconcileHarvest(
  incoming: readonly unknown[],
  previous: {
    candidates: readonly unknown[];
    history: readonly Candidate[];
  } = {
    candidates: [],
    history: [],
  },
) {
  const before = indexRecipes(previous.candidates);
  const current = indexRecipes(incoming);
  const history = [...previous.history];
  const added: string[] = [];
  const changed: string[] = [];
  const missing: string[] = [];
  const candidates: Candidate[] = [];
  for (const [id, next] of current) {
    assert(
      !next.review && !next.editedRecipe,
      `${id}: expected an unreviewed source`,
    );
    const prior = before.get(id);
    if (!prior) {
      added.push(id);
      candidates.push(next);
      continue;
    }
    const updated = prior.provenance.sourceHash !== next.provenance.sourceHash;
    if (updated) {
      history.push(prior);
      changed.push(id);
    }
    const invalidate = updated && prior.review?.decision === "approve";
    candidates.push({
      ...next,
      provenance: {
        ...next.provenance,
        rightsStatus:
          updated && prior.provenance.rightsStatus === "cleared"
            ? "unreviewed"
            : prior.provenance.rightsStatus,
      },
      ...(prior.editedRecipe && { editedRecipe: prior.editedRecipe }),
      ...(!invalidate &&
        prior.review && {
          review: prior.review,
          curationStatus: prior.curationStatus,
        }),
    });
  }
  for (const [id, prior] of before) {
    if (current.has(id)) continue;
    missing.push(id);
    candidates.push(prior);
  }
  return { candidates, history, added, changed, missing };
}

function controlStates(recipe: Candidate["recipe"]) {
  const states: Record<string, number>[] = [{}];
  const parameters = Object.entries(recipe.parameters ?? {});
  for (const [name, { min, max }] of parameters)
    states.push({ [name]: min }, { [name]: max });
  // Exercise joint extremes and opposing controls without an exponential sweep.
  if (parameters.length > 1)
    for (const bound of ["min", "max"] as const) {
      const all = Object.fromEntries(
        parameters.map(([key, p]) => [key, p[bound]]),
      );
      states.push(all);
      for (const [name, p] of parameters.length === 2
        ? parameters.slice(0, 1)
        : parameters)
        states.push({ ...all, [name]: bound === "min" ? p.max : p.min });
    }
  return states;
}

export function verifyHarvest(
  rows: readonly unknown[],
  rates = [44100, 48000],
) {
  const groups = new Map<string, string[]>();
  let states = 0;
  let plans = 0;
  let checks = 0;
  for (const [id, candidate] of indexRecipes(rows)) {
    const { recipe, provenance, playbackPresets } = candidate;
    const restored = stagedCandidate.parse(
      JSON.parse(JSON.stringify(candidate)),
    );
    assert.deepEqual(
      restored,
      candidate,
      `${id}: JSON round trip changed data`,
    );
    const ids = groups.get(provenance.sourceHash) ?? [];
    ids.push(id);
    groups.set(provenance.sourceHash, ids);
    const seeds = new Set([0, 42, 0xffffffff]);
    for (const preset of playbackPresets ?? [])
      if (preset.seed !== undefined) seeds.add(preset.seed);
    for (const controls of controlStates(recipe)) {
      states++;
      for (const seed of seeds) {
        let sampleRate: number | undefined;
        try {
          const plan = compile(recipe, controls, seed);
          plans++;
          for (sampleRate of rates) {
            checkNyquist(plan, sampleRate);
            checks++;
          }
        } catch (error) {
          throw new Error(
            `${id}: ${JSON.stringify({ controls, seed, sampleRate })} ${error}`,
            { cause: error },
          );
        }
      }
    }
  }
  const duplicates = [...groups.values()].filter((ids) => ids.length > 1);
  return { distinct: groups.size, duplicates, states, plans, checks };
}
