import { validate, mainEfforts, arrange } from './arrangement.js'
const $ = (id) => document.getElementById(id),
  el = (tag) => document.createElement(tag)
const samples = [
  {
    name: 'Hill repeats',
    date: 'Sample session',
    laps: [
      [1, 400, 134, 165, 140, 4],
      ...[0, 1, 2, 3, 4].flatMap((i) => [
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
const options = {
  genre: ['Style', 'Hip-hop / trap', 'Drum & bass', 'House', 'Synthwave', 'Ambient'],
  energy: ['Energy', 'Race day', 'Steady', 'Chill'],
  timing: ['Tempo', 'Adapt cadence', 'Match cadence', 'Follow heart rate', 'Fixed BPM'],
  voice: ['Vocals', 'Vocal chops', 'Instrumental'],
  length: ['Length', '2½ minutes', '1 minute', '3 minutes', '5 minutes'],
  bass: ['Bass', 'Heavy', 'Balanced', 'Light'],
}
for (const [k, [name, ...choices]] of Object.entries(options)) {
  const label = el('label'),
    select = el('select')
  label.textContent = name
  select.id = k
  choices.forEach((t, i) => select.add(new Option(t, i)))
  label.append(select)
  $('prefs').append(label)
}
let list = [],
  run,
  chosen,
  connected = false,
  version = 0,
  job,
  url
const fmt = (x) =>
  Math.floor(Math.round(x) / 60) + ':' + String(Math.round(x) % 60).padStart(2, '0')
const msg = (x) => ($('notice').textContent = x)
function invalidate() {
  job?.terminate()
  job = null
  $('progress').textContent = ''
  $('audio').pause()
  $('player').hidden = true
  if (url) {
    URL.revokeObjectURL(url)
    url = null
  }
}
function button(text, click) {
  const b = el('button')
  b.textContent = text
  b.onclick = click
  return b
}
async function api(path, method = 'GET') {
  const r = await fetch(path, { method })
  const v = await r.json()
  if (!r.ok) throw Error(v.error || 'Request failed')
  return v
}
function show(data, label) {
  version++
  invalidate()
  list = data
  run = null
  $('studio').hidden = true
  $('source').textContent = label
  $('runs').replaceChildren()
  list.forEach((r, i) => {
    const b = button(r.name, () => select(i)),
      small = el('small')
    small.textContent =
      r.date + ' · ' + (r.summary || r.laps.reduce((a, l) => a + l[0], 0).toFixed(2) + ' km')
    b.className = 'run'
    b.append(small)
    $('runs').append(b)
  })
  if (list.length) select(0)
  else msg('No runs in this period. Try a different end date.')
}
async function select(i) {
  const id = ++version
  invalidate()
  $('studio').hidden = true
  msg('')
  const r = list[i]
  Array.from($('runs').children).forEach((b, j) => b.setAttribute('aria-pressed', j === i))
  try {
    if (!r.laps) {
      msg('Loading recorded laps…')
      r.laps = validate(await api('/laps?index=' + r.index))
    }
    if (version !== id) return
    msg('')
    run = { ...r }
    $('trim').hidden = !(r.seconds > 0)
    $('trim').open = false
    $('span').textContent =
      'Elapsed minutes and seconds, including pauses. Full run ' + fmt(r.seconds || 0) + '.'
    $('from').value = '0:00'
    $('to').value = fmt(r.seconds || 0)
    $('date').textContent = r.date
    $('name').textContent = r.name
    $('studio').hidden = false
    $('main').disabled = !r.laps.some((a) => a[5] === 2)
    $('main').title = $('main').disabled ? 'No work laps tagged by COROS' : ''
    main()
  } catch (e) {
    if (version === id) msg(e.message)
  }
}
$('restore').onclick = () => select(list.findIndex((r) => r.index === run.index))
$('apply').onclick = async () => {
  const parse = (v) =>
    /^\d+:[0-5]\d$/.test(v) ? Number(v.split(':')[0]) * 60 + Number(v.split(':')[1]) : NaN
  const a = parse($('from').value),
    b = parse($('to').value)
  if (!(a >= 0 && b > a && b <= run.seconds))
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
    if (id === version) msg(e.message)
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
  run.laps.forEach(([km, sec, hr, spm, pow, mode], i) => {
    const kind = { 2: 'Work', 3: 'Recovery', 4: 'Warm-up', 5: 'Cool-down' }[mode] || 'Lap'
    const b = button('', () => {
        chosen[i] = !chosen[i]
        refresh()
      }),
      fill = el('span'),
      num = el('em')
    b.className = 'bar'
    fill.style.height = Math.min(81, Math.max(14, ((hr || 110) - 65) * 0.71)) + '%'
    num.textContent = i + 1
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
  const settings = Object.fromEntries(Object.keys(options).map((k) => [k, +$(k).value]))
  return arrange(run.laps, chosen, settings)
}
function refresh() {
  invalidate()
  const p = plan(),
    bp = p.parts.map((x) => x.tempo)
  chosen.forEach((v, i) => {
    $('chart').children[i].setAttribute('aria-pressed', v)
    $('details').children[i].firstChild.checked = v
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
  $('generate').disabled = !bp.length
}
$('prefs').onchange = () => {
  if (run) refresh()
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
$('generate').onclick = async () => {
  invalidate()
  const p = plan(),
    worker = (job = new Worker('/music.js', { type: 'module' }))
  $('generate').disabled = true
  const fail = (e) => {
    if (worker !== job) return
    invalidate()
    $('progress').textContent = e.message || 'Could not render. Try a shorter song.'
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
    $('download').download = 'Stride ' + run.name.replace(/[^a-zA-Z0-9 -]/g, '') + '.wav'
    $('track').textContent = run.name + ' · ' + options.genre[p.genre + 1]
    $('jump').replaceChildren()
    p.parts.forEach((x) =>
      $('jump').append(
        button('Lap ' + (x.i + 1) + ' · ' + x.tempo, () => {
          $('audio').currentTime = x.start
          $('audio').play()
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
  try {
    $('progress').textContent = 'Preparing instruments…'
    const voices = p.voice
      ? []
      : await Promise.all(
          ['go', 'run', 'hey', 'push', 'move', 'fast'].map(async (n) => {
            const v = new DataView(await (await fetch('/' + n + '.wav')).arrayBuffer())
            let i = 12
            while (v.getUint32(i) !== 0x64617461) i += 8 + v.getUint32(i + 4, true)
            return new Int16Array(v.buffer, i + 8, v.getUint32(i + 4, true) / 2)
          }),
        )
    if (job === worker) worker.postMessage({ p, voices })
  } catch (e) {
    fail(e)
  }
}
$('upload').onclick = () => $('file').click()
$('file').onchange = async (e) => {
  try {
    const file = e.target.files[0]
    if (!file) return
    if (file.size > 5000000) throw Error('File too large.')
    const d = JSON.parse(await file.text())
    if (!Array.isArray(d) || !d.length || d.length > 200)
      throw Error('Expected a Stride JSON array.')
    show(
      d.map((r) => ({ name: String(r.name), date: String(r.date), laps: validate(r.laps) })),
      'Imported · local only',
    )
  } catch (e) {
    msg(e.message)
  } finally {
    e.target.value = ''
  }
}
async function sync() {
  const id = ++version
  msg('Loading COROS runs…')
  $('sync').disabled = true
  try {
    const d = await api('/runs?end=' + $('end').value)
    if (id === version) show(d, 'COROS · 30-day window')
  } catch (e) {
    if (version === id) msg(e.message)
  } finally {
    $('sync').disabled = false
  }
}
$('sync').onclick = sync
$('account').onclick = async () => {
  $('account').disabled = true
  try {
    if (connected) {
      await api('/logout', 'POST')
      location.replace('/')
    } else {
      location.assign((await api('/connect', 'POST')).url)
    }
  } catch (e) {
    msg(e.message)
    $('account').disabled = false
  }
}
const today = new Date()
$('end').value = new Date(+today - today.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
show(samples, 'Sample runs')
api('/status')
  .then((v) => {
    if (v.connected) {
      connected = true
      $('account').textContent = 'Disconnect COROS'
      $('range').hidden = false
      sync()
    }
  })
  .catch((e) => msg(e.message))
if (location.search) {
  msg('COROS sign-in was cancelled or incomplete. Please try again.')
  history.replaceState({}, '', '/')
}
