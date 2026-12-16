"use strict";

const { renderCard, renderIdleCard, classify } = require("../lib/card");

// Set DISCORD_USER_ID in your Vercel project settings to use your own account.
const DISCORD_USER_ID = process.env.DISCORD_USER_ID || "794143054117601310";
const LANYARD_URL = `https://api.lanyard.rest/v1/users/${encodeURIComponent(DISCORD_USER_ID)}`;

// GitHub's image proxy gives up on slow origins, so keep the worst case short.
const LANYARD_TIMEOUT_MS = 3000;
const ARTWORK_TIMEOUT_MS = 2000;
const MAX_ARTWORK_BYTES = 1024 * 1024;
const ALLOWED_ARTWORK_HOST = "i.scdn.co";
const ALLOWED_ARTWORK_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

/**
 * Spotify encodes the image size in the file id: ...b273 is 640px, ...1e02 is
 * 300px. The card shows the cover at 110px, so 300px is plenty (even at 2x)
 * and about a quarter of the bytes. Falls back to the original URL.
 */
function artworkCandidates(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" || parsed.hostname !== ALLOWED_ARTWORK_HOST) return [];
  } catch {
    return [];
  }
  const small = url.replace("ab67616d0000b273", "ab67616d00001e02");
  return small === url ? [url] : [small, url];
}

async function fetchAlbumArtwork(url) {
  const signal = AbortSignal.timeout(ARTWORK_TIMEOUT_MS);

  for (const candidate of artworkCandidates(url)) {
    try {
      const response = await fetch(candidate, { signal });
      if (!response.ok) continue;

      const type = (response.headers.get("content-type") || "").split(";")[0].trim();
      if (!ALLOWED_ARTWORK_TYPES.has(type)) continue;

      const buffer = Buffer.from(await response.arrayBuffer());
      if (!buffer.length || buffer.length > MAX_ARTWORK_BYTES) continue;

      return `data:${type};base64,${buffer.toString("base64")}`;
    } catch {
      // Timed out or network error: try the next candidate, or give up.
      if (signal.aborted) break;
    }
  }
  return null;
}

async function fetchSpotifyActivity() {
  const response = await fetch(LANYARD_URL, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(LANYARD_TIMEOUT_MS)
  });
  if (!response.ok) throw new Error(`Lanyard responded with ${response.status}`);

  const payload = await response.json();
  if (!payload?.success) throw new Error("Lanyard returned an unsuccessful response");

  const { listening_to_spotify: listening, spotify } = payload.data || {};
  return listening && spotify ? spotify : null;
}

module.exports = async function handler(req, res) {
  res.setHeader("Content-Type", "image/svg+xml; charset=utf-8");
  // The card animates from the moment it loads, so a cached copy would start
  // from an out-of-date position. Ask every cache to revalidate.
  res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate, max-age=0");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Expires", "0");

  let state = "idle";
  let svg;

  try {
    const spotify = await fetchSpotifyActivity();
    const artwork = spotify?.album_art_url ? await fetchAlbumArtwork(spotify.album_art_url) : null;

    // Take the clock reading last so artwork latency does not skew the bar.
    const now = Date.now();
    state = classify(spotify, now);
    svg = state === "playing" ? renderCard(spotify, artwork, now) : renderIdleCard();
  } catch (error) {
    state = "error";
    console.error("spotify-activity:", error.message);
    svg = renderIdleCard();
  }

  res.setHeader("X-Card-State", state);
  return res.status(200).send(svg);
};
