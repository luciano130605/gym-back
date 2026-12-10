/**
 * Pase de entrada: el QR lleva "socio.ventana.firma".
 * La firma es HMAC-SHA256(passKey, "socio.ventana") y la ventana cambia cada 30 s,
 * así que una captura de pantalla deja de servir enseguida y nadie puede armar un QR ajeno
 * sin la clave (que solo tienen el socio y el back).
 * El mismo archivo se usa en la app (para dibujar el QR) y en el back (para validarlo).
 */
import { hmac } from '@noble/hashes/hmac.js'
import { sha256 } from '@noble/hashes/sha2.js'

export const PASS_WINDOW = 30_000
const enc = new TextEncoder()

const sign = (key: string, msg: string) =>
  Array.from(hmac(sha256, enc.encode(key), enc.encode(msg)).slice(0, 8), (b) => b.toString(16).padStart(2, '0')).join('')

export const passWindow = (now: number) => Math.floor(now / PASS_WINDOW)

export function passToken(id: string, key: string, now: number) {
  const w = passWindow(now).toString(36)
  return `${id}.${w}.${sign(key, `${id}.${w}`)}`
}

/** Saca el socio de un QR (acepta "fierro://pase/..." o el token solo). */
export function parsePass(raw: string): { id: string; window: number; sig: string } | null {
  const t = raw.trim().replace(/^fierro:\/\/pase\//, '')
  const m = /^([A-Za-z0-9_-]{1,40})\.([0-9a-z]{1,12})\.([0-9a-f]{16})$/.exec(t)
  if (!m) return null
  return { id: m[1]!, window: parseInt(m[2]!, 36), sig: m[3]! }
}

/** Válido si la firma coincide y la ventana es la actual o la anterior/siguiente (relojes desfasados). */
export function verifyPass(raw: string, key: string, now: number) {
  const p = parsePass(raw)
  if (!p) return false
  if (Math.abs(p.window - passWindow(now)) > 1) return false
  const w = p.window.toString(36)
  return timingSafeEqual(sign(key, `${p.id}.${w}`), p.sig)
}

function timingSafeEqual(a: string, b: string) {
  if (a.length !== b.length) return false
  let d = 0
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return d === 0
}
