/** Cobro de la cuota: datos para transferir, descuento en efectivo y ayuda para cargar la tarjeta. */

export const BANK = {
  alias: 'FIERRO.GYM.PALERMO',
  cbu: '0070999030004123456781',
  holder: 'Fierro Gym SRL',
  cuit: '30-71234567-8',
  bank: 'Banco Galicia',
}

/** WhatsApp del gimnasio para mandar comprobantes (demo). */
export const GYM_WHATSAPP = '5491155550142'

/** Descuento por pagar en efectivo en recepción. */
export const CASH_OFF = 0.1
export const cashPrice = (price: number) => Math.round((price * (1 - CASH_OFF)) / 100) * 100

export function whatsappLink(text: string, phone = GYM_WHATSAPP) {
  return `https://wa.me/${phone}?text=${encodeURIComponent(text)}`
}

/** Código corto para pagar en recepción, ej. "FG-1042-7Q3K". */
export function cashCode(memberNo: string, seed = Date.now()) {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let n = Math.abs(Math.floor(seed)) || 1
  let out = ''
  for (let i = 0; i < 4; i++) {
    out += abc[n % abc.length]
    n = Math.floor(n / abc.length) + i * 7919
  }
  return `FG-${memberNo}-${out}`
}

// ---------- tarjeta ----------

export type Brand = 'visa' | 'master' | 'amex' | 'naranja' | 'cabal' | 'unknown'

export const BRAND_NAME: Record<Brand, string> = { visa: 'Visa', master: 'Mastercard', amex: 'American Express', naranja: 'Naranja', cabal: 'Cabal', unknown: 'Tarjeta' }

export function cardBrand(num: string): Brand {
  const n = num.replace(/\D/g, '')
  if (/^589562/.test(n)) return 'naranja'
  if (/^(60420[1-9]|6042[1-9]|60435|627170|589657)/.test(n)) return 'cabal'
  if (/^3[47]/.test(n)) return 'amex'
  if (/^(5[0-5]|2[2-7])/.test(n)) return 'master'
  if (/^4/.test(n)) return 'visa'
  return 'unknown'
}

export const cardLength = (b: Brand) => (b === 'amex' ? 15 : 16)
export const cvvLength = (b: Brand) => (b === 'amex' ? 4 : 3)

/** "4509953566233704" → "4509 9535 6623 3704" (amex: 4-6-5). */
export function formatCard(num: string) {
  const n = num.replace(/\D/g, '').slice(0, 19)
  if (cardBrand(n) === 'amex') return [n.slice(0, 4), n.slice(4, 10), n.slice(10, 15)].filter(Boolean).join(' ')
  return n.replace(/(.{4})/g, '$1 ').trim()
}

/** Chequeo de Luhn: detecta números mal tipeados. */
export function luhn(num: string) {
  const n = num.replace(/\D/g, '')
  if (n.length < 13) return false
  let sum = 0
  for (let i = 0; i < n.length; i++) {
    let d = Number(n[n.length - 1 - i])
    if (i % 2) {
      d *= 2
      if (d > 9) d -= 9
    }
    sum += d
  }
  return sum % 10 === 0
}

/** "0729" o "07/29" → "07/29" mientras se escribe. */
export function formatExpiry(v: string) {
  const n = v.replace(/\D/g, '').slice(0, 4)
  return n.length > 2 ? `${n.slice(0, 2)}/${n.slice(2)}` : n
}

export function validExpiry(v: string, now = Date.now()) {
  const m = /^(\d{2})\/(\d{2})$/.exec(v)
  if (!m) return false
  const month = Number(m[1])
  const year = 2000 + Number(m[2])
  if (month < 1 || month > 12) return false
  const d = new Date(now)
  return year > d.getFullYear() || (year === d.getFullYear() && month >= d.getMonth() + 1)
}

export function validateCard(c: { number: string; expiry: string; cvv: string; name: string; dni: string }, now = Date.now()) {
  const brand = cardBrand(c.number)
  const digits = c.number.replace(/\D/g, '')
  const e: Partial<Record<'number' | 'expiry' | 'cvv' | 'name' | 'dni', string>> = {}
  if (digits.length !== cardLength(brand) || !luhn(digits)) e.number = 'Revisá el número de la tarjeta'
  if (!validExpiry(c.expiry, now)) e.expiry = 'Vencimiento inválido'
  if (c.cvv.replace(/\D/g, '').length !== cvvLength(brand)) e.cvv = `Son ${cvvLength(brand)} números`
  if (c.name.trim().split(/\s+/).length < 2) e.name = 'Nombre y apellido, como en la tarjeta'
  if (!/^\d{7,8}$/.test(c.dni.replace(/\D/g, ''))) e.dni = 'DNI de 7 u 8 números'
  return e
}
