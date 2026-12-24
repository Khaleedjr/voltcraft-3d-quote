import { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowDown, ArrowLeft, ArrowRight, Check, Delete, Minus, Pencil, Plus } from 'lucide-react'
import CheckoutHeader from '../components/CheckoutHeader'
import NameColumns from '../components/NameColumns'
import NameTile from '../components/NameTile'
import { getPaymentReturn } from '../components/PaymentReturn'
import type { TakePicture } from '../components/NameSignViewer'
import { getColorSwatch, getMaterialById } from '../data/materials'
import { findListedName, type SuggestedName } from '../data/names'
import { canPair, filamentFor, SIGN_COLORS, type ColorPair } from '../data/signColors'
import { toArabic } from '../utils/arabicName'
import { cleanName, MAX_NAME_LENGTH } from '../utils/nameInput'
import { formatPrice } from '../utils/quoteCalculator'
import { signQuote, type SignMake } from '../utils/signPrice'
import { estimateMake } from '../utils/signWeight'
import { lazyWithRetry } from '../utils/lazyWithRetry'

const NameSignViewer = lazyWithRetry(() => import('../components/NameSignViewer'))
const CheckoutForm = lazyWithRetry(() => import('../components/CheckoutForm'))
const PaymentReturn = lazyWithRetry(() => import('../components/PaymentReturn'))

const PAGE = '/products/name-signs'
const MAX_QUANTITY = 100
const MAX_ARABIC_LENGTH = 24
const heading = 'display-3 whitespace-nowrap'
const ARABIC_KEYS = [...'اأإآءبتثجحخدذرزسشصضطظعغفقكلمنهةوؤيئى']

interface ColorPickerProps {
  label: string
  selected: string
  onSelect: (color: string) => void
  isAvailable?: (color: string) => boolean
}

const ColorPicker = ({ label, selected, onSelect, isAvailable = () => true }: ColorPickerProps) => (
  <fieldset className="min-w-0">
    <legend className="w-full mb-3 flex items-baseline justify-between lg:block">
      <span className={heading}>{label}</span>
      <span className="lg:block lg:mt-1 text-muted">{selected}</span>
    </legend>
    <div className="grid grid-cols-6 lg:grid-cols-3 xl:grid-cols-6 gap-2 max-w-[360px]">
      {SIGN_COLORS.map((color) => {
        const active = color === selected
        const { hex, silk, onWall } = getColorSwatch(color)
        return (
          <button
            key={color}
            type="button"
            onClick={() => onSelect(color)}
            disabled={!isAvailable(color)}
            aria-pressed={active}
            aria-label={color}
            title={color}
            className={`aspect-square flex items-center justify-center rounded-full ring-offset-[3px] ring-offset-ground transition disabled:opacity-25 disabled:cursor-not-allowed ${
              active ? 'ring-[3px] ring-gold' : 'ring-1 ring-ink/25 hover:ring-[3px] hover:ring-ink/60 disabled:hover:ring-1'
            }`}
            style={{
              backgroundColor: hex,
              backgroundImage: silk ? 'linear-gradient(135deg, rgb(255 255 255 / 0.65), transparent 50%, rgb(0 0 0 / 0.18))' : undefined,
              color: onWall
            }}
          >
            {active && <Check className="w-5 h-5" strokeWidth={3} />}
          </button>
        )
      })}
    </div>
  </fieldset>
)

/** Colours from the link, when they are ones we can print together. */
const pairFromLink = (params: URLSearchParams, english: string): ColorPair => {
  const pair = { body: params.get('base') ?? '', letters: params.get('letters') ?? '' }
  return canPair(pair) ? pair : findListedName(english)?.pair ?? { body: 'White', letters: 'Black' }
}

interface SignOnShow {
  size: { width: number; height: number; depth: number }
  make: SignMake
}

const Designer = () => {
  const [params, setParams] = useSearchParams()
  const [typed, setTyped] = useState(() => cleanName(params.get('name') ?? 'Aisha'))
  const [ownArabic, setOwnArabic] = useState<string | null>(null)
  const [editingArabic, setEditingArabic] = useState(false)
  const [pair, setPair] = useState(() => pairFromLink(params, typed))
  const [quantity, setQuantity] = useState(1)
  const [drawn, setDrawn] = useState<SignOnShow | null>(null)
  const [picture, setPicture] = useState<{ file: File; url: string } | null>(null)
  const [ordering, setOrdering] = useState(false)
  const camera = useRef<TakePicture | null>(null)
  const navigate = useNavigate()

  const english = typed.trim()
  const automatic = useMemo(() => toArabic(english), [english])
  const arabic = ownArabic?.trim() || automatic?.arabic || ''
  const changedArabic = arabic !== (automatic?.arabic ?? '')
  const listing = findListedName(english)
  const listed = listing?.arabic === arabic ? listing : undefined
  const ready = listed?.needsNewFile ? undefined : listed
  const filament = filamentFor(pair)!

  const changeName = (value: string) => {
    setTyped(cleanName(value))
    // An Arabic spelling belongs to the name it was typed for.
    setOwnArabic(null)
    setEditingArabic(false)
  }

  // The checkout is a step in the address, so the browser's Back button returns to the design.
  const atCheckout = ordering && params.get('step') === 'checkout'
  useEffect(() => {
    if (atCheckout) return
    const timer = setTimeout(
      () => setParams({ ...(english && { name: english }), base: pair.body, letters: pair.letters }, { replace: true }),
      400
    )
    return () => clearTimeout(timer)
  }, [english, pair, atCheckout, setParams])

  const changeBody = (body: string) => {
    const letters = [pair.letters, 'White', 'Black'].find((color) => canPair({ body, letters: color }))!
    setPair({ body, letters })
  }

  const top = useRef<HTMLDivElement>(null)
  const showDesign = (chosen: SuggestedName) => {
    changeName(chosen.english)
    setPair(chosen.pair)
    top.current?.scrollIntoView()
  }

  const round = (value: number) => (ready ? Math.round(value) : Math.round(value / 5) * 5)
  const size = ready ? { width: ready.widthMm, height: ready.heightMm, depth: ready.depthMm } : drawn?.size
  const measure = (value: number | undefined) => (value ? `${round(value)} mm` : '…')
  // A name in our list has been sliced, so its weight is known. The rest are estimated.
  const make = listed ?? drawn?.make
  const quote = english && make ? signQuote(make, quantity) : null

  const startCheckout = async () => {
    const photo = await camera.current?.().catch(() => null)
    if (picture) URL.revokeObjectURL(picture.url)
    setPicture(photo ? { file: new File([photo], `${english} name sign.jpg`, { type: 'image/jpeg' }), url: URL.createObjectURL(photo) } : null)
    setOrdering(true)
    setParams({ name: english, base: pair.body, letters: pair.letters, step: 'checkout' })
    window.scrollTo(0, 0)
  }

  if (atCheckout && quote && size) {
    const workshopNote = ready
      ? `Finished design: ${ready.slug}.`
      : [
          'New design. Lay it out, then send it to the customer to approve before printing.',
          listed?.needsNewFile &&
            'The old print file for this name has a capital A that looks like a small one. Use the A in the picture.',
          changedArabic
            ? 'The customer changed the Arabic, so check it with them.'
            : automatic?.bySound && 'The Arabic was worked out from the sound of the name, so check the spelling.'
        ]
          .filter(Boolean)
          .join(' ')

    const summary = (
      <>
        {picture && <img src={picture.url} alt={`Your ${english} name sign`} className="w-full aspect-[4/3] object-cover bg-white" />}
        <div className="px-4 sm:px-6 lg:px-7 pt-6 pb-4">
          <h2 className="font-display text-4xl leading-none font-extrabold">{english} name sign</h2>
          <dl className="mt-4">
            {[
              ['Arabic', <span key="arabic" lang="ar" dir="rtl" className="arabic-name text-2xl leading-none">{arabic}</span>],
              ['Arabic and base', pair.body],
              ['English lettering', pair.letters],
              [ready ? 'Size' : 'Size, about', `${round(size.width)} × ${round(size.height)} mm`]
            ].map(([label, value]) => (
              <div key={String(label)} className="py-1.5 flex items-center justify-between gap-4">
                <dt className="text-muted">{label}</dt>
                <dd className="font-semibold text-right">{value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </>
    )

    return (
      <>
        <CheckoutHeader>
          <button type="button" onClick={() => navigate(-1)} className="group link">
            <ArrowLeft className="w-5 h-5 transition-transform group-hover:-translate-x-1" /> Change the design
          </button>
        </CheckoutHeader>
        <div className="wrap lg:pt-14 pb-16 lg:pb-24">
          <Suspense fallback={<p className="py-24 text-center text-muted">Loading checkout...</p>}>
            <CheckoutForm
              itemLabel="Item"
              itemSummary={summary}
              fileName={`${english} name sign (${arabic})`}
              uploadedFiles={picture ? [picture.file] : []}
              analysis={{
                volume: Math.round(quote.weight / quantity / getMaterialById(filament.toLowerCase())!.density),
                dimensions: { x: round(size.width), y: round(size.depth), z: round(size.height) },
                triangleCount: 0,
                isValid: true,
                errors: []
              }}
              material={getMaterialById(filament.toLowerCase())!}
              settings={{
                layerHeight: 0.2,
                infillPercentage: 10,
                supportEnabled: false,
                quantity,
                color: `${pair.body} with ${pair.letters} lettering`
              }}
              quote={quote}
              onQuantityChange={setQuantity}
              returnPath={PAGE}
              paystackOnly
              workshopNote={workshopNote}
            />
          </Suspense>
        </div>
      </>
    )
  }

  const typeArabic = (letter: string) => setOwnArabic(((ownArabic ?? arabic) + letter).slice(0, MAX_ARABIC_LENGTH))

  // Leaves room for the header and the controls, so on a desktop everything is on the first screen.
  const stage = 'h-[clamp(200px,36svh,320px)] sm:h-[420px] lg:h-[clamp(400px,calc(100svh-370px),820px)]'
  const step = 'w-12 h-12 flex items-center justify-center rounded-full hover:bg-raised disabled:opacity-40'
  const key = 'h-11 rounded-full bg-raised hover:bg-gold hover:text-live-ink transition-colors'

  return (
    <>
      <h1 className="sr-only">Custom name sign</h1>
      <div ref={top} className="white-top">
        {/* On a phone the preview stays in view while the name and colours below it are changed */}
        <Suspense fallback={<div className={`${stage} bg-white`} />}>
          <NameSignViewer
            english={english}
            arabic={arabic}
            readySlug={ready?.slug}
            pair={pair}
            onSign={(sign) => setDrawn(sign && { size: sign.size, make: estimateMake(sign.body) })}
            camera={camera}
            className={`${stage} sticky top-0 z-20 lg:relative lg:z-auto`}
          />
        </Suspense>

        <div className="night">
          <div className="wrap pt-6 lg:pt-8 lg:pb-9 grid lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)_minmax(0,1fr)_auto] gap-x-8 xl:gap-x-14 gap-y-8 lg:gap-y-7 items-start">
            <section className="min-w-0">
              <h2 className={`${heading} mb-3`}>
                <label htmlFor="sign-name">Name in English</label>
              </h2>
              <input
                id="sign-name"
                value={typed}
                onChange={(e) => changeName(e.target.value)}
                maxLength={MAX_NAME_LENGTH}
                autoComplete="off"
                spellCheck={false}
                placeholder="Type a name"
                className="field min-h-[64px] font-display !text-4xl font-extrabold"
              />
              {english && (
                <div className="mt-3 pl-1 flex items-center justify-between gap-4">
                  <p className="flex items-center gap-3 text-muted">
                    In Arabic
                    <span lang="ar" dir="rtl" className="arabic-name text-3xl leading-[1.5] text-ink">{arabic}</span>
                  </p>
                  <button type="button" onClick={() => setEditingArabic(!editingArabic)} aria-expanded={editingArabic} className="shrink-0 flex items-center gap-2 py-2.5 font-semibold underline-offset-4 hover:underline">
                    {editingArabic ? <Check className="w-4 h-4" /> : <Pencil className="w-4 h-4" />}
                    {editingArabic ? 'Done' : 'Change spelling'}
                  </button>
                </div>
              )}
            </section>

            {english && editingArabic && (
              <section className="lg:col-span-full lg:order-last lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,2.4fr)] gap-x-8 items-start">
                <input
                  id="sign-arabic"
                  aria-label="Arabic spelling"
                  lang="ar"
                  dir="rtl"
                  value={ownArabic ?? arabic}
                  onChange={(e) => setOwnArabic(e.target.value.replace(/[^\u0621-\u064A ]/g, ''))}
                  maxLength={MAX_ARABIC_LENGTH}
                  autoComplete="off"
                  spellCheck={false}
                  className="field arabic-name !text-3xl"
                />
                <div className="mt-3 lg:mt-0 grid grid-cols-8 lg:grid-cols-[repeat(21,minmax(0,1fr))] gap-1.5" dir="rtl" lang="ar">
                  {ARABIC_KEYS.map((letter) => (
                    <button key={letter} type="button" onClick={() => typeArabic(letter)} className={`arabic-name text-lg ${key}`}>
                      {letter}
                    </button>
                  ))}
                  <button type="button" onClick={() => typeArabic(' ')} className={`col-span-3 text-sm font-semibold ${key}`} lang="en">
                    Space
                  </button>
                  <button type="button" onClick={() => setOwnArabic((ownArabic ?? arabic).slice(0, -1))} aria-label="Delete last letter" className={`col-span-2 flex items-center justify-center ${key}`}>
                    <Delete className="w-5 h-5" />
                  </button>
                </div>
              </section>
            )}

            <ColorPicker label="Arabic and base" selected={pair.body} onSelect={changeBody} />
            <ColorPicker label="English lettering" selected={pair.letters} onSelect={(letters) => setPair({ ...pair, letters })} isAvailable={(letters) => canPair({ ...pair, letters })} />

            <div className="contents lg:block">
              <section className="flex items-center justify-between gap-6 lg:mb-4">
                <h2 className={heading}>Quantity</h2>
                <div className="shrink-0 inline-flex items-center rounded-full bg-sheet" role="group" aria-label="Quantity">
                  <button type="button" aria-label="Fewer" className={step} disabled={quantity <= 1} onClick={() => setQuantity(quantity - 1)}>
                    <Minus className="w-5 h-5" />
                  </button>
                  <span className="w-8 text-center text-lg font-semibold tabular-nums" aria-live="polite">{quantity}</span>
                  <button type="button" aria-label="More" className={step} disabled={quantity >= MAX_QUANTITY} onClick={() => setQuantity(quantity + 1)}>
                    <Plus className="w-5 h-5" />
                  </button>
                </div>
              </section>

              {/* On a phone the price and the button stay at the bottom of the screen */}
              <div className="order-last lg:order-none sticky bottom-0 z-20 lg:static -mx-4 sm:-mx-6 lg:mx-0 px-4 sm:px-6 lg:px-0 pt-3 lg:pt-0 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:pb-0 bg-sheet lg:bg-transparent flex items-center lg:items-stretch lg:flex-col justify-between gap-3">
                <p className="font-display text-3xl min-[360px]:text-4xl lg:text-5xl leading-none font-black tabular-nums text-title" aria-live="polite">{quote ? formatPrice(quote.totalCost) : '…'}</p>
                <button type="button" onClick={() => void startCheckout()} disabled={!quote || !size} className="group btn btn-main !px-5 min-[360px]:!px-7">
                  {english ? 'Order and pay' : 'Type a name first'}
                  {english && <ArrowRight className="w-5 h-5 transition-transform group-hover:translate-x-1" />}
                </button>
              </div>
            </div>

            <section className="lg:col-span-full lg:order-last grid lg:grid-cols-[auto_minmax(0,1fr)] gap-x-14 gap-y-6 pb-8 lg:pb-0">
              <dl className="grid grid-cols-2 sm:grid-cols-4 lg:flex gap-x-9 gap-y-4">
                {[
                  [ready ? 'Width' : 'Width, about', measure(size?.width)],
                  [ready ? 'Height' : 'Height, about', measure(size?.height)],
                  [ready ? 'Depth' : 'Depth, about', measure(size?.depth)],
                  ['Filament', filament]
                ].map(([label, value]) => (
                  <div key={label}>
                    <dt className="text-sm text-muted">{label}</dt>
                    <dd className="font-display text-2xl leading-tight font-extrabold whitespace-nowrap tabular-nums">{english || label === 'Filament' ? value : '…'}</dd>
                  </div>
                ))}
              </dl>
              <div className="space-y-1.5 text-sm text-muted max-w-[96ch]">
                <a href="#designs" className="group link !text-base !pt-0">
                  Or pick a name from our list
                  <ArrowDown className="w-4 h-4 transition-transform group-hover:translate-y-0.5" />
                </a>
                {english && (
                  <p aria-live="polite">
                    {ready
                      ? 'This is the finished design, in the colours you picked.'
                      : 'This is a close preview of your sign. We finish every new name by hand, so the lettering and spacing can change a little. We send you the final design to approve before we print.'}
                  </p>
                )}
                {english && automatic?.bySound && !changedArabic && <p className="text-title">We wrote the Arabic from the sound of the name. Please check it before you order.</p>}
                <p>
                  Only colours that can be printed together can be picked. Screen colours can differ a little from the real thing. Delivery is added at checkout, or collect it for free.
                </p>
              </div>
            </section>
          </div>
        </div>
      </div>

      <section id="designs" className="day pt-14 lg:pt-24 pb-16 lg:pb-28">
        <div className="wrap pb-8 lg:pb-14">
          <h2 className="display-1">Pick a name</h2>
          <p className="mt-3 lg:mt-5 text-lg lg:text-xl text-muted">Start from one of these, then change the colours to yours.</p>
        </div>
        <NameColumns>
          {(design) => (
            <button type="button" onClick={() => showDesign(design)} aria-pressed={listed?.slug === design.slug} className="group block w-full">
              <NameTile name={design} active={listed?.slug === design.slug} />
            </button>
          )}
        </NameColumns>
      </section>
    </>
  )
}

export default function NameSignPage() {
  const [paymentReturn] = useState(getPaymentReturn)
  if (!paymentReturn) return <Designer />
  return (
    <Suspense fallback={<p className="py-24 text-center text-muted">Loading...</p>}>
      <PaymentReturn info={paymentReturn} backTo={PAGE} />
    </Suspense>
  )
}
