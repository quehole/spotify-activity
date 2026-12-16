"use strict";

/**
 * SVG card renderer.
 *
 * The card is drawn at its native display size (480x150) so that a README
 * <img height="150"> shows it 1:1. Scaling a large canvas down is what made
 * the old text blurry.
 *
 * Playback is animated with SMIL, which GitHub renders inside <img>. The
 * progress bar and the elapsed-time counter keep moving after the image has
 * loaded instead of freezing at the moment it was fetched.
 */

const FONT = require("./font");

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const W = 480;
const H = 150;

const COVER = { x: 20, y: 20, size: 110, r: 12 };
const X0 = 148; // left edge of the text column
const X1 = 460; // right edge of the text column
const COL_W = X1 - X0;

const BAR = { y: 110, h: 4 };
const TIME_Y = 130;

const COLORS = {
  base: "#121514",
  text: "#ffffff",
  textSoft: "#e8ece9",
  textDim: "#ccd2ce",
  green: "#1ed760",
  ink: "#0b0d0c"
};

const FONT_STACK =
  "Roboto, 'Segoe UI', 'Helvetica Neue', Arial, 'Noto Sans', sans-serif";

// Discord can keep reporting a track for a short while after it ends
// (between songs, or when Spotify pauses). Past this grace period the card
// switches to its idle state instead of pinning the bar at 100%.
const STALE_GRACE_MS = 8000;
const MAX_TRACK_MS = 24 * 60 * 60 * 1000;
// Longer than this and the elapsed counter would need an hours column.
// Such items (podcasts, mixes) still get an animated bar, just a static label.
const MAX_TICKING_MS = 60 * 60 * 1000;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const ESCAPES = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&apos;"
};

const esc = (value = "") => String(value).replace(/[&<>"']/g, (c) => ESCAPES[c]);

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const pad2 = (n) => String(n).padStart(2, "0");

function formatTime(milliseconds) {
  const total = Math.max(0, Math.floor(milliseconds / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h ? `${h}:${pad2(m)}:${pad2(s)}` : `${Math.floor(total / 60)}:${pad2(s)}`;
}

const num = (n, digits = 2) => Number(n.toFixed(digits)).toString();

// ---------------------------------------------------------------------------
// Text measuring (so long titles are truncated to fit, not by character count)
// ---------------------------------------------------------------------------

function charAdvance(char, bold) {
  const cp = char.codePointAt(0);
  const table = bold ? FONT.widths.bold : FONT.widths.regular;
  const index = cp - FONT.firstChar;

  if (index >= 0 && index < table.length) return table[index];
  if (cp >= 0x2e80 || (cp >= 0x1100 && cp <= 0x11ff)) return 1; // CJK, Hangul
  if (cp >= 0xa0 && cp <= 0x24f) return 0.58; // Latin-1 / Latin Extended
  if (cp >= 0x2000 && cp <= 0x206f) return 0.5; // general punctuation
  return 0.68; // other scripts (rough average)
}

function textWidth(text, size, bold = false) {
  let width = 0;
  for (const char of String(text)) width += charAdvance(char, bold) * size;
  return width;
}

function fit(text, size, bold, maxWidth) {
  const value = String(text || "").replace(/\s+/g, " ").trim();
  const limit = maxWidth * 0.97; // headroom for kerning differences
  if (textWidth(value, size, bold) <= limit) return value;

  const ellipsisWidth = size * 0.9;
  let used = 0;
  let out = "";
  for (const char of value) {
    const next = charAdvance(char, bold) * size;
    if (used + next + ellipsisWidth > limit) break;
    used += next;
    out += char;
  }
  return out.trimEnd() + "…";
}

// ---------------------------------------------------------------------------
// Timing
// ---------------------------------------------------------------------------

function toUnixMs(value) {
  const t = Number(value);
  if (!Number.isFinite(t) || t <= 0) return 0;
  // Treat values that look like Unix seconds as seconds.
  return t < 1e12 ? t * 1000 : t;
}

function getTiming(spotify, now) {
  const start = toUnixMs(spotify?.timestamps?.start);
  const end = toUnixMs(spotify?.timestamps?.end);
  const raw = end - start;
  const duration =
    start && end && Number.isFinite(raw) && raw >= 1000 && raw <= MAX_TRACK_MS ? raw : 0;

  if (!duration) return { start, end, duration: 0, elapsed: 0, remaining: 0 };

  const elapsed = clamp(now - start, 0, duration);
  return { start, end, duration, elapsed, remaining: duration - elapsed };
}

/**
 * "playing" | "idle" | "stale". Stale means Discord still reports a track
 * that finished more than STALE_GRACE_MS ago.
 */
function classify(spotify, now = Date.now()) {
  if (!spotify) return "idle";
  const { duration, end } = getTiming(spotify, now);
  if (duration && now - end > STALE_GRACE_MS) return "stale";
  return "playing";
}

// ---------------------------------------------------------------------------
// Building blocks
// ---------------------------------------------------------------------------

function fontStyles() {
  const face = (weight, data) =>
    `@font-face{font-family:Roboto;font-weight:${weight};font-style:normal;` +
    `src:url(data:font/woff2;base64,${data}) format("woff2")}`;
  return `<style>${face(400, FONT.faces.regular)}${face(700, FONT.faces.bold)}</style>`;
}

function defs(extra = "") {
  return `<defs>
  ${fontStyles()}
  <clipPath id="card"><rect width="${W}" height="${H}" rx="16"/></clipPath>
  <clipPath id="cover"><rect x="${COVER.x}" y="${COVER.y}" width="${COVER.size}" height="${COVER.size}" rx="${COVER.r}"/></clipPath>
  <clipPath id="col"><rect x="${X0}" y="0" width="${COL_W + 4}" height="${H}"/></clipPath>
  <linearGradient id="base" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1a211d"/><stop offset="1" stop-color="#0e1210"/></linearGradient>
  <linearGradient id="scrim" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${COLORS.ink}" stop-opacity=".6"/><stop offset="1" stop-color="${COLORS.ink}" stop-opacity=".82"/></linearGradient>
  <linearGradient id="placeholder" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#26332b"/><stop offset="1" stop-color="#18211c"/></linearGradient>
  <filter id="blur" x="-20%" y="-20%" width="140%" height="140%" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="26"/><feColorMatrix type="saturate" values="1.35"/></filter>
  <filter id="shadow" x="-30%" y="-30%" width="160%" height="170%"><feDropShadow dx="0" dy="5" stdDeviation="6" flood-color="#000" flood-opacity=".45"/></filter>
  ${extra}
</defs>`;
}

function backdrop(art) {
  // clip-path is set on each element rather than on a wrapping group: a
  // filtered <image> inside a clipped group fails to render in some SVG
  // engines, while a clip on the element itself works everywhere.
  const clip = 'clip-path="url(#card)"';
  const layers = art
    ? `<image href="${art}" x="-40" y="-205" width="560" height="560" preserveAspectRatio="xMidYMid slice" filter="url(#blur)" ${clip}/>
  <rect width="${W}" height="${H}" fill="url(#scrim)" ${clip}/>`
    : `<rect width="${W}" height="${H}" fill="url(#base)" ${clip}/>`;
  return `<rect width="${W}" height="${H}" rx="16" fill="${COLORS.base}"/>
  ${layers}
  <rect x=".5" y=".5" width="${W - 1}" height="${H - 1}" rx="15.5" fill="none" stroke="#fff" stroke-opacity=".1"/>`;
}

function coverArt(art) {
  const { x, y, size, r } = COVER;
  const shadow = `<rect x="${x}" y="${y}" width="${size}" height="${size}" rx="${r}" fill="#000" filter="url(#shadow)"/>`;

  if (art) {
    return `${shadow}
  <image href="${art}" x="${x}" y="${y}" width="${size}" height="${size}" preserveAspectRatio="xMidYMid slice" clip-path="url(#cover)"/>
  <rect x="${x + 0.5}" y="${y + 0.5}" width="${size - 1}" height="${size - 1}" rx="${r - 0.5}" fill="none" stroke="#fff" stroke-opacity=".14"/>`;
  }

  const cx = x + size / 2;
  const cy = y + size / 2;
  return `${shadow}
  <rect x="${x}" y="${y}" width="${size}" height="${size}" rx="${r}" fill="url(#placeholder)"/>
  <rect x="${x + 0.5}" y="${y + 0.5}" width="${size - 1}" height="${size - 1}" rx="${r - 0.5}" fill="none" stroke="#fff" stroke-opacity=".1"/>
  <g transform="translate(${cx} ${cy + 2})" fill="none" stroke="${COLORS.green}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round">
    <path d="M-7 11V-17L15 -22V6"/>
    <ellipse cx="-12" cy="12" rx="7" ry="5.5" fill="${COLORS.green}" stroke="none"/>
    <ellipse cx="10" cy="7" rx="7" ry="5.5" fill="${COLORS.green}" stroke="none"/>
  </g>`;
}

function spotifyMark(cx, cy) {
  return `<g transform="translate(${cx} ${cy})">
    <circle r="10" fill="${COLORS.green}"/>
    <g fill="none" stroke="${COLORS.ink}" stroke-linecap="round">
      <path d="M-5.4 -2.7Q0 -4.6 5.6 -1.6" stroke-width="1.9"/>
      <path d="M-4.6 .9Q0 -.8 4.6 1.8" stroke-width="1.6"/>
      <path d="M-3.7 4.1Q0 2.8 3.6 4.7" stroke-width="1.3"/>
    </g>
  </g>`;
}

/** Three small equalizer bars. Animated while a track is playing. */
function equalizer({ x, bottom, color, live, remainingSec }) {
  const bars = [
    { dx: 0, dur: 0.9, v: [4, 12, 7, 11, 4] },
    { dx: 5, dur: 1.15, v: [11, 5, 12, 6, 11] },
    { dx: 10, dur: 0.75, v: [6, 11, 4, 12, 6] }
  ];

  return bars
    .map(({ dx, dur, v }) => {
      const rest = live ? v[0] : 3;
      const rect = (children) =>
        `<rect x="${x + dx}" y="${bottom - rest}" width="3" height="${rest}" rx="1.5" fill="${color}">${children}</rect>`;
      if (!live) return rect("");

      const repeats = clamp(Math.ceil(remainingSec / dur), 1, 100000);
      const common = `dur="${dur}s" begin="0s" repeatCount="${repeats}" fill="freeze"`;
      return rect(
        `<animate attributeName="height" values="${v.join(";")}" ${common}/>` +
          `<animate attributeName="y" values="${v.map((h) => bottom - h).join(";")}" ${common}/>`
      );
    })
    .join("\n    ");
}

/**
 * Elapsed-time counter that ticks on its own.
 *
 * SMIL cannot change text, so each digit is a vertical strip of 0..9 inside a
 * clip window. The strip is stepped once per period with a discrete
 * animateTransform. A negative `begin` starts each strip part-way through its
 * cycle, which lines it up with the real elapsed time at render. The `end`
 * attribute stops everything when the track finishes.
 */
function elapsedClock({ x, y, size, elapsed, duration, remaining, live, fill }) {
  const base = `font-family="${FONT_STACK}" font-size="${size}" fill="${fill}"`;

  if (!live) {
    return `<text x="${x}" y="${y}" ${base}>${formatTime(elapsed)}</text>`;
  }

  const advances = FONT.widths.regular;
  const digitW = advances["0".charCodeAt(0) - FONT.firstChar] * size;
  const colonW = advances[":".charCodeAt(0) - FONT.firstChar] * size;
  const LH = 16; // distance between stacked digits (clip window is 14 tall)
  const remainingSec = remaining / 1000;

  const columns = [];
  if (duration >= 600000) columns.push({ n: 10, cycle: 6000 }); // tens of minutes
  columns.push({ n: 10, cycle: 600 }); // minutes
  columns.push({ colon: true });
  columns.push({ n: 6, cycle: 60 }); // tens of seconds
  columns.push({ n: 10, cycle: 10 }); // seconds

  let cursor = x;
  const parts = columns.map((col, i) => {
    if (col.colon) {
      const cx = cursor + colonW / 2;
      cursor += colonW;
      return `<text x="${num(cx)}" y="${y}" text-anchor="middle">:</text>`;
    }

    const cx = cursor + digitW / 2;
    cursor += digitW;

    const phase = (elapsed / 1000) % col.cycle;
    const index = Math.min(col.n - 1, Math.floor(phase / (col.cycle / col.n) + 1e-9));
    const values = Array.from({ length: col.n }, (_, d) => `0 ${-d * LH}`).join(";");
    // The leading minutes digit stays blank until the track passes 10:00.
    const blankZero = col.cycle === 6000;
    const digits = Array.from({ length: col.n }, (_, d) =>
      blankZero && d === 0
        ? ""
        : `<text x="${num(cx)}" y="${y + d * LH}" text-anchor="middle">${d}</text>`
    ).join("");

    return (
      `<clipPath id="k${i}"><rect x="${num(cx - digitW / 2 - 0.5)}" y="${y - size}" width="${num(digitW + 1)}" height="${LH - 2}"/></clipPath>` +
      `<g clip-path="url(#k${i})"><g transform="translate(0 ${-index * LH})">` +
      `<animateTransform attributeName="transform" type="translate" values="${values}" calcMode="discrete" ` +
      `dur="${col.cycle}s" begin="${num(-phase, 3)}s" end="${num(remainingSec, 3)}s" repeatCount="indefinite" fill="freeze"/>` +
      `${digits}</g></g>`
    );
  });

  return `<g ${base} text-anchor="middle">${parts.join("")}</g>`;
}

function progressBar({ hasTiming, elapsed, duration, remaining, live }) {
  const track = `<rect x="${X0}" y="${BAR.y}" width="${COL_W}" height="${BAR.h}" rx="${BAR.h / 2}" fill="#fff" fill-opacity=".24"/>`;
  if (!hasTiming) return track;

  const w0 = COL_W * (elapsed / duration);
  const cy = BAR.y + BAR.h / 2;

  const fillAnim = live
    ? `<animate attributeName="width" from="${num(w0)}" to="${COL_W}" dur="${num(remaining / 1000, 3)}s" begin="0s" fill="freeze"/>`
    : "";
  const knobAnim = live
    ? `<animate attributeName="cx" from="${num(X0 + w0)}" to="${X1}" dur="${num(remaining / 1000, 3)}s" begin="0s" fill="freeze"/>`
    : "";

  return `${track}
  <rect x="${X0}" y="${BAR.y}" width="${num(w0)}" height="${BAR.h}" rx="${BAR.h / 2}" fill="#fff">${fillAnim}</rect>
  <circle cx="${num(X0 + w0)}" cy="${cy}" r="5" fill="#fff">${knobAnim}</circle>`;
}

function svgWrap({ title, body, art }) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title)}">
  <title>${esc(title)}</title>
  ${defs()}
  ${backdrop(art)}
  ${body}
</svg>`;
}

// ---------------------------------------------------------------------------
// Cards
// ---------------------------------------------------------------------------

function renderIdleCard() {
  const body = `
  ${coverArt(null)}
  <g clip-path="url(#col)" font-family="${FONT_STACK}">
    ${equalizer({ x: X0, bottom: 31, color: "#7d8681", live: false, remainingSec: 0 })}
    <text x="${X0 + 20}" y="31" font-size="12" fill="${COLORS.textDim}">Offline</text>
    <text x="${X0}" y="60" font-size="20" font-weight="700" fill="${COLORS.text}">Nothing playing</text>
    <text x="${X0}" y="80" font-size="14" fill="${COLORS.textSoft}">Your next track shows up here.</text>
  </g>
  ${progressBar({ hasTiming: false })}
  ${spotifyMark(X1 - 9, 25)}`;

  return svgWrap({ title: "Spotify: nothing playing", body, art: null });
}

function renderCard(spotify, art = null, now = Date.now()) {
  if (!spotify) return renderIdleCard();

  const { elapsed, duration, remaining } = getTiming(spotify, now);
  const hasTiming = duration > 0;
  const live = hasTiming && remaining > 500;

  const title = fit(spotify.song || "Unknown track", 20, true, COL_W);
  const artist = fit(
    String(spotify.artist || "Unknown artist").replace(/;\s*/g, ", "),
    14,
    false,
    COL_W
  );
  const album = fit(spotify.album || "", 12, false, COL_W);

  const timeLabels = hasTiming
    ? `${elapsedClock({
        x: X0,
        y: TIME_Y,
        size: 11,
        elapsed,
        duration,
        remaining,
        // Past the hour mark the counter falls back to a static label.
        live: live && duration < MAX_TICKING_MS,
        fill: COLORS.textSoft
      })}
    <text x="${X1}" y="${TIME_Y}" font-size="11" text-anchor="end" fill="${COLORS.textDim}">${formatTime(duration)}</text>`
    : "";

  const body = `
  ${coverArt(art)}
  <g clip-path="url(#col)" font-family="${FONT_STACK}">
    ${equalizer({ x: X0, bottom: 31, color: COLORS.green, live, remainingSec: remaining / 1000 })}
    <text x="${X0 + 20}" y="31" font-size="12" fill="${COLORS.textSoft}">Listening now</text>
    <text x="${X0}" y="60" font-size="20" font-weight="700" fill="${COLORS.text}">${esc(title)}</text>
    <text x="${X0}" y="80" font-size="14" fill="${COLORS.textSoft}">${esc(artist)}</text>
    ${album ? `<text x="${X0}" y="98" font-size="12" fill="${COLORS.textDim}">${esc(album)}</text>` : ""}
    ${timeLabels}
  </g>
  ${progressBar({ hasTiming, elapsed, duration, remaining, live })}
  ${spotifyMark(X1 - 9, 25)}`;

  return svgWrap({
    title: `Now playing: ${spotify.song || "Unknown track"} by ${String(spotify.artist || "Unknown artist").replace(/;\s*/g, ", ")}`,
    body,
    art
  });
}

module.exports = {
  renderCard,
  renderIdleCard,
  classify,
  getTiming,
  formatTime,
  fit,
  textWidth,
  STALE_GRACE_MS,
  CARD: { W, H }
};
