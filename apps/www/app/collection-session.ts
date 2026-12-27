"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createAudio } from "audiobits";
import type {
  AudioEngine,
  AudioState,
  Bus,
  Recipe,
  Sound,
  Voice,
} from "audiobits";
import { parametersFor, sounds } from "../lib/gallery";
import { prepareAudioPlayback } from "../lib/audio-gestures";

export type Preview = {
  id: string;
  recipe: Recipe;
  settings?: { seed: number; parameters: Record<string, number> };
  preset?: {
    gainDb?: number;
    pan?: number;
    seed?: number;
    parameters?: Record<string, number>;
  };
};

const subscribeHydration = () => () => {};

export function useCollectionSession(queue?: readonly Preview[]) {
  const definitions = useRef<Partial<Record<string, Sound>>>({});
  const voices = useRef<Partial<Record<string, Voice>>>({});
  const audition = !!queue;
  const [entries] = useState<Record<string, Preview>>(() =>
    Object.fromEntries(
      (
        queue ?? Object.entries(sounds).map(([id, recipe]) => ({ id, recipe }))
      ).map((entry) => [entry.id, entry]),
    ),
  );
  const seeds = useRef<Record<string, number | null>>({});
  const timer = useRef<number | undefined>(undefined);
  const audio = useRef<AudioEngine | null>(null);
  const request = useRef(0);
  const soundRequests = useRef<Partial<Record<string, number>>>({});
  const route = useRef<Bus | null>(null);
  const [recipes, setRecipes] = useState<Record<string, Recipe>>(() =>
    Object.fromEntries(
      Object.values(entries).map(({ id, recipe }) => [id, recipe]),
    ),
  );
  const [controls, setControls] = useState(() =>
    Object.fromEntries(
      Object.values(entries).map(({ id, recipe, preset, settings }) => [
        id,
        parametersFor(recipe, settings?.parameters ?? preset?.parameters),
      ]),
    ),
  );
  const controlValues = useRef(controls);
  const [previewRevision, setPreviewRevision] = useState(0);
  const [playing, setPlaying] = useState<Partial<Record<string, string>>>({});
  const [volume, setVolume] = useState(0);
  const volumeValue = useRef(0);
  const [started, setStarted] = useState<AudioEngine | null>(null);
  const [state, setState] = useState<AudioState>("idle");
  const [error, setError] = useState("");
  const [muted, setMuted] = useState(false);
  const [current, setCurrent] = useState<string | null>(null);
  const ready = useSyncExternalStore(
    subscribeHydration,
    () => true,
    () => false,
  );

  const stopAll = useCallback(() => {
    request.current++;
    window.clearTimeout(timer.current);
    audio.current?.stopAll({ tails: "cut" });
    voices.current = {};
    if (audition) {
      for (const sound of Object.values(definitions.current)) sound?.dispose();
      definitions.current = {};
    }
    setPlaying({});
  }, [audition]);
  useEffect(() => {
    const requests = request;
    const engine = createAudio();
    audio.current = engine;

    const unsubscribe = engine.subscribe(setState);
    const hide = () => {
      if (document.hidden) {
        stopAll();
        void engine.suspend().catch(() => {});
      }
    };
    const interrupt = () => stopAll();
    const pageHide = (event: PageTransitionEvent) => {
      stopAll();
      if (!event.persisted) void engine.dispose().catch(() => {});
    };
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", pageHide);
    if (audition) window.addEventListener("blur", interrupt);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", pageHide);
      window.removeEventListener("blur", interrupt);
      window.clearTimeout(timer.current);
      requests.current++;
      unsubscribe();
      route.current = null;
      audio.current = null;
      definitions.current = {};
      voices.current = {};
      void engine.dispose().catch(() => {});
    };
  }, [stopAll, audition]);
  const resetControl = useCallback(
    (kind: string) => {
      const next = parametersFor(
        entries[kind].recipe,
        entries[kind].preset?.parameters,
      );
      controlValues.current = { ...controlValues.current, [kind]: next };
      setControls(controlValues.current);
    },
    [entries],
  );
  const applyRecipe = useCallback(
    (kind: string, recipe: Recipe, parameters?: Record<string, number>) => {
      stopAll();
      setError("");
      definitions.current[kind]?.dispose();
      delete definitions.current[kind];
      setPreviewRevision((value) => value + 1);
      setRecipes((value) => ({ ...value, [kind]: recipe }));
      controlValues.current = {
        ...controlValues.current,
        [kind]: parametersFor(recipe, parameters),
      };
      setControls(controlValues.current);
    },
    [stopAll],
  );
  const setSeed = useCallback((kind: string, seed: number | null) => {
    seeds.current[kind] = seed;
  }, []);

  function updateControl(kind: string, name: string, value: number) {
    const next = { ...controlValues.current[kind], [name]: value };
    controlValues.current = { ...controlValues.current, [kind]: next };
    setControls(controlValues.current);
    try {
      if (
        recipes[kind].parameters?.[name].mode === "live" &&
        voices.current[kind]?.state === "active"
      )
        voices.current[kind]?.set({ [name]: value });
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Control update failed.",
      );
    }
  }
  function stop(kind: string) {
    soundRequests.current[kind] = (soundRequests.current[kind] ?? 0) + 1;
    voices.current[kind]?.stop();
    delete voices.current[kind];
    setPlaying((value) => ({ ...value, [kind]: "stopped" }));
  }
  async function play(kind: string, repeat = false) {
    const engine = audio.current;
    if (document.hidden) return;
    if (!engine) {
      setError("Audio is still loading. Retry Play.");
      return;
    }
    const preset = entries[kind].preset;
    const seed =
      seeds.current[kind] === undefined
        ? (entries[kind].settings?.seed ?? preset?.seed ?? 42)
        : seeds.current[kind];
    if (seed == null) {
      setError("Enter a valid seed before Play.");
      return;
    }
    const sustained = recipes[kind].kind === "sustained";
    if (sustained && voices.current[kind]?.state === "active") return;
    const token = request.current;
    const soundToken = soundRequests.current[kind] ?? 0;
    setError("");
    setPlaying((value) => ({ ...value, [kind]: "starting" }));
    try {
      prepareAudioPlayback();
      await engine.start();
      if (
        audio.current !== engine ||
        token !== request.current ||
        (soundRequests.current[kind] ?? 0) !== soundToken ||
        document.hidden
      )
        return;
      if (sustained && voices.current[kind]?.state === "active") return;
      if (!route.current) {
        route.current = engine.bus("effects");
        route.current.setGainDb(volumeValue.current, 0.1);
      }
      setStarted(engine);
      setCurrent(kind);
      const definition = (definitions.current[kind] ??= engine.sound(
        recipes[kind],
      ));
      let remaining = repeat ? 3 : 1;
      const trigger = () => {
        if (token !== request.current || document.hidden) return;
        const voice = definition.play({
          ...(preset?.gainDb !== undefined && { gainDb: preset.gainDb }),
          ...(preset?.pan !== undefined && { pan: preset.pan }),
          seed,
          bus: route.current!,
          parameters: controlValues.current[kind],
        });
        voices.current[kind] = voice;
        setPreviewRevision((value) => value + 1);
        setPlaying((value) => ({
          ...value,
          [kind]: sustained ? "running" : "playing",
        }));
        if (audition && sustained)
          timer.current = window.setTimeout(() => voice.stop(), 2000);
        void voice.ended.then(() => {
          if (audio.current === engine && voices.current[kind] === voice) {
            window.clearTimeout(timer.current);
            if (--remaining > 0) {
              timer.current = window.setTimeout(() => {
                try {
                  trigger();
                } catch (cause) {
                  stopAll();
                  setError(
                    cause instanceof Error ? cause.message : "Playback failed.",
                  );
                }
              }, 180);
              return;
            }
            delete voices.current[kind];
            setPlaying((value) => ({
              ...value,
              [kind]: sustained ? "stopped" : "ready",
            }));
          }
        });
      };
      trigger();
    } catch (cause) {
      if (audio.current === engine && token === request.current) {
        setPlaying((value) => ({
          ...value,
          [kind]: sustained ? "stopped" : "retry Play",
        }));
        setError(
          `${cause instanceof Error ? cause.message : "Audio failed."} Retry Play.`,
        );
      }
    }
  }
  function toggleMuted() {
    const next = !muted;
    audio.current?.setMuted(next);
    setMuted(next);
  }
  function changeVolume(value: number) {
    volumeValue.current = value;
    setVolume(value);
    try {
      route.current?.setGainDb(value, 0.1);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Volume failed.");
    }
  }
  const active = Object.values(playing).some(
    (value) => value === "running" || value === "playing",
  );

  return {
    ready,
    previewRevision,
    recipes,
    controls,
    playing,
    volume,
    engine: started,
    state,
    error,
    muted,
    current,
    active,
    play,
    stop,
    stopAll,
    updateControl,
    resetControl,
    setSeed,
    applyRecipe,
    toggleMuted,
    changeVolume,
    setPlaying,
    setError,
  };
}
