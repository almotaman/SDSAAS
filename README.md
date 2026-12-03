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
