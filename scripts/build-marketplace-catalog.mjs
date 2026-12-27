import { execFileSync } from "node:child_process";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { pathToFileURL } from "node:url";
import { gunzipSync } from "node:zlib";
import { packFile } from "./pack-asset.mjs";

const topics = ["spicetify-extensions", "spicetify-themes", "spicetify-apps"];
const resources = "https://raw.githubusercontent.com/spicetify/marketplace/main/resources/";
const day = 24 * 60 * 60 * 1000;

function githubToken() {
  if (process.env.GH_TOKEN || process.env.GITHUB_TOKEN) return process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
  try { return execFileSync("gh", ["auth", "token"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); }
  catch { return undefined; }
}

async function getJson(url, { optional = false, ...options } = {}) {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(15_000) });
  if (response.status === 404 && optional) return null;
  if (!response.ok) throw new Error(`${new URL(url).origin} returned HTTP ${response.status}`);
  return response.json();
}

async function searchRepositories(topic, token) {
  const url = new URL("https://api.github.com/search/repositories");
  url.search = new URLSearchParams({ q: `topic:${topic}`, sort: "stars", per_page: "100" });
  const headers = { Accept: "application/vnd.github+json", ...(token && { Authorization: `Bearer ${token}` }) };
  const repos = new Map();
  for (let page = 1; page <= 10; page++) {
    url.searchParams.set("page", String(page));
    const result = await getJson(url, { headers, redirect: "error" });
    if (result.incomplete_results || !Array.isArray(result.items)) throw new Error(`Incomplete GitHub search for ${topic}`);
    for (const repo of result.items) repos.set(repo.full_name, repo);
    if (result.items.length < 100 || page * 100 >= result.total_count) break;
  }
  return [...repos.values()];
}

function blockedRepos(blacklist) {
  return blacklist.repos.map(pattern => new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]+")}$`, "i"));
}

export async function buildMarketplaceCatalog(output, { maxAge = 0 } = {}) {
  const previous = await readFile(output).then(bytes => JSON.parse(gunzipSync(bytes).toString("utf8"))).catch(() => undefined);
  if (previous?.protocol === 1 && Date.now() - Date.parse(previous.generatedAt) < maxAge) return false;
  const token = githubToken();
  const [blacklist, snippets] = await Promise.all([
    getJson(`${resources}blacklist.json`), getJson(`${resources}snippets.json`),
  ]);
  if (!Array.isArray(blacklist?.repos) || !Array.isArray(snippets)) throw new Error("Invalid Marketplace catalog resources");
  const blocked = blockedRepos(blacklist);
  const previousRepos = new Map(Object.values(previous?.repositories ?? {}).flat().map(repo => [repo.full_name, repo]));
  const byTopic = {};
  const repos = new Map();
  for (const topic of topics) {
    const found = await searchRepositories(topic, token);
    byTopic[topic] = found.filter(repo => !blocked.some(pattern => pattern.test(repo.html_url)));
    for (const repo of byTopic[topic]) repos.set(repo.full_name, repo);
  }

  const pending = repos.values();
  const manifests = new Map();
  const outcomes = await Promise.allSettled(Array.from({ length: 8 }, async () => {
    for (const repo of pending) {
      const { full_name: name, pushed_at: pushed, default_branch: branch } = repo;
      const cached = previousRepos.get(name);
      if (cached?.pushed_at === pushed && cached.default_branch === branch && Array.isArray(cached.manifest)) {
        manifests.set(name, cached.manifest);
        continue;
      }
      const path = `${name}/${encodeURIComponent(branch)}/manifest.json`;
      const data = await getJson(`https://raw.githubusercontent.com/${path}`, { optional: true }).catch(error => {
        if (error instanceof SyntaxError) return null;
        throw error;
      });
      manifests.set(name, Array.isArray(data) ? data : data && typeof data === "object" ? [data] : []);
    }
  }));
  const failure = outcomes.find(result => result.status === "rejected");
  if (failure) throw failure.reason;

  const repositories = Object.fromEntries(topics.map(topic => [topic, byTopic[topic].map(repo => {
    const manifest = manifests.get(repo.full_name);
    const { full_name, description, html_url, contents_url, default_branch, stargazers_count, archived, created_at, pushed_at, updated_at } = repo;
    return { full_name, description, html_url, contents_url, default_branch, stargazers_count, archived, created_at, pushed_at, updated_at, manifest };
  })]));
  const catalog = { protocol: 1, generatedAt: new Date().toISOString(), repositories, blacklist, snippets };
  await mkdir(dirname(output), { recursive: true });
  const temp = `${output}.${process.pid}.tmp`;
  const bytes = packFile(JSON.stringify(catalog), 192 * 1024);
  await writeFile(temp, bytes, { flag: "wx" });
  await rename(temp, output);
  console.log(`Published Marketplace catalog with ${[...manifests.values()].filter(list => list.length).length} repositories (${bytes.length} bytes) at ${output}`);
  return true;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  await buildMarketplaceCatalog(process.argv[2] ?? "Y:/website/lyssna-plugin/rewrite/v1.0/marketplace-catalog.json.gz");
}

export const marketplaceCatalogRefreshInterval = day;
