import { timed, type CreatorLine } from "./ttml-creator-model";

// Editor changes replace the affected lines. Undo can reuse their counts too.
const counts = new WeakMap<CreatorLine, { completed: number; backwards: number }>();

function countUnits(line: CreatorLine) {
  const cached = counts.get(line);
  if (cached) return cached;
  let completed = 0;
  let backwards = 0;
  for (const unit of line.units) {
    if (!timed(unit)) continue;
    completed++;
    if (unit.end! < unit.start!) backwards++;
  }
  const result = { completed, backwards };
  counts.set(line, result);
  return result;
}

export function progress(lines: CreatorLine[]) {
  let done = 0;
  let total = 0;
  let completeLines = 0;
  let totalLines = 0;
  let lineTimed = 0;
  let backwards = 0;

  for (const line of lines) {
    const length = line.units.length;
    if (!length) continue;
    totalLines++;
    const units = countUnits(line);
    backwards += units.backwards;
    // A complete line range counts as one unless all units have timings.
    if (line.lineTiming?.end !== undefined && units.completed < length) {
      lineTimed++;
      continue;
    }
    done += units.completed;
    total += length;
    if (units.completed === length) completeLines++;
  }
  return {
    done: done + lineTimed,
    total: total + lineTimed,
    lineTimed,
    completeLines: completeLines + lineTimed,
    totalLines,
    backwards,
    empty: !lines.length,
  };
}

export function problems(summary: ReturnType<typeof progress>, byLine = false) {
  if (summary.empty) return ["Add some lyrics first."];
  const found: string[] = [];
  const { done, total, lineTimed, completeLines, totalLines, backwards } = summary;
  const words = total - lineTimed;
  if (byLine && completeLines < totalLines)
    found.push(`${totalLines - completeLines} of ${totalLines} ${totalLines === 1 ? "line needs" : "lines need"} timing.`);
  else if (done < total)
    found.push(
      `${total - done} of ${words} ${words === 1 ? "word has" : "words have"} no timing yet.`,
    );
  if (backwards)
    found.push(
      `${backwards} ${backwards === 1 ? "word ends" : "words end"} before ${backwards === 1 ? "it starts" : "they start"}.`,
    );
  return found;
}
