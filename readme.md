# `booru`

> _A node package to search boorus_

[![Lint and Test](https://github.com/AtoraSuunva/booru/actions/workflows/lint-and-test.yml/badge.svg)](https://github.com/AtoraSuunva/booru/actions/workflows/lint-and-test.yml) ![npm](https://img.shields.io/npm/v/booru.svg) ![GitHub](https://img.shields.io/github/license/AtoraSuunva/booru.svg) ![Typescript typings](https://img.shields.io/badge/Typings-Typescript-informational.svg)

Only [non-EoL](https://nodejs.org/en/about/previous-releases) versions of Node.js are tested and officially supported. EoL versions are unsupported. Other runtimes (like web, Deno, and Bun) aren't _officially_ supported but issues and PRs are accepted for them.

## Features

- Search posts on 15 different boorus (check [sites.json](./src/sites.json))
- Search tags on 12 different boorus
- Normalizes all received data into `Post` objects that are consistent no matter which booru you use
- Access to the raw data received from the booru as well (transformed from XML to JSON, if applicable)
- Alias support for boorus (`sb` for `safebooru.org`)
- Promises
- Types (using Typescript)
- Choose the amount of images to get
- Random support for all sites, using `order:random` on sites that support it and using custom code on those that don't

---

## Installation

Booru is available on [npm](https://www.npmjs.com/package/booru):

```sh
# Pick your favorite package manager
npm add booru
pnpm add booru
yarn add booru
```

And available on [jsr](https://jsr.io/@atorasuunva/booru):

```sh
# Pick your favorite runtime
pnpm i jsr:@atorasuunva/booru
deno add jsr:@atorasuunva/booru
bunx jsr add @atorasuunva/booru
```

---

## Usage

```js
import { search, forSite } from 'booru'

const posts = await search('safebooru', ['glaceon'], {
  limit: 3,
})

for (const post of posts) {
  console.log(post.fileUrl, post.postView)
}

// Or, using alias support and creating 

const Booru = require('booru')

Booru.search('safebooru', ['glaceon'], { limit: 3, random: true }).then(
  posts => {
    for (let post of posts) console.log(post.fileUrl, post.postView)
  },
)

// or (using alias support and creating boorus)
const sb = forSite('sb')

const petPosts = await sb.search(['cat', 'dog'], { limit: 2 })
```

### Custom cookies

Node.js and the JSBox bundle accept application cookies as a
`name=value; other=value` string. Use the third argument to `forSite()` to send
the cookie on searches, tag lists, post counts, and pagination from that
instance.

```js
import { forSite, tagList } from 'booru'

const cookie = process.env.BOORU_COOKIE
const booru = forSite('danbooru', undefined, { cookie })
const posts = await booru.search('cat', { page: 1 })
```

For a single call, pass `cookie` in the options to `search()`, `tagList()`, or
`postCount()`. The result's `nextPage()` keeps that call's cookie. Supply API
query credentials through the existing `credentials` option or the second
argument to `forSite()`.

```js
const tags = await tagList('danbooru', { cookie, limit: 10, page: 1 })
```

Booru requires the initial request to use HTTPS and match the configured
site's origin before it attaches the `Cookie` header. Under Node.js, Booru drops
the header on cross-origin redirects. Both runtimes reject Cloudflare challenge
cookies.
See [JSBox support](#jsbox-support) for native redirect behavior.

### Paging and counts

The default search and tag listing start on the site's first page. For
one-based sites such as e621 and Danbooru, `page: 0` is an alias for `page: 1`.
Use the results' `nextPage()` to request the following page. Derpibooru
exposes zero-based pages and converts them to the API's one-based pages.

Use `postCount()` to read the site's reported post count. e621 and e926 may
cap the reported count for large queries.

See [example.js](./example.js) for more examples

---

## Docs

Available here: [https://jsr.io/@atorasuunva/booru/doc](https://jsr.io/@atorasuunva/booru/doc)

## Web support

booru was built for Node.js, and is only officially supported for Node.js. Issues relating to web are fine, although support might be limited.

It's possible to use booru on the web using webpack (or similar), although your experience may vary. Some websites don't have the proper CORS headers, meaning that API requests to those sites from a browser will fail! This is not an issue I can fix in the package, and requires either that booru to add proper support themselves or for you to find a workaround for CORS.

## JSBox support

The experimental bundle targets the JSBox native script runtime and uses its
`$http` API. It is built for iOS 14 syntax compatibility. On December 8, 2026,
all 11 device feature checks passed on iOS 27.2.1 with JSBox 2.32.0.

1. From a checkout with dependencies installed, run `pnpm run build:jsbox` to
   create `dist/booru.js`. The npm package built from this source also includes
   `dist/booru.js`.
2. Copy that file into the `scripts` folder of your [JSBox package](https://docs.xteko.com/#/en/package/intro).
3. Load it from `main.js` with a relative `require`.

```js
const { search } = require('./scripts/booru')

search('safebooru', ['cat'], { limit: 3 }).then(posts => {
  for (const post of posts) console.log(post.fileUrl)
})
```

The bundle exposes `forSite()`, `search()`, `tagList()`, and `postCount()`, with
pagination and support for API query credentials through `credentials`.

JSBox accepts the same `cookie` option described above. Use your own application
cookie in place of the example value.

```js
const { forSite } = require('./scripts/booru')

const board = forSite('safebooru', undefined, { cookie: 'session=example' })
board.search('cat', { limit: 3 }).then(posts => {
  for (const post of posts) console.log(post.fileUrl)
})
```

JSBox follows redirects through native `$http`. Use custom cookies only for
sites whose redirect destinations you trust. On the tested device, `$http`
forwarded the header to a different HTTPS port on the same hostname for
301, 302, 303, 307, and 308 responses. Cross-hostname redirects and HTTPS-to-HTTP
downgrades remain unverified. [Device test results](./jsbox-test/README.md#2026-12-08-真机结果)

Build the [device test app](./jsbox-test/README.md) with `pnpm run build:jsbox:test`.

## FAQ

### What are the properties of a `Post`?

The basic structure of a `Post` object looks like:

```js
Post {
  data: {/*...*/},                       // The raw data from the booru
  fileUrl: 'https://aaaa.com/img.jpg',    // The direct link to the image, ready to post
  id: '124125',                           // The image ID, as a string
  tags: ['cat', 'cute'],                  // The tags, split into an Array
  score: 5,                               // The score as a Number
  source: 'https://ex.com/aaa.png',       // Source of the image, if supplied
  rating: 's',                            // Rating of the image
  createdAt: Date,                        // The `Date` this image was created at
  postView: 'https://booru.ex/show/12345' // A URL to the post
}
```

`s`: 'Safe'
`q`: 'Questionable'
`e`: 'Explicit'
`u`: 'Unrated'

Derpibooru has `Safe, Suggestive, Questionable, Explicit`, although `Suggestive` will be shown as `q` in `<Post>.rating`

### Can I contribute?

Sure! Just fork this repo, push your changes, and then make a PR.

I'll accept PR based on what they do. Make sure your changes pass the lint (`pnpm run lint:fix`) and tests (`pnpm run test`).

### Why?

Why not?

### License?

[It's MIT](https://choosealicense.com/licenses/mit/)

---

## Contributors

[BobbyWibowo](https://github.com/BobbyWibowo/booru)

> [Change from request-promise-native to snek-fetch](https://github.com/AtoraSuunva/booru/pull/9)

[rubikscraft](https://github.com/rubikscraft/booru)

> [Add 2 new boorus (furry.booru.org/realbooru.com)](https://github.com/AtoraSuunva/booru/pull/17)  
> [Various Derpibooru fixes](https://github.com/AtoraSuunva/booru/pull/19)

[Favna](https://github.com/favna/)

> [Add TypeScript declarations](https://github.com/AtoraSuunva/booru/pull/21)  
> Improve TypeScript port  
> Various other small fixes

[negezor](https://github.com/negezor)

> [Add missing type information](https://github.com/AtoraSuunva/booru/pull/31)

[iguessthislldo](https://github.com/iguessthislldo)

> [Copy tags argument so it's not modified](https://github.com/AtoraSuunva/booru/pull/103)

[ColonelBologna](https://github.com/ColonelBologna)

> [Tag list](https://github.com/AtoraSuunva/booru/pull/114)
---
