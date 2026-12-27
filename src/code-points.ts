/** Count Unicode code points like Array.from(text), including lone surrogates. */
export function codePointCount(text: string) {
  let count = 0;
  for (let i = 0; i < text.length; i++) {
    if (text.codePointAt(i)! > 0xffff) i++;
    count++;
  }
  return count;
}
