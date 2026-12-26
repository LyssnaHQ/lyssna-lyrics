import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { build } from "vite";
import { buildMarketplaceCatalog, marketplaceCatalogRefreshInterval } from "./build-marketplace-catalog.mjs";

const [mode, requestedVersion, ...extra] = process.argv.slice(2);
if (extra.length || (mode !== undefined && !["--test", "--hidden"].includes(mode))) {
  throw new Error("Usage: npm run build [-- --test [version] | --hidden [version]]");
}

const testBuild = mode === "--test";
const hiddenBuild = mode === "--hidden";
const { version: packageVersion } = JSON.parse(readFileSync("package.json", "utf8"));
const version = requestedVersion ?? packageVersion;
if (typeof version !== "string" || !/^\d+\.\d+\.\d+(?:-[A-Za-z0-9.-]+)?$/.test(version)) {
  throw new Error("Expected a build version like 7.2.7.");
}
const filename = `lyssna-lyrics@${version}.mjs`;
const output = "dist";
const host = testBuild || hiddenBuild ? "Y:/website/lyssna-plugin" : output;
const entrypoint = join(output, "rewrite", "v1.0");
const channelsFile = join("loader", "channels.json");
const testChannelsFile = join(host, "rewrite", "v1.0", "channels.json");
const canaryNotesFile = join(".change_notes", "CANARY_PATCH_NOTES.md");
const canaryNotes = testBuild ? readFileSync(canaryNotesFile, "utf8") : undefined;
if (canaryNotes !== undefined && !canaryNotes.split(/\r?\n/).some(line => line.trim() === `## v${version}`)) {
  throw new Error(`Add ## v${version} to ${canaryNotesFile} before publishing Canary.`);
}

function write(target, content) {
  const temp = `${target}.${process.pid}.tmp`;
  writeFileSync(temp, content, { flag: "wx" });
  renameSync(temp, target);
}

function copy(source, target) {
  write(target, readFileSync(source));
}

execFileSync(process.execPath, ["node_modules/typescript/bin/tsc"], { stdio: "inherit" });
await build({ build: { outDir: join(output, "bundle") } });

const payload = join(output, "bundle", "plugin.mjs");
const notices = readFileSync("THIRD_PARTY_NOTICES.md", "utf8");
// Optional assets are loaded by pinned URL and digest. Keep their notices
// alongside the vendored sources so a build needn't install the assets.
const licenses = [
  "vendor/lucide-react-1.76.0/LICENSE",
  "vendor/country-flag-icons-1.6.20/LICENSE",
  "vendor/emojibase-data-18.0.0/LICENSE",
  "node_modules/@kawarp/core/LICENSE",
  "node_modules/transliteration/LICENSE.txt",
  "vendor/dictionary-en-4.0.0/LICENSE",
  "node_modules/nspell/license",
  "vendor/openh264-kmp-1.0.1-fixed.2.7.0/LICENSE",
  "vendor/compromise-speech/LICENSE",
  "src/fonts/Inter-OFL.txt",
  "src/fonts/Vazirmatn-OFL.txt",
  "src/fonts/Metropolis-Unlicense.txt",
  "src/fonts/Adobe-Blank-OFL.txt",
  "crates/wrapped-audio/THIRD_PARTY_LICENSES.txt",
].map(path => readFileSync(path, "utf8").trim());
// Use line comments so a third-party notice can contain a literal block-comment terminator.
const header = [notices.trim(), ...licenses].join("\n\n").split(/\r?\n/).map((line) => `// ${line}`).join("\n");
const bundle = `${header}\n${readFileSync(payload, "utf8")}`;
console.log(`Bundle including notices: ${Buffer.byteLength(bundle)} bytes`);
if (hiddenBuild) {
  const keyFile = process.env.LYSSNA_HIDDEN_KEY_FILE;
  const key = keyFile === undefined
    ? randomBytes(24).toString("base64url")
    : readFileSync(keyFile, "utf8").trim();
  if (!/^[A-Za-z0-9_-]{32}$/.test(key)) throw new Error("Invalid hidden build key.");
  const folder = join(host, "builds", "hidden", key);
  if (keyFile === undefined) {
    mkdirSync(folder, { recursive: true });
  } else {
    const release = join(folder, "release.json");
    if (!existsSync(release) || JSON.parse(readFileSync(release, "utf8")).protocol !== 1) {
      throw new Error("No existing hidden build matches the supplied key.");
    }
  }
  write(join(folder, filename), bundle);
  write(join(folder, "release.json"), JSON.stringify({ protocol: 1, version }) + "\n");
  if (keyFile !== undefined) console.log(`Updated hidden build ${version}`);
  else console.log(`Hidden build ${version} access key: ${key}`);
} else {
  const stableCatalog = JSON.parse(readFileSync(channelsFile, "utf8"));
  if (stableCatalog.protocol !== 1) throw new Error(`Invalid manifest at ${channelsFile}`);
  const testCatalog = testBuild && (existsSync(testChannelsFile)
    ? JSON.parse(readFileSync(testChannelsFile, "utf8"))
    : { protocol: 1, channels: { beta: null, canary: null } });
  if (testCatalog && (testCatalog.protocol !== 1 || !testCatalog.channels)) {
    throw new Error(`Invalid manifest at ${testChannelsFile}`);
  }

  mkdirSync(join(output, "spotikit"), { recursive: true });
  mkdirSync(join(host, "builds"), { recursive: true });
  mkdirSync(entrypoint, { recursive: true });
  copyFileSync("loader/lyssna-lyrics.mjs", join(output, "spotikit", "extension.js"));
  copyFileSync("loader/spotikit.json", join(output, "spotikit", "spotikit.json"));
  write(join(host, "builds", filename), bundle);
  copy(join(".change_notes", "PATCH_NOTES.md"), join(entrypoint, "patch-notes.md"));
  copy("loader/github-stable.mjs", join(entrypoint, "github-stable.mjs"));
  copy("loader/entrypoint.mjs", join(entrypoint, "entrypoint.mjs"));
  copy("loader/lyssna-lyrics.mjs", join(output, "rewrite", "lyssna-lyrics.mjs"));
  if (testCatalog) {
    mkdirSync(join(host, "rewrite", "v1.0"), { recursive: true });
    await buildMarketplaceCatalog(join(host, "rewrite", "v1.0", "marketplace-catalog.json.gz"), {
      maxAge: marketplaceCatalogRefreshInterval,
    }).catch(error => console.warn("Marketplace catalog refresh failed:", error.message));
    write(join(host, "rewrite", "v1.0", "patch-notes.md"), canaryNotes);
    testCatalog.channels.canary = version;
    write(testChannelsFile, JSON.stringify(testCatalog, null, 2) + "\n");
    console.log(`Canary ${version} published in ${testChannelsFile}`);
  }
  copy(channelsFile, join(entrypoint, "channels.json"));
  console.log(`Built ${version} to ${join(host, "builds", filename)}`);
}
