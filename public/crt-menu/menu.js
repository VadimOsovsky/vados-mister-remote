import { games, renderFrame } from './render.mjs'

const canvas = document.querySelector('canvas')
const ctx = canvas.getContext('2d')
const status = document.querySelector('[aria-live]')
let selected = 1
let details = false
let safeArea = false

function loadImage(url) {
  const img = new Image()
  img.addEventListener('load', render)
  img.src = url
  return img
}

for (const game of games) {
  game.boxArt = loadImage('https://images.launchbox-app.com/' + game.box)
  game.cover = loadImage('../cover-art/' + game.art)
  game.preview = loadImage('../cover-art/' + game.screen)
}

function render() {
  renderFrame(ctx, games, selected, details, safeArea)
}

function update(action) {
  if (action === 'back') details = false
  if (action === 'select') details = true
  if (!details && (action === 'prev' || action === 'next')) {
    selected = (selected + (action === 'prev' ? -1 : 1) + games.length) % games.length
  }
  status.textContent = games[selected].title + (details ? ', preview' : '')
  render()
}

const keys = { ArrowLeft: 'prev', ArrowRight: 'next', Enter: 'select', Escape: 'back' }
window.addEventListener('keydown', (event) => {
  if (!Object.hasOwn(keys, event.key)) return
  if (event.key === 'Enter' && event.target instanceof HTMLButtonElement) return
  event.preventDefault()
  update(keys[event.key])
})

for (const action of ['prev', 'next', 'select', 'back']) {
  document.getElementById(action).onclick = () => update(action)
}

function toggleSafeArea() {
  safeArea = !safeArea
  document.getElementById('safe').setAttribute('aria-pressed', String(safeArea))
  render()
}
document.getElementById('safe').onclick = toggleSafeArea
document.getElementById('full').onclick = async () => {
  try {
    await canvas.requestFullscreen()
    canvas.focus()
  } catch {
    status.textContent = 'Fullscreen unavailable in this browser'
  }
}

const held = new Map()
function pollGamepad() {
  const pad = Array.from(navigator.getGamepads?.() ?? []).find((gamepad) => gamepad?.mapping === 'standard')
  for (const [action, down] of [
    ['prev', pad?.buttons[14]?.pressed || pad?.axes[0] < -0.5],
    ['next', pad?.buttons[15]?.pressed || pad?.axes[0] > 0.5],
    ['select', pad?.buttons[0]?.pressed],
    ['back', pad?.buttons[1]?.pressed],
  ]) {
    if (down && !held.get(action)) update(action)
    held.set(action, Boolean(down))
  }
  requestAnimationFrame(pollGamepad)
}

render()
requestAnimationFrame(pollGamepad)
