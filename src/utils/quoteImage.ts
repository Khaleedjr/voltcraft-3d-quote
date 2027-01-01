import { CONTACT_EMAIL, CONTACT_PHONE, WEBSITE } from './contact'

export interface QuoteSheet {
  item: string
  total: string
  /** What the total pays for. */
  totalNote: string
  rows: Array<{ label: string; value: string }>
  /** Every file with its own price, when there are several. */
  files: Array<{ name: string; note: string; price: string; pictures: HTMLCanvasElement[] }>
  /** Every build plate, when there is one file. */
  pictures: HTMLCanvasElement[]
}

const VALID_DAYS = 7

// The page is as wide and, at least, as high as a sheet of A4.
const WIDTH = 1080
const HEIGHT = 1528
const EDGE = 72
const INSIDE = WIDTH - 2 * EDGE
const MIDDLE = 600 // where the picture starts
const MOST_PIXELS = 14_000_000 // more than this and an iPhone draws nothing

const GOLD = '#ffbd59'
const ON_GOLD = '#423014'
const INK = '#191816'
const WHITE = '#ffffff'
const SHEET = '#f1f1ef'
const MUTED = '#52504c'
const ON_INK = '#c1beb8'

const display = (size: number, weight = 900) => `${weight} ${size}px "Big Shoulders Display", Impact, "Arial Narrow", sans-serif`
const text = (size: number, weight = 400) => `${weight} ${size}px "Familjen Grotesk", system-ui, sans-serif`

const DATE = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })

/** Lines that fit the width. File names have no spaces, so they also break after _ - and . */
const wrap = (c: CanvasRenderingContext2D, words: string, width: number, mostLines: number): string[] => {
  const lines: string[] = []
  let rest = words.trim()
  while (rest) {
    let end = rest.length
    while (end > 1 && c.measureText(rest.slice(0, end).trimEnd()).width > width) end -= 1
    if (end < rest.length) {
      const nice = Math.max(...[' ', '_', '-', '.'].map((mark) => rest.lastIndexOf(mark, end - 1))) + 1
      if (nice > end / 2) end = nice
    }
    if (lines.length === mostLines - 1 && end < rest.length) {
      while (end > 1 && c.measureText(`${rest.slice(0, end).trimEnd()}...`).width > width) end -= 1
      return [...lines, `${rest.slice(0, end).trimEnd()}...`]
    }
    lines.push(rest.slice(0, end).trimEnd())
    rest = rest.slice(end).trimStart()
  }
  return lines
}

const loadImage = (url: string): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = reject
    image.src = url
  })

/** The logo in one dark colour, as it is on every gold part of the site. */
const loadLogo = async (): Promise<HTMLCanvasElement> => {
  const image = await loadImage('/media/logo-light.png')
  const canvas = document.createElement('canvas')
  canvas.width = image.naturalWidth
  canvas.height = image.naturalHeight
  const c = canvas.getContext('2d')!
  c.drawImage(image, 0, 0)
  c.globalCompositeOperation = 'source-in'
  c.fillStyle = INK
  c.fillRect(0, 0, canvas.width, canvas.height)
  return canvas
}

/** Puts pictures side by side and below each other, as large as the space allows. */
const arrange = (c: CanvasRenderingContext2D, pictures: HTMLCanvasElement[], x: number, y: number, width: number, height: number) => {
  const gap = pictures.length > 1 ? Math.min(width, height) * 0.06 : 0
  const inColumns = (columns: number) => {
    const rows = Math.ceil(pictures.length / columns)
    const cell = { width: (width - gap * (columns - 1)) / columns, height: (height - gap * (rows - 1)) / rows }
    const scales = pictures.map((picture) => Math.min(cell.width / picture.width, cell.height / picture.height))
    const covered = pictures.reduce((sum, picture, index) => sum + picture.width * picture.height * scales[index] ** 2, 0)
    return { columns, rows, cell, scales, covered }
  }
  const { columns, rows, cell, scales } = pictures
    .map((_, index) => inColumns(index + 1))
    .reduce((best, next) => (next.covered > best.covered ? next : best))

  pictures.forEach((picture, index) => {
    const row = Math.floor(index / columns)
    const inRow = row === rows - 1 ? pictures.length - row * columns : columns
    const rowStart = x + (width - inRow * cell.width - (inRow - 1) * gap) / 2
    const [wide, high] = [picture.width * scales[index], picture.height * scales[index]]
    c.drawImage(
      picture,
      rowStart + (index % columns) * (cell.width + gap) + (cell.width - wide) / 2,
      y + row * (cell.height + gap) + (cell.height - high) / 2,
      wide,
      high
    )
  })
}

/** Draws the page and gives the height it needs. */
const draw = (c: CanvasRenderingContext2D, sheet: QuoteSheet, logo: HTMLCanvasElement | null, height: number): number => {
  const write = (words: string, x: number, y: number, font: string, colour: string, align: CanvasTextAlign = 'left') => {
    c.font = font
    c.fillStyle = colour
    c.textAlign = align
    c.fillText(words, x, y)
  }
  c.fillStyle = WHITE
  c.fillRect(0, 0, WIDTH, height)

  // The price
  const top = 600
  c.fillStyle = GOLD
  c.fillRect(0, 0, WIDTH, top)
  if (logo) c.drawImage(logo, EDGE - 8, 52, (150 * logo.width) / logo.height, 150)
  const today = new Date()
  const last = new Date(today)
  last.setDate(last.getDate() + VALID_DAYS)
  write('QUOTE', WIDTH - EDGE, 106, display(60), INK, 'right')
  write(DATE.format(today), WIDTH - EDGE, 148, text(28), ON_GOLD, 'right')
  write(`Valid until ${DATE.format(last)}`, WIDTH - EDGE, 184, text(28), ON_GOLD, 'right')

  let size = 240
  c.font = display(size)
  size = Math.min(size, (size * INSIDE) / c.measureText(sheet.total).width)
  const base = 492
  write(sheet.total, EDGE - 4, base, display(size), INK)
  write('Estimated total', EDGE, base - c.measureText('0').actualBoundingBoxAscent - 26, text(32, 500), ON_GOLD)
  write(sheet.totalNote, EDGE, base + 66, text(30), ON_GOLD)

  // What is printed
  const column = sheet.pictures.length > 0 ? MIDDLE - EDGE - 36 : INSIDE
  let y = top + 72
  c.font = display(60, 800)
  for (const line of wrap(c, sheet.item, column, 4)) {
    y += 48
    write(line, EDGE, y, display(60, 800), INK)
    y += 12
  }
  y += 60
  for (const { label, value } of sheet.rows) {
    c.font = text(30, 600)
    const lines = wrap(c, value, column - 190, 3)
    write(label, EDGE, y, text(30), MUTED)
    for (const line of lines) {
      write(line, EDGE + 190, y, text(30, 600), INK)
      y += 38
    }
    y += 12
  }
  const textEnd = y

  // Every file
  let filesEnd = textEnd
  if (sheet.files.length > 0) {
    y += 24
    const hasPictures = sheet.files.some(({ pictures }) => pictures.length > 0)
    const photo = hasPictures ? (sheet.files.length <= 3 ? 240 : sheet.files.length <= 6 ? 190 : 140) : 0
    const row = hasPictures ? photo + 20 : 94
    const start = hasPictures ? EDGE + photo + 36 : EDGE
    for (const { name, note, price, pictures } of sheet.files) {
      if (hasPictures) {
        c.fillStyle = SHEET
        c.fillRect(EDGE, y, photo, photo)
        if (pictures.length > 0) arrange(c, pictures, EDGE + 16, y + 16, photo - 32, photo - 32)
      }
      const line = hasPictures ? y + photo / 2 - 8 : y + 38
      c.font = display(44, 800)
      const space = WIDTH - EDGE - start - c.measureText(price).width - 32
      write(price, WIDTH - EDGE, line, display(44, 800), INK, 'right')
      c.font = text(30, 600)
      write(wrap(c, name, space, 1)[0] ?? '', start, line, text(30, 600), INK)
      c.font = text(26)
      write(wrap(c, note, space, 1)[0] ?? '', start, line + 38, text(26), MUTED)
      y += row
    }
    filesEnd = y
  }

  // How to reach us
  const foot = 236
  const footTop = height - foot
  if (sheet.pictures.length > 0) {
    c.fillStyle = SHEET
    const space = WIDTH - MIDDLE
    c.fillRect(MIDDLE, top, space, footTop - top)
    arrange(c, sheet.pictures, MIDDLE + 44, top + 60, space - 88, footTop - top - 120)
  }
  c.fillStyle = INK
  c.fillRect(0, footTop, WIDTH, foot)
  write(WEBSITE, EDGE, footTop + 84, display(48, 800), GOLD)
  write(`${CONTACT_PHONE}   ${CONTACT_EMAIL}`, EDGE, footTop + 128, text(28), WHITE)
  write(
    'This is an estimate. The final price may vary with the complexity of the model and extra finishing.',
    EDGE,
    footTop + 180,
    text(23),
    ON_INK
  )

  return filesEnd + 64 + foot
}

/** The quote as a picture: a large one to save or print, or a light one to email. */
export const drawQuote = async (sheet: QuoteSheet, use: 'save' | 'email' = 'save'): Promise<Blob> => {
  const fonts = [display(60), display(60, 800), text(30), text(30, 500), text(30, 600)]
  const [logo] = await Promise.all([
    loadLogo().catch(() => null),
    ...fonts.map((font) => document.fonts.load(font, `${sheet.total} ${sheet.item}`).catch(() => []))
  ])

  const canvas = document.createElement('canvas')
  const c = canvas.getContext('2d')
  if (!c) throw new Error('This browser cannot draw the quote.')
  // The first time only to find out how high it gets.
  const height = Math.max(HEIGHT, Math.ceil(draw(c, sheet, logo, HEIGHT)))
  const scale = Math.min(use === 'save' ? 2 : 1.25, Math.sqrt(MOST_PIXELS / (WIDTH * height)))
  canvas.width = Math.round(WIDTH * scale)
  canvas.height = Math.round(height * scale)
  c.scale(scale, scale)
  draw(c, sheet, logo, height)

  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('The quote could not be drawn.'))),
      use === 'save' ? 'image/png' : 'image/jpeg',
      0.88
    )
  )
}
