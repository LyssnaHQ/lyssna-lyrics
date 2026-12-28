import { catalogueId } from "../spotify-song";

export function metaProblem(key: string, value: string): string | null {
  const text = value.trim();
  if (!text) return null;
  if (key === "isrc" && !/^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(text))
    return "An ISRC is 12 characters, like USUM71703861.";
  if (
    (key === "appleMusicId" ||
      key === "ncmMusicId" ||
      key === "ttmlAuthorGithub") &&
    !/^\d+$/.test(text)
  )
    return "Use digits only.";
  if (key === "spotifyId" && !catalogueId.test(text))
    return "A Spotify ID is 22 letters and digits.";
  if (key === "qqMusicId" && !/^[A-Za-z0-9]+$/.test(text))
    return "Use letters and digits only.";
  if (key === "ttmlAuthorGithubLogin" && !/^[A-Za-z0-9-]{1,39}$/.test(text))
    return "That isn't a GitHub username.";
  return null;
}
