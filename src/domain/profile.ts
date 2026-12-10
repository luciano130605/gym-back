/** Perfil del socio: datos personales, apto físico, avisos, pausa y baja. */
import { DAY, startOfDay } from './gym.js'
import type { NotifPrefs } from './types.js'

export const DEFAULT_NOTIF: NotifPrefs = { fee: true, classes: true, news: false, feeDays: 3, classMins: 60, quiet: true }

// ---------- datos ----------

/** "1155550142" → "11 5555 0142" (celulares de CABA/GBA; otros quedan en bloques). */
export function formatPhone(v: string) {
  const n = v.replace(/\D/g, '').slice(0, 13)
  if (n.length <= 2) return n
  if (n.length <= 6) return `${n.slice(0, 2)} ${n.slice(2)}`
  return `${n.slice(0, 2)} ${n.slice(2, 6)} ${n.slice(6)}`
}
export const validPhone = (v: string) => /^\d{10,13}$/.test(v.replace(/\D/g, ''))

/** "15041998" → "15/04/1998" mientras se escribe. */
export function formatBirthInput(v: string) {
  const n = v.replace(/\D/g, '').slice(0, 8)
  if (n.length > 4) return `${n.slice(0, 2)}/${n.slice(2, 4)}/${n.slice(4)}`
  if (n.length > 2) return `${n.slice(0, 2)}/${n.slice(2)}`
  return n
}
/** "15/04/1998" → "1998-04-15" o null si la fecha no existe. */
export function parseDate(v: string): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(v)
  if (!m) return null
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const dt = new Date(y, mo - 1, d)
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null
  return `${m[3]}-${m[2]}-${m[1]}`
}
/** Nacimiento: fecha válida y entre 12 y 100 años. */
export function parseBirth(v: string, now = Date.now()): string | null {
  const iso = parseDate(v)
  if (!iso) return null
  const age = ageOn(iso, now)
  return age < 12 || age > 100 ? null : iso
}
export const birthToInput = (iso?: string) => (iso ? iso.split('-').reverse().join('/') : '')
export function ageOn(iso: string, now = Date.now()) {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number]
  const t = new Date(now)
  let age = t.getFullYear() - y
  if (t.getMonth() + 1 < m || (t.getMonth() + 1 === m && t.getDate() < d)) age--
  return age
}

// ---------- apto físico ----------

export type MedicalState = { kind: 'none' } | { kind: 'ok' | 'soon' | 'expired'; days: number }
/** Vale un año desde que lo emiten. Avisa 30 días antes. */
export function medicalStatus(m: { until: number } | undefined, now = Date.now()): MedicalState {
  if (!m) return { kind: 'none' }
  const days = Math.ceil((startOfDay(m.until) - startOfDay(now)) / DAY)
  if (days < 0) return { kind: 'expired', days: -days }
  return { kind: days <= 30 ? 'soon' : 'ok', days }
}
/** Fecha del certificado: tiene que ser de este último año y no del futuro. */
export function validMedicalDate(v: string, now = Date.now()) {
  const iso = parseDate(v)
  if (!iso) return null
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number]
  const t = new Date(y, m - 1, d).getTime()
  return t <= now && t > startOfDay(now) - 365 * DAY ? iso : null
}
export function medicalUntil(issuedIso: string) {
  const [y, m, d] = issuedIso.split('-').map(Number) as [number, number, number]
  return new Date(y + 1, m - 1, d).getTime()
}

// ---------- pausa y baja ----------

export const PAUSES = [
  { days: 14, label: '2 semanas' },
  { days: 30, label: '1 mes' },
  { days: 60, label: '2 meses' },
] as const

export const CANCEL_REASONS = ['Me queda caro', 'No me dan los horarios', 'Me mudo', 'Estoy lesionado/a', 'Me cambio a otro gym', 'Otro motivo'] as const

// ---------- ayuda ----------

export const RULES: { title: string; text: string }[] = [
  { title: 'Toalla siempre', text: 'Usala en bancos y colchonetas. Si te la olvidás, en recepción tenemos.' },
  { title: 'Devolvé lo que usás', text: 'Discos, mancuernas y barras vuelven a su lugar. El que viene atrás te lo agradece.' },
  { title: 'Compartí las máquinas', text: 'Entre series dejá que otro haga la suya. En hora pico, máximo 20 min por máquina.' },
  { title: 'Entrá con el QR', text: 'El pase es personal. Si alguien entra con el tuyo, se suspende la cuenta.' },
  { title: 'Lockers del día', text: 'Se vacían al cierre. Traé tu candado; lo que quede va a objetos perdidos.' },
  { title: 'Menores de 16', text: 'Pueden entrenar con autorización firmada de un adulto y acompañados.' },
  { title: 'Apto físico al día', text: 'Lo pide la ley: uno por año. Lo subís desde tu perfil.' },
  { title: 'Buena onda', text: 'Nada de gritos, golpes de discos ni videos de otros socios sin permiso.' },
]

export const FAQ: { q: string; a: string }[] = [
  { q: '¿Puedo traer a un amigo?', a: 'Sí: con tu link de "Traé un amigo" entrena una semana gratis. Si se anota, vos tenés 10% off.' },
  { q: '¿Qué pasa si pago tarde?', a: 'El QR deja de abrir la puerta el día que vence. Apenas pagás, se habilita de nuevo.' },
  { q: '¿Puedo pausar la cuota?', a: 'Sí, hasta 2 meses por año. Desde Perfil → Pausar membresía. La fecha de vencimiento se corre esos días.' },
  { q: '¿Hay duchas y vestuarios?', a: 'Sí, con agua caliente, secadores y lockers del día.' },
  { q: '¿Tienen estacionamiento?', a: 'No propio, pero hay uno a media cuadra con 20% off mostrando el QR.' },
  { q: '¿Cómo cancelo una clase?', a: 'Desde Clases o Tus clases tocás Cancelar. Si faltás 3 veces sin avisar, no podés reservar por una semana.' },
  { q: '¿Hay profe en sala?', a: 'Siempre hay un profe en musculación para armar tu rutina o corregir la técnica.' },
]
