import { useRef } from "react";

/** Let a long-lived callback read the latest render's value. */
export function useLatest<T>(value: T) {
  const ref = useRef(value);
  ref.current = value;
  return ref;
}

/** One mutable object per component, independent of render count. */
export function useInstance<T>(Constructor: new () => T) {
  const ref = useRef<T>(undefined);
  return ref.current ??= new Constructor();
}
