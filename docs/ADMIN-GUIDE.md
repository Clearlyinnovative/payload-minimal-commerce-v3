# Admin guide

For the person who runs the shop. Each heading is one task.

## Sign in

Open your shop's address with `/admin` at the end, type your **Email** and **Password**, and press **Login**. The menu has **Products**, **Orders**, **Photos** and **Admins**.

Five wrong passwords lock the login for 10 minutes.

## Words used here

- A **product** is the thing you sell, such as a print.
- A **variant** is one version of it that a shopper can buy, such as the A3 size. Price and stock belong to the variant.
- A **SKU** is your own short code for a variant, such as `BLUE-PRINT-A3`.

## Type a price

Type prices the normal way, such as `18.00`, with a dot and no currency sign. If the shop's currency has no decimals, such as yen, type whole numbers. A price the shop can't read, or with too many decimals, is refused. It is never rounded for you.

The lowest price is 0.50 in dollars.

## Add a simple product

A simple product has no sizes or colors.

1. Open **Products** and create a new one.
2. Type a **Title** and a **Slug**. The slug is the end of the page address: small letters, numbers and single hyphens, such as `red-sun`.
3. Add a **Description** and **Photos** if you like.
4. Leave **Options** empty.
5. Type the **Price for new variants**.
6. Tick **For Sale** when you want shoppers to see it.
7. Press **Save**.

The shop makes one variant, named **Default**. It starts with stock 0, so it shows as sold out. [Set its stock](#set-price-and-stock) next.

## Add a photo

Under **Photos**, press **Create New**, choose a file, type a short description in **Alt**, and save. A photo must be PNG, JPEG or WebP, and at most 20 MB. **Choose from existing** picks one you have uploaded. The first photo of a product is shown in the shop's list.

## Add a product with sizes and colors

1. Do steps 1 to 3 of [a simple product](#add-a-simple-product).
2. Under **Options**, press **Add Option**. Type `Size` as its **Name**. Under **Values**, type each value, such as `A4` and `A3`, and press Enter after each. The box says **Select a value**, but you type your own.
3. Add another option. Name it `Color`, with values such as `Black` and `White`.
4. Type the **Price for new variants**.
5. Tick **For Sale** when you want shoppers to see it.
6. Press **Save**.

The shop makes one variant for every combination: here A4 / Black, A4 / White, A3 / Black and A3 / White. Each has your price, stock 0 and a suggested SKU. [Set the stock](#set-price-and-stock) for each.

You can have up to 3 options and up to 100 combinations.

Google's product data understands option names spelled `Size`, `Color`, `Material` and `Pattern`. Other names work in the shop all the same.

## Set price and stock

Open the product. Under **Variants**, a grid lists each one with its **Photo**, **Name**, **SKU**, **Price**, **Total stock**, **Left** and **Active**.

1. Change the price or total stock in any row.
2. Press **Save variants**.

If a row can't be saved, it says why under the field and keeps what you typed. The other rows are saved.

**Save variants** is separate from the product's own **Save** button. If you leave with unsaved changes, you are asked **Your variant changes are not saved. Leave anyway?**

**Price for new variants** only sets the price of variants made later. Changing it doesn't change the variants you have.

## Find a variant in the grid

- **Sort:** click any column heading but **Photo**. Click again to turn the order around.
- **Search:** type part of a name or SKU under **Search name or SKU**.
- **Show:** choose **All**, **Active**, **Switched off** or **Sold out**.

The grid says how many you are looking at, such as "3 of 12 variants". While you type a change, the row stays where it is. It moves only after it is saved.

**Save variants** saves every changed row, also rows your search or choice is hiding. The button says how many changes there are.

## Restock

**Total stock** is every piece you have ever had to sell, including the sold ones. **Left** is what can still be bought. The shop counts it for you.

So to restock, **add** the new pieces to the total. If the total is 10, 3 are left, and 5 more arrive, type 15. Then press **Save variants**.

If pieces are lost or damaged, lower the total by that number.

You can change stock while the shop is selling. A shopper who checks out at the moment you save waits until the save is done.

## Hide a product

1. Open the product.
2. Untick **For Sale**.
3. Press **Save**.

It leaves the shop at once. Its variants and orders are kept. Tick the box to bring it back.

## Hide one variant

1. Open the product.
2. In the grid, untick **Active** on that row.
3. Press **Save variants**.

Shoppers can't buy it. It stays off until you tick it again, also when you change the product's other options. If you remove its own option value and later bring it back, it comes back on. If every variant is off, the product leaves the shop.

## Change a SKU

1. Open the product.
2. Type the new SKU in that row.
3. Press **Save variants**.

A SKU can have letters, numbers, `.`, `_` and `-`, up to 64 characters. No spaces. It is saved in capitals. No two variants can share one.

Old orders keep the old SKU. A link that ends in `?variant=` with the old SKU no longer picks that variant.

## Give a variant its own photo

1. Open the product.
2. Under **Variants**, press **Add photo** on the variant's row.
3. Under **Photo**, press **Choose from existing** or **Create New**, then press **Save**.

The grid now shows the photo. Press it to change it. A variant that says **Add photo** has none of its own, and the shop shows the product's first photo.

## Change a product's options

Press **Save** on the product after changing them, then check the grid.

| What you do | What happens |
| --- | --- |
| Add a value, such as `A2` | New variants appear, with stock 0 |
| Remove a value | Its variants are switched off, not deleted |
| Bring a value back | Its old variants are switched on again |
| Add or remove a value while some variants are switched off by you | Those stay off |
| Rename a value | The shop sees a new value: a new variant with stock 0, and the old one switched off |
| Add or remove a whole option | Every combination changes, so the old variants are switched off. New combinations start with stock 0. Ones you had before come back as they were |

Set the stock again for new variants.

## Find an order

Open **Orders**. Each order has an order number, such as `MC-7K4Q9XBT`. Type it in **Search by Order Number**, or press **Filters** and filter by **Status**. Open the order to see what was bought, one line for each item with its **SKU**. It also shows the **Total**, and the customer's **Email** and address under **Shipping**.

To match a payment in Stripe with an order, open the payment there. Its description starts with the order number, such as `Order MC-7K4Q9XBT`.

## Hear about new orders

**The shop doesn't tell you, or your customer, about an order.** Open **Orders** regularly and filter by **Status** Paid. You can also have Stripe [email you for each payment](https://support.stripe.com/questions/set-up-account-email-notifications). Your customer gets a receipt only if [receipts](https://docs.stripe.com/payments/checkout/receipts) are turned on in Stripe. The money and your payouts are in Stripe, not here.

## Mark an order shipped

1. Open the order.
2. Check that its **Status** is **Paid**.
3. Tick **Shipped** and press **Save**.

The shop sends no message to the customer when you do this.

## Refund or cancel an order

The shop can't do this. [Refund the payment in Stripe](https://docs.stripe.com/refunds): find it by the order number in its description.

**The order here still says Paid.** Nothing marks it as refunded, so keep your own note, and don't ship it by mistake. If you have the piece and can sell it again, add it back to **Total stock**.

A disputed payment (a chargeback) is also handled in Stripe, and doesn't show here.

## What each order status means

| Status | Meaning | What to do |
| --- | --- | --- |
| **Awaiting payment** | A shopper is paying, or left without finishing. The items are held for them for a short time | Wait. Don't ship |
| **Paid** | Stripe confirmed the payment | Ship it |
| **Not completed** | The checkout ended without payment: the shopper went back, ran out of time, or the payment page didn't open. The items are free again | Nothing |

How long items are held is a setting your developer chose, usually 10 minutes.

If an order stays **Awaiting payment** for hours, ask your developer to check it. If Stripe shows a payment but the order doesn't say **Paid**, tell your developer at once: the link from Stripe to the shop is probably broken. Don't ship until it is sorted out.

An order can stay **Awaiting payment** for good without holding anything: its payment page never opened. It does no harm.

A payment for an order that is already **Not completed** shouldn't happen, because its checkout has ended. If one ever arrives, the order becomes **Paid**, and the piece may have been sold twice. The admin doesn't warn you: only the store's log does, so ask your developer to watch it. If you can't send it, refund it.

## Delete a product or variant

You can delete a product that has never had an order. Its variants go with it. Open it, press the **⋮** button, then **Delete** and **Confirm**.

To delete one variant, press **Open** on its row and delete it there. It must have no orders, and it can't be the product's only variant. If its option value is still on the product, the next save of the product makes it again.

## Admins and passwords

To add a person, open **Admins**, create a new one, and type their **Email**, **New Password** and **Confirm Password**. A password needs at least 12 characters.

To change a password, open that login under **Admins**, press **Change Password**, type it twice and press **Save**. **Force Unlock** ends a lock after too many wrong tries.

The **Forgot password?** link sends nothing, because the shop has no email. If another admin can sign in, ask them to change your password. If nobody can, your developer can [make a new login](DATABASE.md#lost-admin-password).

You can't delete the last admin.

## Going back after opening a list

If you opened a list by its address or reloaded it, then opened an item, your browser's Back button changes the address but not the page. Use the menu, or the links at the top of the page.

## What can't be done, and why

| You can't | Why | Do this instead |
| --- | --- | --- |
| Delete a product or variant that has orders | Your sales records must stay complete | Hide it, or switch it off |
| Delete a product's last variant | A product needs something to sell | Hide the product |
| Create a variant by hand | The shop makes them from the options | Add an option value |
| Change anything on an order except **Shipped** | An order records what was agreed and paid | Handle changes and refunds in Stripe |
| Delete an order | It is a sales record | Leave it |
| Use one SKU twice | A SKU must point to one thing | Choose another |

A refund made in Stripe doesn't change the order or the stock. If the piece comes back and you can sell it again, add 1 to its total stock.
