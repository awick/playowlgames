# Owl Defense

An original open-field tower defense in plain JavaScript and HTML5 Canvas. No build step and no dependencies.

## Run

Open `index.html` in a browser, or serve the folder:

```bash
python3 -m http.server 8137
```

Then go to http://localhost:8137.

## How it plays

- Enemies enter at the teal gates and leave at the red gates by the shortest open route.
- Each tower blocks a 2×2 square, so you build the maze out of towers. Placements that would seal the route are refused.
- Night Owls fly over the maze. The Pumpkin Catapult can't hit them.
- There are 50 waves with a boss every 10 waves. Calling a wave early earns bonus gold and score.

Keys: `1`–`6` choose a tower · `U` upgrade · `S` sell · `T` change targeting · `Space` next wave · `P` pause · `F` speed · `M` sound · `H` how to play · `Esc` cancel

### Help, and meeting new enemies

**How to play** (in the menu, the side panel, the `?` on phones, or `H`) opens a guide: the basics, then every tower (cost, what it can hit, what it does) and every enemy, with a tip for each (`MEET_TIPS` in `js/main.js`). It pauses the game while it's open. The first time a new kind of enemy turns up in a wave (on that device), the game pauses with a card showing it, its description and the tip (`firstMeet`, remembered in `owldefense.seen.<type>`). Owlets, the first wave, don't get one. A checkbox on the card, and "Explain new enemies" in the menu, turns these cards off and back on (`owldefense.tips`).

### Sound

Every sound is synthesized with Web Audio (`sfx` in `js/main.js`), like the other owl games, so there are no audio files. The game calls `onSound(name, arg)` (`sound()` in `js/game.js`) for building, buying and finishing upgrades, selling, each tower kind firing (one voice per kind), pumpkins landing, splashes, kills, a boss going down, leaks, each wave (a deeper call for boss waves), early-call gold, and winning or losing. Busy sounds are rate-limited so a big maze at 3x speed stays listenable. Audio starts on the first tap or key press. The Sound button (or the speaker on phones, or `M`) mutes it, kept in `owldefense.muted`.

### Looks

Every field is a mown field at night: stripes two cells wide, fixed tufts and flowers (`drawField`), a wooden fence along the edges with gaps at the gates (`drawFence`), and on path maps a dirt path over the grass. The background is drawn once per map and cached.

## Code

| File | What it holds |
| --- | --- |
| `js/data.js` | All tuning: maps, towers, enemies, wave order, difficulty, HP curve |
| `js/path.js` | Flow-field pathfinding (Dijkstra from the exits, 8 directions, no corner cutting) |
| `js/game.js` | Simulation: placement rules, enemies, targeting, projectiles, waves, scoring |
| `js/render.js` | Canvas drawing for the board, towers, enemies and effects |
| `js/main.js` | Menu, side panel, input, fixed-timestep loop |

There are two kinds of map in `MAPS` (`js/data.js`):

- **Open fields** (Open Field, Crosswind, Pincer, Horseshoe): `routes` list entry and exit segments along the edges, and you build the maze yourself.
- **Farmstead** is an open field with `obstacles` (barn, silo, scarecrows, hay, trees; position and size in cells). Nothing can be built on them and enemies walk around them.
- **Path maps** (Serpent, Switchbacks, Hairpin): `path` lists the turning points of a fixed, two-cell-wide path whose ends sit on the board edges, and `obstacles` scatters farm things around it. `buildPathMap()` lays out the path, its rounded centre line and the gates. Enemies walk down the middle of the path; towers go anywhere off it except on the obstacles.

### Boss difficulty

Enemy HP grows 12.5% a wave (`waveHp`), which outruns gold and tower damage by the last boss waves. So each boss wave's Great Horned Owls have a fixed fraction of the previous boss wave's HP, relative to that curve. Two constants in `js/data.js` set the fraction:

| Constant | Value | Used by | Wave 10 / 20 / 30 / 40 / 50 HP |
|---|---|---|---|
| `BOSS_CURVE_FIXED_PATH` | 0.82 | maps with a `path` | ×1 / 0.82 / 0.67 / 0.55 / 0.45 |
| `BOSS_CURVE_OPEN` | 0.9 | maps where you build the maze | ×1 / 0.9 / 0.81 / 0.73 / 0.66 |

Fixed-path maps get the steeper curve because the path can't be lengthened or juggled, so raw damage is the only answer. A new map picks its curve automatically from whether it has a `path`; set `bossCurve` on a map to override it.

## Deploying changes

The script and stylesheet links in `index.html` end in `?v=N`. Bump `N` whenever you change a `.js` or `.css` file so returning players' browsers fetch the new files instead of a cached copy. Owl Clicker, Owlet Parade and Perch (`../click/`, `../parade/`, `../perch/`) load `js/data.js` and `js/render.js` too, so bump their links to them at the same time:

```bash
sed -i '' 's/?v=41"/?v=42"/g' index.html
sed -i '' -E 's#defense/js/(data|render)\.js\?v=41"#defense/js/\1.js?v=42"#g' ../click/index.html ../parade/index.html ../perch/index.html
```

## Where it's served

Owl Defense lives in `defense/` with the other owl games. It's at [owldefensegame.com](https://owldefensegame.com/) and at [playowlgames.com/defense/](https://playowlgames.com/defense/); both domains also answer at `/defense/`, which is where the other games load this game's art from. owldefensegame.com also serves Owl Clicker at `/click/`. The menu's "More owl games" link goes to playowlgames.com. See `../../Caddyfile` and `../README.md`.

## Phones and tablets

Phones and tablets play in landscape with their own layout, all without scrolling:

- **Top bar:** gold, wave and what's on the field now, lives, score, plus speed, pause and full screen.
- **Board** in the middle.
- **Bottom bar:** Menu on the left, the next waves as enemy pictures in the middle, Start / Next wave on the right.
- **Tap empty ground:** a ring of all six towers pops up with their prices; ones you can't afford are greyed out, and ground-only / air-only towers are labelled.
- **Tap a tower:** an ✕ to sell it (with the refund) on one side, and the upgrade (next level and its cost) on the other, greyed out when you can't afford it. Above it, a Target pill shows the targeting mode; tap it to cycle First, Last, Strong and Close.

Held upright, a phone shows a prompt to turn it sideways. Short desktop windows get this layout too, with mouse clicks. Selling gives a full refund until wave 1 starts.

To try it in a desktop browser, add `?phone` to the URL. A device menu above the frame lists standard iPhone and iPad sizes in landscape (CSS pixels, full screen), and mouse clicks act as taps. Big devices are scaled down to fit your window. You can also open a size directly, for example `?phone=667x375`.

### Full screen

- **Android and iPad:** the Full screen button (in the menu, and the corner icon in the controls) takes the game full screen and, on Android, locks it to landscape.
- **iPhone:** Safari doesn't let web pages go full screen, so the welcome screen suggests Share → Add to Home Screen. Opened from that icon, the game runs as an app with no browser bars, in landscape (`manifest.json`, `apple-touch-icon.png`). The Full screen button is hidden on iPhone and in the Home Screen app.

