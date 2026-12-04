# Pokédex

A fully working Pokédex in the style of the 90s anime handheld, built for iPad and other touch screens.
Plain HTML/CSS/JS: no build step and no dependencies. Live data comes from [PokéAPI](https://pokeapi.co).

## Run it

```bash
python3 -m http.server 8642
```

Then open http://localhost:8642/pokedex/ (the root redirects there).

Live at **https://tmw.cool/pokedex/** (www.tmw.cool redirects there) (Vercel, deployed on every push to `main`).

**On an iPad:** with the iPad on the same Wi-Fi as your Mac, open `http://<your-mac's-ip>:8642`
(find the IP with `ipconfig getifaddr en0`), or just use the live URL above. Then tap Share → **Add to Home Screen** to get a
full-screen app. Offline caching (service worker) only runs over HTTPS or on localhost, so to use it
offline on the iPad, host the folder on any static HTTPS host (GitHub Pages, Netlify, Vercel…).

## Controls

| Control | What it does |
|---|---|
| Tap the screen / **PRESS TO START** | Powers on and the lid swings open |
| Swipe the main screen left or right | Next / previous Pokémon |
| Tap the main screen or the red **CRY** button | Plays the Pokémon's cry |
| D-pad ◀ ▶ | Previous / next (hold to scroll fast) |
| D-pad ▲ ▼ | Back / forward 10 |
| Black **VOICE** button or D-pad centre | Reads the entry aloud (tap again to stop) |
| Red pill (**SHINY**) | Toggles shiny colours |
| Blue pill (**VIEW**) | Cycles official art → pixel front → pixel back → 3D render |
| Blue keypad + **GO** / **CLR** | Jump to a National Dex number |
| ◀ ▶ under the description | Cycles the entry text from different game versions |
| **INFO / STATS / EVO / TYPE** | Physical data, base stats, evolution chain (tap to jump), type matchups |
| **SEARCH** | Search by name or number, filter by generation or caught |
| **RANDOM** | Random Pokémon |
| **★ CAUGHT** | Marks the current Pokémon as caught (saved on the device) |
| ⚙ | Voice, speed, pitch, beeps, text animation, clear cache |
| Portrait: **DATA ▶ / ◀ SCAN** tab | Flips between the two halves |

Keyboard: arrows, digits + Enter, Space (voice), `c` (cry), `s` (shiny), `r` (random), `/` (search), Esc.

## Notes

- Entries are cached in IndexedDB after the first visit, so browsing gets faster and works offline. Sprites are cached by the service worker.
- The voice uses the device's built-in speech synthesis. On iPad you can download better voices in
  Settings → Accessibility → Spoken Content → Voices, then pick one in ⚙.
- Cries are Ogg files from PokéAPI. Browsers without Ogg Vorbis support show a message instead.
- Unofficial fan project. Not affiliated with Nintendo, Game Freak or The Pokémon Company.

## Files

The app lives in `pokedex/` so it is served at `/pokedex/`. All paths inside it are relative.

- `vercel.json`: redirects `/` to `/pokedex/` and adds trailing slashes
- `index.html` (root): local-dev redirect to `pokedex/`
- `pokedex/index.html`: device markup
- `pokedex/css/dex.css`: all styling; the device is laid out on a fixed stage and scaled to fit
- `pokedex/js/app.js`: UI, navigation, gestures, search, settings
- `pokedex/js/data.js`: PokéAPI client, caching, name formatting, type chart
- `pokedex/js/audio.js`: UI beeps (Web Audio) and the voice (Web Speech)
- `pokedex/sw.js`, `pokedex/manifest.webmanifest`, `pokedex/icons/`: installable PWA
