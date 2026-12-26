// A plan from token.ts as sdk-ts messages for broadcast() and estimateFee(). The page imports this module with import()
// when it simulates or sends, so sdk-ts stays off the page's first load.
import { MsgBurn, MsgChangeAdmin, MsgCreateDenom, MsgMint, MsgSetDenomMetadata, type Msgs } from '@injectivelabs/sdk-ts'
import type { Step } from './token'

export function msgsOf(plan: Step[]): Msgs[] {
	return plan.map((step) => {
		switch (step.type) {
			case 'create':
				return MsgCreateDenom.fromJSON(step.params)
			case 'metadata':
				return MsgSetDenomMetadata.fromJSON(step.params)
			case 'mint':
				return MsgMint.fromJSON(step.params)
			case 'burn':
				return MsgBurn.fromJSON(step.params)
			case 'admin':
				return MsgChangeAdmin.fromJSON(step.params)
		}
	})
}
