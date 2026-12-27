export function localRequest(headers: Pick<Headers, "get">, write = false) {
  const host = headers.get("host");
  if (!host || !/^(127\.0\.0\.1|localhost|\[::1\])(:\d{1,5})?$/.test(host))
    return false;
  const origin = headers.get("origin");
  const site = headers.get("sec-fetch-site");
  return (
    headers.get("x-forwarded-host") === host &&
    ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(
      headers.get("x-forwarded-for") ?? "",
    ) &&
    !headers.get("forwarded") &&
    (!site || site === "same-origin" || site === "none") &&
    ((!write && !origin) || origin === "http://" + host)
  );
}
