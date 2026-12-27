import type { Metadata } from "next";
import { CatalogPage } from "../catalog-page";

export const metadata: Metadata = {
  title: "Experiences",
  description:
    "Play interactive audio experiences and install their sound controllers in your project.",
  alternates: { canonical: "/experiences" },
};

export default function Page() {
  return <CatalogPage category="experience" />;
}
