import { createHash, randomUUID } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { reconcileHarvest } from "./harvest.ts";
import { recipeHash, stagedCandidate } from "./staging.ts";

type Candidate = ReturnType<typeof reconcileHarvest>["candidates"][number];
const parameters = z.record(z.string(), z.number());
const settings = z.strictObject({ seed: z.uint32(), parameters });
const snapshot = z
  .strictObject({
    candidate: stagedCandidate.transform((value, ctx) => {
      if (value.classification === "ready-schema-v1") return value;
      ctx.addIssue({ code: "custom", message: "Expected a recipe" });
      return z.NEVER;
    }),
    settings,
    hash: z.string(),
    savedAt: z.iso.datetime(),
  })
  .refine(
    ({ candidate, hash }) =>
      recipeHash(candidate.editedRecipe ?? candidate.recipe) === hash &&
      (!candidate.review || candidate.review.reviewedRecipeHash === hash),
  );
type Snapshot = z.infer<typeof snapshot>;
const command = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("edit"),
    id: z.string(),
    revision: z.string(),
    recipe: z.unknown(),
    settings,
  }),
  z.strictObject({
    action: z.literal("review"),
    id: z.string(),
    revision: z.string(),
    settings,
    decision: z.enum(["approve", "tune", "merge", "reject"]),
    mergeTarget: z.string().optional(),
    note: z.string().max(2048),
  }),
  z.strictObject({ action: z.literal("export") }),
]);

function read(path: string) {
  if (!lstatSync(path).isFile()) throw new Error("Expected a file");
  return JSON.parse(readFileSync(path, "utf8"));
}
function directory(path: string) {
  if (!lstatSync(path).isDirectory()) throw new Error("Expected a directory");
}
function checkSettings(
  recipe: Candidate["recipe"],
  values: z.infer<typeof settings>,
) {
  const specs = Object.entries(recipe.parameters ?? {});
  if (
    Object.keys(values.parameters).length !== specs.length ||
    specs.some(
      ([key, p]) =>
        !(values.parameters[key] >= p.min && values.parameters[key] <= p.max),
    )
  )
    throw new Error("Invalid parameters");
  return values;
}

function markdown(events: Snapshot[]) {
  return events
    .map(({ candidate, hash, savedAt, settings }) => {
      const review = candidate.review;
      return [
        "## " + candidate.id,
        savedAt +
          " · " +
          (review?.decision ?? "unreviewed") +
          (review?.decision === "merge" ? " → " + review.mergeTarget : ""),
        "Recipe `" + hash + "`",
        "Seed " +
          settings.seed +
          " · Parameters `" +
          JSON.stringify(settings.parameters) +
          "`",
        ...(review?.note ? [review.note.replace(/^/gm, "    ")] : []),
      ].join("\n\n");
    })
    .join("\n\n");
}

export class StaleReview extends Error {}

// One synchronous read/validate/replace transaction on the local dev server.
// Every revision retains its original, accepted edit and listening settings.
export function triage(root: string, input?: unknown) {
  const action = input === undefined ? undefined : command.parse(input);
  const harvest = join(root, "harvest");
  const reviews = join(root, "reviews");
  directory(root);
  directory(harvest);
  if (!existsSync(reviews)) mkdirSync(reviews, { mode: 0o700 });
  directory(reviews);
  const path = join(reviews, "history.json");
  const events = existsSync(path) ? z.array(snapshot).parse(read(path)) : [];
  const initialCount = events.length;
  const latest = new Map(events.map((event) => [event.candidate.id, event]));
  const { candidates, changed, missing } = reconcileHarvest(
    read(join(harvest, "candidates.json")),
    {
      candidates: Array.from(latest.values(), (event) => event.candidate),
      history: [],
    },
  );
  function save(candidate: Candidate, values: z.infer<typeof settings>) {
    const recipe = candidate.editedRecipe ?? candidate.recipe;
    const record = snapshot.parse({
      candidate,
      settings: checkSettings(recipe, values),
      hash: recipeHash(recipe),
      savedAt: new Date().toISOString(),
    });
    events.push(record);
    latest.set(candidate.id, record);
    return record.candidate;
  }
  function revision(candidate: Candidate) {
    return createHash("sha256")
      .update(
        JSON.stringify([
          candidate.provenance,
          latest.get(candidate.id)?.savedAt,
          latest.get(candidate.id)?.hash,
        ]),
      )
      .digest("hex");
  }
  for (const id of changed) {
    const index = candidates.findIndex((c) => c.id === id);
    const candidate = candidates[index];
    const previous = latest.get(id)!;
    const recipe = candidate.editedRecipe ?? candidate.recipe;
    // Archive earlier critiques even when source drift makes settings obsolete.
    const same = previous.hash === recipeHash(recipe);
    candidates[index] = save(
      {
        ...candidate,
        ...(!same && {
          review: undefined,
          curationStatus: "harvested" as const,
        }),
      },
      same
        ? previous.settings
        : {
            seed: candidate.playbackPresets?.[0]?.seed ?? 42,
            parameters: Object.fromEntries(
              Object.entries(recipe.parameters ?? {}).map(([key, p]) => [
                key,
                p.default,
              ]),
            ),
          },
    );
  }
  if (action && action.action !== "export") {
    const index = candidates.findIndex((c) => c.id === action.id);
    const current = candidates[index];
    if (!current || action.revision !== revision(current))
      throw new StaleReview();
    if (action.action === "edit") {
      const edited = stagedCandidate.parse({
        ...current,
        editedRecipe: action.recipe,
        review: undefined,
        curationStatus: "harvested",
      });
      if (
        edited.classification !== "ready-schema-v1" ||
        !edited.editedRecipe ||
        edited.editedRecipe.kind !== current.recipe.kind
      )
        throw new Error("Invalid edit");
      const original =
        recipeHash(edited.editedRecipe) === current.provenance.sourceHash;
      candidates[index] = save(
        { ...edited, editedRecipe: original ? undefined : edited.editedRecipe },
        action.settings,
      );
    } else {
      const { decision, note, mergeTarget } = action;
      if (
        decision === "merge" &&
        !candidates.some((c) => c.id === mergeTarget && c.id !== current.id)
      )
        throw new Error("Unknown merge target");
      const review = {
        decision,
        reviewedRecipeHash: recipeHash(current.editedRecipe ?? current.recipe),
        ...(note.trim() && { note }),
        ...(decision === "merge" && { mergeTarget }),
      };
      const curationStatus = {
        approve: "curated",
        tune: "needs-tuning",
        merge: "merged",
        reject: "harvested",
      }[decision];
      const reviewed = stagedCandidate.parse({
        ...current,
        review,
        curationStatus,
      });
      if (reviewed.classification !== "ready-schema-v1")
        throw new Error("Expected a recipe");
      candidates[index] = save(reviewed, action.settings);
    }
  }
  if (events.length !== initialCount) {
    const tmp = join(reviews, randomUUID() + ".tmp");
    writeFileSync(tmp, JSON.stringify(events), { flag: "wx", mode: 0o600 });
    renameSync(tmp, path);
  }
  if (action?.action === "export") {
    const prefix = join(
      reviews,
      "critiques-" + new Date().toISOString().replaceAll(":", "-"),
    );
    const current = Array.from(latest.values());
    const history = events.filter(
      (event) => latest.get(event.candidate.id) !== event,
    );
    writeFileSync(
      prefix + ".json",
      JSON.stringify({ current, history }, null, 2),
      { flag: "wx", mode: 0o600 },
    );
    writeFileSync(
      prefix + ".md",
      "# Current\n\n" +
        markdown(current) +
        "\n\n# History\n\n" +
        markdown(history) +
        "\n",
      { flag: "wx", mode: 0o600 },
    );
  }
  // Return only audition data. Never expose the manifest, paths or filesystem API.
  return candidates
    .filter((c) => !action || action.action === "export" || c.id === action.id)
    .map((candidate) => {
      const {
        id,
        canonicalId,
        provenance,
        recipe,
        editedRecipe,
        review,
        playbackPresets,
      } = candidate;
      const record = latest.get(id);
      return {
        id,
        canonicalId,
        repo: provenance.sourceRepo,
        title: provenance.sourceKey,
        context: provenance.usageContext,
        evidence: provenance.usageEvidence,
        missing: missing.includes(id),
        recipe,
        editedRecipe,
        review,
        preset: playbackPresets?.[0],
        settings: record?.settings,
        revision: revision(candidate),
        hash: record?.hash ?? provenance.sourceHash,
        history: events
          .filter((e) => e.candidate.id === id && e !== record)
          .map((e) => ({
            review: e.candidate.review,
            hash: e.hash,
            savedAt: e.savedAt,
            settings: e.settings,
          })),
      };
    });
}
export type TriageRow = ReturnType<typeof triage>[number];
