
const DISCORD_USER_ID =
  process.env.DISCORD_USER_ID || "794143054117601310";

const esc = (value = "") =>
  String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&apos;"
  }[char]));

const clamp = (value, min, max) =>
  Math.min(max, Math.max(min, value));

function formatTime(milliseconds) {
  const seconds = Math.max(
    0,
    Math.floor(milliseconds / 1000)
  );

  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;

  return `${minutes}:${String(remainingSeconds).padStart(2, "0")}`;
}

async function fetchAlbumArtwork(url) {
  if (!url) return null;

  try {
    const response = await fetch(url, {
      headers: {
        accept: "image/*"
      },
      signal: AbortSignal.timeout(3000)
    });

    if (!response.ok) return null;

    const contentType =
      response.headers.get("content-type") || "";

    if (!contentType.startsWith("image/")) {
      return null;
    }

    const buffer = Buffer.from(
      await response.arrayBuffer()
    );

    if (!buffer.length || buffer.length > 5 * 1024 * 1024) {
      return null;
    }

    return `data:${contentType};base64,${buffer.toString("base64")}`;

  } catch (error) {
    console.error("Album artwork error:", error);
    return null;
  }
}


// CARD RENDERERS

function shorten(value, max) {
  const text = String(value || "");
  return text.length > max ? text.slice(0, max - 1).trimEnd() + "…" : text;
}

function renderIdleCard() {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1040" height="534" viewBox="0 0 520 267">
  <defs><linearGradient id="bg" x2="1" y2="1"><stop stop-color="#202722"/><stop offset="1" stop-color="#101511"/></linearGradient><linearGradient id="glow"><stop stop-color="#1ed760" stop-opacity=".16"/><stop offset="1" stop-color="#1ed760" stop-opacity="0"/></linearGradient></defs>
  <rect x=".5" y=".5" width="519" height="266" rx="18" fill="url(#bg)" stroke="#354139"/><rect x="1" y="1" width="518" height="265" rx="18" fill="url(#glow)"/>
  <circle cx="27" cy="29" r="4" fill="#77827a"/><text x="40" y="33" fill="#dce5de" font-family="Arial" font-size="16" font-weight="700" letter-spacing="1.2">SPOTIFY</text><text x="493" y="33" text-anchor="end" fill="#87918a" font-family="Arial" font-size="16" letter-spacing="1">NOT PLAYING</text>
  <path d="M24 51H496" stroke="#303a33"/><rect x="28" y="70" width="128" height="128" rx="14" fill="#202b23" stroke="#344b39"/>
  <g transform="translate(92 134)" fill="none" stroke="#1ed760" stroke-width="3.5" stroke-linecap="round"><path d="M-10 9V-13L12-17V4"/><ellipse cx="-15" cy="11" rx="5" ry="4" fill="#1ed760" stroke="none"/><ellipse cx="7" cy="7" rx="5" ry="4" fill="#1ed760" stroke="none"/></g>
  <text x="178" y="111" fill="#f4f7f4" font-family="Arial" font-size="27" font-weight="700">Nothing playing</text><text x="178" y="140" fill="#a3ada5" font-family="Arial" font-size="14">Your next track will appear here.</text><circle cx="181" cy="174" r="3" fill="#77827a"/><text x="192" y="178" fill="#87918a" font-family="Arial" font-size="10" letter-spacing=".8">WAITING FOR PLAYBACK</text>
  <path d="M24 224H496" stroke="#303a33"/><text x="24" y="246" fill="#87918a" font-family="Arial" font-size="10">0:00</text><text x="496" y="246" text-anchor="end" fill="#87918a" font-family="Arial" font-size="10">0:00</text><rect x="24" y="254" width="472" height="3" rx="1.5" fill="#354139"/>
</svg>`;
}

function renderCard(spotify, albumArtDataUri = null) {
  if (!spotify) return renderIdleCard();
  const title = shorten(spotify.song || "Unknown track", 34);
  const artist = shorten(spotify.artist || "Unknown artist", 46);
  const album = shorten(spotify.album || "", 50);
  // Discord/Lanyard timestamps are Unix milliseconds. Normalize defensively
  // because some integrations may serialize them as Unix seconds.
  const toUnixMs = (value) => {
    const timestamp = Number(value);
    if (!Number.isFinite(timestamp) || timestamp <= 0) return 0;
    return timestamp < 1e12 ? timestamp * 1000 : timestamp;
  };

  const start = toUnixMs(spotify.timestamps?.start);
  const end = toUnixMs(spotify.timestamps?.end);
  const rawDuration = end - start;

  // Reject malformed or implausible timestamp ranges instead of pinning the
  // progress bar at 100% or displaying a bogus duration.
  const duration =
    Number.isFinite(rawDuration) && rawDuration >= 1000 && rawDuration <= 24 * 60 * 60 * 1000
      ? rawDuration
      : 0;

  const now = Date.now();
  const rawElapsed = start ? now - start : 0;
  const elapsed = duration
    ? clamp(Number.isFinite(rawElapsed) ? rawElapsed : 0, 0, duration)
    : 0;
  const progress = duration ? elapsed / duration : 0;
  const url = spotify.track_id ? `https://open.spotify.com/track/${encodeURIComponent(spotify.track_id)}` : "https://open.spotify.com/";
  const art = albumArtDataUri
    ? `<image href="${albumArtDataUri}" x="28" y="70" width="128" height="128" preserveAspectRatio="xMidYMid slice" clip-path="url(#cover)"/>`
    : `<rect x="28" y="70" width="128" height="128" rx="13" fill="#202b23"/><text x="92" y="151" text-anchor="middle" fill="#1ed760" font-family="Arial" font-size="52">♫</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1040" height="534" viewBox="0 0 520 267">
  <defs><linearGradient id="bg" x2="1" y2="1"><stop stop-color="#202722"/><stop offset="1" stop-color="#101511"/></linearGradient><linearGradient id="progress"><stop stop-color="#1ed760"/><stop offset="1" stop-color="#70efa0"/></linearGradient><linearGradient id="glow"><stop stop-color="#1ed760" stop-opacity=".12"/><stop offset="1" stop-color="#1ed760" stop-opacity="0"/></linearGradient><clipPath id="cover"><rect x="28" y="70" width="128" height="128" rx="13"/></clipPath></defs>
  <rect x=".5" y=".5" width="519" height="266" rx="18" fill="url(#bg)" stroke="#354139"/><rect x="1" y="1" width="518" height="265" rx="18" fill="url(#glow)"/>
  <circle cx="27" cy="29" r="4" fill="#1ed760"/><text x="40" y="33" fill="#dce5de" font-family="Arial" font-size="16" font-weight="700" letter-spacing="1.2">NOW PLAYING</text><text x="493" y="33" text-anchor="end" fill="#87918a" font-family="Arial" font-size="16" letter-spacing="1">SPOTIFY</text><path d="M24 51H496" stroke="#303a33"/>
  <rect x="27" y="69" width="130" height="130" rx="14" fill="#344139"/>${art}
  <text x="178" y="105" fill="#f4f7f4" font-family="Arial" font-size="27" font-weight="700">${esc(title)}</text><text x="178" y="135" fill="#c5cec7" font-family="Arial" font-size="19">${esc(artist)}</text><text x="178" y="160" fill="#87918a" font-family="Arial" font-size="16">${esc(album || "Spotify")}</text>
  <rect x="178" y="174" width="78" height="21" rx="10.5" fill="#1ed760" fill-opacity=".13"/><circle cx="191" cy="184.5" r="3" fill="#1ed760"/><text x="201" y="188" fill="#7ce9a2" font-family="Arial" font-size="12" font-weight="700" letter-spacing=".4">LISTENING</text>
  <path d="M24 224H496" stroke="#303a33"/><text x="24" y="246" fill="#87918a" font-family="Arial" font-size="12">${formatTime(elapsed)}</text><text x="496" y="246" text-anchor="end" fill="#87918a" font-family="Arial" font-size="12">${formatTime(duration)}</text>
  <rect x="24" y="254" width="472" height="3" rx="1.5" fill="#354139"/><rect x="24" y="254" width="${(472 * progress).toFixed(2)}" height="3" rx="1.5" fill="url(#progress)"/><a href="${esc(url)}"><rect x="1" y="1" width="518" height="265" rx="18" fill="transparent"/></a>
</svg>`;
}

// ==========================================
// API ENDPOINT
// ==========================================

module.exports = async (req, res) => {

  res.setHeader(
    "Cache-Control",
    "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0, s-maxage=0"
  );

  res.setHeader("Pragma", "no-cache");
  res.setHeader("Expires", "0");
  res.setHeader("Surrogate-Control", "no-store");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Content-Type", "image/svg+xml; charset=utf-8");

  try {

    // Fetch Discord presence.
    const response = await fetch(
      `https://api.lanyard.rest/v1/users/${DISCORD_USER_ID}`,
      {
        headers: {
          accept: "application/json",
          "cache-control": "no-cache"
        },
        cache: "no-store",
        signal: AbortSignal.timeout(5000)
      }
    );

    if (!response.ok) {
      throw new Error(
        `Lanyard returned ${response.status}`
      );
    }

    const payload = await response.json();

    if (!payload.success || !payload.data) {
      throw new Error("No Lanyard presence data");
    }

    const spotify =
      payload.data.listening_to_spotify
        ? payload.data.spotify
        : null;

    // Fetch album artwork.
    const albumArtDataUri =
      spotify?.album_art_url
        ? await fetchAlbumArtwork(
            spotify.album_art_url
          )
        : null;

    // Generate the SVG card.
    const svg = renderCard(
      spotify,
      albumArtDataUri
    );

    return res.status(200).send(svg);

  } catch (error) {

    console.error("Spotify activity error:", error);

    try {

      const fallbackSvg = renderCard(null);

      return res.status(200).send(fallbackSvg);

    } catch (fallbackError) {

      console.error(
        "Fallback image error:",
        fallbackError
      );

      return res.status(500).send(
        "Unable to generate Spotify card"
      );

    }
  }
};
