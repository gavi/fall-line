import { Race } from './race.js'
import { setupTilt } from './tilt.js'
import { upcoming, vehicle, stopping, lane } from './traffic.js'
import { Fall } from './fall.js'
import { Wheels } from './audio.js'
import {
  Mesh,
  add,
  shift,
  up,
  norm,
  forward,
  side,
  sin,
  min,
  max,
  clamp,
  mix,
  smooth,
  exp,
  PI,
} from './mesh.js'
import { renderer } from './renderer.js'
import { road, length, gates } from './road.js'
import { section, buildSection, chunkSize, hills } from './world.js'
import { Ride, baseline } from './ride.js'
import { rider, boardFrame } from './rider.js'
const $ = (id) => document.getElementById(id)
let p = new Ride(),
  setup = { ...baseline },
  mode = 'ready',
  cam = 0,
  clock = 0
let gfx,
  chunks = new Map(),
  horizon,
  person
let race, rivalMesh, soloSetup
let fall = null,
  initialView,
  carMesh,
  carAtImpact
let focus = 0,
  camHeading = 0,
  camCurve = 0
function camera() {
  let r = road(p.s),
    ready = mode === 'ready',
    narrow = clamp((1.35 - innerWidth / innerHeight) * 1.1)
  if (cam !== 0) ready = false
  const easing = 1 - Math.exp(-focus * 3.4)
  const intro = cam === 0 ? 1 - easing : 0
  const angle = r.t + (ready ? 0.43 * p.heading : camHeading)
  let D = mix(
    cam === 1 ? 2.88 : cam === 2 ? 0 : 3.2 + p.v * 0.03 + narrow * 0.61 - 0.22 * p.tuck,
    3.78 + narrow * 0.85,
    intro,
  )
  let H = mix(
    cam === 1
      ? 0.57
      : cam === 2
        ? 1.32 - 0.48 * p.tuck - 0.52 * p.slide
        : 1.42 - 0.47 * p.tuck - 0.38 * p.slide,
    1.24,
    intro,
  )
  let sideOffset = mix(
    cam === 1 ? 0.44 : cam === 2 ? 0 : -0.28 - 0.42 * p.lean,
    -0.88 + 0.145 * sin(clock * 0.28),
    intro,
  )
  let eye = shift(shift(shift(r.at(p.x, H), forward(angle), -D), up, D * r.grade), side(angle), sideOffset)
  let yaw = angle - Math.atan2(sideOffset, max(D, 0.1)) * 0.85 + mix(camCurve * 2.8, r.k * 1.2, intro)
  let pitch =
    Math.atan(r.grade) +
    mix(cam === 1 ? -0.148 : cam === 2 ? 0.023 : 0.012 - 0.074 * p.tuck - 0.054 * p.slide, -0.017, intro)
  let look = norm(shift(forward(yaw), up, -Math.tan(pitch)))
  let fov =
    mix((cam === 1 ? 61 : cam === 2 ? 65 : 54) + p.v * 0.56 + 4.8 * p.tuck * smooth(p.v / 12), 52, intro) +
    narrow * 8
  return {
    eye,
    look,
    up: shift(up, side(yaw), p.lean * mix(-0.121, -0.043, intro)),
    speed: mode === 'running' ? p.v : 4,
    time: clock,
    fov: (fov * PI) / 180,
  }
}
let nextSection
let riderBuffer, carBuffer, rivalBuffer
function render() {
  let i = Math.floor(p.s / chunkSize),
    world = [],
    near = []
  const last = min(i + (gfx.mobile ? 4 : 9), 57)
  for (let [j, o] of chunks)
    if (j < i - 1 || j > last + (gfx.mobile ? 1 : 0)) {
      gfx.free(o)
      chunks.delete(j)
    }
  for (let j = i - 1; j <= last; j++) {
    if (!chunks.has(j)) chunks.set(j, gfx.upload(section(j, gfx.mobile)))
    let o = chunks.get(j)
    world.push(o)
    if (j <= i + 1) near.push(o)
  }
  // Upload one extra chunk before it comes into range. Do a few metres
  // per frame to avoid a CPU spike every time a new bend appears.
  if (gfx.mobile && !fall && last < 57 && !chunks.has(last + 1)) {
    if (nextSection?.index !== last + 1) {
      nextSection = { index: last + 1, source: buildSection(last + 1, true) }
    }
    const step = nextSection.source.next()
    if (step.done) {
      chunks.set(nextSection.index, gfx.upload(step.value))
      nextSection = null
    }
  }
  const tease = Math.exp(-focus * 6)
  const preview =
    tease > 0.01
      ? {
          ...p,
          slip: mix(p.slip, -0.76, tease),
          slide: mix(p.slide, 0.96, tease),
          lean: mix(p.lean, -0.48, tease),
          hand: -1,
        }
      : p
  const posed = fall ? fall.mesh(clock, riderBuffer) : rider(preview, clock, riderBuffer),
    board = boardFrame(preview)
  person = gfx.upload(posed, person)
  near.push(person)
  if (cam !== 2 || fall) world.unshift(person)
  const rival = race?.opponent
  if (rival && !fall && Math.abs(rival.s - p.s) < 92 && rival.s - p.s > -4) {
    // Hide an overlapping rival in the chase camera instead of blocking the player.
    const apart = Math.abs(rival.x - p.x) > 0.62 || rival.s > p.s + 1.15
    if (apart || (cam === 2 && rival.s > p.s + 0.7)) {
      const other = rider(rival, clock, rivalBuffer)
      for (let i = 0; i < other.n; i += 12)
        if (other.data[i + 9] === 12) {
          other.data[i + 6] = 1
          other.data[i + 7] *= 0.43
          other.data[i + 8] *= 0.12
        }
      rivalMesh = gfx.upload(other, rivalMesh)
      world.push(rivalMesh)
      near.push(rivalMesh)
    }
  }
  const car = fall ? carAtImpact : upcoming(p.s, p.time)
  const carS = car.s - (fall?.traffic ? stopping(fall.time) : fall ? 12 * fall.time : 0)
  if (setup.traffic && carS - p.s < 245 && carS > p.s - 35 && carS < 2815) {
    carMesh = gfx.upload(vehicle(carS, car.id, carBuffer), carMesh)
    world.push(carMesh)
    if (carS < p.s + 65) near.push(carMesh)
  }
  world.push(horizon)
  tracks(world)
  const lens = fall ? fall.camera(initialView, clock) : camera()
  if (fall) lens.subject = [...fall.center, 1]
  lens.board = fall ? [1e4, 1e4, 1, 0] : [board.origin[0], board.origin[2], board.F[0], board.F[2]]
  const palm = posed.contact
  lens.palm = palm ? [palm[0], palm[2], preview.slide, 0] : [0, 0, 0, 0]
  if (fall?.splash) lens.palm = [fall.j.hip[0], fall.j.hip[2], 0, fall.splash]
  if (setup.traffic && Math.abs(carS - p.s) < 36) {
    const b = road(carS),
      loc = b.at(lane)
    lens.car = [loc[0], loc[2], b.F[0], b.F[2]]
  }
  gfx.draw(lens, world, near)
}
const sound = new Wheels(),
  keys = new Set(),
  touches = new Map()
let mph = false,
  playingBefore = false,
  overlay = '',
  previous = 0,
  acc = 0,
  toastTimer = 0
let mapIndex = -1,
  best = 0
const getSave = (key) => {
  try {
    return localStorage.getItem('fallline1.' + key)
  } catch {}
}
const save = (key, value) => {
  try {
    localStorage.setItem('fallline1.' + key, value)
  } catch {}
}
const displaySpeed = (v) => v * (mph ? 2.23694 : 3.6)
const speed = (v) => Math.round(displaySpeed(v))
const unit = () => (mph ? 'mph' : 'km/h')
function time(seconds) {
  let cs = Math.floor(seconds * 100)
  return [Math.floor(cs / 6000), Math.floor(cs / 100) % 60, cs % 100]
    .map((x) => String(x).padStart(2, '0'))
    .join(':')
    .replace(/:(\d\d)$/, '.$1')
}
function message(text) {
  $('toast').textContent = text
  $('toast').classList.add('show')
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => $('toast').classList.remove('show'), 1500)
}
function routeMap() {
  // A rolling view of the next 316 m, with increased lateral scale.
  const n = gfx.mobile ? Math.floor(p.s / 3) * 3 : Math.floor(p.s)
  if (n === mapIndex) return
  mapIndex = n
  const from = max(0, min(length - 340, n - 24)),
    to = from + 340
  const P = (s) => road(s).p
  let ref = P(from),
    end = P(to),
    dx = (end[0] - ref[0]) / (end[2] - ref[2])
  const map = (s) => {
    const pos = P(s)
    return [
      78 + 1.39 * (pos[0] - ref[0] - (pos[2] - ref[2]) * dx),
      145 + ((pos[2] - ref[2]) * 122) / (ref[2] - end[2]),
    ]
  }
  let warning = '',
    past = '',
    path = ''
  for (let i = from; i <= to; i += 2) {
    path += (i === from ? 'M' : 'L') + map(i).join(',')
    if (i > p.s && Math.abs(road(i).k) > 0.026) warning += 'M' + map(i - 2).join(',') + 'L' + map(i).join(',')
    if (i <= p.s) past = path
  }
  for (let id of ['outline', 'path']) $(id).setAttribute('d', path)
  $('warnings').setAttribute('d', warning)
  $('done').setAttribute('d', past)
  let a = map(p.s),
    b = map(p.s + 1)
  $('marker').setAttribute(
    'transform',
    'translate(' + a + ') rotate(' + (Math.atan2(b[0] - a[0], a[1] - b[1]) * 180) / PI + ')',
  )
  $('flag').style.visibility = to >= length ? 'visible' : 'hidden'
  $('flag').setAttribute('transform', 'translate(' + map(to) + ')')
  $('routeMap').style.maskImage = to >= length ? 'none' : 'linear-gradient(0deg,#000 60%,transparent 92%)'
}
function turnCue() {
  // Advisory entry speed from a lateral load budget, leaving some grip
  // for steering correction. The bends are fitted to the same road data.
  const next = gates.find((b) => b.apex > p.s + 2)
  const limit = next ? Math.sqrt((0.91 * 9.81 * setup.grip) / next.k) : Infinity
  const near = next && next.apex - p.s < p.v * 2.9
  const ahead = upcoming(p.s, p.time).s - p.s
  const danger = setup.traffic && ahead > 0 && ahead < (12 + p.v) * 2.47 && p.x < 0.24
  const show = mode === 'running' && (danger || (near && p.v > limit * 0.95))
  const cue = $('corner')
  cue.hidden = !show
  if (show) {
    cue.querySelector('strong').textContent = danger ? 'Oncoming car' : 'Tight bend'
    if (danger) {
      $('turnsign').style.transform = 'none'
      $('limit').textContent = 'Keep right'
      return
    }
    $('turnsign').style.transform = 'scaleX(' + next.d + ')'
    $('limit').textContent = 'Slide to ' + speed(limit) + ' ' + unit()
    cue.classList.toggle('hot', p.v > limit)
  }
}
function updateText(id, text) {
  const el = $(id)
  if (el.textContent !== text) el.textContent = text
}
function hud() {
  // Keep tenths on the live gauge so small changes on rolling grades are visible.
  const [whole, decimal] = displaySpeed(p.v)
    .toFixed(mode === 'ready' ? 0 : 1)
    .split('.')
  updateText('speed', whole)
  updateText('tenths', decimal ? '.' + decimal : '')
  updateText('unit', unit())
  updateText('slope', (road(p.s).grade * 100).toFixed(1) + '%')
  $('time').textContent = time(p.time)
  updateText('dist', (p.s / 1000).toFixed(2))
  updateText(
    'stance',
    p.edge > 0.2
      ? 'On the shoulder'
      : p.slide > 0.32
        ? 'Slide  ' + Math.round(p.skid) + ' m'
        : p.brake > 0.3
          ? 'Braking'
          : p.tuck > 0.5
            ? 'Tuck'
            : p.load > 0.94
              ? 'Grip limit'
              : '',
  )
  routeMap()
  turnCue()
}
function stanceKeys() {
  document
    .querySelectorAll('kbd')
    .forEach((el, i) =>
      el.classList.toggle('held', keys.has(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'][i])),
    )
  document
    .querySelectorAll('[data-key]')
    .forEach((el) => el.classList.toggle('held', keys.has(el.dataset.key)))
}
function release() {
  keys.clear()
  touches.clear()
  stanceKeys()
}
function setMode(value) {
  mode = value
  document.body.dataset.mode = value
  if (value !== 'running') release()
  else gfx.resolution.reset()
  sound.update(p, value === 'running')
  hud()
}
function launch(reset = false, home = false) {
  if (!gfx) return
  if ($('panel').open) $('panel').close()
  overlay = ''
  if (reset) {
    fall = null
    document.body.classList.remove('wreck')
    p = new Ride()
    focus = 0
    camHeading = 0.43 * p.heading
    camCurve = road(0).k
    traces.length = 0
    release()
  }
  if (home) cam = 0
  else {
    sound.start()
    soundButton()
  }
  setMode(home ? 'ready' : 'running')
  acc = 0
  lastPointer = previous = performance.now()
  $('toast').classList.remove('show')
}
function modal(kind) {
  if ($('panel').open) return
  dirty = true
  overlay = kind
  playingBefore = mode === 'running'
  if (playingBefore) setMode('paused')
  $('tuning').hidden = kind !== 'settings'
  $('summary').hidden = kind === 'settings'
  $('close').hidden = kind === 'finish'
  if (kind !== 'settings') {
    let finish = kind === 'finish'
    $('summaryTitle').textContent = finish ? 'Finish line' : 'Ride paused'
    $('record').textContent = finish
      ? best && best <= p.time
        ? 'Personal best  ·  ' + time(best)
        : 'New personal best'
      : 'Pacific Ridge   /   ' + (p.s / 1000).toFixed(2) + ' km'
    if (finish && (!best || p.time < best)) {
      best = p.time
      save(setup.traffic ? 'cleanBest' : 'soloBest', best)
    }
    let rows = [
      ['Ride time', time(p.time)],
      ['Top speed', speed(p.peak) + ' ' + unit()],
      ['Longest slide', Math.round(p.longest) + ' m'],
      ['Traffic', setup.traffic ? 'On' : 'Off'],
    ]
    $('summary').querySelector('.stats').innerHTML = rows
      .map(([label, n]) => '<div class="stat">' + label + '<b>' + n + '</b></div>')
      .join('')
    $('resume').textContent = finish ? 'Ride again' : 'Resume'
    $('restart').hidden = finish
  }
  $('panel').showModal()
}
function closeModal() {
  if (overlay === 'finish') {
    launch(true, true)
    return
  }
  $('panel').close()
  overlay = ''
  if (playingBefore) launch()
}
function soundButton() {
  const button = $('sound')
  button.querySelector('use').setAttribute('href', sound.enabled ? '#soundOn' : '#soundOff')
  button.ariaLabel = sound.enabled ? 'Mute sound' : 'Enable sound'
  button.title = button.ariaLabel + ' (M)'
}
let tilt
function setupUI() {
  tilt = setupTilt($)
  sound.enabled = getSave('audio') !== 'off'
  soundButton()
  function traffic(value) {
    setup.traffic = value
    best = +getSave(value ? 'cleanBest' : 'soloBest') || 0
    $('busy').classList.toggle('selected', value)
    $('empty').classList.toggle('selected', !value)
    $('busy').setAttribute('aria-pressed', String(value))
    $('empty').setAttribute('aria-pressed', String(!value))
    save('traffic', value ? 'on' : 'off')
  }
  traffic(getSave('traffic') !== 'off')
  $('busy').onclick = () => traffic(true)
  $('empty').onclick = () => traffic(false)
  const fields = [
    ['assist', 'Steering assist', 'Helps follow the bend and recover your line.', 0, 1],
    ['grip', 'Wheel grip', 'Higher grip allows harder turns and sharper slides.', 0.55, 1.25],
    ['drag', 'Air resistance', 'Higher drag lowers your top speed. Tuck to reduce it.', 0.5, 1.5],
  ]
  const display = (key, n) => (key === 'assist' ? Math.round(n * 100) + '%' : n.toFixed(2) + '×')
  for (let [key, name, desc, lo, hi] of fields) {
    let v = getSave(key)
    if (v != null && isFinite(+v)) setup[key] = clamp(+v, lo, hi)
    let label = document.createElement('label')
    label.innerHTML =
      '<output>' +
      display(key, setup[key]) +
      '</output>' +
      name +
      '<small>' +
      desc +
      '</small><input type="range" min="' +
      lo +
      '" max="' +
      hi +
      '" step="0.01" value="' +
      setup[key] +
      '" aria-label="' +
      name +
      '">'
    $('parameters').appendChild(label)
    let range = label.querySelector('input')
    range.oninput = () => {
      setup[key] = +range.value
      save(key, range.value)
      label.querySelector('output').textContent = display(key, setup[key])
    }
  }
  function units(value) {
    mph = value
    save('units', unit())
    $('km').classList.toggle('selected', !mph)
    $('mi').classList.toggle('selected', mph)
    hud()
  }
  units(getSave('units') !== 'km/h')
  $('mi').onclick = () => units(true)
  $('km').onclick = () => units(false)
  $('reset').onclick = () => {
    tilt.stop()
    fields.forEach(([key], i) => {
      let a = $('parameters').querySelectorAll('input')[i]
      a.value = baseline[key]
      a.oninput()
    })
    units(true)
    traffic(true)
  }
  race = new Race($, {
    audio: () => sound.start(),
    grid: (ride) => {
      if (!soloSetup) soloSetup = setup
      setup = { ...baseline }
      launch(true, true)
      p = ride
      focus = 1
      camHeading = 0.43 * p.heading
      camCurve = road(p.s).k
      document.body.classList.add('racing')
      setMode('grid')
    },
    go: (at) => {
      launch()
      previous = at
    },
    stop: () => {
      if (!fall) setMode('paused')
    },
    state: () => p,
    home: () => {
      if (soloSetup) setup = soloSetup
      soloSetup = null
      document.body.classList.remove('racing')
      if (rivalMesh) {
        gfx.free(rivalMesh)
        rivalMesh = null
      }
      launch(true, true)
      dirty = true
    },
  })
  $('retry').onclick = () => launch(true)
  $('exit').onclick = () => launch(true, true)
  $('start').onclick = () => launch()
  $('settings').onclick = () => modal('settings')
  $('pause').onclick = () => modal('pause')
  $('panel').oncancel = (e) => {
    e.preventDefault()
    closeModal()
  }
  $('apply').onclick = $('close').onclick = closeModal
  $('home').onclick = () => launch(true, true)
  $('restart').onclick = () => launch(true)
  $('resume').onclick = () => launch(overlay === 'finish')
  $('sound').onclick = () => {
    sound.switch()
    soundButton()
    save('audio', sound.enabled ? 'on' : 'off')
    message(sound.enabled ? 'Sound on' : 'Sound off')
  }
  $('camera').onclick = () => {
    cam = (cam + 1) % 3
    message(['Chase camera', 'Low camera', 'Rider view'][cam])
  }
  $('full').hidden = !document.fullscreenEnabled
  $('full').onclick = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    } catch {
      message('Fullscreen unavailable')
    }
  }
  document.onfullscreenchange = () => {
    $('full')
      .querySelector('use')
      .setAttribute('href', document.fullscreenElement ? '#collapse' : '#expand')
    $('full').ariaLabel = document.fullscreenElement ? 'Exit fullscreen' : 'Fullscreen'
  }
  const controls = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space']
  const key = (e) =>
    ({ KeyA: 'ArrowLeft', KeyD: 'ArrowRight', KeyW: 'ArrowUp', KeyS: 'ArrowDown' })[e.code] || e.code
  window.addEventListener('keydown', (e) => {
    if (e.altKey || e.metaKey || e.ctrlKey) return
    let k = key(e)
    if (race.active) {
      if (race.panel.open) return
      if (k === 'Escape') {
        race.leave()
        return
      }
      if (!race.riding) return
      if (k === 'KeyR' || k === 'KeyP' || k === 'Enter') return
    }
    if (fall && k === 'KeyM' && !e.repeat) {
      $('sound').click()
      return
    }
    if (fall) {
      if (!e.repeat && (k === 'KeyR' || k === 'Space' || k === 'Enter')) {
        e.preventDefault()
        launch(true)
      } else if (k === 'Escape') launch(true, true)
      return
    }
    if (overlay) {
      if (k === 'KeyP' && overlay === 'pause') closeModal()
      return
    }
    if (controls.includes(k)) e.preventDefault()
    if (e.repeat) return
    if (
      k === 'Enter' &&
      document.activeElement instanceof HTMLButtonElement &&
      document.activeElement.matches(':focus-visible')
    )
      return
    if (k === 'KeyM') $('sound').click()
    if (k === 'KeyC') $('camera').click()
    if (k === 'KeyF') $('full').click()
    if ((k === 'Escape' || k === 'KeyP') && mode === 'running') modal('pause')
    if (k === 'KeyR') launch(true)
    if (mode === 'ready' && [...controls, 'Enter'].includes(k)) {
      launch()
      if (k === 'Space') return
    }
    if (controls.includes(k)) {
      keys.add(k)
      stanceKeys()
    }
  })
  window.addEventListener('keyup', (e) => {
    keys.delete(key(e))
    stanceKeys()
  })
  document.querySelectorAll('[data-key]').forEach((b) => {
    b.onpointerdown = (e) => {
      e.preventDefault()
      b.setPointerCapture(e.pointerId)
      touches.set(e.pointerId, b.dataset.key)
      keys.add(b.dataset.key)
      stanceKeys()
    }
    b.onlostpointercapture = (e) => {
      touches.delete(e.pointerId)
      if (!Array.from(touches.values()).includes(b.dataset.key)) keys.delete(b.dataset.key)
      stanceKeys()
    }
  })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && mode === 'running' && !race.active) modal('pause')
    if (document.hidden && fall) sound.update(p, false)
  })
  window.addEventListener('blur', () => {
    release()
    if (mode === 'running' && !race.active) modal('pause')
  })
}
const traces = []
const tracksBuffer = new Mesh()
let trackMesh
function recordTracks() {
  if (!p.skid || (traces.length && p.s - traces.at(-1).s < 0.24)) return
  let { map } = boardFrame(p)
  traces.push({
    s: p.s,
    edges: [-1, 1].map((d) => [-1, 1].map((j) => map([d * 0.14 + j * 0.028, 0.014, 0.388]))),
  })
  if (traces.length > 180) traces.shift()
}
function tracks(world) {
  if (!traces.length || traces.at(-1).s < p.s - 15) return
  const m = tracksBuffer
  m.reset()
  for (let i = 1; i < traces.length; i++) {
    let a = traces[i - 1],
      b = traces[i]
    if (b.s - a.s > 0.75 || b.s < p.s - 15) continue
    for (let j = 0; j < 2; j++) m.quad(...a.edges[j], b.edges[j][1], b.edges[j][0], 0x454450)
  }
  if (m.n) {
    trackMesh = gfx.upload(m, trackMesh)
    world.push(trackMesh)
  }
}
let lastPointer = 0
window.addEventListener('pointermove', () => {
  lastPointer = performance.now()
  document.body.classList.remove('clear')
})
let lastDraw = 0
let dirty = true
window.addEventListener('resize', () => {
  dirty = true
})
function tick(now) {
  if ((mode === 'ready' || race.panel.open) && !dirty && now - previous < 32) {
    requestAnimationFrame(tick)
    return
  }
  race.frame(now)
  const dt = clamp((now - previous) * 0.001, 0, race.phase === 'running' ? 2 : 0.1)
  previous = now
  const analog = tilt.read(now)
  if ((overlay === 'settings' || race.panel.open) && tilt.state === 'on')
    $('tiltDot').style.left = 50 + analog * 47 + '%'
  if (mode === 'running') {
    document.body.classList.toggle('clear', now - lastPointer > 2500)
    acc += dt
    let input = {
      steer:
        keys.has('ArrowRight') || keys.has('ArrowLeft')
          ? +keys.has('ArrowRight') - keys.has('ArrowLeft')
          : analog,
      brake: keys.has('ArrowDown'),
      tuck: keys.has('ArrowUp'),
      slide: keys.has('Space'),
    }
    while (acc >= 1 / 120) {
      p.step(1 / 120, input, setup)
      acc -= 1 / 120
      if (p.crash) {
        initialView = camera()
        carAtImpact = upcoming(p.s, p.time)
        fall = new Fall(p, clock)
        setMode('crash')
        $('reason').textContent = {
          cliff: 'Over the edge',
          rail: 'Guardrail impact',
          bank: 'Hit the bank',
          traffic: 'Collision',
        }[p.crash]
        $('result').textContent = ''
        sound.impact(p.v)
        race.update(p, now, 'crash')
        acc = 0
        break
      }
      recordTracks()
      if (p.s >= length) {
        if (race.active) race.update(p, now, 'finish')
        else {
          setMode('finish')
          modal('finish')
        }
        break
      }
    }
    race.update(p, now)
    hud()
    p.approach = setup.traffic ? upcoming(p.s, p.time).s - p.s : Infinity
    sound.update(p, mode === 'running')
  }
  if (fall && !fall.done && !document.hidden) {
    acc += dt * (fall.time < 0.55 ? 0.64 : 1)
    let strongest = 0
    while (acc >= 1 / 120 && !fall.done) {
      fall.step(1 / 120)
      strongest = max(strongest, fall.hit)
      acc -= 1 / 120
    }
    if (strongest > 3.6 && !fall.splash) sound.impact(strongest)
    sound.update(p, false, fall)
    if (fall.time > 0.38) document.body.classList.add('wreck')
    $('result').textContent =
      speed(fall.speed) +
      ' ' +
      unit() +
      (fall.cliff ? ' at edge' : ' at impact') +
      (fall.cliff || fall.down > 5
        ? '  ·  ' + Math.round(fall.down) + ' m drop'
        : '  ·  ' + Math.round(p.s) + ' m ridden')
    if (fall.done) dirty = true
  }
  if (mode === 'ready') {
    camHeading = 0.43 * p.heading
    camCurve = road(0).k
  }
  if (mode === 'running') {
    focus += dt
    camHeading = mix(camHeading, 0.43 * p.heading, 1 - exp(-dt * 6))
    camCurve = mix(camCurve, road(p.s).k, 1 - exp(-dt * 7))
  }
  if (!overlay) clock += dt
  if (!document.hidden && !gfx.busy && ((!overlay && !race.panel.open && !fall?.done) || dirty)) {
    if (mode === 'running' && !document.hidden) gfx.resolution.sample((now - lastDraw) * 0.001)
    lastDraw = now
    render()
    dirty = false
  }
  requestAnimationFrame(tick)
}
async function boot() {
  gfx = await renderer($('screen'))
  riderBuffer = new Mesh(gfx.mobile)
  rivalBuffer = new Mesh(gfx.mobile)
  carBuffer = new Mesh(gfx.mobile)
  horizon = gfx.upload(hills(gfx.mobile))
  $('engine').textContent = gfx.name
  setupUI()
  document.body.classList.add('loaded')
  previous = performance.now()
  requestAnimationFrame(tick)
}
boot().catch((e) => {
  console.error(e)
  $('failure').hidden = false
})
