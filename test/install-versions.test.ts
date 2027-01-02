/**
 * Regressions for acceptance I-04, I-05 and I-06 (2026-12-14, the lead's real app):
 * - I-04: a reused node_modules held framework 0.5.1, which satisfies `^0.5.0`, so npm said
 *   "up to date" and the app ran an old CLI. Class: an install that never checks what it got.
 * - I-05: after the volumes were removed, `npm run setup` trusted setup.json ("install: done"),
 *   skipped the install and failed in auth:migration. Class: a recorded result that can vanish
 *   outside setup, trusted without a look.
 * - I-06: npm had written package-lock.json from that old node_modules, so the next clean
 *   `npm ci` installed 0.5.1 again. Class: a lockfile pinning releases older than the installer
 *   needs.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import catalogue from '../src/data/catalogue.json' with { type: 'json' }
import { main } from '../src/main.ts'
import { resolveOptions } from '../src/options.ts'
import { plainReporter } from '../src/reporter.ts'
import { parseVersion, satisfiesRange } from '../src/semver-range.ts'
import type { CommandSpec, Spawner } from '../src/spawn.ts'
import { installStep, summary } from '../src/steps/install.ts'
import {
  checkedPackages,
  installStillThere,
  parseProbe,
  stalePackages,
} from '../src/steps/installed-versions.ts'
import type { StepContext } from '../src/steps/types.ts'
import { dependencies } from '../src/templates/project.ts'
import { CORE_TRAIN, MINIMUM_VERSIONS } from '../src/version.ts'
import {
  describeCall,
  FAKE_NODE,
  FAKE_NPM_CLI,
  type FakeAnswer,
  fakeEnvironment,
  fakeSpawner,
  tempFolder,
} from './helpers/fakes.ts'
import { fakePrograms, insideApp } from './helpers/programs.ts'

const FRAMEWORK_MIN = MINIMUM_VERSIONS['@strutvane/framework'] ?? ''
const AUTH_MIN = MINIMUM_VERSIONS['@strutvane/auth'] ?? ''
/**
 * A framework range that admits both the stale copy these tests install (0.5.1) and the
 * installer's minimum: the I-04/I-06 case of a range loose enough to keep an old release. Since the
 * minimum is the first release of its line (0.8.0), no older copy inside `^${FRAMEWORK_MIN}` exists.
 */
const STALE_RANGE = `^0.5.0 || ^${FRAMEWORK_MIN}`

/** A project folder with this package.json (and optionally a lockfile). */
function project(manifest: unknown, lockfile?: string): string {
  const folder = tempFolder('cs-versions-')
  writeFileSync(join(folder, 'package.json'), JSON.stringify(manifest))
  // Docker mode reads the Compose name from .env (every compose call is `-p <name>`).
  writeFileSync(join(folder, '.env'), 'COMPOSE_PROJECT_NAME=acme\n')
  if (lockfile !== undefined) writeFileSync(join(folder, 'package-lock.json'), lockfile)
  return folder
}

/** Put one package into the project's node_modules at a version (what npm would leave). */
function installAt(directory: string, name: string, version: string): void {
  const folder = join(directory, 'node_modules', ...name.split('/'))
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, 'package.json'), JSON.stringify({ name, version }))
}

/** The installed version of one package, read back. */
function versionOf(directory: string, name: string): string {
  return (
    JSON.parse(
      readFileSync(join(directory, 'node_modules', ...name.split('/'), 'package.json'), 'utf8'),
    ) as { version: string }
  ).version
}

/** A step context for the install step in `directory`. */
function context(directory: string, docker: boolean, spawn: Spawner): StepContext {
  let output = ''
  const options = resolveOptions(
    { name: 'acme', docker, database: docker ? 'mysql' : 'sqlite' },
    directory,
  )
  return {
    directory,
    options: { ...options, directory },
    spawn,
    execPath: FAKE_NODE,
    npmCli: () => FAKE_NPM_CLI,
    dockerCommand: 'docker',
    isPortFree: async () => true,
    logFile: join(directory, 'setup.log'),
    sleep: async () => {},
    reporter: plainReporter((text) => {
      output += text
    }),
    generateSecret: () => 'x'.repeat(43),
    generatePassword: () => 'Abcd-Efgh-Jkmn-Pqrs',
    typedAdminPassword: undefined,
    hostUser: undefined,
    get output() {
      return output
    },
  } as StepContext & { readonly output: string }
}

describe('the minimum versions this installer release needs', () => {
  it('cover the whole core train and are plain releases', () => {
    for (const name of CORE_TRAIN) {
      expect(MINIMUM_VERSIONS[name], name).toBeDefined()
      expect(parseVersion(MINIMUM_VERSIONS[name] ?? ''), name).toBeDefined()
    }
  })

  it('each satisfies the range written into apps (else setup could never reach it)', () => {
    const options = resolveOptions(
      { name: 'acme', design: 'vivid', stack: 'full', auth: 'email' },
      tempFolder(),
    )
    const written = dependencies(options)
    for (const [name, minimum] of Object.entries(MINIMUM_VERSIONS)) {
      const range = written[name]
      if (range === undefined) continue
      expect(satisfiesRange(minimum, range), `${name} ${minimum} vs ${range}`).toBe(true)
    }
    expect(written['@strutvane/framework']).toBeDefined()
    expect(written['@strutvane/auth']).toBeDefined()
  })

  it('are never below a version the catalogue snapshot already names for the same line', () => {
    for (const entry of catalogue.entries) {
      const minimum = MINIMUM_VERSIONS[entry.package ?? '']
      if (minimum === undefined || typeof entry.version !== 'string') continue
      if (!satisfiesRange(entry.version, `^${minimum.split('.').slice(0, 2).join('.')}`)) continue
      expect(satisfiesRange(minimum, `>=${entry.version}`), entry.package).toBe(true)
    }
  })
})

describe('reading what is installed', () => {
  it('takes the last JSON line of the probe and ignores everything else', () => {
    expect(
      parseProbe(
        'npm warn something\n{"@strutvane/framework":"0.5.1","@strutvane/auth":null,"x":3}\n',
      ),
    ).toEqual(new Map([['@strutvane/framework', '0.5.1']]))
    expect(parseProbe('')).toEqual(new Map())
    expect(parseProbe('{not json\n')).toEqual(new Map())
    expect(parseProbe('["a"]\n')).toEqual(new Map())
  })

  it('below the minimum is stale; equal, newer, odd or unknown packages are not', () => {
    const installed = new Map([
      ['@strutvane/framework', '0.5.1'],
      ['@strutvane/auth', AUTH_MIN],
      ['@strutvane/ui', '0.9.0'],
      ['@strutvane/design-crisp', '0.5.0-rc.1'],
      ['left-pad', '0.0.1'],
    ])
    expect(stalePackages(installed)).toEqual([
      { name: '@strutvane/framework', installed: '0.5.1', minimum: FRAMEWORK_MIN },
    ])
  })

  it('checks only registry ranges that admit the minimum (a local copy or an older pin is a choice)', () => {
    const folder = project({
      dependencies: {
        '@strutvane/framework': STALE_RANGE,
        '@strutvane/auth': 'file:./.strutvane/local/packages/strutvane-auth',
        '@strutvane/ui': '0.4.0',
        left: '^1.0.0',
      },
      devDependencies: { '@strutvane/design-crisp': '^0.5.0' },
    })
    expect(checkedPackages(folder)).toEqual([
      { name: '@strutvane/framework', range: STALE_RANGE },
      { name: '@strutvane/design-crisp', range: '^0.5.0' },
    ])
    expect(checkedPackages(tempFolder())).toEqual([])
    expect(checkedPackages(project('text'))).toEqual([])
  })
})

/** Fake npm on this computer: `ci` installs what the lockfile pins, a named install the newest. */
function hostNpm(directory: string, pinned: string, newest: string, newestAfter = true) {
  return fakeSpawner((spec: CommandSpec): FakeAnswer => {
    const [, command, ...rest] = spec.args
    if (command === 'ci') {
      installAt(directory, '@strutvane/framework', pinned)
      return { output: 'added 212 packages in 9s' }
    }
    if (command === 'install' && rest.some((arg) => arg.startsWith('@strutvane/'))) {
      if (newestAfter) installAt(directory, '@strutvane/framework', newest)
      return { output: 'changed 1 package in 2s' }
    }
    return undefined
  })
}

describe('a lockfile that pins releases older than the minimum is upgraded (I-06)', () => {
  it('npm ci installs the pinned 0.5.1; setup names ^minimum, which rewrites package.json and the lockfile', async () => {
    const folder = project(
      { dependencies: { '@strutvane/framework': STALE_RANGE } },
      '{"lockfileVersion":3,"packages":{"node_modules/@strutvane/framework":{"version":"0.5.1"}}}',
    )
    const npm = hostNpm(folder, '0.5.1', FRAMEWORK_MIN)
    const step = context(folder, false, npm.spawn) as StepContext & { output: string }
    const outcome = await installStep.run(step)
    expect(outcome).toEqual({
      status: 'done',
      message: 'Dependencies installed with npm (updated stale @strutvane/framework from 0.5.1)',
    })
    expect(npm.calls.map((call) => call.args.slice(1))).toEqual([
      ['ci', '--ignore-scripts', '--no-audit', '--no-fund'],
      [
        'install',
        '--ignore-scripts',
        '--no-audit',
        '--no-fund',
        `@strutvane/framework@^${FRAMEWORK_MIN}`,
      ],
    ])
    expect(versionOf(folder, '@strutvane/framework')).toBe(FRAMEWORK_MIN)
    expect(step.output).toMatch(/older than this installer needs: @strutvane\/framework 0\.5\.1/)
  })

  it('still too old after the update: fails, naming exactly what to delete (never "up to date")', async () => {
    const folder = project({ dependencies: { '@strutvane/framework': STALE_RANGE } }, '{}')
    const npm = hostNpm(folder, '0.5.1', FRAMEWORK_MIN, false)
    const outcome = await installStep.run(context(folder, false, npm.spawn))
    expect(outcome.status).toBe('failed')
    if (outcome.status !== 'failed') return
    expect(outcome.failure.message).toBe(
      `These packages are still older than this installer needs: @strutvane/framework 0.5.1 (needs ${FRAMEWORK_MIN} or newer).`,
    )
    expect(outcome.failure.hint).toMatch(/^Delete the node_modules folder, then run: npm run setup/)
  })

  it('the update itself failing is reported with npm’s own lines', async () => {
    const folder = project({ dependencies: { '@strutvane/framework': STALE_RANGE } }, '{}')
    const npm = fakeSpawner((spec) => {
      if (spec.args[1] === 'ci') installAt(folder, '@strutvane/framework', '0.5.1')
      if (spec.args.some((arg) => arg.startsWith('@strutvane/framework@')))
        return { code: 1, output: 'npm error code ETARGET' }
      return undefined
    })
    const outcome = await installStep.run(context(folder, false, npm.spawn))
    expect(outcome.status).toBe('failed')
    if (outcome.status === 'failed')
      expect(outcome.failure.details).toContain('npm error code ETARGET')
  })
})

describe('Docker mode: an old copy in the node_modules volume is moved up (I-04)', () => {
  /** The app container's node_modules: framework at `before` until a named install moves it. */
  function container(before: string, after: string) {
    let current = before
    return fakeSpawner((spec): FakeAnswer => {
      const inside = insideApp(spec)
      if (inside?.[0] === 'node' && inside[1] === '-e')
        return {
          output: `${JSON.stringify({ '@strutvane/framework': current, '@strutvane/auth': AUTH_MIN })}\n`,
        }
      if (inside?.[0] === 'npm' && inside.some((arg) => arg.startsWith('@strutvane/framework@'))) {
        current = after
        return { output: 'changed 1 package in 2s' }
      }
      if (inside?.[0] === 'npm' && inside[1] === 'install') return { output: 'up to date in 7.6s' }
      return undefined
    })
  }

  it('npm said "up to date" over framework 0.5.1: setup updates it and never prints "up to date"', async () => {
    const folder = project({
      dependencies: { '@strutvane/framework': STALE_RANGE, '@strutvane/auth': '^0.5.0' },
    })
    const docker = container('0.5.1', FRAMEWORK_MIN)
    const outcome = await installStep.run(context(folder, true, docker.spawn))
    expect(outcome.status).toBe('done')
    if (outcome.status !== 'done') return
    expect(outcome.message).not.toMatch(/up to date/)
    expect(outcome.message).toMatch(/updated stale @strutvane\/framework from 0\.5\.1/)
    const update = docker.calls.find((call) =>
      call.args.includes(`@strutvane/framework@^${FRAMEWORK_MIN}`),
    )
    expect(insideApp(update ?? { command: '', args: [], cwd: '' })?.slice(0, 2)).toEqual([
      'npm',
      'install',
    ])
  })

  it('still old: fails and names the Docker volume to delete', async () => {
    const folder = project({ dependencies: { '@strutvane/framework': STALE_RANGE } })
    writeFileSync(join(folder, '.env'), 'COMPOSE_PROJECT_NAME=acme-2\n')
    const outcome = await installStep.run(context(folder, true, container('0.5.1', '0.5.1').spawn))
    expect(outcome.status).toBe('failed')
    if (outcome.status !== 'failed') return
    expect(outcome.failure.hint).toMatch(
      /Docker volume acme-2_node-modules\. Delete it: node strut services:down, then docker volume rm acme-2_node-modules, then run: npm run setup/,
    )
  })

  it('a probe without an answer changes nothing (npm said it worked; later steps report a real gap)', async () => {
    const folder = project({ dependencies: { '@strutvane/framework': STALE_RANGE } })
    const docker = fakeSpawner((spec) =>
      insideApp(spec)?.[1] === '-e' ? { code: 1, output: 'container not running' } : undefined,
    )
    const outcome = await installStep.run(context(folder, true, docker.spawn))
    expect(outcome.status).toBe('done')
  })

  it('the summary only quotes npm when nothing had to be moved up', () => {
    expect(summary('up to date in 1s')).toBe('Dependencies installed with npm (up to date)')
    expect(
      summary('up to date in 1s', [
        { name: '@strutvane/auth', installed: '0.5.0', minimum: AUTH_MIN },
      ]),
    ).toBe('Dependencies installed with npm (updated stale @strutvane/auth from 0.5.0)')
  })
})

describe('a recorded install or migrate is checked on npm run setup, not trusted (I-05)', () => {
  it('Docker: the node_modules volume was removed → setup installs again and finishes', async () => {
    const cwd = tempFolder('cs-resume-')
    const first = fakeEnvironment({ cwd, argv: ['acme', '--yes'], spawn: fakePrograms().spawn })
    expect(await main(first.environment)).toBe(0)
    // The volume is gone: the first probe finds nothing; after npm, everything is back.
    let probes = 0
    const world = fakePrograms({
      docker: (spec) => {
        const inside = insideApp(spec)
        if (inside?.[0] === 'node' && inside[1] === '-e' && ++probes === 1)
          return { output: '{"@strutvane/framework":null}\n' }
        return undefined
      },
    })
    const resumed = fakeEnvironment({
      cwd,
      argv: ['--resume', join(cwd, 'acme')],
      spawn: world.spawn,
    })
    expect(await main(resumed.environment)).toBe(0)
    const calls = world.calls.map(describeCall)
    expect(calls).toContain('app: npm install')
    // The install ran again, after the containers were up; the rest of setup then finished.
    expect(calls.indexOf('app: npm install')).toBeGreaterThan(calls.indexOf('docker compose up'))
    expect(resumed.output()).toMatch(/The app's packages are missing from the app container/)
  })

  it('Docker: nothing removed → install and migrate are not run again', async () => {
    const cwd = tempFolder('cs-resume-')
    const first = fakeEnvironment({ cwd, argv: ['acme', '--yes'], spawn: fakePrograms().spawn })
    expect(await main(first.environment)).toBe(0)
    const world = fakePrograms()
    const resumed = fakeEnvironment({
      cwd,
      argv: ['--resume', join(cwd, 'acme')],
      spawn: world.spawn,
    })
    expect(await main(resumed.environment)).toBe(0)
    const calls = world.calls.map(describeCall)
    expect(calls).not.toContain('app: npm install')
    expect(calls).not.toContain('app: strut migrate')
    expect(calls).toContain('app: node -e (installed versions)')
    expect(calls).toContain('app: strut migrate:status')
  })

  it('the database volume was removed (no migration has run) → migrations and seeders run again', async () => {
    const cwd = tempFolder('cs-resume-')
    const first = fakeEnvironment({ cwd, argv: ['acme', '--yes'], spawn: fakePrograms().spawn })
    expect(await main(first.environment)).toBe(0)
    const world = fakePrograms({
      strut: (spec, nth) =>
        spec.args.includes('migrate:status') && nth === 1
          ? {
              output: `${JSON.stringify({ ok: true, data: { ran: [], pending: ['0001'] } }, null, 2)}\n`,
            }
          : undefined,
    })
    const resumed = fakeEnvironment({
      cwd,
      argv: ['--resume', join(cwd, 'acme')],
      spawn: world.spawn,
    })
    expect(await main(resumed.environment)).toBe(0)
    expect(world.calls.map(describeCall)).toContain('app: strut migrate')
    expect(resumed.output()).toMatch(/The database has no migrations run/)
  })

  it.each([
    [
      'without STRUT_ADMIN_PASSWORD: a one-time password, and the box never claims the typed one',
      undefined,
    ],
    ['with STRUT_ADMIN_PASSWORD: the re-created admin gets the typed password', 'Typed-Pass-1234'], // trufflehog:ignore
  ] as const)(
    'a typed admin password and an emptied database on resume, %s',
    async (_label, typedAgain) => {
      // Found in the real proof (2026-12-14): the migrate step ran again on an empty database and
      // made a one-time password, but the Ready box said "the one you typed".
      const cwd = tempFolder('cs-resume-')
      const first = fakeEnvironment({
        cwd,
        argv: ['acme', '--admin-password', 'type', '--yes'],
        env: { STRUT_ADMIN_PASSWORD: 'First-Pass-1234' }, // trufflehog:ignore
        spawn: fakePrograms().spawn,
      })
      expect(await main(first.environment)).toBe(0)
      const world = fakePrograms({
        strut: (spec, nth) =>
          spec.args.includes('migrate:status') && nth === 1
            ? { output: `${JSON.stringify({ ok: true, data: { ran: [] } }, null, 2)}\n` }
            : undefined,
      })
      const resumed = fakeEnvironment({
        cwd,
        argv: ['--resume', join(cwd, 'acme')],
        env: typedAgain === undefined ? {} : { STRUT_ADMIN_PASSWORD: typedAgain },
        spawn: world.spawn,
      })
      expect(await main(resumed.environment)).toBe(0)
      const migrate = world.calls.find(
        (call) => call.args.includes('migrate') && call.args.includes('--seed'),
      )
      expect(migrate).toBeDefined()
      if (typedAgain === undefined) {
        expect(resumed.output()).not.toMatch(/the one you typed/)
        expect(resumed.output()).toMatch(/Password\s+not printed/)
      } else {
        expect(migrate?.env?.['STRUT_SEED_ADMIN_PASSWORD']).toBe(typedAgain)
        expect(resumed.output()).toMatch(/the one you typed/)
      }
    },
  )

  it('an unreadable migration status keeps the record (never re-seeds on a guess)', async () => {
    const cwd = tempFolder('cs-resume-')
    const first = fakeEnvironment({ cwd, argv: ['acme', '--yes'], spawn: fakePrograms().spawn })
    expect(await main(first.environment)).toBe(0)
    const world = fakePrograms({
      strut: (spec) =>
        spec.args.includes('migrate:status') ? { code: 1, output: 'boom' } : undefined,
    })
    const resumed = fakeEnvironment({
      cwd,
      argv: ['--resume', join(cwd, 'acme')],
      spawn: world.spawn,
    })
    expect(await main(resumed.environment)).toBe(0)
    expect(world.calls.map(describeCall)).not.toContain('app: strut migrate')
  })

  it('without Docker: a deleted node_modules folder is installed again', async () => {
    const cwd = tempFolder('cs-resume-')
    const first = fakeEnvironment({
      cwd,
      argv: ['acme', '--db', 'sqlite', '--no-docker', '--yes'],
      spawn: fakePrograms().spawn,
    })
    expect(await main(first.environment)).toBe(0)
    rmSync(join(cwd, 'acme', 'node_modules'), { recursive: true, force: true })
    const world = fakePrograms()
    const resumed = fakeEnvironment({
      cwd,
      argv: ['--resume', join(cwd, 'acme')],
      spawn: world.spawn,
    })
    expect(await main(resumed.environment)).toBe(0)
    expect(world.calls.map(describeCall)).toContain('npm install')
    expect(resumed.output()).toMatch(/missing from node_modules \(deleted\?\)/)
  })

  it('an old copy found on resume counts as not installed', async () => {
    const folder = project({ dependencies: { '@strutvane/framework': STALE_RANGE } })
    installAt(folder, '@strutvane/framework', '0.5.1')
    const reason = await installStillThere(context(folder, false, fakeSpawner().spawn))
    expect(reason).toMatch(/older than this installer needs \(@strutvane\/framework 0\.5\.1/)
    installAt(folder, '@strutvane/framework', FRAMEWORK_MIN)
    expect(await installStillThere(context(folder, false, fakeSpawner().spawn))).toBeUndefined()
  })
})
