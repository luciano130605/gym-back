import type { Account, GymClass, Plan, PlanId } from './types.js'

export const DAY = 86_400_000

export const PLANS: Plan[] = [
  { id: 'free', name: 'Pase libre', desc: 'Musculación + todas las clases', price: 42000 },
  { id: 'gym', name: 'Musculación', desc: 'Sala de máquinas todo el día', price: 32000 },
  { id: 'classes', name: 'Solo clases', desc: '3 clases por semana', price: 28000 },
]
export const planOf = (id: PlanId) => PLANS.find((p) => p.id === id)!

export const CAPACITY = 60
export const money = (n: number) => `$${Math.round(n).toLocaleString('es-AR')}`
export const moneyShort = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toLocaleString('es-AR', { maximumFractionDigits: 1 })}M` : n >= 1e3 ? `$${Math.round(n / 1e3)}k` : money(n))
export const uid = () => Math.random().toString(36).slice(2, 10)
export const startOfDay = (t: number) => {
  const d = new Date(t)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}
export const dayKey = (t: number) => {
  const d = new Date(t)
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`
}
export const MONTHS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre']
export const fmtDate = (t: number) => new Date(t).toLocaleDateString('es-AR', { day: 'numeric', month: 'long' })
/** "1 de diciembre de 2027" */
export const fmtLongDate = (t: number) => new Date(t).toLocaleDateString('es-AR', { day: 'numeric', month: 'long', year: 'numeric' })
export const clock = (t: number) => new Date(t).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false })

/** Días que faltan para que venza (negativo si ya venció). */
export const daysLeft = (acc: Pick<Account, 'dueAt'>, now: number) => Math.ceil((startOfDay(acc.dueAt) - startOfDay(now)) / DAY)
/** Está pausada justo ahora. */
export const isPaused = (acc: Pick<Account, 'pause'>, now: number) => !!acc.pause && now >= acc.pause.from && now < acc.pause.until
/** Puede entrar: cuota al día y sin pausa. */
export const isActive = (acc: Pick<Account, 'dueAt' | 'pause'>, now: number) => daysLeft(acc, now) >= 0 && !isPaused(acc, now)

/** Lunes de esta semana a las 0 h. */
export const weekStart = (now: number) => {
  const d = new Date(startOfDay(now))
  const wd = (d.getDay() + 6) % 7
  return d.getTime() - wd * DAY
}
/** Qué días de esta semana (L..D) vino. */
export function weekDays(visits: number[], now: number): boolean[] {
  const ws = weekStart(now)
  const out = Array<boolean>(7).fill(false)
  for (const v of visits) {
    const i = Math.floor((v - ws) / DAY)
    if (i >= 0 && i < 7) out[i] = true
  }
  return out
}

/** Número de socio de 4 cifras, estable para cada cuenta. */
export const memberNo = (id: string) => (/^\d+$/.test(id) ? id : String(1000 + Math.floor(seeded(id) * 9000)))

/* ---------- grilla de clases ---------- */

const SLOTS: { h: number; m: number; name: string; coach: string; room: string; minutes: number; capacity: number }[] = [
  { h: 8, m: 0, name: 'Funcional', coach: 'Nico', room: 'Sala 2', minutes: 50, capacity: 20 },
  { h: 9, m: 30, name: 'Yoga', coach: 'Flor', room: 'Sala 1', minutes: 60, capacity: 15 },
  { h: 18, m: 30, name: 'Funcional', coach: 'Nico', room: 'Sala 2', minutes: 50, capacity: 20 },
  { h: 19, m: 30, name: 'Spinning', coach: 'Lau', room: 'Sala 3', minutes: 45, capacity: 18 },
  { h: 20, m: 0, name: 'Yoga', coach: 'Flor', room: 'Sala 1', minutes: 60, capacity: 15 },
  { h: 21, m: 0, name: 'Cross', coach: 'Nico', room: 'Sala 2', minutes: 50, capacity: 16 },
]

/** número estable a partir de un texto (para que los cupos no salten al recargar) */
function seeded(s: string) {
  let h = 2166136261
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  return (h >>> 0) / 4294967295
}

/** Clases de hoy en adelante (lunes a sábado). Se reservan hasta 48 h antes. */
export function schedule(now: number, days = 6): GymClass[] {
  const out: GymClass[] = []
  for (let d = 0, added = 0; added < days; d++) {
    const day = startOfDay(now) + d * DAY
    const open = hoursFor(day).hours
    if (!open) continue // domingo o feriado: cerrado
    added++
    for (const s of SLOTS) {
      const start = day + (s.h * 60 + s.m) * 60_000
      if (start + s.minutes * 60_000 < now) continue
      // solo las clases que entran en el horario de ese día (ej. 24/12 cierra a las 14)
      if (s.h + s.m / 60 < open[0] || s.h + s.m / 60 + s.minutes / 60 > open[1]) continue
      const id = `${dayKey(day)}-${s.h}${s.m}`
      const r = seeded(id)
      const taken = Math.min(s.capacity, Math.round(s.capacity * (0.35 + r * 0.75)))
      out.push({ id, name: s.name, coach: s.coach, room: s.room, start, minutes: s.minutes, capacity: s.capacity, taken, locked: start - now > 2 * DAY })
    }
  }
  return out
}

/** Gente adentro por hora (8 a 22 h) para el panel del dueño. */
export function hourly(now: number) {
  const hours = Array.from({ length: 15 }, (_, i) => 8 + i)
  const curve = [12, 22, 18, 10, 8, 10, 15, 26, 40, 52, 46, 34, 26, 18, 8]
  const h = new Date(now).getHours()
  return hours.map((hr, i) => ({ hour: hr, avg: curve[i]!, today: hr < h ? Math.round(curve[i]! * (0.85 + seeded(`${dayKey(now)}-${hr}`) * 0.35)) : hr === h ? null : undefined }))
}
export function insideNow(now: number) {
  const h = new Date(now).getHours()
  const row = hourly(now).find((x) => x.hour === h)
  if (!row) return 0
  const m = new Date(now).getMinutes()
  return Math.max(0, Math.round(row.avg * (0.9 + 0.2 * Math.sin(m / 5))))
}

/** Días del mes (de `month` de `year`) en los que vino. */
export function monthVisits(visits: number[], year: number, month: number) {
  const set = new Set<number>()
  for (const v of visits) {
    const d = new Date(v)
    if (d.getFullYear() === year && d.getMonth() === month) set.add(d.getDate())
  }
  return set
}

/** Grilla de un mes que empieza en lunes: null para los huecos. */
export function monthGrid(year: number, month: number) {
  const first = new Date(year, month, 1)
  const offset = (first.getDay() + 6) % 7
  const days = new Date(year, month + 1, 0).getDate()
  const cells: (number | null)[] = [...Array<null>(offset).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)]
  while (cells.length % 7) cells.push(null)
  return cells
}

/** Código del pase: cambia cada 30 s para que no sirva una captura de pantalla. */
export const passToken = (id: string, now: number) => `${id}.${Math.floor(now / 30_000).toString(36)}`

/* ---------- horario del gimnasio ---------- */

/** Horario por día de la semana (0 = domingo). null = cerrado. Horas en formato 24 h (puede tener medias: 9.5 = 9:30). */
export const HOURS: (readonly [number, number] | null)[] = [null, [7, 23], [7, 23], [7, 23], [7, 23], [7, 22], [9, 20]]

/** Días especiales (mes 1–12, día): feriados y fiestas. */
export const SPECIAL: Record<string, { hours: readonly [number, number] | null; note: string }> = {
  '12-24': { hours: [7, 14], note: 'Nochebuena' },
  '12-25': { hours: null, note: 'Navidad' },
  '12-31': { hours: [7, 14], note: 'Fin de año' },
  '1-1': { hours: null, note: 'Año nuevo' },
}

export const hhmm = (h: number) => `${Math.floor(h)}:${h % 1 ? String(Math.round((h % 1) * 60)).padStart(2, '0') : '00'}`

/** Horario de un día concreto (con los especiales aplicados). */
export function hoursFor(t: number) {
  const d = new Date(t)
  const sp = SPECIAL[`${d.getMonth() + 1}-${d.getDate()}`]
  return sp ? { hours: sp.hours, note: sp.note } : { hours: HOURS[d.getDay()] ?? null, note: '' }
}

/** Si está abierto ahora y qué pasa después ("cierra a las 23", "abre mañana a las 7"…). */
export function openStatus(now: number): { open: boolean; soon: boolean; text: string } {
  const d = new Date(now)
  const h = d.getHours() + d.getMinutes() / 60
  const today = hoursFor(now).hours
  if (today && h >= today[0] && h < today[1]) {
    const soon = today[1] - h <= 1
    return { open: true, soon, text: `Abierto · cierra a las ${hhmm(today[1])}` }
  }
  if (today && h < today[0]) return { open: false, soon: today[0] - h <= 1, text: `Cerrado · abre hoy a las ${hhmm(today[0])}` }
  for (let i = 1; i <= 7; i++) {
    const n = hoursFor(startOfDay(now) + i * DAY).hours
    if (n) {
      const when = i === 1 ? 'mañana' : new Date(startOfDay(now) + i * DAY).toLocaleDateString('es-AR', { weekday: 'long' })
      return { open: false, soon: false, text: `Cerrado · abre ${when} a las ${hhmm(n[0])}` }
    }
  }
  return { open: false, soon: false, text: 'Cerrado' }
}

/* ---------- ficha de cada clase ---------- */

export interface ClassInfo {
  desc: string
  intensity: 1 | 2 | 3
  bring: string[]
  color: string
}
export const CLASS_INFO: Record<string, ClassInfo> = {
  Funcional: { desc: 'Circuito con peso del cuerpo, kettlebells y cajones. Trabajás todo el cuerpo en estaciones de 40 segundos.', intensity: 2, bring: ['Toalla', 'Agua', 'Zapatillas'], color: '#2D3BFF' },
  Spinning: { desc: 'Bici fija con música a todo volumen: subidas, sprints y bajadas. Se puede regular la carga.', intensity: 3, bring: ['Toalla', 'Agua', 'Calzas o short'], color: '#FF5B3A' },
  Yoga: { desc: 'Posturas, respiración y estiramiento para soltar el cuerpo. Sirve para todos los niveles.', intensity: 1, bring: ['Mat (hay en sala)', 'Ropa cómoda'], color: '#13854A' },
  Cross: { desc: 'Entrenamiento de alta intensidad con barras, sogas y remo. El WOD del día se escribe en la pizarra.', intensity: 3, bring: ['Toalla', 'Agua', 'Vendas o guantes'], color: '#C9A100' },
}
export const COACHES: Record<string, { full: string; bio: string; color: string }> = {
  Nico: { full: 'Nicolás Ferreyra', bio: 'Prof. de Educación Física · 8 años en Fierro', color: '#2D3BFF' },
  Flor: { full: 'Florencia Sosa', bio: 'Instructora de yoga certificada', color: '#13854A' },
  Lau: { full: 'Laura Benítez', bio: 'Instructora de ciclismo indoor', color: '#FF5B3A' },
}

/** Socios de muestra para "quiénes van" (estables por clase). */
export function attendees(id: string, n: number) {
  const names = ['MG', 'JP', 'CL', 'AR', 'VS', 'TH', 'MC', 'FA', 'LD', 'PR', 'RB', 'SM']
  const off = Math.floor(seeded(id) * names.length)
  return Array.from({ length: Math.min(n, names.length) }, (_, i) => names[(off + i) % names.length]!)
}

/** Archivo .ics para agregar la clase al calendario del celu, con aviso 1 hora antes. */
export function classIcs(c: Pick<GymClass, 'id' | 'name' | 'coach' | 'room' | 'start' | 'minutes'>) {
  const f = (t: number) => new Date(t).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Fierro Gym//Clases//ES',
    'BEGIN:VEVENT',
    `UID:${c.id}@fierro.gym`,
    `DTSTAMP:${f(c.start)}`,
    `DTSTART:${f(c.start)}`,
    `DTEND:${f(c.start + c.minutes * 60_000)}`,
    `SUMMARY:${c.name} con ${c.coach}`,
    `LOCATION:Fierro Gym · ${c.room}`,
    'BEGIN:VALARM',
    'TRIGGER:-PT1H',
    'ACTION:DISPLAY',
    `DESCRIPTION:${c.name} en 1 hora`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n')
}

/** Tiempo que falta en palabras: "12 min", "2 h 5 min", "mañana a las 8:00". */
export function startsIn(start: number, now: number) {
  const m = Math.round((start - now) / 60_000)
  if (m <= 0) return 'ahora'
  if (m < 60) return `${m} min`
  if (m < 24 * 60 && new Date(start).getDate() === new Date(now).getDate()) return `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`
  const days = Math.round((startOfDay(start) - startOfDay(now)) / DAY)
  return `${days === 1 ? 'mañana' : new Date(start).toLocaleDateString('es-AR', { weekday: 'long' })} a las ${clock(start)}`
}
