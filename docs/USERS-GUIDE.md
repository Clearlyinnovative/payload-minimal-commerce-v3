# Users guide

You run the shop. This guide shows you how, without any code. The first part takes you from signing in to shipping your first order, in the order you'll do it. The second part is for the days after that.

**Your first sale**
1. [Sign in](#1-sign-in)
2. [Add a product](#2-add-a-product)
3. [Say how many you have](#3-say-how-many-you-have)
4. [Look at it in the shop](#4-look-at-it-in-the-shop)
5. [Find your first order](#5-find-your-first-order)
6. [Ship it](#6-ship-it)

**Running the shop**
- [New stock arrived](#new-stock-arrived)
- [Sell a product in sizes or colors](#sell-a-product-in-sizes-or-colors)
- [Change a price, code or photo](#change-a-price-code-or-photo)
- [Stop selling something](#stop-selling-something)
- [A customer wants their money back](#a-customer-wants-their-money-back)
- [Add a helper, or change a password](#add-a-helper-or-change-a-password)
- [When something looks wrong](#when-something-looks-wrong)

# Your first sale

We'll sell a print called Yellow Moon. Follow along with something of your own.

## 1. Sign in

Go to your shop's address and add `/admin` at the end, such as `https://your-shop.com/admin`. Type your email and password, and press **Login**. Your developer gives you your first email and password.

![The first screen, with four boxes: Products, Orders, Photos and Admins](images/dashboard.png)

This is your starting point. You'll spend nearly all your time in **Products** and **Orders**. To come back here from anywhere, press the logo at the top left. The **☰** button beside it opens a menu with the same four names.

## 2. Add a product

Press the **+** on the **Products** box.

![The form for a new product, with the title, slug and description filled in](images/new-product.png)

1. **Title:** the name shoppers see.
2. **Slug:** the end of the product's web address. Use small letters, numbers and hyphens, such as `yellow-moon`.
3. **Description:** a sentence or two about it.
4. **Photos:** press **Create New** and pick a picture from your computer. In **Alt**, say what the picture shows, for people who can't see it. Then press **Save** in that window.

   ![The photo window, with the picture chosen and its description typed in Alt](images/photo.png)

5. **For Sale:** tick it when you want shoppers to see the product.
6. **Options:** leave this empty for now. It's for [sizes and colors](#sell-a-product-in-sizes-or-colors).
7. **Price for new variants:** this is your product's price. Type a plain number, such as `45.00`. Step 3 explains the word *variant*.
8. Press **Save** at the top of the page.

The picture must be a PNG, JPEG or WebP file of 20 MB or less. If you add several, shoppers see the first one in the shop's list.

## 3. Say how many you have

Your product is saved, but nobody can buy it yet, because the shop doesn't know how many you have. Scroll down to **Variants**.

A **variant** is one version of a product that someone can buy. Yellow Moon comes in one version, so there is one row, called **Default**.

![The Variants table, with 10 typed under Total stock and the button Save variants (1 change)](images/stock.png)

1. Under **Total stock**, type how many you have.
2. Press **Save variants**, below the table.

The shop filled in **SKU** for you. It's a short code for your own use, so leave it for now.

**There are two save buttons.** **Save variants** saves this table. **Save** at the top saves everything else.

## 4. Look at it in the shop

Open your shop's address without `/admin`. Your product is in the list. Press it to see its page.

![The Yellow Moon page in the shop, with its photo, price, 10 left and the Add to cart button](images/shop-page.png)

That's it: you're selling. If it isn't there, check that **For Sale** is ticked and that you pressed **Save**.

## 5. Find your first order

**The shop doesn't send you a message when someone buys.** Look in **Orders** regularly. Stripe, which handles the payments, can also [email you for each one](https://support.stripe.com/questions/set-up-account-email-notifications).

![The list of orders, with one order for $45.00 that says Paid](images/orders.png)

**Shipped** says `false` until you tick it in step 6. Look at **Status**:

| Status | What it means | What you do |
| --- | --- | --- |
| **Paid** | The money arrived | Ship it |
| **Awaiting payment** | Someone is paying, or left halfway. Their items are held for a short time, from about 10 minutes to half an hour | Wait. Don't ship |
| **Not completed** | They didn't pay. The items are back in the shop | Nothing |

## 6. Ship it

Press the order number to open the order. Under **Lines** you see what was bought. Further down are the customer's email and address.

![The lower part of an order: total, status Paid, the customer's address and the Shipped box](images/order.png)

1. Check that **Status** says **Paid**.
2. Pack it and send it.
3. Tick **Shipped**, at the bottom, and press **Save**.

The tick is a note for you. The customer isn't told, so write to them yourself if you want them to know. They get a receipt only if [receipts are turned on in Stripe](https://docs.stripe.com/payments/checkout/receipts).

Your money and your payouts are in Stripe, not here.

# Running the shop

## New stock arrived

Go to **Products**, press the product's title, and scroll down to the **Variants** table. **Total stock** counts every piece you've ever had, including the ones you sold. **Left** is what shoppers can still buy.

So **add** the new pieces to the total. Say the total is 10 and 3 are left. When 5 more arrive, change the total to 15, and 8 are left. Press **Save variants**.

If a piece is lost or damaged, lower the total by one. You can do all this while the shop is open.

## Sell a product in sizes or colors

Say Green Hills comes in two sizes, with or without a frame.

1. Open the product, or [add a new one](#2-add-a-product).
2. Under **Options**, press **Add Option**. Type `Size` as the **Name**.
3. Under **Values**, type `A4` and press Enter, then `A3` and press Enter. The box says **Select a value**, but you type your own.
4. Press **Add Option** again for the next one, such as `Frame` with `None` and `Oak`.
5. Press **Save** at the top.

The shop makes a row for every combination, each with its own price and stock. New rows start with a stock of 0, so fill that in and press **Save variants**. Here they are, filled in:

![The Variants table for Green Hills, with four rows, each with its own price and stock](images/variants.png)

You can have up to 3 options and 100 combinations. With many rows, use **Search name or SKU** and **Show** above the table, or press a column's heading to sort it. **Save variants** also saves changed rows that a search is hiding.

**Changing options later.** Add a value and new rows appear. Remove one and its rows are switched off, not deleted, so they come back if you add it again. If you *rename* a value, the shop treats it as a new one: you get new rows with a stock of 0, and the old ones are switched off. The same happens to every row when you add or remove a whole option, such as `Frame`, so type the stock again, and any price that isn't the **Price for new variants**. Press **Save** at the top after any of these changes.

## Change a price, code or photo

**The price.** Open the product, type the new price on its row in the **Variants** table, and press **Save variants**. (**Price for new variants**, above the table, is only for rows made later.)

**The code.** A **SKU** is your own short code for one version, such as `YELLOW-MOON-A3`. Change it on the same row, and press **Save variants**. Use letters, numbers, `.`, `_` and `-`, and no spaces. Each code can be used once.

Orders you already have keep the old price and code. If a row can't be saved, the reason appears under it, and what you typed stays there. The other rows are saved.

**A photo for one version.** Press **Add photo** on its row. In the window that opens, press **Create New** or **Choose from existing** under **Photo**, then press **Save** in that window. A version without its own photo shows the product's first one.

## Stop selling something

- **A whole product:** untick **For Sale** and press **Save**. Tick it again to bring it back.
- **One size or color:** untick **Active** on its row and press **Save variants**.

You can delete a product only if it has no orders, not even unpaid ones: open it, press **⋮**, then **Delete**, then **Confirm**. Once it has an order, it stays, because your sales records must stay complete. Hiding it does the same job.

## A customer wants their money back

You do this in Stripe, not here.

1. Copy the order number, such as `MC-7K4Q9XBT`.
2. In Stripe, find the payment. Its description has the same number.
3. [Refund it there](https://docs.stripe.com/refunds).

**The order here still says Paid**, so keep your own note and don't ship it. If you still have the piece, or it comes back and you can sell it again, add 1 to its **Total stock**.

If a customer disputes a payment with their bank, that also shows only in Stripe.

## Add a helper, or change a password

- **Add someone:** go to **Admins**, press **Create New**, and type their email and a password of at least 12 characters. They can do everything you can.
- **Change a password:** open the person under **Admins**, press **Change Password**, type the new one twice and press **Save**.
- **Locked out after five wrong tries?** Wait 10 minutes. Or ask another admin to open your email under **Admins** and press **Force Unlock**.
- **Forgot your password?** The **Forgot password?** link can't help, because the shop doesn't send email. Ask another admin to change it, or your developer to [make you a new login](DATABASE.md#lost-admin-password).

## When something looks wrong

| What you see | What to do |
| --- | --- |
| A product isn't in the shop | Tick **For Sale** and press **Save**. At least one row must be **Active** |
| It says sold out | Check **Left** in the **Variants** table. If it's 0, raise **Total stock** |
| A price is refused | Type a plain number with a dot and no currency sign, such as `45.00`. In dollars, the lowest is 0.50 |
| **Your variant changes are not saved. Leave anyway?** | Go back and press **Save variants** |
| Stripe shows a payment, but the order doesn't say **Paid** | Don't ship yet. Tell your developer at once: the link from Stripe to your shop is probably broken |
| An order says **Awaiting payment** for hours | Ask your developer to look at it |
| An order can't be changed or deleted | That's on purpose: it records what was paid. You can only tick **Shipped** |
| The browser's Back button doesn't change the page | Use the links at the top of the page |

One rare case: a payment can arrive after its order was **Not completed**, and the piece may then have been sold twice. The shop doesn't warn you here, so ask your developer to watch for it. If you can't send the piece, refund it.
