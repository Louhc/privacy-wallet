import { posix as path } from 'node:path'

// Resolve relative paths before classifying them so re-exports and ../ hops
// receive the same checks as direct imports.
export function boundaryError(file, specifier) {
  if (typeof specifier !== 'string') return 'Use a literal module specifier.'
  const source = specifier.replace(/[?#].*$/, '').replaceAll('\\', '/')
  const target = path.normalize(source.startsWith('.') ? path.join(path.dirname(file), source) : source)
    .replace(/^\/?src\//, '').replace(/^@\//, '').replace(/\.[cm]?[jt]sx?$/, '')
  const adapter = (name) => name.match(/^backend\/(native|mock)(?:\/|$)/)?.[1]
  const caller = adapter(file)
  const entry = file.match(/^app\/(native|demo)\.tsx$/)?.[1]
  const selected = entry === 'demo' ? 'mock' : entry
  const destination = adapter(target)

  if (/^@tauri-apps\//.test(source) && caller !== 'native') {
    return 'Only the native adapter may import Tauri.'
  }
  if (/^app\/(native|demo)$/.test(target)) return 'Never import a composition entry.'
  if (/(^|\/)fixtures(\/|$)/.test(target) && caller !== 'mock') {
    return 'Only the mock adapter may import fixtures.'
  }
  if (destination && destination !== caller && destination !== selected) {
    return 'Select the matching adapter only in its composition entry.'
  }
  if (!file.startsWith('backend/') && !destination && /^backend(\/|$)/.test(target)
      && target !== 'backend/client') {
    return 'Access the backend through backend/client.'
  }
}
