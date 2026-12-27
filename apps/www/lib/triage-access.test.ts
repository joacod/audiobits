import { expect, test } from "vitest";
import { localRequest } from "./triage-access";

test("local review requires loopback and a matching write origin", () => {
  const host = "127.0.0.1:3000";
  const headers = {
    host,
    "x-forwarded-host": host,
    "x-forwarded-for": "127.0.0.1",
  };
  expect(localRequest(new Headers(headers))).toBe(true);
  expect(localRequest(new Headers(headers), true)).toBe(false);
  expect(
    localRequest(new Headers({ ...headers, origin: "http://" + host }), true),
  ).toBe(true);
  const invalidCases: Record<string, string>[] = [
    {
      host: "127.0.0.1.example.org",
      "x-forwarded-host": "127.0.0.1.example.org",
    },
    { "x-forwarded-host": "example.org" },
    { "x-forwarded-for": "192.0.2.1" },
    { "sec-fetch-site": "cross-site" },
    { origin: "http://localhost:4000" },
  ];
  for (const invalid of invalidCases)
    expect(localRequest(new Headers({ ...headers, ...invalid }))).toBe(false);
});
