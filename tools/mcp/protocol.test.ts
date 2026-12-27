import { readFile, writeFile, mkdir, symlink } from "node:fs/promises";
import { resolve } from "node:path";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, expect, test } from "vitest";
import registry from "../../registry.json" with { type: "json" };
import { fixture, protocolClient, call } from "./fixtures.js";

let external: Awaited<ReturnType<typeof fixture>>;
let connection: Awaited<ReturnType<typeof protocolClient>>;
const recipe = {
  schemaVersion: 1,
  kind: "one-shot",
  duration: 0.1,
  layers: [
    {
      id: "tone",
      startOffset: 0.045,
      source: { type: "oscillator", waveform: "sine", frequency: 440 },
      gainDb: -12,
      envelope: { attack: 0.005, decay: 0.02, sustain: 0.1, release: 0.02 },
    },
  ],
};

beforeAll(async () => {
  external = await fixture();
  connection = await protocolClient(external.consumer);
});
afterAll(async () => {
  await connection?.client.close();
  await external?.cleanup();
});

test("actual SDK client initializes stdio and discovers precisely five tools", async () => {
  expect(connection.client.getServerVersion()?.name).toBe("audiobits-local");
  const tools = await connection.client.listTools();
  expect(tools.tools.map((tool) => tool.name).sort()).toEqual([
    "check_compatibility",
    "get_catalog_item",
    "inspect_project",
    "search_catalog",
    "validate_recipe",
  ]);
  for (const tool of tools.tools) {
    expect(tool.outputSchema).toMatchObject({
      type: "object",
      anyOf: expect.arrayContaining([
        expect.objectContaining({
          required: ["diagnostic"],
          additionalProperties: false,
          properties: {
            diagnostic: expect.objectContaining({
              required: ["code", "message", "action"],
              additionalProperties: false,
            }),
          },
        }),
      ]),
    });
    for (const branch of tool.outputSchema!.anyOf as object[])
      expect(branch).toMatchObject({
        type: "object",
        additionalProperties: false,
      });
  }
  expect(connection.stderr()).toBe("");
});

test("cwd and explicit resolution use packed external ESM exports", async () => {
  const inspected = await call(connection.client, "inspect_project");
  expect(inspected.error).toBe(false);
  expect(inspected.data.version).toBe(external.version);
  expect(inspected.data.packagePath).toBe(
    resolve(external.consumer, "node_modules/audiobits"),
  );
  expect(inspected.data.schema.$defs.Recipe).toBeDefined();
  expect(inspected.data.capabilities.recipe.sources).toContain("oscillator");
  expect(inspected.data.capabilities.runtime).toContain("layer-start-offset");
  expect(inspected.data.capabilities.recipe.layerStartOffset).toMatchObject({
    unit: "seconds",
    default: 0,
    values: ["number"],
  });
  const explicit = await call(connection.client, "inspect_project", {
    projectPath: external.consumer,
  });
  expect(explicit.data).toEqual(inspected.data);
  const compact = await call(connection.client, "inspect_project", {
    compact: true,
  });
  expect(compact.data).toEqual({
    version: external.version,
    capabilities: inspected.data.capabilities,
    diagnostics: inspected.data.diagnostics,
  });
});

test("packed validateRecipe returns structural, semantic and resource issues", async () => {
  const valid = await call(connection.client, "validate_recipe", { recipe });
  expect(valid.data.validation.ok).toBe(true);
  expect(valid.data.validation.recipe.layers[0].startOffset).toBe(0.045);
  const invalid = await call(connection.client, "validate_recipe", {
    recipe: { ...recipe, duration: -1, extra: true },
  });
  expect(invalid.data.validation.ok).toBe(false);
  expect(invalid.data.validation.issues).toContainEqual(
    expect.objectContaining({ code: "range", path: '$["duration"]' }),
  );
  expect(invalid.data.validation.issues).toContainEqual(
    expect.objectContaining({ code: "unknown-field", path: '$["extra"]' }),
  );
  const semantic = await call(connection.client, "validate_recipe", {
    recipe: {
      ...recipe,
      parameters: { level: { mode: "play", min: 1, max: 1, default: 1 } },
    },
  });
  expect(semantic.data.validation.issues).toContainEqual(
    expect.objectContaining({
      code: "range",
      path: '$["parameters"]["level"]',
    }),
  );
  const resource = await call(connection.client, "validate_recipe", {
    recipe: { ...recipe, layers: Array(33).fill(recipe.layers[0]) },
  });
  expect(
    resource.data.validation.issues.some(
      (issue: { code: string }) => issue.code === "resource-limit",
    ),
  ).toBe(true);
});

test("offline pages cover every install and reject invalid or reused cursors across searches", async () => {
  const names: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await call(connection.client, "search_catalog", {
      cursor,
      limit: 7,
    });
    expect(page.error).toBe(false);
    expect(page.data.total).toBe(registry.items.length);
    expect(page.data.items.length).toBeLessThanOrEqual(7);
    names.push(...page.data.items.map((item: { name: string }) => item.name));
    expect(names.length).toBeLessThanOrEqual(registry.items.length);
    cursor = page.data.nextCursor;
    if (names.length === 7) {
      for (const args of [
        { cursor, query: "click" },
        { cursor, role: "echo" },
        { cursor: "broken" },
      ]) {
        const invalid = await call(connection.client, "search_catalog", args);
        expect(invalid.error).toBe(true);
        expect(invalid.response.structuredContent).toEqual(invalid.data);
        expect(invalid.data.diagnostic).toMatchObject({
          code: "invalid-cursor",
          message: expect.any(String),
          action: expect.any(String),
        });
      }
    }
  } while (cursor);
  expect(cursor).toBeNull();
  expect(names.length).toBeGreaterThan(10);
  expect(names).toEqual(
    registry.items
      .map((item) => item.name)
      .sort((a, b) => a.localeCompare(b, "en")),
  );
});

test("facets and reasons describe a single matching export within an install", async () => {
  const filters = {
    category: "foley",
    role: "echo",
    domain: "solid",
    material: "wood",
    kind: "one-shot",
    tags: ["sonar", "pulse"],
    timbre: "warmth",
  };
  const found = await call(connection.client, "search_catalog", filters);
  expect(found.response.structuredContent).toEqual(found.data);
  expect(found.data.items).toMatchObject([
    {
      name: "echo-probe",
      matchingExports: ["woodEcho"],
      matchReasons: expect.arrayContaining([
        "material=wood",
        "role=echo",
        "timbre=warmth",
      ]),
    },
  ]);
  for (const override of [
    { material: "glass" },
    { kind: "sustained" },
    { tags: ["sonar", "toggle"] },
    { ucs: { version: "fixture", catId: "TEST" } },
  ]) {
    const empty = await call(connection.client, "search_catalog", {
      ...filters,
      ...override,
    });
    expect(empty.data).toMatchObject({ items: [], total: 0, nextCursor: null });
  }
});

test("offline search, metadata and compatibility need no GitHub access", async () => {
  const found = await call(connection.client, "search_catalog", {
    query: "soft completed action",
  });
  expect(found.data.items[0].name).toBe("confirmation");
  const item = await call(connection.client, "get_catalog_item", {
    name: "confirmation",
  });
  expect(item.data.sources).toBeUndefined();
  expect(item.data.installation.install).toContain(`#${found.data.revision}`);
  expect(item.data.files[0].sha256).toMatch(/^[a-f0-9]{64}$/);
  const source = await call(connection.client, "get_catalog_item", {
    name: "confirmation",
    projectPath: resolve("."),
    sourcePaths: [item.data.files[0].path],
  });
  expect(source.data.sources).toMatchObject([
    {
      origin: "local",
      sha256: item.data.files[0].sha256,
      content: expect.stringContaining("export const confirmation"),
    },
  ]);
  expect(
    (
      await call(connection.client, "check_compatibility", {
        name: "energy-charge",
      })
    ).data.compatible,
  ).toBe(true);
});

test("invalid projects, missing runtime, ancestor installation and incompatible exports fail clearly", async () => {
  expect(
    (
      await call(connection.client, "inspect_project", {
        projectPath: resolve(external.directory, "absent"),
      })
    ).data.diagnostic.code,
  ).toBe("invalid-project");
  expect(
    (
      await call(connection.client, "inspect_project", {
        projectPath: external.missing,
      })
    ).data.diagnostic.code,
  ).toBe("runtime-missing");
  const nested = resolve(external.consumer, "nested");
  await mkdir(nested);
  await writeFile(resolve(nested, "package.json"), '{"private":true}');
  expect(
    (await call(connection.client, "inspect_project", { projectPath: nested }))
      .data.diagnostic.code,
  ).toBe("runtime-missing");
  const bad = resolve(external.directory, "bad");
  await mkdir(resolve(bad, "node_modules/audiobits"), { recursive: true });
  await writeFile(resolve(bad, "package.json"), '{"private":true}');
  await writeFile(
    resolve(bad, "node_modules/audiobits/package.json"),
    '{"name":"audiobits","version":"0.0.0","exports":{}}',
  );
  expect(
    (await call(connection.client, "inspect_project", { projectPath: bad }))
      .data.diagnostic.code,
  ).toBe("runtime-incompatible");
});

test("malformed requests and tool errors recover without corrupting stdio", async () => {
  for (const [name, args] of [
    ["inspect_project", { projectPath: 42 }],
    ["search_catalog", { limit: -1 }],
    ["search_catalog", { limit: 11 }],
    ["search_catalog", { ucs: { catId: "TEST" } }],
    ["search_catalog", { unexpected: true }],
    ["get_catalog_item", { name: "../LICENSE" }],
    ["validate_recipe", {}],
    ["check_compatibility", {}],
  ] as const) {
    const response = await connection.client
      .callTool({ name, arguments: args })
      .catch((error) => error);
    expect(
      response.isError === true || response instanceof Error,
      `${name}: ${JSON.stringify(response)}`,
    ).toBe(true);
  }
  expect(
    (await call(connection.client, "get_catalog_item", { name: "unknown" }))
      .data.diagnostic.code,
  ).toBe("unknown-item");
  expect(
    (
      await call(connection.client, "get_catalog_item", {
        name: "confirmation",
        sourcePaths: ["LICENSE", "package.json"],
      })
    ).data.diagnostic.code,
  ).toBe("undeclared-source");
  expect((await call(connection.client, "inspect_project")).error).toBe(false);
});

test("package-manager symlinks resolve the selected installed runtime", async () => {
  const linked = resolve(external.directory, "linked");
  await mkdir(resolve(linked, "node_modules"), { recursive: true });
  await writeFile(resolve(linked, "package.json"), '{"private":true}');
  await symlink(
    resolve(external.consumer, "node_modules/audiobits"),
    resolve(linked, "node_modules/audiobits"),
    "dir",
  );
  expect(
    (await call(connection.client, "inspect_project", { projectPath: linked }))
      .data.version,
  ).toBe(external.version);
});

test("external version and missing capabilities override the monorepo installation", async () => {
  const packagePath = resolve(external.consumer, "node_modules/audiobits");
  const manifestPath = resolve(packagePath, "package.json");
  const capabilitiesPath = resolve(packagePath, "dist/capabilities.json");
  const originalManifest = await readFile(manifestPath, "utf8");
  const originalCapabilities = await readFile(capabilitiesPath, "utf8");
  try {
    const manifest = JSON.parse(originalManifest);
    const capabilities = JSON.parse(originalCapabilities);
    manifest.version = `${external.version}-consumer-fixture`;
    capabilities.packageVersion = manifest.version;
    capabilities.recipe.waveforms = [];
    capabilities.runtime = capabilities.runtime.filter(
      (feature: string) => feature !== "live-controls",
    );
    await writeFile(manifestPath, JSON.stringify(manifest));
    await writeFile(capabilitiesPath, JSON.stringify(capabilities));
    expect(
      (await call(connection.client, "inspect_project")).data.version,
    ).toBe(manifest.version);
    const checked = await call(connection.client, "check_compatibility", {
      name: "energy-charge",
    });
    expect(checked.data.compatible).toBe(false);
    expect(checked.data.issues).toContainEqual(
      expect.objectContaining({ requirement: "runtime:live-controls" }),
    );
    expect(checked.data.issues).toContainEqual(
      expect.objectContaining({ requirement: "waveforms:sine" }),
    );
  } finally {
    await writeFile(manifestPath, originalManifest);
    await writeFile(capabilitiesPath, originalCapabilities);
  }
});

test("EOF and SIGTERM cause clean server shutdown with protocol-only stdout", async () => {
  const entry = fileURLToPath(new URL("./dist/stdio.js", import.meta.url));
  const eof = spawn(process.execPath, [entry], {
    cwd: external.consumer,
    stdio: ["pipe", "pipe", "pipe"],
  });
  let output = "";
  eof.stdout.on("data", (chunk) => {
    output += chunk.toString();
  });
  const exited = once(eof, "exit");
  eof.stdin.end();
  expect(await exited).toEqual([0, null]);
  expect(output).toBe("");
  const signaled = await protocolClient(external.consumer);
  try {
    const closed = new Promise<void>((accept) => {
      signaled.transport.onclose = accept;
    });
    process.kill(signaled.transport.pid!, "SIGTERM");
    await closed;
    expect(signaled.stderr()).toBe("");
  } finally {
    await signaled.client.close();
  }
});

test("installed runtime console output is isolated and a stuck runtime times out", async () => {
  const entry = resolve(
    external.consumer,
    "node_modules/audiobits/dist/index.js",
  );
  const original = await readFile(entry, "utf8");
  try {
    await writeFile(
      entry,
      `${original}\nconsole.log("installed output"); console.error("installed error");\n`,
    );
    expect((await call(connection.client, "inspect_project")).error).toBe(
      false,
    );
    expect(connection.stderr()).toBe("");
    await writeFile(entry, `${original}\nwhile (true) {}\n`);
    expect(
      (await call(connection.client, "inspect_project")).data.diagnostic.code,
    ).toBe("runtime-timeout");
  } finally {
    await writeFile(entry, original);
  }
  expect((await call(connection.client, "inspect_project")).error).toBe(false);
});

test("EOF cancels an active installed runtime worker and exits cleanly", async () => {
  const packageRoot = resolve(external.consumer, "node_modules/audiobits");
  const entry = resolve(packageRoot, "dist/index.js");
  const original = await readFile(entry, "utf8");
  const child = spawn(
    process.execPath,
    [
      "--import",
      fileURLToPath(new URL("./shutdown-observer.mjs", import.meta.url)),
      fileURLToPath(new URL("./dist/stdio.js", import.meta.url)),
    ],
    { cwd: external.consumer, stdio: ["pipe", "pipe", "pipe"] },
  );
  const started = new Promise<void>((accept) => {
    child.stderr.on("data", (chunk) => {
      if (chunk.toString().includes("worker-online")) accept();
    });
  });
  try {
    await writeFile(entry, `${original}\nwhile (true) {}\n`);
    const initialized = new Promise<void>((accept) => {
      let buffer = "";
      child.stdout.on("data", (chunk) => {
        buffer += chunk.toString();
        if (buffer.includes('"id":0')) accept();
      });
    });
    child.stdin.write(
      JSON.stringify({
        jsonrpc: "2.0",
        id: 0,
        method: "initialize",
        params: {
          protocolVersion: "2025-11-25",
          capabilities: {},
          clientInfo: { name: "shutdown-test", version: "1.0.0" },
        },
      }) + "\n",
    );
    await initialized;
    child.stdin.write(
      JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) +
        "\n",
    );
    child.stdin.write(
      JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "inspect_project", arguments: {} },
      }) + "\n",
    );
    await started;
    const exited = once(child, "exit");
    child.stdin.end();
    expect(await exited).toEqual([0, null]);
  } finally {
    if (child.exitCode === null) child.kill("SIGKILL");
    await writeFile(entry, original);
  }
});

const analysis = "analyze_recipe_acoustics";
async function withRenderer(path: string) {
  return protocolClient(external.consumer, true, undefined, [
    "--renderer",
    path,
  ]);
}

test("absent or protocol-incompatible renderer preserves the five offline tools", async () => {
  const path = resolve(external.directory, "missing-renderer.mjs");
  for (const code of ["renderer-unavailable", "renderer-protocol"]) {
    if (code === "renderer-protocol")
      await writeFile(path, "console.log(JSON.stringify({protocol:999}))");
    const session = await withRenderer(path);
    try {
      expect((await session.client.listTools()).tools).toHaveLength(5);
      expect(JSON.parse(session.stderr()).code).toBe(code);
      expect(
        (await call(session.client, "validate_recipe", { recipe })).data
          .validation.ok,
      ).toBe(true);
    } finally {
      await session.client.close();
    }
  }
});

// Synthetic renderer for protocol failures. The browser suite measures the
// actual signal independently of the offline Node-only MCP checks.
async function rendererFixture(name: string, version = external.version) {
  const path = resolve(external.directory, name + ".mjs");
  const marker = path + ".pid";
  const identity = {
    protocol: 1,
    runtimeVersion: version,
    schemaVersion: 1,
    renderer: "Chromium OfflineAudioContext",
    rendererVersion: "1.2.3.4",
  };
  await writeFile(
    path,
    `
    import {writeFileSync} from "node:fs";
    let text="";
    for await(const chunk of process.stdin) text+=chunk;
    const {runtimeVersion,seed,sampleRate,parameters}=JSON.parse(text);
    const info=${JSON.stringify(identity)};
    if(!runtimeVersion) console.log(JSON.stringify(info));
    else if(seed===1){
      writeFileSync(${JSON.stringify(marker)},String(process.pid));
      setInterval(()=>{},1000);
    }else{
      const output={...info,parameters,sampleRate,seed,masterGainDb:-12,gainDb:0,pan:0,gateSeconds:0.1,renderSeconds:0.14,truncated:false,peakDbfs:null,silence:true,dc:0,clipping:false,spectrum:null,kWeightedEnergyProxy:0,onsetSeconds:null,attackSeconds:null,activeSeconds:null,tailSeconds:null,warnings:["silence"]};
      if(seed===2) output.unexpected=true;
      if(seed===3) output.warnings=["unknown"];
      if(seed===4) output.seed=5;
      console.log(JSON.stringify(output));
    }`,
  );
  return { path, marker };
}

test("opt-in renderer validates the installed version, inputs and strict results", async () => {
  const mismatch = await rendererFixture(
    "mismatch",
    external.version + "-other",
  );
  const other = await withRenderer(mismatch.path);
  try {
    const error = await call(other.client, analysis, { recipe });
    expect(error.data.diagnostic.code).toBe("renderer-mismatch");
    expect(error.response.structuredContent).toEqual(error.data);
  } finally {
    await other.client.close();
  }
  const { path } = await rendererFixture("valid");
  const session = await withRenderer(path);
  try {
    const { client } = session;
    const tool = (await client.listTools()).tools.find(
      (t) => t.name === analysis,
    );
    expect(tool?.inputSchema.additionalProperties).toBe(false);
    expect(tool?.outputSchema?.anyOf).toMatchObject([
      { additionalProperties: false },
      { additionalProperties: false },
    ]);
    const valid = await call(client, analysis, { recipe });
    expect(valid.error).toBe(false);
    expect(valid.data).toMatchObject({
      seed: 42,
      sampleRate: 48000,
      runtimeVersion: external.version,
      peakDbfs: null,
      warnings: ["silence"],
    });
    expect(valid.response.structuredContent).toEqual(valid.data);
    for (const seed of [2, 3, 4]) {
      const invalid = await call(client, analysis, { recipe, seed });
      expect(invalid.error).toBe(true);
      expect(invalid.data.diagnostic.code).toBe("renderer-protocol");
      expect(invalid.response.structuredContent).toEqual(invalid.data);
    }
    expect(
      (await call(client, analysis, { recipe: {} })).data.diagnostic.code,
    ).toBe("invalid-recipe");
    expect(
      (await call(client, analysis, { recipe, parameters: { unknown: 0 } }))
        .data.diagnostic.code,
    ).toBe("invalid-control");
    expect(
      (await call(client, analysis, { recipe, projectPath: external.missing }))
        .data.diagnostic.code,
    ).toBe("runtime-missing");
    expect(session.stderr()).toBe("");
  } finally {
    await session.client.close();
  }
});

test("timeout and MCP cancellation stop active renderer processes and permit recovery", async () => {
  for (const cancel of [true, false]) {
    const { path, marker } = await rendererFixture(
      cancel ? "cancel" : "timeout",
    );
    const { client } = await withRenderer(path);
    const controller = new AbortController();
    try {
      const pending = client.callTool(
        { name: analysis, arguments: { recipe, seed: 1 } },
        { signal: controller.signal },
      );
      await expect.poll(() => readFile(marker, "utf8")).toMatch(/^\d+$/);
      const pid = Number(await readFile(marker, "utf8"));
      if (cancel) {
        controller.abort();
        await expect(pending).rejects.toThrow();
      } else {
        expect((await pending).structuredContent).toMatchObject({
          diagnostic: { code: "renderer-timeout" },
        });
      }
      await expect
        .poll(() => {
          try {
            process.kill(pid, 0);
            return true;
          } catch {
            return false;
          }
        })
        .toBe(false);
      expect((await call(client, analysis, { recipe })).error).toBe(false);
    } finally {
      await client.close();
    }
  }
});
