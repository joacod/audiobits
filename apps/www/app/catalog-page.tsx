import Link from "next/link";
import { catalogGroups, type CatalogCategory } from "../lib/catalog";
import { CatalogCards } from "./catalog-cards";

export function CatalogPage({ category }: { category: CatalogCategory }) {
  return (
    <div className="catalog-index">
      <h1>{catalogGroups[category].title}</h1>
      <p className="catalog-intro">
        {category === "experience" ? (
          "Open a scene and hear how it responds to your gestures."
        ) : (
          <>
            Play. Adjust. Add to project.{" "}
            <Link className="catalog-open" href="/catalog/browse">
              Browse all sounds, kit voices and experience parts →
            </Link>
          </>
        )}
      </p>
      <CatalogCards category={category} />
      <footer className="catalog-footer">
        <Link href="/docs/catalog">Catalog and installation guide</Link>
      </footer>
    </div>
  );
}
