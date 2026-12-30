# Payload CMS v3 Minimal Commerce

A simple store built with Payload 3 and Next.js, small enough to read from start to end. Use it to learn how a store works, or as the start of your own. Shoppers fill a cart and pay on [Stripe](https://stripe.com/global)'s page (check that Stripe serves your country). You manage products and orders in Payload's admin. [What the store does](docs/SPEC.md) describes it, and the [users guide](docs/USERS-GUIDE.md) shows the person who runs the shop how to use it, with pictures.

If you need customer accounts, a page builder or product search, look at [Payload's own ecommerce template](https://github.com/payloadcms/payload/tree/main/templates/ecommerce) instead.

Free to use, change and sell under the [MIT license](LICENSE), as long as you keep its notice.

## Put it online

[![Deploy on Railway](https://railway.com/button.svg)](https://railway.com/deploy/minimal-commerce-payload-397) [![Deploy with Vercel](https://vercel.com/button)](https://github.com/Clearlyinnovative/payload-minimal-commerce-v3/blob/vercel/docs/VERCEL.md)

- **Railway** sets up the store, its database and its photo storage for you. It needs a paid plan and your Stripe test key. Open the [Railway guide](docs/RAILWAY.md) first: it says what to fill in, then how to add the webhook and make your admin login.
- **Vercel** takes more steps, so its button opens a guide instead of deploying straight away. You can test on free plans.

Both give you a test site. To learn how the store works, start on your computer.

## Run it on your computer

You need Node 24.22.3 or newer in the 24 line (or 22.23.5+), a Stripe account in test mode, Stripe's command-line tool, and Postgres 16. For Postgres, install [Docker Desktop](https://docs.docker.com/get-started/get-docker/) and leave it open: the database steps run Postgres in it. Or use a Postgres 16 you already have.

Check Node first with `node -v`. With an older one, `npm ci` only warns, so it is easy to miss. If yours is older, get Node 24 from [nodejs.org](https://nodejs.org/en/download).

The commands are written for macOS and Linux. On Windows, run them in WSL. We haven't tried that.

1. Get a copy. Open a terminal in the folder where you keep your projects and run:

   ```bash
   npx create-next-app@latest my-store --skip-install --example https://github.com/Clearlyinnovative/payload-minimal-commerce-v3
   ```

   If it asks to install `create-next-app`, answer `y`. It puts the store in a new folder, `my-store`. Its last lines suggest `npm run dev`, but the store needs the steps below first: run `cd my-store`, then `npm ci`. A warning about install scripts is normal.

   Or get the copy from GitHub: press **Use this template** to make your own repository and clone it, or press **Code**, then **Download ZIP**, and unzip it. Open a terminal in its folder and run `npm ci`.

   Stay in that folder for the steps below.
2. `cp .env.example .env`, then set two values in `.env`. Step 3 says when the database addresses need to change too.
   - `PAYLOAD_SECRET`: run `openssl rand -hex 32` and paste what it prints.
   - `STRIPE_SECRET_KEY`: do parts 1 to 3 of [Stripe setup](docs/STRIPE-SETUP.md), which install Stripe's tool, sign in and copy your test key. The webhook secret comes in step 6.
3. [Create the two databases](docs/DATABASE.md#two-databases).
4. `npm run migrate`, then `npm run admin:create`, which asks for an email and a password of at least 12 characters. Until the first admin exists, every page answers 503. The warning `No email adapter provided` is normal: the store sends no email.
5. `npm run seed` for sample products, then `npm run dev`. The shop is at http://localhost:3000 and the admin at http://localhost:3000/admin. If something else uses port 3000, stop it first, or [use another port](#if-port-3000-is-taken).
6. In a second terminal, leave `stripe listen --latest --all-snapshot --forward-to localhost:3000/stripe-webhook` running. It brings Stripe's payment messages to your computer. Put the `whsec_` secret it prints in `.env` as `STRIPE_WEBHOOK_SECRET`, and restart `npm run dev`.
7. Buy something: open a print, press **Add to cart**, open the cart, press **Checkout**, and pay with Stripe's test card, `4242 4242 4242 4242`, any future date and any three digits. Make up an email, a name and a US address (`SHIPPING_COUNTRIES` in `.env` sets the countries). The order shows as **Paid** in the admin.

If a step doesn't work, see [If something goes wrong](docs/STRIPE-SETUP.md#if-something-goes-wrong).

### If port 3000 is taken

`npm run dev` then picks another port by itself, but signing in to the admin doesn't work there. To use port 3001:

1. Stop the store with Ctrl+C.
2. Set `SITE_URL=http://localhost:3001` in `.env`.
3. Start the store with `npm run dev -- -p 3001`. Use this command every time, also when step 6 above says to restart.
4. Write 3001 instead of 3000 in the `stripe listen` command.

The shop is then at http://localhost:3001 and the admin at http://localhost:3001/admin.

## Find your way around

| Where | What it holds |
| --- | --- |
| `src/store/` | Products, variants, stock, orders and payments. All Stripe code is in `payments.ts` |
| `src/app/(shop)/` | The pages shoppers see, and the routes for buying, backing out and Stripe's messages |
| `src/app/(payload)/` | Payload's admin and API |
| `src/admin/` | The price field and the price and stock grid in the admin |
| `src/collections/` | Admins and photos |
| `src/setup/` | The first admin, the closed store and the log |
| `src/migrations/` | The database tables |
| `src/payload.config.ts`, `src/env.ts` | Payload's setup, and the check of your settings |
| `src/proxy.ts` | Runs before every request, and keeps the store closed until an admin exists |
| The other files in `src/` | The [commands](#commands), such as `seed.ts`, and the types Payload generates |
| `tests/` | What the store promises, as tests |

Each file in `src/` starts by saying what it is for, except the ones Payload generates. To follow one sale through the code, read `src/app/(shop)/buy/route.ts`, then `src/store/buy.ts`.

### How one sale works

1. The shopper presses Checkout. The browser sends only which variants and how many, never a price.
2. The store counts what is left, holds the items in a pending order, and opens Stripe's payment page.
3. The shopper pays there. Stripe tells the store, and that makes the order **Paid**. The store never takes the browser's word for it.
4. If the shopper backs out or runs out of time, the items go back on sale.

[How one sale works](docs/SPEC.md#how-one-sale-works) has the details, [PATTERNS.md](docs/PATTERNS.md) explains the tricky code, and [API.md](docs/API.md) lists the routes. If you use an AI coding agent, [AGENTS.md](AGENTS.md) gives it the rules.

## What a live site needs running

| What | Without it |
| --- | --- |
| The site (`npm run build`, then `npm run start`). It serves plain HTTP on port 3000 and doesn't restart itself, so your host or server must keep it running and add HTTPS | There is no shop, or no safe one |
| Postgres 16 | There is no shop |
| Photo storage that lasts: a disk that keeps the `media/` folder between updates, or a storage service (see below) | Product photos vanish |
| **A Stripe webhook**: Stripe calls `https://<your site>/stripe-webhook` when a checkout is paid or runs out ([set it up](docs/STRIPE-SETUP.md#a-live-site)) | **Paid orders don't show as paid.** They stay "Awaiting payment" |
| **`npm run orders:check` on a schedule**, about every minute ([how](docs/SPEC.md#schedule-it)) | Abandoned items stay held for 31 minutes or more, not `CHECKOUT_MINUTES`, and a payment message that Stripe's retries don't deliver is never recovered |

With **neither** the webhook nor the schedule, paid orders never show as paid, and every abandoned checkout holds its items for good.

Your host must be able to run a command on a schedule, best every minute. With a longer gap, such as Railway's 5 minutes, abandoned items are held that much longer.

**Photos need real storage.** The store saves them in the `media/` folder on the server's own disk. That works on your computer, and on a server whose disk is kept and backed up. Many hosts wipe the disk on every release, and the photos go with it. There, add one of [Payload's storage adapters](https://payloadcms.com/docs/upload/storage-adapters), such as the one for Amazon S3 or Vercel Blob. The store doesn't include one. It can add columns to the photos table, so afterwards [make and run a migration](#commands).

**Railway:** this version runs there as it is, on a paid plan, with the order check every 5 minutes. [RAILWAY.md](docs/RAILWAY.md) takes you from nothing to a test site.

**Vercel:** this version isn't enough there: photos can't be saved, and nothing can run `orders:check`. Use the [`vercel` branch](https://github.com/Clearlyinnovative/payload-minimal-commerce-v3/tree/vercel) instead. It is the same store with both solved, and its guide takes you from nothing to a test site.

## Commands

| When | Command | What it does |
| --- | --- | --- |
| Once, to set up | `npm ci` | Installs the packages. Also after each update |
| | `npm run migrate` | Creates the database tables. Also on each release |
| | `npm run admin:create` | Makes the first admin |
| To run the store | `npm run dev` | Runs it on your computer |
| | `npm run build`, then `npm run start` | Builds and runs the live site. Build again after each update |
| On a schedule | `npm run orders:check` | Settles unpaid orders older than `CHECKOUT_MINUTES` by asking Stripe |
| Samples, never on a live store | `npm run seed` | Adds three made-up prints, **for sale**, or puts their price and stock back |
| | `npm run demo:reset` | Public demo only: **deletes every order**, then seeds. Does nothing unless `DEMO_MODE=true` |
| Only when changing code | `npm run generate` | Rewrites Payload's types after you change a collection |
| | `npm run migrate:create -- <name>` | Writes the database change for it. Then run `npm run migrate` |
| | `npm run check` | Types, lint and tests. **The tests wipe the database in `TEST_DATABASE_URL`**, and each run leaves a few more small pictures in `media`. It takes a minute or two and prints errors on purpose: what counts is the summary at the end, which should say `passed` and never `failed` (`typecheck`, `lint` and `test` run one part) |

## Going live

1. Deal with everything under [Before you sell for real](#before-you-sell-for-real).
2. Make a **new, empty database** for the live store. Don't reuse the one you tested on: paid test orders keep counting against stock, can't be deleted in the admin, and sit among your real orders.
3. In the live settings, point `DATABASE_URL` at the new database and check `CURRENCY` and `SHIPPING_COUNTRIES`. Set `SITE_URL` to the exact `https:` address people use, `DEMO_MODE=false`, a new `PAYLOAD_SECRET`, and your live `STRIPE_SECRET_KEY`. Stripe first asks you to [verify your business](https://docs.stripe.com/get-started/account/activate).
4. In Stripe's live mode, [add the webhook](docs/STRIPE-SETUP.md#a-live-site) and put its signing secret in `STRIPE_WEBHOOK_SECRET`.
5. `npm ci`, `npm run migrate`, `npm run admin:create`, `npm run build`, `npm run start`. Don't run `seed`. Add your products in the admin. The build needs the development packages, so don't run `npm ci` with `NODE_ENV=production` set.
6. [Schedule `orders:check`](docs/SPEC.md#schedule-it), and check that its log shows a line each minute.
7. Make one real, small purchase. It should show **Paid** within seconds, which shows the webhook works. If it takes minutes, only `orders:check` found it. Then refund it in Stripe. The order stays Paid for good, so add 1 to that variant's total stock.

For each update after that, expect a short break: [back up](docs/DATABASE.md#backup), stop the site, then `npm ci`, `npm run migrate`, `npm run build` and `npm run start`. Keep the `media/` folder: your photos are in it.

## Before you sell for real

The template takes a payment and records the order. It is not a finished shop. Before you take real money, deal with each point below. None of this is legal advice, and the rules depend on where you and your customers are.

### What the store doesn't have

- **No information pages.** It has no seller contact details, delivery terms, returns and refund terms or privacy notice. Write your own and add them. [Stripe asks for these](https://docs.stripe.com/get-started/checklist/website), and UK law [largely requires them](https://www.gov.uk/online-and-distance-selling-for-businesses/online-selling).
- **No EU online withdrawal button.** It isn't ready to sell to consumers in the EU, who need [a way to withdraw from a purchase online](https://www.klgates.com/New-EU-Withdrawal-Button-Requirement-Practical-Implications-and-Recommendations-for-US-and-Global-Online-Sellers-7-8-2026).
- **No shipping or tax calculation.** Include both in your prices.
- **No email**, to you or your customers: no order notice, no shipping notice, no password reset.
- **No refunds or cancellations.** You do them in Stripe, and the order here still says Paid.
- **No customer accounts, discount codes, product search or categories.**
- **One currency, cards and card wallets only**, and every admin can do everything.

### Set up in Stripe

- Your business name, support contact and links to your terms and privacy notice.
- [Receipts](https://docs.stripe.com/payments/checkout/receipts) for successful payments and for refunds. Test payments send none.
- An [email to yourself for each payment](https://support.stripe.com/questions/set-up-account-email-notifications), because the store doesn't tell you about new orders.
- [The webhook for your live site](docs/STRIPE-SETUP.md#a-live-site).

### Set up where you host

- [`orders:check` on a schedule](docs/SPEC.md#schedule-it), about every minute.
- [Backups](docs/DATABASE.md#backup) of the database and the `media/` folder, on a schedule of your own.
- A request limit on `/buy`. Without one, anyone can hold your stock by starting checkouts.
- Someone to read [the log](docs/SPEC.md#what-to-watch-in-the-log). Some problems show up nowhere else.

Read [when something fails](docs/SPEC.md#when-something-fails) and the [known limits](docs/SPEC.md#known-limits) too.
