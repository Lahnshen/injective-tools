// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { expect, test } from 'bun:test'
import { acceptedAt, stamp, UPDATED, VERSION } from './accepted'

test('what was accepted is remembered, with when', () => {
	expect(acceptedAt(stamp(1_798_278_367_410))).toBe(1_798_278_367_410)
})

test('the version says the day it’s from', () => {
	expect(UPDATED).toMatch(/^\d{4}-\d\d-\d\d$/)
	expect(Number.isNaN(Date.parse(UPDATED))).toBe(false)
})

test('another version of the terms asks again', () => {
	expect(acceptedAt(JSON.stringify({ version: '2026-01-01', at: 1 }))).toBeUndefined()
	// An earlier one of the same day.
	expect(acceptedAt(JSON.stringify({ version: '2026-12-26', at: 1 }))).toBeUndefined()
	expect(acceptedAt(JSON.stringify({ version: '2099-01-01', at: 1 }))).toBeUndefined()
	// The bridge's own terms, kept under the same name as a plain date.
	expect(acceptedAt('2026-11-04')).toBeUndefined()
	expect(acceptedAt(VERSION)).toBeUndefined()
})

test('nothing, or something broken, isn’t a yes', () => {
	for (const stored of [null, '', 'true', 'null', '[]', '{}', '{"version":', JSON.stringify({ version: VERSION }), JSON.stringify({ version: VERSION, at: 'now' }), JSON.stringify({ version: VERSION, at: null })])
		expect(acceptedAt(stored)).toBeUndefined()
})
