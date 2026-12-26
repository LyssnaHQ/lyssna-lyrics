// Shared Spotify selectors. Keep the class fallback for older desktop clients.
export const playbarSelectors = {
  bar: '[data-testid="now-playing-bar"], .Root__now-playing-bar',
  transport: '[data-testid="player-controls"], .player-controls',
  extra: ".main-nowPlayingBar-extraControls",
  fullscreen: 'button[data-testid="fullscreen-mode-button"]',
  play: '[data-testid="control-button-playpause"]',
  queue: 'button[data-testid="control-button-queue"]',
  lyrics: 'button[data-testid="lyrics-button"]',
  pip: 'button[data-testid="pip-toggle-button"]',
} as const;

const mappedControls = `${playbarSelectors.extra}, .now-playing-bar-extra-controls`;
const nativeControls = [
  playbarSelectors.fullscreen,
  playbarSelectors.pip,
  playbarSelectors.lyrics,
  'button[data-testid="control-button-npv"]:not([data-spotify-plus-disable-peek])',
].join(", ");

const queueGroup = `:has(> :is(${nativeControls})):has(${playbarSelectors.queue})`;

export function findPlaybarControls() {
  const playbar = document.querySelector(playbarSelectors.bar);
  // The Queue button can sit inside a wrapper, so find the group that contains it.
  return playbar?.querySelector<HTMLElement>(queueGroup)
    ?? playbar?.querySelector<HTMLElement>(mappedControls)
    ?? playbar?.querySelector(nativeControls)?.parentElement
    ?? document.querySelector<HTMLElement>(mappedControls);
}
