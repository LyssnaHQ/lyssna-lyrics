export function usesMeasuredSpotifyVolume(view: Window) {
  return view.location.hostname === "xpui.app.spotify.com" && /^win/i.test(view.navigator.platform);
}

// Measured on Spotify's Windows app with application audio sharing. The first
// tenth of the slider interpolates linearly from mute to -45 dB.
export function spotifyVolumeGain(level: number) {
  return Math.min(1, level / 0.1) * 10 ** ((Math.max(0.1, level) - 1) * 50 / 20);
}

// Older captures at the 50% recording lock doubled the incoming signal.
// Only compensate for this attenuation when playing pre-V4 recordings.
export const legacyRecordingGain = spotifyVolumeGain(0.5) / 0.5;
