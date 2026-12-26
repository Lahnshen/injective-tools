import { Hono } from 'hono'
import { parseAccount } from '../lib/address'
import { UpstreamError } from '../lib/http'
import { ownedNfts } from '../lib/nfts/items'
import { keepOwners } from '../lib/nfts/owners'
import { registry } from '../lib/nfts/registry'

// /api/nfts — the NFTs an account owns (Talis's collections on Injective EVM, and its legacy CW721 ones). No prices: only
// Talis has the floor prices.
//   GET /owned/:address   OwnedNft[]. Which NFTs are held comes from this server's index of owners, each confirmed by
//                         ownerOf on chain (cached 30 s; ?fresh=1 skips that, the web asks for it right after a
//                         transfer). Names and pictures come from what's been read; an item still being read is
//                         `unread`, and the web asks again a few seconds later.
export const router = new Hono()

// Build (or load) the collection registry and the owners' index at startup, so the first portfolio doesn't wait for them.
registry().catch((err) => console.error('nfts: registry', err instanceof Error ? err.message : err))
keepOwners()

router.get('/owned/:address', async (c) => {
	const account = parseAccount(c.req.param('address'))
	if (!account) throw new UpstreamError('Not an account address (inj1… or 0x…).', 400)
	return c.json(await ownedNfts(account, c.req.query('fresh') === '1'))
})
