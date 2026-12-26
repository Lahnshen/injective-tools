import { Hono } from 'hono'
import { parseAccount } from '../lib/address'
import { approvalsOf } from '../lib/approvals'
import { UpstreamError } from '../lib/http'

// /api/approvals — who can spend from an account on Injective EVM and in CW20s (lib/approvals). Authz grants and fee
// allowances aren't here: the web app reads them from the LCD itself.
//   GET /:address   Approvals; ?fresh=1 reads again now (after a revoke), at most once per 10 s per account
export const router = new Hono()

router.get('/:address', async (c) => {
	const account = parseAccount(c.req.param('address'))
	if (!account) throw new UpstreamError('Not an account address (inj1… or 0x…).', 400)
	return c.json(await approvalsOf(account, c.req.query('fresh') === '1'))
})
