# Structured Sound Brief

Start with causal listening. Describe what happened, what vibrated and what
stopped it. Ask which detail must survive a busy mix and which should change
with the action. If the user says "make the switch heavier", try a lower body
at matched level before raising gain. Check whether it still reads as a switch.

Use a sentence for a simple cue. For a reusable design, keep these four layers
of intent together in authoring notes. The brief has its own version. Keep it
outside `Recipe` and pass only the sound definition to `defineSound` or
`validateRecipe`. These fields describe a design, with no requirement for a
registry, MCP server or extra runtime dependency.

## Four layers

1. **Taxonomy** records one functional category (`ui`, `motion`, `foley`,
   `gameplay`, `mechanical`, `ambience` or `instrument`), roles in the
   application and searchable tags. Include optional `ucs.version` and
   `ucs.catId` together only after checking the CatID against that edition of
   the Universal Category System. Omit an uncertain mapping. Keep the role
   even when a physical source has a UCS match.
2. **Source** describes the perceived cause. Choose `solid`, `aerodynamic`,
   `liquid` or `electronic/musical`. Name material, excitation (such as impact,
   friction, airflow, drip or pulse), size, mass and space where meaningful.
   Mark unknowns explicitly. A plastic switch can use oscillators and noise.
3. **Morphology** traces onset, continuant and termination. Choose
   `attack-impulse` for a tick, `attack-decay-closed` for a bounded knock,
   `attack-decay-open` for a lingering ring or `graduated-continuant` for a
   growing texture. Rate `noteToNoise` from 0 (pitched) to 100 (noisy).
   A long decay can still be a one-shot. Choose sustained playback when the
   host must decide when to release.
4. **Timbre** describes perceptual targets on a 0–100 scale, from little to
   much of each quality. Set the basis to `author-intent` for a proposal or
   `listening-panel` for actual listener ratings with documented conditions.
   Compare against the same reference cue. Keep measurements separate.

## Worked example

"Give each toggle a small, dry plastic snap. Make a firm press clearer without
turning it into a success chime." This is a proposed brief for the request.

```json
{
  "version": 1,
  "taxonomy": {
    "category": "ui",
    "roles": ["toggle"],
    "tags": ["switch", "snap", "dry"]
  },
  "source": {
    "domain": "solid",
    "material": "plastic",
    "excitation": "impact",
    "size": "small",
    "mass": "light",
    "space": "close"
  },
  "morphology": {
    "archetype": "attack-impulse",
    "onset": "short contact tick",
    "continuant": "brief downward pitch sweep",
    "termination": "damped before the next press",
    "noteToNoise": 60
  },
  "timbre": {
    "basis": "author-intent",
    "brightness": 55,
    "warmth": 35,
    "hardness": 70,
    "depth": 20,
    "roughness": 15,
    "sharpness": 50,
    "boominess": 5,
    "wetness": 0
  }
}
```

[Search](catalog.md) for click, switch and toggle. Try `tactile-click` before
building a new recipe. Its play-time `intensity` changes contact gain and
texture cutoff. Compare 0, 0.5 and 1 with seed 42, then vary the seed. If the
snap becomes abrasive, reduce the maximum cutoff in a local copy and repeat
at matched level. Check that a rapid series still leaves confirmation distinct.

## Turn adjectives into experiments

Use these AudioCommons-inspired listening prompts as starting points. A
descriptor score has no direct conversion to Hz, dB or an analyser reading.

| Target     | First change to audition                                                                                                 |
| ---------- | ------------------------------------------------------------------------------------------------------------------------ |
| Brightness | Raise the lowpass cutoff or lift upper modes through the body.                                                           |
| Warmth     | Reduce high-band energy relative to the low mids. Check clarity before adding bass.                                      |
| Hardness   | Shorten the attack and widen the strike bandwidth. Compare the edge at equal level and check onset centroid if measured. |
| Depth      | Lower the body modes while keeping a clear upper cue.                                                                    |
| Roughness  | Add a quiet, slightly offset partial and listen for beating, or blend filtered noise.                                    |
| Sharpness  | Emphasize a brief high edge. Check repeated presses for fatigue.                                                         |
| Boominess  | Extend the low mode decay. Check for masking across consecutive hits.                                                    |
| Wetness    | Compare dry playback with a quiet delayed return. Budget the tail.                                                       |

Map a macro only to declared controls and supported fields. Intensity can
couple gain and cutoff. Size can lower a bank of frequencies. Brightness can
open a filter. For material, choose a preset with different mode ratios and
decays. Tension can raise pitch while leaving the attack intact. If the
chosen sound lacks a control, adapt owned source or select a variant in the
host. Never send speculative parameter names to a voice.

Continue with [recipe design](recipe-design.md) for construction,
[interactions](interactions.md) for repetition and [tooling](tooling.md)
for evidence.
