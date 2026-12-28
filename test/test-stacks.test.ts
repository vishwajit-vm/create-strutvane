/**
 * Issue #26: the labels on the real-Docker tests' stacks, and which of them may be removed. Pure
 * functions only (no Docker); the Docker proof is `stack-cleanup.e2e.test.ts`.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import fc from 'fast-check'
import { afterEach, describe, expect, it } from 'vitest'
import { tempFolder } from './helpers/fakes.ts'
import {
  composeCall,
  composeOverride,
  type DockerResource,
  FOLDER_LABEL,
  inspectArgs,
  isRunId,
  isStale,
  labelFlags,
  listArgs,
  newRunId,
  parseCreated,
  parseInspect,
  RUN_ID_ENV,
  RUN_LABEL,
  removalArgs,
  runResources,
  STALE_AFTER_MS,
  staleResources,
  staleRunFolders,
  TEST_LABEL,
  TEST_LABEL_VALUE,
  testLabels,
  withOverride,
} from './helpers/test-stacks.ts'
import { currentRunId, labelHookEnv, onInterrupt, runFolder } from './helpers/test-stacks-docker.ts'

const RUN = 'k3f-m2x9q1-ab12'
const NOW = Date.parse('2026-12-20T12:00:00.000Z')
const OLD = NOW - STALE_AFTER_MS - 1
const gone = () => false
const there = () => true

/** A labelled resource of run {@link RUN}, made long ago, for folder `/gone/docker`. */
function resource(overrides: Partial<DockerResource> = {}): DockerResource {
  return {
    kind: 'container',
    id: 'abc',
    labels: testLabels(RUN, '/gone/docker'),
    created: OLD,
    ...overrides,
  }
}

describe('run ids', () => {
  it('newRunId makes ids isRunId accepts, and two calls differ by their random part', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 4_194_304 }),
        fc.integer({ min: 0, max: 4_102_444_800_000 }),
        fc.double({ min: 0, max: 0.999_999, noNaN: true }),
        (pid, now, random) => isRunId(newRunId(pid, now, () => random)),
      ),
    )
    expect(newRunId(42, NOW, () => 0)).not.toBe(newRunId(42, NOW, () => 0.5))
  })

  it('isRunId refuses anything that could break a label, a filter or a path', () => {
    for (const bad of [
      undefined,
      '',
      'A-b',
      'a b',
      'a/b',
      '../x',
      'a=b',
      '-a',
      'a-',
      'x'.repeat(49),
    ])
      expect(isRunId(bad), String(bad)).toBe(false)
  })

  it('currentRunId reuses the id in the environment, else stores a new one there', () => {
    const before = process.env[RUN_ID_ENV]
    try {
      process.env[RUN_ID_ENV] = RUN
      expect(currentRunId()).toBe(RUN)
      process.env[RUN_ID_ENV] = 'not valid!'
      const fresh = currentRunId()
      expect(isRunId(fresh)).toBe(true)
      expect(process.env[RUN_ID_ENV]).toBe(fresh)
    } finally {
      if (before === undefined) delete process.env[RUN_ID_ENV]
      else process.env[RUN_ID_ENV] = before
    }
  })
})

describe('labels', () => {
  it('testLabels: the fixed label, the run and the folder; refuses a bad run id', () => {
    expect(testLabels(RUN, '/p/docker')).toEqual({
      [TEST_LABEL]: TEST_LABEL_VALUE,
      [RUN_LABEL]: RUN,
      [FOLDER_LABEL]: '/p/docker',
    })
    expect(() => testLabels('bad id', '/p')).toThrow(/Not a test run id/)
  })

  it('labelFlags gives --label key=value pairs', () => {
    expect(labelFlags({ a: 'b', c: 'd=e' })).toEqual(['--label', 'a=b', '--label', 'c=d=e'])
  })

  it('labelHookEnv hands down the run id and preloads the hook once, after existing options', () => {
    const env = labelHookEnv(RUN, { NODE_OPTIONS: '--max-old-space-size=4096' })
    expect(env[RUN_ID_ENV]).toBe(RUN)
    expect(env['NODE_OPTIONS']).toMatch(
      /^--max-old-space-size=4096 --import=file:\/\/.*compose-label-hook\.ts$/,
    )
    expect(labelHookEnv(RUN, { NODE_OPTIONS: env['NODE_OPTIONS'] })['NODE_OPTIONS']).toBe(
      env['NODE_OPTIONS'],
    )
    expect(labelHookEnv(RUN, {})['NODE_OPTIONS']).toMatch(/^--import=/)
    expect(() => labelHookEnv('bad id')).toThrow(/Not a test run id/)
  })
})

describe('the compose label override', () => {
  const labels = testLabels(RUN, '/p/docker')

  it('labels every service, network and volume of the resolved model', () => {
    const model = {
      name: 's13-sqlite-x',
      services: { app: { image: 'node:24' }, mailpit: { image: 'axllent/mailpit' } },
      networks: { default: { name: 's13-sqlite-x_default' } },
      volumes: { 'node-modules': { name: 's13-sqlite-x_node-modules' } },
    }
    expect(composeOverride(model, labels)).toEqual({
      services: { app: { labels }, mailpit: { labels } },
      networks: { default: { labels } },
      volumes: { 'node-modules': { labels } },
    })
  })

  it('leaves external networks and volumes alone (they belong to someone else)', () => {
    const override = composeOverride(
      {
        services: { app: {} },
        networks: { shared: { external: true }, default: {} },
        volumes: { outside: { external: true } },
      },
      labels,
    )
    expect(Object.keys(override?.['networks'] ?? {})).toEqual(['default'])
    expect(override?.['volumes']).toEqual({})
  })

  it('refuses anything that is not a compose model', () => {
    for (const model of [null, [], 'x', 1, {}, { services: [] }])
      expect(composeOverride(model, labels)).toBeUndefined()
  })

  it('composeCall reads the global options and compose files of the calls the installer and strut.js make', () => {
    expect(
      composeCall(['compose', '-p', 'x', '--env-file', '.env', '-f', 'docker/compose.yaml', 'up']),
    ).toEqual({
      globals: ['-p', 'x', '--env-file', '.env', '-f', 'docker/compose.yaml'],
      files: ['docker/compose.yaml'],
      insertAt: 7,
    })
    expect(composeCall(['compose', '--file=a.yaml', '--dry-run', '-f', 'b.yaml', 'ps'])).toEqual({
      globals: ['--file=a.yaml', '--dry-run', '-f', 'b.yaml'],
      files: ['a.yaml', 'b.yaml'],
      insertAt: 5,
    })
  })

  it('composeCall: not compose, no -f, or a dangling option → undefined', () => {
    expect(composeCall(['ps', '-a'])).toBeUndefined()
    expect(composeCall(['compose', '-p', 'x', 'up'])).toBeUndefined()
    expect(composeCall(['compose', '-f'])).toBeUndefined()
    expect(composeCall([])).toBeUndefined()
  })

  it('withOverride adds the override after the last compose file, before the subcommand', () => {
    expect(
      withOverride(
        ['compose', '-p', 'x', '-f', 'a.yaml', 'exec', '-T', 'app', 'ls', '-f'],
        '/o.json',
      ),
    ).toEqual([
      'compose',
      '-p',
      'x',
      '-f',
      'a.yaml',
      '-f',
      '/o.json',
      'exec',
      '-T',
      'app',
      'ls',
      '-f',
    ])
    expect(withOverride(['version'], '/o.json')).toEqual(['version'])
    expect(withOverride(['compose', 'up'], '/o.json')).toEqual(['compose', 'up'])
  })
})

describe('reading docker inspect', () => {
  it('parseCreated reads Docker dates with nanoseconds and offsets; anything else is NaN', () => {
    expect(parseCreated('2026-12-20T12:00:00.123456789Z')).toBe(NOW + 123)
    expect(parseCreated('2026-12-20T17:30:00+05:30')).toBe(NOW)
    expect(parseCreated('2026-12-20T12:00:00.5Z')).toBe(NOW + 500)
    for (const bad of [undefined, 3, '', 'yesterday', '2026-12-20 12:00:00 +0000 UTC'])
      expect(parseCreated(bad)).toBeNaN()
  })

  it('parseInspect reads containers and images (Config.Labels), networks (Labels) and volumes (Name, CreatedAt)', () => {
    const labels = { [TEST_LABEL]: TEST_LABEL_VALUE }
    expect(
      parseInspect(
        'container',
        JSON.stringify([
          { Id: 'c1', Created: '2026-12-20T12:00:00Z', Config: { Labels: labels } },
          { Id: '', Created: '2026-12-20T12:00:00Z' },
          'junk',
        ]),
      ),
    ).toEqual([{ kind: 'container', id: 'c1', labels, created: NOW }])
    expect(
      parseInspect(
        'network',
        JSON.stringify([
          { Id: 'n1', Created: '2026-12-20T12:00:00Z', Labels: { ...labels, n: 1 } },
        ]),
      ),
    ).toEqual([{ kind: 'network', id: 'n1', labels, created: NOW }])
    expect(
      parseInspect(
        'volume',
        JSON.stringify([{ Name: 'v1', CreatedAt: '2026-12-20T12:00:00Z', Labels: null }]),
      ),
    ).toEqual([{ kind: 'volume', id: 'v1', labels: {}, created: NOW }])
    expect(
      parseInspect('image', JSON.stringify([{ Id: 'sha256:i1', Created: 'x', Config: null }])),
    ).toEqual([{ kind: 'image', id: 'sha256:i1', labels: {}, created: Number.NaN }])
  })

  it('parseInspect never throws on what Docker might print instead of JSON', () => {
    fc.assert(fc.property(fc.string(), (text) => Array.isArray(parseInspect('container', text))))
    expect(parseInspect('volume', '{}')).toEqual([])
  })

  it('list and inspect arguments filter on the fixed test label', () => {
    for (const kind of ['container', 'network', 'volume', 'image'] as const) {
      expect(listArgs(kind)).toContain(`label=${TEST_LABEL}=${TEST_LABEL_VALUE}`)
      expect(inspectArgs(kind, ['a', 'b'])).toEqual([kind, 'inspect', 'a', 'b'])
    }
  })

  it('removal arguments: containers with their anonymous volumes, the rest by id', () => {
    expect(removalArgs(resource())).toEqual(['rm', '-f', '-v', 'abc'])
    expect(removalArgs(resource({ kind: 'network' }))).toEqual(['network', 'rm', 'abc'])
    expect(removalArgs(resource({ kind: 'volume' }))).toEqual(['volume', 'rm', '-f', 'abc'])
    expect(removalArgs(resource({ kind: 'image' }))).toEqual(['image', 'rm', '-f', 'abc'])
  })
})

describe('which resources may be removed', () => {
  it('stale only with the test label, a folder that is gone, and an age over 6 hours', () => {
    expect(isStale(resource(), NOW, gone)).toBe(true)
    // Not ours: no test label, or another value (another repository's tests).
    expect(isStale(resource({ labels: {} }), NOW, gone)).toBe(false)
    expect(
      isStale(resource({ labels: { ...resource().labels, [TEST_LABEL]: 'x' } }), NOW, gone),
    ).toBe(false)
    // Its folder still exists: a run may still be using it.
    expect(isStale(resource(), NOW, there)).toBe(false)
    // Too young, or a date we cannot read: kept.
    expect(isStale(resource({ created: NOW - STALE_AFTER_MS }), NOW, gone)).toBe(false)
    expect(isStale(resource({ created: Number.NaN }), NOW, gone)).toBe(false)
    // No folder label: kept (fail closed).
    const { [FOLDER_LABEL]: _folder, ...noFolder } = resource().labels
    expect(isStale(resource({ labels: noFolder }), NOW, gone)).toBe(false)
    expect(isStale(resource({ labels: { ...noFolder, [FOLDER_LABEL]: '' } }), NOW, gone)).toBe(
      false,
    )
  })

  it('property: nothing without the test label is ever selected, whatever its other labels', () => {
    fc.assert(
      fc.property(
        fc.dictionary(fc.string(), fc.string()),
        fc.integer({ min: 0, max: NOW }),
        (labels, created) => {
          const { [TEST_LABEL]: _drop, ...rest } = labels
          const foreign = resource({ labels: rest, created })
          return (
            staleResources([foreign], NOW, gone, 0).length === 0 &&
            runResources([foreign], RUN).length === 0
          )
        },
      ),
    )
  })

  it('the folder check gets the labelled folder', () => {
    const asked: string[] = []
    isStale(resource(), NOW, (folder) => {
      asked.push(folder)
      return false
    })
    expect(asked).toEqual(['/gone/docker'])
  })

  it('staleResources orders removal: containers, networks, volumes, images', () => {
    const picked = staleResources(
      [
        resource({ kind: 'image', id: 'i' }),
        resource({ kind: 'volume', id: 'v' }),
        resource({ kind: 'network', id: 'n' }),
        resource({ kind: 'container', id: 'c' }),
        resource({ kind: 'container', id: 'young', created: NOW }),
      ],
      NOW,
      gone,
    )
    expect(picked.map((entry) => entry.id)).toEqual(['c', 'n', 'v', 'i'])
  })

  it('runResources: only the test label AND this run, whatever the age or folder', () => {
    const mine = resource({ id: 'mine', created: NOW })
    const other = resource({ id: 'other', labels: testLabels('other-run', '/x') })
    const foreign = resource({ id: 'foreign', labels: { [RUN_LABEL]: RUN } })
    expect(runResources([foreign, other, mine], RUN).map((entry) => entry.id)).toEqual(['mine'])
    expect(runResources([mine], 'bad id')).toEqual([])
  })

  it('staleRunFolders: only run-id names with a readable start older than 6 hours', () => {
    expect(
      staleRunFolders(
        [
          { name: RUN, startedAt: OLD },
          { name: 'young-run', startedAt: NOW },
          { name: 'no-record', startedAt: Number.NaN },
          { name: 'Not A Run', startedAt: OLD },
        ],
        NOW,
      ),
    ).toEqual([RUN])
  })
})

describe('the run folder', () => {
  it('runFolder creates the folder with its start time once, and refuses a bad id', () => {
    // Removed after the file by tempFolder (run-hygiene fails the run on anything left behind).
    const root = tempFolder('cs-runs-')
    const folder = runFolder(RUN, root, 1234)
    expect(JSON.parse(readFileSync(join(folder, 'run.json'), 'utf8'))).toEqual({ startedAt: 1234 })
    runFolder(RUN, root, 9999)
    expect(JSON.parse(readFileSync(join(folder, 'run.json'), 'utf8'))).toEqual({ startedAt: 1234 })
    expect(() => runFolder('../escape', root)).toThrow(/Not a test run id/)
  })
})

describe('cleanup when the process is stopped', () => {
  const stops: (() => void)[] = []
  afterEach(() => {
    for (const stop of stops.splice(0)) stop()
  })

  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
    it(`${signal}: cleans up once, removes its handlers, and raises the signal again when nobody else listens`, () => {
      const before = process.listenerCount(signal)
      const calls: string[] = []
      const reraised: string[] = []
      stops.push(
        onInterrupt(
          () => calls.push('cleanup'),
          (raised) => reraised.push(raised),
        ),
      )
      expect(process.listenerCount(signal)).toBe(before + 1)
      process.emit(signal)
      process.emit(signal)
      expect(calls).toEqual(['cleanup'])
      expect(process.listenerCount(signal)).toBe(before)
      // Re-raised only when no other listener would handle it (Vitest's own, for example).
      expect(reraised).toEqual(before === 0 ? [signal] : [])
    })
  }

  it('another listener for the signal decides instead: no re-raise', () => {
    const other = () => {}
    process.on('SIGTERM', other)
    try {
      const reraised: string[] = []
      stops.push(
        onInterrupt(
          () => {},
          (raised) => reraised.push(raised),
        ),
      )
      process.emit('SIGTERM')
      expect(reraised).toEqual([])
    } finally {
      process.off('SIGTERM', other)
    }
  })

  it('exit and beforeExit clean up too; the returned function cleans up and unregisters', () => {
    const calls: number[] = []
    const stop = onInterrupt(() => calls.push(1))
    // Call our own listener rather than emitting the event, which Vitest's worker may also hear.
    const beforeExit = process.listeners('beforeExit').at(-1)
    beforeExit?.(0)
    expect(calls).toEqual([1])
    stop()
    expect(calls).toEqual([1])
    const exitsBefore = process.listenerCount('exit')
    const stopAgain = onInterrupt(() => calls.push(2))
    expect(process.listenerCount('exit')).toBe(exitsBefore + 1)
    stopAgain()
    expect(calls).toEqual([1, 2])
    expect(process.listenerCount('exit')).toBe(exitsBefore)
  })

  it('a failing cleanup never turns a stop into a crash', () => {
    const stop = onInterrupt(() => {
      throw new Error('docker vanished')
    })
    expect(() => stop()).not.toThrow()
  })
})
