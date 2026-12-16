# Spotify activity card

A live card for your GitHub profile README that shows what you're listening to on Spotify. It reads your Discord presence through [Lanyard](https://github.com/Phineas/lanyard) and renders an SVG from a Vercel serverless function.

- Album art becomes a blurred backdrop, so every track gets its own colors.
- The progress bar and elapsed timer keep moving after the image loads (SVG animation, which GitHub supports).
- Long titles are measured and truncated to fit instead of overflowing.
- When nothing is playing, or the last track ended, it shows an idle card.

## Setup

1. Join the [Lanyard Discord server](https://discord.gg/lanyard) so Lanyard can see your presence.
2. In Discord, turn on **Settings → Connections → Spotify → Display Spotify as your status**.
3. Deploy this repo to Vercel.
4. Add an environment variable `DISCORD_USER_ID` with your Discord user ID. Without it the card uses the ID hardcoded in `api/spotify.js`.
5. Add the card to your README:

```html
<img src="https://YOUR-PROJECT.vercel.app/api/spotify" height="150" alt="What I'm listening to on Spotify">
```

The card is designed at 480×150, so `height="150"` shows it 1:1. Making it smaller scales the text down and makes it hard to read.

## How the timing works

GitHub fetches the image once per page load and cannot run scripts inside it, so the server renders the position at that moment and the SVG animates the rest:

- The bar's width and the knob animate from the current position to the end of the track.
- The timer is a set of digit strips stepped once a second. Negative `begin` offsets start each strip part-way through its cycle so it lines up with the real elapsed time.
- Everything stops at the end of the track.

If Discord still reports a track more than 8 seconds after it ended (paused, or between songs), the card shows the idle state.

The response sets `Cache-Control: no-store`, so each README view starts from the real position. If a viewer's browser or proxy serves an older copy, the timer will start from that copy's position.

## Development

```bash
npm run dev         # vercel dev, then open http://localhost:3000
npm test            # renderer tests (no dependencies)
npm run build:font  # regenerate lib/font.js (needs: pip install fonttools brotli)
```

| Path | Purpose |
| --- | --- |
| `api/spotify.js` | Endpoint: fetches Lanyard and album art, picks the card state |
| `lib/card.js` | SVG layout, text measuring, animated clock |
| `lib/font.js` | Generated. Embedded Roboto subset and glyph widths |
| `scripts/build-font.py` | Builds `lib/font.js` from `fonts/Roboto.ttf` |
| `test/card.test.js` | Replays the SVG timing and checks the clock matches real time |
| `index.html` | Preview page with a copy-ready README snippet |

The response includes an `X-Card-State` header (`playing`, `idle`, `stale` or `error`) to help with debugging.
