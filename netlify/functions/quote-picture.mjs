import { getStore } from '@netlify/blobs'

const pictures = () => getStore({ name: 'quote-pictures', consistency: 'strong' })

/** The picture of a quote, for the email that shows it. */
export default async (_request, { params }) => {
  const picture = /^[0-9a-f-]{36}\.jpg$/.test(params.name) ? await pictures().get(params.name, { type: 'arrayBuffer' }) : null
  if (!picture) return new Response('Not found', { status: 404 })
  return new Response(picture, {
    headers: {
      'Content-Type': 'image/jpeg',
      'Cache-Control': 'public, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
      'X-Robots-Tag': 'noindex'
    }
  })
}

export const config = { path: '/api/quote-pictures/:name', method: ['GET', 'HEAD'] }
