export function orderKey(seed: number, item: { uid?: string; uri?: string } | null | undefined, index: number) {
  let hash = 2166136261 ^ seed;
  const id = item?.uid || (item?.uri ?? "") + ":" + index;
  for (let i = 0; i < id.length; i++) {
    const unit = id.charCodeAt(i);
    hash = Math.imul(hash ^ unit, 16777619);
    // Preserve the original string iterator's treatment of surrogate pairs.
    if (unit >= 0xd800 && unit <= 0xdbff && id.codePointAt(i)! > 0xffff) i++;
  }
  return hash >>> 0;
}
