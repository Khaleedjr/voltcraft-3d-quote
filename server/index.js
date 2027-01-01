import express from 'express'
import cors from 'cors'
import multer from 'multer'
import nodemailer from 'nodemailer'
import AdmZip from 'adm-zip'
import dotenv from 'dotenv'
import { randomUUID } from 'crypto'
import { lookup, setDefaultResultOrder } from 'node:dns'
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey } from '@solana/web3.js'
import { FREE_DELIVERY_THRESHOLD_NGN, getShippingZoneById } from './shippingRates.js'

dotenv.config()

// Render may have partial IPv6 reachability; prefer IPv4 for outbound network calls.
setDefaultResultOrder('ipv4first')

const app = express()
const port = Number(process.env.PORT || 3001)

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 100 * 1024 * 1024, // 100 MB per file
    files: 10 // allow up to 10 files in a single upload
  }
})

const quoteUploadMiddleware = upload.fields([
  { name: 'modelFile', maxCount: 1 },
  { name: 'modelFiles', maxCount: 10 }
])

app.use(cors())
app.use(express.json({ limit: '2mb' }))

const pendingOrders = new Map()
const paidOrders = new Map()

const SOL_RATE_CACHE_TTL_MS = 2 * 60 * 1000
let solRateCache = {
  value: null,
  updatedAt: 0
}

const formatPrice = (value) => {
  return new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency: 'NGN',
    maximumFractionDigits: 0
  }).format(value)
}

const formatPrintTime = (minutes) => {
  if (!minutes || minutes <= 0) {
    return 'N/A'
  }

  const hours = Math.floor(minutes / 60)
  const remainingMinutes = Math.round(minutes % 60)

  if (hours === 0) {
    return `${remainingMinutes}m`
  }

  if (remainingMinutes === 0) {
    return `${hours}h`
  }

  return `${hours}h ${remainingMinutes}m`
}

const parseJsonSafely = (value, fallback = {}) => {
  if (value && typeof value === 'object') {
    return value
  }

  try {
    return value ? JSON.parse(value) : fallback
  } catch {
    return fallback
  }
}

const withTimeout = async (promise, timeoutMs, timeoutMessage) => {
  let timeoutId

  const timeoutPromise = new Promise((_, reject) => {
    timeoutId = setTimeout(() => {
      reject(new Error(timeoutMessage || 'Operation timed out.'))
    }, timeoutMs)
  })

  try {
    return await Promise.race([promise, timeoutPromise])
  } finally {
    clearTimeout(timeoutId)
  }
}

const getTransporter = () => {
  const host = process.env.SMTP_HOST
  const smtpPort = Number(process.env.SMTP_PORT || 587)
  const user = process.env.SMTP_USER
  const pass = process.env.SMTP_PASS
  const secure = process.env.SMTP_SECURE === 'true'

  if (!host || !user || !pass) {
    throw new Error('SMTP configuration is incomplete. Set SMTP_HOST, SMTP_USER, and SMTP_PASS.')
  }

  return nodemailer.createTransport({
    host,
    port: smtpPort,
    secure,
    family: 4,
    lookup: (hostname, options, callback) => {
      lookup(hostname, { ...options, family: 4, all: false }, callback)
    },
    tls: {
      servername: host
    },
    connectionTimeout: 15000,
    greetingTimeout: 10000,
    socketTimeout: 20000,
    auth: {
      user,
      pass
    }
  })
}

const getMailConfig = () => {
  const from = process.env.FROM_EMAIL || process.env.SMTP_USER
  const adminRecipient = process.env.ADMIN_EMAIL || process.env.SMTP_USER

  if (!from || !adminRecipient) {
    throw new Error('Email sender/recipient configuration is incomplete. Set FROM_EMAIL and ADMIN_EMAIL.')
  }

  return { from, adminRecipient }
}

const getBrevoConfig = () => {
  const apiKey = process.env.BREVO_API_KEY?.trim()

  if (!apiKey) {
    return null
  }

  return { apiKey }
}

const toBrevoAttachments = (attachments = []) => {
  const brevoAllowedExtensions = new Set([
    'pdf', 'txt', 'csv', 'json', 'xml', 'zip',
    'jpg', 'jpeg', 'png', 'gif', 'webp',
    'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx'
  ])

  const wrapUnsupportedFileAsZip = (attachment) => {
    const originalName = String(attachment.filename || 'model-file')
    const zipName = `${originalName.replace(/\.[^/.]+$/, '') || 'model-file'}.zip`
    const archive = new AdmZip()
    archive.addFile(originalName, Buffer.from(attachment.content))

    return {
      name: zipName,
      content: archive.toBuffer().toString('base64')
    }
  }

  return attachments
    .map((attachment) => {
      const name = String(attachment.filename || '')
      const ext = name.includes('.') ? name.split('.').pop().toLowerCase() : ''
      if (brevoAllowedExtensions.has(ext)) {
        return {
          name: attachment.filename,
          content: attachment.content.toString('base64')
        }
      }

      // Keep STL/OBJ/3MF meaningful by packaging them as a ZIP attachment.
      return wrapUnsupportedFileAsZip(attachment)
    })
}

const sendEmailMessages = async (messages) => {
  const brevoConfig = getBrevoConfig()

  if (brevoConfig) {
    await Promise.all(messages.map(async (message) => {
      const payload = {
        sender: { name: 'Voltcraft', email: message.from },
        to: [{ email: message.to }],
        subject: message.subject,
        htmlContent: message.html,
        textContent: toPlainText(message.html)
      }

      if (Array.isArray(message.attachments) && message.attachments.length > 0) {
        const safeAttachments = toBrevoAttachments(message.attachments)
        if (safeAttachments.length > 0) {
          payload.attachment = safeAttachments
        }
      }

      const response = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'api-key': brevoConfig.apiKey
        },
        body: JSON.stringify(payload)
      })

      if (!response.ok) {
        const errorText = await response.text()
        throw new Error(`Brevo API error (${response.status}): ${errorText || 'Failed to send email.'}`)
      }
    }))

    return
  }

  const transporter = getTransporter()

  await Promise.all(messages.map((message) => {
    return transporter.sendMail({
      from: { name: 'Voltcraft', address: message.from },
      to: message.to,
      subject: message.subject,
      html: message.html,
      text: toPlainText(message.html),
      attachments: message.attachments
    })
  }))
}

const getPaystackConfig = () => {
  const secretKey = process.env.PAYSTACK_SECRET_KEY

  if (!secretKey) {
    throw new Error('Paystack is not configured. Set PAYSTACK_SECRET_KEY in your .env.')
  }

  return {
    secretKey,
    callbackUrl: process.env.PAYSTACK_CALLBACK_URL || `${process.env.CLIENT_URL || 'http://localhost:3000'}/quote?payment=paystack`
  }
}

const getSolanaConfig = () => {
  const recipientAddress = process.env.SOLANA_RECIPIENT_ADDRESS

  if (!recipientAddress) {
    throw new Error('Solana Pay is not configured. Set SOLANA_RECIPIENT_ADDRESS in your .env.')
  }

  return {
    recipientAddress,
    fallbackNgnPerSol: Number(process.env.SOLANA_NGN_PER_SOL || 114400),
    rpcUrl: process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com'
  }
}

const getLiveSolToNgnRate = async () => {
  const now = Date.now()

  if (solRateCache.value && now - solRateCache.updatedAt < SOL_RATE_CACHE_TTL_MS) {
    return solRateCache.value
  }

  try {
    const response = await fetch('https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=ngn', {
      headers: {
        Accept: 'application/json'
      }
    })

    if (!response.ok) {
      throw new Error(`CoinGecko rate request failed with status ${response.status}`)
    }

    const data = await response.json()
    const rate = Number(data?.solana?.ngn)

    if (!Number.isFinite(rate) || rate <= 0) {
      throw new Error('Invalid SOL/NGN rate received from CoinGecko.')
    }

    solRateCache = {
      value: rate,
      updatedAt: now
    }

    return rate
  } catch {
    const { fallbackNgnPerSol } = getSolanaConfig()

    if (!Number.isFinite(fallbackNgnPerSol) || fallbackNgnPerSol <= 0) {
      throw new Error('Unable to fetch live SOL rate and fallback SOLANA_NGN_PER_SOL is invalid.')
    }

    return fallbackNgnPerSol
  }
}

const getUploadedFiles = (req) => {
  const files = []

  if (req.file) {
    files.push(req.file)
  }

  if (Array.isArray(req.files)) {
    files.push(...req.files)
  } else if (req.files && typeof req.files === 'object') {
    for (const value of Object.values(req.files)) {
      if (Array.isArray(value)) {
        files.push(...value)
      }
    }
  }

  return files
}

const buildAttachments = (files = []) => {
  if (!Array.isArray(files) || files.length === 0) {
    return []
  }

  return files.map((file) => ({
    filename: file.originalname,
    content: file.buffer,
    contentType: file.mimetype
  }))
}

// Email providers reject messages over 20 MB (Brevo) or 25 MB (Gmail), and
// encoding an attachment makes it a third bigger. One oversized model used to
// block the whole email, so a paid order could go unannounced.
const MAX_ATTACHMENT_BYTES = 14 * 1024 * 1024

const fitAttachments = (attachments = []) => {
  const totalBytes = attachments.reduce((sum, attachment) => sum + attachment.content.length, 0)
  if (totalBytes <= MAX_ATTACHMENT_BYTES) {
    return { attachments, omitted: [] }
  }

  const packed = attachments
    .map((attachment) => {
      // STL and OBJ shrink a lot when zipped; 3MF is already compressed.
      if (!/\.(stl|obj)$/i.test(attachment.filename)) return { attachment, original: attachment }
      const archive = new AdmZip()
      archive.addFile(attachment.filename, attachment.content)
      return {
        attachment: {
          filename: `${attachment.filename}.zip`,
          content: archive.toBuffer(),
          contentType: 'application/zip'
        },
        original: attachment
      }
    })
    .sort((a, b) => a.attachment.content.length - b.attachment.content.length)

  const fitted = []
  const omitted = []
  let usedBytes = 0
  for (const { attachment, original } of packed) {
    if (usedBytes + attachment.content.length <= MAX_ATTACHMENT_BYTES) {
      usedBytes += attachment.content.length
      fitted.push(attachment)
    } else {
      omitted.push({ filename: original.filename, bytes: original.content.length })
    }
  }

  return { attachments: fitted, omitted }
}

const escapeHtml = (value) =>
  String(value).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])

const renderOmittedFilesHtml = (omitted, instruction) => {
  if (omitted.length === 0) return ''
  const list = omitted
    .map((file) => `<li>${escapeHtml(file.filename)} (${(file.bytes / (1024 * 1024)).toFixed(1)} MB)</li>`)
    .join('')
  return `
    <div style="margin: 16px 0; padding: 12px; border: 1px solid #FFBD59; background: #FFF7E8;">
      <p style="margin: 0;"><strong>Model files too large to email:</strong></p>
      <ul>${list}</ul>
      <p style="margin: 0;">${instruction}</p>
    </div>
  `
}

const ASK_CUSTOMER_FOR_FILES = 'Please get these files from the customer before printing.'
const SEND_US_YOUR_FILES = 'Please reply with a download link (Google Drive, WeTransfer or similar) so we can print them.'

// How to print it. Somebody who typed only the grams has not told us that, or how big it is.
const renderPrintRows = (settings, analysis) =>
  (analysis?.givenWeight
    ? [['Weight of one, typed by the customer', `${analysis.givenWeight}g`]]
    : [
        ['Layer Height', settings.inWords?.layerHeight ?? `${settings.layerHeight}mm`],
        ['Infill', settings.inWords?.infill ?? `${settings.infillPercentage}%`],
        ...(settings.wallCount ? [['Walls', settings.inWords?.walls ?? settings.wallCount]] : []),
        ['Dimensions', `${analysis?.dimensions?.x || '-'} x ${analysis?.dimensions?.y || '-'} x ${analysis?.dimensions?.z || '-'} mm`],
        ['Volume', `${analysis?.volume || '-'} cm^3`]
      ]
  )
    .map(([label, value]) => `<tr><td style="padding: 6px 0;"><strong>${label}:</strong></td><td>${escapeHtml(value)}</td></tr>`)
    .join('')

/** Where the site keeps the picture of this quote, or null when there is none, so an email never shows a broken one. */
const findQuotePicture = async (name) => {
  if (!/^[0-9a-f-]{36}\.jpg$/.test(name ?? '')) return null
  const url = `${process.env.STORE_URL || 'https://quote.voltcraft.org.ng'}/api/quote-pictures/${name}`
  const isThere = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(10000) }).then(
    (response) => response.ok && response.headers.get('content-type') === 'image/jpeg',
    () => false
  )
  return isThere ? url : null
}

/** A mail with only a picture ends up in spam, so the quote is also there in a few words. */
const renderPictureHtml = (url, { fileName, materialName, quote, referenceNumber }) => {
  const words = `Your Voltcraft quote for ${fileName}: ${formatPrice(Number(quote.totalCost))} for ${quote.weight}g of ${materialName}.`
  return `
  <div style="font-family: Arial, sans-serif; font-size: 14px; line-height: 1.5;">
    <p>${escapeHtml(words)}</p>
    <img src="${url}" width="600" alt="${escapeHtml(words)}" style="display: block; width: 100%; max-width: 600px; height: auto; border: 0;">
    <p>Reference: ${referenceNumber}</p>
  </div>
`
}

/** The same mail without any layout, for mail apps and spam filters that read only words. */
const toPlainText = (html) => html
  .replace(/<\/(p|h\d|tr|div)>/g, '\n')
  .replace(/<\/td>/g, ' ')
  .replace(/<[^>]+>/g, '')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
  .split('\n').map((line) => line.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n')

const renderEstimateHtml = ({
  customerName,
  fileName,
  materialName,
  settings,
  analysis,
  quote,
  referenceNumber,
  shippingLabel,
  shippingFee,
  grandTotal,
  isFreeDeliveryEligible = false,
  includeReference = true
}) => {
  return `
    <div style="font-family: Arial, sans-serif; line-height: 1.5; color: #111827;">
      <h2 style="margin-bottom: 8px;">Voltcraft 3D Print Estimate</h2>
      <p style="margin-top: 0; color: #4B5563;">Hello ${customerName || 'there'},</p>
      <p style="color: #4B5563;">Here is your estimate for <strong>${fileName}</strong>.</p>
      ${includeReference ? `<p><strong>Reference:</strong> ${referenceNumber}</p>` : ''}
      <table style="border-collapse: collapse; width: 100%; margin: 16px 0;">
        <tbody>
          <tr><td style="padding: 6px 0;"><strong>Material:</strong></td><td>${materialName}</td></tr>
          <tr><td style="padding: 6px 0;"><strong>Color:</strong></td><td>${settings.color}</td></tr>
          <tr><td style="padding: 6px 0;"><strong>Quantity:</strong></td><td>${settings.quantity}</td></tr>
          ${renderPrintRows(settings, analysis)}
          <tr><td style="padding: 6px 0;"><strong>Weight:</strong></td><td>${quote.weight}g</td></tr>
          <tr><td style="padding: 6px 0;"><strong>Estimated Time:</strong></td><td>${formatPrintTime(quote.printTime)}</td></tr>
          <tr><td style="padding: 6px 0;"><strong>Print Subtotal:</strong></td><td><strong>${formatPrice(quote.totalCost)}</strong></td></tr>
          <tr><td style="padding: 6px 0;"><strong>Shipping (${shippingLabel}):</strong></td><td><strong>${isFreeDeliveryEligible ? 'FREE' : formatPrice(shippingFee)}</strong></td></tr>
          <tr><td style="padding: 6px 0;"><strong>Total Payable:</strong></td><td><strong>${formatPrice(grandTotal)}</strong></td></tr>
        </tbody>
      </table>
      <p style="font-size: 12px; color: #6B7280;">This estimate is for guidance and may change after final production review.</p>
    </div>
  `
}

const renderShippingHtml = (customer) => {
  return `
    <div style="margin-top: 12px;">
      <h3 style="margin-bottom: 8px;">Shipping Details</h3>
      <p><strong>Address:</strong> ${customer.address || 'N/A'}</p>
      <p><strong>City:</strong> ${customer.city || 'N/A'}</p>
      <p><strong>State:</strong> ${customer.state || 'N/A'}</p>
      <p><strong>Country:</strong> ${customer.country || 'N/A'}</p>
      <p><strong>Postal Code:</strong> ${customer.postalCode || 'N/A'}</p>
      <p><strong>Shipping Zone:</strong> ${customer.shippingZoneLabel || 'N/A'}</p>
      <p><strong>Notes:</strong> ${customer.notes || 'N/A'}</p>
    </div>
  `
}

const buildOrderFromRequest = (req) => {
  const { name, email, phone, address, city, state, country, postalCode, notes, shippingZone, fileName, materialName, color, workshopNote } = req.body
  const settings = parseJsonSafely(req.body.settings)
  const analysis = parseJsonSafely(req.body.analysis)
  const quote = parseJsonSafely(req.body.quote)

  const shipping = getShippingZoneById(shippingZone)
  const isPickup = shippingZone === 'pickup'

  const hasRequiredFields =
    Boolean(name) &&
    Boolean(email) &&
    Boolean(phone) &&
    // Delivery address is only required when the order ships.
    (isPickup || (Boolean(address) && Boolean(city) && Boolean(state) && Boolean(country))) &&
    Boolean(shippingZone) &&
    Boolean(fileName) &&
    Boolean(materialName) &&
    Boolean(settings?.quantity) &&
    Boolean(quote?.totalCost)

  if (!hasRequiredFields) {
    throw new Error('Missing required checkout fields. Please complete customer, shipping, and quote details.')
  }

  if (!shipping) {
    throw new Error('Invalid shipping zone selected.')
  }

  const printSubtotal = Number(quote.totalCost)
  const isFreeDeliveryEligible = printSubtotal >= FREE_DELIVERY_THRESHOLD_NGN
  const baseShippingFee = Number(shipping.fee)
  const shippingFee = isFreeDeliveryEligible ? 0 : baseShippingFee
  const grandTotal = printSubtotal + shippingFee

  return {
    fileName,
    materialName,
    color,
    workshopNote: typeof workshopNote === 'string' ? workshopNote.slice(0, 500) : '',
    settings,
    analysis,
    quote,
    shipping,
    isFreeDeliveryEligible,
    baseShippingFee,
    printSubtotal,
    shippingFee,
    grandTotal,
    customer: {
      name,
      email,
      phone,
      address,
      city,
      state,
      country,
      postalCode,
      notes,
      shippingZone,
      shippingZoneLabel: shipping.label
    },
    attachments: buildAttachments(getUploadedFiles(req))
  }
}

const sendOrderEmails = async ({ order, referenceNumber, paymentMethod, paymentTransactionId }) => {
  const { from, adminRecipient } = getMailConfig()
  const { attachments, omitted } = fitAttachments(order.attachments)

  const adminHtml = `
    <div style="font-family: Arial, sans-serif; line-height: 1.5; color: #111827;">
      <h2>Paid Order Received (${referenceNumber})</h2>
      <p><strong>Payment Method:</strong> ${paymentMethod}</p>
      <p><strong>Payment Transaction:</strong> ${paymentTransactionId}</p>
      <p><strong>Customer:</strong> ${order.customer.name}</p>
      <p><strong>Email:</strong> ${order.customer.email}</p>
      <p><strong>Phone:</strong> ${order.customer.phone}</p>
      ${order.workshopNote ? `<p><strong>For the workshop:</strong> ${escapeHtml(order.workshopNote)}</p>` : ''}
      ${renderOmittedFilesHtml(omitted, ASK_CUSTOMER_FOR_FILES)}
      ${renderShippingHtml(order.customer)}
      <hr />
      ${renderEstimateHtml({
        customerName: order.customer.name,
        fileName: order.fileName,
        materialName: order.materialName,
        settings: { ...order.settings, color: order.color },
        analysis: order.analysis,
        quote: order.quote,
        referenceNumber,
        shippingLabel: order.shipping.label,
        shippingFee: order.shippingFee,
        grandTotal: order.grandTotal,
        isFreeDeliveryEligible: order.isFreeDeliveryEligible
      })}
    </div>
  `

  const customerHtml = `
    <div style="font-family: Arial, sans-serif; line-height: 1.5; color: #111827;">
      <h2>Order Confirmed (${referenceNumber})</h2>
      <p>Hello ${order.customer.name},</p>
      <p>Payment received successfully via <strong>${paymentMethod}</strong>. Your order is now confirmed.</p>
      ${renderOmittedFilesHtml(omitted, SEND_US_YOUR_FILES)}
      <p><strong>Payment Transaction:</strong> ${paymentTransactionId}</p>
      ${renderShippingHtml(order.customer)}
      <hr />
      ${renderEstimateHtml({
        customerName: order.customer.name,
        fileName: order.fileName,
        materialName: order.materialName,
        settings: { ...order.settings, color: order.color },
        analysis: order.analysis,
        quote: order.quote,
        referenceNumber,
        shippingLabel: order.shipping.label,
        shippingFee: order.shippingFee,
        grandTotal: order.grandTotal,
        isFreeDeliveryEligible: order.isFreeDeliveryEligible,
        includeReference: false
      })}
      <p>We will start processing your print and share updates shortly.</p>
    </div>
  `

  await sendEmailMessages([
    {
      from,
      to: adminRecipient,
      subject: `Paid Order: ${order.fileName} (${referenceNumber})`,
      html: adminHtml,
      attachments
    },
    {
      from,
      to: order.customer.email,
      subject: `Order Confirmed (${referenceNumber})`,
      html: customerHtml,
      attachments
    }
  ])
}

const finalizePaidOrder = async ({ reference, paymentMethod, paymentTransactionId }) => {
  if (paidOrders.has(reference)) {
    return paidOrders.get(reference)
  }

  const pending = pendingOrders.get(reference)

  if (!pending) {
    throw new Error('Order session not found for this payment reference. Please restart checkout.')
  }

  const referenceNumber = pending.referenceNumber || `VC-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${randomUUID().slice(0, 6).toUpperCase()}`

  let emailStatus = 'sent'
  let emailWarning

  try {
    await sendOrderEmails({
      order: pending.order,
      referenceNumber,
      paymentMethod,
      paymentTransactionId
    })
  } catch (error) {
    emailStatus = 'failed'
    emailWarning = error instanceof Error ? error.message : 'Unable to send confirmation emails.'
    console.error(`[Email Failure][${reference}]`, emailWarning)
  }

  const result = {
    paid: true,
    referenceNumber,
    paymentMethod,
    paymentTransactionId,
    emailStatus,
    emailWarning
  }

  pendingOrders.delete(reference)
  paidOrders.set(reference, result)

  return result
}

const hasMatchingRecipientTransfer = (transaction, recipientAddress, minLamports) => {
  const instructions = transaction?.transaction?.message?.instructions || []

  return instructions.some((instruction) => {
    if (!('parsed' in instruction) || !instruction.parsed?.info) {
      return false
    }

    const parsedInfo = instruction.parsed.info
    const destination = parsedInfo.destination || parsedInfo.recipient
    const lamports = Number(parsedInfo.lamports || 0)

    return destination === recipientAddress && lamports >= minLamports
  })
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true })
})

app.post('/api/send-estimate', quoteUploadMiddleware, async (req, res) => {
  const { recipientEmail, fileName, materialName } = req.body || {}
  const settings = parseJsonSafely(req.body.settings)
  const analysis = parseJsonSafely(req.body.analysis)
  const quote = parseJsonSafely(req.body.quote)

  if (!recipientEmail || !fileName || !materialName || !settings || !analysis || !quote) {
    return res.status(400).json({ error: 'Missing required estimate payload.' })
  }

  try {
    const { from, adminRecipient } = getMailConfig()
    const { attachments, omitted } = fitAttachments(buildAttachments(getUploadedFiles(req)))
    const url = await findQuotePicture(req.body.picture)
    const referenceNumber = `VC-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${randomUUID().slice(0, 6).toUpperCase()}`
    const picture = url && renderPictureHtml(url, { fileName, materialName, quote, referenceNumber })

    await sendEmailMessages([
      {
        from,
        to: recipientEmail,
        subject: `Your Voltcraft Quote Estimate (${referenceNumber})`,
        attachments,
        html: picture ?? renderEstimateHtml({
          customerName: 'there',
          fileName,
          materialName,
          settings,
          analysis,
          quote,
          referenceNumber,
          shippingLabel: 'To be selected at checkout',
          shippingFee: 0,
          grandTotal: Number(quote.totalCost)
        })
      },
      {
        from,
        to: adminRecipient,
        subject: `Estimate Sent: ${fileName} (${referenceNumber})`,
        attachments,
        html: `
          <p>An estimate was sent to <strong>${recipientEmail}</strong>.</p>
          ${renderOmittedFilesHtml(omitted, 'The customer still has these files. Ask for them if they place an order.')}
          ${picture ?? renderEstimateHtml({
            customerName: 'there',
            fileName,
            materialName,
            settings,
            analysis,
            quote,
            referenceNumber,
            shippingLabel: 'To be selected at checkout',
            shippingFee: 0,
            grandTotal: Number(quote.totalCost),
            includeReference: false
          })}
        `
      }
    ])

    return res.json({ ok: true, referenceNumber })
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : 'Unable to send estimate email.' })
  }
})

app.post('/api/payments/paystack/initialize', quoteUploadMiddleware, async (req, res) => {
  try {
    const order = buildOrderFromRequest(req)
    const { secretKey, callbackUrl } = getPaystackConfig()

    const amountKobo = Math.round(order.grandTotal * 100)
    const reference = `VCPS-${Date.now()}-${randomUUID().slice(0, 8).toUpperCase()}`
    const referenceNumber = `VC-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${randomUUID().slice(0, 6).toUpperCase()}`

    pendingOrders.set(reference, {
      provider: 'paystack',
      order,
      referenceNumber,
      createdAt: Date.now()
    })

    const paystackResponse = await fetch('https://api.paystack.co/transaction/initialize', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${secretKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        email: order.customer.email,
        amount: amountKobo,
        reference,
        callback_url: req.body.callbackUrl || callbackUrl,
        metadata: {
          custom_fields: [
            { display_name: 'Customer Name', variable_name: 'customer_name', value: order.customer.name },
            { display_name: 'Phone Number', variable_name: 'phone', value: order.customer.phone },
            { display_name: 'Shipping Zone', variable_name: 'shipping_zone', value: order.shipping.label },
            { display_name: 'Shipping Fee', variable_name: 'shipping_fee', value: String(order.shippingFee) },
            { display_name: 'Free Delivery', variable_name: 'free_delivery', value: order.isFreeDeliveryEligible ? 'Yes' : 'No' }
          ]
        }
      })
    })

    const paystackData = await paystackResponse.json()

    if (!paystackResponse.ok || !paystackData?.status) {
      pendingOrders.delete(reference)
      throw new Error(paystackData?.message || 'Failed to initialize Paystack transaction.')
    }

    return res.json({
      ok: true,
      reference,
      authorizationUrl: paystackData.data.authorization_url,
      accessCode: paystackData.data.access_code
    })
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : 'Unable to initialize Paystack payment.' })
  }
})

app.post('/api/payments/paystack/verify', async (req, res) => {
  const { reference } = req.body || {}

  if (!reference) {
    return res.status(400).json({ error: 'Payment reference is required.' })
  }

  try {
    const { secretKey } = getPaystackConfig()

    const paystackResponse = await fetch(`https://api.paystack.co/transaction/verify/${reference}`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${secretKey}`
      }
    })

    const paystackData = await paystackResponse.json()

    if (!paystackResponse.ok || !paystackData?.status) {
      throw new Error(paystackData?.message || 'Unable to verify Paystack transaction.')
    }

    if (paystackData.data.status !== 'success') {
      return res.status(400).json({ error: `Payment not successful yet (status: ${paystackData.data.status}).` })
    }

    const result = await finalizePaidOrder({
      reference,
      paymentMethod: 'Paystack',
      paymentTransactionId: paystackData.data.reference
    })

    return res.json(result)
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : 'Unable to verify Paystack payment.' })
  }
})

app.post('/api/payments/solana/create', quoteUploadMiddleware, async (req, res) => {
  try {
    const order = buildOrderFromRequest(req)
    const { recipientAddress } = getSolanaConfig()
    const solToNgnRate = await getLiveSolToNgnRate()

    const amountSol = Number((order.grandTotal / solToNgnRate).toFixed(6))

    if (!Number.isFinite(amountSol) || amountSol <= 0) {
      throw new Error('Invalid order amount for Solana payment.')
    }

    const referencePublicKey = Keypair.generate().publicKey
    const reference = referencePublicKey.toBase58()
    const memo = `VC-${randomUUID().slice(0, 8).toUpperCase()}`
    const paymentUrl = `solana:${recipientAddress}?amount=${amountSol}&reference=${reference}&label=${encodeURIComponent('Voltcraft 3D Printing')}&message=${encodeURIComponent('3D print order payment')}&memo=${memo}`
    const referenceNumber = `VC-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${randomUUID().slice(0, 6).toUpperCase()}`

    pendingOrders.set(reference, {
      provider: 'solana',
      order,
      referenceNumber,
      expectedLamports: Math.round(amountSol * LAMPORTS_PER_SOL),
      recipientAddress,
      createdAt: Date.now()
    })

    const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=280x280&data=${encodeURIComponent(paymentUrl)}`

    return res.json({
      ok: true,
      reference,
      paymentUrl,
      qrUrl,
      amountSol,
      solToNgnRate
    })
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : 'Unable to create Solana payment request.' })
  }
})

app.post('/api/payments/solana/verify', async (req, res) => {
  const { reference } = req.body || {}

  if (!reference) {
    return res.status(400).json({ error: 'Payment reference is required.' })
  }

  try {
    const pending = pendingOrders.get(reference)

    if (!pending) {
      if (paidOrders.has(reference)) {
        return res.json(paidOrders.get(reference))
      }

      throw new Error('Order session not found for this payment reference.')
    }

    if (pending.provider !== 'solana') {
      throw new Error('This payment reference is not a Solana invoice.')
    }

    const { rpcUrl } = getSolanaConfig()
    const connection = new Connection(rpcUrl, 'confirmed')
    const referenceKey = new PublicKey(reference)

    const signatures = await withTimeout(
      connection.getSignaturesForAddress(referenceKey, { limit: 8 }),
      12000,
      'Solana network timeout while checking signatures.'
    )

    if (!Array.isArray(signatures) || signatures.length === 0) {
      return res.json({ paid: false, message: 'Payment not found yet. Please wait and verify again.' })
    }

    const transactionChecks = await Promise.allSettled(
      signatures.map(async (signatureInfo) => {
        const transaction = await withTimeout(
          connection.getParsedTransaction(signatureInfo.signature, {
            maxSupportedTransactionVersion: 0,
            commitment: 'confirmed'
          }),
          10000,
          'Solana transaction lookup timed out.'
        )

        return {
          signature: signatureInfo.signature,
          transaction
        }
      })
    )

    for (const checkResult of transactionChecks) {
      if (checkResult.status !== 'fulfilled') {
        continue
      }

      const { signature, transaction } = checkResult.value

      if (!transaction || transaction.meta?.err) {
        continue
      }

      if (hasMatchingRecipientTransfer(transaction, pending.recipientAddress, pending.expectedLamports)) {
        const result = await finalizePaidOrder({
          reference,
          paymentMethod: 'Solana Pay',
          paymentTransactionId: signature
        })

        return res.json(result)
      }
    }

    return res.json({ paid: false, message: 'Payment not found yet. Please wait and verify again.' })
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : 'Unable to verify Solana payment.' })
  }
})

// Upload limits are enforced before a route runs, so answer in JSON here;
// otherwise the site only sees an HTML error page.
app.use((error, _req, res, next) => {
  if (res.headersSent) return next(error)
  if (error instanceof multer.MulterError) {
    const message = error.code === 'LIMIT_FILE_SIZE'
      ? 'One of your files is over the 100 MB limit.'
      : 'Please send up to 10 model files at a time.'
    return res.status(413).json({ error: message })
  }
  console.error('[Unhandled Error]', error)
  return res.status(500).json({ error: 'Something went wrong on our side. Please try again.' })
})

app.listen(port, () => {
  console.log(`Checkout API server is running on http://localhost:${port}`)
})
