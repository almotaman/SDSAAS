# Saha Studio storefronts

A static, multi-brand storefront platform built with Next.js App Router, TypeScript, and Tailwind CSS. Each configured brand is exported as its own `/<brand-slug>/` path; no application server or database is required.

## Run locally

```bash
npm install
npm run dev
```

## Configure a brand

Add a `BrandConfig` in `src/config/brands/`, then register it in `src/config/index.ts`. The storefront is generated for every key in `BRANDS` during `npm run build`.

Before deploying, replace the sample Google Forms `actionUrl` and `entries` values with the form's `formResponse` URL and field entry IDs. Set the brand's contact details and use production image URLs. Google Forms submissions use a browser `no-cors` request, so the static app cannot read a response or confirm form-side acceptance; users see a pending request and should be contacted by the brand.

## Static deployment

`npm run build` writes the export to `out/`. Deploy that directory to any static host that serves the generated trailing-slash paths.

Leaflet map tiles require an internet connection and browser location access requires HTTPS (or localhost). Customers can always enter a manual address, and dropping a map pin is optional.
