import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { localRequest } from "../../lib/triage-access";
import { Triage } from "./triage";
import "../catalog.css";

export const metadata = {
  title: "Local triage",
  robots: { index: false, follow: false },
};

export default async function Page() {
  if (
    process.env.NODE_ENV !== "development" ||
    process.env.AUDIOBITS_TRIAGE !== "1" ||
    !localRequest(await headers())
  )
    notFound();
  return (
    <main className="foundation catalog-page">
      <Triage />
    </main>
  );
}
