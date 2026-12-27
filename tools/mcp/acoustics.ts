import { execFile } from "node:child_process";
import { dirname, isAbsolute } from "node:path";
import { z } from "zod";
import { errorOutput } from "./contracts.js";
import { ToolError } from "./errors.js";
import { installedRuntime } from "./project.js";

const info = z.strictObject({
  protocol: z.literal(1),
  runtimeVersion: z.string().min(1).max(100),
  schemaVersion: z.literal(1),
  renderer: z.literal("Chromium OfflineAudioContext"),
  rendererVersion: z.string().regex(/^\d+(\.\d+){3}$/),
});
const parameters = z.record(
  z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/),
  z.number(),
);
const rate = z.union([z.literal(44100), z.literal(48000)]);
export const settings = z.strictObject({
  recipe: z.unknown().nonoptional(),
  parameters: parameters.default({}),
  sampleRate: rate.default(48000),
  seed: z.uint32().default(42),
});
const ratio = z.number().min(0).max(1);
const time = z.number().min(0).max(12).nullable();
const report = info.extend({
  sampleRate: rate,
  seed: z.uint32(),
  parameters,
  masterGainDb: z.literal(-12),
  gainDb: z.literal(0),
  pan: z.literal(0),
  gateSeconds: z.number().positive().max(60),
  renderSeconds: z.number().positive().max(12),
  truncated: z.boolean(),
  peakDbfs: z.number().nullable(),
  clipping: z.boolean(),
  dc: z.number().nonnegative(),
  silence: z.boolean(),
  kWeightedEnergyProxy: z.number().nonnegative(),
  spectrum: z
    .strictObject({
      low: ratio,
      mid: ratio,
      high: ratio,
      above300: ratio,
      centroidHz: z.number().nonnegative().max(24000),
      spreadHz: z.number().nonnegative().max(24000),
      flatness: ratio,
    })
    .nullable(),
  onsetSeconds: time,
  attackSeconds: time,
  activeSeconds: time,
  tailSeconds: time,
  warnings: z
    .array(
      z.enum([
        "silence",
        "dc-offset",
        "clipping",
        "low-headroom",
        "window-limit",
      ]),
    )
    .max(5),
});
export const acousticsOutput = z
  .union([report, errorOutput])
  .meta({ type: "object" });

function failure(code: string, message: string) {
  return new ToolError(
    code,
    message,
    "Check the trusted local renderer and its Chromium installation. Reconnect with a matching checkout or continue with validate_recipe.",
  );
}

// No shell, inherited stdin or project-selected executable. Both probe and
// render use one bounded JSON exchange. Drain diagnostics away from MCP.
async function exchange(path: string, request: object, signal?: AbortSignal) {
  const input = JSON.stringify(request);
  if (Buffer.byteLength(input) > 65536)
    throw failure("renderer-input-limit", "Analysis input exceeds 64 KiB.");
  if (signal?.aborted)
    throw failure("request-cancelled", "Offline analysis was cancelled.");
  const timeout = AbortSignal.timeout(5000);
  const stop = signal ? AbortSignal.any([timeout, signal]) : timeout;
  return new Promise<unknown>((accept, reject) => {
    const child = execFile(
      process.execPath,
      [path],
      {
        cwd: dirname(path),
        maxBuffer: 32768,
        killSignal: "SIGKILL",
      },
      (error, stdout) => {
        if (stop.aborted) {
          reject(
            signal?.aborted
              ? failure("request-cancelled", "Offline analysis was cancelled.")
              : failure(
                  "renderer-timeout",
                  "Local renderer exceeded five seconds.",
                ),
          );
        } else if (error) {
          reject(
            failure(
              "renderer-unavailable",
              "Local rendering failed or exceeded its output limit.",
            ),
          );
        } else {
          try {
            accept(JSON.parse(stdout));
          } catch {
            reject(
              failure(
                "renderer-protocol",
                "Expected one JSON renderer response.",
              ),
            );
          }
        }
      },
    );
    // Let Playwright close Chromium on SIGTERM. Enforce termination even
    // if the configured process ignores cancellation.
    let forced: ReturnType<typeof setTimeout> | undefined;
    const cancel = () => {
      child.kill("SIGTERM");
      forced = setTimeout(() => child.kill("SIGKILL"), 500);
    };
    stop.addEventListener("abort", cancel, { once: true });
    child.once("close", () => {
      stop.removeEventListener("abort", cancel);
      clearTimeout(forced);
    });
    child.stdin!.on("error", () => {
      if (!stop.aborted)
        reject(failure("renderer-unavailable", "Renderer closed its input."));
    });
    child.stdin!.end(input);
  });
}

export async function localRenderer(path: string) {
  if (!isAbsolute(path))
    throw failure("renderer-unavailable", "Renderer path must be absolute.");
  const probe = info.safeParse(await exchange(path, { protocol: 1 }));
  if (!probe.success)
    throw failure("renderer-protocol", "Unsupported local renderer handshake.");
  const identity = probe.data;
  return async (
    projectPath: string | undefined,
    input: z.infer<typeof settings>,
    signal: AbortSignal,
  ) => {
    const { runtime, validation } = await installedRuntime(
      { operation: "validate", projectPath, recipe: input.recipe },
      signal,
    );
    if (
      runtime.version !== identity.runtimeVersion ||
      runtime.capabilities.schemaVersion !== identity.schemaVersion
    )
      throw failure(
        "renderer-mismatch",
        "Local renderer and installed runtime versions must match.",
      );
    if (!validation?.ok)
      throw new ToolError(
        "invalid-recipe",
        "Installed validation rejected the recipe.",
        "Use validate_recipe to inspect issues before rendering.",
      );
    const declarations = (validation.recipe.parameters ?? {}) as Record<
      string,
      { min: number; max: number; default: number }
    >;
    for (const [key, value] of Object.entries(input.parameters)) {
      if (
        !Object.hasOwn(declarations, key) ||
        value < declarations[key].min ||
        value > declarations[key].max
      )
        throw new ToolError(
          "invalid-control",
          "Undeclared or out-of-range parameter.",
          "Check the recipe's parameter names and bounds.",
        );
    }
    const result = report.safeParse(
      await exchange(
        path,
        {
          protocol: identity.protocol,
          runtimeVersion: runtime.version,
          ...input,
          recipe: validation.recipe,
        },
        signal,
      ),
    );
    if (!result.success)
      throw failure("renderer-protocol", "Invalid offline report.");
    const data = result.data;
    if (
      data.runtimeVersion !== identity.runtimeVersion ||
      data.rendererVersion !== identity.rendererVersion
    )
      throw failure(
        "renderer-mismatch",
        "Renderer changed during this session.",
      );
    if (
      data.gateSeconds !==
        (validation.recipe.kind === "sustained"
          ? 2
          : validation.recipe.duration) ||
      data.truncated !== data.warnings.includes("window-limit") ||
      data.sampleRate !== input.sampleRate ||
      data.seed !== input.seed ||
      Object.keys(data.parameters).length !==
        Object.keys(declarations).length ||
      Object.entries(declarations).some(
        ([key, p]) =>
          data.parameters[key] !==
          (Object.hasOwn(input.parameters, key)
            ? input.parameters[key]
            : p.default),
      )
    )
      throw failure(
        "renderer-protocol",
        "Offline report settings do not match the request.",
      );
    return data;
  };
}
