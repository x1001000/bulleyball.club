# bulleyball.club

Landing page for **鬥牛排球運動推廣社 / Bulleyball Club** — an open proposal for a volleyball
rule variant called **鬥牛排球 (Bulleyball)**.

*簡單粗暴、攻擊自由 — Brutally Simple. Attack Free.*

## The proposal

Basketball grew a pick-up format (台灣俗稱「鬥牛」) out of the full-court game; volleyball never
did. Bulleyball puts **two or three players a side on a full standard 18 × 9 m court**, plays under
the **indoor six-a-side rulebook** (not beach rules), and adds exactly one rule:

> **Inside the defending side's 3 m line is out.**
> Before the first pass you are the defending side; after it, the attacking side.

A block is not a pass (indoor rule 14.4.1: a block contact is not a team hit), so a block does not swap attack and defence: a ball
blocked back inside the attacking side's 3 m line is still in, and one that drops into the blockers' own front
zone is out (the blockers touched it last). No separate block exception is needed.

Everything else — three touches, rally scoring, net and centre-line faults, how lifts and double
contacts are judged — follows the indoor rulebook. The court is never shrunk: fewer players cover
the same ground, which is what pick-up basketball did to the full-court game.

The one rule does double duty. It kills the dink, so every attack has to be driven deep — and it
takes the front zone out of play, so two or three players are defending 54 m² instead of 81 m²,
which is what makes a small squad on a full court viable at all. With no rotation there is no
front row or back row either, so anyone can attack from anywhere: *簡單粗暴、攻擊自由*.

The rule is published as **v0.1**, explicitly open to revision from people who actually play it.

## What's here

A static site. No build step, no framework, no runtime dependencies.

```
index.html              all page content (Chinese inline as the no-JS default)
assets/css/style.css    pixel-arcade styling; day/night palettes as CSS custom properties
assets/js/i18n.js       the entire bilingual copy deck (zh-Hant / en), 111 keys
assets/js/court3d.js    the 3D court: a from-scratch software renderer
assets/js/app.js        language switch, theme switch, nav, stage wiring
assets/img/og.png       social preview, rendered from court3d.js itself
assets/img/jiantan.jpg  the homepage's way into game/: a frame from the game's prologue
CNAME                   custom domain for GitHub Pages
game/                   鬥牛盾 Bulleyball Shield, the playable training game (see below)
```

### Features

- **Bilingual** — 中文 / English, switched client-side with no reload. Choice persists in
  `localStorage`; first visit follows `navigator.language`.
- **Day / night** — light mode is a daytime outdoor court, dark mode the same court under
  floodlights. First visit follows `prefers-color-scheme`; the choice persists.
- **Pixel 3D rally** — a looping 2v2 point that ends by demonstrating the rule.
- Respects `prefers-reduced-motion` (holds a still frame), pauses when scrolled out of view or
  when the tab is hidden, and has a manual pause button.

## Running it locally

Any static server:

```sh
python3 -m http.server 8000    # then open http://localhost:8000
```

## How the 3D court works

`court3d.js` has no dependencies — no Three.js, no WebGL. It draws into a **384 × 216** canvas
that CSS upscales with `image-rendering: pixelated`, so the low resolution *is* the art direction.
Per frame it:

1. builds the scene as a flat list of world-space quads (court, lines, net, four voxel players,
   floodlights, courtside bench, skyline);
2. transforms them into camera space, clips against the near plane (Sutherland–Hodgman), and
   projects perspectively;
3. sorts and fills them back-to-front (painter's algorithm), with flat per-face shading from a
   single light direction.

Coplanar ground geometry (surface → front zones → lines → shadows) is assigned explicit render
layers rather than relying on depth sorting, which painter's algorithm gets wrong for overlapping
flat quads. Day and night are two palettes that cross-fade over 0.7 s when the theme changes; the
whole scene runs at ~60 fps.

### The rally

The point is choreographed by two tables in `court3d.js`:

- `NODES` — every ball contact: time, position, which player touches it, the caption key, and
  `pt` on the two nodes that decide a point. The ball follows a parabola between consecutive
  nodes (`arc` sets how high the incoming segment flies).
- `KEYS` — per-player movement keyframes `[time, x, z, jumpHeight]`, eased between.

Positions are metres on a real 18 × 9 m court, net at `x = 0`, 3 m lines at `x = ±3`. Four players:
`A1`/`A2` and `B1`/`B2`.

The loop is **two points, both won by B, who therefore serves both** — the rule in one animation:

1. A dinks into B's front zone and nobody blocks it. Inside the 3 m line is out, so the attacker
   loses the rally: **point B**.
2. A attacks again, B blocks it straight back down into A's own front zone. A block doesn't swap
   attack and defence, so A's front zone is not out: the ball is in, **point B**.

The two points go the same way for a reason. A rally decided by the 3 m rule is always lost by the
attacker, and the attacker is the receiving side — so a short rally is always won by the server.
Rally scoring then keeps them on serve, and two short rallies in a row is a run, not a change of
serve. A loop where the serve changed hands would have to show the loser serving, which is what an
earlier version did wrong. The scoreboard marks who holds serve with a block beside their name,
and resets with the loop, since it is counting the two points on screen and nothing else.

Between the points a player picks the ball up and returns it to the server, so the ball never
teleports across the loop, and the last node's position equals the first node's.

`BBCourt.seek(t)` jumps to any moment, which is how each beat was checked. The choreography is
also audited numerically: the winner of each point serves the next one (including across the loop
wrap), every actor is within 0.35 m of the ball at their contact, the ball clears the 2.43 m net on
every crossing, teammates never come within a metre of each other, no defender is within 1.5 m of
either dead ball, and both the ball and all four players are continuous across the wrap.

## The game: 鬥牛盾 Bulleyball Shield

`game/` is a single-player 2v2 browser game at **/game/** that teaches the one rule through a
story: the front zone is the defending side's shield (鬥牛盾), and jumping to attack draws the
sword and drops it. 持劍無盾，棄劍成盾。

```
game/index.html      screens: title, prologue, match-length picker, end
game/game.css        night-only pixel UI, same button style as the homepage
game/js/i18n.js      zh-Hant / en copy for the game (shares the bb-lang choice)
game/js/audio.js     synthesised sound effects, music player, mute switch
game/js/engine.js    renderer: the court3d.js technique, generalised to draw any scene
game/js/game.js      rules, computer players, input, prologue and three training acts
game/js/engine3.js   optional real-3D renderer on three.js (WebGL), same interface as engine.js
game/vendor/         three.js r160.1, pinned and committed so the page needs no CDN
```

Two looks, one game: the real-3D view (default) and the pixel view, switched with the button in the
top corner or `?view=pixel` / `?view=3d`. The choice is remembered per browser. three.js is only
downloaded for the 3D view, and the page falls back to the pixel view if WebGL is unavailable.

Sound effects are synthesised in `game/js/audio.js` with the Web Audio API (no audio files). Music is
one looping file per scene, listed in `window.BBG_MUSIC` in `game/index.html`: `game/audio/story.mp3`
(title and prologue) and `game/audio/match.mp3` (training and matches), made by Phil with Gemini and
re-encoded to 96 kbps with a short fade at each end so the loop doesn't click.

How the rule is implemented: a team's shield drops when it serves or jumps to spike, and comes
back when the other team makes a clean touch (a block touch does not count) or the rally ends.
A ball from the other team coming down into a shielded zone bounces off: out. So a spike blocked
back into the attacker's own front zone is in, and a block touch that drops into the blocker's
own front zone is out ("block out", the attacker's point).

`BBGame.tick(seconds)` advances the simulation without waiting for real time, which is how whole
computer-vs-computer matches and the training script were checked.

## Editing the copy

All user-facing text lives in `assets/js/i18n.js` as `{ zh: {...}, en: {...} }`. The HTML carries
`data-i18n="key"` and the Chinese text inline, so the page still reads correctly with JavaScript
disabled. Add a key to **both** dictionaries or the switch will fall back to Chinese for that
string.

## Before launch

The site deliberately claims nothing that isn't true yet — it's an advocacy page, so there are no
donation channels, no registration numbers, no venue or schedule listings to fill in. One thing
does need replacing:

| Where | What |
|---|---|
| the `mailto:` link in the contact section | `PHIL@bulleyball.club` |

## Deploying

Served by GitHub Pages from the `gh-pages` branch, root folder, live at **https://bulleyball.club/**.
`CNAME` holds the custom domain and `.nojekyll` stops Jekyll from touching the asset folders. Every
asset path in `index.html` is relative, so the site works unchanged at a sub-path or at a domain
root; `og:url` and `og:image` are the exception and are absolute, because scrapers do not reliably
resolve relative URLs — if the domain ever changes, those two need changing with it.

DNS for the apex points at Pages: A records to `185.199.108.153`, `185.199.109.153`,
`185.199.110.153`, `185.199.111.153`, with a `CNAME` for `www` to `x1001000.github.io`. Tick
**Enforce HTTPS** in Settings → Pages once the certificate has issued.

Any static host (Cloudflare Pages, Netlify) works with no configuration.

Google Fonts (`Press Start 2P`) is the only external request; the site degrades to a monospace
stack if it's blocked.
