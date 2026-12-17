import { validate, mainEfforts, arrange } from './arrangement.js'
import { options, type Settings, type Run, type Lap } from './model.js'
import { importRuns } from './imports.js'
import { suggest } from './ai.js'
import { z } from 'zod'
type Elements = {
  audio: HTMLAudioElement
  download: HTMLAnchorElement
  trim: HTMLDetailsElement
} & Record<'file' | 'end' | 'from' | 'to' | 'endpoint' | 'key' | 'model', HTMLInputElement> &
  Record<
    'strava' | 'account' | 'generate' | 'apply' | 'main' | 'sync' | 'compose',
    HTMLButtonElement
  > &
  Record<keyof Settings, HTMLSelectElement>
function $<K extends string>(id: K): K extends keyof Elements ? Elements[K] : HTMLElement
function $(id: string) {
  const element = document.getElementById(id)
  if (!element) throw Error('Missing element ' + id)
  return element
}
const el = <K extends keyof HTMLElementTagNameMap>(tag: K) => document.createElement(tag)
const message = (e: unknown) => (e instanceof Error ? e.message : 'Could not read this file.')
const samples: Run[] = [
  {
    name: 'Hill repeats',
    date: 'Sample session',
    laps: [
      [1, 400, 134, 165, 140, 4],
      ...[0, 1, 2, 3, 4].flatMap((i): Lap[] => [
        [0.6, 180 - i * 4, 155 + i * 4, 173 + i * 3, 210 + i * 7, 2],
        [0.14, 75, 142 + i * 3, 125, 96, 3],
      ]),
      [1, 440, 139, 160, 131, 5],
    ],
  },
  {
    name: 'Tempo run',
    date: 'Sample session',
    laps: [
      [1, 410, 121, 169, 120, 4],
      [2, 620, 160, 178, 181, 2],
      [2, 592, 171, 185, 205, 2],
      [1, 480, 144, 152, 127, 5],
    ],
  },
]
for (const [k, [name, ...choices]] of Object.entries(options)) {
  const label = el('label'),
    select = el('select')
  label.textContent = name
  select.id = k
  choices.forEach((t, i) => select.add(new Option(t, String(i))))
  label.append(select)
  $('prefs').append(label)
}
let list: Run[] = [],
  run: Run & { laps: Lap[] },
  chosen: boolean[],
  connected = false,
  stravaEnabled = false,
  version = 0,
  job: Worker | null,
  url: string | null
const fmt = (x: number) =>
  Math.floor(Math.round(x) / 60) + ':' + String(Math.round(x) % 60).padStart(2, '0')
const msg = (x: string) => ($('notice').textContent = x)
let request: AbortController | undefined
let approved = false
function resetMix() {
  request?.abort()
  request = undefined
  approved = false
  $('compose').disabled = false
  $('mixStatus').textContent = ''
  $('generate').disabled = true
}
function invalidate() {
  job?.terminate()
  job = null
  $('progress').textContent = ''
  $('audio').pause()
  $('audio').removeAttribute('src')
  $('audio').load()
  $('download').removeAttribute('href')
  $('player').hidden = true
  if (url) {
    URL.revokeObjectURL(url)
    url = null
  }
}
function button(text: string, click: () => void) {
  const b = el('button')
  b.textContent = text
  b.onclick = click
  return b
}
async function api(path: string, method = 'GET'): Promise<unknown> {
  const r = await fetch(path, { method })
  if (r.status === 401) {
    connected = false
    $('account').textContent = 'Connect COROS'
    $('range').hidden = true
    $('stravaPanel').hidden = !stravaEnabled
    throw Error('Session expired. Connect again.')
  }
  const v = await r.json()
  if (!r.ok) throw Error(v.error || 'Request failed')
  return v
}
function show(data: Run[], label: string) {
  version++
  invalidate()
  list = data
  resetMix()
  $('studio').hidden = true
  $('source').textContent = label
  $('runs').replaceChildren()
  list.forEach((r, i) => {
    const b = button(r.name, () => select(i)),
      small = el('small')
    small.textContent =
      r.date +
      ' · ' +
      (r.summary ||
        r.laps
          ?.reduce((a, l) => a + l[0], 0)
          .toFixed(2)
          ?.concat(' km') ||
        'Distance unavailable')
    b.className = 'run'
    b.append(small)
    $('runs').append(b)
  })
  if (list.length) select(0)
  else msg('No runs in this period. Try a different end date.')
}
async function select(i: number) {
  const id = ++version
  resetMix()
  invalidate()
  $('studio').hidden = true
  msg('')
  const r = list[i]
  Array.from($('runs').children).forEach((b, j) => b.setAttribute('aria-pressed', String(j === i)))
  try {
    if (!r.laps) {
      msg('Loading recorded laps…')
      const result = await api('/laps?index=' + encodeURIComponent(r.index ?? ''))
      if (r.source === 'strava') {
        const detail = z.object({ device: z.string(), laps: z.unknown() }).parse(result)
        r.laps = validate(detail.laps)
        r.device = detail.device
      } else r.laps = validate(result)
    }
    if (version !== id) return
    msg('')
    run = { ...r, laps: r.laps }
    $('trim').hidden = !((r.seconds ?? 0) > 0)
    $('trim').open = false
    $('span').textContent =
      'Elapsed minutes and seconds, including pauses. Full run ' + fmt(r.seconds || 0) + '.'
    $('from').value = '0:00'
    $('to').value = fmt(r.seconds || 0)
    $('date').textContent = r.date
    $('origin').hidden = r.source !== 'strava'
    $('origin').textContent =
      r.source === 'strava'
        ? 'Strava' + (r.device ? ' · ' + r.device : '') + ' · AI receives no run data'
        : ''
    $('name').textContent = r.name
    $('studio').hidden = false
    $('main').disabled = !r.laps.some((a) => a[5] === 2)
    $('main').title = $('main').disabled ? 'No work laps tagged' : ''
    main()
  } catch (e) {
    if (version === id) msg(message(e))
  }
}
$('restore').onclick = () => select(list.findIndex((r) => r.index === run.index))
$('apply').onclick = async () => {
  const parse = (v: string) =>
    /^\d+:[0-5]\d$/.test(v) ? Number(v.split(':')[0]) * 60 + Number(v.split(':')[1]) : NaN
  const a = parse($('from').value),
    b = parse($('to').value)
  if (!(a >= 0 && b > a && b <= (run.seconds ?? 0)))
    return msg('Enter a valid range in minutes and seconds, such as 2:00 to 5:30.')
  const id = version
  $('apply').disabled = true
  msg('Reading COROS interval…')
  try {
    const l = validate(await api('/window?index=' + run.index + '&from=' + a + '&to=' + b))
    if (id !== version) return
    run.laps = l
    chosen = l.map(() => true)
    $('main').disabled = true
    $('date').textContent = run.date + ' · ' + fmt(a) + ' – ' + fmt(b)
    msg('')
    draw()
  } catch (e) {
    if (id === version) msg(message(e))
  } finally {
    $('apply').disabled = false
  }
}
function main() {
  chosen = mainEfforts(run.laps)
  draw()
}
function draw() {
  $('chart').replaceChildren()
  $('details').replaceChildren()
  run.laps.forEach(([km, sec, hr, spm, , mode], i) => {
    const kind = { 2: 'Work', 3: 'Recovery', 4: 'Warm-up', 5: 'Cool-down' }[mode] || 'Lap'
    const b = button('', () => {
        chosen[i] = !chosen[i]
        refresh()
      }),
      fill = el('span'),
      num = el('em')
    b.className = 'bar'
    fill.style.height = Math.min(81, Math.max(14, ((hr || 110) - 65) * 0.71)) + '%'
    num.textContent = String(i + 1)
    b.append(fill, num)
    b.title =
      i +
      1 +
      ' · ' +
      kind +
      ' · ' +
      km.toFixed(2) +
      ' km · ' +
      fmt(sec) +
      ' · ' +
      (hr || '—') +
      ' bpm'
    b.setAttribute('aria-label', b.title)
    $('chart').append(b)
    const label = el('label'),
      c = el('input'),
      sm = el('small')
    label.className = 'lap'
    c.type = 'checkbox'
    c.onchange = () => {
      chosen[i] = c.checked
      refresh()
    }
    sm.textContent =
      km.toFixed(2) + ' km · ' + fmt(sec) + ' · ' + (hr || '—') + ' bpm · ' + (spm || '—') + ' spm'
    label.append(c, i + 1 + '  ' + kind, sm)
    $('details').append(label)
  })
  refresh()
}
function plan() {
  const settings = Object.fromEntries(
    (Object.keys(options) as (keyof Settings)[]).map((k) => [k, +$(k).value]),
  ) as Settings
  return arrange(run.laps, chosen, settings)
}
function refresh(reset = true) {
  if (reset) resetMix()
  invalidate()
  const p = plan(),
    bp = p.parts.map((x) => x.tempo)
  chosen.forEach((v, i) => {
    $('chart').children[i].setAttribute('aria-pressed', String(v))
    ;($('details').children[i].firstChild as HTMLInputElement).checked = v
  })
  $('count').textContent = bp.length + ' of ' + chosen.length + ' laps selected'
  $('total').textContent =
    p.parts.reduce((n, x) => n + x.km, 0).toFixed(2) + ' km  ·  ' + fmt(p.sum) + ' selected'
  $('estimate').textContent = bp.length
    ? fmt(p.duration) +
      ' song · ' +
      [...new Set([Math.min(...bp), Math.max(...bp)])].join('–') +
      ' BPM'
    : 'Choose at least one lap'
  $('info').textContent = p.parts.some((x) => !x.hr || !x.spm || !x.power)
    ? 'Missing metrics use style defaults.'
    : 'Each selected lap becomes a section.'
  $('generate').disabled = !approved || !bp.length || p.tooLong
  $('compose').disabled = !bp.length || p.tooLong
  if (p.tooLong) $('info').textContent = 'Over five minutes. Select fewer laps or a faster tempo.'
}
$('prefs').onchange = () => {
  if (run) refresh(!!request)
}
$('main').onclick = main
$('all').onclick = () => {
  chosen.fill(true)
  refresh()
}
$('none').onclick = () => {
  chosen.fill(false)
  refresh()
}
$('compose').onclick = async () => {
  resetMix()
  invalidate()
  const p = plan()
  if (!p.parts.length || p.tooLong) return
  if (!$('endpoint').value || !$('endpoint').checkValidity() || !$('model').value.trim()) {
    $('mixStatus').textContent = 'Enter your API base URL and model name.'
    return
  }
  const controller = (request = new AbortController())
  $('compose').disabled = true
  $('mixStatus').textContent = 'Asking your model…'
  try {
    const pending = suggest(
      $('endpoint').value,
      $('key').value,
      $('model').value,
      run.source === 'strava' ? null : p,
      controller.signal,
    )
    $('key').value = ''
    const mix = await pending
    if (request !== controller) return
    for (const key of ['genre', 'energy', 'bass'] as const) $(key).value = String(mix[key])
    approved = true
    refresh(false)
    $('mixStatus').textContent = 'Mix ready. Adjust your sound or generate the song.'
  } catch (e) {
    if (request === controller)
      $('mixStatus').textContent =
        e instanceof TypeError
          ? 'Cannot reach this endpoint. Check the URL and browser access (CORS).'
          : message(e)
  } finally {
    if (request === controller) {
      request = undefined
      $('compose').disabled = plan().tooLong
    }
  }
}
$('generate').onclick = () => {
  if (!approved || job) return
  invalidate()
  const p = plan(),
    worker = (job = new Worker('./music.js', { type: 'module' }))
  $('generate').disabled = true
  const fail = (e: unknown) => {
    if (worker !== job) return
    invalidate()
    $('progress').textContent =
      e instanceof Error ? e.message : 'Could not render. Try a shorter song.'
    $('generate').disabled = false
  }
  worker.onerror = fail
  worker.onmessage = ({ data }) => {
    if (worker !== job) return
    if (typeof data === 'string') {
      $('progress').textContent = data
      return
    }
    url = URL.createObjectURL(new Blob([data], { type: 'audio/wav' }))
    $('audio').src = url
    $('download').href = url
    $('download').download = 'Stride.wav'
    $('track').textContent = run.name + ' · ' + options.genre[p.genre + 1]
    $('jump').replaceChildren()
    p.parts.forEach((x) =>
      $('jump').append(
        button('Lap ' + (x.i + 1) + ' · ' + x.tempo, () => {
          $('audio').currentTime = x.start
          void $('audio')
            .play()
            .catch((error: unknown) => {
              if (!(error instanceof DOMException && error.name === 'AbortError'))
                msg('Playback failed. Use the audio controls to retry.')
            })
        }),
      ),
    )
    $('player').hidden = false
    $('generate').disabled = false
    $('progress').textContent = 'Ready. Jump to a lap below or download the full song.'
    worker.terminate()
    job = null
    $('player').scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }
  $('progress').textContent = 'Preparing instruments…'
  worker.postMessage(p)
}
$('upload').onclick = () => $('file').click()
$('file').onchange = async () => {
  const id = ++version
  try {
    const file = $('file').files?.[0]
    if (!file) return
    msg('Reading workout…')
    const data = await importRuns(file)
    if (id === version) show(data, 'Imported · local only')
  } catch (e) {
    if (id === version) msg(message(e))
  } finally {
    $('file').value = ''
  }
}
const runList = z.array(
  z.object({
    name: z.string(),
    date: z.string(),
    index: z.string(),
    seconds: z.number().nullable(),
    summary: z.string().optional(),
    source: z.literal('strava').optional(),
  }),
)
async function sync() {
  const id = ++version
  msg('Loading runs…')
  $('sync').disabled = true
  try {
    const d = runList.parse(await api('/runs?end=' + $('end').value))
    if (id === version)
      show(d, (d[0]?.source === 'strava' ? 'Strava' : 'Connected runs') + ' · 30-day window')
  } catch (e) {
    if (version === id) msg(message(e))
  } finally {
    $('sync').disabled = false
  }
}
$('sync').onclick = sync
$('account').onclick = () => accountAction('/connect')
$('strava').onclick = () => accountAction('/strava/connect')
async function accountAction(path: string) {
  $('strava').disabled = true
  $('account').disabled = true
  try {
    if (connected) {
      await api('/logout', 'POST')
      location.replace('/')
    } else {
      location.assign(
        z.object({ url: z.url({ protocol: /^https$/ }) }).parse(await api(path, 'POST')).url,
      )
    }
  } catch (e) {
    msg(message(e))
    $('strava').disabled = false
    $('account').disabled = false
  }
}
const today = new Date()
$('end').value = new Date(+today - today.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
show(samples, 'Sample runs')
if (document.documentElement.hasAttribute('data-local')) {
  $('account').hidden = false
  api('/status')
    .then((v) => {
      const status = z
        .object({
          connected: z.boolean(),
          stravaEnabled: z.boolean().optional(),
          stravaConnected: z.boolean().optional(),
        })
        .parse(v)
      stravaEnabled = !!status.stravaEnabled
      $('stravaPanel').hidden = !stravaEnabled || status.connected
      if (status.connected) {
        connected = true
        $('account').textContent = status.stravaConnected ? 'Disconnect Strava' : 'Disconnect COROS'
        $('range').hidden = false
        sync()
      }
    })
    .catch((e) => msg(message(e)))
  if (location.search) {
    msg('Sign-in was cancelled or incomplete. Please try again.')
    history.replaceState({}, '', '/')
  }
}
