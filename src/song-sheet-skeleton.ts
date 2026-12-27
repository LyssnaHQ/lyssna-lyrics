import styles from "./song-sheet-skeleton.css?inline";
import sheetFonts from "./fonts/sheet-fonts.css?inline";

// Loading markup from Lyssna web app 2f058f6, pages/song.astro and pages/profile.astro.
import songSkeleton from "./song-skeleton.html?raw";
import profileSkeleton from "./profile-skeleton.html?raw";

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
  ${sheetFonts}
  ${styles}
  </style>
</head>
<body>${profile ? profileSkeleton : songSkeleton}${hasBack ? back : ""}</body>
</html>`;
}
