# Stride Design System (`DESIGN.md`)

## Design Read

Reading this as: Browser-based athletic audio workstation for runners turning workouts into stereo soundtracks and Run Reels, in a **Trackside Field Studio** visual language (athletic chronograph split-sheets paired with tactile hardware synth consoles), dial **ENERGY 2 / RHYTHM 2 / MOTION 2**.

Dial: ENERGY 2 / RHYTHM 2 / MOTION 2

---

## Brand Identity & Character

Stride sits at the intersection of two physical worlds: **outdoor track timing sheets** (split readouts, lane markers, bib numerals, sun-warmed Tartan surfacing) and **portable field synthesizers** (recessed instrument displays, hairline-ruled controls, transport decks).

- **Not generic tech dark-purple:** Stride drops the generic indigo/violet palette and purple-to-pink bar gradients in favor of warm athletic chalk paper, matte track carbon, and Tartan track vermilion.
- **Not sterile flat SaaS:** Contrast between the warm chalk paper workspace and the recessed dark carbon telemetry stage gives every screen an unmistakable physical anchor.
- **Swap test:** Even without the Stride wordmark, the warm split-sheet paper ground, recessed carbon lap-telemetry deck, Tartan vermilion effort accent, tabular split typography, and mode-coded interval bars belong unmistakably to a running-to-music instrument.

### Identity Motif

- **Track-lane & split-tick discipline:** Crisp `1px` architectural hairlines separate zones instead of nested cards inside cards. Tabular monospace numerals (`01`, `4:30 /km`, `176 bpm`, `142 BPM`) align vertically like a timing sheet.
- **Track-wave emblem:** Three ascending geometric track-lane bars (custom inline SVG, `aria-hidden="true"`) paired with tight geometric-grotesk wordmark typography.

---

## Color System (R-01, R-21, R-25, R-29, R-34)

Active palette is strictly **2 core surfaces + 1 deliberate accent** plus warm neutrals. Both **Day Track (Light, default)** and **Night Track (Dark)** are first-class themes controlled by a persisted header toggle (`data-theme="light" | "dark"`), respecting `prefers-color-scheme` on first load.

### Core & Accent Tokens (Contrast-Verified)

| Role                     | Day Track (Light)               | Night Track (Dark)              | Purpose                                                   |
| ------------------------ | ------------------------------- | ------------------------------- | --------------------------------------------------------- |
| Ground / Page            | `#F4F0E8` (Warm Chalk)          | `#121110` (Night Asphalt)       | Paper split-sheet / night track base                      |
| Primary Surface          | `#FCFBF8` (Crisp Sheet)         | `#1B1A18` (Matte Console)       | Sound console, deck, primary panels                       |
| Inset Surface            | `#ECE7DC` (Recessed Paper)      | `#242220` (Recessed Slate)      | Inputs, selects, secondary strips                         |
| Telemetry Stage          | `#171614` (Track Carbon)        | `#0D0C0B` (Deep Well)           | High-contrast focal stage for lap chart                   |
| Primary Ink              | `#171614` (15.9:1 on page)      | `#F3EFE6` (16.4:1 on page)      | Headings, active labels, values                           |
| Muted Ink                | `#59554E` (6.5:1 on page)       | `#A8A298` (7.4:1 on page)       | Metadata, hints, captions                                 |
| Deliberate Accent (Fill) | `#B83716` (5.84:1 w/ `#FFF`)    | `#F0643C` (5.92:1 w/ `#121110`) | Primary CTA (`Generate song`), active markers, playhead   |
| Deliberate Accent (Text) | `#A83012` (6.55:1 on surface)   | `#FF7852` (6.68:1 on surface)   | Accent text, active status, links                         |
| Control Border           | `#7A746B` (4.07:1 on page)      | `#78736B` (3.70:1 on surface)   | Interactive control boundaries (WCAG 1.4.11 >= 3:1)       |
| Structural Hairline      | `#DDD7CB`                       | `#2F2D29`                       | Quiet zone dividers (non-interactive)                     |
| Danger Ink / Surface     | `#8F1F16` on `#FCECE9` (7.71:1) | `#FF9B91` on `#2E1917` (8.16:1) | Error alerts paired with explicit icon and text           |
| Focus Indicator          | `#B83716` (5.14:1 on page)      | `#FF8663` (7.32:1 on surface)   | `2px` solid outline with `2px` offset on `:focus-visible` |

### Semantic Lap-Mode Coding (Telemetry Stage & Waveform Only)

Always paired with text labels (`Work`, `Warm-up`, `Recovery`, `Cool-down`) so status is never color-only:

- **Work:** `#E85A34` (5.12:1 on `#171614`)
- **Warm-up:** `#DFA036` (7.94:1 on `#171614`)
- **Recovery:** `#44B5AE` (7.29:1 on `#171614`)
- **Cool-down:** `#8C9AA8` (6.29:1 on `#171614`)
- **Unselected bar:** `#6B6760` (3.22:1 on `#171614`)

### Accent & Technique Discipline

- **One deliberate accent:** Tartan vermilion appears only on the primary render action (`Generate song`), active session selection bar, selected work efforts, active playhead, and `Download WAV`. Everything else stays warm neutral.
- **No gradients as page fill:** Flat matte surfaces throughout; no rainbow or blue-purple gradients, no glassmorphism blur stack, no ambient glows.
- **Elevation discipline (R-12):** Surfaces sit flat on hairline borders. Only the recessed telemetry hero and the rendered Master Deck carry subtle elevation cues (border contrast + crisp `1px` inset highlight) to mark primary focal hierarchy.

---

## Typography (R-06)

Self-hosted system stacks chosen to honor Stride's strict Content Security Policy (`default-src 'self'`, zero third-party requests) while establishing an unmistakable Swiss athletic timing-board voice:

- **Display & UI Sans (`--font-sans`):** `'Avenir Next', 'Helvetica Neue', ui-sans-serif, system-ui, sans-serif`
  - Reason: Geometric-humanist proportions with tight display tracking (`-0.035em` on `h1`, `-0.02em` on `h2`) echo athletic bib numbers and track scoreboards without falling into default AI font stacks or external CDN fonts.
- **Telemetry Readout Mono (`--font-mono`):** `ui-monospace, 'SFMono-Regular', 'Menlo', monospace`
  - Reason: Used strictly for tabular numeric telemetry (durations, paces, heart rate, cadence, BPM, lap indices, timestamps) with `font-variant-numeric: tabular-nums`. Never used for page headings.
- **Fluid Scale (`clamp()`):**
  - Run title (`h1`): `clamp(1.625rem, 3.2vw, 2.625rem)` (`26px` to `42px`), weight `750`, line-height `1.08`
  - Section headings (`h2`): `clamp(1.0625rem, 1.4vw, 1.25rem)` (`17px` to `20px`), weight `700`
  - Body text: `0.9375rem` (`15px`), line-height `1.5`
  - Telemetry micro-labels: `0.75rem` (`12px`), sentence-case or restrained `0.04em` uppercase only for concise 1-to-2 word timing columns

---

## Radii & Spacing Rhythm (R-05, R-11)

Intentional radius hierarchy instead of uniform pills:

- `--radius-xs: 3px` (chart bars, waveform peaks, track-lane markers)
- `--radius-sm: 6px` (buttons, selects, inputs, lap jump cues)
- `--radius-md: 10px` (disclosures, alert banners, session rows)
- `--radius-lg: 14px` (telemetry stage hero, master audio deck)

Spacing follows an 8px-anchored rhythm (`4, 8, 12, 16, 24, 32, 40px`) that varies between dense interactive toolstrips (`8px`), parameter grids (`14px`), and primary stage breaks (`24px` to `32px`).

---

## Layout & Responsive Architecture (R-03, R-05, C-3)

Stride is a focused single-screen audio studio. Every zone serves one concrete decision in the runner's workflow: **Pick session -> Select laps -> Shape sound -> Render & export**.

1. **Compact Studio Bar (`<header>`):**
   - Brand emblem + wordmark (`Stride`) + subtle active tagline on desktop (`Run-to-WAV studio`).
   - Right controls: Day/Night theme toggle button (with sun/moon icon and visible text label) and COROS/Strava connection button (local mode only).
   - Skip link (`Skip to studio`) for keyboard users.
2. **Three Responsive Breakpoint States (not two):**
   - **Desktop (`>= 980px`):** Two-column studio layout (`304px` Sessions & Tools rail separated by a `1px` vertical rule + fluid `1fr` Studio Stage).
   - **Tablet (`680px` to `979px`):** Single-column flow with a horizontal session rail, 2-column Workout Pacer grid, and 4-column Sound Console matrix so nothing stretches awkwardly or cramps.
   - **Mobile (`< 680px`):** Compact `56px` header, scrollable snap-aligned session strip, 2-column Sound Console matrix, single-column AI/Export controls, full-width primary CTA, and >= `44px` minimum touch targets with clear spacing between controls.
3. **Flattened Surface Hierarchy (Anti-Nested-Boxes):**
   - No card-inside-card-inside-card stacking. The workspace uses three distinct visual rhythms:
     - **Hero Telemetry Stage:** High-contrast dark carbon container holding title, metric switcher, mode legend, interactive bar chart, live lap hover/focus readout, and lap selection controls.
     - **Sound Console:** Unboxed hairline-separated studio console section on the crisp sheet surface (`#FCFBF8` / `#1B1A18`) with two intentional parameter groups (Character & Groove), inline `Auto-mix`, collapsible AI mix drawer, and sticky-feeling render footer.
     - **Master Playback & Reel Deck (`#player`):** Dedicated bordered studio deck with custom Play/Pause/Prev/Next transport controls, interactive high-DPI waveform canvas, native audio fallback, lap cue strip, WAV download, and Run Reel export bar.

---

## Motion & States (R-19, R-27, R-39)

- **MOTION 2 (Purposeful):**
  - Smooth `220ms cubic-bezier(0.22, 1, 0.36, 1)` bar height transitions when switching chart metrics (`Heart rate` / `Pace` / `Cadence` / `Power`).
  - Real-time canvas playhead sweep and active-bar outline synchronized to audio playback.
  - Tactile `120ms` hover/active press feedback on controls.
  - Zero endless idle pulses or decorative loops.
  - All transitions disabled under `@media (prefers-reduced-motion: reduce)`.
- **Complete States (R-27):**
  - **Empty state (`#emptyState`):** Shown when a connected provider returns zero runs, explaining the cause and offering one-click actions (`Load sample runs` or `Import workout`).
  - **Loading state (`#loadingState`):** Shown when fetching remote laps from COROS/Strava, explicitly naming what is loading.
  - **Error state (`#notice`):** Styled alert bar with visible icon and plain error copy; never color-only.
  - **Rendering state:** Progress readout (`#progress`) with clear active indicator while the Web Worker synthesizes audio.
