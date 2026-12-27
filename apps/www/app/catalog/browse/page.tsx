import type { Metadata } from "next";
import { publicSounds } from "../../../lib/public-sounds";
import { SoundBrowser } from "../../sound-browser";

export const metadata: Metadata = {
  title: "Sound browser",
  alternates: { canonical: "/catalog/browse" },
};

export default function Page() {
  return <SoundBrowser entries={publicSounds} />;
}
