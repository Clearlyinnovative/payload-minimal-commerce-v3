# Run the store on Vercel

This branch is the same store as `main`, plus the two things Vercel needs:

- **Photos go to a storage bucket**, because Vercel doesn't keep files.
- **An address, `/orders-check`**, that Vercel calls every 15 minutes, because it can't run `npm run orders:check`.

The guide sets up a **test site**: Stripe in test mode, and Neon for both the database and the photos. **We recommend Neon's free plan for testing.** One account covers both, with 1 GB for the database and 5 GB for photos.

You need a [Vercel account](https://vercel.com/signup), Node as in the [README](../README.md#run-it-on-your-computer), and a Stripe account in test mode. Use a new copy of the store, not one you already run on your computer: its `.env` will point at the site's database, so running the store or its commands in this folder changes the site's own data.

## Set it up

1. **Get the store and Vercel's tool.** Run these one at a time:

   ```bash
   npx create-next-app@latest my-store --skip-install --example https://github.com/Clearlyinnovative/payload-minimal-commerce-v3/tree/vercel
   ```

   ```bash
   cd my-store
   ```

   ```bash
   npm ci
   ```

   ```bash
   npm install --global vercel@latest
   ```

   ```bash
   vercel login
   ```

2. **Create the Vercel project.** Run `vercel link` and choose a new project. Its name becomes the address: `my-store` would give `https://my-store.vercel.app`. Pick a name nobody else will have, and use it from here on wherever this guide says `my-store`.

3. **Add the free Neon database.** `iad1` is Washington, D.C. Neon's photo storage also works in `cle1`, `fra1` and `sin1`.

   ```bash
   vercel install neon --name my-store-db --billing-plan free_v3 --meta region=iad1 --meta auth=false -e production --no-env-pull
   ```

4. **Create the photo bucket.** On Vercel, open your project's **Storage** tab, choose the database and open it in Neon. There, open **Object storage** and create a bucket named `store-photos` with **Private** access. Keep nothing else in it: the store shows what is in it to anyone who knows the name.

5. **Fill in `.env`.** Copy the example, then add Neon's settings to the end, where they win over the lines above:

   ```bash
   cp .env.example .env
   ```

   ```bash
   vercel env pull .env.neon --environment production --yes
   ```

   ```bash
   grep -E '^(DATABASE_URL|AWS_[A-Z0-9_]+)=' .env.neon >> .env
   ```

   ```bash
   rm .env.neon
   ```

   The last lines of `.env` should now hold a long `postgres` address and the `AWS_` values. If they are missing or empty, copy them from Neon: **Connect** shows the database's address, and the bucket's page the rest.

   Then set these in `.env`, without quotes or spaces:

   | Setting | Value |
   | --- | --- |
   | `SITE_URL` | `https://my-store.vercel.app`, with your project's name |
   | `PAYLOAD_SECRET` and `CRON_SECRET` | Run `openssl rand -hex 32` for each |
   | `S3_BUCKET` | `store-photos` |
   | `STRIPE_SECRET_KEY` | Your test key ([where it is](STRIPE-SETUP.md)) |
   | `STRIPE_WEBHOOK_SECRET` | In Stripe's test mode, [add a webhook](STRIPE-SETUP.md#a-live-site) for `https://my-store.vercel.app/stripe-webhook`, and copy its signing secret |

6. **Copy the settings to Vercel.** Neon has already put its own there. This sends the rest from `.env`:

   ```bash
   for name in SITE_URL PAYLOAD_SECRET CRON_SECRET S3_BUCKET STRIPE_SECRET_KEY STRIPE_WEBHOOK_SECRET CURRENCY SHIPPING_COUNTRIES CHECKOUT_MINUTES DEMO_MODE; do grep "^$name=" .env | tail -1 | cut -d= -f2- | tr -d '\n' | vercel env add "$name" production --force --yes; done
   ```

7. **Prepare the database**, from your computer. The first command makes the tables, the second your login, and the third adds sample prints:

   ```bash
   npm run migrate
   ```

   ```bash
   npm run admin:create
   ```

   ```bash
   npm run seed
   ```

   A long warning about SSL modes is normal.

8. **Put it online:**

   ```bash
   vercel deploy --prod
   ```

   Your site's address is under **Domains** on the project's page on Vercel. Ignore the longer one the command prints, which is for this one release. If the address under **Domains** isn't your `SITE_URL`, correct it in `.env` and in Stripe's webhook, then do steps 6 and 8 again. The admin is at that address with `/admin` at the end.

9. **Buy something** with Stripe's test card, `4242 4242 4242 4242`, any future date and any three digits. The order should show as **Paid** in the admin within seconds.

## Check that the schedule runs

On Vercel, open your project's **Schedules**, choose `orders-check` and press **Run Schedule**. The run should not fail. If every run fails, `CRON_SECRET` is probably missing: do step 6 again, then deploy. The reason for a failed order is in the project's logs.

## How long items are held

The check runs every 15 minutes, on every Vercel plan. An abandoned checkout is ended at the first check after `CHECKOUT_MINUTES`. With 10 minutes, an item comes back after 10 to 26 minutes on the Pro plan. The free plan may start each check up to 15 minutes late, so there it can take about 31 minutes, when Stripe's own page ends and its message frees the items in any case.

On the Pro plan you can check every minute: in `vercel.json`, change `*/15 * * * *` to `* * * * *`.

## Updates

Vercel doesn't change your database. When an update has a new file in `src/migrations/`, [back up](DATABASE.md#backup), run `npm run migrate` from your computer, and then deploy.

## Before you sell for real

- Follow [Going live](../README.md#going-live). On Vercel, that means doing steps 2 to 8 of this guide again with a new project, database and bucket and your live Stripe values, but without `npm run seed`. `vercel.json` already schedules the order check.
- Vercel's [terms](https://vercel.com/legal/terms) allow only personal, non-commercial use on the free plan, so a real shop needs Pro.
- Back up the bucket as well as the database.

## Another storage service

Any service that speaks S3 should do. We have only tried Neon.

| Service | `AWS_ENDPOINT_URL_S3` | `AWS_REGION` |
| --- | --- | --- |
| [Cloudflare R2](https://developers.cloudflare.com/r2/) | `https://<account id>.r2.cloudflarestorage.com` | `auto` |
| Amazon S3 | Leave it out | The bucket's region |

Neon's settings are already in the Vercel project under the same names, so replace them there with the other service's. The bucket must be private, and its CORS rules must allow `PUT` from your `SITE_URL` with any header. A new Neon bucket allows that already.

**Moving photos you already have:** copy every file from `media/` to the top of the bucket, with the same names.
