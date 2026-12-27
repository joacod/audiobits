import registry from "../../registry.json" with { type: "json" };
import { createMDX } from "fumadocs-mdx/next";

export default createMDX()({
  reactStrictMode: true,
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
