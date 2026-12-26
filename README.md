# Injective Tools

One web app for everything on Injective mainnet. Connect a wallet once and use:

- **Portfolio**: everything you hold in one place, with its value over time, NFTs included (transfer them here; buy and sell
  on Talis).
- **Swap**: the Helix orderbook, the Choice AMM and launchpad bonding curves, with limit orders and the pair's chart.
- **Perps**: perpetuals, quoted by TrueCurrent's RFQ makers and Injective's orderbook, with take profit and stop loss.
- **Meme coins**: sprout.fun and Runup launchpads.
- **Staking**, liquid staking, **lending** on Hydro, and the **Community BuyBack** (commit INJ to the burn auction and claim
  your share).
- **Bridge** and **Consolidate**: move assets in and out, or gather what your wallets hold elsewhere into one stablecoin on
  Injective (from Lahn Bridge).
- **Explorer**: blocks and transactions as they come in, what the network does over time, and every transaction (Cosmos and
  EVM), address, token and validator in plain words.
- **Governance**: what each proposal would change, in plain words; vote on, fund and submit proposals.
- **Tools**:
  - Multisend: pay up to 10,000 addresses from a CSV, a pasted list or a table.
  - Approvals: who may spend your tokens (EVM and CW20) or act for you (authz and fee grants), and taking it back.
  - Create token: a TokenFactory token with its metadata and first supply.
  - Token holders and balances: who holds a token, and what a list of addresses holds, as CSV.
  - Move wallet: send everything one wallet holds to another.
  - Converter: addresses (inj, 0x and other chains'), amounts between units, hashes, encodings and times.

## Quick start

You need [Bun](https://bun.sh) 1.3 or later and Node.js 22 or later (vite runs on it).

```sh
bun run install:all   # bun install in apps/web and apps/api
bun run dev           # API on :8790 and web on :5173, one log; Ctrl-C stops both
```

Open http://localhost:5173. Vite proxies `/api` to the API.

`bun run dev` takes `API_PORT` and `WEB_PORT` to change the ports, and passes extra arguments to vite
(`bun run dev --host`, or `bun run dev --bypass-lock` when another vite dev server runs in this project).

Other scripts:

| Script | What it does |
| - | - |
| `bun run build` | Builds the web app into `apps/web/build`. |
| `bun run check` | svelte-check for apps/web, then `tsc --noEmit` for apps/api. |
| `bun run test` | The unit tests: amounts, addresses, signing checks, multisend. |
| `bun run start` | Production server: API and web app on one port (`PORT`, default 8790). |

## Production

One Bun process serves everything: the API at `/api` and the built web app on the same origin.

```sh
bun run build
bun run start        # http://localhost:8790
```

With `NODE_ENV=production` (which `start` sets), the server serves `apps/web/build` when it exists:

- Files under `/_app/immutable/` have content hashes in their names and are cached for a year.
- Everything else (`index.html`, the favicon, `version.json`) is revalidated on every load, and marked `no-transform` so a
  CDN doesn't add scripts of its own to the pages.
- A missing file under `/_app/` answers 404. Any other path that is not `/api/*` gets `index.html`, and the app's router
  shows the page.
- Text responses are gzipped. HTML gets `Content-Security-Policy`, `X-Content-Type-Options`, `Referrer-Policy`,
  `X-Frame-Options` and `Permissions-Policy` (no camera, microphone, geolocation or payment; USB and HID stay allowed
  for hardware wallets) headers, and `Strict-Transport-Security` behind an HTTPS proxy (see below).
- Unknown `/api/*` paths answer a JSON 404.
- The server refuses to start (exit 1) when the build contains the development wallet (`VITE_DEV_PRIVATE_KEY`, see
  [Configuration](#web-app-appsweb)), and stops if such a build replaces the one it serves. Building with that key
  visible fails too.

`/api` answers at most 300 requests a minute per client address (bursts of 120), and fewer on the routes that call
other services for each request: Choice swap routes, past token prices and the network's statistics 60 a minute each;
balances 40; token lookups (`/api/tokens/resolve`) 30; what an account holds or has done in a feature (NFTs, lending,
BuyBack, meme coins, approvals) 20 each. Over the limit it answers `429` with `Retry-After`. The app's own pages stay far
below these (5 to 15 API requests when a page opens, measured). IPv6 clients are counted per /64.

In production the API sends no CORS headers: the web app calls it on the same origin. To let web apps on other origins
call it, set `CORS_ORIGIN` to their origins, comma-separated (`https://a.example,https://b.example`), or `*` for any.

### Behind a reverse proxy

Set `TRUST_PROXY=1` when the server runs behind one reverse proxy (nginx, Caddy, Traefik, a load balancer, Cloudflare)
that adds the client's address to `X-Forwarded-For` and the scheme to `X-Forwarded-Proto`. Then:

- Rate limits count the last `X-Forwarded-For` entry, the one your proxy added. (Without `TRUST_PROXY` every client
  behind the proxy would share the proxy's limit; with it but no proxy, clients could pick their own address.)
- The site is HTTPS-only: a request with `X-Forwarded-Proto: http` is redirected to `https://`, and HTML sent over HTTPS
  gets `Strict-Transport-Security: max-age=31536000`, so browsers refuse plain HTTP for it for a year.

Leave it unset when clients connect to Bun directly.

### Docker

```sh
docker build -t injective-tools .
docker run -p 8790:8790 injective-tools
```

The image builds the web app, then keeps only `apps/api` (with its runtime dependencies) and `apps/web/build`. It runs
as the unprivileged `bun` user, exposes port 8790 and checks `/api/health`. `.dockerignore` keeps `node_modules`,
build output, `.git` and every `.env*` file (except `.env.example`) out of the build.

`VITE_*` settings are read when the web app is built, so pass them as build arguments:
`docker build --build-arg VITE_LCD_URL=https://… -t injective-tools .`. API settings are normal environment variables:
`docker run -e CORS_ORIGIN=https://app.example -p 8790:8790 injective-tools`.

The API keeps a few cache files (governance proposals, NFT collections, the network's statistics, and every trade of
runup.fun's coins, which take minutes to rebuild) in `DATA_DIR`:
`/app/data` in the image, `apps/api/.data` (gitignored) when run from the repo. Mount a volume to keep them across
restarts:
`docker run -v injective-tools-data:/app/data -p 8790:8790 injective-tools`.

### On a server

```sh
deploy/deploy.sh root@host
```

This puts the last commit on a Linux server (x86-64, systemd), the first time and whenever you like after it. Updates can also
come [from GitHub](#from-github) by themselves:

1. It builds on your machine, from a clean copy of the commit, and uploads only the result. The server needs no repo and
   no memory to build with.
2. The server switches to the new version and restarts the `injective-tools` service. If the new version doesn't answer
   within 30 seconds, the one before it goes back up.

The service listens on `127.0.0.1:8790` only. To make it public, point a reverse proxy or a Cloudflare Tunnel on the same
server at `http://127.0.0.1:8790`. For a tunnel: Cloudflare dashboard, Networking → Tunnels → your tunnel → Routes → Add
route → Published application.

It is made to share a small server: it may use 500 MB of memory, and when the server runs out it is stopped (and started
again) before anything else. It runs as a user of its own that can write only to its data directory.

| On the server | What it is |
| - | - |
| `/opt/injective-tools/releases` | The last three versions. `current` next to it links to the one that runs. |
| `/var/lib/injective-tools` | The API's cache files (`DATA_DIR`). |
| `systemctl status injective-tools` | Whether it runs, and the memory it uses. |
| `journalctl -u injective-tools -f` | Its log. |
| `systemctl edit injective-tools` | Change a [setting](#api-appsapi): `[Service]`, then `Environment=NAME=value`. Restart it afterwards. |

### From GitHub

Once the app is on a server, every push to `main` goes live by itself (`.github/workflows/deploy.yml`): GitHub checks the types,
runs the tests, builds, and hands the result to the server. When something fails, the version before stays up, and the run on
the repo's Actions page says why. A push that changes only documentation (`*.md`, `assets`) isn't deployed, and neither is one
with `[skip ci]` in its commit message.

Set it up once, after `deploy.sh` has put the first version there:

```sh
# A key for GitHub, which the server lets deliver a version of this app and do nothing else.
ssh-keygen -t ed25519 -N '' -C injective-tools-github -f github-key
echo "restrict,command=\"sh /opt/injective-tools/current/receive.sh\" $(cat github-key.pub)" | ssh root@host 'cat >> ~/.ssh/authorized_keys'

# What the workflow needs to know. GitHub never shows a secret again.
gh secret set DEPLOY_KEY < github-key
ssh-keyscan -t ed25519 host | gh secret set DEPLOY_KNOWN_HOSTS
gh secret set DEPLOY_HOST --body host
rm github-key github-key.pub
```

What runs as root on the server never comes from GitHub: `install.sh`, `receive.sh` and the service's settings stay as
`deploy.sh` put them there. So whoever gets into the repo can change the app, but not reach anything else on the server. When one
of those files changes, run `deploy/deploy.sh` once more; until then, every deploy shows a warning.

## Configuration

Every setting is optional. The defaults point at Injective mainnet's official endpoints.

### Web app (apps/web)

Set these in `apps/web/.env.local` (all builds) or `apps/web/.env.development.local` (`vite dev` only); see
`apps/web/.env.example`. They are read at build time, and every `VITE_*` value is public in the browser.

| Variable | Default | Meaning |
| - | - | - |
| `VITE_API_URL` | `/api` | The app's API. Same origin by default. |
| `VITE_BRIDGE_API_URL` | `https://bridge.lahn.dev/api` | Lahn Bridge's API, for the Bridge and Consolidate pages. |
| `VITE_LCD_URL` | InjectiveLabs' mainnet REST | Cosmos REST (LCD): accounts, simulation, broadcast. |
| `VITE_GRPC_URL` | InjectiveLabs' mainnet chain gRPC-web | Chain gRPC-web. |
| `VITE_INDEXER_URL` | InjectiveLabs' mainnet indexer | Indexer (exchange API) gRPC-web. |
| `VITE_EVM_RPC_URL` | `https://sentry.evm-rpc.injective.network/` | Injective EVM JSON-RPC (chain 1776). |
| `API_PORT` | `8790` | `vite dev` only: the local API port that `/api` is proxied to. |

**`VITE_DEV_PRIVATE_KEY` is for local testing only.** It is a mainnet private key that signs every transaction
without a browser wallet ("Dev key" in the wallet picker). It works only under `vite dev`; production builds leave the
code out. Put it only in `apps/web/.env.development.local`, use a throwaway key holding a few cents of INJ, and never
commit it. Git and Docker both ignore `.env*` files.

### API (apps/api)

| Variable | Default | Meaning |
| - | - | - |
| `PORT` | `8790` | Port to listen on. |
| `HOST` | `0.0.0.0` | Address to listen on. |
| `CORS_ORIGIN` | `*` in development, none in production | Browser origins allowed to call the API, comma-separated, or `*`. Not needed on the same origin. |
| `TRUST_PROXY` | unset | `1` behind one reverse proxy: client addresses and HTTPS come from its `X-Forwarded-*` headers. See [Production](#behind-a-reverse-proxy). |
| `NODE_ENV` | unset | `production` makes the server also serve the web app. |
| `STATIC_DIR` | `apps/web/build` | Where the built web app is. |
| `DATA_DIR` | `apps/api/.data` | Where the API keeps its cache files. |
| `LCD_URL` | `https://sentry.lcd.injective.network` | Cosmos REST (LCD). |
| `INDEXER_URL` | `https://sentry.exchange.grpc-web.injective.network` | Indexer gRPC-web. |
| `EVM_RPC_URL` | `https://sentry.evm-rpc.injective.network/` | Injective EVM JSON-RPC. |

### Dev script

| Variable | Default | Meaning |
| - | - | - |
| `API_PORT` | `8790` | The API's port in `bun run dev`, and where vite proxies `/api`. |
| `WEB_PORT` | `5173` | Vite's port in `bun run dev`. |

## Architecture

```
apps/web        SvelteKit SPA (Svelte 5, Tailwind v4). Wallets, pages, transaction building and signing.
apps/api        Hono on Bun, at /api. Aggregation, caching and third-party protocol APIs. Serves the SPA in production.
scripts/dev.ts  Runs the API and the web app together for development.
deploy          Puts the committed code on a server.
```

Where data comes from:

- **The chain.** The browser reads balances, positions and orders, and broadcasts transactions, through Injective's
  official endpoints: LCD, chain gRPC-web, the indexer and the EVM JSON-RPC. The API reads the same endpoints for
  network-wide numbers (token registry, prices, staking, BuyBack rounds, lending markets) and caches them.
- **Protocol APIs.** Some protocols only publish their data through their own APIs, or ask for server-side calls.
  The API calls them and passes the results on, for example Choice (swap routes), Hydro (APRs), sprout.fun (meme
  coins) and Talis (NFT collections). TrueCurrent's RFQ takes calls from browsers, so the app talks to it directly.
  Comments that name a file in `docs/research` mean the maker's own notes on a protocol, which aren't in this repo.
- **What the chain doesn't keep.** Past token prices, TVL and the supply of stablecoins come from DefiLlama, through the
  API. The names of EVM functions come from Sourcify's signature database.
- **Blockscout** adds what a node can't tell, such as a contract's source code. When it's down, or hasn't read the whole
  chain, the app reads balances, a contract's transactions and a token's holders on chain.
- **Lahn Bridge.** The Bridge and Consolidate pages call Lahn Bridge's API directly. Its "Get INJ" (USDC to INJ for gas) is
  switched off in `apps/web/src/lib/bridge/offers.ts`: the USDC would go through that server's wallet, and in this app
  nobody's tokens pass through us.

Transactions are signed in your wallet: an EVM wallet such as MetaMask, or Keplr or Leap. The app never sees your keys.

## Terms of use and privacy policy

Everybody accepts the terms before they can use the app: a dialog asks on the first visit, and `/terms` has the whole text.
They say that whoever uses the app is responsible for what they do with it, and that whoever makes, hosts or shares it isn't
liable. The browser remembers the answer; the server doesn't.

`/privacy` says what happens with data: what the servers handle and for how long, what the browser keeps, and who else sees
something. In short, there are no accounts, cookies or trackers. The server keeps no log of visits, and what it logs in
production (`NODE_ENV=production`) names no addresses. What stands in front of it may log more: `cloudflared` writes down the
address of every request that breaks off, so the policy says that a wallet's address can be in the log.

The texts are in `apps/web/src/lib/features/terms`: `TermsText.svelte`, `PrivacyText.svelte` and `Contact.svelte`. They name who
runs the app, how to reach them and which country's law applies: put in your own when you run a copy, and check that the
privacy policy is true for it. When the meaning of the terms changes, set `VERSION` in `accepted.ts` to the new date: everybody
is asked again.

## Mainnet only

Injective Tools runs on Injective mainnet (`injective-1`, EVM chain 1776): every transaction moves real funds. The one
exception is Multisend, which has a button to try it on testnet (`injective-888`) first.

## Licence

[MIT](LICENSE): use the code as you like, at your own risk, and keep the licence's text with it. When you run a copy of the app,
put your own name into its terms and privacy policy first ([above](#terms-of-use-and-privacy-policy)).

The licence doesn't cover what belongs to others:

- the icons in `apps/web/src/lib/icons`: [Remix Icon](https://remixicon.com), under the
  [Remix Icon License](https://github.com/Remix-Design/RemixIcon/blob/master/License)
- the fonts in `apps/web/static/fonts`: under the Open Font License, whose text is next to them
- the ui-sdk guide in `apps/web/.agents`: Vercel's, under the [Apache License 2.0](apps/web/.agents/LICENSE)
- the names and logos of Injective and of every chain, token and protocol: trademarks of their owners
