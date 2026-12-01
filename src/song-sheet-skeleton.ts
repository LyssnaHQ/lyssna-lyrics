import styles from "./song-sheet-skeleton.css?raw";
import metropolis600 from "./fonts/metropolis-latin-600-normal.woff2?inline";
import metropolis700 from "./fonts/metropolis-latin-700-normal.woff2?inline";

// Loading markup from Lyssna web app 2f058f6, pages/song.astro and pages/profile.astro.
const songSkeleton = `
  <main class="song" data-song aria-busy="true">
    <div class="song-backdrop" data-backdrop aria-hidden="true"></div>
    <header class="song-head">
      <div class="song-head-inner">
        <div class="song-cover" data-cover aria-hidden="true"></div>
        <div class="song-identity">
          <p class="song-kicker" data-kicker>Lyrics</p>
          <h1 class="song-title" data-title></h1>
          <p class="song-artists" data-artists></p>
          <p class="song-facts" data-facts></p>
        </div>
      </div>
    </header>
    <div class="song-skeleton" aria-hidden="true">
      <div class="skeleton-lines">${"<span></span>".repeat(12)}</div>
      <div class="skeleton-side"><span></span><span></span><span></span></div>
    </div>
  </main>`;

const profileSkeleton = `
  <main class="profile" data-profile aria-busy="true">
    <div class="profile-banner" data-banner aria-hidden="true"></div>
    <div class="profile-layout profile-skeleton" aria-hidden="true">
      <div class="profile-head">
        <span class="profile-avatar skeleton"></span>
        <div class="profile-identity">
          <span class="skeleton skeleton-name"></span>
          <span class="skeleton skeleton-meta"></span>
        </div>
      </div>
      <div class="profile-about">${'<span class="panel skeleton skeleton-panel"></span>'.repeat(3)}</div>
      <div class="profile-main">
        <div class="skeleton-tabs"><span class="skeleton"></span><span class="skeleton"></span><span class="skeleton"></span></div>
        <span class="skeleton skeleton-toolbar"></span>
        <span class="skeleton skeleton-heading"></span>
        <div class="tracks skeleton-tracks">
          <div class="skeleton-tracks-head"></div>
          ${'<div class="skeleton-row"><span class="skeleton"></span></div>'.repeat(6)}
        </div>
      </div>
    </div>
  </main>`;

const back = `
  <button class="embed-back" type="button" tabindex="-1" data-embed-back>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>
    Back
  </button>`;

export function sheetSkeletonDocument(profile: boolean, hasBack: boolean, reduceMotion: boolean) {
  return `<!doctype html>
<html lang="en" data-embed data-spotify-embed${hasBack ? " data-embed-has-back" : ""}${reduceMotion ? " data-reduce-motion" : ""}>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <style>
  @font-face { font-family: Metropolis; src: url("${metropolis600}") format("woff2"); font-weight: 600; }
  @font-face { font-family: Metropolis; src: url("${metropolis700}") format("woff2"); font-weight: 700; }
  ${styles}
  </style>
</head>
<body>${profile ? profileSkeleton : songSkeleton}${hasBack ? back : ""}</body>
</html>`;
}
