// CosmWasm execute messages for broadcast(), kept apart so a venue loads sdk-ts only when the user signs: import this
// module with import() in the action.
import { MsgExecuteContractCompat, type Msgs } from '@injectivelabs/sdk-ts'

type Coin = { denom: string; amount: string }

export const executeMsg = (sender: string, contract: string, msg: object, funds?: Coin): Msgs =>
	MsgExecuteContractCompat.fromJSON({ sender, contractAddress: contract, msg, ...(funds ? { funds: [funds] } : {}) })

/** Several executes in one tx, each with its own funds (none when the list is empty). */
export const executeMsgs = (sender: string, list: { contract: string; msg: object; funds: Coin[] }[]): Msgs[] =>
	list.map((m) => MsgExecuteContractCompat.fromJSON({ sender, contractAddress: m.contract, msg: m.msg, ...(m.funds.length ? { funds: m.funds } : {}) }))
