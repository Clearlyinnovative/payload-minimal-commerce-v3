# API reference

For developers. The store has three routes of its own, and Payload's REST API under `/api`. GraphQL is off.

What the store does is in [SPEC.md](SPEC.md), the tables are in [DATABASE.md](DATABASE.md), and the tricky code is in [PATTERNS.md](PATTERNS.md).

## Before you start

- The examples use `http://localhost:3000`. On a live site, use its `SITE_URL`.
- Ids are UUIDs. The ids here are samples, so put yours in. To find a variant id, see [Variants](#variants).
- Amounts are whole numbers in the currency's smallest unit. With US dollars, `2600` means $26.00.
- Each answer below is shortened: it shows only some headers and fields.

| Sample | Value |
| --- | --- |
| Product "Blue Print" (slug `blue-print`) | `0193f6a0-0000-7000-8000-0000000000a1` |
| Variant `BLUE-PRINT-A3` | `0193f6a0-0000-7000-8000-0000000000b2` |
| Order `MC-7K4Q9XBT` | `0193f6a0-0000-7000-8000-0000000000c1` |

### A closed store

Until the first admin exists, **every address** answers 503, so make the admin first ([Running the store](SPEC.md#running-the-store)).

<!-- check: closed -->
```sh
curl -i http://localhost:3000/api/products
```

```http
HTTP/1.1 503 Service Unavailable
retry-after: 60
cache-control: no-store
content-type: text/html; charset=utf-8
```

## `POST /buy`

**Who calls it:** the Checkout button on the cart page. It needs no login.

It holds every line, opens one Stripe checkout for them all, and answers with the address of Stripe's page.

| Field | Type | Rules |
| --- | --- | --- |
| `lines` | list | 1 to 20 lines, and no variant twice |
| `lines[].variant` | text | The variant's id, a UUID. Never a SKU. Capitals don't matter |
| `lines[].quantity` | number | A whole number from 1 to 10 |

One item can also be sent alone, as `{"variant":"…","quantity":1}`. It is handled as a list of one line, except that Stripe's back arrow then leads to the product page instead of the cart. A body with `variant` and `quantity` is read this way even if it has `lines` too.

Anything else in the body is ignored, so a price sent along is never read.

This opens a checkout in your Stripe account and holds the item:

<!-- check: buy -->
```sh
curl -i -X POST http://localhost:3000/buy \
  -H 'Content-Type: application/json' \
  -d '{"lines":[{"variant":"0193f6a0-0000-7000-8000-0000000000b2","quantity":1}]}'
```

```http
HTTP/1.1 200 OK
cache-control: no-store

{"url":"https://checkout.stripe.com/c/pay/cs_test_example","returnCode":"<64 characters>"}
```

Send the shopper to `url`. `returnCode` can end this one checkout ([`POST /cancel`](#post-cancel)): give it to this shopper only, and never log it.

The other answers. All are `cache-control: no-store`.

| Status | Body | When | What to do |
| --- | --- | --- | --- |
| 400 | `{"error":"bad-request"}` | The body is not JSON or breaks a rule in the table above | Fix the request |
| 409 | `{"error":"sold-out","short":[…]}` | Some line can't be met. Nothing is held and no order is made | Show what `short` says, and change the quantities |
| 502 | `{"error":"checkout-failed"}` | Stripe's page could not be opened. The item is free again | Try again. If it keeps happening, check `STRIPE_SECRET_KEY` and the log |
| 500 | `{"error":"server-error"}` | The store failed before it had an order, for example because the database is down | Try later, and read the log |

For example, a quantity of 11:

<!-- check: buy-400 -->
```sh
curl -i -X POST http://localhost:3000/buy \
  -H 'Content-Type: application/json' \
  -d '{"variant":"0193f6a0-0000-7000-8000-0000000000b2","quantity":11}'
```

```http
HTTP/1.1 400 Bad Request
cache-control: no-store

{"error":"bad-request"}
```

In a 409, `short` lists each line that can't be met, as `{"variant":"<id>","left":<number>}`. `left` is how many can be bought now, and 0 when the variant is unknown, switched off or in a hidden product.

An id that no variant has:

<!-- check: buy-409 -->
```sh
curl -i -X POST http://localhost:3000/buy \
  -H 'Content-Type: application/json' \
  -d '{"variant":"0193f6a0-0000-7000-8000-00000000ffff","quantity":1}'
```

```http
HTTP/1.1 409 Conflict
cache-control: no-store

{"error":"sold-out","short":[{"variant":"0193f6a0-0000-7000-8000-00000000ffff","left":0}]}
```

## `GET /cancel`

**Who calls it:** the shopper's browser, from the back arrow on Stripe's page.

| Query | Meaning |
| --- | --- |
| `code` | The order's return code: 64 characters of `0-9` and `a-f` |
| `cart` | Present, with any value, when the checkout came from the cart |

It asks Stripe to end the checkout, and releases the items only when Stripe confirms. It always answers **303** with no body:

| Case | `Location` |
| --- | --- |
| With `cart` | `/cart` |
| Known code | The product page of the order's first line, with `?variant=<SKU>` |
| Known code, product without options | The product page |
| Unknown or missing code | The home page |

If Stripe can't be reached, the shopper is still sent on and the items stay held. See [How long items are held](SPEC.md#how-long-items-are-held).

This takes the `returnCode` from `POST /buy` and ends that checkout:

<!-- check: cancel-get -->
```sh
curl -i "http://localhost:3000/cancel?code=<returnCode>"
```

```http
HTTP/1.1 303 See Other
cache-control: no-store
location: http://localhost:3000/products/blue-print?variant=BLUE-PRINT-A3
```

A code that no order has changes nothing:

<!-- check: cancel-unknown -->
```sh
curl -i "http://localhost:3000/cancel?code=0000000000000000000000000000000000000000000000000000000000000000"
```

```http
HTTP/1.1 303 See Other
cache-control: no-store
location: http://localhost:3000
```

## `POST /cancel`

**Who calls it:** any page of the shop except the thanks page, when the same tab shows it again after leaving for Stripe. The tab keeps the return code in its session storage.

The body is `{"returnCode":"…"}`.

<!-- check: cancel-post -->
```sh
curl -i -X POST http://localhost:3000/cancel \
  -H 'Content-Type: application/json' \
  -d '{"returnCode":"<returnCode>"}'
```

```http
HTTP/1.1 200 OK
cache-control: no-store

{"ended":true}
```

`ended` is `true` when this call ended the checkout. The answer is `{"ended":false}` when there was nothing to end: an unknown or used code, or an order that is paid or no longer waiting.

The other answers, also `no-store`:

| Status | Body | When | What to do |
| --- | --- | --- | --- |
| 400 | `{"error":"bad-request"}` | The body is not a return code | Drop the code |
| 502 | `{"error":"try-again"}` | It can't be known now, for example because Stripe can't be reached. The items stay held | Keep the code and try again |

## `POST /stripe-webhook`

**Who calls it:** Stripe, or `stripe listen` on your computer. Never a browser.

**Input:** Stripe's event, exactly as sent, with its `stripe-signature` header. The store checks the signature against `STRIPE_WEBHOOK_SECRET`.

| Event | What happens |
| --- | --- |
| `checkout.session.completed` with `payment_status` `paid` | The order becomes `paid`, and the email and address are saved |
| `checkout.session.completed`, not yet paid | Nothing changes. The log says so |
| `checkout.session.expired` | A pending order becomes `expired` |
| Anything else | Nothing |

The order is found by Stripe's session id, never by the order number.

All answers have an empty body.

| Status | Meaning | What to do |
| --- | --- | --- |
| 200 | Recorded, or nothing to record | Nothing |
| 400 | Not signed by Stripe | Put the right signing secret in `.env` and restart |
| 500 | The store could not start or could not save it | Read the log and fix the cause. Stripe sends it again |

You can't sign a message by hand, so this one is refused:

<!-- check: webhook-400 -->
```sh
curl -i -X POST http://localhost:3000/stripe-webhook -d '{}'
```

```http
HTTP/1.1 400 Bad Request
```

To send real test messages, see [STRIPE-SETUP.md](STRIPE-SETUP.md).

## `GET /orders-check`

**Who calls it:** the scheduler of a host that can't run `npm run orders:check`, such as Vercel. It does the same work ([`orders:check`](SPEC.md#orderscheck)).

**Input:** the header `Authorization: Bearer <CRON_SECRET>`. Vercel sends it by itself.

All answers have an empty body and are `no-store`.

| Status | Meaning | What to do |
| --- | --- | --- |
| 200 | Every overdue order is settled | Nothing |
| 401 | The secret is wrong, or `CRON_SECRET` isn't set | Set it, and restart or deploy again |
| 500 | An order could not be settled, or the store could not start | Read the log. The next run tries again |

<!-- check: orders-check-401 -->
```sh
curl -i http://localhost:3000/orders-check
```

```http
HTTP/1.1 401 Unauthorized
```

## Payload's REST API

Payload gives every collection the usual REST routes. The admin uses them, and they follow the store's access rules: see [Who may do what](SPEC.md#who-may-do-what). [Payload's REST documentation](https://payloadcms.com/docs/rest-api/overview) describes the query parameters.

### What the public can reach

| Route | Gives | Hidden |
| --- | --- | --- |
| `GET /api/products`, `GET /api/products/<id>` | Products that are for sale | Other products, and `newVariantPrice` |
| `GET /api/variants`, `GET /api/variants/<id>` | Active variants of products for sale | Other variants, `totalStock` and `optionKey` |
| `GET /api/media`, `GET /api/media/file/<name>` | Every photo, also those of hidden products | Nothing |
| `POST /api/storage-s3-generate-signed-url`, only with a storage bucket | An address to upload one photo to, for an admin. Anyone else: 403 | - |
| `/api/orders`, `/api/admins` | Nothing: 403 | Everything |

Lists come in pages: `docs`, with fields such as `totalDocs` and `hasNextPage`.

#### Products

<!-- check: products -->
```sh
curl -i -g "http://localhost:3000/api/products?where[slug][equals]=blue-print&depth=0"
```

```http
HTTP/1.1 200 OK

{"docs":[{"id":"0193f6a0-0000-7000-8000-0000000000a1","title":"Blue Print","slug":"blue-print","forSale":true,"options":[{"name":"Size","values":["A4","A3","A2"]}]}],"totalDocs":1,"hasNextPage":false}
```

A product also has `description`, `photos`, dates and `variants`, which lists the ids of the variants you may read.

#### Variants

<!-- check: variants -->
```sh
curl -i -g "http://localhost:3000/api/variants?where[sku][equals]=BLUE-PRINT-A3&depth=0"
```

```http
HTTP/1.1 200 OK

{"docs":[{"id":"0193f6a0-0000-7000-8000-0000000000b2","product":"0193f6a0-0000-7000-8000-0000000000a1","name":"A3","options":[{"name":"Size","value":"A3"}],"sku":"BLUE-PRINT-A3","price":2600,"left":10,"active":true}],"totalDocs":1}
```

`left` is counted when you read it ([How stock is counted](DATABASE.md#how-stock-is-counted)).

#### A refused request

<!-- check: orders-403 -->
```sh
curl -i http://localhost:3000/api/orders
```

```http
HTTP/1.1 403 Forbidden

{"errors":[{"message":"You are not allowed to perform this action."}]}
```

### Logging in

Admins only. Shoppers have no accounts.

<!-- check: login -->
```sh
curl -i -X POST http://localhost:3000/api/admins/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"owner@example.com","password":"<your password>"}'
```

```http
HTTP/1.1 200 OK

{"message":"Authentication Passed","token":"<token>","user":{"email":"owner@example.com","collection":"admins"}}
```

Send the token on later calls, as `Authorization: JWT <token>`.

<!-- check: orders -->
```sh
curl -i -g "http://localhost:3000/api/orders?where[orderNumber][equals]=MC-7K4Q9XBT&depth=0" \
  -H "Authorization: JWT <token>"
```

```http
HTTP/1.1 200 OK

{"docs":[{"id":"0193f6a0-0000-7000-8000-0000000000c1","orderNumber":"MC-7K4Q9XBT","lines":[{"variant":"0193f6a0-0000-7000-8000-0000000000b2","sku":"BLUE-PRINT-A3","title":"Blue Print","variantName":"A3","unitPrice":2600,"quantity":1}],"total":2600,"status":"paid","email":"pat@example.com","shipping":{"name":"Pat Sample","line1":"1 Example Street","city":"Sampletown","state":"CA","postalCode":"00000","country":"US"},"shipped":false}]}
```

- A wrong email or password answers 401. Five wrong tries lock the login for 10 minutes, and a token lasts 2 hours (Payload's defaults).
- A password needs at least 12 characters.
- `forgot-password` answers 200, but the store has no email service, so nothing is sent. See [Lost admin password](DATABASE.md#lost-admin-password).

### Changing records

Change a price (in cents) and the total stock:

<!-- check: patch-variant -->
```sh
curl -i -X PATCH http://localhost:3000/api/variants/0193f6a0-0000-7000-8000-0000000000b2 \
  -H "Authorization: JWT <token>" \
  -H 'Content-Type: application/json' \
  -d '{"price":2400,"totalStock":5}'
```

```http
HTTP/1.1 200 OK

{"message":"Updated successfully.","doc":{"sku":"BLUE-PRINT-A3","price":2400,"totalStock":5,"left":4}}
```

`left` is 4 because one of the five is sold.

Mark an order shipped. It is the only order field that can change: others you send are ignored.

<!-- check: patch-order -->
```sh
curl -i -X PATCH http://localhost:3000/api/orders/0193f6a0-0000-7000-8000-0000000000c1 \
  -H "Authorization: JWT <token>" \
  -H 'Content-Type: application/json' \
  -d '{"shipped":true}'
```

```http
HTTP/1.1 200 OK

{"message":"Updated successfully.","doc":{"orderNumber":"MC-7K4Q9XBT","status":"paid","shipped":true}}
```

### Errors you may meet

Payload puts errors in an `errors` list.

| Status | When | What to do |
| --- | --- | --- |
| 400 | A field is wrong: a SKU already used or with other characters, a price under 50, a repeated option name, more than 100 combinations | Fix that field |
| 403 | You are not signed in as an admin, or nobody may do this, such as creating a variant | Sign in, or don't |
| 409 | Deleting a product or variant with orders, a product's last variant, or the last admin | Hide the product, switch the variant off, or make another admin first |

A SKU that is already used:

<!-- check: sku-400 -->
```sh
curl -i -X PATCH http://localhost:3000/api/variants/0193f6a0-0000-7000-8000-0000000000b2 \
  -H "Authorization: JWT <token>" \
  -H 'Content-Type: application/json' \
  -d '{"sku":"BLUE-PRINT-A4"}'
```

```http
HTTP/1.1 400 Bad Request

{"errors":[{"name":"ValidationError","data":{"errors":[{"message":"Value must be unique","path":"sku"}]},"message":"The following field is invalid: sku"}]}
```

A refused delete:

<!-- check: delete-409 -->
```sh
curl -i -X DELETE http://localhost:3000/api/variants/0193f6a0-0000-7000-8000-0000000000b2 \
  -H "Authorization: JWT <token>"
```

```http
HTTP/1.1 409 Conflict

{"errors":[{"message":"This variant has orders. Switch it off instead."}]}
```

A change or delete with `where` can succeed for some records and fail for others. Always read `errors`.
