// What a proposal does, in a few words, from its message types: the explorer's own labels, so a proposal reads the same
// here and on its submit transaction. 'Text proposal' for one without messages; '+2' when it carries other kinds too.
import { contentTitle } from '$lib/features/explorer/describe/gov-content'
import { typeLabel } from '$lib/features/explorer/describe/registry'

/** The label of one message type, or of a legacy proposal's content type ('…v1beta1.SpotMarketLaunchProposal'). */
function kindLabel(type: string): string {
	const name = type.split('.').pop() ?? ''
	// Legacy contents are named '…Proposal'; messages are 'Msg…'.
	return name.endsWith('Proposal') ? contentTitle(name) : typeLabel(type)
}

export function kindOf(types: string[]): string {
	const labels = [...new Set(types.map(kindLabel))]
	if (!labels.length) return 'Text proposal'
	return labels.length === 1 ? labels[0]! : `${labels[0]} +${labels.length - 1}`
}
