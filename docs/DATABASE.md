# The database

For developers who are new to Payload. It describes the database as the first migration builds it, and how the code in `src/` uses it. What the store does is in [SPEC.md](SPEC.md), why the tricky code looks as it does is in [PATTERNS.md](PATTERNS.md), and the routes are in [API.md](API.md).

## Overview

- **Postgres 16.** The store's only database.
- **Payload builds the tables** from the collections in `src/`. You don't write `CREATE TABLE` yourself.
- **Migrations only.** `push: false` is set, so the database changes only when a migration runs. Never use Payload's `push` mode.
- **One connection pool** per running app, with at most 10 connections (the default of the `pg` library; the store doesn't change it).
- **Ids:** each record of a collection has a UUID v7, made by the app. The database has no default for it. Rows inside a record are different: option and order line rows have a 24-character text id, and `products_texts`, `products_rels` and Payload's `_rels` tables count up (`serial`).
- **Money** is a whole number of cents (the currency's smallest unit).
- There are no triggers, views, stored functions or check constraints. Most rules live in the code.

## How the store's tables link

```mermaid
erDiagram
  products ||--o{ products_options : "_parent_id"
  products ||--o{ products_texts : "parent_id"
  products ||--o{ products_rels : "parent_id"
  media |o--o{ products_rels : "media_id"
  products ||--|{ variants : "product_id"
  media |o--o{ variants : "photo_id"
  variants ||--o{ variants_options : "_parent_id"
  variants ||--o{ orders_lines : "variant_id"
  orders ||--|{ orders_lines : "_parent_id"
```

A product has at least one variant and an order at least one line. Only the code enforces the "at least one".

## The store's tables

**Required** means the database refuses an empty value (`NOT NULL`). **Who sees it** is about the website and Payload's API. Anyone who has `DATABASE_URL` sees everything. "Public if for sale" means anyone, but only for products that are for sale. A dash means no default.

### `products`

What the store sells. It has no price or stock of its own.

| Column | Type | Required | Default | Who sees it | Meaning |
| --- | --- | --- | --- | --- | --- |
| `id` | uuid | yes | - | Public if for sale | The record's id |
| `title` | varchar | yes | - | Public if for sale | Name shown to shoppers |
| `slug` | varchar | yes | - | Public if for sale | End of the page address. Lowercase letters, numbers, single hyphens |
| `description` | varchar | no | - | Public if for sale | Plain text |
| `for_sale` | boolean | no | `false` | Public if for sale | Shown in the shop. Empty counts as no |
| `new_variant_price` | numeric | yes | - | Admins | Cents, 50 or more. Copied to each new variant, never used to sell |
| `updated_at` | timestamptz(3) | yes | `now()` | Public if for sale | Last saved |
| `created_at` | timestamptz(3) | yes | `now()` | Public if for sale | Created |

`products.variants` in the API has no column. It is a "join": the variants whose `product_id` is this product.

### `products_options`

One row per option of a product, such as Size. At most 3. Seen like the product.

| Column | Type | Required | Default | Who sees it | Meaning |
| --- | --- | --- | --- | --- | --- |
| `_order` | integer | yes | - | Public if for sale | Position, from 1 |
| `_parent_id` | uuid | yes | - | Public if for sale | The product |
| `id` | varchar | yes | - | Public if for sale | Row id |
| `name` | varchar | yes | - | Public if for sale | Such as "Size" |

### `products_texts`

The values of the options, such as A4 and A3. Payload keeps a list of texts in its own table. The row does not point at the option row: `path` says which option it is, so `options.0.values` is the first.

| Column | Type | Required | Default | Who sees it | Meaning |
| --- | --- | --- | --- | --- | --- |
| `id` | serial | yes | - | Public if for sale | Row number |
| `order` | integer | yes | - | Public if for sale | Position in the list |
| `parent_id` | uuid | yes | - | Public if for sale | The product |
| `path` | varchar | yes | - | Public if for sale | Which field the text belongs to |
| `text` | varchar | no | - | Public if for sale | The value |

### `products_rels`

The photos of a product, in order. The first is shown in the list.

| Column | Type | Required | Default | Who sees it | Meaning |
| --- | --- | --- | --- | --- | --- |
| `id` | serial | yes | - | Public if for sale | Row number |
| `order` | integer | no | - | Public if for sale | Position |
| `parent_id` | uuid | yes | - | Public if for sale | The product |
| `path` | varchar | yes | - | Public if for sale | Always `photos` here |
| `media_id` | uuid | no | - | Public if for sale | The photo |

### `variants`

What can be bought: a product in one combination of its options. The store makes them. "Public" below means: the variant is switched on and its product is for sale.

| Column | Type | Required | Default | Who sees it | Meaning |
| --- | --- | --- | --- | --- | --- |
| `id` | uuid | yes | - | Public | What the browser sends to buy |
| `product_id` | uuid | yes | - | Public | The product. Never changes |
| `name` | varchar | yes | - | Public | Such as "A3 / Black", or "Default" |
| `option_key` | varchar | yes | - | No one through the API | The combination, in lowercase and sorted. `default` without options |
| `sku` | varchar | yes | - | Public | The owner's code, in capitals |
| `price` | numeric | yes | - | Public | Cents, 50 or more |
| `total_stock` | numeric | yes | - | Admins | All there is to sell, sold ones included |
| `active` | boolean | no | `true` | Public | Switched on. Empty counts as off |
| `photo_id` | uuid | no | - | Public | Its own photo, if any |
| `updated_at` | timestamptz(3) | yes | `now()` | Public | Last saved |
| `created_at` | timestamptz(3) | yes | `now()` | Public | Created |

**`variants.left` has no column.** It is counted each time it is read (see [How stock is counted](#how-stock-is-counted)), and the public sees it.

### `variants_options`

The option values of one variant, set by the store.

| Column | Type | Required | Default | Who sees it | Meaning |
| --- | --- | --- | --- | --- | --- |
| `_order` | integer | yes | - | Public | Position |
| `_parent_id` | uuid | yes | - | Public | The variant |
| `id` | varchar | yes | - | Public | Row id |
| `name` | varchar | yes | - | Public | Such as "Size" |
| `value` | varchar | yes | - | Public | Such as "A3" |

### `orders`

One sale. Only the store's code creates one. Admins read it and tick `shipped`.

| Column | Type | Required | Default | Who sees it | Meaning |
| --- | --- | --- | --- | --- | --- |
| `id` | uuid | yes | - | Admins | The record's id |
| `order_number` | varchar | yes | - | Admins | `MC-` and 8 random characters |
| `total` | numeric | yes | - | Admins | Cents |
| `status` | enum_orders_status | yes | - | Admins | `pending`, `paid` or `expired` |
| `email` | varchar | no | - | Admins | From Stripe, when paid |
| `shipping_name` | varchar | no | - | Admins | From Stripe, when paid |
| `shipping_line1` | varchar | no | - | Admins | Address |
| `shipping_line2` | varchar | no | - | Admins | Address |
| `shipping_city` | varchar | no | - | Admins | Address |
| `shipping_state` | varchar | no | - | Admins | Address |
| `shipping_postal_code` | varchar | no | - | Admins | Address |
| `shipping_country` | varchar | no | - | Admins | Two-letter code |
| `payment_reference` | varchar | no | - | Admins | Stripe's checkout session id. Empty until Stripe's page opens |
| `return_code` | varchar | yes | - | No one through the API | Secret in the "back to the store" link |
| `shipped` | boolean | no | `false` | Admins | Ticked by the owner. Empty counts as not shipped |
| `updated_at` | timestamptz(3) | yes | `now()` | Admins | Last saved |
| `created_at` | timestamptz(3) | yes | `now()` | Admins | Created |

Enum `enum_orders_status`: `pending`, `paid`, `expired`.

The admin shows them as Awaiting payment, Paid and Not completed. The database, API and code use the values.

### `orders_lines`

What was sold: one row for each variant in the order, so add up over all lines. Everything but `variant_id` is a copy from the moment of sale, so later edits don't change old orders.

| Column | Type | Required | Default | Who sees it | Meaning |
| --- | --- | --- | --- | --- | --- |
| `_order` | integer | yes | - | Admins | Position |
| `_parent_id` | uuid | yes | - | Admins | The order |
| `id` | varchar | yes | - | Admins | Row id |
| `variant_id` | uuid | yes | - | Admins | The variant that was sold |
| `sku` | varchar | yes | - | Admins | Copy |
| `title` | varchar | yes | - | Admins | Copy of the product's title |
| `variant_name` | varchar | yes | - | Admins | Copy |
| `unit_price` | numeric | yes | - | Admins | Copy, in cents |
| `quantity` | numeric | yes | - | Admins | How many |

### `media`

Product photos. The table holds the file's name and size. **The files themselves are in the `media/` folder, or in the storage bucket when `S3_BUCKET` is set, not in the database.** Everyone sees every column, also for photos of hidden products. Only admins change them.

| Column | Type | Required | Default | Who sees it | Meaning |
| --- | --- | --- | --- | --- | --- |
| `id` | uuid | yes | - | Public | The record's id |
| `alt` | varchar | yes | - | Public | Description of the picture |
| `prefix` | varchar | no | `''` | Public | The storage package's column for a folder. The store uses none |
| `_objectkey` | varchar | no | - | Public | The file's folder in the bucket. Empty for files in `media/` |
| `updated_at` | timestamptz(3) | yes | `now()` | Public | Last saved |
| `created_at` | timestamptz(3) | yes | `now()` | Public | Created |
| `url` | varchar | no | - | Public | Address of the file |
| `thumbnail_u_r_l` | varchar | no | - | Public | Payload's column for a thumbnail. The store makes none |
| `filename` | varchar | no | - | Public | Name in `media/` or in the bucket |
| `mime_type` | varchar | no | - | Public | PNG, JPEG or WebP |
| `filesize` | numeric | no | - | Public | Bytes |
| `width` | numeric | no | - | Public | Pixels |
| `height` | numeric | no | - | Public | Pixels |
| `focal_x` | numeric | no | - | Public | Crop centre |
| `focal_y` | numeric | no | - | Public | Crop centre |

## Payload's own tables

Payload needs these. You don't edit them. In the list, `!` means required and `=` gives the default. The public sees none of them.

| Table | What it is for | Columns |
| --- | --- | --- |
| `admins` | Admin logins. No shoppers | `id` uuid!; `updated_at` timestamptz(3)! = `now()`; `created_at` timestamptz(3)! = `now()`; `email` varchar!; `reset_password_token` varchar; `reset_password_expiration` timestamptz(3); `salt` varchar; `hash` varchar; `reset_password_requested_at` timestamptz(3); `login_attempts` numeric = `0`; `lock_until` timestamptz(3) |
| `admins_sessions` | One row per signed-in admin session | `_order` integer!; `_parent_id` uuid!; `id` varchar!; `created_at` timestamptz(3); `expires_at` timestamptz(3)! |
| `payload_kv` | Payload's small key and value store | `id` uuid!; `key` varchar!; `data` jsonb! |
| `payload_locked_documents` | Which record is open in the admin, so two people are warned | `id` uuid!; `global_slug` varchar; `updated_at` timestamptz(3)! = `now()`; `created_at` timestamptz(3)! = `now()` |
| `payload_locked_documents_rels` | The record and the admin that such a lock is about | `id` serial!; `order` integer; `parent_id` uuid!; `path` varchar!; `products_id` uuid; `variants_id` uuid; `orders_id` uuid; `media_id` uuid; `admins_id` uuid |
| `payload_preferences` | Each admin's screen choices, such as columns | `id` uuid!; `key` varchar; `value` jsonb; `updated_at` timestamptz(3)! = `now()`; `created_at` timestamptz(3)! = `now()` |
| `payload_preferences_rels` | Whose preference it is | `id` serial!; `order` integer; `parent_id` uuid!; `path` varchar!; `admins_id` uuid |
| `payload_migrations` | Which migrations have run, and in which batch | `id` uuid!; `name` varchar; `batch` numeric; `updated_at` timestamptz(3)! = `now()`; `created_at` timestamptz(3)! = `now()` |

## Keys and indexes

All indexes are plain B-trees. Every unique rule is a unique index. Uniqueness is exact: `A-1` and `a-1` count as different, so the code tidies values first.

### Primary keys

Each gives one row its identity.

| Primary key | Table | Columns |
| --- | --- | --- |
| `products_options_pkey` | `products_options` | `id` |
| `products_pkey` | `products` | `id` |
| `products_texts_pkey` | `products_texts` | `id` |
| `products_rels_pkey` | `products_rels` | `id` |
| `variants_options_pkey` | `variants_options` | `id` |
| `variants_pkey` | `variants` | `id` |
| `orders_lines_pkey` | `orders_lines` | `id` |
| `orders_pkey` | `orders` | `id` |
| `media_pkey` | `media` | `id` |
| `admins_sessions_pkey` | `admins_sessions` | `id` |
| `admins_pkey` | `admins` | `id` |
| `payload_kv_pkey` | `payload_kv` | `id` |
| `payload_locked_documents_pkey` | `payload_locked_documents` | `id` |
| `payload_locked_documents_rels_pkey` | `payload_locked_documents_rels` | `id` |
| `payload_preferences_pkey` | `payload_preferences` | `id` |
| `payload_preferences_rels_pkey` | `payload_preferences_rels` | `id` |
| `payload_migrations_pkey` | `payload_migrations` | `id` |

### Foreign keys

| Foreign key | From | To | On delete | On update | Why, and what it does |
| --- | --- | --- | --- | --- | --- |
| `products_options_parent_id_fk` | `products_options._parent_id` | `products.id` | CASCADE | NO ACTION | These rows are part of their parent and go with it |
| `products_texts_parent_fk` | `products_texts.parent_id` | `products.id` | CASCADE | NO ACTION | These rows are part of their parent and go with it |
| `products_rels_parent_fk` | `products_rels.parent_id` | `products.id` | CASCADE | NO ACTION | These rows are part of their parent and go with it |
| `products_rels_media_fk` | `products_rels.media_id` | `media.id` | CASCADE | NO ACTION | Deleting a photo takes it off every product |
| `variants_options_parent_id_fk` | `variants_options._parent_id` | `variants.id` | CASCADE | NO ACTION | These rows are part of their parent and go with it |
| `variants_product_id_products_id_fk` | `variants.product_id` | `products.id` | SET NULL | NO ACTION | **Acts as a block**: `product_id` is required, so deleting a product that still has variants fails |
| `variants_photo_id_media_id_fk` | `variants.photo_id` | `media.id` | SET NULL | NO ACTION | Deleting a photo leaves the variant, which then shows the product's first photo |
| `orders_lines_variant_id_variants_id_fk` | `orders_lines.variant_id` | `variants.id` | SET NULL | NO ACTION | **Acts as a block**: `variant_id` is required, so deleting a sold variant fails |
| `orders_lines_parent_id_fk` | `orders_lines._parent_id` | `orders.id` | CASCADE | NO ACTION | Lines go with their order |
| `admins_sessions_parent_id_fk` | `admins_sessions._parent_id` | `admins.id` | CASCADE | NO ACTION | These rows are part of their parent and go with it |
| `payload_locked_documents_rels_parent_fk` | `payload_locked_documents_rels.parent_id` | `payload_locked_documents.id` | CASCADE | NO ACTION | Payload's housekeeping rows go with what they point at |
| `payload_locked_documents_rels_products_fk` | `payload_locked_documents_rels.products_id` | `products.id` | CASCADE | NO ACTION | Payload's housekeeping rows go with what they point at |
| `payload_locked_documents_rels_variants_fk` | `payload_locked_documents_rels.variants_id` | `variants.id` | CASCADE | NO ACTION | Payload's housekeeping rows go with what they point at |
| `payload_locked_documents_rels_orders_fk` | `payload_locked_documents_rels.orders_id` | `orders.id` | CASCADE | NO ACTION | Payload's housekeeping rows go with what they point at |
| `payload_locked_documents_rels_media_fk` | `payload_locked_documents_rels.media_id` | `media.id` | CASCADE | NO ACTION | Payload's housekeeping rows go with what they point at |
| `payload_locked_documents_rels_admins_fk` | `payload_locked_documents_rels.admins_id` | `admins.id` | CASCADE | NO ACTION | Payload's housekeeping rows go with what they point at |
| `payload_preferences_rels_parent_fk` | `payload_preferences_rels.parent_id` | `payload_preferences.id` | CASCADE | NO ACTION | Payload's housekeeping rows go with what they point at |
| `payload_preferences_rels_admins_fk` | `payload_preferences_rels.admins_id` | `admins.id` | CASCADE | NO ACTION | Payload's housekeeping rows go with what they point at |

### Indexes and unique rules

Primary keys have their own indexes, not repeated here.

| Index | Table | Columns | Unique | Why |
| --- | --- | --- | --- | --- |
| `products_options_order_idx` | `products_options` | `_order` | no | Keeps list items in order |
| `products_options_parent_id_idx` | `products_options` | `_parent_id` | no | Rows of one parent |
| `products_slug_idx` | `products` | `slug` | yes | One page address per product |
| `products_updated_at_idx` | `products` | `updated_at` | no | Sorting by date in lists |
| `products_created_at_idx` | `products` | `created_at` | no | Sorting by date in lists |
| `products_texts_order_parent` | `products_texts` | `order, parent_id` | no | Option values in order |
| `products_rels_order_idx` | `products_rels` | `order` | no | Keeps list items in order |
| `products_rels_parent_idx` | `products_rels` | `parent_id` | no | Rows of one parent |
| `products_rels_path_idx` | `products_rels` | `path` | no | Rows of one field |
| `products_rels_media_id_idx` | `products_rels` | `media_id` | no | Which products use a photo |
| `variants_options_order_idx` | `variants_options` | `_order` | no | Keeps list items in order |
| `variants_options_parent_id_idx` | `variants_options` | `_parent_id` | no | Rows of one parent |
| `variants_product_idx` | `variants` | `product_id` | no | A product's variants |
| `variants_sku_idx` | `variants` | `sku` | yes | A SKU names one variant |
| `variants_photo_idx` | `variants` | `photo_id` | no | Which variants use a photo |
| `variants_updated_at_idx` | `variants` | `updated_at` | no | Sorting by date in lists |
| `variants_created_at_idx` | `variants` | `created_at` | no | Sorting by date in lists |
| `product_optionKey_idx` | `variants` | `product_id, option_key` | yes | One variant per combination of a product's options |
| `orders_lines_order_idx` | `orders_lines` | `_order` | no | Keeps list items in order |
| `orders_lines_parent_id_idx` | `orders_lines` | `_parent_id` | no | An order's lines |
| `orders_lines_variant_idx` | `orders_lines` | `variant_id` | no | Counting stock, and "has this been sold?" |
| `orders_order_number_idx` | `orders` | `order_number` | yes | An order number names one order |
| `orders_payment_reference_idx` | `orders` | `payment_reference` | yes | One order per Stripe checkout, and finds it when Stripe writes. Empty values may repeat |
| `orders_return_code_idx` | `orders` | `return_code` | yes | Finds the order behind a cancel link |
| `orders_updated_at_idx` | `orders` | `updated_at` | no | Sorting by date in lists |
| `orders_created_at_idx` | `orders` | `created_at` | no | Sorting by date in lists |
| `media_updated_at_idx` | `media` | `updated_at` | no | Sorting by date in lists |
| `media_created_at_idx` | `media` | `created_at` | no | Sorting by date in lists |
| `media_filename_idx` | `media` | `filename` | yes | Each stored file has its own name |
| `admins_sessions_order_idx` | `admins_sessions` | `_order` | no | Keeps list items in order |
| `admins_sessions_parent_id_idx` | `admins_sessions` | `_parent_id` | no | Rows of one parent |
| `admins_updated_at_idx` | `admins` | `updated_at` | no | Sorting by date in lists |
| `admins_created_at_idx` | `admins` | `created_at` | no | Sorting by date in lists |
| `admins_email_idx` | `admins` | `email` | yes | One login per email |
| `payload_kv_key_idx` | `payload_kv` | `key` | yes | One value per key |
| `payload_locked_documents_global_slug_idx` | `payload_locked_documents` | `global_slug` | no | Payload looks up locks by name |
| `payload_locked_documents_updated_at_idx` | `payload_locked_documents` | `updated_at` | no | Sorting by date in lists |
| `payload_locked_documents_created_at_idx` | `payload_locked_documents` | `created_at` | no | Sorting by date in lists |
| `payload_locked_documents_rels_order_idx` | `payload_locked_documents_rels` | `order` | no | Keeps list items in order |
| `payload_locked_documents_rels_parent_idx` | `payload_locked_documents_rels` | `parent_id` | no | Rows of one parent |
| `payload_locked_documents_rels_path_idx` | `payload_locked_documents_rels` | `path` | no | Rows of one field |
| `payload_locked_documents_rels_products_id_idx` | `payload_locked_documents_rels` | `products_id` | no | Finds rows that point at a record |
| `payload_locked_documents_rels_variants_id_idx` | `payload_locked_documents_rels` | `variants_id` | no | Finds rows that point at a record |
| `payload_locked_documents_rels_orders_id_idx` | `payload_locked_documents_rels` | `orders_id` | no | Finds rows that point at a record |
| `payload_locked_documents_rels_media_id_idx` | `payload_locked_documents_rels` | `media_id` | no | Finds rows that point at a record |
| `payload_locked_documents_rels_admins_id_idx` | `payload_locked_documents_rels` | `admins_id` | no | Finds rows that point at a record |
| `payload_preferences_key_idx` | `payload_preferences` | `key` | no | Payload looks up a preference by key |
| `payload_preferences_updated_at_idx` | `payload_preferences` | `updated_at` | no | Sorting by date in lists |
| `payload_preferences_created_at_idx` | `payload_preferences` | `created_at` | no | Sorting by date in lists |
| `payload_preferences_rels_order_idx` | `payload_preferences_rels` | `order` | no | Keeps list items in order |
| `payload_preferences_rels_parent_idx` | `payload_preferences_rels` | `parent_id` | no | Rows of one parent |
| `payload_preferences_rels_path_idx` | `payload_preferences_rels` | `path` | no | Rows of one field |
| `payload_preferences_rels_admins_id_idx` | `payload_preferences_rels` | `admins_id` | no | Finds rows that point at a record |
| `payload_migrations_updated_at_idx` | `payload_migrations` | `updated_at` | no | Sorting by date in lists |
| `payload_migrations_created_at_idx` | `payload_migrations` | `created_at` | no | Sorting by date in lists |

## What the foreign keys do on delete

- **A sold variant cannot be deleted, even by SQL.** The rule says `SET NULL`, but `orders_lines.variant_id` is required, so Postgres refuses the whole delete with `null value in column "variant_id" ... violates not-null constraint`. The store's promise holds. It holds because the column is required, not because of the delete rule: if that field ever became optional, old orders would silently lose their link.
- The same is true of `variants.product_id`: **SQL cannot delete a product that still has variants**, sold or not. The store deletes the variants first, then the product.
- Before the database gets that far, the store's own check answers 409 with a plain sentence.
- **The last variant of an unsold product** can be deleted by SQL. Only the code stops it.
- **Deleting a photo** is never refused. It disappears from products and variants. Through Payload the file is deleted too.
- **Deleting an order** (only the demo reset, or SQL) deletes its lines. Its items are for sale again, even if it was paid.

## Rules: who enforces them

"Code" rules don't apply to SQL you type yourself.

| Rule | Database | Code |
| --- | --- | --- |
| Slug, SKU, order number, checkout id, return code are unique | Yes | Also checked |
| One variant per combination of options | Yes | Yes |
| A sold variant stays | Yes, as described above | Yes, with a clear message |
| A product with orders stays | Only indirectly: its sold variants can't go | Yes |
| A product keeps at least one variant | No | Yes |
| The last admin can't be deleted | No | Yes |
| `status` is one of three values | Yes, the enum | Yes |
| Which status may follow which | No | Yes: Stripe's word, or a checkout that never opened |
| Prices 50 or more, stock 0 or more, whole numbers | No: `numeric` takes `-1` and `1.5` | Yes |
| Quantity 1 to 10 | No | Yes, at `POST /buy` |
| At most 20 lines, and no variant twice | No | Yes, at `POST /buy` |
| An order has at least one line | No | Yes (`minRows: 1`) |
| `total` is the sum of the lines | No | Yes, when the order is made |
| SKU and slug shape | No | Yes |
| At most 3 options and 100 combinations | No | Yes |
| Booleans are never empty | No | Defaults only |
| Only admins read orders | No | Yes, Payload's access rules |
| Order fields other than `shipped` can't be edited | No | Only through the API. Code using the Local API can |
| Stock is never oversold | No | Yes, with locks (below) |

## How stock is counted

Stock left is never stored:

`left` = `total_stock` - quantities in paid order lines - quantities in live pending order lines, and never below 0.

A pending order is **live** if it has a `payment_reference`, or is under five minutes old. Without a reference, Stripe's page never opened and nobody can pay it. With one, it holds stock until Stripe says it was paid or expired, however long that takes. The code is `countLeft` in `src/store/stock.ts`.

### Locks and transactions

The store uses row locks and "turns". A turn is an advisory lock, `pg_advisory_xact_lock(hashtext('products'))` and the same for `variants` and `orders`. It makes edits of one collection go one at a time, because Payload reads a whole record and later writes it back. A sale, and a save of an order, take a turn *shared* (`pg_advisory_xact_lock_shared`): shares don't wait for each other, only for whoever holds the turn itself or is in line for it. All locks end with their transaction.

A change locks in this order: **products turn, product rows, variants turn, variant rows**. A sale takes its share of both turns first, then the product rows and the variant rows, each in id order. The two can't block each other: whoever locks a product row before the variants turn already holds the products turn, and no sale runs beside that.

| Work | One transaction holds, in this order |
| --- | --- |
| Buying | A share of the products turn and of the variants turn, the product rows `FOR SHARE` (and `for_sale`), the variant rows `FOR NO KEY UPDATE` (and `active`), the counts, the new order and its lines |
| Saving a changed product | Products turn, the product's write, variants turn, every variant that is made or changed |
| Creating a product | Products turn, the product's write, which also locks the photos it shows, variants turn, the new variants |
| Editing a variant | Variants turn, the write |
| Deleting a variant | Products turn, product row `FOR UPDATE`, variants turn, the checks, the delete |
| Deleting a product | Products turn, product row `FOR UPDATE`, variants turn, its variants, then the product |
| Changing an order | A share of the variants turn, orders turn, the write. This includes saving the checkout id, Stripe's messages, `orders:check` and the `shipped` tick |
| Deleting a photo | Products turn, variants turn, the delete, which empties the fields that show the photo |
| Creating the first admin, or deleting an admin | The admins turn (`hashtext('admins')`), the count of admins, the write |

Buying is in two or more steps: the hold is committed first, then Stripe is called with **no transaction open**, then the checkout id is saved in a new one. Buyers of different variants don't wait for each other. A change to the catalogue waits for the holds in progress, and new holds wait for the change.

**The isolation level is `read committed`.** A buyer who waited for a lock must count the sales made meanwhile. The store sets the level on its own transactions (`src/payload.config.ts`), so a database or host with another default does no harm.

## Migrations

The files are in `src/migrations/`: a `.ts` file with the SQL, a `.json` picture of the schema, and `index.ts`.

To change a collection:

1. Edit the collection in `src/`.
2. `npm run generate` updates the types.
3. `npm run migrate:create -- add_something` writes the migration, by comparing your collections with the newest `.json` file.
4. **Read the SQL.** Look for `DROP`: a renamed field can show up as one column dropped and another added, which loses its data. A new required column needs a default or a filled-in value, or it fails on a table with rows.
5. `npm run migrate` runs it on your database. `npm run check` runs the tests on an emptied test database.
6. Commit the collection and all the migration files together.

To release: back up, run `npm run migrate` with the live `DATABASE_URL`, then start the new code. `npx payload migrate:status` shows what has run.

**When one fails:** each migration runs in its own transaction, so the failed one leaves nothing behind. Migrations that ran before it in the same command **stay applied**. The command exits with an error. Fix the cause and run it again; finished ones are skipped. Don't start the new code until it succeeds.

**Never edit a released migration.** Databases that already ran it skip it by name, so your change never reaches them, and new databases end up different. Write a new one.

Don't run `migrate:down`, `migrate:reset`, `migrate:refresh` or `migrate:fresh` on a database with data you want. They drop tables: undoing the first migration drops them all.

## Setup and running

The set-up steps, in order, are in the [README](../README.md#run-it-on-your-computer).

### Two databases

The store needs one database for itself and one for the tests. **The tests wipe theirs**, and its name must end in `_test`. Use [Docker](https://docs.docker.com/get-started/get-docker/), or [your own Postgres 16](#your-own-postgres):

```sh
docker run -d --name minimal-commerce-db -e POSTGRES_PASSWORD=postgres -p 127.0.0.1:5432:5432 postgres:16
until docker exec minimal-commerce-db pg_isready -h localhost -q; do sleep 1; done
docker exec minimal-commerce-db createdb -U postgres minimal_commerce
docker exec minimal-commerce-db createdb -U postgres minimal_commerce_test
```

The addresses in `.env.example` match this. This simple password is for your own computer only. After a restart of your computer, run `docker start minimal-commerce-db`. Removing the container can lose its data.

**If Docker says the port is already in use,** something else has port 5432. If the second command keeps printing errors, press Ctrl+C. The failed command leaves an empty container behind. Remove it:

```sh
docker rm minimal-commerce-db
```

Then run the four commands above again with another port in the first one, such as `-p 127.0.0.1:5434:5432`, and change `5432` to `5434` in both addresses in `.env`. If that port is taken too, remove the container again and try another number.

### Your own Postgres

```sh
createdb minimal_commerce
createdb minimal_commerce_test
```

Then put your own user and password in both addresses in `.env`: `postgres://<user>:<password>@localhost:5432/minimal_commerce`, and the same with `minimal_commerce_test`. If your Postgres asks for no password, leave out `:<password>`.

### Hosted Postgres

None of this was tried against a hosted database.

- **TLS:** end `DATABASE_URL` with `?sslmode=verify-full`. The pinned `pg` library treats `require` the same way today and warns that this will change. A private certificate authority also needs `sslrootcert=/path/to/ca.pem`.
- **Connections:** each running copy of the app has its own pool of up to 10. Many copies (serverless hosts) can use up the database's limit.
- **Pooler in transaction mode** (PgBouncer and hosts built on it): the store's turns are *transaction* locks, which [Postgres releases at the end of the transaction](https://www.postgresql.org/docs/16/explicit-locking.html). The pooler documents list *session* advisory locks as unsupported ([PgBouncer](https://www.pgbouncer.org/features.html), [Neon](https://neon.com/docs/connect/connection-pooling), [Supabase](https://supabase.com/docs/guides/database/connecting-to-postgres)). Those pages say nothing either way about transaction locks.
- **Prepared statements:** some transaction poolers don't allow them ([Supabase's shared pooler](https://supabase.com/docs/guides/database/connecting-to-postgres)), others do with a setting ([PgBouncer](https://www.pgbouncer.org/config.html#max_prepared_statements)). We found no named prepared statements in Payload's Postgres adapter, but did not test it.
- If your host offers a direct or session-mode address, that is the safe choice until you have tested the pooled one. Use it for migrations and backups too.

### Backup

A backup is two things: the database and the `media/` folder, or the storage bucket if you use one (copy that with your storage service's own tools). Both commands run from the project folder. The dump holds personal data and password hashes: keep it private and outside the project.

```sh
mkdir -p "$HOME/store-backups"
docker exec minimal-commerce-db pg_dump -U postgres -Fc minimal_commerce > "$HOME/store-backups/store.dump"
tar -czf "$HOME/store-backups/media.tar.gz" media
```

These use the `pg_dump` inside the container, so its version matches. A `pg_dump` on your computer that is older than the server refuses to run.

For a hosted database, borrow the tools from the same image. Set `DATABASE_URL` in your shell first (`.env` is not read). Inside the container, `localhost` means the container, so for a database on your own computer use `host.docker.internal` (Docker Desktop).

```sh
docker run --rm -e DATABASE_URL postgres:16 sh -c 'pg_dump -Fc "$DATABASE_URL"' > "$HOME/store-backups/store.dump"
```

With `sslmode=verify-full`, `pg_dump` may also need `sslrootcert=system` for a public certificate. That was not tested.

### Restore

Restore into a **new, empty** database, never over the live one.

```sh
docker exec minimal-commerce-db createdb -U postgres minimal_commerce_restore
docker exec -i minimal-commerce-db pg_restore -U postgres -d minimal_commerce_restore --no-owner --exit-on-error < "$HOME/store-backups/store.dump"
```

On a hosted database, make the empty database with your host, set `RESTORE_URL` to it, and run:

```sh
docker run --rm -i -e RESTORE_URL postgres:16 sh -c 'pg_restore -d "$RESTORE_URL" --no-owner --exit-on-error' < "$HOME/store-backups/store.dump"
```

Photos, in the folder of the project you are restoring:

```sh
tar -xzf "$HOME/store-backups/media.tar.gz"
```

A backup is as old as its last run. After you put one into use, orders made since are missing, and their pieces are for sale again. Stripe still has those payments, but the store can't bring the orders back. Look through Stripe's payments since the backup, send or refund each one, and lower the total stock for what you send.

### Check a restore

Run this on both databases. The results should be the same, if nothing was sold or edited in between.

```sql
SELECT 'products' AS what, count(*) AS value FROM products
UNION ALL SELECT 'variants', count(*) FROM variants
UNION ALL SELECT 'orders', count(*) FROM orders
UNION ALL SELECT 'order lines', count(*) FROM orders_lines
UNION ALL SELECT 'photos', count(*) FROM media
UNION ALL SELECT 'admins', count(*) FROM admins
UNION ALL SELECT 'migrations', count(*) FROM payload_migrations
UNION ALL SELECT 'total stock', coalesce(sum(total_stock), 0) FROM variants
UNION ALL SELECT 'money in paid orders', coalesce(sum(total), 0) FROM orders WHERE status = 'paid'
ORDER BY what;
```

Then point `DATABASE_URL` at the restored database, start the app, sign in, and open a product with its photo and an order.

## Personal data

| Where | What |
| --- | --- |
| `orders.email`, `orders.shipping_name`, `orders.shipping_line1`, `orders.shipping_line2`, `orders.shipping_city`, `orders.shipping_state`, `orders.shipping_postal_code`, `orders.shipping_country` | The buyer |
| `orders.payment_reference`, `orders.order_number` | Lead to the buyer through Stripe or your emails |
| `orders.return_code` | A secret, not about a person |
| `admins.email`, `admins.salt`, `admins.hash`, `admins.reset_password_token` | The store's admins |
| `admins_sessions`, `payload_preferences` | What an admin's sign-in and screens left behind |
| `media/` and `media.alt` | Only if a photo or its description shows a person |

The store never deletes this by itself, and has no screen or API call that removes an order or blanks its address. Stripe and your backups keep their own copies.

To erase a buyer and **keep the sale**, blank the columns. Put in the real order number:

```sql
UPDATE orders
SET email = NULL, shipping_name = NULL, shipping_line1 = NULL, shipping_line2 = NULL,
    shipping_city = NULL, shipping_state = NULL, shipping_postal_code = NULL, shipping_country = NULL
WHERE order_number = 'MC-XXXXXXXX';
```

Don't delete the order to do this: you would lose the sale and put its items back on sale. Don't erase before it is shipped. Check your own duty to keep sales records.

## Safe queries

These only read. To be sure you can't change anything, open `psql` read-only:

```sh
docker exec -it -e PGOPTIONS='-c default_transaction_read_only=on' minimal-commerce-db psql -U postgres -d minimal_commerce
```

**Stock per SKU**, counted as the store counts it:

```sql
SELECT v.sku, v.total_stock, COALESCE(t.taken, 0) AS taken, GREATEST(v.total_stock - COALESCE(t.taken, 0), 0) AS left, v.active
FROM variants v
LEFT JOIN (
  SELECT l.variant_id, SUM(l.quantity) AS taken
  FROM orders_lines l JOIN orders o ON o.id = l._parent_id
  WHERE o.status = 'paid' OR (o.status = 'pending' AND (o.payment_reference IS NOT NULL OR o.created_at > now() - interval '5 minutes'))
  GROUP BY l.variant_id
) t ON t.variant_id = v.id
ORDER BY v.sku;
```

**Paid and not shipped**, oldest first, one row per line:

```sql
SELECT o.order_number, o.created_at, l.sku, l.quantity, o.shipping_name, o.shipping_country
FROM orders o JOIN orders_lines l ON l._parent_id = o.id
WHERE o.status = 'paid' AND o.shipped IS NOT TRUE
ORDER BY o.created_at, o.order_number, l._order;
```

**Oversold:** more taken than there is, added up over all lines of all orders. No rows is good. A row can come from lowering `total_stock` below what was sold, or from a payment that arrived after its order expired.

```sql
SELECT v.sku, v.total_stock, SUM(l.quantity) AS taken
FROM variants v
JOIN orders_lines l ON l.variant_id = v.id
JOIN orders o ON o.id = l._parent_id
WHERE o.status = 'paid' OR (o.status = 'pending' AND (o.payment_reference IS NOT NULL OR o.created_at > now() - interval '5 minutes'))
GROUP BY v.id
HAVING SUM(l.quantity) > v.total_stock;
```

**Waiting too long:** pending for over an hour. One with a `payment_reference` still holds stock: run [`orders:check`](SPEC.md#orderscheck), and read what it logs.

```sql
SELECT order_number, created_at, payment_reference
FROM orders
WHERE status = 'pending' AND created_at < now() - interval '1 hour'
ORDER BY created_at;
```

## Repairs

These change data. [Back up](#backup) first, and open `psql` without the read-only setting:

```sh
docker exec -it minimal-commerce-db psql -U postgres -d minimal_commerce
```

### Lost admin password

The store sends no email, so "Forgot password?" on the sign-in screen does nothing useful. In this order:

1. **Another admin can sign in:** they open **Admins**, open your login, press **Change Password** and save. **Force Unlock** ends a lock after too many wrong tries.
2. **Nobody can:** delete the login with your email, then make it again with `npm run admin:create`.

```sql
DELETE FROM admins WHERE email = 'owner@example.com';
```

`admin:create` works only when no admin is left. If other logins exist that nobody can use, delete them too. Products and orders are not touched. A running site stays open meanwhile, but don't restart it before `admin:create`, or it closes until you run it.

### An order Stripe does not know

A pending order whose checkout Stripe can't find holds its items for good ([`orders:check`](SPEC.md#orderscheck) logs it). Do this only when you are sure there was no payment, such as for a test order left from before going live. Put in the real order number:

```sql
UPDATE orders SET status = 'expired' WHERE order_number = 'MC-XXXXXXXX' AND status = 'pending';
```

## Never change by hand

Use the admin, which applies the rules. In SQL, don't:

- change `orders.status`: only Stripe knows whether money was taken
- delete orders, or change their lines or totals
- delete variants or products, or change `variants.product_id`, `variants.option_key` or the option rows
- add products or variants: ids, option rows and variants are made by the app
- change table structure: write a migration
- edit `payload_migrations`
- write SQL while the store is selling without knowing that your write takes no turn: a save in the admin at the same moment can put the old value back

The exceptions are blanking a buyer's details and the two repairs above.
