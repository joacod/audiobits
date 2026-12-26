"use client";

import { memo, useState } from "react";
import { CopyFeedbackLabel, useCopyFeedback } from "./copy-feedback";
import { Button } from "@base-ui/react/button";
import { CatalogInstall } from "./catalog-install";
import { UsageCode } from "./usage-code";
import { LiveCodeBlock } from "./live-code-block";
import { validateRecipe } from "audiobits";
import type { Recipe } from "audiobits";
import { sourceExample } from "../lib/gallery";
import type { SoundSource } from "../lib/gallery";

export const RecipeTools = memo(function RecipeTools({
  kind,
  original,
  includeSeed,
  source,
  recipe,
  seed,
  controls,
  onApply,
  onReset,
}: {
  kind: string;
  original: Recipe;
  includeSeed?: boolean;
  source?: SoundSource;
  recipe: Recipe;
  seed: number | null;
  controls: Readonly<Record<string, number>>;
  onApply(recipe: Recipe, restore?: boolean): void | Promise<boolean>;
  onReset(): void;
}) {
  const [draft, setDraft] = useState(() => JSON.stringify(recipe, null, 2));
  const [editing, setEditing] = useState(false);
  const [issues, setIssues] = useState<string[]>([]);
  const [copyState, setCopyState] = useState("");
  const { copy, status, ready, copying, copied } = useCopyFeedback();

  async function apply() {
    if (new TextEncoder().encode(draft).byteLength > 32768) {
      setIssues(["$: Recipe text is limited to 32 KiB."]);
      return;
    }
    try {
      const result = validateRecipe(JSON.parse(draft));
      if (!result.ok) {
        setIssues(
          result.issues
            .slice(0, 10)
            .map((issue) => `${issue.path}: ${issue.message}`),
        );
        return;
      }
      if (result.recipe.kind !== original.kind) {
        setIssues([
          "$: Keep this sound's one-shot or sustained playback kind.",
        ]);
        return;
      }
      if ((await onApply(result.recipe)) === false) return;
      setIssues([]);
      setCopyState("Recipe applied. Play to hear the new definition.");
    } catch (cause) {
      setIssues([
        `$: ${cause instanceof Error ? cause.message : "Invalid JSON."}`,
      ]);
    }
  }
  async function restore() {
    if ((await onApply(original, true)) === false) return;
    onReset();
    setDraft(JSON.stringify(original, null, 2));
    setIssues([]);
    setCopyState("Original recipe and defaults restored.");
  }
  return (
    <>
      {source && (
        <CatalogInstall slug={source.parent}>
          <UsageCode
            slug={kind}
            code={sourceExample(
              source,
              controls,
              seed ?? 42,
              recipe,
              includeSeed,
            )}
            disabled={seed === null}
          />
        </CatalogInstall>
      )}
      <section className="catalog-inspector recipe-tools">
        <h2>Customize or inspect</h2>
        <details>
          <summary>Recipe</summary>
          <p>
            Apply valid JSON edits to hear and copy them. Copy Recipe returns
            the applied definition.{" "}
            {source && "The Add command installs catalog defaults."}
          </p>
          <div className="audio-controls">
            <Button
              disabled={!ready}
              aria-disabled={copying}
              aria-label={`Copy ${kind} recipe`}
              onClick={() =>
                void copy(
                  JSON.stringify(recipe, null, 2),
                  "Clipboard unavailable. Select the displayed code and copy it manually.",
                )
              }
            >
              <CopyFeedbackLabel
                label={`Copy ${kind} recipe`}
                copied={copied}
              />
            </Button>
            <Button
              disabled={!ready}
              aria-pressed={editing}
              onClick={() => setEditing(!editing)}
            >
              {editing ? "View recipe" : "Edit recipe"}
            </Button>
            <Button disabled={!ready} onClick={restore}>
              Restore {kind} recipe
            </Button>
          </div>
          <p
            className={copied || copying ? "sr-only" : undefined}
            role="status"
          >
            {status}
          </p>
          {editing ? (
            <>
              <label>
                Recipe JSON (32 KiB maximum)
                <textarea
                  aria-label={`${kind} recipe JSON`}
                  spellCheck={false}
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                />
              </label>
              <Button onClick={apply}>Apply {kind} recipe</Button>
            </>
          ) : (
            <LiveCodeBlock code={JSON.stringify(recipe, null, 2)} lang="json" />
          )}
          {!!issues.length && (
            <div role="alert">
              <p>Not applied. The last valid recipe remains playable.</p>
              <ul>
                {issues.map((issue, i) => (
                  <li key={i}>{issue}</li>
                ))}
              </ul>
            </div>
          )}
          <p aria-live="polite">{copyState}</p>
        </details>
      </section>
    </>
  );
});
