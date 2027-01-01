import { randomUUID } from 'node:crypto'
import { getStore } from '@netlify/blobs'

const MOST_BYTES = 3 * 1024 * 1024

/** Keeps the picture of a quote under a name nobody can guess. */
export default async (request) => {
  const picture = await request.arrayBuffer()
  const isJpeg = Buffer.from(picture.slice(0, 3)).toString('hex') === 'ffd8ff'
  if (!isJpeg || picture.byteLength > MOST_BYTES) return Response.json({ error: 'This is not a picture of a quote.' }, { status: 400 })

  const name = `${randomUUID()}.jpg`
  await getStore({ name: 'quote-pictures', consistency: 'strong' }).set(name, picture)
  return Response.json({ name })
}

export const config = {
  path: '/api/quote-pictures',
  method: 'POST',
  // Nobody asks for this many quotes in a minute.
  rateLimit: { windowLimit: 20, windowSize: 60, aggregateBy: ['ip', 'domain'] }
}
