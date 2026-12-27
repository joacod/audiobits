import Link from "next/link";
import { ExperienceLink } from "./experience-link";
import { BrandMark } from "../icons/brand-mark";
import { GithubIcon } from "../icons/github-icon";
import { NpmIcon } from "../icons/npm-icon";
import { BrowserNotice } from "./browser-notice";

const github = "https://github.com/joacod/audiobits";

export function SiteHeader({
  current,
}: {
  current?: "home" | "catalog" | "experiences";
}) {
  return (
    <header className="site-header">
      <nav className="site-nav" aria-label="Main navigation">
        <ExperienceLink href="/" className="wordmark">
          <BrandMark size={28} />
          AudioBits
        </ExperienceLink>
        <div className="site-nav-links">
          <Link
            href="/experiences"
            aria-current={current === "experiences" ? "page" : undefined}
          >
            Experiences
          </Link>
          <Link
            href="/catalog"
            aria-current={current === "catalog" ? "page" : undefined}
          >
            Sounds
          </Link>
          <Link href="/docs">Docs</Link>
          <a
            target="_blank"
            rel="noopener noreferrer"
            href={github}
            className="site-brand-link"
            aria-label="GitHub"
            title="AudioBits on GitHub"
          >
            <GithubIcon />
          </a>
          <a
            target="_blank"
            rel="noopener noreferrer"
            href="https://www.npmjs.com/package/audiobits"
            className="site-brand-link"
            aria-label="npm"
            title="AudioBits on npm"
          >
            <NpmIcon />
          </a>
        </div>
      </nav>
      <BrowserNotice />
    </header>
  );
}
