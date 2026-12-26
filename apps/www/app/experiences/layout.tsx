import type { ReactNode } from "react";
import { SiteHeader } from "../site-header";
import "../catalog.css";

export default function ExperiencesLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <main className="foundation catalog-page">
      <SiteHeader current="experiences" />
      {children}
    </main>
  );
}
