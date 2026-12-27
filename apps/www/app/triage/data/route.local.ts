import { resolve } from "node:path";
import { localRequest } from "../../../lib/triage-access";
import { StaleReview, triage } from "../../../../../scripts/triage";

async function handle(request: Request) {
  const write = request.method === "POST";
  if (
    process.env.NODE_ENV !== "development" ||
    process.env.AUDIOBITS_TRIAGE !== "1" ||
    !localRequest(request.headers, write) ||
    request.headers.get("x-audiobits-triage") !== "1"
  )
    return new Response(null, { status: 404 });
  const headers = { "Cache-Control": "private, no-store" };
  try {
    const text = write ? await request.text() : "";
    if (text.length > 65536) return new Response(null, { status: 413 });
    const rows = triage(
      resolve(process.cwd(), "../../.audiobits-local"),
      write ? JSON.parse(text) : undefined,
    );
    return Response.json(rows, { headers });
  } catch (error) {
    return new Response(null, {
      headers,
      status: error instanceof StaleReview ? 409 : write ? 400 : 500,
    });
  }
}
export { handle as GET, handle as POST };
