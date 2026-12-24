import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const app = resolve(process.argv[2] ?? "../lyssna-app");
const options = { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 };
const git = (...args) => execFileSync("git", ["-C", app, ...args], options);
const revision = ref => git("rev-parse", "--verify", "--end-of-options", `${ref}^{commit}`).trim();
const base = revision(readFileSync("src/lyssna/UPSTREAM", "utf8").trim());
const target = revision(process.argv[3] ?? "HEAD");

// Merge only modules shared as whole files. Use the plugin as the local side
// so adaptations made since the recorded desktop revision survive the merge.
const files = [
  "animator-tuning.ts", "frame-cap.ts", "lyric-animator.ts", "lyric-motion.ts", "lyric-word.tsx",
  "lyric-countdown.tsx", "space-gravity.ts", "space-gravity-lyrics.tsx", "highlighter.tsx",
  "window-activity.ts", "word-filter.ts", "ambience.tsx", "lyrics-visualiser.tsx",
  "setting-row.tsx", "animator-settings.tsx", "toolbar-icons.tsx", "fullscreen-icons.tsx", "player-icons.tsx", "artwork-color.ts", "transfer-format.ts",
];

// These inputs feed only parts of plugin files. Desktop also replaced the
// local Gibberish dictionary with engine calls unavailable in Spotify.
const review = [
  "types.ts", "state.ts", "components.tsx", "settings-window.tsx", "styles.css",
  "settings.css", "pages.css", "fullscreen-lyrics.css", "gibberish.ts", "gibberish-dictionary.ts",
];

const normalize = text => text.replaceAll("\r\n", "\n");
const upstream = (ref, file) => normalize(git("show", `${ref}:frontend/${file}`));
const inputs = files.map(file => ({
  file,
  local: normalize(readFileSync(join("src/lyssna", file), "utf8")),
  original: upstream(base, file),
  incoming: upstream(target, file),
}));
const manual = git("diff", "--no-color", base, target, "--", ...review.map(file => `frontend/${file}`));

const folder = mkdtempSync(join(tmpdir(), "lyssna-sync-"));
const save = (file, text) => writeFileSync(join(folder, file), text);
for (const side of ["before", "after", "desktop", "conflicts"]) mkdirSync(join(folder, side));

// Git uses positive statuses for differences and for merge conflicts.
function run(args, maxStatus) {
  const result = spawnSync("git", args, { ...options, cwd: folder });
  if (result.error) throw result.error;
  if (result.status === null || result.status > maxStatus)
    throw new Error(result.stderr || `git ${args[0]} failed`);
  return result;
}

const conflicts = [];
for (const { file, local, original, incoming } of inputs) {
  if (original === incoming || local === incoming) continue;
  save(`before/${file}`, local);
  save(`desktop/${file}.base`, original);
  save(`desktop/${file}`, incoming);
  const merge = run(["merge-file", "-p", "--diff3", `before/${file}`, `desktop/${file}.base`, `desktop/${file}`], 127);
  if (merge.status) {
    conflicts.push(file);
    save(`conflicts/${file}`, merge.stdout);
  }
  // Never include conflict markers in the directly applicable patch.
  save(`after/${file}`, merge.status ? local : merge.stdout);
}

const patch = run(["diff", "--no-index", "--no-prefix", "--no-color", "before", "after"], 1).stdout;
save("plugin.patch", patch);
save("manual.diff", manual);
save("UPSTREAM", target + "\n");
console.log(`Desktop preview ${base} -> ${target} in ${folder}`);
if (patch) console.log(`Review plugin.patch, then run git apply --directory=src/lyssna "${join(folder, "plugin.patch")}"`);
if (conflicts.length) console.log("Resolve manually in conflicts/", conflicts.join(", "));
if (manual) console.log("Review manual.diff for partial ports and desktop-only changes.");
console.log("After integrating all changes, copy the preview UPSTREAM to src/lyssna/UPSTREAM.");
