/**
 * Vitest global setup (runs once per `vitest run`, in the main process): the Docker hygiene of
 * issue #26.
 *
 * 1. Give the run an id (`STRUT_TEST_RUN_ID`, or a new one) and hand it to the test files
 *    (`inject('strutTestRunId')`). The real-Docker tests label everything they start with it.
 * 2. Sweep earlier runs' leftovers: their folders older than 6 hours, then every resource with
 *    the test label whose folder is gone and that is older than 6 hours (`sweepStale`). Nothing
 *    without the test label is ever touched: other projects' containers, `s13own-*`, or stacks
 *    an older version of these tests made without labels.
 * 3. Remove everything with this run's label when the run ends, and when it is stopped
 *    (Ctrl+C, SIGTERM, SIGHUP, exit): Vitest stops its workers abruptly, so the workers' own
 *    `afterAll` may never run.
 *
 * With Docker absent or stopped, the listing finds nothing and each step is a no-op.
 *
 * @module
 */
import type { TestProject } from 'vitest/node'
import {
  currentRunId,
  onInterrupt,
  removeRun,
  removeRunFolder,
  sweepStale,
} from './helpers/test-stacks-docker.ts'

declare module 'vitest' {
  export interface ProvidedContext {
    /** This test run's id: the value of the `strutvane.test-run` label (issue #26). */
    strutTestRunId: string
  }
}

/**
 * Set up the run; the returned function is the teardown.
 *
 * @example
 * // vitest.config.ts
 * test: { globalSetup: ['test/global-setup.ts'] }
 */
export default function setup(project: TestProject): () => void {
  const runId = currentRunId()
  project.provide('strutTestRunId', runId)
  sweepStale()
  const cleanup = () => {
    removeRun(runId)
    removeRunFolder(runId)
  }
  return onInterrupt(cleanup)
}
