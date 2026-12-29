# Run the store on Railway

This sets up a **test site**, with Stripe in test mode. A Railway [template](https://docs.railway.com/templates/deploy) creates three things for you:

- **`store`:** the shop and its admin, with a disk (a *volume*) that keeps your photos.
- **`orders-check`:** runs `npm run orders:check` every 5 minutes, then stops.
- **`Postgres`:** the database.

The store is the same as the [`main` branch](../README.md). Nothing in the code is special to Railway. [See what it looks like](https://clearlyinnovative.github.io/payload-minimal-commerce-v3/).

## Before you start

- A [Railway](https://railway.com) account. **This costs money:** take the Hobby plan, which is [$5 a month and includes $5 of use](https://docs.railway.com/pricing/plans). You pay more if you use more. The Free plan can't run the store: it allows [one volume and no scheduled jobs](https://docs.railway.com/pricing/free-plan), and this store needs two volumes and one scheduled job. A new account's trial can run it for up to 30 days or $5 of use, if Railway has verified your GitHub account. When the trial ends, the whole store stops, and 30 days later Railway deletes its photos and data. Move to Hobby before then.
- A [Stripe](https://stripe.com/global) account in test mode, and your [test secret key](STRIPE-SETUP.md#3-add-your-secret-key), which starts with `sk_test_`.

## Set it up

1. **Deploy the template.**

   [![Deploy on Railway](https://railway.com/button.svg)](https://railway.com/deploy/minimal-commerce-payload-397)

   It asks you for two things. On `store`, press **Configure** and paste your test key as `STRIPE_SECRET_KEY`. On `orders-check`, press **Configure** and save the schedule that is already filled in. Then press **Deploy**.

   Wait until `store` shows as deployed. A wrong setting makes the build fail, and its log names the setting.

2. **Find your address.** Choose `store`, open **Settings**, and look under **Public Networking**. It ends in `.up.railway.app`. Opening it shows **This store isn't set up yet**. That is right: the store stays closed until it has an admin.

3. **Tell Stripe where to send payment messages.** In Stripe's test mode, [add a webhook](STRIPE-SETUP.md#a-live-site) for `https://<your address>/stripe-webhook`, and copy its signing secret, which starts with `whsec_`. In Railway, choose `store`, open **Variables**, and replace the value of `STRIPE_WEBHOOK_SECRET` with it. The value there now is a made-up one. Then press **Deploy** to apply the change. (`orders-check` doesn't use this one.) Railway may put a warning about egress fees beside `SITE_URL`. Leave it as it is: it is the address shoppers use.

4. **Open a terminal inside your store.** In Railway, choose `store`, then **Console**. It opens in your browser, in the store's folder, so there is nothing to install. Each time you open it, first tell it where Node is:

   ```bash
   export PATH="/mise/installs/node/24/bin:$PATH"
   ```

5. **Make your admin login.** In the same console, run this. It asks for an email and a password of at least 12 characters:

   ```bash
   npm run admin:create
   ```

   The shop is now open. The admin is at your address with `/admin` at the end.

6. **Add sample products**, if you want something to try. Never do this on a real shop: they are made up, and for sale.

   ```bash
   npm run seed
   ```

7. **Buy something** with Stripe's test card, `4242 4242 4242 4242`, any future date and any three digits. The order should show as **Paid** in the admin within seconds. If it takes minutes, the webhook isn't working and only `orders-check` found the payment: do step 3 again.

## Check that the order check runs

Choose `orders-check` and open its latest run's log. It should hold a line such as `orders:check: 0 overdue, 0 failed.` A run that fails means the check did not finish: the lines above say why.

## How long items are held

`CHECKOUT_MINUTES` is 10. An abandoned checkout is ended by the first check after that, so its items usually come back after 10 to 15 minutes. Railway [doesn't promise the exact minute](https://docs.railway.com/cron-jobs), and 5 minutes is its shortest schedule. If the check doesn't run, the items come back when Stripe's own page ends, after 31 minutes, as long as the webhook works. With neither, they stay held.

## Change settings

Change them on `store`, under **Variables**, then press **Deploy**. `orders-check` copies `store`'s settings, so redeploy it after any change: choose `orders-check`, open **Deployments**, press the three dots on the latest one and choose **Redeploy**. Then look at its next run's log, to see that it still works.

## Your photos and your data

Photos are on the volume attached to `store`, and everything else is in `Postgres`. Each deploy of `store` [stops it for a moment](https://docs.railway.com/volumes/reference), because of the volume.

Neither is backed up until you say so. In the **Backups** tab of `store` and of `Postgres`, [set a schedule](https://docs.railway.com/volumes/backups). Backups are billed by their size.

## Change the code

A store made from the template runs from the template's repository. To change it, open `store`, then **Settings**, and [eject](https://docs.railway.com/templates/deploy#eject-from-template-repository): that makes your own copy on GitHub, which Railway then deploys. Don't eject a second time for `orders-check`. Open its **Settings**, and under **Source** connect the copy you just made.

The database is updated by itself before each release (`npm run migrate`). If that fails, the release stops and the old one stays up.

## Before you sell for real

Deal with [everything on this list](../README.md#before-you-sell-for-real). [Going live](../README.md#going-live) explains the steps for any host. On Railway, do them this way instead, with the order check every 5 minutes, not every minute:

1. Deploy the template into a **new project**, with your **test** key, so the live store has a new, empty database. Don't run `seed` there. The build refuses a live key while the webhook secret is still the made-up one.
2. If you [add your own domain](https://docs.railway.com/networking/domains/working-with-domains), do it now, and set `SITE_URL` on `store` to exactly that `https://` address, in small letters with no slash at the end. Wait until Railway shows the domain as working.
3. In Stripe's **live** mode, add a webhook for `https://<your address>/stripe-webhook`.
4. On `store`, replace `STRIPE_SECRET_KEY` with your live key and `STRIPE_WEBHOOK_SECRET` with the new webhook's secret, both before you press **Deploy**. Set `CURRENCY` and `SHIPPING_COUNTRIES` to yours: the template has `usd` and `US`. Then redeploy `orders-check`, as under [Change settings](#change-settings). Its next run's log should say `0 failed`.
5. Make your admin login, as in steps 4 and 5 of [Set it up](#set-it-up).
6. Make one small real purchase, see that it shows **Paid**, and refund it in Stripe. The order stays **Paid**, so add 1 to that variant's total stock.
7. Start a second checkout, then close Stripe's page without paying. Within about 15 minutes the order should show **Not completed**. That shows `orders-check` works with your live key.

If you add or change your domain later, change `SITE_URL` on `store` and deploy it, redeploy `orders-check`, and change the webhook's address in Stripe.

Read [the log](SPEC.md#what-to-watch-in-the-log) of both services now and then. Some problems show up nowhere else.

## Remove it

To stop paying for the test site, delete the project: open its **Settings**, then **Danger**. That removes the database and the photos for good. Delete the webhook in Stripe too.
