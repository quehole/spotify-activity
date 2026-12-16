"use strict";

const { renderCard, renderIdleCard, classify } = require("../lib/card");

/**
 * Source order:
 *   1. Spotify Web API (real playback position), when SPOTIFY_* env vars are set.
 *   2. Lanyard (Discord presence), as a fallback. Its timestamps can be
 *      seconds behind the real playback position.
 *
 * Required env vars for source 1 (Vercel project settings):
 *   SPOTIFY_CLIENT_ID, SPOTIFY_CLIENT_SECRET, SPOTIFY_REFRESH_TOKEN
 * The refresh token needs the scope "user-read-currently-playing".
 */

const SPOTIFY_CLIENT_ID = process.env.SPOTIFY_CLIENT_ID;
const SPOTIFY_CLIENT_SECRET = process.env.SPOTIFY_CLIENT_SECRET;
const SPOTIFY_REFRESH_TOKEN = process.env.SPOTIFY_REFRESH_TOKEN;

const DISCORD_USER_ID = process.env.DISCORD_USER_ID || "794143054117601310";
const LANYARD_URL = `https://api.lanyard.rest/v1/users/${encodeURIComponent(DISCORD_USER_ID)}`;

const LANYARD_TIMEOUT_MS = 3000;
const SPOTIFY_TIMEOUT_MS = 3000;
const ARTWORK_TIMEOUT_MS = 2000;
const MAX_ARTWORK_BYTES = 1024 * 1024;
const ALLOWED_ARTWORK_HOST = "i.scdn.co";
const ALLOWED_ARTWORK_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

// The access token lasts about an hour. Reuse it across requests on the same instance.
let tokenCache = { value: null, expiresAt: 0 };

async function getSpotifyAccessToken() {
  if (tokenCache.value && Date.now() < tokenCache.expiresAt - 60_000) return tokenCache.value;

  const basic = Buffer.from(`${SPOTIFY_CLIENT_ID}:${SPOTIFY_CLIENT_SECRET}`).toString("base64");
  const response = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: {
      Authorization: `Basic ${basic}`,
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: SPOTIFY_REFRESH_TOKEN
    }),
    signal: AbortSignal.timeout(SPOTIFY_TIMEOUT_MS)
  });
  if (!response.ok) throw new Error(`Spotify token request failed: ${response.status}`);

  const data = await response.json();
  tokenCache = {
    value: data.access_token,
    expiresAt: Date.now() + (data.expires_in || 3600) * 1000
  };
  return tokenCache.value;
}

/**
 * Returns the card's activity shape, or null when nothing is playing.
 *
 * Spotify reports progress_ms as of the `timestamp` field (epoch ms). So the
 * track's start is timestamp - progress_ms, which is the real start in
 * the same clock the card uses. Lanyard's start carries no such guarantee.
 */
async function fetchSpotifyNowPlaying() {
  const token = await getSpotifyAccessToken();
  const response = await fetch("https://api.spotify.com/v1/me/player/currently-playing", {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(SPOTIFY_TIMEOUT_MS)
  });

  // 204 means nothing is playing. Anything else other than 200 is an error.
  if (response.status === 204) return null;
  if (!response.ok) throw new Error(`Spotify currently-playing failed: ${response.status}`);

  const data = await response.json();
  const item = data?.item;
  if (!data.is_playing || !item || data.currently_playing_type !== "track") return null;

  const duration = Number(item.duration_ms);
  const progress = Number(data.progress_ms);
  if (!Number.isFinite(duration) || !Number.isFinite(progress) || duration <= 0) return null;

  const start = Number(data.timestamp) - progress;
  return {
    song: item.name,
    artist: (item.artists || []).map((a) => a.name).join("; "),
    album: item.album?.name || "",
    album_art_url: item.album?.images?.[0]?.url || null,
    track_id: item.id,
    timestamps: { start, end: start + duration }
  };
}

async function fetchLanyardActivity() {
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

/** Spotify first. Falls back to Lanyard if Spotify isn't configured or fails. */
async function fetchNowPlaying() {
  if (SPOTIFY_CLIENT_ID && SPOTIFY_CLIENT_SECRET && SPOTIFY_REFRESH_TOKEN) {
    try {
      return { spotify: await fetchSpotifyNowPlaying(), source: "spotify" };
    } catch (error) {
      console.error("spotify-activity: Spotify failed, using Lanyard:", error.message);
    }
  }
  return { spotify: await fetchLanyardActivity(), source: "lanyard" };
}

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
      if (signal.aborted) break;
    }
  }
  return null;
}

module.exports = async function handler(req, res) {
  res.setHeader("Content-Type", "image/svg+xml; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate, max-age=0");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Expires", "0");

  let state = "idle";
  let source = "none";
  let svg;

  try {
    const { spotify, source: used } = await fetchNowPlaying();
    source = used;
    const artwork = spotify?.album_art_url ? await fetchAlbumArtwork(spotify.album_art_url) : null;

    const now = Date.now();
    state = classify(spotify, now);
    svg = state === "playing" ? renderCard(spotify, artwork, now) : renderIdleCard();
  } catch (error) {
    state = "error";
    console.error("spotify-activity:", error.message);
    svg = renderIdleCard();
  }

  res.setHeader("X-Card-State", state);
  res.setHeader("X-Card-Source", source);
  return res.status(200).send(svg);
};

// Exported for tests.
module.exports.fetchSpotifyNowPlaying = fetchSpotifyNowPlaying;
module.exports.resetTokenCache = () => { tokenCache = { value: null, expiresAt: 0 }; };
