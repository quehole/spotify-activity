
const sharp = require("sharp");
const fs = require("fs");
const path = require("path");

const DISCORD_USER_ID =
  process.env.DISCORD_USER_ID || "794143054117601310";

const FONT_PATH = path.join(
  process.cwd(),
  "fonts",
  "Roboto.ttf"
);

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

function wrapText(value, maxChars) {
  const words = String(value).split(/\s+/);
  const lines = [];
  let line = "";

  for (const word of words) {
    if (word.length > maxChars) {
      if (line) {
        lines.push(line);
        line = "";
      }

      for (let i = 0; i < word.length; i += maxChars) {
        lines.push(word.slice(i, i + maxChars));
      }

      continue;
    }

    const candidate = line
      ? `${line} ${word}`
      : word;

    if (candidate.length > maxChars) {
      if (line) lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }

  if (line) lines.push(line);

  return lines.length ? lines : [""];
}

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
      signal: AbortSignal.timeout(8000)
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

    const png = await sharp(buffer)
      .resize(396, 396, {
        fit: "cover",
        position: "centre"
      })
      .png()
      .toBuffer();

    return `data:image/png;base64,${png.toString("base64")}`;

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
  return \`<svg xmlns="http://www.w3.org/2000/svg" width="520" height="196" viewBox="0 0 520 196">
  <defs><linearGradient id="bg" x2="1" y2="1"><stop stop-color="#202722"/><stop offset="1" stop-color="#101511"/></linearGradient><linearGradient id="glow"><stop stop-color="#1ed760" stop-opacity=".16"/><stop offset="1" stop-color="#1ed760" stop-opacity="0"/></linearGradient></defs>
  <rect width="519" height="195" x=".5" y=".5" rx="18" fill="url(#bg)" stroke="#354139"/><rect x="1" y="1" width="518" height="194" rx="18" fill="url(#glow)"/>
  <circle cx="27" cy="27" r="4" fill="#77827a"/><text x="40" y="31" fill="#dce5de" font-family="Arial" font-size="10" font-weight="700" letter-spacing="1.5">SPOTIFY</text><text x="493" y="31" text-anchor="end" fill="#87918a" font-family="Arial" font-size="10" letter-spacing="1.2">NOT PLAYING</text>
  <path d="M24 47H496" stroke="#303a33"/><rect x="26" y="62" width="112" height="112" rx="13" fill="#202b23" stroke="#344b39"/>
  <g transform="translate(82 118)" fill="none" stroke="#1ed760" stroke-width="3.5" stroke-linecap="round"><path d="M-10 9V-13L12-17V4"/><ellipse cx="-15" cy="11" rx="5" ry="4" fill="#1ed760" stroke="none"/><ellipse cx="7" cy="7" rx="5" ry="4" fill="#1ed760" stroke="none"/></g>
  <text x="158" y="103" fill="#f4f7f4" font-family="Arial" font-size="21" font-weight="700">Nothing playing</text><text x="158" y="129" fill="#a3ada5" font-family="Arial" font-size="13">Your next track will appear here.</text><circle cx="161" cy="153" r="3" fill="#77827a"/><text x="172" y="157" fill="#87918a" font-family="Arial" font-size="10" letter-spacing=".8">WAITING FOR PLAYBACK</text><path d="M24 181H496" stroke="#303a33"/>
</svg>\`;
}

function renderCard(spotify, albumArtDataUri = null) {
  if (!spotify) return renderIdleCard();
  const title = shorten(spotify.song || "Unknown track", 34);
  const artist = shorten(spotify.artist || "Unknown artist", 46);
  const album = shorten(spotify.album || "", 50);
  const start = Number(spotify.timestamps?.start || 0);
  const end = Number(spotify.timestamps?.end || 0);
  const duration = Math.max(0, end - start);
  const elapsed = duration ? clamp(Date.now() - start, 0, duration) : 0;
  const progress = duration ? elapsed / duration : 0;
  const url = spotify.track_id ? \`https://open.spotify.com/track/\${encodeURIComponent(spotify.track_id)}\` : "https://open.spotify.com/";
  const art = albumArtDataUri
    ? \`<image href="\${albumArtDataUri}" x="26" y="58" width="112" height="112" preserveAspectRatio="xMidYMid slice" clip-path="url(#cover)"/>\`
    : \`<rect x="26" y="58" width="112" height="112" rx="12" fill="#202b23"/><text x="82" y="128" text-anchor="middle" fill="#1ed760" font-family="Arial" font-size="48">♫</text>\`;
  return \`<svg xmlns="http://www.w3.org/2000/svg" width="520" height="196" viewBox="0 0 520 196">
  <defs><linearGradient id="bg" x2="1" y2="1"><stop stop-color="#202722"/><stop offset="1" stop-color="#101511"/></linearGradient><linearGradient id="progress"><stop stop-color="#1ed760"/><stop offset="1" stop-color="#70efa0"/></linearGradient><linearGradient id="glow"><stop stop-color="#1ed760" stop-opacity=".12"/><stop offset="1" stop-color="#1ed760" stop-opacity="0"/></linearGradient><clipPath id="cover"><rect x="26" y="58" width="112" height="112" rx="12"/></clipPath></defs>
  <rect width="519" height="195" x=".5" y=".5" rx="18" fill="url(#bg)" stroke="#354139"/><rect x="1" y="1" width="518" height="194" rx="18" fill="url(#glow)"/>
  <circle cx="27" cy="27" r="4" fill="#1ed760"/><text x="40" y="31" fill="#dce5de" font-family="Arial" font-size="10" font-weight="700" letter-spacing="1.5">NOW PLAYING</text><text x="493" y="31" text-anchor="end" fill="#87918a" font-family="Arial" font-size="10" letter-spacing="1.2">SPOTIFY</text><path d="M24 47H496" stroke="#303a33"/>
  <rect x="25" y="57" width="114" height="114" rx="13" fill="#344139"/>\${art}
  <text x="158" y="91" fill="#f4f7f4" font-family="Arial" font-size="20" font-weight="700">\${esc(title)}</text><text x="158" y="117" fill="#c5cec7" font-family="Arial" font-size="14">\${esc(artist)}</text><text x="158" y="140" fill="#87918a" font-family="Arial" font-size="12">\${esc(album || "Spotify")}</text>
  <rect x="158" y="151" width="72" height="19" rx="9.5" fill="#1ed760" fill-opacity=".13"/><circle cx="170" cy="160.5" r="3" fill="#1ed760"/><text x="179" y="164" fill="#7ce9a2" font-family="Arial" font-size="9" font-weight="700" letter-spacing=".5">LISTENING</text>
  <path d="M24 181H496" stroke="#303a33"/><text x="24" y="177" fill="#87918a" font-family="Arial" font-size="9">\${formatTime(elapsed)}</text><text x="496" y="177" text-anchor="end" fill="#87918a" font-family="Arial" font-size="9">\${formatTime(duration)}</text>
  <rect x="24" y="187" width="472" height="3" rx="1.5" fill="#354139"/><rect x="24" y="187" width="\${(472 * progress).toFixed(2)}" height="3" rx="1.5" fill="url(#progress)"/><a href="\${esc(url)}"><rect x="1" y="1" width="518" height="194" rx="18" fill="transparent"/></a>
</svg>\`;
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

    if (!fs.existsSync(FONT_PATH)) {
      throw new Error(
        `Roboto font not found: ${FONT_PATH}`
      );
    }

    // Fetch Discord presence.
    const response = await fetch(
      `https://api.lanyard.rest/v1/users/${DISCORD_USER_ID}`,
      {
        headers: {
          accept: "application/json",
          "cache-control": "no-cache"
        },
        cache: "no-store"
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

    // Generate PNG.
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
