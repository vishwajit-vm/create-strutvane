/**
 * Issue #26 for real: a test run that is stopped part-way leaves its Compose stack, and the next
 * run's global setup removes it, and nothing else. Skipped unless Docker runs Linux containers.
 *
 * Three throw-away stacks (`s13-sweep-<pid>-<random>-*`, image `node:24`, which docker.e2e uses
 * too), each with a container, its network and a named volume:
 * - `old`: started through the label hook by a child process that is then killed (no cleanup
 *   runs), as by an earlier run; its run folder is older than six hours;
 * - `fresh`: labelled the same way, but its run (and so its folder) is still there;
 * - `foreign`: started WITHOUT labels (another project), its folder deleted.
 * The sweep runs with the clock moved past six hours, limited to these three stacks so that it
 * cannot reach anything else on this computer. Only `old` may go.
 */
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { linuxDockerWorks } from './helpers/docker.ts'
import {
  FOLDER_LABEL,
  newRunId,
  RUN_LABEL,
  STALE_AFTER_MS,
  TEST_LABEL,
  TEST_LABEL_VALUE,
} from './helpers/test-stacks.ts'
import {
  labelHookEnv,
  onInterrupt,
  removeRun,
  runFolder,
  sweepStale,
} from './helpers/test-stacks-docker.ts'

const dockerWorks = linuxDockerWorks()
const PROJECT_LABEL = 'com.docker.compose.project'
const prefix = `s13-sweep-${process.pid.toString(36)}-${Math.random().toString(36).slice(2, 6)}`
const stacks = { old: `${prefix}-old`, fresh: `${prefix}-fresh`, foreign: `${prefix}-foreign` }
const runs = {
  old: newRunId(process.pid, Date.now(), Math.random),
  fresh: newRunId(process.pid + 1, Date.now(), Math.random),
}
const runsRoot = mkdtempSync(join(tmpdir(), 'strut-sweep-'))

/** A one-service compose file with a named volume (the shape of a real app's stack). */
const COMPOSE = `services:
  app:
    image: node:24
    command: ["sleep", "infinity"]
    volumes:
      - data:/data
volumes:
  data: {}
`

/** Remove our three stacks by project name, whatever state they are in (only ours). */
function removeOurStacks(): void {
  for (const project of Object.values(stacks))
    spawnSync('docker', ['compose', '-p', project, 'down', '-v', '--remove-orphans', '-t', '1'], {
      encoding: 'utf8',
      timeout: 120_000,
    })
  for (const run of Object.values(runs)) removeRun(run)
  rmSync(runsRoot, { recursive: true, force: true })
}
const stopCleanup = onInterrupt(removeOurStacks)
afterAll(() => stopCleanup(), 180_000)

/** A project folder holding the compose file. */
function projectFolder(parent: string, project: string): string {
  const folder = join(parent, project)
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, 'compose.yaml'), COMPOSE)
  return folder
}

/**
 * Start a stack from a child process through the label hook (the way the installer's calls are
 * labelled: an ESM `import { spawnSync }`), then kill that process outright, so no cleanup of
 * its own can run: an interrupted run.
 */
function startInterrupted(folder: string, project: string, runId: string): void {
  const script = [
    "import { spawnSync } from 'node:child_process'",
    `const up = spawnSync('docker', ['compose', '-p', ${JSON.stringify(project)}, '-f', 'compose.yaml', 'up', '-d'], { encoding: 'utf8' })`,
    'if (up.status !== 0) { process.stderr.write(up.stdout + up.stderr); process.exit(3) }',
    "process.kill(process.pid, 'SIGKILL')",
  ].join('\n')
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    cwd: folder,
    env: { ...process.env, ...labelHookEnv(runId) },
    encoding: 'utf8',
    timeout: 300_000,
  })
  // Killed, not exited: the stack it started is checked below.
  expect(child.status, child.stderr).not.toBe(3)
}

/** `docker <kind> ls` ids of one compose project's containers, networks or volumes. */
function projectResources(kind: 'container' | 'network' | 'volume', project: string): string[] {
  const list =
    kind === 'container'
      ? ['ps', '-a', '-q']
      : kind === 'network'
        ? ['network', 'ls', '-q']
        : ['volume', 'ls', '-q']
  const result = spawnSync('docker', [...list, '--filter', `label=${PROJECT_LABEL}=${project}`], {
    encoding: 'utf8',
    timeout: 60_000,
  })
  return result.stdout.split(/\s+/).filter(Boolean)
}

/** The labels of one docker resource. */
function labelsOf(kind: 'container' | 'network' | 'volume', id: string): Record<string, string> {
  const format = kind === 'container' ? '{{json .Config.Labels}}' : '{{json .Labels}}'
  const result = spawnSync('docker', [kind, 'inspect', '--format', format, id], {
    encoding: 'utf8',
    timeout: 60_000,
  })
  return JSON.parse(result.stdout) as Record<string, string>
}

describe.skipIf(!dockerWorks)(
  'an interrupted run leaves a stack; the next setup removes it',
  () => {
    it('labels it, removes it with its network and volume once stale, and never touches the fresh or unlabelled stacks', () => {
      const now = Date.now()
      // The old run started "now"; the sweep below runs more than six hours later.
      const oldFolder = projectFolder(runFolder(runs.old, runsRoot, now), stacks.old)
      const later = now + STALE_AFTER_MS + 60_000
      const freshFolder = projectFolder(runFolder(runs.fresh, runsRoot, later), stacks.fresh)
      startInterrupted(oldFolder, stacks.old, runs.old)
      startInterrupted(freshFolder, stacks.fresh, runs.fresh)

      // Another project: no labels at all; its folder is gone too.
      const foreignParent = mkdtempSync(join(tmpdir(), 'strut-foreign-'))
      const foreignFolder = projectFolder(foreignParent, stacks.foreign)
      const up = spawnSync(
        'docker',
        ['compose', '-p', stacks.foreign, '-f', 'compose.yaml', 'up', '-d'],
        {
          cwd: foreignFolder,
          encoding: 'utf8',
          timeout: 300_000,
        },
      )
      expect(up.status, `${up.stdout}${up.stderr}`).toBe(0)
      // The parent too: removing only the project folder left the mkdtemp folder behind.
      rmSync(foreignParent, { recursive: true, force: true })

      // The interrupted stack is labelled everywhere: container, network and volume.
      for (const kind of ['container', 'network', 'volume'] as const) {
        const ids = projectResources(kind, stacks.old)
        expect(ids.length, `${kind} of ${stacks.old}`).toBeGreaterThan(0)
        for (const id of ids)
          expect(labelsOf(kind, id)).toMatchObject({
            [TEST_LABEL]: TEST_LABEL_VALUE,
            [RUN_LABEL]: runs.old,
            [FOLDER_LABEL]: oldFolder,
          })
      }
      for (const kind of ['container', 'network', 'volume'] as const)
        for (const id of projectResources(kind, stacks.foreign))
          expect(labelsOf(kind, id)[TEST_LABEL], `${kind} of ${stacks.foreign}`).toBeUndefined()

      // The next run's global setup, six hours on, limited to our three stacks.
      const ours = new Set(Object.values(stacks))
      const swept = sweepStale({
        now: later,
        runsRoot,
        scope: (resource) => ours.has(resource.labels[PROJECT_LABEL] ?? ''),
      })
      expect(swept.folders).toEqual([runs.old])
      for (const kind of ['container', 'network', 'volume'] as const) {
        expect(projectResources(kind, stacks.old), `${kind} of ${stacks.old}`).toEqual([])
        expect(
          projectResources(kind, stacks.fresh).length,
          `${kind} of ${stacks.fresh}`,
        ).toBeGreaterThan(0)
        expect(
          projectResources(kind, stacks.foreign).length,
          `${kind} of ${stacks.foreign}`,
        ).toBeGreaterThan(0)
      }

      // This run's own cleanup takes the rest of what it labelled.
      removeRun(runs.fresh)
      for (const kind of ['container', 'network', 'volume'] as const)
        expect(projectResources(kind, stacks.fresh), `${kind} of ${stacks.fresh}`).toEqual([])
    }, 600_000)
  },
)

describe.skipIf(dockerWorks)('an interrupted run leaves a stack; the next setup removes it', () => {
  it('is skipped: Docker with Linux containers is not available on this machine', () => {
    expect(dockerWorks).toBe(false)
  })
})
