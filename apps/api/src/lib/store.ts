// Small JSON files in DATA_DIR (default apps/api/.data, gitignored): what took long to collect, or the last good copy of
// an upstream, survives a restart.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'

const DATA_DIR = resolve(process.env.DATA_DIR ?? resolve(import.meta.dir, '../../.data'))

/** A saved file's value; undefined when it is missing or unreadable. */
export async function readData<T>(name: string): Promise<T | undefined> {
	try {
		return JSON.parse(await readFile(join(DATA_DIR, name), 'utf8')) as T
	} catch {
		return undefined
	}
}

/**
 * Writes through a temp file, then renames it over the old one: a crash mid-write never leaves half a file, and the
 * temp name is per process, so API processes sharing the directory never write into each other's temp file.
 * Failures are logged, not thrown: a file that couldn't be saved is rebuilt next time.
 */
export async function writeData(name: string, value: unknown): Promise<void> {
	const path = join(DATA_DIR, name)
	const tmp = `${path}.${process.pid}.tmp`
	try {
		await mkdir(DATA_DIR, { recursive: true })
		await writeFile(tmp, JSON.stringify(value))
		await rename(tmp, path)
	} catch (err) {
		console.error(`could not save ${name}:`, err instanceof Error ? err.message : err)
	}
}
