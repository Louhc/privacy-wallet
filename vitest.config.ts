import { defineConfig } from 'vitest/config'
import { stdout } from 'node:process'

// Report locations and status only. Assertion diffs, DOM dumps, thrown values
// and parameterized test names may contain private samples.
export default defineConfig({
  test: {
    include: ['tests/{unit,component,contract}/**/*.test.{ts,tsx}'],
    environment: 'jsdom',
    setupFiles: ['./tests/setup.ts'],
    restoreMocks: true,
    unstubGlobals: true,
    unstubEnvs: true,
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
