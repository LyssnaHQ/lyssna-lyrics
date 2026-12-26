// Keep locale setup off the startup path and reuse it across renders.
export function localDate(options: Intl.DateTimeFormatOptions) {
  let formatter: Intl.DateTimeFormat | undefined;
  return (value: number | Date) => (formatter ??= new Intl.DateTimeFormat(undefined, options)).format(value);
}

export const dateAndTime = localDate({ dateStyle: "medium", timeStyle: "short" });
