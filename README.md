# BloodFlow Backend

REST API for **BloodFlow**, a blood donation platform. Donors register, hospitals and patients post blood requests, and the system notifies matching donors by district and, in emergencies, by live location.

- Live API: https://bloodflowbackend.vercel.app (base path `/api/v1`)
- Frontend and Android app: see the frontend repository

## Features

- **Accounts and roles:** `USER` (donor), `HOSPITAL_REPRESENTATIVE`, `BLOOD_BANK_MANAGER`, `ADMIN`. Email verification, JWT access and refresh tokens in cookies, password reset, rate limiting.
- **Blood requests:** create a request (with the hospital pinned on a map), donors pledge units, the donor and requester confirm the donation with a one-time code, and the request completes when all units are confirmed.
- **Donor notifications:**
  - **District notice:** every new request notifies donors registered in the hospital's district who have the same blood group and have not donated in the last 90 days.
  - **Emergency alert (live location):** when blood is needed within 24 hours, the requester can alert donors by live location in widening rings of 5, 10 and 25 km. Push notifications are sent with Firebase Cloud Messaging.
  - Donor controls: notifications on/off, share live location on/off, pause for 24 hours or 7 days. Quiet hours (10 pm to 7 am, Bangladesh time) and a daily limit of 3 pushes apply to ordinary requests; urgent alerts ignore both.
  - Alerts are closed automatically when a request is fully pledged or fulfilled.
- **Admin dashboard statistics:** live counts, monthly requests and donations, donors by blood group, alert acceptance.
- **Content and money donations:** blogs, events, contact form, and money donations through SSLCommerz.

## Tech stack

Node.js, Express 5, TypeScript, Prisma 7 with PostgreSQL (Neon serverless driver), Zod for validation, JSON Web Tokens, bcrypt, Firebase Admin (push), Resend (email), deployed on Vercel.

## Project structure

```
prisma/
  schema/            Prisma models, split by area (user, blood, emergency, ...)
  migrations/        SQL migrations
src/
  server.ts          Starts the server and seeds the admin account
  app.ts             Express app, CORS, routes mounted at /api/v1
  app/
    config/          Environment variables
    database/        Prisma client, admin seeding
    middleware/      auth, validation, rate limiters, cron auth, errors
    lib/firebase/    Push notification sender (FCM)
    modules/         auth, user, blood, blog, event, contact, donation,
                     notification, emergency, stats
  generated/         Prisma client (created by `npm run db:generate`, not committed)
```

## Getting started

**Requirements:** Node.js 22 or newer, a PostgreSQL database (a free Neon database works).

```bash
npm install
cp .env.example .env        # or create .env using the table below
npm run db:generate         # generate the Prisma client
npm run db:deploy           # apply all migrations
npm run dev                 # http://localhost:<PORT>
```

On first start the server creates an admin account from `NAME`, `EMAIL` and `PASSWORD`.

### Environment variables

| Variable | Required | Purpose |
|---|---|---|
| `NODE_ENV` | yes | `development` or `production` |
| `PORT` | yes | Port for local development |
| `DATABASE_URL` | yes | PostgreSQL connection string |
| `ORIGIN` | yes | Frontend URL allowed by CORS (for example `http://localhost:3000`) |
| `BACKEND_URL` | yes | Public URL of this API (used in payment callbacks and links) |
| `SALT_ROUNDS` | yes | bcrypt rounds, for example `10` |
| `ACCESS_TOKEN_SECRET`, `ACCESS_TOKEN_EXPIRES_IN` | yes | Access token signing secret and lifetime |
| `REFRESH_TOKEN_SECRET`, `REFRESH_TOKEN_EXPIRES_IN` | yes | Refresh token signing secret and lifetime |
| `NAME`, `EMAIL`, `PASSWORD` | yes | The seeded admin account |
| `RESEND_API_KEY` | yes | Sends verification and reset emails |
| `CRON_SECRET` | yes | Secret for the scheduler endpoints (sent as `Authorization: Bearer ...`) |
| `FIREBASE_SERVICE_ACCOUNT` | for push | Firebase service-account JSON, raw or base64. Without it, notifications still appear in the app but no push is sent |
| `SSLCOMMERZ_STORE_ID`, `SSLCOMMERZ_STORE_PASSWD`, `SSLCOMMERZ_ENV` | for payments | SSLCommerz credentials; `SSLCOMMERZ_ENV` is `sandbox` or `live` |
| `N8N_CONTACT_WEBHOOK_URL` | optional | Webhook that receives contact-form messages |
| `OPENCAGE_API_KEY` | optional | Only used by the older `/notification/notify-nearby` endpoint |

### Scripts

| Script | What it does |
|---|---|
| `npm run dev` | Start with auto-reload |
| `npm start` | Start once |
| `npm run build` | Bundle with tsup |
| `npm run typecheck` | TypeScript check, no output |
| `npm run db:generate` | Generate the Prisma client |
| `npm run db:migrate` | Create and apply a migration (development) |
| `npm run db:deploy` | Apply existing migrations (production, safe to repeat) |
| `npm run db:studio` | Open Prisma Studio |

## API overview

Base URL: `/api/v1`. Authenticated routes use the access-token cookie.

| Module | Path | Main endpoints |
|---|---|---|
| Auth | `/auth` | `POST /login`, `/logout`, `/refresh-token`, `/change-password`, `/forgot-password`, `/reset-password` |
| Users | `/user` | `POST /create-user`, `/verify`, `/resend-verification`, `/admin-create-user`; `GET /get-me`, `/donors`, `/donors/:id`, `/get-all-users`; `PATCH /update-profile` |
| Blood | `/blood` | `POST /create-request`, `/:id/accept`, `/verify-otp`; `GET /pending`, `/my-requests`, `/my-donations`, `/:id/get-single`, ... |
| Notifications | `/notification` | `GET /`, `/unread-count`; `PATCH /:id/read`, `/mark-all-read`; `GET /cleanup` (scheduler) |
| Emergency | `/emergency` | see below |
| Stats | `/stats` | `GET /admin-dashboard` (admin only) |
| Blogs, events, contact, donations | `/blog`, `/event`, `/contact`, `/donations` | CRUD and payment callbacks |

### Emergency endpoints (`/api/v1/emergency`)

| Method and path | Who | Purpose |
|---|---|---|
| `GET /preferences`, `PUT /preferences` | any signed-in user | Read or change: `enabled` (share location), `notificationsEnabled`, `pauseHours` (`0`, `24` or `168`) |
| `PUT /location` | donor | Send the current location (stored only if sharing is on) |
| `POST /device-token`, `POST /device-token/unregister` | donor | Register or remove a phone for push |
| `GET /requests/:id/status` | requester | Active ring, counts, and whether the emergency button is allowed |
| `POST /requests/:id/start` | requester | Start an emergency on an existing request (blood needed within 24 hours, hospital pinned) |
| `POST /requests/:id/escalate` | requester | Alert the next ring (10 minutes after the last one) |
| `GET /requests/:id/my-alert`, `POST /requests/:id/respond` | donor | See and answer an alert (`ACCEPT` or `DECLINE`) |
| `GET /auto-escalate` | scheduler | Widen requests unanswered for 30 minutes, and send held-back notices. Needs `Authorization: Bearer <CRON_SECRET>` |

## How the alert system decides

1. **Every new request:** donors registered in the same district, with the same blood group, verified, active, not donated in the last 90 days, and with notifications on and not paused are notified (up to 500 per request). District names are matched against the 64 districts and common alternative spellings (for example Chittagong and Chattogram).
2. **Emergency (when pressed):** donors with live location sharing on and a location updated in the last 12 hours, inside the current ring (5 km, then 10, then 25), are alerted. The requester can widen the search 10 minutes after the last ring; it widens by itself after 30 minutes if nobody accepted.
3. **No double alerts:** a donor gets at most one urgent alert per request. A donor who answered is never alerted again.

Settings such as ring sizes, time windows and limits are in `src/app/modules/emergency/emergency.constants.ts`.

### Scheduler

Call this **every 5 minutes** (for example with cron-job.org):

```
GET https://<your-backend>/api/v1/emergency/auto-escalate
Authorization: Bearer <CRON_SECRET>
```

It widens unanswered emergencies and sends ordinary notices held back by quiet hours. `vercel.json` already schedules the daily notification cleanup. As far as I know, Vercel's Hobby plan only allows daily cron jobs, so use an external scheduler for the 5-minute call.

### Push notifications (Firebase)

1. Create a Firebase project and add an Android app with package name `com.mahi.bloodflow`.
2. Project settings > Service accounts > **Generate new private key**.
3. Base64-encode the file and set it as `FIREBASE_SERVICE_ACCOUNT`:
   `base64 -w0 service-account.json` (macOS: `base64 -i service-account.json`)

## Deployment (Vercel)

The project deploys with `vercel.json` (`@vercel/node` on `src/server.ts`). Set all environment variables in the Vercel project, then run `npm run db:deploy` against the production database after every release that adds a migration.

## Troubleshooting

- **`The column ... does not exist in the current database` (Prisma `P2022`) on start:** migrations have not been applied. Run `npm run db:deploy`.
- **`Cannot find module ... generated/client`:** run `npm run db:generate`.
- **`P3005 database schema is not empty` on `db:deploy`:** the database was created with `prisma db push`. Mark the older migrations as applied with `prisma migrate resolve --applied <name>`, then run `db:deploy` again.
- **No push notifications:** check `FIREBASE_SERVICE_ACCOUNT`; the server logs a warning at the first send if it is missing.

## Testing

There is no automated test suite in this repository yet. Run `npm run typecheck` before committing.
