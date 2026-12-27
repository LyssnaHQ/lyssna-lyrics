/** For optional lookups, treat timeout and rejection as missing data.
 * The underlying request can still complete and populate its cache. */
export function within<T>(request: Promise<T> | undefined, ms: number, view: Window = window): Promise<T | undefined> {
  if (!request) return Promise.resolve(undefined);
  return new Promise((resolve, reject) => {
    let timer: number | undefined;
    const finish = (value?: T) => {
      if (timer === undefined) return;
      const id = timer;
      timer = undefined;
      try { view.clearTimeout(id); }
      catch (error) { reject(error); return; }
      resolve(value);
    };
    // Even if the view cannot start a timer, consume a later rejection.
    try { timer = view.setTimeout(finish, ms); }
    catch { resolve(undefined); }
    Promise.resolve(request).then(finish, () => finish());
  });
}
