// `bun run dev`: the API (bun --watch, apps/api) and the web app (vite dev, apps/web) together, one prefixed log.
// Ctrl-C (or SIGTERM to this process) stops both. If either exits on its own, the other is stopped too.
//
//   API_PORT  the API's port, and where vite proxies /api (default 8790)
//   WEB_PORT  vite's port (default 5173)
// Extra arguments go to vite, e.g. `bun run dev --host` or `bun run dev --bypass-lock`.
import { join } from 'node:path'
import type { Subprocess } from 'bun'

const root = join(import.meta.dir, '..')
const apiPort = process.env.API_PORT || '8790'
const webPort = process.env.WEB_PORT || '5173'
const tty = process.stdout.isTTY

type Task = { name: string; color: string; cwd: string; cmd: string[]; env: Record<string, string> }

const tasks: Task[] = [
	{ name: 'api', color: '36', cwd: join(root, 'apps/api'), cmd: [process.execPath, '--watch', 'src/index.ts'], env: { PORT: apiPort } },
	{
		name: 'web',
		color: '35',
		cwd: join(root, 'apps/web'),
		// The vite binary itself, not `bun run dev`, so the process we signal is vite and not a wrapper around it.
		cmd: ['node_modules/.bin/vite', 'dev', '--port', webPort, ...process.argv.slice(2)],
		env: { API_PORT: apiPort },
	},
]

/** Copies a child's output to ours, each line prefixed with the child's name. */
async function pipe(stream: ReadableStream<Uint8Array>, prefix: string, out: { write(text: string): unknown }) {
	const decoder = new TextDecoder()
	let partial = ''
	for await (const chunk of stream) {
		const lines = (partial + decoder.decode(chunk, { stream: true })).split('\n')
		partial = lines.pop() ?? ''
		for (const line of lines) out.write(`${prefix} ${line}\n`)
	}
	if (partial) out.write(`${prefix} ${partial}\n`)
}

const children: { task: Task; proc: Subprocess<'ignore', 'pipe', 'pipe'>; output: Promise<unknown> }[] = []

for (const task of tasks) {
	const prefix = tty ? `\x1b[${task.color}m[${task.name}]\x1b[0m` : `[${task.name}]`
	const proc = Bun.spawn(task.cmd, {
		cwd: task.cwd,
		// Children see pipes, not a terminal: keep their colors when ours is a terminal.
		env: { ...process.env, ...task.env, ...(tty ? { FORCE_COLOR: '1' } : {}) },
		stdin: 'ignore',
		stdout: 'pipe',
		stderr: 'pipe',
	})
	const output = Promise.all([pipe(proc.stdout, prefix, process.stdout), pipe(proc.stderr, prefix, process.stderr)])
	children.push({ task, proc, output })
}

let stopping = false

/** Stops every child that is still running (SIGTERM, then SIGKILL after 5 s), waits for them and exits. */
async function stop(code: number) {
	if (stopping) return
	stopping = true
	for (const { proc } of children) if (proc.exitCode === null) proc.kill('SIGTERM')
	const killLater = setTimeout(() => {
		for (const { proc } of children) if (proc.exitCode === null) proc.kill('SIGKILL')
	}, 5000)
	await Promise.all(children.map(({ proc, output }) => Promise.all([proc.exited, output])))
	clearTimeout(killLater)
	process.exit(code)
}

process.on('SIGINT', () => void stop(0))
process.on('SIGTERM', () => void stop(0))

for (const { task, proc } of children) {
	proc.exited.then((code) => {
		if (stopping) return
		console.error(`[${task.name}] exited with code ${code}; stopping the others`)
		void stop(code || 1)
	})
}
