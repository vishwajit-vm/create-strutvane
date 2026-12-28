/**
 * Regression for acceptance I-04 (class: a new project silently adopting Docker data that an
 * earlier project with the same Compose name left behind). The lead's run on 2026-12-14: an old
 * `my-app_node-modules` volume gave the new app framework 0.5.1 ("up to date"), and an old
 * `my-app_db-data` kept passwords the new `.env` no longer had.
 *
 * Docker is faked by a tiny in-memory engine that answers `ps`, `volume ls`, `network ls` and the
 * removals exactly as the real filters do (label filter: whole value; name filter: substring).
 */
import { existsSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { parseEnv } from '../src/env-file.ts'
import { type InstallerEnvironment, main } from '../src/main.ts'
import { newComposeName } from '../src/names.ts'
import { resolveOptions } from '../src/options.ts'
import { CANCEL } from '../src/prompter.ts'
import type { CommandSpec } from '../src/spawn.ts'
import {
  describeLeftovers,
  findLeftovers,
  freeProjectName,
  hasLeftovers,
  LEFTOVER_CHECK_FILE,
  MAX_NAME_ATTEMPTS,
  removalCommands,
  sameFolder,
} from '../src/steps/docker-leftovers.ts'
import { COMPOSE_VOLUME_KEYS, renderCompose } from '../src/templates/compose.ts'
import {
  describeCall,
  type FakeAnswer,
  fakeEnvironment,
  RECOMMENDED_ANSWERS,
  scriptedPrompter,
  tempFolder,
} from './helpers/fakes.ts'
import { fakePrograms } from './helpers/programs.ts'

// A new project's Docker name has a random code (issue #20). Pinned here, so a test can leave
// data under exactly the name the next project gets: a reused name is what this check is for.
vi.mock('../src/names.ts', async (load) => {
  const actual = await load<typeof import('../src/names.ts')>()
  return { ...actual, newComposeName: (name: string) => actual.newComposeName(name, 'c0ffee') }
})

/** One Docker object: its kind, name and `com.docker.compose.project` label (if any). */
interface DockerObject {
  readonly kind: 'container' | 'volume' | 'network'
  readonly name: string
  readonly project?: string
  /** Containers: Docker's state (default "exited"). */
  readonly state?: string
  /** Containers: the folder Compose ran in (`com.docker.compose.project.working_dir`). */
  readonly folder?: string
}

/** A fake engine: answers the leftover queries and removals; everything else falls through. */
function fakeEngine(initial: readonly DockerObject[], failing: readonly string[] = []) {
  const objects = [...initial]
  const answer = (spec: CommandSpec): FakeAnswer => {
    const [first, second, ...rest] = spec.args
    const filter = spec.args[spec.args.indexOf('--filter') + 1] ?? ''
    const list = (kind: DockerObject['kind']) => {
      const matches = objects.filter((object) => {
        if (object.kind !== kind) return false
        if (filter.startsWith('label=com.docker.compose.project='))
          return object.project === filter.slice('label=com.docker.compose.project='.length)
        if (filter.startsWith('name=')) return object.name.includes(filter.slice(5))
        return true
      })
      if (kind === 'container')
        return {
          output: matches
            .map(
              (object) =>
                `${JSON.stringify([object.name, object.state ?? 'exited', object.folder ?? ''])}\n`,
            )
            .join(''),
        }
      return { output: matches.map((object) => `${object.name}\n`).join('') }
    }
    const remove = (kind: DockerObject['kind'], names: readonly string[]) => {
      if (failing.includes(kind)) return { code: 1, output: `Error: ${kind} is in use` }
      // Like Docker: a running container is not removed without -f.
      if (objects.some((object) => names.includes(object.name) && object.state === 'running'))
        return { code: 1, output: 'Error: cannot remove a running container' }
      for (const name of names) {
        const index = objects.findIndex((object) => object.kind === kind && object.name === name)
        if (index !== -1) objects.splice(index, 1)
      }
      return { output: names.join('\n') }
    }
    if (first === 'ps') return list('container')
    if (first === 'volume' && second === 'ls') return list('volume')
    if (first === 'network' && second === 'ls') return list('network')
    if (first === 'rm') return remove('container', [second ?? '', ...rest])
    if (first === 'volume' && second === 'rm') return remove('volume', rest)
    if (first === 'network' && second === 'rm') return remove('network', rest)
    return undefined
  }
  return { objects, answer }
}

/** The leftovers of the lead's run: an earlier `acme` with its containers already gone. */
const ACME_LEFTOVERS: readonly DockerObject[] = leftoversOf('acme')

/** The same leftovers under another Docker name. */
function leftoversOf(name: string): DockerObject[] {
  return [
    { kind: 'volume', name: `${name}_node-modules`, project: name },
    { kind: 'volume', name: `${name}_db-data`, project: name },
  ]
}

/** The Docker name a new `acme` gets here (the random code is pinned above). */
function nameIn(_cwd: string): string {
  return newComposeName('acme')
}

/** A `run` for the pure functions, backed by an engine. */
function runner(engine: ReturnType<typeof fakeEngine>) {
  return async (args: readonly string[]) => {
    const result = engine.answer({ command: 'docker', args, cwd: '.' })
    return { code: result?.code ?? 0, output: result?.output ?? '' }
  }
}

/** Create `acme` (Docker + MySQL) against the engine; returns everything a test needs. */
async function create(
  engine: ReturnType<typeof fakeEngine>,
  argv: readonly string[] = ['--yes'],
  extra: Partial<InstallerEnvironment> = {},
  cwd = tempFolder('cs-leftovers-'),
) {
  const world = fakePrograms({ docker: (spec) => engine.answer(spec) })
  const run = fakeEnvironment({ cwd, argv: ['acme', ...argv], spawn: world.spawn, ...extra })
  const code = await main(run.environment)
  const directory = join(cwd, 'acme')
  return {
    code,
    cwd,
    directory,
    world,
    output: run.output,
    env: (file = '.env') => parseEnv(readFileSync(join(directory, file), 'utf8')),
    marker: () => existsSync(join(directory, ...LEFTOVER_CHECK_FILE)),
    projectOfUp: () => {
      const up = world.calls.find((call) => call.args.includes('up'))
      return up?.args[up.args.indexOf('-p') + 1]
    },
    removals: () =>
      world.calls.filter(
        (call) =>
          call.args[0] === 'rm' ||
          ((call.args[0] === 'volume' || call.args[0] === 'network') && call.args[1] === 'rm'),
      ),
  }
}

describe('finding leftovers: exact names only', () => {
  it('lists labelled objects and exactly-named unlabelled volumes, never a prefix match', async () => {
    const engine = fakeEngine([
      { kind: 'volume', name: 'my_db-data', project: 'my' },
      { kind: 'volume', name: 'my_node-modules' }, // labels lost: still mounted by compose up
      { kind: 'volume', name: 'my_app_node-modules', project: 'my_app' }, // another project
      { kind: 'volume', name: 'my_backup' }, // not a volume our compose files declare
      { kind: 'container', name: 'my-db-1', project: 'my' },
      { kind: 'network', name: 'my_default', project: 'my' },
      { kind: 'container', name: 'my_app-app-1', project: 'my_app' },
    ])
    const found = await findLeftovers(runner(engine), 'my')
    expect(found).toEqual({
      containers: ['my-db-1'],
      volumes: ['my_db-data', 'my_node-modules'],
      networks: ['my_default'],
      running: [],
      folders: [],
    })
    expect(describeLeftovers(found ?? { containers: [], volumes: [], networks: [] })).toEqual([
      'volumes: my_db-data, my_node-modules',
      'containers: my-db-1',
      'networks: my_default',
    ])
  })

  it('an empty network alone is no leftover (it holds no data; compose reuses it)', () => {
    expect(hasLeftovers({ containers: [], volumes: [], networks: ['acme_default'] })).toBe(false)
    expect(hasLeftovers({ containers: ['acme-db-1'], volumes: [], networks: [] })).toBe(true)
    expect(hasLeftovers({ containers: [], volumes: ['acme_db-data'], networks: [] })).toBe(true)
  })

  it('Docker not answering is "unknown", never "nothing there"', async () => {
    const found = await findLeftovers(async () => ({ code: 1, output: 'Cannot connect' }), 'acme')
    expect(found).toBeUndefined()
  })

  it('removes containers before volumes (a used volume cannot be removed), networks last', () => {
    expect(
      removalCommands({
        containers: ['acme-db-1'],
        volumes: ['acme_db-data'],
        networks: ['acme_default'],
      }),
    ).toEqual([
      ['rm', 'acme-db-1'],
      ['volume', 'rm', 'acme_db-data'],
      ['network', 'rm', 'acme_default'],
    ])
    expect(removalCommands({ containers: [], volumes: [], networks: [] })).toEqual([])
  })

  it('says which containers run and which other folders they were made in', async () => {
    const here = tempFolder('cs-leftovers-')
    const engine = fakeEngine([
      {
        kind: 'container',
        name: 'acme-app-1',
        project: 'acme',
        state: 'running',
        folder: join(here, 'other', 'docker'),
      },
      {
        kind: 'container',
        name: 'acme-db-1',
        project: 'acme',
        folder: join(here, 'acme', 'docker'),
      },
    ])
    const found = await findLeftovers(runner(engine), 'acme', join(here, 'acme'))
    expect(found?.running).toEqual(['acme-app-1'])
    expect(found?.folders).toEqual([join(here, 'other')])
  })

  it('"made in" folders (from Docker labels) print as plain text, one line each', () => {
    const lines = describeLeftovers({
      containers: ['acme-db-1'],
      volumes: [],
      networks: [],
      folders: ['/srv/a\u001b[2J\u202eb\nc'],
    })
    expect(lines).toContain('made in: /srv/ab c')
  })

  it('folders: exact when both exist; without case only on Windows and macOS when one does not', () => {
    const here = tempFolder('cs-same-')
    expect(sameFolder(here, `${here}/`)).toBe(true)
    expect(sameFolder(join(here, 'Gone'), join(here, 'gone'), 'win32')).toBe(true)
    expect(sameFolder(join(here, 'Gone'), join(here, 'gone'), 'darwin')).toBe(true)
    expect(sameFolder(join(here, 'Gone'), join(here, 'gone'), 'linux')).toBe(false)
  })

  it('a docker listing it cannot read is "unknown", never "nothing there"', async () => {
    const found = await findLeftovers(
      async (args) => ({ code: 0, output: args[0] === 'ps' ? 'acme-db-1\texited\n' : '' }),
      'acme',
    )
    expect(found).toBeUndefined()
  })

  it('every volume a generated compose file declares is one the check looks for', () => {
    const options = resolveOptions(
      { name: 'acme', docker: true, database: 'mysql', features: ['search'] },
      tempFolder(),
    )
    const declared = renderCompose(options)
      .split('\nvolumes:\n')[1]
      ?.split('\n')
      .map((line) => line.trim().replace(/:$/, ''))
      .filter((line) => line !== '')
    expect(declared?.length).toBeGreaterThan(0)
    for (const key of declared ?? []) expect(COMPOSE_VOLUME_KEYS).toContain(key)
  })
})

describe('a free numbered name', () => {
  it('skips names that are taken too', async () => {
    const engine = fakeEngine([
      ...ACME_LEFTOVERS,
      { kind: 'volume', name: 'acme-2_db-data', project: 'acme-2' },
    ])
    expect(await freeProjectName(runner(engine), 'acme')).toBe('acme-3')
  })

  it('gives up after the last attempt, or when Docker stops answering', async () => {
    const all = Array.from({ length: MAX_NAME_ATTEMPTS }, (_, index) => ({
      kind: 'volume' as const,
      name: `acme-${index + 1}_db-data`,
      project: `acme-${index + 1}`,
    }))
    expect(await freeProjectName(runner(fakeEngine(all)), 'acme')).toBeUndefined()
    expect(await freeProjectName(async () => ({ code: 1, output: '' }), 'acme')).toBeUndefined()
  })
})

describe('a new project never adopts an earlier project’s Docker data (I-04)', () => {
  it('--yes: deletes nothing, takes <name>-2 everywhere, says what was found and how to remove it', async () => {
    const cwd = tempFolder('cs-leftovers-')
    const N = nameIn(cwd)
    const engine = fakeEngine(leftoversOf(N))
    const result = await create(engine, ['--yes'], {}, cwd)
    expect(result.code).toBe(0)
    expect(result.removals()).toEqual([]) // never deletes without a person saying so
    expect(engine.objects).toHaveLength(2)
    expect(result.env().get('COMPOSE_PROJECT_NAME')).toBe(`${N}-2`)
    // The committed template keeps the plain name; only this computer's .env moves.
    expect(result.env('.env.example').get('COMPOSE_PROJECT_NAME')).toBe('acme')
    expect(result.projectOfUp()).toBe(`${N}-2`)
    // Every compose call after the check uses the new name (install, migrate, ports).
    const composeCalls = result.world.calls.filter(
      (call) => call.args[0] === 'compose' && call.args[1] === '-p',
    )
    expect(composeCalls.length).toBeGreaterThan(3)
    for (const call of composeCalls) expect(call.args[2]).toBe(`${N}-2`)
    const output = result.output()
    expect(output).toContain(
      `Docker data named ${N} was found (volumes: ${N}_db-data, ${N}_node-modules); it may belong to a project that was moved.`,
    )
    expect(output).toContain(`uses the Docker name ${N}-2 instead (COMPOSE_PROJECT_NAME in .env)`)
    expect(output).toContain(`docker volume rm ${N}_db-data ${N}_node-modules`)
    expect(result.marker()).toBe(false) // claimed: never checked again
  })

  it('npm run setup on the project afterwards does not check again and keeps <name>-2', async () => {
    const cwd = tempFolder('cs-leftovers-')
    const N = nameIn(cwd)
    const engine = fakeEngine(leftoversOf(N))
    const first = await create(engine, ['--yes'], {}, cwd)
    expect(first.code).toBe(0)
    const world = fakePrograms({ docker: (spec) => engine.answer(spec) })
    const again = fakeEnvironment({
      cwd: first.cwd,
      argv: ['--resume', first.directory],
      spawn: world.spawn,
    })
    expect(await main(again.environment)).toBe(0)
    const names = world.calls.map(describeCall)
    expect(names).not.toContain('docker ps')
    expect(names).not.toContain('docker volume')
    const up = world.calls.find((call) => call.args.includes('up'))
    expect(up?.args[2]).toBe(`${N}-2`)
  })

  it('its own volumes never count as leftovers: a failed first start is retried under the same name', async () => {
    // compose up fails once AFTER the name was claimed (the volumes it made are this project's).
    const engine = fakeEngine([])
    let ups = 0
    const cwd = tempFolder('cs-leftovers-')
    const N = nameIn(cwd)
    const world = fakePrograms({
      docker: (spec) => {
        if (spec.args.includes('up')) {
          ups += 1
          engine.objects.push({ kind: 'volume', name: `${N}_db-data`, project: N })
          if (ups === 1) return { code: 1, output: 'container acme-db-1 is unhealthy' }
        }
        return engine.answer(spec)
      },
    })
    const first = fakeEnvironment({ cwd, argv: ['acme', '--yes'], spawn: world.spawn })
    expect(await main(first.environment)).toBe(2)
    const resumed = fakeEnvironment({
      cwd,
      argv: ['--resume', join(cwd, 'acme')],
      spawn: world.spawn,
    })
    expect(await main(resumed.environment)).toBe(0)
    const env = parseEnv(readFileSync(join(cwd, 'acme', '.env'), 'utf8'))
    expect(env.get('COMPOSE_PROJECT_NAME')).toBe(N)
    expect(resumed.output()).not.toMatch(/Docker data named/)
  })

  it('nothing left under the name: no question, no change, the folder’s own name', async () => {
    const cwd = tempFolder('cs-leftovers-')
    const N = nameIn(cwd)
    const engine = fakeEngine([{ kind: 'volume', name: 'other_db-data', project: 'other' }])
    const result = await create(engine, ['--yes'], {}, cwd)
    expect(result.code).toBe(0)
    expect(result.env().get('COMPOSE_PROJECT_NAME')).toBe(N)
    expect(result.projectOfUp()).toBe(N)
    expect(result.output()).not.toMatch(/Docker data named/)
    expect(result.marker()).toBe(false)
    // strut.js reads this: the name was generated for exactly this folder.
    expect(
      JSON.parse(
        readFileSync(join(result.directory, '.strutvane', 'local', 'docker-name.json'), 'utf8'),
      ),
    ).toEqual({ name: N, folder: realpathSync.native(result.directory), generated: true })
  })

  it('interactive "Remove it" (never the default) shows exactly what goes first, then removes only that', async () => {
    const cwd = tempFolder('cs-leftovers-')
    const N = nameIn(cwd)
    const engine = fakeEngine([
      ...leftoversOf(N),
      // A stopped container made in this very folder: a deleted project's, nobody else's.
      { kind: 'container', name: `${N}-db-1`, project: N, folder: join(cwd, 'acme', 'docker') },
      { kind: 'network', name: `${N}_default`, project: N },
      { kind: 'volume', name: 'other_db-data', project: 'other' },
    ])
    const scripted = scriptedPrompter({
      ...RECOMMENDED_ANSWERS,
      review: 'create',
      leftovers: 'remove',
      dev: false,
    })
    const result = await create(
      engine,
      ['--git'],
      {
        interactiveTerminal: true,
        prompter: scripted.prompter,
      },
      cwd,
    )
    expect(result.code).toBe(0)
    expect(scripted.initials['leftovers']).toBe('rename')
    const note = scripted.notes.find((entry) => entry.title.includes('Docker data named'))
    expect(note?.lines.join('\n')).toContain('may belong to a project that was moved')
    expect(note?.lines.join('\n')).toContain(`volumes: ${N}_db-data, ${N}_node-modules`)
    expect(note?.lines.join('\n')).toContain(`docker volume rm ${N}_db-data ${N}_node-modules`)
    expect(note?.lines.join('\n')).toContain(`docker rm ${N}-db-1`)
    expect(result.removals().map((call) => call.args)).toEqual([
      ['rm', `${N}-db-1`],
      ['volume', 'rm', `${N}_db-data`, `${N}_node-modules`],
      ['network', 'rm', `${N}_default`],
    ])
    expect(engine.objects).toEqual([{ kind: 'volume', name: 'other_db-data', project: 'other' }])
    expect(result.env().get('COMPOSE_PROJECT_NAME')).toBe(N)
    expect(result.projectOfUp()).toBe(N)
    expect(result.output()).toMatch(/Removed the leftover Docker data of the earlier project/)
  })

  it.each([
    ['a running container', { state: 'running' }],
    ['a container made in another folder', { folder: 'OTHER' }],
  ] as const)(
    '%s: another project’s, never removed; "Remove it" is not even offered, and that folder is named',
    async (_label, container) => {
      const cwd = tempFolder('cs-leftovers-')
      const N = nameIn(cwd)
      const other = join(cwd, 'moved', 'acme')
      const engine = fakeEngine([
        ...leftoversOf(N),
        {
          kind: 'container',
          name: `${N}-db-1`,
          project: N,
          ...('state' in container ? container : {}),
          folder: 'folder' in container ? join(other, 'docker') : join(cwd, 'acme', 'docker'),
        },
      ])
      // Interactive: only Rename (the default) and Stop; Stop deletes nothing.
      const scripted = scriptedPrompter({
        ...RECOMMENDED_ANSWERS,
        review: 'create',
        leftovers: 'stop',
        dev: false,
      })
      const stopped = await create(
        engine,
        ['--git'],
        { interactiveTerminal: true, prompter: scripted.prompter },
        cwd,
      )
      expect(stopped.code).toBe(2)
      expect(stopped.removals()).toEqual([])
      const question = scripted.prompts.find((prompt) => prompt.id === 'leftovers')
      expect(question?.message).toBe(
        `Another project uses the Docker name ${N}. Use a different name for this project, or stop?`,
      )
      expect(scripted.initials['leftovers']).toBe('rename')
      const note = scripted.notes.find((entry) => entry.title.includes('Docker data named'))
      expect(note?.lines.join('\n')).toContain(`Another project uses the Docker name ${N}`)
      if ('folder' in container) expect(note?.lines.join('\n')).toContain(`made in ${other}`)
      // --yes: renamed, nothing removed, said whose it is.
      const yes = await create(engine, ['--yes'], {}, tempFolder('cs-leftovers-'))
      expect(yes.code).toBe(0)
      expect(yes.removals()).toEqual([])
      expect(yes.env().get('COMPOSE_PROJECT_NAME')).toBe(`${N}-2`)
      expect(yes.output()).toContain(`Docker data named ${N} belongs to another project`)
      expect(engine.objects).toHaveLength(3)
    },
  )

  it('interactive "Use a different project name" keeps the data and takes the next free name', async () => {
    const cwd = tempFolder('cs-leftovers-')
    const N = nameIn(cwd)
    const engine = fakeEngine(leftoversOf(N))
    const result = await create(
      engine,
      ['--git'],
      {
        interactiveTerminal: true,
        prompter: scriptedPrompter({
          ...RECOMMENDED_ANSWERS,
          review: 'create',
          leftovers: 'rename',
          dev: false,
        }).prompter,
      },
      cwd,
    )
    expect(result.code).toBe(0)
    expect(result.removals()).toEqual([])
    expect(result.env().get('COMPOSE_PROJECT_NAME')).toBe(`${N}-2`)
    expect(result.projectOfUp()).toBe(`${N}-2`)
  })

  it.each([
    ['Stop', 'stop'],
    ['Esc / Ctrl+C', CANCEL],
  ] as const)(
    'interactive %s: nothing deleted, nothing started, setup unfinished (exit 2)',
    async (_label, choice) => {
      const cwd = tempFolder('cs-leftovers-')
      const N = nameIn(cwd)
      const engine = fakeEngine(leftoversOf(N))
      const result = await create(
        engine,
        ['--git'],
        {
          interactiveTerminal: true,
          prompter: scriptedPrompter({
            ...RECOMMENDED_ANSWERS,
            review: 'create',
            leftovers: choice,
            dev: false,
          }).prompter,
        },
        cwd,
      )
      expect(result.code).toBe(2)
      expect(result.removals()).toEqual([])
      expect(result.projectOfUp()).toBeUndefined()
      expect(result.output()).toContain(`Stopped: Docker already holds data named ${N}`)
      expect(result.output()).toContain(`docker volume rm ${N}_db-data ${N}_node-modules`)
      expect(result.marker()).toBe(true) // the next npm run setup asks again
    },
  )

  it('a removal Docker refuses fails the step (fail closed) and keeps the question for Retry', async () => {
    const cwd = tempFolder('cs-leftovers-')
    const N = nameIn(cwd)
    const engine = fakeEngine(leftoversOf(N), ['volume'])
    const result = await create(
      engine,
      ['--git'],
      {
        interactiveTerminal: true,
        prompter: scriptedPrompter({
          ...RECOMMENDED_ANSWERS,
          review: 'create',
          leftovers: 'remove',
          'recover:database': 'stop',
          dev: false,
        }).prompter,
      },
      cwd,
    )
    expect(result.code).toBe(2)
    expect(result.output()).toMatch(/The leftover Docker data could not be removed/)
    expect(result.projectOfUp()).toBeUndefined()
    expect(result.marker()).toBe(true)
  })

  it('Docker that will not list its objects stops the step instead of guessing', async () => {
    const result = await create(fakeEngine([]), ['--yes'], {}).catch((error: unknown) => {
      throw error
    })
    expect(result.code).toBe(0) // baseline: an answering engine passes
    const cwd = tempFolder('cs-leftovers-')
    const world = fakePrograms({
      docker: (spec) =>
        spec.args[0] === 'volume' ? { code: 1, output: 'permission denied' } : undefined,
    })
    const run = fakeEnvironment({ cwd, argv: ['acme', '--yes'], spawn: world.spawn })
    expect(await main(run.environment)).toBe(2)
    expect(run.output()).toMatch(/Docker did not list its containers and volumes/)
    expect(world.calls.some((call) => call.args.includes('up'))).toBe(false)
  })

  it('a restored .env (fresh clone, or deleted) claims its name again: new secrets cannot open old data', async () => {
    const cwd = tempFolder('cs-leftovers-')
    const N = nameIn(cwd)
    const engine = fakeEngine([])
    const first = await create(engine, ['--yes'], {}, cwd)
    expect(first.code).toBe(0)
    // The project's own volumes exist now; .env is lost (a fresh clone has none either).
    engine.objects.push(...leftoversOf(N))
    rmSync(join(first.directory, '.env'))
    const world = fakePrograms({ docker: (spec) => engine.answer(spec) })
    const again = fakeEnvironment({
      cwd: first.cwd,
      argv: ['--resume', first.directory],
      spawn: world.spawn,
    })
    expect(await main(again.environment)).toBe(0)
    expect(again.output()).toMatch(/Restored local files: .*\.env/)
    expect(
      parseEnv(readFileSync(join(first.directory, '.env'), 'utf8')).get('COMPOSE_PROJECT_NAME'),
    ).toBe(`${N}-2`)
  })

  it('without Docker there is no check and no marker', async () => {
    const result = await create(fakeEngine(ACME_LEFTOVERS), [
      '--db',
      'sqlite',
      '--no-docker',
      '--yes',
    ])
    expect(result.code).toBe(0)
    expect(result.marker()).toBe(false)
    expect(result.world.calls.map(describeCall)).not.toContain('docker volume')
  })
})

describe('an invalid Docker name stops setup with the fix that keeps the data', () => {
  it('points at services:rename, never at hand-editing', async () => {
    const cwd = tempFolder('cs-leftovers-')
    const first = await create(fakeEngine([]), ['--yes'], {}, cwd)
    expect(first.code).toBe(0)
    const env = readFileSync(join(first.directory, '.env'), 'utf8')
    writeFileSync(
      join(first.directory, '.env'),
      env.replace(/^COMPOSE_PROJECT_NAME=.*$/m, 'COMPOSE_PROJECT_NAME=old_name'),
    )
    const world = fakePrograms({ docker: (spec) => fakeEngine([]).answer(spec) })
    const again = fakeEnvironment({
      cwd,
      argv: ['--resume', first.directory, '--yes'],
      spawn: world.spawn,
    })
    await main(again.environment)
    expect(again.output()).toContain('COMPOSE_PROJECT_NAME in .env is "old_name"')
    expect(again.output()).toContain('node strut services:rename --yes')
  })
})
