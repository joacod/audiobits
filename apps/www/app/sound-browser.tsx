"use client";

import Link from "next/link";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { Recipe } from "audiobits";
import { parametersFor, type SoundSource } from "../lib/gallery";
import type { VisualFamily } from "../lib/waveform-painter";
import { registryItem } from "../lib/registry";
import { useCollectionSession, type Preview } from "./collection-session";
import { OutputScope } from "./output-scope";
import { RecipeTools } from "./recipe-tools";
import "./sound-browser.css";

export type BrowserEntry = Preview & {
  title: string;
  group: string;
  category: string;
  domain: string;
  functionalCategory?: string;
  material?: string;
  roles?: string[];
  timbre?: readonly string[];
  ucs?: string;
  tags: string[];
  family: VisualFamily;
  source?: SoundSource;
  original?: Recipe;
  status?: string;
  repo?: string;
};

export type Selection = {
  id: string;
  recipe: Recipe;
  seed: number | null;
  parameters: Record<string, number>;
  compare: (recipe: Recipe) => void;
  stop: () => void;
  focus: () => void;
};

function ReviewPanel({
  selection,
  children,
}: {
  selection: Selection;
  children: (selection: Selection) => ReactNode;
}) {
  return children(selection);
}

const publicFacets = {
  Category: (entry: BrowserEntry) => entry.category,
  Playback: (entry: BrowserEntry) => entry.recipe.kind,
  Domain: (entry: BrowserEntry) => entry.domain,
  Function: (entry: BrowserEntry) => entry.functionalCategory ?? [],
  Role: (entry: BrowserEntry) => entry.roles ?? [],
  Material: (entry: BrowserEntry) => entry.material ?? [],
  Tag: (entry: BrowserEntry) => entry.tags,
  Timbre: (entry: BrowserEntry) => [...(entry.timbre ?? [])],
  Source: (entry: BrowserEntry) =>
    entry.recipe.layers.map(({ source }) =>
      source.type === "oscillator" ? source.waveform : source.type,
    ),
};

function validSeed(text: string) {
  const seed = Number(text);
  return text.trim() &&
    Number.isInteger(seed) &&
    seed >= 0 &&
    seed <= 0xffffffff
    ? seed
    : null;
}

export function SoundBrowser({
  entries,
  review,
}: {
  entries: readonly BrowserEntry[];
  review?: {
    panel: (selection: Selection) => ReactNode;
    edit: (
      id: string,
      recipe: Recipe,
      seed: number,
      parameters: Record<string, number>,
    ) => Promise<boolean>;
    tools: ReactNode;
    busy: boolean;
  };
}) {
  const session = useCollectionSession(entries);
  const [query, setQuery] = useState("");
  const facets: Record<string, (entry: BrowserEntry) => string | string[]> =
    review
      ? {
          Status: (entry: BrowserEntry) =>
            entry.status === "reject"
              ? ["reject"]
              : ["active", entry.status ?? "unreviewed"],
          Repo: (entry: BrowserEntry) => entry.repo!,
          Category: publicFacets.Category,
          Playback: publicFacets.Playback,
          Timbre: publicFacets.Source,
        }
      : {
          ...publicFacets,
          ...(entries.some((entry) => entry.ucs)
            ? { UCS: (entry: BrowserEntry) => entry.ucs ?? [] }
            : {}),
        };
  const [filters, setFilters] = useState<Record<string, string>>(
    review ? { Status: "active" } : {},
  );
  const [chosen, setChosen] = useState(entries[0]?.id);
  const [seeds, setSeeds] = useState<Record<string, string>>({});
  const [repeat, setRepeat] = useState(false);
  const [auto, setAuto] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  const queue = useRef<HTMLDivElement>(null);
  const desk = useRef<HTMLElement>(null);
  const words = query.toLowerCase().trim().split(/\s+/);
  const matches = entries.filter((entry) => {
    const text = [
      entry.id,
      entry.title,
      entry.group,
      entry.category,
      entry.domain,
      entry.functionalCategory,
      entry.material,
      entry.ucs,
      entry.recipe.kind,
      ...(entry.roles ?? []),
      ...(entry.timbre ?? []),
      ...entry.tags,
      entry.source?.parent,
    ]
      .join(" ")
      .toLowerCase();
    return (
      words.every((word) => text.includes(word)) &&
      Object.entries(facets).every(
        ([name, get]) =>
          !filters[name] || [get(entry)].flat().includes(filters[name]),
      )
    );
  });
  const entry = matches.find((item) => item.id === chosen) ?? matches[0];
  const id = entry?.id;
  const index = matches.indexOf(entry);
  const recipe = session.recipes[id];
  const parameters = Object.entries(recipe?.parameters ?? {});
  const seed =
    seeds[id] ?? String(entry?.settings?.seed ?? entry?.preset?.seed ?? 42);
  const status = session.playing[id] ?? "ready";
  const busy = session.active || status === "starting";

  function stop() {
    session.stopAll();
    session.setError("");
  }
  function focusDesk() {
    desk.current?.focus({ preventScroll: true });
  }
  function select(next: BrowserEntry) {
    if (review?.busy) return;
    stop();
    setChosen(next.id);
    focusDesk();
    if (auto && session.engine && session.state === "running")
      void session.play(next.id, repeat);
  }
  function move(offset: number) {
    const next = matches[index + offset];
    if (next) select(next);
  }
  function toggle() {
    stop();
    if (!busy && entry) void session.play(id, repeat);
  }
  function changeSeed(value: string) {
    setSeeds({ ...seeds, [id]: value });
    session.setSeed(id, validSeed(value));
  }
  function randomize() {
    changeSeed(String(crypto.getRandomValues(new Uint32Array(1))[0]));
  }
  function primary(bound: "min" | "default" | "max") {
    if (parameters.length) {
      const [name, p] = parameters[0];
      session.updateControl(id, name, p[bound]);
    }
  }
  useEffect(() => {
    const list = queue.current;
    const row = list?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!list || !row) return;
    const top = row.offsetTop;
    if (top < list.scrollTop) list.scrollTop = top;
    else if (top + row.offsetHeight > list.scrollTop + list.clientHeight)
      list.scrollTop = top + row.offsetHeight - list.clientHeight;
  }, [id, index]);

  useLayoutEffect(() => {
    function keyboard(event: KeyboardEvent) {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        event.shiftKey
      )
        return;
      const target = event.target;
      const key = event.key.toLowerCase();
      if (key === "escape") {
        stop();
        if (target === search.current) focusDesk();
        return;
      }
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          target.closest(
            "textarea,input,select,button,a,summary,[role=dialog]",
          ))
      )
        return;
      if (key === "/") {
        event.preventDefault();
        search.current?.focus();
        return;
      }
      if (!entry || !session.ready) return;
      if (event.repeat && !["arrowdown", "arrowup", "j", "k"].includes(key))
        return;
      switch (key) {
        case " ":
          toggle();
          break;
        case "arrowdown":
        case "j":
          move(1);
          break;
        case "arrowup":
        case "k":
          move(-1);
          break;
        case "r":
          randomize();
          break;
        case "l":
          setRepeat(!repeat);
          break;
        case "1":
          primary("min");
          break;
        case "2":
          primary("default");
          break;
        case "3":
          primary("max");
          break;
        default:
          return;
      }
      event.preventDefault();
    }
    window.addEventListener("keydown", keyboard);
    return () => window.removeEventListener("keydown", keyboard);
  });

  return (
    <div className="sound-browser">
      <header>
        <h1>{review ? "Local triage" : "Sound browser"}</h1>
        <Link href="/catalog">Sound covers ↗</Link>
      </header>
      {review?.tools}
      <div className="queue-filters">
        <input
          type="search"
          ref={search}
          aria-label="Search sounds"
          placeholder="Search sounds  /"
          onKeyDown={(event) => {
            if (event.key === "Enter") focusDesk();
          }}
          value={query}
          onChange={(e) => {
            stop();
            setQuery(e.target.value);
          }}
        />
        {Object.entries(facets).map(([name, get]) => (
          <select
            key={name}
            aria-label={name}
            value={filters[name] ?? ""}
            onChange={(e) => {
              stop();
              setFilters({ ...filters, [name]: e.target.value });
            }}
          >
            <option value="">{name}</option>
            {[
              ...new Set(
                [...entries.flatMap(get), filters[name]].filter(Boolean),
              ),
            ]
              .sort()
              .map((value) => (
                <option key={value}>{value}</option>
              ))}
          </select>
        ))}
        <button
          onClick={() => {
            stop();
            setFilters({});
            setQuery("");
          }}
        >
          Clear
        </button>
      </div>
      <div className="browser-columns">
        <aside>
          <p aria-live="polite">
            {matches.length} of {entries.length} sounds
          </p>
          <div
            className="sound-queue"
            ref={queue}
            role="group"
            aria-label="Sound queue"
          >
            {matches.map((item, i) => (
              <button
                key={item.id}
                aria-current={item === entry}
                data-family={item.family}
                onClick={() => select(item)}
              >
                <span>{String(i + 1).padStart(2, "0")}</span>
                <span>
                  {item.title}
                  <small>
                    {item.group}
                    {item.status && " · " + item.status}
                  </small>
                </span>
              </button>
            ))}
          </div>
        </aside>
        <section
          ref={desk}
          className="audition"
          tabIndex={-1}
          aria-label="Audition"
        >
          {!entry ? (
            <p>No sounds match. Clear the filters to start again.</p>
          ) : (
            <>
              <div data-family={entry.family}>
                <p>
                  {entry.group} · {recipe.kind}{" "}
                  {recipe.kind === "sustained" && "· 2 s preview"}
                </p>
                <h2 aria-live="polite">{entry.title}</h2>
                <div className="audio-controls">
                  <button disabled={index === 0} onClick={() => move(-1)}>
                    ↑ Prev
                  </button>
                  <button
                    disabled={index === matches.length - 1}
                    onClick={() => move(1)}
                  >
                    Next ↓
                  </button>
                  <button
                    disabled={!session.ready}
                    className="play-action"
                    onClick={() => {
                      toggle();
                      focusDesk();
                    }}
                  >
                    {busy ? "Stop" : "Play"}
                  </button>
                  <button
                    aria-pressed={repeat}
                    onClick={() => {
                      setRepeat(!repeat);
                      focusDesk();
                    }}
                  >
                    Repeat ×3
                  </button>
                  <button
                    disabled={!session.engine}
                    aria-pressed={auto}
                    onClick={() => {
                      setAuto(!auto);
                      focusDesk();
                    }}
                  >
                    Play on select
                  </button>
                </div>
                <p role="status">
                  {status} · Space play/stop · ↑ K / ↓ J select · L repeat · Esc
                  stop
                </p>
                {session.error && <p role="alert">{session.error}</p>}
                <div className="catalog-stage">
                  <div className="catalog-stage-field">
                    <OutputScope
                      key={`${id}:${session.previewRevision}`}
                      estimates
                      engine={session.engine}
                      active={session.active}
                      family={entry.family}
                      measured
                    />
                    <div className="audio-controls">
                      <button
                        aria-pressed={session.muted}
                        onClick={session.toggleMuted}
                      >
                        Mute
                      </button>
                      <label>
                        Volume {session.volume} dB
                        <input
                          aria-label="Volume"
                          type="range"
                          min={-60}
                          max={0}
                          value={session.volume}
                          onChange={(e) =>
                            session.changeVolume(Number(e.target.value))
                          }
                        />
                      </label>
                    </div>
                  </div>
                </div>
              </div>
              {review && (
                <ReviewPanel
                  selection={{
                    id,
                    recipe,
                    seed: validSeed(seed),
                    parameters: session.controls[id],
                    stop,
                    focus: focusDesk,
                    compare: (next) => {
                      const controls = parametersFor(
                        next,
                        session.controls[id],
                      );
                      for (const [key, p] of Object.entries(
                        next.parameters ?? {},
                      )) {
                        if (controls[key] < p.min || controls[key] > p.max)
                          controls[key] = p.default;
                      }
                      session.applyRecipe(id, next, controls);
                    },
                  }}
                >
                  {review.panel}
                </ReviewPanel>
              )}
              <div className="catalog-playback">
                {parameters.map(([name, p], i) => (
                  <div key={name}>
                    <label>
                      {name} · {Number(session.controls[id][name].toFixed(4))} ·{" "}
                      {p.mode === "live" ? "live" : "next play"}
                      <input
                        aria-label={name}
                        type="range"
                        min={p.min}
                        max={p.max}
                        step="any"
                        value={session.controls[id][name]}
                        onChange={(e) =>
                          session.updateControl(
                            id,
                            name,
                            Number(e.target.value),
                          )
                        }
                      />
                    </label>
                    {i === 0 && (
                      <div className="audio-controls">
                        {(["min", "default", "max"] as const).map(
                          (bound, n) => (
                            <button
                              key={bound}
                              onClick={() => {
                                primary(bound);
                                focusDesk();
                              }}
                            >
                              {n + 1} {bound}
                            </button>
                          ),
                        )}
                      </div>
                    )}
                  </div>
                ))}
                <div className="audio-controls">
                  <label>
                    Seed{" "}
                    <input
                      type="number"
                      min="0"
                      max="4294967295"
                      value={seed}
                      onChange={(e) => changeSeed(e.target.value)}
                    />
                  </label>
                  <button
                    onClick={() => {
                      randomize();
                      focusDesk();
                    }}
                  >
                    R Randomize
                  </button>
                </div>
                {validSeed(seed) === null && (
                  <p role="alert">Enter a seed from 0 to 4294967295.</p>
                )}
              </div>
              {entry.source && (
                <p>
                  Source · {registryItem(entry.source.parent).title} /{" "}
                  <code>{entry.source.exportName}</code>
                </p>
              )}
              {entry.original &&
              JSON.stringify(recipe) === JSON.stringify(entry.original) ? (
                <details>
                  <summary>Original JSON</summary>
                  <pre>{JSON.stringify(recipe, null, 2)}</pre>
                </details>
              ) : (
                <RecipeTools
                  key={id}
                  kind={id}
                  includeSeed
                  original={entry.original ?? entry.recipe}
                  source={entry.source}
                  recipe={recipe}
                  controls={session.controls[id]}
                  seed={validSeed(seed)}
                  onApply={async (next, restore) => {
                    if (review) {
                      const value = restore
                        ? (entry.preset?.seed ?? 42)
                        : validSeed(seed);
                      if (value === null) {
                        session.setError("Enter a valid seed before saving.");
                        return false;
                      }
                      stop();
                      if (
                        !(await review.edit(
                          id,
                          next,
                          value,
                          parametersFor(
                            next,
                            restore ? entry.preset?.parameters : {},
                          ),
                        ))
                      )
                        return false;
                    }
                    session.applyRecipe(id, next);
                    return true;
                  }}
                  onReset={() => {
                    if (review)
                      session.applyRecipe(
                        id,
                        entry.original ?? entry.recipe,
                        entry.preset?.parameters,
                      );
                    else session.resetControl(id);
                    changeSeed(String(entry.preset?.seed ?? 42));
                  }}
                />
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
