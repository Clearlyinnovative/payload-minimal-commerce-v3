# The Railway template

For whoever maintains this store's "Deploy on Railway" button. It is what the [template](https://docs.railway.com/templates/create) holds, so that it can be checked or built again. To use the template, see [RAILWAY.md](RAILWAY.md).

**Address:** https://railway.com/deploy/minimal-commerce-payload-397

**Name:** Minimal Commerce (Payload 3.97)

**Description** (75 characters at most): A small Payload 3.97 and Next.js store with a cart and Stripe checkout.

The name and description give Payload's version, so change them when `package.json` moves to a new one.

People who deploy it must be able to read the repository, so it has to be public before the button works for anyone else. To save the template while the repository is private, give Railway's GitHub app access to it.

## `Postgres`

Railway's PostgreSQL database, added from **Add New**, then **Database**. Nothing to change.

## `store`

| Setting | Value |
| --- | --- |
| Source | This repository, branch `main` |
| Public networking | HTTP, port `8080` |
| Volume | Mounted at `/app/media` |
| Pre-deploy command | `npm run migrate` |
| Start command | `npm run start` |
| Healthcheck path | **None.** The store answers 503 until it has an admin, so a health check would fail the first deploy |

Variables, for the raw editor:

```
DATABASE_URL="${{Postgres.DATABASE_URL}}"
PAYLOAD_SECRET="${{secret(64, 'abcdef0123456789')}}"
SITE_URL="https://${{RAILWAY_PUBLIC_DOMAIN}}"
STRIPE_SECRET_KEY=""
STRIPE_WEBHOOK_SECRET="whsec_change-me-${{secret(32, 'abcdef0123456789')}}"
CURRENCY="usd"
SHIPPING_COUNTRIES="US"
CHECKOUT_MINUTES="10"
DEMO_MODE="false"
RAILPACK_NODE_VERSION="24"
PORT="8080"
```

- `STRIPE_SECRET_KEY` is empty, so whoever deploys is asked for it.
- `STRIPE_WEBHOOK_SECRET` can't be known before the address exists. The made-up value lets the store build, is different in every deployment, so nobody can guess it, and is refused with a live Stripe key.
- `RAILPACK_NODE_VERSION` keeps the build on Node 24. Without it, Railway's builder reads `engines` in `package.json` and would likely pick the newest line. [RAILWAY.md](RAILWAY.md) gives the console a path with `24` in it, so change it there and on both services together.

## `orders-check`

| Setting | Value |
| --- | --- |
| Source | This repository, branch `main` |
| Start command | `npm run orders:check` |
| Cron schedule | `*/5 * * * *`, Railway's shortest |
| Public networking, volume, pre-deploy command | None |

Variables:

```
DATABASE_URL="${{store.DATABASE_URL}}"
PAYLOAD_SECRET="${{store.PAYLOAD_SECRET}}"
SITE_URL="${{store.SITE_URL}}"
STRIPE_SECRET_KEY="${{store.STRIPE_SECRET_KEY}}"
STRIPE_WEBHOOK_SECRET="${{store.STRIPE_WEBHOOK_SECRET}}"
CURRENCY="${{store.CURRENCY}}"
SHIPPING_COUNTRIES="${{store.SHIPPING_COUNTRIES}}"
CHECKOUT_MINUTES="${{store.CHECKOUT_MINUTES}}"
DEMO_MODE="${{store.DEMO_MODE}}"
RAILPACK_NODE_VERSION="24"
```

## The button

Use this wherever the button goes, as [RAILWAY.md](RAILWAY.md) does:

```md
[![Deploy on Railway](https://railway.com/button.svg)](https://railway.com/deploy/minimal-commerce-payload-397)
```

The template is [in Railway's marketplace](https://railway.com/deploy/minimal-commerce-payload-397). Publishing it there changed its address, and the old one stopped working. After you publish, unpublish or rename it, open the address again. If it changed, change it here, in [RAILWAY.md](RAILWAY.md), in the [README](../README.md#put-it-online) and on the [store's page](https://clearlyinnovative.github.io/payload-minimal-commerce-v3/).
