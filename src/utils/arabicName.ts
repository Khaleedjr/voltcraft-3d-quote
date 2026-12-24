import { findArabic, names as finished } from '../data/names'
import { AFTER_ABDUL, ARABIC_NAMES, BEFORE_DEEN } from '../data/arabicNames'

export interface ArabicSpelling {
  arabic: string
  /** True when the name isn't in our list, so its Arabic was worked out from the sound. */
  bySound: boolean
}

const lettersOnly = (value: string): string => value.toLowerCase().replace(/[^a-z]/g, '')

/** Brings different English spellings of one name together: Khadeejah, Khadija and Khadijjah all become "khadija". */
const loosen = (name: string): string =>
  name
    .replace(/ph/g, 'f')
    .replace(/ck|q/g, 'k')
    .replace(/oo|ou/g, 'u')
    .replace(/ee/g, 'i')
    .replace(/[ae]y/g, 'ai')
    .replace(/ei/g, 'ai')
    .replace(/aw/g, 'au')
    .replace(/(.)\1+/g, '$1')
    .replace(/([aeiou])h$/, '$1')

interface NameList {
  exact: Map<string, string>
  loose: Map<string, string>
}

const readList = (text: string): NameList => {
  const list: NameList = { exact: new Map(), loose: new Map() }
  for (const line of text.trim().split('\n')) {
    const [arabic, spellings] = line.split(':')
    if (!spellings) continue
    for (const spelling of spellings.split(',').map(lettersOnly)) {
      if (!list.exact.has(spelling)) list.exact.set(spelling, arabic)
      if (!list.loose.has(loosen(spelling))) list.loose.set(loosen(spelling), arabic)
    }
  }
  return list
}

const names = readList(
  finished.map((name) => `${name.arabic}: ${[name.english, ...(name.otherSpellings ?? [])]}`).join('\n') + ARABIC_NAMES
)
const afterAbdul = readList(AFTER_ABDUL)
const beforeDeen = readList(BEFORE_DEEN)

const search = (name: string, { exact, loose }: NameList): string | undefined => {
  const key = loosen(name)
  const found = exact.get(name) ?? loose.get(key)
  if (found || key.length < 5) return found
  // Endings added in Hausa and Yoruba: Kabiru is Kabir, Rasheedat is Rasheeda.
  if (/[^aeiou]u$/.test(key)) return loose.get(key.slice(0, -1))
  if (/at$/.test(key)) return loose.get(key.slice(0, -1))
  if (/atu$/.test(key)) return loose.get(key.slice(0, -2))
  return undefined
}

const findWord = (word: string): string | undefined => {
  const known = findArabic(word) ?? search(word, names)
  if (known) return known

  const servant = word.match(/^abd(?:u|e|a|ou)?[lrsnztd]?[- ]?(.{2,})$/)
  if (servant) {
    // "Abdurrazaq" and "Abdussalam" double the next letter in place of the "l".
    const rest = servant[1]
    const name = [rest, word.replace(/^abd(?:u|e|a|ou)/, ''), word.replace(/^abd(?:ul|el|al|oul)/, '')]
      .map((part) => search(part, afterAbdul))
      .find(Boolean)
    if (name) return `عبد ${name}`
  }

  const faith = word.match(/^(.{2,}?)(?:[aeiou]?d?)(?:deen|din|dine|dden|ddin)$/)
  if (faith) {
    const first = search(faith[1], beforeDeen) ?? search(word.replace(/(?:deen|din|dine)$/, ''), beforeDeen)
    if (first) return `${first} الدين`
  }

  // Many people go by the second half alone: Razaq for Abdulrazaq.
  return word.length >= 4 && !word.startsWith('l') ? search(word, afterAbdul)?.replace(/^ال/, '') : undefined
}

const SOUNDS: Record<string, string> = {
  tch: 'تش', sch: 'ش', ch: 'تش', sh: 'ش', kh: 'خ', gh: 'غ', th: 'ث', dh: 'ذ', ph: 'ف', ck: 'ك', dj: 'ج', wh: 'و', qu: 'كو',
  aa: 'ا', ee: 'ي', ii: 'ي', oo: 'و', ou: 'و', uu: 'و', oa: 'و', ei: 'ي', ey: 'ي', yi: 'ي', iy: 'ي', wu: 'و', uw: 'و',
  a: 'ا', b: 'ب', d: 'د', e: 'ي', f: 'ف', g: 'غ', h: 'ه', i: 'ي', j: 'ج', k: 'ك', l: 'ل', m: 'م', n: 'ن', o: 'و', p: 'ب',
  q: 'ق', r: 'ر', s: 'س', t: 'ت', u: 'و', v: 'ف', w: 'و', x: 'كس', y: 'ي', z: 'ز'
}

/** Writes a name the way it sounds, as Arabic newspapers do with names from other languages. */
const soundOut = (word: string): string => {
  const name = word
    .replace(/ck/g, 'k')
    .replace(/([^aeiou])\1+/g, '$1')
    .replace(/c(?=[eiy])/g, 's')
    .replace(/c(?!h)/g, 'k')
    .replace(/^x/, 'z')
    .replace(/ah$/, 'a')
    .replace(/ie$/, 'i')
    .replace(/(.)wo$/, '$1o')

  let arabic = ''
  let at = 0
  // A word can't open with a long vowel on its own; it needs a hamza to sit on.
  const opening = name.match(/^(aa|a|e+|i+|o+u?|u+)/)?.[0]
  if (opening) {
    at = opening.length
    if (opening === 'aa') arabic = 'آ'
    else if (opening === 'a') arabic = 'أ'
    else if (/^[ou]/.test(opening)) arabic = 'أو'
    else arabic = /^[ei][nmls][^aeiouy]/.test(name) ? 'إ' : 'إي'
  }
  while (at < name.length) {
    const size = [3, 2, 1].find((n) => SOUNDS[name.slice(at, at + n)])
    if (!size) {
      at += 1
      continue
    }
    arabic += SOUNDS[name.slice(at, at + size)]
    at += size
  }
  return arabic
}

/** The Arabic for any English name: from our lists when we know it, otherwise by its sound. */
export const toArabic = (english: string): ArabicSpelling | null => {
  const whole = lettersOnly(english)
  if (!whole) return null
  const known = findArabic(english) ?? findWord(whole)
  if (known) return { arabic: known, bySound: false }

  // "Abdul Aziz" is one name, and "Al" joins the word after it.
  const words = english
    .toLowerCase()
    .replace(/\b(abd(?:ul|ur|us|el)?)[\s-]+/g, '$1')
    .split(/[\s-]+/)
    .map(lettersOnly)
    .filter(Boolean)
  const parts = words.map((word) => {
    const found = findWord(word)
    return { arabic: found ?? soundOut(word), bySound: !found }
  })
  return { arabic: parts.map((part, i) => (words[i] === 'al' && parts[i + 1] ? 'ال' : `${part.arabic} `)).join('').trim(), bySound: parts.some((part) => part.bySound) }
}
