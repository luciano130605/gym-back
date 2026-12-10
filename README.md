# gym-back

API de **Fierro Gym**. La usan dos webs:

- **App de socios** (celu): [`gym`](https://github.com/luciano130605/gym) → gym.lucianodelapena.com
- **Panel del gimnasio** (PC): [`gym-admin`](https://github.com/luciano130605/gym-admin) → admin.gym.lucianodelapena.com

Corre en **Render** (gratis, `render.yaml`) con **Postgres en Northflank**, en `api.gym.lucianodelapena.com`.

## Stack

Fastify 5 · TypeScript · Zod · Postgres (`pg`) · JWT · scrypt · Vitest

## Cómo está armado

- `src/domain/`: la misma lógica que usa la app (cuotas, pagos, pausa, clases). Así el back y el celu calculan igual.
- `src/domain/pass.ts`: QR de entrada firmado con HMAC-SHA256. Cambia cada 30 s y solo lo puede armar el socio con su clave.
- `src/store.ts`: Postgres (tabla `accounts`, una fila por socio en JSONB) o memoria para tests.
- `src/server.ts`: rutas.

## Rutas

| | Ruta | Para qué |
|---|---|---|
| público | `POST /auth/register`, `POST /auth/login` | socios |
| socio | `GET /me`, `GET /classes`, `POST /me/actions`, `POST /me/password`, `DELETE /me` | la app |
| admin | `POST /admin/login` | panel |
| admin | `GET /admin/overview`, `GET /admin/members`, `GET /admin/members/:id` | resumen y socios |
| admin | `POST /admin/members/:id/pay`, `POST /admin/members/:id/payments/:pid/approve\|reject`, `POST /admin/members/:id/remind` | cobros |
| admin | `POST /admin/checkin`, `GET /admin/classes` | puerta y clases |

Un socio **no puede** usar rutas de admin (403). Los montos, la hora y el cupo los pone el back.

## Correrlo

```bash
npm install
npm run dev     # sin DATABASE_URL usa memoria y carga socios de ejemplo
npm test
```

Variables: ver `.env.example`. Demo: `sofi@fierro.gym` / `fierro123`.
