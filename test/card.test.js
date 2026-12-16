"use strict";

/**
 * Zero-dependency checks for the card renderer. Run with: npm test
 *
 * The important one is the clock simulation: it replays the SMIL timing the
 * browser will perform and checks the digits match the real elapsed time.
 */
const assert = require("node:assert/strict");
const { renderCard, renderIdleCard, classify, formatTime, fit, textWidth } = require("../lib/card");

const NOW = 1_800_000_000_000;
const track = (overrides = {}) => ({
  song: "Test Song",
  artist: "Artist One; Artist Two",
  album: "Test Album",
  timestamps: { start: NOW - 83_400, end: NOW - 83_400 + 225_000 },
  ...overrides
});

let passed = 0;
const test = (name, fn) => {
  fn();
  passed++;
  console.log("ok -", name);
};

// Evaluate the displayed clock at document time t (seconds) by parsing the SVG.
function clockAt(svg, t) {
  const strips = [...svg.matchAll(/<animateTransform[^>]*values="([^"]+)"[^>]*dur="([\d.]+)s" begin="(-?[\d.]+)s" end="([\d.]+)s"/g)];
  const digits = strips.map(([, values, dur, begin, end]) => {
    const n = values.split(";").length;
    const ms = (x) => Math.round(Number(x) * 1000);
    const tt = Math.min(ms(t), ms(end)); // fill="freeze" after end
    const cycle = ms(dur);
    const local = (((tt - ms(begin)) % cycle) + cycle) % cycle;
    return Math.min(n - 1, Math.floor(local / (cycle / n)));
  });
  const s1 = digits.pop();
  const s10 = digits.pop();
  if (digits.length === 2 && digits[0] === 0) digits.shift(); // blank leading zero
  return `${digits.join("")}:${s10}${s1}`;
}

test("formatTime", () => {
  assert.equal(formatTime(0), "0:00");
  assert.equal(formatTime(61_000), "1:01");
  assert.equal(formatTime(3_725_000), "1:02:05");
});

test("clock matches real elapsed time for the whole track", () => {
  for (const [start, len] of [[83_400, 225_000], [0, 61_000], [599_000, 905_000], [1_234_567, 1_800_000]]) {
    const spotify = track({ timestamps: { start: NOW - start, end: NOW - start + len } });
    const svg = renderCard(spotify, null, NOW);
    const remaining = (len - start) / 1000;
    for (let t = 0; t <= remaining; t += 0.37) {
      const expected = formatTime(Math.min(Math.round(start + t * 1000), len));
      assert.equal(clockAt(svg, t), expected, `t=${t.toFixed(2)} start=${start} len=${len}`);
    }
    assert.equal(clockAt(svg, remaining + 30), formatTime(len), "clock freezes at the track length");
  }
});

test("progress bar animation covers exactly the remaining time", () => {
  const svg = renderCard(track(), null, NOW);
  const w = svg.match(/<animate attributeName="width" from="([\d.]+)" to="312" dur="([\d.]+)s"/);
  assert.ok(w, "width animation present");
  assert.ok(Math.abs(Number(w[1]) - (312 * 83_400) / 225_000) < 0.01);
  assert.equal(Number(w[2]), (225_000 - 83_400) / 1000);
});

test("stale and missing tracks fall back to idle", () => {
  assert.equal(classify(null, NOW), "idle");
  assert.equal(classify(track(), NOW), "playing");
  const ended = track({ timestamps: { start: NOW - 300_000, end: NOW - 20_000 } });
  assert.equal(classify(ended, NOW), "stale");
});

test("just-finished track renders statically without broken animations", () => {
  const svg = renderCard(track({ timestamps: { start: NOW - 225_100, end: NOW - 100 } }), null, NOW);
  assert.ok(!svg.includes("<animateTransform"));
  assert.ok(svg.includes(">3:45</text>"));
});

test("missing timestamps hide the progress UI", () => {
  const svg = renderCard(track({ timestamps: {} }), null, NOW);
  assert.ok(!svg.includes("<animate"));
  assert.ok(!svg.includes("3:45"));
});

test("text is escaped and artists are comma separated", () => {
  const svg = renderCard(track({ song: `<b>"x" & y</b>` }), null, NOW);
  assert.ok(!svg.includes("<b>"));
  assert.ok(svg.includes("&lt;b&gt;"));
  assert.ok(svg.includes("Artist One, Artist Two"));
});

test("long titles are truncated to fit the column", () => {
  const long = "A Very Long Song Title That Would Never Fit In The Space We Have Available";
  const out = fit(long, 20, true, 312);
  assert.ok(out.endsWith("…"));
  assert.ok(textWidth(out, 20, true) <= 312);
  assert.equal(fit("Short", 20, true, 312), "Short");
});

test("output is well formed and unique ids are not repeated", () => {
  for (const svg of [renderCard(track(), null, NOW), renderIdleCard()]) {
    assert.ok(svg.startsWith("<svg") && svg.trimEnd().endsWith("</svg>"));
    const ids = [...svg.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
    assert.equal(new Set(ids).size, ids.length, "duplicate ids");
    assert.ok(svg.includes('width="480" height="150"'));
  }
});

console.log(`\n${passed} tests passed`);
