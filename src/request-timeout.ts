/** For optional lookups, treat timeout and rejection as missing data.
 * The underlying request can still complete and populate its cache. */
export async function within<T>(request: Promise<T> | undefined, ms: number, view: Window = window): Promise<T | undefined> {
  if (!request) return;
  let timer = 0;
  try {
    return await Promise.race([request, new Promise<undefined>((resolve) => {
      timer = view.setTimeout(resolve, ms);
    })]);
  } catch {
    return undefined;
  } finally {
    view.clearTimeout(timer);
  }
}
