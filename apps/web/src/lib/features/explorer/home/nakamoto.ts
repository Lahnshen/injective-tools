// How few validators could stop the chain: a block needs more than two thirds of the voting power, so the largest ones that
// together hold more than a third can halt it by staying away.

/** The smallest number of the largest voting powers that hold more than a third of all of them; 0 when there are none. */
export function nakamoto(powers: number[]): number {
	const sorted = powers.filter((p) => p > 0).sort((a, b) => b - a)
	const third = sorted.reduce((a, b) => a + b, 0) / 3
	let held = 0
	for (let i = 0; i < sorted.length; i++) {
		held += sorted[i]
		if (held > third) return i + 1
	}
	return 0
}
