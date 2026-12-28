declare module "*?module-worker" {
  const source: string;
  export default source;
}

declare module "*?panel-worker" {
  const source: string;
  export default source;
}

declare module "*?inline-script" {
  const source: string;
  export default source;
}

declare module "*?reading-table" {
  const base64: string;
  export default base64;
}

declare module "*?raw&shortcodes" {
  const groups: import("./prefix-table").PackedPrefixes;
  export default groups;
}

declare module "*?raw&gibberish" {
  const dictionary: import("./prefix-table").PackedPrefixes;
  export default dictionary;
}

declare module "*?inline&panel" {
  const source: string;
  export default source;
}
