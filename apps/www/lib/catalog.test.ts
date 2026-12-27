import registry from "../../../registry.json" with { type: "json" };
import { expect, test } from "vitest";
import { validateRecipe } from "audiobits";
import {
  energyChargeExperience,
  lightsaberExperience,
  reactiveThrusterExperience,
} from "./experiences";
import { demos, soundKinds } from "./gallery";
import { catalogEntries, catalogGroups, createCatalogEntries } from "./catalog";
import { experienceSourceFiles } from "./registry";
import { readFileSync } from "node:fs";

test("sound-only installation keeps complete showcase sources available", () => {
  for (const entry of catalogEntries.filter(
    (item) => item.category === "experience",
  )) {
    const item = registry.items.find(
      (item) => item.name === entry.source.item,
    )!;
    expect(
      experienceSourceFiles(entry.source.item).map((file) => file.path),
    ).toEqual(
      item.files
        .filter((file) => file.path.endsWith(".ts"))
        .map((file) => file.path),
    );
    expect(entry.source.files).toContain("host.ts");
    expect(entry.source.files).toContain("index.html");
    for (const file of entry.source.files)
      expect(
        readFileSync(`catalog/experiences/${entry.source.item}/${file}`, "utf8")
          .length,
      ).toBeGreaterThan(0);
  }
});

test("catalog index discovers every registry entry once and groups collections", () => {
  expect(
    Object.entries(catalogGroups).map(([category, group]) => [
      category,
      group.title,
    ]),
  ).toEqual([
    ["experience", "Experiences"],
    ["bundled", "Sounds"],
  ]);
  expect(catalogEntries.map((entry) => entry.category)).toEqual(
    Object.keys(catalogGroups).flatMap((category) => [
      ...registry.items
        .filter(
          (item) =>
            item.meta.classification ===
            (category === "bundled" ? "recipe" : "experience"),
        )
        .map(() => category),
      ...(category === "experience" ? ["experience"] : []),
    ]),
  );
  expect(catalogEntries.map((entry) => entry.slug)).toEqual([
    "lightsaber",
    "riff-reactor",
    "the-rift",
    "reactive-thruster",
    "echo-probe",
    "energy-charge",
    "groove-mixer",
    "echo-vision",
    ...registry.items
      .filter((item) => item.meta.classification === "recipe")
      .map((item) => item.name),
  ]);
  expect(new Set(catalogEntries.map((entry) => entry.slug)).size).toBe(
    catalogEntries.length,
  );
  expect(new Set(catalogEntries.map((entry) => entry.href)).size).toBe(
    catalogEntries.length,
  );
  expect([...soundKinds].sort()).toEqual(
    registry.items
      .filter((item) => item.meta.classification === "recipe")
      .map((item) => item.name)
      .sort(),
  );
  expect(catalogEntries.map((item) => item.slug).sort()).toEqual(
    [...registry.items.map((item) => item.name), "echo-vision"].sort(),
  );
});

test("catalog entries derive links and playback from website metadata", () => {
  const lightsaber = catalogEntries.find(
    (entry) => entry.slug === "lightsaber",
  )!;
  const reactive = catalogEntries.find(
    (entry) => entry.slug === "reactive-thruster",
  )!;
  const charge = catalogEntries.find(
    (entry) => entry.slug === "energy-charge",
  )!;
  expect(energyChargeExperience.href).toBe("/experiences/energy-charge");
  expect(reactiveThrusterExperience.href).toBe(
    "/experiences/reactive-thruster",
  );
  expect(charge).toMatchObject({
    title: energyChargeExperience.title,
    description: energyChargeExperience.description,
    href: "/experiences/energy-charge",
    controls: energyChargeExperience.controls,
    source: { files: energyChargeExperience.sourceFiles },
    preview: { family: "charge" },
  });
  expect(reactive).toMatchObject({
    title: reactiveThrusterExperience.title,
    description: reactiveThrusterExperience.description,
    href: "/experiences/reactive-thruster",
    controls: reactiveThrusterExperience.controls,
    source: { files: reactiveThrusterExperience.sourceFiles },
    preview: { family: "thruster" },
  });
  expect(lightsaber).toMatchObject({
    title: "Lightsaber",
    href: "/experiences/lightsaber",
    preview: { family: "blade" },
    source: { files: lightsaberExperience.sourceFiles },
  });
  expect(lightsaberExperience.title).toBe("Lightsaber");
  expect("playback" in charge).toBe(false);
  expect("playback" in reactive).toBe(false);

  for (const slug of soundKinds) {
    const entry = catalogEntries.find((item) => item.slug === slug);
    const demo = demos[slug];
    expect(entry).toMatchObject({
      category: "bundled",
      title: demo.title,
      description: demo.description,
      href: `/catalog/${slug}`,
      playback: demo.recipe.kind,
      use: demo.use,
      preview: { family: demo.visualFamily },
      source: { exportName: demo.exportName },
    });
    expect(entry).not.toHaveProperty("recipe");
    expect(entry && "controls" in entry).toBe(false);
  }

  const bundledThruster = catalogEntries.find(
    (entry) => entry.slug === "thruster",
  );
  const experienceThruster = catalogEntries.find(
    (entry) => entry.slug === "reactive-thruster",
  );
  expect(bundledThruster).toMatchObject({
    category: "bundled",
    playback: "sustained",
    href: "/catalog/thruster",
  });
  expect(experienceThruster).toMatchObject({
    category: "experience",
    href: "/experiences/reactive-thruster",
  });
});

test.each(["recipe", "experience"])(
  "a future %s is discovered and reports missing presentation setup",
  (classification) => {
    const template = registry.items.find(
      (item) => item.meta.classification === classification,
    )!;
    const future = { ...template, name: "future-sound", title: "Future sound" };
    expect(() => createCatalogEntries([...registry.items, future])).toThrow(
      `future-sound: missing website ${classification} presentation`,
    );
  },
);

test("a future recipe with presentation setup uses registry metadata without inventory edits", () => {
  const template = registry.items.find((item) => item.name === "confirmation")!;
  const future = structuredClone(template);
  future.name = "future-sound";
  future.title = "Future sound";
  future.description = "Registry-owned description.";
  future.meta.exportName = "futureSound";
  future.files = [
    { ...template.files[0], path: "catalog/recipes/future-sound/recipe.ts" },
  ];
  const presentation = demos as Record<
    string,
    (typeof demos)[keyof typeof demos]
  >;
  presentation[future.name] = demos.confirmation;
  try {
    expect(
      createCatalogEntries([...registry.items, future]).find(
        (item) => item.slug === future.name,
      ),
    ).toMatchObject({
      title: future.title,
      description: future.description,
      category: "bundled",
      href: `/catalog/${future.name}`,
      source: {
        exportName: future.meta.exportName,
        file: future.files[0].path,
      },
    });
  } finally {
    delete presentation[future.name];
  }
});

test("Echo Vision installs the existing Echo Probe sound source", () => {
  const entry = catalogEntries.find((item) => item.slug === "echo-vision");
  expect(entry).toMatchObject({ source: { item: "echo-probe" } });
  expect(registry.items.some((item) => item.name === "echo-vision")).toBe(
    false,
  );
});

test("the audition queue has one validated definition per source with its installed export", async () => {
  const { publicSounds } = await import("./public-sounds");
  const { sourceExample, parametersFor } = await import("./gallery");
  expect(new Set(publicSounds.map((item) => item.id)).size).toBe(44);
  const definitions = new Set<string>();
  for (const { source, recipe } of publicSounds) {
    const result = validateRecipe(recipe);
    if (!result.ok) throw new Error(JSON.stringify(result.issues));
    const definition = JSON.stringify(result.recipe);
    expect(definitions.has(definition), source.exportName).toBe(false);
    definitions.add(definition);
    const item = registry.items.find((item) => item.name === source.parent)!;
    const file = item.files.find((f) =>
      f.path.endsWith("/" + source.parent + "/recipe.ts"),
    )!;
    const exportsByName = await import("../../../" + file.path);
    expect(exportsByName[source.exportName]).toEqual(recipe);
    const usage = sourceExample(source, parametersFor(recipe), 17, recipe);
    expect(usage).toContain(
      `import { ${source.exportName} } from "./${file.target.slice(6, -3)}"`,
    );
    expect(usage).toContain(`audio.sound(${source.exportName})`);
  }
});
