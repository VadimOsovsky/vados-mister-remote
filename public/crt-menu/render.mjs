export const games = [
  { title: 'The Legend of Zelda', box: 'cf17144e-91bb-4727-953b-905aa894644c.png', art: 'zelda_art.webp', screen: 'zelda_screen.png', color: '#b28a38' },
  { title: 'Super Mario Bros.', box: 'e078d459-a166-47a2-9b5a-26a9fd7cd924.jpg', art: 'mario_art.webp', screen: 'mario_screen.png', color: '#a24733' },
  { title: 'Metroid', box: '2e885701-3972-483a-b06f-35952ab570fd.jpg', art: 'metroid_art.webp', screen: 'metroid_screen.png', color: '#575f8b' },
]

function rect(ctx, x, y, w, h, color) {
  ctx.fillStyle = color
  ctx.fillRect(x, y, w, h)
}

function label(ctx, value, x, y, size, color, align = 'left') {
  ctx.font = 'bold ' + size + 'px monospace'
  ctx.textAlign = align
  ctx.fillStyle = color
  ctx.fillText(value, x, y)
}

function picture(ctx, img, x, y, w, h) {
  if (!img.naturalWidth) return
  const factor = Math.min(w / img.naturalWidth, h / img.naturalHeight)
  const width = Math.round(img.naturalWidth * factor)
  const height = Math.round(img.naturalHeight * factor)
  ctx.save()
  ctx.beginPath()
  ctx.rect(x, y, w, h)
  ctx.clip()
  ctx.drawImage(img, x + Math.round((w - width) / 2), y + Math.round((h - height) / 2), width, height)
  ctx.restore()
}

export function renderFrame(ctx, games, selected, details, safeArea) {
  const game = games[selected]
  const ink = '#f2eee0'
  const gold = '#ffcc78'
  ctx.imageSmoothingEnabled = false
  rect(ctx, 0, 0, 320, 240, '#152728')
  rect(ctx, 0, 0, 320, 49, '#203b3d')
  rect(ctx, 20, 47, 280, 2, '#58716d')
  label(ctx, 'PLAYROOM', 20, 35, 18, ink)
  label(ctx, 'NES / ' + (selected + 1) + ' OF ' + games.length, 300, 34, 11, gold, 'right')

  if (details) {
    rect(ctx, 76, 57, 168, 112, '#0c1415')
    picture(ctx, game.preview, 76, 57, 168, 112)
  } else {
    for (const [offset, x, y, w, h] of [[-1, 38, 77, 60, 80], [1, 222, 77, 60, 80], [0, 111, 58, 98, 116]]) {
      const entry = games[(selected + offset + games.length) % games.length]
      rect(ctx, x - 2, y - 2, w + 4, h + 4, offset === 0 ? gold : '#58716d')
      rect(ctx, x, y, w, h, entry.color)
      picture(ctx, entry.boxArt.naturalWidth ? entry.boxArt : entry.cover, x, y, w, h)
      if (offset !== 0) rect(ctx, x, y, w, h, '#10272844')
    }
    label(ctx, '‹', 21, 124, 19, ink)
    label(ctx, '›', 289, 124, 19, ink)
  }

  label(ctx, game.title, 160, 195, 16, ink, 'center')
  rect(ctx, 20, 204, 280, 2, '#58716d')
  label(ctx, details ? 'B  Back' : '← →  Browse     A  Select', 160, 220, 12, gold, 'center')

  if (safeArea) {
    ctx.strokeStyle = '#86eab9'
    ctx.strokeRect(16.5, 12.5, 287, 215)
  }
}
