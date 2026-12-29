# Security

## Report a problem

Please don't open a public issue for a security problem. Write to us through the [Clearly Innovative contact page](https://www.clearlyinnovative.com/contact), and say which file or address it concerns and how to repeat it. Leave out real keys and customers' details.

## What to know before you use this template

- The [known limits](docs/SPEC.md#known-limits) say what the store doesn't protect against, such as someone tying up stock through `/buy`.
- [Before you sell for real](README.md#before-you-sell-for-real) lists what to set up yourself.
- This is a template, so your copy doesn't update itself. Follow the releases of [Payload](https://github.com/payloadcms/payload/releases) and [Next.js](https://github.com/vercel/next.js/releases), and update when they fix a security problem.
- `overrides` in `package.json` moves two packages that Payload 3.97 brings in, `dompurify` and an old `esbuild`, to versions without known security reports. When you update Payload, remove them, run `npm install` and then `npm audit`. If it finds nothing, you no longer need them.
