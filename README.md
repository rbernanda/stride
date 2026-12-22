# Stride

Turn a run into a stereo WAV. Select laps, ask your AI for a mix, adjust the sound and render in the browser. Stride is a web app with a static hosting build and a local server for Strava and COROS sign-in.

## Run locally

Use Node.js 22.13 or newer on the Node 22 line and pnpm 10.34.9 (pinned in package.json).

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open [127.0.0.1:4380](http://127.0.0.1:4380). Restart after editing source. Set `PORT=4400` to change the port. The macOS launcher also works after installation.

## Make a song

1. Select Hill repeats, another sample, an imported workout, or design a structured interval session in **Build a workout pacer**. Main efforts selects work laps before the first cool-down. If none qualify, all laps start selected. Switch the hero chart between **Heart rate**, **Pace**, **Cadence** and **Power**, toggle **km / mi** in the top bar, and tag any lap as Warm-up, Work, Recovery or Cool-down in **Review laps and adjust selection**.
2. Choose **Style**, **Energy**, **Mood**, **Key**, **Tempo**, **Vocals**, **Length** and **Bass** directly, click **Auto-mix** for an instant local mix matched to the selected laps, or click **Remix** to queue a fresh deterministic rhythmic and melodic variation.
3. Optionally expand **Optional: Connect your AI for a custom mix**, enter your own OpenAI-compatible API base URL, model ID, an optional vibe/direction note, and a temporary token if required (`http://localhost:11434/v1` for a compatible local server), and select **Create AI mix**.
4. Select **Generate song**. Scrub along the synced waveform, jump between laps (or use Space / ← / →), download a stereo WAV, encode compressed audio, or export an in-browser **Run Reel** clip (Square 1:1 or Vertical 9:16, Dark or Light style, anchored to Peak effort, Playhead, or Start).

The browser sends a POST to the base URL followed by `/chat/completions`. A provider must allow the page origin, POST, Content-Type and, for tokens, Authorization through CORS. HTTPS is required except on localhost and 127.0.0.1. Browser policies may restrict connections to local servers. A chat subscription alone does not configure an API endpoint.

The model must return an assistant message containing JSON with exact menu choices for `genre`, `energy` and `bass`, plus optional `mood`, `key` and a short `note` (for example `{"genre":"House","energy":"Steady","bass":"Light","mood":"Euphoric","key":"A minor","note":"Crisp four-on-the-floor lift."}`). Stride checks these choices against its menus. The worker synthesizes audio locally with lap-mode-aware dynamics (warm-up, work, recovery and cool-down), mood chord progressions, resonant filtering, kick-triggered sidechain ducking and stereo space. Stride includes no AI credits or shared provider key. Provider billing and retention policies apply.

## Workout sources

Unzip exports before importing. The following integrations read files in the browser.

| Source                                                                                                              | Input           | What becomes a section                                                                                            |
| ------------------------------------------------------------------------------------------------------------------- | --------------- | ----------------------------------------------------------------------------------------------------------------- |
| [Garmin Connect](https://support.garmin.com/en-US/?faq=W1TvTPW8JZ6LfJSfK512Q8) and compatible watches               | FIT             | Recorded laps (including intensity lap modes), falling back to session summaries                                  |
| [Strava](https://support.strava.com/en-us/articles/15401919-how-do-i-export-my-strava-data) and compatible services | TCX, GPX or FIT | TCX laps (with Active/Resting modes), GPX track segments (auto-split per km for single-segment runs), or FIT laps |
| [Apple Health](https://support.apple.com/guide/iphone/iph5ede58c3d/ios)                                             | export.xml      | One summary per running workout with distance and duration, retaining the last 200 matched entries in file order  |
| Stride                                                                                                              | JSON            | Each valid lap row                                                                                                |

GPX distance is estimated from coordinates, elapsed time includes pauses, and Garmin TrackPointExtensions (`hr`, `cad`, `power`) are averaged per split when present. Apple Health summaries omit heart rate, cadence and power. Missing metrics use musical defaults. File limits are 10 MB, or 1 GB for streamed Apple XML. Only import files you trust.

Stride JSON accepts 1–200 sessions with 1–600 laps each. Rows contain kilometres, seconds, average heart rate, cadence in steps per minute, watts and mode. Modes include 0 unclassified, 2 work, 3 recovery, 4 warm-up and 5 cool-down.

```json
[{ "name": "Tempo", "date": "2026-01-01", "laps": [[1, 300, 160, 180, null, 2]] }]
```

Local mode also offers [COROS MCP](https://support.coros.com/hc/en-us/articles/53181619102996-Build-on-COROS-MCP) with OAuth and PKCE. Search up to 50 runs in a 30-day window. Trimming uses elapsed time, including pauses, when timestamps are available. Recorded laps restores the original set. Tokens stay in process memory and expire locally after one idle hour, restart or disconnect. Reconnect after provider expiry.

## Strava sign-in on your computer

1. Register your own [Strava API application](https://www.strava.com/settings/api). Review [Strava’s API policy](https://www.strava.com/legal/api_policy), including the restrictions on AI applications in section 5.3, before enabling this experimental integration. The default OAuth callback is `http://127.0.0.1:4380/strava/callback`.
2. In a local, ignored `.env` file set `STRAVA_CLIENT_ID` and `STRAVA_CLIENT_SECRET` on separate lines as `NAME=value`. Never put the secret in client code, a public issue or an AI prompt.
3. Restart with `pnpm dev`, expand **Connect with Strava** and approve access. Disconnect any existing provider first. The [activity:read scope](https://developers.strava.com/docs/authentication/) excludes Only You activities.
4. Choose a date. Stride checks up to 200 activities over 30 UTC days and shows up to 50 runs. It uses recorded laps when available and a single activity summary otherwise. Run cadence is converted from strides to steps per minute.

The local server holds tokens and summaries in memory and rotates tokens on demand. **Disconnect Strava** revokes the grant, clears the local session and reloads the page. Close other tabs to clear their displays. Restarting or one idle hour clears local credentials without revoking the grant. You can also revoke access in Strava settings.

Strava API runs use a fixed, workout-independent AI request for a general music preset. The deterministic audio worker applies the run metrics locally. No Strava API data is sent to the model. Keep this integration disabled for public hosting pending provider review.

## Privacy and public hosting

Run `pnpm build` and publish **only dist/web/** on an HTTPS static host. Assets use relative paths for subdirectory hosting. Serve JavaScript modules with the correct MIME type. Set the HTTP header `Content-Security-Policy: frame-ancestors 'none'` where supported. Keep the local OAuth listener bound to loopback. Hosted users import files. There is no shared account database or hosted OAuth backend.

For samples, file imports and COROS, the selected AI endpoint receives the model ID, available choices, section count, rounded minutes and average seconds per kilometre. The app excludes routes, names, dates, heart rates and raw lap rows. Use a trusted deployment and endpoint. Browser code can read tokens entered into the page. Avoid long-lived secrets. Stride clears the token field on submission and does not persist credentials. There is no server-side enforcement of the browser mix requirement.

Keep real workouts, keys and screenshots outside the repository or under ignored `private/`. Share synthetic fixtures in issues and tests. Generated browser bundles include third-party license notices. All instrument and vowel sounds are synthesized in code.

## Engineering and verification

```sh
pnpm check
pnpm exec playwright install chromium
pnpm test:e2e
```

CI runs the frozen install, formatting, ESLint, strict TypeScript, Node tests and Chromium tests. Use `pnpm format` to apply formatting. The suite uses synthetic workouts and mock services. Real Strava and COROS authorization, additional AI providers, large watch exports and browsers beyond Chromium need separate release checks.

The optional live smoke test uses fictional Hill repeats and requires Ollama with `deepseek-r1:latest` installed. Start `OLLAMA_HOST=127.0.0.1:11439 OLLAMA_ORIGINS=http://127.0.0.1:4391 ollama serve` in another terminal. Run `STRIDE_LIVE_OLLAMA=1 pnpm test:e2e e2e/live.spec.ts`. Loopback AI endpoints must accept JSON mode.

- `src/shared/` defines platform-agnostic workout schemas, lap validation, musical option contracts (keep choice order stable across arrangement and rendering), beat-aligned arrangement logic (`arrangement.ts`, which rejects plans above 305 seconds before buffer allocation), and formatting utilities.
- `src/client/audio/` synthesizes deterministic 32 kHz, 16-bit stereo PCM WAV audio (`synth.ts`, `wav.ts`, `render.ts`) inside a dedicated Web Worker (`worker.ts`).
- `src/client/importers/` normalizes fitness files by format (`fit.ts`, `tcx.ts`, `gpx.ts`, `apple-health.ts`, `xml.ts`).
- `src/client/services/` handles the OpenAI-compatible AI mix client (`ai.ts`), local OAuth/workout API calls (`api.ts`), and Web Worker render cancellation (`audio-worker.ts`).
- `src/client/ui/`, `src/client/state/`, `src/client/data/`, `src/client/styles/`, and `src/client/app.ts` manage UI rendering, studio state, sample workouts, design-token CSS, and event orchestration.
- `src/server/` contains server configuration (`config.ts`), in-memory session storage (`session.ts`), provider adapters (`providers/coros/`, `providers/strava/`), and the loopback HTTP server (`http/`).
- `scripts/build.mjs` bundles the static site into `dist/web/` and creates the local entry page in `dist/client/`.
