declare module "*?gzip" {
  const base64: string;
  export default base64;
}

declare module "*?packed-worker" {
  const base64: string;
  export default base64;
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
  const groups: Record<string, string>;
  export default groups;
}
