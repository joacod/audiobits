import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CatalogDetail } from "../../catalog-detail";
import { CatalogSoundBench } from "../../catalog-sound-bench";
import {
  bundledCatalogEntry,
  bundledDetailDescription,
  catalogEntriesByCategory,
} from "../../../lib/catalog";

export function generateStaticParams() {
  return catalogEntriesByCategory("bundled").map((entry) => ({
    slug: entry.slug,
  }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const bundled = bundledCatalogEntry(slug);
  if (!bundled) notFound();
  return {
    title: bundled.title,
    description: bundledDetailDescription(bundled),
    alternates: { canonical: bundled.href },
  };
}

export default async function CatalogEntryPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const bundled = bundledCatalogEntry(slug);
  if (!bundled) notFound();
  return (
    <CatalogDetail entry={bundled}>
      <CatalogSoundBench slug={bundled.slug} />
    </CatalogDetail>
  );
}
