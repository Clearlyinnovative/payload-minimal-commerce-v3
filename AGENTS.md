# Rules for changing this store

For people and AI coding agents. This is a small store on Payload 3 and Next.js, meant to be read, copied and changed. Keep it short and plain.

**Before you add a feature:** if a beginner doesn't need it to sell one product, leave it out, unless the store's owner asks for it. If you think something is missing, say so first.

## How to work

1. Read [docs/SPEC.md](docs/SPEC.md) and [docs/PATTERNS.md](docs/PATTERNS.md) before you write code. [docs/DATABASE.md](docs/DATABASE.md) describes the tables and [docs/API.md](docs/API.md) the routes.
2. Run `npm run check` before every commit. The tests wipe the database in `TEST_DATABASE_URL`.
3. Don't change, skip or weaken a test to make it pass. If a test looks wrong, stop and explain why. Change one only when the store is meant to behave differently.
4. Four race tests end with `seen.size` being 2: cancel, expire and pay; `orders:check` beside a payment message and a shopper backing out; deleting a product while it is bought; and deleting a variant while it is bought. They check that both outcomes happened. If only that line fails, run them again before you suspect the code.
5. The versions in `package.json` were tested together. Ask before you add or update a package.
6. Never print, commit or invent a secret. If a setting is missing, ask for it. Use Stripe test keys while you build.
7. If a document and the installed package disagree, trust the package's own code in `node_modules`, and say what you found.

## Rules that protect money and stock

Each one stops a failure that was seen in a test, or that the documentation describes. [docs/PATTERNS.md](docs/PATTERNS.md) has the reasons.

1. The browser sends a variant id and a quantity. Never read a price, total or status from it.
2. Stock left is counted per variant, never stored.
3. Buying locks the product (shared), then the variant, then counts, in separate statements inside one transaction. Lock the product before the variant everywhere.
4. Only Stripe's word changes an order's status: a signed message, Stripe confirming that a checkout ended, or what Stripe answers when `orders:check` asks, paid included. The one exception: if the checkout never opened, the shopper got no address, so the store expires the order itself. The thanks page never changes anything.
5. Find an order by its Stripe session id, never by the order number in the message.
6. `payload.update` and `payload.delete` with `where` don't throw when one record fails. Check `errors`.
7. Products, variants and orders keep the `oneEditAtATime` hook.
8. Pages read products through `listProducts` and `findProduct`, which pass `overrideAccess: false` and `pagination: false`. By default, Payload's Local API skips access rules and returns only ten records.
9. The list page, the product page and `sitemap.ts` export `dynamic = 'force-dynamic'`, or they are frozen at build time.
10. Access rules ask `isAdmin`, never "is someone logged in?".
11. Database work inside a transaction, hooks included, uses that transaction's connection.
12. Create Stripe checkouts with `allowed_payment_method_types: ['card']`. Stripe now refuses the older `payment_method_types`.

## Rules for the catalogue

- The store makes variants from a product's options. Nobody creates one by hand.
- A variant that is no longer wanted is switched off. One with orders is never deleted.
- A SKU is a label for people. Never use it to identify what is being bought.
- An order line keeps copies of the SKU, names and price from the moment of sale.

## Code standards

- Strict TypeScript. No `any`, no `@ts-ignore`, no `eslint-disable`. Use Payload's generated types. The only two type assertions needed are in `docs/PATTERNS.md`.
- JSDoc on an exported function says what it does, what it takes and returns, and how it can fail.
- Zod wherever outside data comes in: the buy request, the settings, and the Stripe fields you use.
- No silent errors. Log every failure with its order number (not its id) where there is one, and return a clear response. Never log emails, addresses, keys or return codes.
- All Stripe code stays in `src/store/payments.ts`.
- Prefer server components. The shop has three client components: the product page's form, the cart and the header's cart link. The admin has two custom controls, in `src/admin/`: the price control and the price and stock grid. Don't add more without asking.
- Tables we build ourselves use TanStack Table. Payload's own list screens keep their built-in ones.

## Documentation in the code

- Every file opens by saying what it is for.
- JSDoc on every export.
- Comments say why, not what.
- A change to the code changes the documents it makes untrue, in the same commit.

## Commands

The [README](README.md#commands) lists them all. After changing a collection, run `npm run generate`, then `npm run migrate:create -- <name>` and `npm run migrate`. This project never uses Payload's `push` mode.
