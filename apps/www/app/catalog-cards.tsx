"use client";

import { useState, type CSSProperties } from "react";
import { ExperienceLink } from "./experience-link";
import { Button } from "@base-ui/react/button";
import { SoundMark } from "../icons/catalog-marks";
import { ThrusterPreviewMark } from "../icons/thruster-preview";
import { BladePreviewMark } from "../icons/blade-preview";
import { SignalArtwork } from "./signal-artwork";
import { ExperienceMark } from "../icons/experience-mark";
import { PlayIcon } from "../icons/play-icon";
import {
  catalogEntriesByCategory,
  type CatalogCategory,
  type CatalogEntry,
} from "../lib/catalog";
import { openCatalogLabel } from "./catalog-label";
import { useCollectionSession } from "./collection-session";

export function CatalogCards({ category }: { category: CatalogCategory }) {
  return category === "experience" ? (
    <Cards category="experience" />
  ) : (
    <SoundCards />
  );
}

function SoundCards() {
  const session = useCollectionSession();
  return (
    <div data-audio-session="catalog">
      <Cards category="bundled" session={session} />
    </div>
  );
}

function Cards({
  category,
  session,
}: {
  category: CatalogCategory;
  session?: ReturnType<typeof useCollectionSession>;
}) {
  const [selected, setSelected] = useState<string>();

  return (
    <div className="catalog-cards">
      {catalogEntriesByCategory(category).map((entry, index) => {
        const sustained =
          entry.category === "bundled" && entry.playback === "sustained";
        const status =
          (entry.category === "bundled" && session
            ? session.playing[entry.slug]
            : undefined) ?? (sustained ? "stopped" : "ready");
        const running =
          sustained && (status === "starting" || status === "running");
        const action = running ? "Stop" : sustained ? "Start" : "Play";
        return (
          <article
            key={entry.slug}
            id={entry.slug}
            className="catalog-card"
            data-catalog-entry={entry.slug}
            data-family={entry.preview.family}
            data-category={entry.category}
            data-status={entry.category === "bundled" ? status : undefined}
          >
            <div className="catalog-card-preview" aria-hidden="true">
              <SignalArtwork family={entry.preview.family} />
              <div className="catalog-cover-glyph">
                <CatalogPreview entry={entry} index={index} />
              </div>
              <span className="catalog-cover-type">
                {entry.category === "experience"
                  ? "Interactive"
                  : entry.playback === "sustained"
                    ? "Sustained"
                    : "One shot"}
              </span>
            </div>
            <div className="catalog-card-copy">
              <h2>
                <ExperienceLink
                  href={entry.href}
                  aria-label={openCatalogLabel(entry)}
                >
                  {entry.title}
                </ExperienceLink>
              </h2>
              <p>{entry.description}</p>
            </div>
            <div className="catalog-card-actions">
              <span aria-hidden="true">
                {entry.category === "experience"
                  ? "Open experience"
                  : "Open sound"}{" "}
                →
              </span>
              {entry.category === "bundled" && session && (
                <Button
                  className="play-action"
                  disabled={!session.ready}
                  aria-label={`${action} ${entry.title.toLowerCase()}`}
                  onClick={() => {
                    setSelected(entry.slug);
                    if (running) session.stop(entry.slug);
                    else {
                      session.stopAll();
                      void session.play(entry.slug);
                    }
                  }}
                >
                  {running ? null : <PlayIcon />}
                  {action}
                </Button>
              )}
            </div>
            {entry.category === "bundled" && (
              <p
                className="sr-only"
                data-testid={`${entry.slug}-state`}
                aria-live="polite"
              >
                {entry.title}: {status}
              </p>
            )}
            {selected === entry.slug && session?.error && (
              <p className="catalog-card-error" role="alert">
                {session.error}
              </p>
            )}
          </article>
        );
      })}
    </div>
  );
}

function CatalogPreview({
  entry,
  index,
}: {
  entry: CatalogEntry;
  index: number;
}) {
  if (entry.category === "bundled")
    return <SoundMark family={entry.preview.family} index={index} />;
  if (entry.preview.family === "pulse")
    return <SoundMark family="pulse" index={3} />;
  if (entry.preview.family === "rift") return <ExperienceMark kind="rift" />;
  if (entry.preview.family === "riff") return <ExperienceMark kind="riff" />;
  if (entry.preview.family === "charge")
    return (
      <div
        className="charge-well"
        style={{ "--charge": 0.75 } as CSSProperties}
      >
        <div className="charge-rings">
          {Array.from({ length: 8 }, (_, i) => (
            <span
              key={i}
              className="charge-ring"
              style={{ "--i": i } as CSSProperties}
            />
          ))}
          <span className="charge-core" />
        </div>
      </div>
    );
  if (entry.preview.family === "thruster")
    return (
      <div className="thruster-field">
        <ThrusterPreviewMark />
      </div>
    );
  return <BladePreviewMark />;
}
