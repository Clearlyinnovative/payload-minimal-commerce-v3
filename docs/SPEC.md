# What the store does

The smallest Payload store that is safe to sell from. It sells from a simple cart through Stripe's hosted checkout page, and never sells the last one twice. It fills the gap between Payload's blank template and its large store template. It is written for developers who are learning Payload.

The store stays small and readable, but its catalogue is built the way a real shop's would be: products with variants, a SKU for each variant, UUIDs, and an order number on each order.

Other documents: [USERS-GUIDE.md](USERS-GUIDE.md) for the shop owner, [API.md](API.md) for the routes, [DATABASE.md](DATABASE.md) for the tables, [PATTERNS.md](PATTERNS.md) for the tricky code.

## In and out

| In the first release | Later, one at a time | Out |
| --- | --- | --- |
| Products with photos, sold as variants such as size and color | Stock history | Customer accounts |
| A price, stock and SKU for each variant | Barcodes | Custom dashboard |
| Product list and product page | Warehouses | Several store designs |
| A cart: up to 20 different items, 1 to 10 of each | Tax and shipping rates | Support for many stores |
| Stripe Checkout, cards and card wallets | Refunds that restock | Payload's ecommerce plugin |
| Orders with an order number and a shipped tick box | Other payment providers | Packaging this store as a plugin |
| Product data for Google, and a sitemap | Another storefront framework | Payload 4, until it is stable |
| Stripe's own receipt email | Selling inside AI chats | |

## How it fits together

```mermaid
flowchart LR
  shopper([Shopper]) --> pages[Shop pages]
  owner([Store owner]) --> admin[Payload admin]
  subgraph app [One Next.js app with Payload 3]
    pages --> store[Store code: buying, stock, payments]
    admin --> store
  end
  cron(["cron: npm run orders:check, about every minute"]) --> store
  store --> db[(Postgres)]
  store -- opens and checks checkouts --> stripe[Stripe]
  stripe -- "Stripe webhook: POST /stripe-webhook" --> store
  admin --> photos[(media folder or storage bucket)]
```

On a live site, these must be running. Installing the code sets up neither the webhook nor the cron job.

```mermaid
flowchart LR
  web["The site: npm run start, behind HTTPS"] --> db[("Postgres")]
  stripe["Stripe"] -- "Stripe webhook: POST /stripe-webhook" --> web
  cron["cron: npm run orders:check, about every minute"] --> db
  cron -- asks about unpaid orders --> stripe
```

```
src/
├─ app/
│  ├─ (shop)/            the shop's pages and cart, and the routes buy, cancel, stripe-webhook and orders-check
│  ├─ (payload)/         the admin and Payload's REST API (provided)
│  ├─ sitemap.ts
│  └─ robots.ts
├─ store/                everything about selling
│  ├─ products.ts        collection, and the functions that read products for shoppers
│  ├─ variants.ts        collection, and the code that makes variants
│  ├─ orders.ts          collection
│  ├─ buy.ts             starts and ends a sale, records what Stripe says, checks overdue orders
│  ├─ stock.ts           counts what is left, locks what a sale needs
│  ├─ payments.ts        all Stripe code
│  ├─ schemas.ts         Zod checks
│  ├─ db.ts              transaction helper and the one-edit-at-a-time hook
│  ├─ http.ts            what the routes share
│  ├─ search.ts          product data for Google
│  └─ demo.ts            sample products and the demo's reset
├─ admin/                the two custom admin controls: price, and the price and stock grid
├─ collections/          media.ts, admins.ts (also exports isAdmin)
├─ setup/                the first admin, the closed store and its headers, clean logs
├─ migrations/
├─ proxy.ts              closes the site until the first admin exists
├─ env.ts                checks the settings at startup
├─ admin-create.ts, orders-check.ts, seed.ts, demo-reset.ts   the npm scripts
├─ payload-types.ts      generated
└─ payload.config.ts
```

## Data

Tests rely on these exact names. Every field is required unless it says optional. The database and the API keep amounts as whole numbers in the currency's smallest unit (cents). The admin shows them as money, and the owner types a normal price, such as `18.00`.

Each record's id is a UUID (version 7), so ids are text, not numbers. Only the rows of options and order lines have Payload's own text ids.

```mermaid
flowchart LR
  product[Product] -- has one or more --> variant[Variant]
  order[Order] -- has one or more --> line[Line]
  line -- points to --> variant
  product -. photos .-> media[(Photos)]
```

| Collection | Fields |
| --- | --- |
| `products` | `title`, `slug` (unique, lowercase letters, numbers and single hyphens), `description` (optional, plain text), `photos` (optional, several, to `media`), `forSale` (default off), `options` (optional), `newVariantPrice` (50 or more, shown as "Price for new variants"), `variants` (a join: the variants that point here) |
| `variants` | `photo` (optional, to `media`), `product` (cannot change), `options` (list of `name` and `value`), `name` (such as "A3 / Black", or "Default"), `optionKey` (hidden), `sku` (unique), `price` (50 or more), `totalStock` (0 or more), `left` (virtual, calculated), `active` (default on) |
| `orders` | `orderNumber` (unique), `lines` (one or more, each with `variant`, `sku`, `title`, `variantName`, `unitPrice`, `quantity`), `total`, `status` (`pending`, `paid` or `expired`; the admin shows Awaiting payment, Paid and Not completed), `email` (optional), `shipping` (optional group: `name`, `line1`, `line2`, `city`, `state`, `postalCode`, `country`), `paymentReference` (Stripe's session id, unique, empty until Stripe's page opens), `returnCode` (unique, hidden), `shipped` (default off) |
| `media` | an image (PNG, JPEG or WebP only) and `alt` |
| `admins` | logins for people who run the store, never shoppers |

A product has no price or stock of its own. Both belong to its variants. An order line keeps the SKU, title, variant name and unit price from the moment of sale. Only the link to the variant is not a copy. Prices and stock must be whole numbers.

### Options and variants

- A product has 0 to 3 `options`. Each has a `name` (such as "Size") and `values` (at least one, such as "A4", "A3"). Names are unique within a product, and values within an option. Capitals and outer spaces don't count.
- The store makes the variants. Nobody creates one by hand.
- Saving a product adds the missing variants for every combination of its options, in the same transaction. Each gets its price from `newVariantPrice`, stock 0, and a suggested SKU.
- A product without options has one variant, named "Default".
- `newVariantPrice` is only copied when a variant is made. It is never used to sell.
- A combination that no longer exists is switched off (`active` false), never deleted. Only a combination that newly appears in a save is switched on, so when a value comes back, its old variant is on again. A variant the owner switched off stays off when the product's other options change. A save that doesn't change the options never touches `active`.
- More than 100 combinations is refused with a clear message.
- A variant with orders can't be deleted: 409, switch it off instead. Nor can a product's last variant.
- Deleting a product with no orders deletes its variants. A product with orders can't be deleted (409).

### SKUs and order numbers

- A **SKU** is the owner's own code for a variant. It is unique, trimmed and stored in capitals, with letters, digits, `.`, `_` and `-` only, at most 64 characters.
- The suggested SKU comes from the slug and the values: `BLUE-PRINT-A3`, or `BLUE-PRINT-A3-BLACK` with two options. A Default variant gets the slug alone: `RED-SUN`. If the SKU is taken, `-2`, `-3` and so on are added.
- An **order number** is `MC-` and 8 random characters from `0123456789ABCDEFGHJKMNPQRSTVWXYZ` (no I, L, O or U), such as `MC-7K4Q9XBT`. The admin shows orders by this number.
- SKUs are for people. The store never uses one to identify what is being bought.

## Who may do what

| | Public | Admin |
| --- | --- | --- |
| Products | Read those for sale, without `newVariantPrice` | Everything, but a product with orders can't be deleted, only hidden |
| Variants | Read those that are active and whose product is for sale. Never sees `totalStock` | Read and edit. Never created by hand. Delete only one without orders that is not the product's last |
| Orders | Nothing | Read, and tick `shipped`. Nothing else can be edited, created or deleted |
| `returnCode` | Never | Never |
| Photos | Read, also those of hidden products | Everything |
| Admins | Nothing | Everything, but the last one can't be deleted |

`isAdmin` is true only when `req.user.collection === 'admins'`. Every rule uses it. If another kind of login is added later, it gets nothing by accident.

Payload's own REST API stays on, because the admin needs it. GraphQL is off.

## The admin

The menu has Products, Orders, Photos and Admins. Variants are not in the menu: they are reached from their product. The screens are Payload's built-in ones, with short descriptions, plus exactly two custom controls in `src/admin/`:

1. **Price**, for `newVariantPrice`, `price`, `unitPrice` and `total`. Amounts show as money, such as $18.00, in lists and on their page. The owner types a normal price (`18.00`), and the database still holds whole cents. The number of decimals is the one Stripe charges the store's currency with: none for JPY, two for USD and also for HUF. Input that can't be read, or has too many decimals, is refused with a plain message. It is never rounded or guessed. An order's amounts are locked.
2. **Price and stock grid**, on the product page. One row per variant: photo, name, SKU, price, total stock, left (read-only) and active. One button, "Save variants".
   - It sends only the fields that changed, through Payload's REST API, so access rules, checks and hooks apply.
   - Each row shows its own error. Rows that saved stay saved, and rows that failed keep what was typed.
   - Following a link, pressing Back, or closing or reloading the tab with unsaved changes gives a warning.
   - After the product is saved with new options, the new variants appear without a reload.
   - The photo is the variant's own. A variant without one says "Add photo" there, and the shop shows the product's first photo. Pressing it opens the variant itself, whose form starts with the photo. An Open button on each row opens the same form.
   - It works by keyboard, has labelled inputs, announces errors (`role="alert"`), and is readable in the light and dark themes and at phone width.
   - Every data column sorts, the photo excepted. Numbers sort as numbers. Sizes stay in option order until a column is chosen.
   - One search box covers name and SKU. A choice shows all, active, switched off or sold out variants. It says how many are shown.
   - Rows sort and filter by their saved values, so a row never jumps while someone types.
   - A filter never hides unsaved work: "Save variants" saves every changed row, and a hidden row that fails is brought back into view.

Tables the store builds itself use TanStack Table (`@tanstack/react-table` 9.3.7). Payload's own lists keep their built-in sorting and filters. The controls also use `@payloadcms/ui` 3.97.0, the same version as Payload.

## The store's own routes

| Route | For | Answers |
| --- | --- | --- |
| `POST /buy` | Starting a sale | 200 with Stripe's address and the return code, or 400, 409 (with what ran out), 500, 502 |
| `GET /cancel?code=…` | Stripe's back arrow | 303 to the cart, the product page or the home page |
| `POST /cancel` | A shopper who came back with the browser's Back button | 200 `{ ended }`, or 400, 502 |
| `POST /stripe-webhook` | Stripe's signed messages | 200, 400 or 500 |
| `GET /orders-check` | A host's scheduler, with `CRON_SECRET` | 200, 401 or 500 |

The full reference is in [API.md](API.md). Redirects are built from `SITE_URL`, never from the request. The home address has no slash at the end.

## How one sale works

```mermaid
flowchart TD
  buy[Shopper presses Checkout in the cart] --> lock{Lock the products, then the variants, then count: enough of every line?}
  lock -- no --> sold[No order, nothing is held]
  lock -- yes --> pending[One pending order is created. It holds every line]
  pending --> open{Stripe page opens?}
  open -- no --> expired[Order expires, its items are for sale again]
  open -- yes --> page[Shopper is on Stripe's page]
  page -- pays --> paid["Stripe webhook: order is paid"]
  page -- "back arrow, Back button, Stripe webhook or cron orders:check" --> ended{Stripe confirms the checkout ended?}
  ended -- yes --> expired
  ended -- no --> keep[Nothing changes. Stripe's word decides]
```

```mermaid
sequenceDiagram
  participant B as Browser
  participant S as Store
  participant D as Postgres
  participant T as Stripe
  participant C as cron
  B->>S: POST /buy with each variant and its quantity
  S->>D: Lock products, lock variants, count, create pending order
  S->>T: Open a checkout
  T-->>S: Session id and address
  S->>D: Save the session id on the order
  S-->>B: The address and the return code
  B->>T: Pay on Stripe's page
  T->>S: Stripe webhook, POST /stripe-webhook
  S->>D: Mark the order paid
  Note over C,T: cron runs npm run orders:check about every minute
  C->>T: Ask about unpaid orders older than CHECKOUT_MINUTES, end open checkouts
  C->>D: Mark them paid or expired
```

1. The browser sends each variant's id and quantity, never a price or a SKU.
2. In one transaction, the store takes a share of the products and variants [turns](DATABASE.md#locks-and-transactions), locks the products (shared) and checks they are for sale, locks the variants and checks they are active, counts what is left of each, and creates one pending order with every line. If any line is short, nothing is held and no order is made. Products come before variants, and rows are locked in id order, so two carts never wait for each other for ever. Buyers of different variants don't wait for each other. A change to the catalogue and a purchase never run at the same moment: one waits for the other.
3. With no transaction open, it asks Stripe for a checkout page and saves Stripe's session id on the order. Only then does the shopper get the address. Each line on Stripe's page reads "Blue Print, A3", or only the title for a Default variant. The order number goes along as `client_reference_id`. Stripe's payment also gets it, as `metadata.order_number` and in its description, such as "Order MC-7K4Q9XBT: 1 x Blue Print, A3; 2 x Red Sun". If anything fails here, the order expires at once.
4. Stripe's signed message marks the order paid and saves the email and address. The thanks page never does.

What is left is the variant's `totalStock` minus the quantities in paid order lines and live pending order lines ([How stock is counted](DATABASE.md#how-stock-is-counted)). So `totalStock` is all the pieces there are to sell, sold ones included, not what is still on the shelf.

Logs name an order by its order number. Orders are still found only by Stripe's session id. Email addresses and the values of failed database queries are cut out of Payload's log.

## How long items are held

`CHECKOUT_MINUTES` says how long an unpaid order holds its items: 10 unless you set it, from 5 to 1439.

Stripe refuses a payment page that ends in under 30 minutes. So the page lasts `CHECKOUT_MINUTES` or 31 minutes, whichever is longer. A shorter hold therefore needs the store to end the page itself, which `npm run orders:check` does. Without a scheduler running it, items stay held for as long as Stripe's page lasts.

Items held by a checkout are released when:

| What happens | When |
| --- | --- |
| The shopper presses Stripe's back arrow | At once |
| The shopper presses the browser's Back button | When the same tab shows a page of the shop again. It needs JavaScript and session storage |
| `orders:check` finds the order older than `CHECKOUT_MINUTES` | At its next run, so allow about a minute more |
| Stripe's page runs out and Stripe sends its message | After the page's time |

In every case Stripe must confirm that the checkout ended. The clock alone never releases it, because the shopper could still pay and the item would be sold twice. A short `CHECKOUT_MINUTES` can end a slow shopper's checkout while they pay.

An order whose checkout never opened has no session id, so nobody can pay it. If the server stopped before it could expire the order, it stops holding stock after five minutes.

## The order's life

```mermaid
stateDiagram-v2
  [*] --> pending: Checkout
  pending --> paid: Stripe webhook, or the cron job finds it paid
  pending --> expired: Stripe says ended (Stripe webhook, cron job or a shopper backing out), or the checkout never opened
  expired --> paid: a late payment, logged so the stock gets checked
```

`paid` and `expired` are never set by the clock, the admin or the thanks page. The admin shows `pending`, `paid` and `expired` as Awaiting payment, Paid and Not completed.

## `orders:check`

`npm run orders:check` takes every pending order that is older than `CHECKOUT_MINUTES` and has a session id, oldest first, and settles it on Stripe's word:

| What Stripe says | What happens |
| --- | --- |
| The checkout is open | The store ends it, and the order expires |
| It already ended unpaid | The order expires |
| It was paid | The order is paid, with the email and address, even if the message never arrived |
| The page was finished but the money has not arrived | Nothing changes, and the log says so |

It then exits. The exit code is 1 if any order could not be settled, or the orders could not be read, and 0 otherwise. Each failure is logged, the order stays as it is, and the next run tries again. It is safe to run at any time, twice at once, and while the store is selling.

**In production, schedule it about every minute**, with the same settings as the site, and get told when it exits with 1.

Two kinds of pending order stay:

- **No session id.** The checkout never opened. `orders:check` ignores it. It holds no stock after five minutes and shows "Awaiting payment" for good.
- **A session Stripe doesn't know,** usually because `STRIPE_SECRET_KEY` now belongs to another account or to the other mode (test or live). Every run logs it and exits with 1, and it keeps holding its items. Put the right key back. If the checkout is really gone, see [An order Stripe does not know](DATABASE.md#an-order-stripe-does-not-know).

### Schedule it

**On Vercel,** `vercel.json` already schedules it every 15 minutes, through the address [`GET /orders-check`](API.md#get-orders-check) ([VERCEL.md](VERCEL.md#how-long-items-are-held)). Any host that can call an address with a header can use that too. The rest of this section is for other hosts.

It is a command that runs once and stops, not a service. Something has to start it every minute: your host's scheduler, or `cron` on your own server. It needs the project folder with its packages installed, and the settings, either in `.env` in that folder or in the environment the scheduler gives it. A scheduler often doesn't get the site's environment variables.

With `cron`, run `crontab -e` and add these two lines at the end (the `PATH` line applies to every job below it). Change `/srv/store` to your folder, and make `PATH` include the folder that `which node` shows:

```
PATH=/usr/local/bin:/usr/bin:/bin
* * * * * cd /srv/store && npm run orders:check >> "$HOME/orders-check.log" 2>&1
```

After a minute or two, the file should hold lines such as `orders:check: 0 overdue, 0 failed.` No new lines, or an error, means it isn't working. `cron` doesn't tell you by itself, and the file grows until you trim it. Its lines have times without dates, and colour codes.

## When something fails

| What goes wrong | The order | The stock |
| --- | --- | --- |
| Stripe's page can't be opened | Not completed | Free at once |
| The shopper closes the tab on Stripe's page | Awaiting payment, then Not completed | Held until the checkout ends ([how long](#how-long-items-are-held)) |
| The payment message doesn't arrive: no webhook, a wrong signing secret, or the store is down | Awaiting payment, although Stripe has the money. It becomes Paid when Stripe sends again (live mode: [for up to three days](https://docs.stripe.com/webhooks)) or `orders:check` asks | Held, so it isn't sold twice |
| No payment message arrives and `orders:check` isn't scheduled | Stays Awaiting payment | Held for good |
| The database is down | No new order. A payment message is refused, so Stripe sends it again | Unchanged |
| The server stops in the middle of a checkout | Awaiting payment | Free after five minutes if Stripe's page never opened, otherwise when the checkout ends |
| Stripe can't be reached while a shopper backs out | Awaiting payment | Held until `orders:check` or Stripe's message ends it |
| The Stripe key now belongs to another account or mode | Awaiting payment | Held until the right key is back ([`orders:check`](#orderscheck)) |
| A payment arrives for a Not completed order. It shouldn't, because that checkout has ended | Paid | The piece may be sold twice. Only the log says so |
| You restore an older backup | Orders made since are gone | Their pieces are for sale again ([what to do](DATABASE.md#restore)) |
| A refund or dispute in Stripe | Unchanged | Unchanged |

### What to watch in the log

The store writes its log to the output of `npm run start`, and `orders:check` to its own. The store tells nobody, so set up an alert or read it.

| Line contains | Meaning |
| --- | --- |
| `was paid after it expired` | Check the stock. You may have to refund one buyer |
| `paid, but Stripe sent it without` | Look up the name, address or email in Stripe |
| `could not be marked` or `A Stripe message was not recorded` | A change to an order failed to save |
| `without a valid Stripe signature` | The signing secret is wrong, or someone else is calling the address |
| `the checkout did not open` | Shoppers can't pay. Check the Stripe key, `CURRENCY` and `SHIPPING_COUNTRIES` |
| `A sale failed before it had an order` or `the store could not start` | Shoppers can't buy. Check the database |
| `No order has the checkout` | On a live site: the webhook or the key may belong to another database or app |
| `cancelling failed` or `the checkout could not be ended` | A shopper backed out, but the items are still held |
| `orders:check failed`, `could not be checked` or `would not end the checkout` | An order was not settled |

## Running the store

The steps, in order, are in the README: [on your computer](../README.md#run-it-on-your-computer) and [going live](../README.md#going-live).

`npm run admin:create` asks for an email and a password, and makes the first admin. It is the only way to make the first one. Passwords need at least 12 characters. Add more admins in the admin panel.

**Until the first admin exists, every address answers 503,** so that nobody else can claim the store. On a host, its health check fails until you have run `admin:create` against the live database.

For production:

- `SITE_URL` must be exactly the address people use, and start with `https:`. The admin's login and every redirect depend on it.
- Run `npm run migrate` as part of each release, and [back up](DATABASE.md#backup) first.
- [Schedule `orders:check`](#schedule-it). The other scripts are listed in the [README](../README.md#commands).
- Photos are saved in the `media/` folder. Some hosts, such as Vercel, lose it. There, set `S3_BUCKET` to keep them in a storage bucket ([photos](../README.md#what-a-live-site-needs-running)).
- Uploads can be up to 20 MB.
- Give Stripe a webhook of its own ([STRIPE-SETUP.md](STRIPE-SETUP.md#a-live-site)).

## Pages

- **List:** photo, title and price. It says "From $18.00" when the active variants' prices differ, and "Sold out" only when every variant is.
- **Product:** photos, title, description, one select for each option, the chosen variant's price and how many are left, a quantity from 1 to the lower of 10 and what is left, and Add to cart, which says what the cart now holds and links to it. A combination that is sold out or doesn't exist says so and can't be bought. A Default product shows no option selects.
- `?variant=<SKU>` chooses a variant in advance. Otherwise the first one that can be bought is chosen.
- Without JavaScript, the page still lists the variants with their price and stock.
- A variant's own photo is used where it has one, otherwise the product's first photo.
- **Header:** the shop's name, and a link to the cart with the number of pieces in it.
- **Cart** (`/cart`): a row for each item with its name, price, quantity, line total and Remove, then the total and Checkout. Names, prices and stock are read from the store when the page is drawn. A row says "Only 1 left", "Sold out" or "No longer for sale" when it can't be met, and the shopper decides what to do: the page never changes a quantity. The total is only for show, and the store works out the charge again.
- **Checkout:** sends the cart's lines to `/buy`, keeps the return code and the lines in the tab's session storage, and goes to Stripe's page. The button is disabled while it waits, so a double click makes one order. Errors are shown in plain words, with `role="alert"`. If something ran out, the message names it and the page reads the stock again.
- **The stored cart:** the browser's local storage holds variant ids and quantities, never names or prices. It is checked each time it is read, and whatever is unsound is left out. Two tabs share it. Without JavaScript there is no cart, and the page says so. If the browser refuses storage, Add to cart says so, and the cart stays empty.
- **Thanks:** says the payment is being confirmed. It never says an order is paid. Stripe sends a shopper there only after they pay, so the tab that checked out takes what it bought out of the cart. Items added since stay.
- **In the browser:** three client components, which are the product page's form, the cart and the header's cart link. Everything else is drawn on the server.
- Plain, responsive styling with no CSS framework. Works on a phone and with only a keyboard.
- The footer links to Clearly Innovative (https://clearlyinnovative.com), in one place so people who copy the store can remove it.
- Prices are written with `Intl.NumberFormat` and the store's currency.

## Being found in search

- **Product data:** each product page carries a [JSON-LD script tag](https://nextjs.org/docs/app/guides/json-ld) in its first HTML, built by `productMarkup` in `src/store/search.ts`. Google [requires](https://developers.google.com/search/docs/appearance/structured-data/merchant-listing) a name, an image, and an offer with a price above zero and a currency. A variant with no photo is left out, and a product with none carries no product data.
  - A product with one Default variant is a `Product` with its `sku`.
  - Any other is a [`ProductGroup`](https://developers.google.com/search/docs/appearance/structured-data/product-variants): `productGroupID` is the product's id, with `name`, `description`, `url` and `variesBy`. `variesBy` lists only the options schema.org knows: size, color, material and pattern. `hasVariant` holds one `Product` for each variant, with `name`, `sku`, `image`, its option values and an `Offer` whose `url` is the product address with `?variant=<SKU>`.
  - In each offer, `price` is a decimal text such as `"18.05"`, `priceCurrency` is in capitals, and `availability` is `https://schema.org/InStock` or `https://schema.org/OutOfStock`. Image addresses are full ones.
- **Sitemap:** `src/app/sitemap.ts` lists the home page and every product in the shop: for sale, with at least one active variant.
- **robots.txt:** `src/app/robots.ts` allows everything except `/admin`, and names the sitemap.
- **In demo mode:** shop pages carry `noindex`, since nothing there is really for sale, and robots.txt doesn't name the sitemap. The demo isn't blocked in robots.txt, because Google [must be able to read the page](https://developers.google.com/search/docs/crawling-indexing/block-indexing) to see `noindex`.
- Each product page sets its own title and description.

## Settings

All of them are in `.env.example`. `src/env.ts` checks them with Zod and stops the app with a message that names what is wrong, at build and at start. The Stripe placeholders in `.env.example` pass the check, so you can look around before you have a Stripe account. Some rules go beyond the format: `PAYLOAD_SECRET` has at least 32 characters, `SITE_URL` has no slash or path after the address, `CHECKOUT_MINUTES` is from 5 to 1439, `DEMO_MODE` is refused with a live Stripe key (`sk_live_` or `rk_live_`), a live key also needs a `STRIPE_WEBHOOK_SECRET` that looks real (`whsec_` and at least 24 letters or digits), and `CURRENCY` can't be `isk`, `ugx`, `bhd`, `jod`, `kwd`, `omr` or `tnd`, which the store can't price the way [Stripe charges them](https://docs.stripe.com/currencies).

The settings for photo storage and `CRON_SECRET` may stay empty. With `S3_BUCKET` set, the region and the two keys are needed too. `CRON_SECRET` has at least 16 characters: letters, digits, `-` or `_`.

## Sample products and the demo

- `npm run seed` creates the samples, or puts them back as they were, found by `slug`. Running it twice changes nothing.

| Slug | Options | Stock | Example SKUs |
| --- | --- | --- | --- |
| `blue-print` | Size: A4, A3, A2, each at its own price | A2 has none. The others have 3 or more | `BLUE-PRINT-A3` |
| `green-hills` | Size: A4, A3. Frame: None, Oak | Some of each | `GREEN-HILLS-A4-OAK` |
| `red-sun` | none, so one Default variant | 1 | `RED-SUN` |

- The sample photos are drawn in code with `sharp`.
- `npm run demo:reset` does nothing unless `DEMO_MODE` is true. Then it deletes every order, which puts the stock back, and seeds again.

## Known limits

- **The cart is one browser's:** it lives in local storage, so it does not follow a shopper to another browser or device.
- **A cart left full:** a shopper who pays but never reaches the thanks page still has the items in the cart. Opening `/thanks` by hand in the middle of a checkout takes them out unpaid.
- **Two tabs:** each can check out the same cart, and paying both buys everything twice.
- **A large catalogue:** the cart page carries every product for sale, which suits a few dozen.
- **Saving pauses sales:** while a product or variant is being saved or deleted, or a photo is being deleted, new purchases wait for it to finish.
- **Tying up stock:** `/buy` needs no login and has no request limit, so anyone can hold stock by starting checkouts, up to 200 pieces with one request. Add a limit at your host.
- **Locking a login:** anyone who knows an admin's email can lock that login for 10 minutes with wrong passwords. The answer changes to "locked" only for a real admin, so it also shows that the email belongs to one.
- **Large requests:** photos may be up to 20 MB, so the server reads a request of that size from anyone before it refuses it. Add a limit at your host.
- **No full Content-Security-Policy:** the store only forbids other sites to put it in a frame. A full policy needs work for each admin screen and for whatever you add to the shop.
- **The return code is in an address:** Stripe sends a shopper who goes back to `/cancel?code=…`, so your host's access log may keep the code. It can only end that one unpaid checkout.
- **Before going live:** start with a new, empty database ([Going live](../README.md#going-live)). Paid test orders count against stock for good, and with live keys Stripe doesn't know test checkouts, so pending ones would hold stock.
- **Back in the admin:** a fault in Payload 3.97 with Next.js. If a list was opened directly or reloaded, opening an item and pressing Back changes the address but not the page. Use the menu or the breadcrumb at the top instead.
- **Renaming an option value:** the store treats it as a new value. It makes a new variant with stock 0 and switches the old one off. Adding or removing a whole option switches off every variant, and any combination not seen before starts at stock 0.
- **New variants start at stock 0:** nothing can be bought until the owner sets the stock.
- **No stock history:** `totalStock` is one number. The store doesn't record who changed it or when.
- **Missed messages:** if Stripe's message never arrives, `orders:check` finds out what happened. Without it, the order stays pending. Stripe [retries for up to three days](https://docs.stripe.com/webhooks) with live payments, and three times within hours in a sandbox.
- **Shipping and tax:** neither is calculated. Include them in the price.
- **Refunds:** a refund in Stripe doesn't change the order or the stock.
- **Receipts:** Stripe emails them only if [the seller turns that on](https://docs.stripe.com/payments/checkout/receipts), and never for test payments.
- **No email:** the store sends none, also not to reset a password.
- **Lowest price:** 50 cents suits US dollars. Other currencies have other minimums.
- **Cards only:** Apple Pay and Google Pay count as cards. Stripe's [Link](https://docs.stripe.com/payments/link/checkout-link) is switched off in `payments.ts`, because it also offers bank payments and Klarna. Slower payment types, such as bank debits, need extra steps.

## It's ready when

Finished tests cover the items marked T. The rest were checked by hand. One check needs your own live site: put a product page's address into Google's [Rich Results Test](https://search.google.com/test/rich-results).

- [x] T: Forty people buy the last item at once, and one gets it
- [x] T: Carts that share items in opposite order don't deadlock, and nothing is sold twice
- [x] T: If one line of a cart is short, nothing is held
- [x] T: Bulk edits and deletes during cart sales end neither
- [x] T: A price sent from the browser is ignored, and a bad request is refused
- [x] T: Fake, repeated, late and unreadable payment messages do no harm
- [x] T: If Stripe is down, or the server stops midway, the item goes back on sale
- [x] T: Editing or restocking during a rush loses neither a sale nor the restock
- [x] T: If a paid order can't be saved, Stripe is asked to try again
- [x] T: Saving an order in the admin while its payment arrives never loses the payment
- [x] T: A shopper who backs out, by either way, can buy the last item again right away
- [x] T: A wrong return code, or one for a paid order, changes nothing
- [x] T: `orders:check` settles overdue orders on Stripe's word, and reports what it can't
- [x] T: Saving a product makes the right variants, and switches off the ones that are gone
- [x] T: SKUs are unique and tidied, and order numbers have the right shape
- [x] T: Buyers of different variants don't wait for each other
- [x] T: Hidden products, inactive variants, total stock and all orders are private, also from a login that isn't an admin
- [x] T: A product with orders, a variant with orders, a product's last variant and the last admin can't be deleted
- [x] T: The site is closed until `admin:create` has made the first admin
- [x] T: Passwords need 12 characters, and logs hold no addresses or secrets
- [x] T: A live key is refused with the example webhook secret, and an old payment message changes nothing
- [x] T: A stranger can't filter or sort on private fields, upload a photo, or use an admin's cookie from another site
- [x] T: The reset restores the demo, and does nothing when demo mode is off
- [x] T: Product data is complete, follows the stock and can't be used to inject code
- [x] T: The sitemap lists every product for sale, never a hidden one, and follows changes
- [x] T: Choosing a variant shows the right price and stock, and `?variant=<SKU>` preselects
- [x] On the built site, hiding a product removes it from the list and the sitemap without a new build
- [x] A real test-mode purchase works from start to finish
- [x] The thanks page empties the cart. Coming back from Stripe with the browser's Back button keeps the cart and puts the items back on sale
- [x] In the admin, a price typed as `18.00` is stored as 1800, and unreadable input is refused
- [x] The price and stock grid saves changes, shows each row's own error, and works by keyboard, in both themes and at phone width
- [x] The grid sorts and filters, and "Save variants" also saves changed rows that a filter hides
- [x] In demo mode, shop pages carry `noindex`
- [x] Pages work on a phone and with only a keyboard
- [x] A missing setting stops the app with a message that names it
- [x] `npm run check` and `npm run build` pass
