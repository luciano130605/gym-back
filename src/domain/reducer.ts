import { DAY, MONTHS, isActive, planOf, startOfDay, uid } from './gym.js'
import type { Account, AppState, PayMethod, Payment, PlanId } from './types.js'
import { initialState } from './initial.js'

export type Action =
  | { type: 'auth/register'; account: Omit<Account, 'visits' | 'payments' | 'bookings' | 'waitlist' | 'weekGoal' | 'createdAt' | 'dueAt'>; now: number }
  | { type: 'auth/login'; id: string }
  | { type: 'auth/logout' }
  | { type: 'class/book'; id: string; capacity: number; taken: number }
  | { type: 'class/cancel'; id: string }
  | { type: 'class/waitlist'; id: string }
  | { type: 'fee/pay'; method: PayMethod; now: number; amount?: number; last4?: string }
  | { type: 'fee/request'; method: PayMethod; now: number; amount: number; status: 'review' | 'cash'; proof?: string; code?: string }
  | { type: 'fee/cancel'; id: string }
  | { type: 'profile/update'; patch: Partial<Pick<Account, 'name' | 'phone' | 'birth' | 'emergency' | 'medical' | 'notif'>> }
  | { type: 'auth/password'; salt: string; passHash: string }
  | { type: 'auth/delete' }
  | { type: 'member/pause'; now: number; days: number }
  | { type: 'member/resume'; now: number }
  | { type: 'member/cancel'; now: number; reason: string }
  | { type: 'member/reactivate' }
  /** demo: mover el vencimiento para ver qué pasa (0 = vence hoy, negativo = vencida) */
  | { type: 'demo/due'; now: number; days: number }
  | { type: 'fee/approve'; accountId: string; id: string; now: number }
  | { type: 'plan/set'; planId: PlanId }
  | { type: 'goal/set'; goal: number }
  | { type: 'door/checkin'; accountId: string; now: number }
  | { type: 'owner/remind'; ids: string[] }
  | { type: 'ref/share' }
  | { type: 'app/reset'; now: number }

const updateMe = (s: AppState, f: (a: Account) => Account): AppState =>
  s.sessionId ? { ...s, accounts: s.accounts.map((a) => (a.id === s.sessionId ? f(a) : a)) } : s

export function reducer(s: AppState, a: Action): AppState {
  switch (a.type) {
    case 'auth/register': {
      const acc: Account = {
        ...a.account,
        visits: [],
        payments: [],
        bookings: [],
        waitlist: [],
        weekGoal: 3,
        createdAt: a.now,
        // primer mes: vence en 7 días hasta que pague (clase de prueba)
        dueAt: startOfDay(a.now) + 7 * DAY,
      }
      return { ...s, accounts: [...s.accounts, acc], sessionId: acc.id }
    }
    case 'auth/login':
      return s.accounts.some((x) => x.id === a.id) ? { ...s, sessionId: a.id } : s
    case 'auth/logout':
      return { ...s, sessionId: null }

    case 'class/book':
      if (a.taken >= a.capacity) return s
      return updateMe(s, (m) => (m.bookings.includes(a.id) ? m : { ...m, bookings: [...m.bookings, a.id], waitlist: m.waitlist.filter((x) => x !== a.id) }))
    case 'class/cancel':
      return updateMe(s, (m) => ({ ...m, bookings: m.bookings.filter((x) => x !== a.id), waitlist: m.waitlist.filter((x) => x !== a.id) }))
    case 'class/waitlist':
      return updateMe(s, (m) => (m.waitlist.includes(a.id) ? m : { ...m, waitlist: [...m.waitlist, a.id] }))

    case 'fee/pay':
      return updateMe(s, (m) => {
        const { dueAt, label } = extend(m.dueAt, a.now)
        const p: Payment = { id: uid(), label, amount: a.amount ?? planOf(m.planId).price, method: a.method, at: a.now, status: 'ok', ...(a.last4 ? { last4: a.last4 } : {}) }
        return { ...m, dueAt, payments: [p, ...m.payments.filter((x) => isDone(x))] }
      })
    case 'fee/request':
      // queda pendiente: no extiende la cuota hasta que el gimnasio lo confirma. Reemplaza otro pendiente.
      return updateMe(s, (m) => {
        const label = extend(m.dueAt, a.now).label
        const p: Payment = { id: uid(), label, amount: a.amount, method: a.method, at: a.now, status: a.status, ...(a.proof ? { proof: a.proof } : {}), ...(a.code ? { code: a.code } : {}) }
        return { ...m, payments: [p, ...m.payments.filter((x) => isDone(x))] }
      })
    case 'fee/cancel':
      return updateMe(s, (m) => ({ ...m, payments: m.payments.filter((x) => x.id !== a.id || isDone(x)) }))
    case 'fee/approve':
      return {
        ...s,
        accounts: s.accounts.map((m) => {
          if (m.id !== a.accountId) return m
          const p = m.payments.find((x) => x.id === a.id)
          if (!p || isDone(p)) return m
          const { dueAt } = extend(m.dueAt, a.now)
          return { ...m, dueAt, payments: m.payments.map((x) => (x.id === a.id ? { ...x, status: 'ok' as const, at: a.now } : x)) }
        }),
      }
    case 'profile/update':
      return updateMe(s, (m) => ({ ...m, ...a.patch }))
    case 'auth/password':
      return updateMe(s, (m) => ({ ...m, salt: a.salt, passHash: a.passHash }))
    case 'auth/delete':
      return { ...s, accounts: s.accounts.filter((x) => x.id !== s.sessionId), sessionId: null }
    case 'member/pause':
      // la pausa arranca hoy y el vencimiento se corre esos mismos días
      return updateMe(s, (m) => {
        const from = startOfDay(a.now)
        return { ...m, pause: { from, until: from + a.days * DAY }, dueAt: m.dueAt + a.days * DAY }
      })
    case 'member/resume':
      // vuelve antes: se devuelven los días que no usó
      return updateMe(s, (m) => {
        if (!m.pause) return m
        const unused = Math.max(0, Math.ceil((m.pause.until - startOfDay(a.now)) / DAY))
        const { pause: _p, ...rest } = m
        return { ...rest, dueAt: m.dueAt - unused * DAY }
      })
    case 'member/cancel':
      return updateMe(s, (m) => ({ ...m, cancel: { at: a.now, reason: a.reason } }))
    case 'member/reactivate':
      return updateMe(s, (m) => {
        const { cancel: _c, ...rest } = m
        return rest
      })
    case 'demo/due':
      return updateMe(s, (m) => ({ ...m, dueAt: startOfDay(a.now) + a.days * DAY }))
    case 'plan/set':
      return updateMe(s, (m) => ({ ...m, planId: a.planId }))
    case 'goal/set':
      return updateMe(s, (m) => ({ ...m, weekGoal: Math.min(7, Math.max(1, a.goal)) }))

    case 'door/checkin': {
      const acc = s.accounts.find((x) => x.id === a.accountId)
      if (!acc) return s
      const ok = isActive(acc, a.now)
      const already = acc.visits.some((v) => startOfDay(v) === startOfDay(a.now))
      const visits = ok && !already ? [...acc.visits, a.now] : acc.visits
      return {
        ...s,
        accounts: s.accounts.map((x) => (x.id === acc.id ? { ...x, visits } : x)),
        lastCheckIn: { name: acc.name, ok, at: a.now, visitNumber: visits.length },
      }
    }
    case 'ref/share':
      return updateMe(s, (m) => ({ ...m, invites: (m.invites ?? 0) + 1 }))
    case 'owner/remind':
      return { ...s, reminded: [...new Set([...s.reminded, ...a.ids])] }
    case 'app/reset':
      return initialState(a.now)
  }
}

export const me = (s: AppState) => s.accounts.find((a) => a.id === s.sessionId) ?? null

/** Un pago ya acreditado (los viejos no tienen status). */
export const isDone = (p: Payment) => !p.status || p.status === 'ok'

/** Suma un mes desde el vencimiento (o desde hoy si ya venció) y dice qué mes cubre. */
function extend(dueAt: number, now: number) {
  const base = Math.max(dueAt, startOfDay(now))
  const d = new Date(base)
  d.setMonth(d.getMonth() + 1)
  return { dueAt: d.getTime(), label: MONTHS[new Date(base).getMonth()]! }
}
