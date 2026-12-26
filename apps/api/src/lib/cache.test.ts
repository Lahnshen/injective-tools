import { expect, setSystemTime, test } from 'bun:test'
import { firstIn } from './cache'

test('a fresh read is given once in a while, for each account on its own', () => {
	setSystemTime(new Date('2026-12-26T12:00:00Z'))
	expect(firstIn(5_000, 'test:a')).toBe(true)
	expect(firstIn(5_000, 'test:a')).toBe(false)
	expect(firstIn(5_000, 'test:b')).toBe(true)
	setSystemTime(new Date('2026-12-26T12:00:04.900Z'))
	expect(firstIn(5_000, 'test:a')).toBe(false)
	// From the last one that was given, not from the last time it was asked for.
	setSystemTime(new Date('2026-12-26T12:00:05Z'))
	expect(firstIn(5_000, 'test:a')).toBe(true)
	setSystemTime()
})
