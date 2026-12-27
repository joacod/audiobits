import type { Metadata } from "next";
import { CatalogPage } from "../catalog-page";

export const metadata: Metadata = {
  title: "Sounds",
  description:
    "Preview individual sounds, adjust their parameters and copy the recipes into your project.",
  alternates: { canonical: "/catalog" },
};

export default function Page() {
  return <CatalogPage category="bundled" />;
}
