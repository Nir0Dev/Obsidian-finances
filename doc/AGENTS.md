# Repository Guidelines

## Project Structure

Obsidian Finances uses Next.js App Router, TypeScript, and Tailwind CSS. Keep route entry points and layouts in `src/app/`, feature code in `src/features/`, and shared components and infrastructure in `src/components/` and `src/lib/`. Request handling lives in `src/proxy.ts`. Store static assets in `public/`, database migrations in `supabase/migrations/`, and SQL checks in `supabase/tests/`.

## Local Development

Use `.env.example` to configure `.env.local` with development credentials. Keep secrets and financial records out of Git, logs, and screenshots.

- `pnpm install` installs dependencies.
- `pnpm dev` starts the development server.
- `pnpm lint` runs ESLint with Next.js Core Web Vitals and TypeScript rules.
- `pnpm typecheck` checks TypeScript without emitting files.
- `pnpm build` creates a production build. Run `pnpm start` to serve it locally.

## Coding Style

Use two-space indentation, double quotes, and semicolons in TypeScript. Name component files in kebab-case and exported components in PascalCase, as in `dashboard-nav.tsx` and `DashboardNav`. Use `@/` for imports from `src/`. Keep interface copy in Argentine Spanish.

Before changing Next.js behavior, consult the installed guides in `node_modules/next/dist/docs/`.

## Testing

Run `node --test` for the full Node.js suite or `pnpm test:transfers` for transfers alone. Name tests `tests/<feature>/<name>.test.mjs`. Add regression cases for bug fixes, including currency boundaries and duplicate submissions where relevant. Report simulated database checks separately from verification with two real Clerk sessions.

## Financial Data and Access

Derive ownership from the authenticated Clerk session in every sensitive server action. Use the existing Supabase client with row-level security enabled. Keep ARS and USD totals separate. Transfers must update both accounts atomically and preserve their combined balance. Obtain approval before applying remote migrations or changing remote data.

## Commits and Pull Requests

Follow the existing imperative style, such as `fix: default dashboard summary to current Buenos Aires month`. Use `feat:`, `fix:`, or `docs:` as appropriate. Describe the change, link relevant issues, and list checks run. Include screenshots with synthetic data for UI changes and flag any required migrations.
