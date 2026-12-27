import registry from "../../registry.json" with { type: "json" };
import { createMDX } from "fumadocs-mdx/next";

export default createMDX()({
  reactStrictMode: true,
  // Only the explicitly enabled development server discovers local routes.
  ...(process.env.NODE_ENV === "development" &&
    process.env.AUDIOBITS_TRIAGE === "1" && {
      pageExtensions: ["local.tsx", "local.ts", "tsx", "ts", "jsx", "js"],
    }),
  transpilePackages: ["audiobits"],
  async redirects() {
    const experiences = registry.items
      .filter((item) => item.meta.classification === "experience")
      .map((item) => item.name);
    // Echo Vision is a second presentation of the Echo Probe controller.
    return [...experiences, "echo-vision"].map((slug) => ({
      source: `/catalog/${slug}`,
      destination: `/experiences/${slug}`,
      permanent: true,
    }));
  },
  async rewrites() {
    return [
      {
        source: "/docs/:slug*.md",
        destination: "/llms.mdx/docs/:slug*/content.md",
      },
    ];
  },
});
