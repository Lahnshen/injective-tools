// How long the route picked for a transfer usually takes, kept per transaction so its card can say "usually ~2 min".
// Only for transfers sent from this browser: the server's history doesn't know which route or speed was picked.
const KEY = 'bridge-usual' // namespaced: the whole app shares this origin's storage
const MAX = 30

const read = (): [string, number][] => {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(saved) ? saved : []
  } catch {
    return []
  }
}

export function rememberUsual(hash: string, seconds: number) {
  const kept = read().filter(([h]) => h !== hash)
  localStorage.setItem(KEY, JSON.stringify([[hash, seconds], ...kept].slice(0, MAX)))
}

export const usualOf = (hash: string) => read().find(([h]) => h === hash)?.[1]
