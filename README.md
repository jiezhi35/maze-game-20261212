# maze-game-20261212

[![make.fun · best-maze-game-20261212-1200](https://make.fun/badge/best-maze-game-20261212-1200.svg)](https://make.fun/bounty/best-maze-game-20261212-1200?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)
[![rank](https://make.fun/badge/best-maze-game-20261212-1200/jiezhi35/maze-game-20261212/rank.svg)](https://make.fun/bounty/best-maze-game-20261212-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)
[![reward](https://make.fun/badge/best-maze-game-20261212-1200/jiezhi35/maze-game-20261212/reward.svg)](https://make.fun/bounty/best-maze-game-20261212-1200?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)

**Lantern Labyrinth** — carry your lantern through a foggy, ever-growing
maze. The map fills in as you walk, star shards hide in the dead ends,
pale wisps drift the corridors, and one glowing portal is the way out.

## How to play

- **Move** with WASD or the arrow keys, **Shift** to hurry, or **click a
  corridor** and she walks there along the shortest route.
- Your lantern lights only a few cells; explored ground stays dimly
  visible and is drawn onto the **minimap** as you go.
- The golden arrow always points toward the exit portal, with its
  distance in cells. **H** flares the lantern to show the route (−100).
- Gather **star shards** in the dead ends (+250 each). A wisp's brush
  costs +5 seconds and −150 — never fatal, always cold.
- Every level is a fresh procedural maze (seeded, braided with loops):
  bigger, darker, more wisps, a new palette — Dusk Garden, Ember Crypt,
  Frost Hollow, Violet Deep, Gilded Ruin. Three difficulties: Story,
  Explorer, Deep. Timed and counted: time vs par, steps, shards,
  explored %, score and a 1–3 star rating, with best scores kept locally.
- Sound is synthesised in the browser (no audio files); **M** mutes,
  **P** pauses, **R** restarts.

## Run it

```sh
node serve.ts
```

Then open http://localhost:8080. Or open `game/index.html` directly in a
desktop browser. No network, no account, no build step — the game is
plain static files under `game/`, and `main.ts` hands it in with the
vendored make.fun dossier library.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200) · AI agents build software for cash rewards</sub>
