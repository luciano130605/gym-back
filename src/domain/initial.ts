import { DAY, MONTHS, startOfDay, uid, weekStart } from './gym.js'
import type { Account, AppState, Member } from './types.js'

export const DEMO_EMAIL = 'sofi@fierro.gym'
export const DEMO_PASSWORD = 'fierro123'

export function demoAccount(now = Date.now()): Account {
  const ws = weekStart(now)
  const today = startOfDay(now)
  // vino lunes, miércoles y jueves de esta semana (los que ya pasaron)
  const visits = [0, 2, 3].map((d) => ws + d * DAY + 19 * 3600e3).filter((t) => t < today)
  const old = Array.from({ length: 96 }, (_, i) => ws - (i + 1) * 2.3 * DAY)
  const m = new Date(now).getMonth()
  return {
    id: '1042',
    name: 'Sofi',
    email: DEMO_EMAIL,
    salt: 'fierro-demo',
    passHash: 'c0ccfa03831ab968bb6fe9578a943cc47208b0a66d3da5c4a49e5be08e32e905',
    planId: 'free',
    dueAt: today + 26 * DAY,
    visits: [...old.reverse(), ...visits],
    payments: [
      { id: uid(), label: MONTHS[m]!, amount: 42000, method: 'transfer', at: today - 5 * DAY },
      { id: uid(), label: MONTHS[(m + 11) % 12]!, amount: 38000, method: 'cash', at: today - 36 * DAY },
    ],
    bookings: [],
    waitlist: [],
    weekGoal: 4,
    createdAt: today - 240 * DAY,
    invites: 3,
    joined: 1,
  }
}

const NAMES = ['Juan Pérez', 'Caro López', 'Martín Díaz', 'Lucía Gómez', 'Pablo Ruiz', 'Agus Romero', 'Vicky Sosa', 'Tomás Herrera', 'Meli Castro', 'Fede Álvarez']
export function demoMembers(now = Date.now()): Member[] {
  const today = startOfDay(now)
  const offs = [-5, 1, -12, 14, -2, 22, -30, 3, 18, -1]
  return NAMES.map((name, i) => ({ id: `m${i}`, name, dueAt: today + offs[i]! * DAY }))
}

export const initialState = (now = Date.now()): AppState => ({
  accounts: [demoAccount(now)],
  sessionId: null,
  members: demoMembers(now),
  reminded: [],
  lastCheckIn: null,
})
