import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { createServer } from "./server.js";

import { parseArgs } from "node:util";
import { localRenderer } from "./acoustics.js";
import { diagnostic } from "./errors.js";

const options = {
  project: { type: "string" },
  renderer: { type: "string" },
} as const;
let args;
try {
  args = parseArgs({ options }).values;
} catch {
  process.stderr.write(
    "Usage: node mcp.mjs [--project <consumer-project>] [--renderer <absolute-script-path>]\n",
  );
  process.exit(1);
}
if (args.project !== undefined) {
  try {
    process.chdir(args.project);
  } catch {
    process.stderr.write("AudioBits MCP consumer project is unavailable.\n");
    process.exit(1);
  }
}
const analyze =
  args.renderer === undefined
    ? undefined
    : await localRenderer(args.renderer).catch((error) => {
        process.stderr.write(JSON.stringify(diagnostic(error)) + "\n");
        return undefined;
      });

const handle = serveStdio(() => createServer(analyze), {
  onerror: () => process.stderr.write("AudioBits MCP transport error.\n"),
});
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    void handle.close().then(() => process.exit(0));
  });
}
