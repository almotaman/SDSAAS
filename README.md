# Saha Studio appointments & rentals

A women’s beauty, styling, and rental booking app built with Next.js App Router, TypeScript, and Tailwind CSS. Provider profiles, services, portfolio items, availability, and bookings are loaded from Appwrite.

## Run locally

```bash
npm install
npm run dev
```

Copy `.env.local.example` to `.env.local`, set the Appwrite endpoint and IDs, and add an Appwrite API key to `APPWRITE_API_KEY` before using the provider directory and booking flow. The key must remain server-only (never use a `NEXT_PUBLIC_` prefix) and have only the required database/table read-write and storage read-upload-delete scopes. The project ID is restricted in the app to `6aeb7def003ccdb081d0`, with database `BookingsDB`, receipt bucket `booking-receipts`, and private portfolio image bucket `portfolio-images`.

## Provider admin access

Create provider accounts in Appwrite Auth using Email/Password, then set the matching `ownerEmail` on that provider row in `BookingsDB.providers`. The first successful admin sign-in binds the row's `ownerUserId`; subsequent dashboard requests verify the Appwrite Auth JWT and enforce ownership server-side. The app does not configure social OAuth or public sign-up. The dashboard is available at `/admin/login`.

The admin API supports the provider's bookings, services, portfolio, and settings only. Deposit receipts are streamed through an authenticated owner-checked endpoint. Portfolio images use a separate private bucket and a public read-only image proxy, keeping portfolio uploads separate from receipt proofs.

Provider pages are available at `/<provider-slug>`. The booking picker currently uses 09:00–18:00 as the daily working-hours window because the provider schema stores working days but not opening and closing times; update `WORKING_HOURS` in `src/lib/bookingSchedule.ts` to match the studio schedule.

Appwrite reads, availability checks, uploads, and booking writes are proxied through server-only API routes so customer booking rows and the API key are not exposed in the browser. Add rate limiting or an authenticated/verified flow before opening anonymous booking submissions to the public.

`npm run build` produces a Next.js server build. Provider slugs are resolved dynamically at runtime, so this app is no longer a static export; deploy it to a host that supports running Next.js.

Leaflet map tiles require an internet connection and browser location access requires HTTPS (or localhost). Customers can always enter a manual address, and dropping a map pin is optional.

## Subscription receipt review

Subscription receipts use a dedicated `BookingsDB.subscription_payments` table; the upload flow preserves a provider's existing `subscriptionStatus`, stores receipt file IDs only in this private table, and uses the existing renewal timestamp as a pending-review marker. Provision this table only in Appwrite project `6aeb7def003ccdb081d0` and database `BookingsDB` (do not create or modify tables in any other project). Keep the table private with no client permissions; the server API key needs read/write access. Add these columns before enabling the renewal upload route:

| Column | Type | Configuration |
| --- | --- | --- |
| `providerId` | String | Required, 64 characters |
| `providerName` | String | Required, 128 characters |
| `plan` | String | Required, 16 characters |
| `priceAmount` | Float | Required |
| `currency` | String | Required, 8 characters |
| `receiptFileId` | String | Required, 64 characters |
| `submittedAt` | String | Required, 40 characters |
| `status` | String | Required, 24 characters |
| `aiDecision` | String | Required, 32 characters |
| `aiNote` | String | Required, 1,000 characters |
| `userMessage` | String | Required, 1,000 characters |
| `extractedAmount` | Float | Nullable |
| `extractedCurrency` | String | Required, 8 characters |
| `transactionRef` | String | Nullable, 128 characters |
| `duplicateReference` | Boolean | Required, default `false` |
| `recipientStatus` | String | Required, 16 characters |
| `evidenceType` | String | Required, 32 characters |
| `rejectionReason` | String | Required, 500 characters |
| `reviewedAt` | String | Required, 40 characters |
| `reviewedBy` | String | Required, 128 characters |
| `activatedPeriodEnd` | String | Required, 40 characters |

Add an ascending index on `providerId` for the salon billing history query. The `/superadmin` review actions update the payment and provider rows in a single Appwrite transaction. Configure each plan's numeric amount in Superadmin settings and include `EGP` or `SDG` in its displayed price text, or set server-only `PLATFORM_CURRENCY` to one of those values. Automatic activation is disabled by default; enable it only by setting server-only `PLATFORM_AUTO_APPROVE_SUBSCRIPTIONS=true`. Duplicate references and incomplete receipts remain in the manual-review path.
