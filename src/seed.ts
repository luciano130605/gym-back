/** Socios de ejemplo para que el panel no arranque vacío. Solo corre si la base está vacía. */
import { hashPassword, newPassKey } from './auth.js'
import { DAY, MONTHS, startOfDay } from './domain/gym.js'
import { demoAccount } from './domain/initial.js'
import type { Account, PlanId } from './domain/types.js'
import type { Store } from './store.js'

const PEOPLE: [string, string, PlanId, number, string][] = [
  ['Juan Pérez', 'juan', 'gym', -5, '1155501001'],
  ['Caro López', 'caro', 'free', 1, '1155501002'],
  ['Martín Díaz', 'martin', 'gym', -12, '1155501003'],
  ['Lucía Gómez', 'lucia', 'classes', 14, '1155501004'],
  ['Pablo Ruiz', 'pablo', 'free', -2, '1155501005'],
  ['Agus Romero', 'agus', 'gym', 22, '1155501006'],
  ['Vicky Sosa', 'vicky', 'free', -30, '1155501007'],
  ['Tomás Herrera', 'tomas', 'gym', 3, '1155501008'],
  ['Meli Castro', 'meli', 'classes', 18, '1155501009'],
  ['Fede Álvarez', 'fede', 'free', 0, '1155501010'],
  ['Romi Benítez', 'romi', 'gym', 9, '1155501011'],
  ['Nacho Funes', 'nacho', 'free', 27, '1155501012'],
]

export async function seed(store: Store, now = Date.now()) {
  if ((await store.all()).length) return false
  const today = startOfDay(now)
  const m = new Date(now).getMonth()

  const sofi = demoAccount(now)
  await store.save({ ...sofi, ...(await hashPassword('fierro123')), passKey: newPassKey(), phone: '1155550142' })

  let i = 0
  for (const [name, slug, planId, due, phone] of PEOPLE) {
    i++
    const id = String(1000 + i)
    // visitas: más seguido los que están al día; algunos entraron hace un rato (gente adentro)
    const visits = Array.from({ length: 20 + i * 3 }, (_, k) => today - (k + 1) * (1.5 + (i % 3)) * DAY + (8 + ((i + k) % 12)) * 3600e3).reverse()
    if (due >= 0 && i % 2) visits.push(now - (10 + i * 7) * 60e3)
    const acc: Account = {
      id,
      name,
      email: `${slug}@fierro.gym`,
      ...(await hashPassword(Math.random().toString(36))),
      passKey: newPassKey(),
      planId,
      dueAt: today + due * DAY,
      visits,
      payments: [{ id: `p${id}a`, label: MONTHS[(m + 11) % 12]!, amount: 32000, method: i % 2 ? 'transfer' : 'cash', at: today - (30 - due) * DAY, status: 'ok' }],
      bookings: [],
      waitlist: [],
      weekGoal: 3,
      createdAt: today - (60 + i * 20) * DAY,
      phone,
    }
    // un comprobante esperando y alguien que va a pagar en efectivo
    if (slug === 'juan') acc.payments.unshift({ id: 'p1001r', label: MONTHS[m]!, amount: 32000, method: 'transfer', at: now - 3 * 3600e3, status: 'review', proof: 'comprobante-galicia.jpg' })
    if (slug === 'pablo') acc.payments.unshift({ id: 'p1005c', label: MONTHS[m]!, amount: 37800, method: 'cash', at: now - 26 * 3600e3, status: 'cash', code: 'FG-1005-K7PQ' })
    if (slug === 'meli') acc.pause = { from: today - 4 * DAY, until: today + 10 * DAY }
    await store.save(acc)
  }
  return true
}
