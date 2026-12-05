import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { basename, extname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import { crc32, deflateSync, inflateSync } from 'node:zlib'
import { games } from '../../public/crt-menu/render.mjs'

const [browser, outputDirectory, assetDirectory, mode = '240p', source = 'canvas'] = process.argv.slice(2)
const modes = { '240p': [352, 240, 1], '480i': [720, 480, 2] }
if (!browser || !outputDirectory || !assetDirectory || !Object.hasOwn(modes, mode) || !['canvas', 'captures'].includes(source)) {
  throw new Error('Usage: node build-frames.mjs <Chromium executable> <output dir> <asset dir> [240p|480i] [canvas|captures]')
}
const [width, height, scale] = modes[mode]
const captured = source === 'captures'

const output = resolve(outputDirectory)
await mkdir(output, { recursive: true })
const scratch = await mkdtemp(join(output, 'capture-'))
const artDirectory = new URL('../../public/cover-art/', import.meta.url)
const renderer = new URL('../../public/crt-menu/render.mjs', import.meta.url)

async function imageUrl(path, framebufferCapture = false) {
  const mediaType = extname(typeof path === 'string' ? path : path.pathname) === '.jpg' ? 'jpeg' : 'png'
  const image = await readFile(path)
  return 'data:image/' + mediaType + ';base64,' + (framebufferCapture ? opaqueFramebufferPng(image) : image).toString('base64')
}

function opaqueFramebufferPng(png) {
  const header = png.subarray(0, 33)
  const width = header.readUInt32BE(16)
  const height = header.readUInt32BE(20)
  if (width !== 1280 || height !== 720 || header[24] !== 8 || header[28] !== 0) {
    throw new Error('Expected a non-interlaced 1280×720 NES Classic PNG capture')
  }
  if (header[25] === 2) return png
  if (header[25] !== 6) throw new Error('Expected an RGB or RGBA NES Classic capture')

  const data = []
  const chunks = [header]
  for (let offset = header.length; offset < png.length;) {
    const length = png.readUInt32BE(offset)
    const end = offset + length + 12
    if (png.toString('ascii', offset + 4, offset + 8) === 'IDAT') {
      if (data.length === 0) chunks.push(null)
      data.push(png.subarray(offset + 8, end - 4))
    } else {
      chunks.push(png.subarray(offset, end))
    }
    offset = end
  }
  const scanlines = inflateSync(Buffer.concat(data))
  const stride = 1 + width * 4
  if (scanlines.length !== stride * height) throw new Error('Incomplete NES Classic capture')

  // fbgrab stores an unused framebuffer byte as PNG alpha. The PNG filters
  // operate per channel, so we can replace only the alpha residuals before
  // Chromium decodes the image. All RGB bytes stay intact.
  for (let y = 0; y < height; y++) {
    const row = y * stride
    const filter = scanlines[row]
    const above = y > 0 ? 255 : 0
    const first = [0, 0, above, above >> 1, above][filter]
    const rest = [0, 255, above, (255 + above) >> 1, 255][filter]
    if (first === undefined) throw new Error('Invalid PNG scanline filter')
    scanlines[row + 4] = 255 - first
    for (let x = 1; x < width; x++) {
      scanlines[row + 4 + x * 4] = 255 - rest
    }
  }
  const payload = deflateSync(scanlines)
  const idat = Buffer.alloc(payload.length + 12)
  idat.writeUInt32BE(payload.length)
  idat.write('IDAT', 4)
  payload.copy(idat, 8)
  idat.writeUInt32BE(crc32(idat.subarray(4, -4)), idat.length - 4)
  return Buffer.concat(chunks.map((chunk) => chunk ?? idat))
}

try {
  const assets = await Promise.all(games.map(async (game, index) => {
    if (captured) return imageUrl(resolve(assetDirectory, 'nes-mini-carousel-' + index + '.png'), true)
    return {
      ...game,
      boxArt: await imageUrl(resolve(assetDirectory, game.box)),
      preview: await imageUrl(new URL(game.screen, artDirectory)),
    }
  }))
  const capture = join(scratch, 'capture.html')
  const profile = join(scratch, 'chrome')
  await writeFile(capture, `<!doctype html><meta charset="utf-8">
<canvas width="${320 * scale}" height="${240 * scale}"></canvas><pre id="result"></pre>
<script type="module" src="./capture.mjs"></script>`)
  await writeFile(join(scratch, 'capture.mjs'), `
  import { renderFrame } from ${JSON.stringify(renderer.href)}
  const assets = ${JSON.stringify(assets)}
  const captured = ${captured}
  const result = document.getElementById('result')
  async function loadImage(src) {
    const image = new Image()
    image.src = src
    await image.decode()
    return image
  }
  function filterInterlace(pixels, width, height) {
    const filtered = new Uint8ClampedArray(pixels.length)
    const stride = width * 4
    // Keep detail along each scanline while sharing thin horizontal edges
    // between the two fields. Repeat the edge rows at the raster boundary.
    for (let y = 0; y < height; y++) {
      const row = y * stride
      const above = Math.max(0, y - 1) * stride
      const below = Math.min(height - 1, y + 1) * stride
      for (let x = 0; x < stride; x++) {
        filtered[row + x] = (pixels[above + x] + 2 * pixels[row + x] + pixels[below + x] + 2) >> 2
      }
    }
    return filtered
  }
  try {
    const images = await Promise.all(assets.map(async (asset) => captured
      ? loadImage(asset)
      : { ...asset, boxArt: await loadImage(asset.boxArt), preview: await loadImage(asset.preview) }))
    const canvas = document.querySelector('canvas')
    const ctx = canvas.getContext('2d')
    ctx.scale(${scale}, ${scale})
    const raster = new OffscreenCanvas(${width}, ${height}).getContext('2d', { willReadFrequently: true })
    const frames = {}
    for (const [index, entry] of images.entries()) {
      for (const details of captured ? [false] : [false, true]) {
        if (captured) {
          // Fit the 16:9 capture inside the analog 4:3 picture.
          const pictureHeight = ${height} * 3 / 4
          raster.fillStyle = '#000'
          raster.fillRect(0, 0, ${width}, ${height})
          raster.imageSmoothingQuality = 'high'
          raster.drawImage(entry, 0, (${height} - pictureHeight) / 2, ${width}, pictureHeight)
        } else {
          renderFrame(ctx, images, index, details, true)
          raster.drawImage(canvas, 0, 0, ${width}, ${height})
        }
        const rgba = raster.getImageData(0, 0, ${width}, ${height}).data
        const pixels = ${mode === '480i'} ? filterInterlace(rgba, ${width}, ${height}) : rgba
        let bgrx = ''
        for (let i = 0; i < pixels.length; i += 4) {
          bgrx += String.fromCharCode(pixels[i + 2], pixels[i + 1], pixels[i], 0)
        }
        frames[(details ? 'preview-' : 'carousel-') + index + '.bgrx'] = btoa(bgrx)
      }
    }
    result.textContent = JSON.stringify(frames)
  } catch (error) {
    result.textContent = 'Capture error: ' + error.message
  }
  `)

  const chromium = spawn(browser, [
    '--headless', '--disable-gpu', '--no-first-run', '--allow-file-access-from-files',
    '--remote-debugging-port=0', '--user-data-dir=' + profile,
    pathToFileURL(capture).href,
  ], { stdio: 'ignore', windowsHide: true })
  let launchError
  chromium.on('error', (error) => { launchError = error })
  let socket
  let payload
  try {
    let target
    for (let attempt = 0; attempt < 100 && !target; attempt += 1) {
      if (launchError) throw launchError
      await delay(100)
      try {
        const [port] = (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')
        const tabs = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json()
        target = tabs.find((tab) => tab.url === pathToFileURL(capture).href)
      } catch {
        // Chromium has not opened its debugging endpoint yet.
      }
    }
    if (!target) throw new Error('Chromium did not open the capture page')
    socket = new WebSocket(target.webSocketDebuggerUrl)
    payload = await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Chromium capture timed out')), 15000)
      socket.addEventListener('error', () => { clearTimeout(timeout); reject(new Error('Chromium connection failed')) })
      socket.addEventListener('open', () => socket.send(JSON.stringify({
        id: 1,
        method: 'Runtime.evaluate',
        params: {
          expression: `new Promise(resolve => {
            const timer = setInterval(() => {
              const text = document.getElementById('result')?.textContent
              if (text) { clearInterval(timer); resolve(text) }
            }, 50)
          })`,
          awaitPromise: true,
          returnByValue: true,
        },
      })))
      socket.addEventListener('message', (event) => {
        const reply = JSON.parse(event.data)
        if (reply.id !== 1) return
        clearTimeout(timeout)
        resolve(reply.result?.result?.value)
      })
    })
  } finally {
    if (socket?.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({ id: 2, method: 'Browser.close' }))
      socket.close()
    } else {
      chromium.kill()
    }
  }
  if (!payload?.startsWith('{')) throw new Error(payload || 'Chromium did not finish rendering the frames')
  const frames = Object.entries(JSON.parse(payload))
  if (frames.length !== games.length * (captured ? 1 : 2)) throw new Error('Missing carousel or preview frames')
  if (captured && new Set(frames.map(([, encoded]) => encoded)).size !== frames.length) {
    throw new Error('NES Classic carousel captures must show distinct selections')
  }
  for (const [name, encoded] of frames) {
    const frame = Buffer.from(encoded, 'base64')
    if (frame.length !== width * height * 4) throw new Error('Invalid frame size for ' + name)
    if (!frame.some((byte) => byte !== 0)) throw new Error('Black frame for ' + name)
    await writeFile(join(output, basename(name)), frame)
  }
  console.log('Rendered %d CRT frames in %s', frames.length, output)
} finally {
  await rm(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
}
