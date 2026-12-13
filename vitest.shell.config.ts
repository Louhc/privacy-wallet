import { defineConfig } from 'vitest/config'
import { stdout } from 'node:process'

// Report locations and status only to preserve redaction rules across all test suites.
export default defineConfig({
  test: {
    include: ['tests/shell/**/*.test.ts'],
    environment: 'node',
    testTimeout: 30_000,
    hookTimeout: 30_000,
    silent: true,
    onConsoleLog: () => false,
    reporters: [{
      onTestRunEnd(modules, errors, reason) {
        for (const file of modules) {
          stdout.write(`${file.state()} ${file.relativeModuleId}\n`)
        }
        stdout.write(`Tests ${reason}. Unhandled errors: ${errors.length}\n`)
      },
    }],
  },
})
