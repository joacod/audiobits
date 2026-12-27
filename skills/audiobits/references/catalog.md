# Discover and adapt owned source

Start with the host's existing sounds. Search names, descriptions, tags and
source for the role in the [brief](sound-brief.md), then try synonyms for
the event and material. Compare playback kind, declared parameters and release behavior.
Try the closest candidate unchanged, then adjust its controls with a fixed
seed. Adapt owned source if a specific mismatch remains. Compose a new recipe
when the cause or envelope needs a different mechanism.

For example, compare `tactile-click` for contact with `confirmation` for
success. For continuous propulsion, try `thruster` with live throttle before
choosing a coordinated experience. Offline, inspect local files and any
available reviewed registry manifest. With no suitable local source, follow
[recipe design](recipe-design.md) using installed exports.

In registries with `meta.brief`, compare the four design layers and check
`meta.voices` for export-specific role, material, playback kind and timbre.
For example, `woodEcho` and `glassEcho` share the `echo-probe` install.
Keep the brief out of recipe JSON. A UCS mapping requires both the edition
and a verified CatID. A missing mapping leaves the functional role usable.

The GitHub source registry distributes editable source, independently of the
runtime package. It is available without a monorepo checkout or MCP. From the
consumer's project, inspect available items and the relevant payload:

```sh
npx shadcn@latest list joacod/audiobits
npx shadcn@latest view joacod/audiobits/reactive-thruster
npx shadcn@latest add joacod/audiobits/reactive-thruster
```

Use the [public registry guide](https://github.com/joacod/audiobits/blob/main/catalog/README.md)
and `registry.json` from the same reviewed repository ref for discovery,
capability requirements and file manifests. Append `#<reviewed-full-commit-SHA>`
to registry addresses for reproducible installs. Compare item requirements with
the installed runtime metadata before adding source; do not upgrade the runtime
as a side effect. If needed, inspect source at that ref and copy only the
relevant files, preserving relative imports.

Normal `add` supports these universal entries without React, Tailwind or
`components.json`. In an unconfigured application, `add --dry-run`, `--diff`
and `--view` can request component setup. Use top-level `view` instead and
decline unrelated setup. Review existing-file conflicts and preserve local
changes. Do not use `--overwrite` casually.

Recipes install at `src/sounds/recipes/<id>/`; experiences at
`src/sounds/experiences/<id>/`. Import copied files from the consumer's source
tree, never from `../../catalog/` or unpublished package internals. Current registry items share one compatible runtime line, verified together
against the packed package without rewriting their dependency ranges. The registry
may evolve independently of an older installed runtime.

Recipe items install their definition plus any explicitly listed helpers and guide;
sustained Thruster can use `voice.set()` directly. Experience items install acoustic definitions, a sound controller and
a README with a tested `src/integration.ts` example.

For standalone pitched authoring, install `synth-lead`. Its installed README
uses `./sounds/helpers/instrument` and `./sounds/recipes/synth-lead/recipe`
from `src/integration.ts`, with typed brightness and bend updates and scheduled release. Bend is a live
`-200..200` cent offset with neutral zero; check for `oscillator-detune` support.
Shared helpers live at `src/sounds/helpers/`: `instrument.ts`, `music.ts` and
`mapping.ts`. No Riff song/controller is required. Explicit note/velocity aliases
override their matching parameter values; other controls retain recipe typing.
The native Voice and application-owned engine lifecycle remain unchanged.

For a starter band palette, install `rock-drum-kit`, `picked-bass`,
`electric-guitar-lead` or `rhythm-guitar` independently. Their guides contain
installed-path integrations with activation, Stop and disposal. The kit exports
kick, snare, closed/open hats and crash recipes; its workbench previews the kick.
The lead is sustained with brightness and bend controls. Bass and rhythm guitar
are fixed-envelope one-shots; play separate rhythm-guitar pitches for chords.
These are procedural approximations, not samples or acoustic instrument models.
Use `createInstrument` for pitched recipes and retain the native Voice for
release. Song arrangements and game rules remain outside instrument recipes.

Groove Mixer's `createGroove(audio)` loops drums and bass at 120 BPM.
`start()` requires an activated engine; `setMix(channel, { level, muted })`
balances `drums`, `bass` and its own `master` bus with normalized levels.
Mute preserves level. `stop()` cancels future notes; `dispose()` releases
only the controller. The host owns suspension, gestures and engine disposal.
Install `groove-mixer` for canonical instrument recipes and the integration guide.

Echo Probe's `createEchoProbe(audio)` takes bounded reflection data through
`emit(reflections, { seed, strength })`. Each reflection supplies relative distance,
stereo pan, intensity, and surface character. The controller schedules emission,
pulse-preserving returns, and a sparse late cluster on the audio clock. Material
and propagation filters are independent; reflection intensity and stereo direction
retain separate roles. At 120 ms intervals it favors new pulses and early energy
over older late tails, with two foreground groups and one releasing group.
Its installed guide covers
voice budgets, cancellation, and scheduled times for application feedback.

The Rift's `createRift(audio)` opens a persistent field with `open()`, keeps it
with `settle()` or heals it with `cancel()`, and takes normalized aperture,
tension and instability through `update()`. Without input, the controller
evolves the field and schedules bounded disturbances on the audio clock.
`collapse()` is a deliberate finale that returns to `idle`; `nextPhase` is the
complete transition table, observable through `rift.phase` and `onPhase()`.

Riff Reactor's `createRiff(audio, song)` plays the band of a `RiffSong` from
`start()`, which returns the audio-clock transport (`beatAt`, `timeAt`). It
schedules band events in 150 ms lookahead batches and never plays the lead on
its own: `performLead(index)` plays a charted note immediately until its end,
monophonically, and `choke()` marks a stray input. `setIntensity(0 | 1 | 2)`
lands on the next unscheduled bar line. Judge input against
`beatAt(context.currentTime - riff.latency)`; scoring and charts stay in the
application. Its installed `music.ts` authors scientific pitch names (`C4`,
`F#4`, `Bb3`) in quarter-note beats with `phrase()` and `transpose()`.
`instrument.ts` maps note/velocity inputs to recipe controls; `instruments.ts`
selects picked-string and resonant-percussion recipes. Pitch notation
does not determine timbre; edit the recipe layers, envelopes and filters to shape
the instrument. `createRiff` accepts recipe overrides
as its fourth argument. One-shots keep their envelopes; sustained voices still
need their host to release them. See the installed guide for ranges and examples.

The installed guide defines each controller's bounded inputs and lifecycle.
Activate the application-owned engine before starting a controller, then own
input mapping, suspension and engine disposal. Controllers dispose only their
own sound resources. Demo hosts, HTML, renderers and motion geometry remain in
the repository.

Use [integration](integration.md) for a one-shot host and
[interactions](interactions.md) for sustained and Lightsaber integrations.
Keep the application's entrypoint, events and lifecycle.

## One-shot consumer example

Install `confirmation` and use this code in `src/integration.ts`. Bind `play()`
directly to the existing Save or Confirm click and report rejected activation
promises. Bind Stop to cancellation; the engine owner handles hiding and teardown
as described in [integration](integration.md).

```ts
import { createAudio } from "audiobits";
import { confirmation } from "./sounds/recipes/confirmation/recipe";

const audio = createAudio();
const sound = audio.sound(confirmation);
let request = 0;

// Bind directly to a button click; surface a failed start and allow retry.
export async function play() {
  const token = ++request;
  await audio.start();
  if (token !== request) return;
  sound.play({ parameters: {}, seed: 42 });
}

export function stop() {
  request++;
  audio.stopAll({ tails: "cut" });
}

// Call when removing this integration.
export async function dispose() {
  stop();
  await audio.dispose();
}
```

You own installed source. Catalog source uses 0BSD with no required license
notices or credit. Review later catalog updates as source changes and validate
adapted recipes/controllers against the consumer's runtime. After installation, typechecking, builds and
playback need only local source and `audiobits`, with no registry access.
