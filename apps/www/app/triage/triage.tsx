"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { TriageRow } from "../../../../scripts/triage";
import {
  SoundBrowser,
  type BrowserEntry,
  type Selection,
} from "../sound-browser";

async function request(command?: unknown): Promise<TriageRow[]> {
  const response = await fetch("/triage/data", {
    method: command ? "POST" : "GET",
    cache: "no-store",
    headers: { "X-AudioBits-Triage": "1", "Content-Type": "application/json" },
    body: command ? JSON.stringify(command) : undefined,
  });
  if (!response.ok)
    throw new Error(
      response.status === 409
        ? "This review changed. Reload before saving."
        : command
          ? "Could not save. Check the review and local files."
          : "Cannot open the local harvest. Check the saved candidates.",
    );
  return response.json();
}

export function Triage() {
  const [rows, setRows] = useState<TriageRow[]>();
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [notes, setNotes] = useState<Record<string, string>>({});
  useEffect(() => {
    let current = true;
    void request().then(
      (data) => {
        if (current) setRows(data);
      },
      (cause) => {
        if (current) setError(cause.message);
      },
    );
    return () => {
      current = false;
    };
  }, []);
  if (!rows) return <p role="status">{error || "Opening local queue…"}</p>;
  const byId = new Map(rows.map((row) => [row.id, row]));
  const entries: BrowserEntry[] = rows.map((row) => ({
    id: row.id,
    title: row.title,
    group: row.id.slice(0, row.id.lastIndexOf(":")) + " · " + row.canonicalId,
    category: row.canonicalId,
    domain: "",
    tags: [row.context, row.evidence],
    family: "pulse",
    status: row.review?.decision ?? "unreviewed",
    repo: row.repo,
    recipe: row.editedRecipe ?? row.recipe,
    original: row.editedRecipe ? row.recipe : undefined,
    preset: row.preset,
    settings: row.settings,
  }));
  async function save(action: Record<string, unknown>, id?: string) {
    if (busy) return false;
    setBusy(true);
    setError("");
    setMessage("Saving…");
    try {
      const [next] = await request({
        ...action,
        ...(id && { id, revision: byId.get(id)!.revision }),
      });
      if (id)
        setRows((current) =>
          current?.map((row) => (row.id === id ? next : row)),
        );
      setMessage(
        id
          ? "Saved locally · " + id
          : "JSON and Markdown saved in .audiobits-local/reviews/",
      );
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Save failed.");
      setMessage("");
      return false;
    } finally {
      setBusy(false);
    }
  }
  return (
    <SoundBrowser
      entries={entries}
      review={{
        busy,
        tools: (
          <div className="audio-controls">
            <button
              disabled={busy}
              onClick={() => void save({ action: "export" })}
            >
              Export JSON + Markdown
            </button>
            <span role="status">
              {message ||
                "Local only · Approval does not publish or clear rights."}
            </span>
            {error && <span role="alert">{error}</span>}
          </div>
        ),
        edit: (id, recipe, seed, parameters) =>
          save({ action: "edit", recipe, settings: { seed, parameters } }, id),
        panel: (selection) => {
          const row = byId.get(selection.id)!;
          return (
            <Review
              key={row.id}
              row={row}
              rows={rows}
              selection={selection}
              busy={busy}
              save={save}
              note={notes[row.id] ?? row.review?.note ?? ""}
              setNote={(value) => setNotes({ ...notes, [row.id]: value })}
              error={error}
            />
          );
        },
      }}
    />
  );
}

const decisions = { a: "approve", t: "tune", m: "merge", x: "reject" } as const;
function Review({
  row,
  rows,
  selection,
  busy,
  note,
  setNote,
  save,
  error,
}: {
  row: TriageRow;
  rows: TriageRow[];
  selection: Selection;
  busy: boolean;
  note: string;
  setNote: (value: string) => void;
  save: (command: Record<string, unknown>, id: string) => Promise<boolean>;
  error: string;
}) {
  const notes = useRef<HTMLTextAreaElement>(null);
  const target = useRef<HTMLSelectElement>(null);
  const [mergeTarget, setMergeTarget] = useState(
    row.review?.decision === "merge" ? row.review.mergeTarget : "",
  );
  const comparing =
    !!row.editedRecipe &&
    JSON.stringify(selection.recipe) === JSON.stringify(row.recipe);
  const disabled = busy || comparing || selection.seed === null;
  function decide(decision: string) {
    if (disabled) return;
    if (decision === "merge" && !mergeTarget) {
      target.current?.focus();
      return;
    }
    selection.stop();
    selection.focus();
    void save(
      {
        action: "review",
        decision,
        note,
        settings: { parameters: selection.parameters, seed: selection.seed },
        ...(decision === "merge" && { mergeTarget }),
      },
      row.id,
    );
  }
  useLayoutEffect(() => {
    function keydown(event: KeyboardEvent) {
      if (
        event.defaultPrevented ||
        event.repeat ||
        event.isComposing ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        event.shiftKey
      )
        return;
      if (
        event.target instanceof HTMLElement &&
        (event.target.isContentEditable ||
          event.target.closest(
            "input,select,textarea,button,a,summary,[role=dialog]",
          ))
      )
        return;
      const key = event.key.toLowerCase();
      if (key === "n") notes.current?.focus();
      else if (Object.hasOwn(decisions, key))
        decide(decisions[key as keyof typeof decisions]);
      else return;
      event.preventDefault();
    }
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  });
  return (
    <section className="review">
      <p>
        {row.id} · {row.evidence}{" "}
        {row.missing && "· Missing from latest harvest"}
      </p>
      <p>{row.context}</p>
      <details>
        <summary>Playback preset and history ({row.history.length})</summary>
        <p>
          Fixed gain and pan apply. Use the audition seed for replay. Dynamic
          rules and cooldowns describe the host.
        </p>
        <pre>
          {JSON.stringify(
            {
              preset: row.preset,
              hash: row.hash,
              settings: row.settings,
              review: row.review,
              history: row.history,
            },
            null,
            2,
          )}
        </pre>
      </details>
      <div className="audio-controls">
        <strong>
          {comparing
            ? "Original comparison"
            : `${row.editedRecipe ? "Edited" : "Original"} · ${row.review?.decision ?? "unreviewed"}`}
        </strong>
        {row.editedRecipe && (
          <button
            disabled={busy}
            onClick={() => {
              selection.compare(comparing ? row.editedRecipe! : row.recipe);
              selection.focus();
            }}
          >
            {comparing ? "Back to edit" : "Compare original"}
          </button>
        )}
      </div>
      {comparing ? (
        <p>Return to the edit to review or restore the original.</p>
      ) : (
        <>
          <label>
            N · Critique (saved with your decision)
            <textarea
              maxLength={2048}
              ref={notes}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") selection.focus();
              }}
            />
          </label>
          <label>
            Merge target
            <select
              ref={target}
              value={mergeTarget}
              onChange={(e) => setMergeTarget(e.target.value)}
            >
              <option value="">Choose another variant</option>
              {rows
                .filter((other) => other.id !== row.id)
                .map((other) => (
                  <option key={other.id} value={other.id}>
                    {other.id}
                  </option>
                ))}
            </select>
          </label>
          <div className="audio-controls">
            {Object.entries(decisions).map(([key, value]) => (
              <button
                key={key}
                disabled={disabled}
                onClick={() => decide(value)}
              >
                {key.toUpperCase()} · {value}
              </button>
            ))}
          </div>
          <p role="status">
            {error ||
              (busy
                ? "Saving…"
                : "Apply saves a separate edit and resets the decision.")}
          </p>
        </>
      )}
    </section>
  );
}
