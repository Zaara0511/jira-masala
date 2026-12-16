This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Testing

The app has unit, API and end-to-end tests. They run against an in-memory
Appwrite emulator (`tests/emulator/`) and a scripted AI model, so they need no
credentials or network access.

```bash
npm run typecheck && npm run lint
npm test               # unit + API tests (Vitest)
npm run test:e2e       # production build + Playwright (Chromium)
```

Run `npx playwright install chromium` once before the first E2E run.

## Maintenance scripts

Run with the production environment variables (including `NEXT_APPWRITE_KEY`).
Both are dry runs unless you pass the flag:

- `npm run cleanup:orphans -- --delete` removes records left behind by the
  old, non-cascading deletes.
- `npx tsx scripts/normalize-due-dates.ts --apply` rewrites legacy due dates
  to the canonical calendar-day form.

See `docs/QA_AUDIT_REPORT.md` for the QA fixes and `docs/WORKLOAD_SCORING.md`
for the workload formula.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
