export type TabId = 'home' | 'classes' | 'fee' | 'profile'
export type PlanId = 'gym' | 'free' | 'classes'
export type PayMethod = 'transfer' | 'card' | 'mp' | 'cash'
/** ok: acreditado · review: comprobante esperando que el gym lo confirme · cash: va a pagar en recepción */
export type PayStatus = 'ok' | 'review' | 'cash'

export interface Plan {
  id: PlanId
  name: string
  desc: string
  price: number
}

export interface Payment {
  id: string
  /** mes que paga, ej. "Enero" */
  label: string
  amount: number
  method: PayMethod
  at: number
  /** sin dato = acreditado (pagos viejos) */
  status?: PayStatus
  /** nombre del comprobante subido o "WhatsApp" */
  proof?: string
  /** código para mostrar en recepción */
  code?: string
  /** últimos 4 de la tarjeta */
  last4?: string
}

export interface Account {
  id: string
  name: string
  email: string
  salt: string
  passHash: string
  planId: PlanId
  /** vence la cuota (timestamp) */
  dueAt: number
  /** ingresos al gimnasio (timestamps) */
  visits: number[]
  payments: Payment[]
  bookings: string[]
  waitlist: string[]
  weekGoal: number
  createdAt: number
  /** amigos invitados con el link (opcional en datos viejos) */
  invites?: number
  /** de esos, cuántos se anotaron */
  joined?: number
  /** celular, ej. "11 5555 0142" */
  phone?: string
  /** fecha de nacimiento "AAAA-MM-DD" */
  birth?: string
  emergency?: { name: string; phone: string }
  /** apto físico: archivo y hasta cuándo vale */
  medical?: { file: string; until: number }
  notif?: NotifPrefs
  /** membresía pausada: no entra en ese rango y la cuota se corre esos días */
  pause?: { from: number; until: number }
  /** dio de baja: entra hasta que vence y no se renueva */
  cancel?: { at: number; reason: string }
  /** clave del pase: con ella el celu firma el QR que cambia cada 30 s (no viaja en el QR) */
  passKey?: string
  /** último recordatorio de cuota que le mandó el gym */
  remindedAt?: number
  /** quién lo invitó (link /r/<nombre>) */
  referredBy?: string
}

export interface NotifPrefs {
  fee: boolean
  classes: boolean
  news: boolean
  /** cuántos días antes avisar la cuota */
  feeDays: 1 | 3 | 7
  /** cuánto antes avisar una clase reservada (min) */
  classMins: 30 | 60 | 120
  /** no molestar de 22 a 8 */
  quiet: boolean
}

export interface GymClass {
  id: string
  name: string
  coach: string
  room: string
  start: number
  minutes: number
  capacity: number
  /** lugares que ya tomaron otros socios */
  taken: number
  /** todavía no se puede reservar (se abre 48 h antes) */
  locked: boolean
}

export interface Member {
  id: string
  name: string
  dueAt: number
}

export interface CheckIn {
  name: string
  ok: boolean
  at: number
  visitNumber: number
}

export interface AppState {
  accounts: Account[]
  sessionId: string | null
  /** socios que no usan la app (para el panel del dueño) */
  members: Member[]
  reminded: string[]
  lastCheckIn: CheckIn | null
}
