import type { Recipe } from "audiobits";

export function controlStates(recipe: Recipe) {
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
