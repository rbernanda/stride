# Stride

A local web app that turns selected running laps into a stereo song. Load a sample or connect COROS, pick efforts, set the sound and render a WAV in your browser.

## Develop

Use Node.js 22 or newer. The app has no runtime package dependencies. Prettier is the only development dependency.

```sh
npm ci
npm run dev
```

Open [127.0.0.1:4380](http://127.0.0.1:4380). The server watches imported server modules. Refresh your browser after client edits. To use a different port, run `PORT=4400 npm run dev`. Stop with Ctrl+C.

- `npm start` runs without the watcher. On macOS you can also double-click `Start Stride.command`.
- `npm test` runs offline tests, including an in-process mock COROS flow.
- `npm run check` runs formatting, syntax and test checks. GitHub Actions runs this on pushes and pull requests.
- `npm run format` applies formatting.

## Where to change things

| Path                             | Responsibility                                                           |
| -------------------------------- | ------------------------------------------------------------------------ |
| src/client/index.html, style.css | Responsive studio and lap controls                                       |
| src/client/app.js                | Session selection, playback, upload, worker lifecycle                    |
| src/client/arrangement.js        | Validation, work lap filter, tempo and duration mapping                  |
| src/client/music.js              | Worker message boundary                                                  |
| src/client/render.js             | Deterministic synthesis, sample playback and WAV serialization           |
| src/server/index.js              | Loopback listener and launcher                                           |
| src/server/http.js               | OAuth callback, session lifecycle, API routes and static asset allowlist |
| src/server/coros.js              | Provider discovery, dynamic registration, MCP transport and parsing      |

To add a style, append a genre in app.js, add its reference tempo in arrangement.js and implement its rhythm and sound in render.js. Keep existing option indices stable. When adding a new browser module, update the asset allowlist in http.js.

## Data contract

Import an array of sessions with a name, date and lap rows. Each row is [kilometres, seconds, average heart rate, average cadence, watts, mode]. Heart rate, cadence and power may be null. Mode 0 is unclassified, 2 work, 3 recovery, 4 warm-up, 5 cool-down. Sample sessions are fictional.

```json
[{ "name": "Tempo", "date": "2026-01-01", "laps": [[1, 300, 160, 180, 200, 2]] }]
```

Recorded COROS laps and custom time windows use different distance units. Normalize them at the server boundary. Main efforts selects mode 2 before the first cool-down. If no qualifying laps exist the app initially includes all laps. Selection is editable. Each selected lap gets a section in order, with duration weighted by lap time and rounded to beats. The two-second tail and one-beat minimum mean requested lengths are approximate. Missing metrics use defaults. WAV output is 32 kHz stereo 16-bit PCM.

## COROS and privacy

The local server uses [COROS MCP](https://support.coros.com/hc/en-us/articles/53181619102996-Build-on-COROS-MCP) with OAuth authorization code and PKCE. Only querySportRecords, queryActivityLapData and queryCustomActivityLapData are called. The callback is the loopback origin plus /callback. The server stores tokens in process memory. Disconnect clears the local session. Tokens are not refreshed, and local sessions expire after one idle hour or a restart.

A search loads up to 50 runs ending on the selected date over 30 days. Exact elapsed-time selection needs timestamps from a live run. It includes pauses. Select Recorded laps to restore the original set. Import files stay in the browser. Keep private data outside Git or under private/. Downloads contain audio only.

## Verification and release scope

For a manual smoke test, select Hill repeats, toggle Main efforts, generate with vocal chops, seek via a lap button and download the WAV. Change the genre and generate an instrumental. For a live check, authorize COROS, compare a run with the watch, trim a time range, restore and disconnect. Tests use a mock provider. Live account authorization remains to be verified.

This build is for individual local use. Before shared hosting, design hosted session storage, account isolation, provider configuration and a privacy policy. The six WAV assets are synthesized one-word samples from the macOS Samantha voice. Review distribution rights or replace them with cleared recordings before publishing.
