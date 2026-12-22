import { test, expect } from '@playwright/test'
import { FitEncoder, FitBaseType } from 'fit-file-parser/encoder'
import { readFile } from 'node:fs/promises'

test('COROS missing distance and expired session', async ({ page }) => {
  await page.route('**/status', (route) => route.fulfill({ json: { connected: true } }))
  await page.route('**/runs?**', (route) =>
    route.fulfill({
      json: [{ name: 'Home', date: '2026-01-01', index: 'a', seconds: 600, summary: '' }],
    }),
  )
  await page.route('**/laps?**', (route) => route.fulfill({ json: [[1, 300, 145, 175, 150, 2]] }))
  await page.goto('/')
  await expect(page.locator('#name')).toHaveText('Home')
  await expect(page.locator('#studio')).toBeVisible()
  await expect(page.locator('#runs')).toContainText('Distance unavailable')
  await page.route('**/runs?**', (route) => route.fulfill({ status: 401, json: {} }))
  await page.click('#sync')
  await expect(page.locator('#account')).toHaveText('Connect COROS')
  await expect(page.locator('#range')).toBeHidden()
})

test('instant render without AI, auto-mix, waveform scrubber, optional AI mix and download', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('https://ai.example/**', async (route) => {
    const req = route.request()
    expect(req.url()).toBe('https://ai.example/v1/chat/completions')
    expect(req.headers().authorization).toBe('Bearer temporary')
    const prompt = req.postDataJSON().messages[0].content
    expect(JSON.parse(prompt.split(' Run: ')[1])).toEqual({
      sections: 5,
      minutes: 14,
      secondsPerKm: 287,
    })
    await route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      json: {
        choices: [
          {
            message: {
              content: JSON.stringify({
                genre: 'House',
                energy: 'Steady',
                bass: 'Light',
                mood: 'Euphoric',
                key: 'A minor',
                note: 'Crisp four-on-the-floor lift.',
              }),
            },
          },
        ],
      },
    })
  })

  await page.goto('/')
  // Instant generation works immediately without AI setup
  await expect(page.locator('#generate')).toBeEnabled()
  await page.click('#autoMix')
  await expect(page.locator('#mixStatus')).toContainText('Auto-mix')

  // Switch chart metrics
  await page.click('#metricTabs button:has-text("Pace")')
  await expect(page.locator('#chart')).toHaveAttribute('aria-label', 'Laps by pace')

  // Optional AI Creative Director mix
  await page.click('#aiPanel summary')
  await page.fill('#endpoint', 'https://ai.example/v1')
  await page.fill('#model', 'test-model')
  await page.fill('#aiKey', 'temporary')
  await page.click('#compose')
  await expect(page.locator('#aiKey')).toHaveValue('')
  await expect(page.locator('#genre')).toHaveValue('2')
  await expect(page.locator('#mood')).toHaveValue('1')
  await expect(page.locator('#key')).toHaveValue('1')
  await expect(page.locator('#mixStatus')).toContainText('Crisp four-on-the-floor lift.')

  await page.selectOption('#length', '1')
  for (const voice of ['0', '1']) {
    await page.selectOption('#voice', voice)
    await page.click('#generate')
    await expect(page.locator('#player')).toBeVisible({ timeout: 30000 })
    await expect(page.locator('#waveform')).toBeVisible()
    await expect(page.locator('#nowPlaying')).toContainText('Lap')
    const [download] = await Promise.all([page.waitForEvent('download'), page.click('#download')])
    expect(download.suggestedFilename()).toBe('hill-repeats-house.wav')
    const data = await readFile(await download.path())
    expect(data.toString('ascii', 0, 4)).toBe('RIFF')
    expect(data.length).toBeGreaterThan(7_000_000)
    await page.click('#jump button:nth-child(2)')
    await page.selectOption('#bass', '1')
  }
  await page.click('#none')
  await expect(page.locator('#generate')).toBeDisabled()
  expect(errors).toEqual([])
})

test('workout pacer builder creates a cadence-locked interval session', async ({ page }) => {
  await page.goto('/')
  await page.click('#builderPanel summary')
  await page.fill('#buildName', 'Threshold 3x2')
  await page.fill('#buildReps', '3')
  await page.fill('#buildWork', '2:00')
  await page.fill('#buildCadence', '184')
  await page.click('#buildWorkout')
  await expect(page.locator('#name')).toHaveText('Threshold 3x2')
  await expect(page.locator('#timing')).toHaveValue('1')
  await expect(page.locator('#count')).toContainText('7 of 7 laps selected')
  await expect(page.locator('#generate')).toBeEnabled()
})

const fit = new FitEncoder()
  .writeMessage(
    19,
    [
      [2, FitEncoder.toFitTimestamp(new Date('2026-01-01'))],
      [8, 300000],
      [9, 100000],
    ].map(([number, value]) => ({ number, value, size: 4, baseType: FitBaseType.Uint32 })),
  )
  .close()
const files = {
  fit: Buffer.from(fit),
  tcx: Buffer.from(
    '<TrainingCenterDatabase><Activities><Activity Sport="Running"><Id>2026-01-01T00:00:00Z</Id><Lap><TotalTimeSeconds>300</TotalTimeSeconds><DistanceMeters>1000</DistanceMeters></Lap></Activity></Activities></TrainingCenterDatabase>',
  ),
  gpx: Buffer.from(
    '<gpx><trk><trkseg><trkpt lat="0" lon="0"><time>2026-01-01T00:00:00Z</time></trkpt><trkpt lat="0" lon="0.009"><time>2026-01-01T00:05:00Z</time></trkpt></trkseg></trk></gpx>',
  ),
  xml: Buffer.from(
    '<HealthData><Workout workoutActivityType="HKWorkoutActivityTypeRunning" duration="5" durationUnit="min" startDate="2026-01-01 00:00:00 +0000"><WorkoutStatistics type="HKQuantityTypeIdentifierDistanceWalkingRunning" sum="1" unit="km"/></Workout></HealthData>',
  ),
  json: Buffer.from(
    JSON.stringify([{ name: 'Test', date: '2026-01-01', laps: [[1, 300, null, null, null, 0]] }]),
  ),
}
for (const [ext, buffer] of Object.entries(files))
  test('browser import ' + ext, async ({ page }) => {
    await page.goto('/')
    await page.setInputFiles('#file', {
      name: 'export.' + ext,
      mimeType: 'application/octet-stream',
      buffer,
    })
    await expect(page.locator('#total')).toContainText('1.00 km · 5:00')
    await expect(page.locator('#date')).toHaveText('2026-01-01')
  })

test('public build under a subpath runs without a local COROS session', async ({ page }) => {
  const paths: string[] = []
  await page.route('**/*', async (route) => {
    const path = new URL(route.request().url()).pathname
    paths.push(path)
    if (!/^\/stride\/[\w.-]*$/.test(path)) return route.abort()
    return route.fulfill({ path: 'dist/web/' + (path.slice(8) || 'index.html') })
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/stride/')
  await expect(page.locator('#name')).toHaveText('Hill repeats')
  await expect(page.locator('#account')).toBeHidden()
  expect(paths).not.toContain('/status')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

test('oversized plans are blocked before a model request', async ({ page }) => {
  await page.goto('/')
  await page.setInputFiles('#file', {
    name: 'large.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify([
        { name: 'Long', date: '2026-01-01', laps: Array(600).fill([1, 300, 120, 40, 100, 0]) },
      ]),
    ),
  })
  await expect(page.locator('#info')).toContainText('Select fewer laps')
  await expect(page.locator('#compose')).toBeDisabled()
  await expect(page.locator('#generate')).toBeDisabled()
})

test('Strava API activities stay out of AI requests', async ({ page }) => {
  await page.route('**/status', (r) =>
    r.fulfill({ json: { connected: true, stravaEnabled: true, stravaConnected: true } }),
  )
  await page.route('**/runs?**', (r) =>
    r.fulfill({
      json: [
        {
          source: 'strava',
          name: 'Private route',
          date: '2026-01-01',
          index: 'test',
          seconds: null,
        },
      ],
    }),
  )
  await page.route('**/laps?**', (r) =>
    r.fulfill({ json: { device: 'Garmin Example', laps: [[1, 314, 166, 172, 189, 0]] } }),
  )
  let prompt = ''
  await page.route('https://ai.example/**', (r) => {
    prompt = r.request().postDataJSON().messages[0].content
    return r.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      json: {
        choices: [
          {
            message: {
              content: JSON.stringify({ genre: 'House', energy: 'Steady', bass: 'Light' }),
            },
          },
        ],
      },
    })
  })
  await page.goto('/')
  await expect(page.locator('#account')).toHaveText('Disconnect Strava')
  await expect(page.locator('#origin')).toContainText('Garmin Example')
  await page.click('#aiPanel summary')
  await page.fill('#endpoint', 'https://ai.example/v1')
  await page.fill('#model', 'fixture')
  await page.click('#compose')
  await expect(page.locator('#generate')).toBeEnabled()
  expect(prompt).toContain('running soundtrack')
  expect(prompt).not.toMatch(/Private|314|166|172|189|sections|minutes|secondsPerKm|Garmin/)
})

test('Tier 1 studio features: km/mi toggle, manual lap tagging, Remix variation, AI vibe, and Run Reel controls', async ({
  page,
}) => {
  let capturedPrompt = ''
  await page.route('https://ai.example/**', async (route) => {
    capturedPrompt = route.request().postDataJSON().messages[0].content
    await route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      json: {
        choices: [
          {
            message: {
              content: JSON.stringify({
                genre: 'Synthwave',
                energy: 'Steady',
                bass: 'Balanced',
                mood: 'Dark',
                key: 'D minor',
                note: 'Midnight analog pulse.',
              }),
            },
          },
        ],
      },
    })
  })

  await page.goto('/')

  // Toggle km -> mi and verify telemetry, pacer label, and persistence across reload
  await expect(page.locator('#unitToggle')).toHaveText('km')
  await page.click('#unitToggle')
  await expect(page.locator('#unitToggle')).toHaveText('mi')
  await expect(page.locator('#total')).toContainText(' mi · ')
  await expect(page.locator('#buildPaceLabel')).toHaveText('Work pace (/mi)')
  await page.reload()
  await expect(page.locator('#unitToggle')).toHaveText('mi')
  await page.click('#unitToggle')
  await expect(page.locator('#unitToggle')).toHaveText('km')

  // Manual lap mode tagging updates chart data-mode
  await page.click('#segments summary')
  const firstModeSelect = page.locator('#details .lap-mode-select').first()
  await firstModeSelect.selectOption('3') // Recovery
  await expect(page.locator('#chart .bar').first()).toHaveAttribute('data-mode', '3')

  // Remix queues deterministic variation
  await page.click('#remixBtn')
  await expect(page.locator('#remixBtn')).toHaveText('Remix #2')
  await expect(page.locator('#mixStatus')).toContainText('Variation #2')

  // AI vibe direction is sent without breaking run summary JSON
  await page.click('#aiPanel summary')
  await page.fill('#endpoint', 'https://ai.example/v1')
  await page.fill('#model', 'vibe-model')
  await page.fill('#aiVibe', 'rainy midnight tempo')
  await page.click('#compose')
  await expect(page.locator('#mixStatus')).toContainText('Midnight analog pulse.')
  expect(capturedPrompt).toContain('Direction: "rainy midnight tempo".')

  // Render and verify new Run Reel highlight focus and style selectors
  await page.selectOption('#length', '1')
  await page.click('#generate')
  await expect(page.locator('#player')).toBeVisible({ timeout: 30000 })
  await expect(page.locator('#reelAnchor')).toHaveValue('peak')
  await expect(page.locator('#reelTheme')).toHaveValue('dark')
  await page.selectOption('#reelAnchor', 'playhead')
  await page.selectOption('#reelTheme', 'light')
})

test('TCX intensity tags and single-segment GPX extensions auto-split cleanly', async ({
  page,
}) => {
  await page.goto('/')

  // TCX with Active + Resting laps enables Main efforts
  const tcxBuffer = Buffer.from(
    '<TrainingCenterDatabase><Activities><Activity Sport="Running"><Id>2026-06-02T00:00:00Z</Id><Lap><TotalTimeSeconds>240</TotalTimeSeconds><DistanceMeters>1000</DistanceMeters><Intensity>Active</Intensity></Lap><Lap><TotalTimeSeconds>90</TotalTimeSeconds><DistanceMeters>250</DistanceMeters><Intensity>Resting</Intensity></Lap></Activity></Activities></TrainingCenterDatabase>',
  )
  await page.setInputFiles('#file', {
    name: 'intervals.tcx',
    mimeType: 'application/xml',
    buffer: tcxBuffer,
  })
  await expect(page.locator('#main')).toBeEnabled()
  await expect(page.locator('#count')).toContainText('1 of 2 laps selected')

  // Single-segment 2.5 km GPX with TrackPointExtension HR/cadence splits into 3 laps
  const gpxBuffer = Buffer.from(
    `<gpx xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1"><trk><name>City Tempo</name><time>2026-06-03T06:00:00Z</time><trkseg>
      <trkpt lat="0" lon="0"><time>2026-06-03T06:00:00Z</time><extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>152</gpxtpx:hr><gpxtpx:cad>88</gpxtpx:cad></gpxtpx:TrackPointExtension></extensions></trkpt>
      <trkpt lat="0" lon="0.005"><time>2026-06-03T06:02:30Z</time><extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>160</gpxtpx:hr><gpxtpx:cad>90</gpxtpx:cad></gpxtpx:TrackPointExtension></extensions></trkpt>
      <trkpt lat="0" lon="0.010"><time>2026-06-03T06:05:00Z</time><extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>166</gpxtpx:hr><gpxtpx:cad>91</gpxtpx:cad></gpxtpx:TrackPointExtension></extensions></trkpt>
      <trkpt lat="0" lon="0.015"><time>2026-06-03T06:07:30Z</time><extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>172</gpxtpx:hr><gpxtpx:cad>92</gpxtpx:cad></gpxtpx:TrackPointExtension></extensions></trkpt>
      <trkpt lat="0" lon="0.020"><time>2026-06-03T06:10:00Z</time><extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>176</gpxtpx:hr><gpxtpx:cad>93</gpxtpx:cad></gpxtpx:TrackPointExtension></extensions></trkpt>
      <trkpt lat="0" lon="0.023"><time>2026-06-03T06:11:30Z</time><extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>178</gpxtpx:hr><gpxtpx:cad>94</gpxtpx:cad></gpxtpx:TrackPointExtension></extensions></trkpt>
    </trkseg></trk></gpx>`,
  )
  await page.setInputFiles('#file', {
    name: 'tempo.gpx',
    mimeType: 'application/gpx+xml',
    buffer: gpxBuffer,
  })
  await expect(page.locator('#name')).toHaveText('City Tempo')
  await expect(page.locator('#count')).toContainText('3 of 3 laps selected')
  await expect(page.locator('#chart')).toHaveAttribute('aria-label', 'Laps by heart rate')
})
