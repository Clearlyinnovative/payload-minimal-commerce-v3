# Set up Stripe

This connects the store on your computer to a Stripe **test mode** account or sandbox. No real money moves. Never use a live key here.

## 1. Install Stripe's command-line tool

You need version 1.51.0 or newer. On a Mac with Homebrew:

```
brew install stripe/stripe-cli/stripe
stripe --version
```

If you already have an older one, run `brew update && brew upgrade stripe/stripe-cli/stripe`. For other systems, see [Stripe's install page](https://docs.stripe.com/cli/install).

## 2. Sign in

```
stripe login
```

It shows a code and opens Stripe in your browser. Check that the browser shows the same code, choose the account or sandbox you want to test with, and allow access. The sign-in runs out after a while. When a command says the key has expired, run `stripe login` again.

## 3. Add your secret key

1. Open the [API keys page](https://dashboard.stripe.com/test/apikeys). Check that it shows the **same account or sandbox** you chose in step 2. If they differ, purchases work but their messages never reach your store.
2. Create a secret key named after this store, and copy it. It starts with `sk_test_`. An existing key works too, but don't rotate one that another project may use: rotating replaces it, and that project stops working.
3. In `.env`, put it after `STRIPE_SECRET_KEY=`. Never commit `.env` or paste the key anywhere else.

You can use a restricted key (`rk_test_`) instead. The store creates, reads and expires checkout sessions, so give it **Write** on Checkout Sessions, which includes reading ([permissions](https://docs.stripe.com/keys/permissions-reference)). We have not tried a restricted key. If checking out or `orders:check` fails with one, the store's log names Stripe's error.

## 4. Pass Stripe's messages to your computer

Stripe tells the store about a payment by sending a signed message. In a second terminal, run this and leave it running:

```
stripe listen --latest --all-snapshot --forward-to localhost:3000/stripe-webhook
```

It prints a signing secret that starts with `whsec_`. Put it in `.env` after `STRIPE_WEBHOOK_SECRET=`, then restart the store, because settings are read only at startup.

## 5. Make a test purchase

[Set up the store](../README.md#run-it-on-your-computer) and start it. Open http://localhost:3000, open a product, choose its options if it has any, press Add to cart, open the cart and press Checkout. A new variant starts with stock 0, so set the stock first. The samples made by `npm run seed` have some stock already. On Stripe's page, use:

- card `4242 4242 4242 4242`
- any future date, any three-digit code
- any name, email and address in a country listed in `SHIPPING_COUNTRIES`

The order shows as **Paid** in the admin at http://localhost:3000/admin, under its order number (such as `MC-7K4Q9XBT`), with the email, name and address. In Stripe, the payment's description shows the same number and what was bought. The store's log uses the number too.

To try backing out, press Checkout and use the **back arrow on Stripe's page**, or your browser's Back button. The items are for sale again at once. See [How long items are held](SPEC.md#how-long-items-are-held).

## 6. Recover a missed message

If `stripe listen` was off during a payment, the order stays **Awaiting payment**, although Stripe has the money. Either run [`npm run orders:check`](SPEC.md#orderscheck) once the order is older than `CHECKOUT_MINUTES`, or start `stripe listen` again, find the payment's message and send it once more:

```
stripe events list --type checkout.session.completed --limit 5
stripe events resend <event id>
```

The event id starts with `evt_`. The order becomes paid. Sending the same message twice does no harm.

## A live site

A live site must have its own webhook: the address Stripe calls when a checkout is paid or runs out. `stripe listen` is only for your own computer. **Without the webhook, paid orders don't show as paid.**

In Stripe, in live mode, add an event destination for `https://<your site>/stripe-webhook` with the events `checkout.session.completed` and `checkout.session.expired`. Choose the **Snapshot** format, not Thin, and the newest API version. Put that destination's signing secret, which starts with `whsec_`, in the site's `STRIPE_WEBHOOK_SECRET` and restart. It is not the one `stripe listen` printed. A test site on the internet needs the same, made in test mode.

Keep the signing secret as private as the key. Whoever knows it can sign a message that marks an order as paid without paying. With a live key, the store doesn't start until this setting looks like a real secret, so the example from `.env.example` can't go live.

To see whether messages arrive, open the destination in Stripe's Workbench and its [Event deliveries](https://docs.stripe.com/webhooks) tab. A failed one can be sent again from there.

Follow [Going live](../README.md#going-live) before you switch keys.

## If something goes wrong

These are for your own computer. On a live site, look at the destination's Event deliveries in Stripe where this says `stripe listen`.

| What you see | What to check |
| --- | --- |
| "The payment page could not be opened" | `STRIPE_SECRET_KEY` is mistyped, still the placeholder, or lacks a permission. The store's log says more |
| Signing in to the admin doesn't work, or the store started on another port | Something else uses port 3000. See [If port 3000 is taken](../README.md#if-port-3000-is-taken) |
| The order stays **Awaiting payment** after paying | `stripe listen` is running, and is signed in to the same account as the key |
| `stripe listen` shows answer 400 | `STRIPE_WEBHOOK_SECRET` is not the one `stripe listen` printed, or the store was not restarted |
| `stripe listen` shows answer 500 | The store could not save the order. Read its log, fix the cause, then run `stripe events resend <event id>` |
| `stripe listen` shows answer 503 | The store has no admin yet. Run `npm run admin:create` |
