export async function waitForCleanup(ready: () => boolean) {
  const deadline = performance.now() + 1000;
  while (!ready()) {
    if (performance.now() >= deadline)
      throw new Error("Offline ended callbacks did not arrive");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}
