/**
 * The generated `strut.js` in Docker mode: on the host it forwards every command into the app
 * container (Sail-style); inside the container it runs the command itself. A fake `docker`
 * (a small .cjs file run by node; see STRUT_CONTAINER_CLI in strut.js) records what would have run.
 */
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { resolveOptions } from '../src/options.ts'
import { writeNameRecord } from '../src/steps/docker-leftovers.ts'
import { renderProject } from '../src/templates/project.ts'
import { VERSION } from '../src/version.ts'
import { writeProjectFiles } from '../src/write-files.ts'
import { tempFolder } from './helpers/fakes.ts'

/**
 * A fake docker: logs its arguments; `docker ps` lists the services in FAKE_RUNNING as this
 * project's running containers (in this folder's docker/, publishing nothing); `compose config`
 * answers app + mailpit without published ports; `exec` exits with FAKE_EXIT. The port checks,
 * the Docker-name guard and services:destroy are the skeleton's tests (strutvane-skeleton
 * test/strut-multi-project.test.ts); this file checks the forwarding.
 */
const FAKE_DOCKER = `
const { appendFileSync } = require('node:fs')
const { join } = require('node:path')
const args = process.argv.slice(2)
appendFileSync(process.env.FAKE_LOG, JSON.stringify(args) + '\\n')
const running = (process.env.FAKE_RUNNING ?? '').split('\\n').filter(Boolean)
if (args[0] === 'ps') {
  const folder = join(process.cwd(), 'docker')
  // Each field as JSON, like docker ps --format "{{json .Field}}\t...".
  process.stdout.write(running.map((s) => ['fwd-' + s + '-1', s, 'running', folder, ''].map((field) => JSON.stringify(field)).join('\\t') + '\\n').join(''))
}
if (args[0] === 'compose' && args.includes('config')) process.stdout.write(JSON.stringify({ services: { app: {}, mailpit: {} } }))
if (args.includes('exec')) process.exitCode = Number(process.env.FAKE_EXIT ?? 0)
`

/** The `docker compose ... <sub-command>` call that holds `word` (the -p / -f prefix is 7 words). */
function composeCall(calls: string[][], word: string): string[] | undefined {
  return calls.find((call) => call[0] === 'compose' && call.slice(7).includes(word))
}

let directory = ''
let fakeDocker = ''
let log = ''

beforeAll(async () => {
  const root = tempFolder('s13-fwd-')
  const options = resolveOptions({ name: 'fwd-app', docker: true, database: 'sqlite' }, root)
  directory = options.directory
  await writeProjectFiles(directory, renderProject(options))
  // What setup writes when it claims the Docker name (strut.js reads it before deleting).
  const name = /^COMPOSE_PROJECT_NAME=(.*)$/m.exec(readFileSync(join(directory, '.env'), 'utf8'))
  writeNameRecord(directory, name?.[1] ?? '')
  fakeDocker = join(root, 'fake-docker.cjs')
  writeFileSync(fakeDocker, FAKE_DOCKER)
  log = join(root, 'docker.log')
})

/**
 * Do two paths name the same folder? strut.js passes its own folder (import.meta.dirname), and Node
 * loads the main module from its real path: on macOS the temp folder /var/folders/... is a symlink
 * to /private/var/folders/..., so a plain string comparison failed there (macOS CI). Same folder,
 * so both sides are compared as real paths.
 */
function sameFolder(received: string | undefined, expected: string): boolean {
  return received !== undefined && realpathSync(received) === realpathSync(expected)
}

/** Run `node strut.js <args>` in the project with the fake docker. */
function strut(args: string[], env: Record<string, string> = {}, cwd = directory) {
  writeFileSync(log, '')
  // Windows environment names ignore case: drop any inherited spelling of an overridden name.
  const overridden = new Set(Object.keys(env).map((key) => key.toLowerCase()))
  const inherited = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !overridden.has(key.toLowerCase())),
  )
  const result = spawnSync(process.execPath, ['strut.js', ...args], {
    cwd,
    encoding: 'utf8',
    env: {
      ...inherited,
      STRUT_CONTAINER_CLI: fakeDocker,
      FAKE_LOG: log,
      FAKE_RUNNING: 'app\nmailpit\n',
      ...env,
    },
  })
  const calls = readFileSync(log, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as string[])
  return { code: result.status ?? -1, output: `${result.stdout}${result.stderr}`, calls }
}

describe('strut.js in Docker mode', () => {
  it('forwards a command into the running app container, scoped to this project', () => {
    // The fake is a .cjs file; strut.js runs .js/.mjs/.cjs test doubles with node.
    const result = strut(['migrate', '--seed', 'title:string(120)'])
    expect(result.code, result.output).toBe(0)
    // The project's own Docker name (folder name plus a random code, issue #20), from .env.
    const name = /^COMPOSE_PROJECT_NAME=(.*)$/m.exec(
      readFileSync(join(directory, '.env'), 'utf8'),
    )?.[1]
    expect(name).toMatch(/^fwd-app-[0-9a-f]{6}$/)
    const [ps] = result.calls
    expect(ps?.slice(0, 2)).toEqual(['ps', '-a'])
    expect(ps).toContain(`label=com.docker.compose.project=${name}`)
    const exec = composeCall(result.calls, 'exec')
    expect(exec?.slice(0, 3)).toEqual(['compose', '-p', name])
    // Not a terminal here, so -T; arguments arrive untouched (no shell anywhere).
    expect(exec?.slice(-8)).toEqual([
      'exec',
      '-T',
      'app',
      'node',
      'strut',
      'migrate',
      '--seed',
      'title:string(120)',
    ])
  })

  it('says how to start the containers when the app container is not running', () => {
    // `dev` starts what is missing itself (services:up's checks); other commands say how.
    const result = strut(['migrate'], { FAKE_RUNNING: 'mailpit\n' })
    expect(result.code).toBe(1)
    expect(result.output).toContain(
      'The app container is not running. Start it with: node strut services:up',
    )
    expect(composeCall(result.calls, 'exec')).toBeUndefined() // only the ps check, no exec
  })

  it('runs services:up / services:down on the host', () => {
    // The app container is down: services:up starts it (running ones are left alone).
    const up = strut(['services:up'], { FAKE_RUNNING: 'mailpit\n' })
    expect(up.code, up.output).toBe(0)
    expect(composeCall(up.calls, 'up')?.slice(-5)).toEqual([
      'up',
      '-d',
      '--wait',
      '--wait-timeout',
      '180',
    ])
    // Everything runs already: nothing is started or recreated.
    expect(composeCall(strut(['services:up']).calls, 'up')).toBeUndefined()
    expect(composeCall(strut(['services:down']).calls, 'down')?.slice(-1)).toEqual(['down'])
  })

  it('services:down --volumes deletes data: refused without a terminal unless --force (#6)', () => {
    const refused = strut(['services:down', '--volumes'])
    expect(refused.code).toBe(1)
    expect(refused.calls).toHaveLength(0)
    expect(refused.output).toContain('Add --force to confirm')
    // Never `down -v` (it would also delete volumes the compose file shares): the containers go,
    // then only this project's own volumes (the skeleton's tests cover which).
    expect(
      composeCall(strut(['services:down', '--volumes', '--force']).calls, 'down')?.slice(7),
    ).toEqual(['down'])
  })

  it('services:logs and db:shell talk to the containers (db:shell reads the login inside)', () => {
    expect(composeCall(strut(['services:logs', 'db']).calls, 'logs')?.slice(-3)).toEqual([
      'logs',
      '--follow',
      'db',
    ])
    // This project is SQLite: there is no database container to open a shell in.
    const sqlite = strut(['db:shell'])
    expect(sqlite.code).toBe(1)
    expect(sqlite.output).toContain('SQLite')
  })

  it('"node strut" alone and "help" both mean list (#13)', () => {
    expect(composeCall(strut([]).calls, 'exec')?.slice(-3)).toEqual(['node', 'strut', 'list'])
    expect(composeCall(strut(['help']).calls, 'exec')?.slice(-3)).toEqual(['node', 'strut', 'list'])
  })

  it('never forwards inside the container (STRUTVANE_IN_CONTAINER=1)', () => {
    const result = strut(['help'], { STRUTVANE_IN_CONTAINER: '1' })
    expect(result.calls).toHaveLength(0)
    // In this test there is no node_modules: proof that it tried to run here, not in a container.
    expect(result.output).toContain('Dependencies are not installed yet. Run: npm run setup')
  })

  it('setup runs on the host: a fresh clone resumes with the recorded installer version (#9)', () => {
    // No .strutvane/local/setup.json: the create-strutvane that made the project runs from npm.
    // It is fetched with `npm pack` and run as a tarball, because `npm exec` age-checks a registry
    // name without the .npmrc exemptions (acceptance B-23; the skeleton's strut-setup tests cover
    // the details). The fake npm makes the tarball on `pack` and records each call.
    const fakeNpm = join(directory, '..', 'fake-npm', 'npm-cli.js')
    const log = `${fakeNpm}.calls`
    mkdirSync(join(directory, '..', 'fake-npm'), { recursive: true })
    writeFileSync(log, '')
    writeFileSync(
      fakeNpm,
      `const fs = require('node:fs'), path = require('node:path')
const args = process.argv.slice(2)
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(args) + '\\n')
if (args[0] === 'pack') {
  const to = args[args.indexOf('--pack-destination') + 1]
  fs.writeFileSync(path.join(to, args[1].replace('@', '-') + '.tgz'), 'tarball')
}`,
    )
    const result = strut(['setup'], { npm_execpath: fakeNpm })
    expect(result.calls).toHaveLength(0)
    expect(result.code, result.output).toBe(0)
    const [pack, exec] = readFileSync(log, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as string[])
    expect(pack?.slice(0, 2)).toEqual(['pack', `create-strutvane@${VERSION}`])
    expect(exec?.slice(0, 2)).toEqual(['exec', '--yes'])
    expect(exec?.[2]).toMatch(
      new RegExp(`^--package=.+create-strutvane-${VERSION.replaceAll('.', '\\.')}\\.tgz$`),
    )
    expect(exec?.slice(3, -1)).toEqual(['--', 'create-strutvane', '--resume'])
    expect(sameFolder(exec?.at(-1), directory)).toBe(true)
  })

  it('setup uses the installer that made this copy while it still exists', () => {
    const script = join(directory, '..', 'fake-installer.cjs')
    writeFileSync(
      script,
      `require('node:fs').writeFileSync(${JSON.stringify(`${script}.args`)}, JSON.stringify(process.argv.slice(2)))`,
    )
    const state = join(directory, '.strutvane', 'local', 'setup.json')
    mkdirSync(join(directory, '.strutvane', 'local'), { recursive: true })
    writeFileSync(state, JSON.stringify({ resumeWith: [process.execPath, script, '--resume'] }))
    try {
      expect(strut(['setup']).code).toBe(0)
      const args = JSON.parse(readFileSync(`${script}.args`, 'utf8')) as string[]
      expect(args).toHaveLength(2)
      expect(args[0]).toBe('--resume')
      expect(sameFolder(args[1], directory)).toBe(true)
    } finally {
      rmSync(state)
    }
  })

  // The macOS case on every OS: the project is reached through a symlinked folder (macOS:
  // /var -> /private/var; here a junction or symlink made by the test).
  it('setup through a symlinked folder resumes that same project folder', () => {
    const script = join(directory, '..', 'fake-installer-link.cjs')
    writeFileSync(
      script,
      `require('node:fs').writeFileSync(${JSON.stringify(`${script}.args`)}, JSON.stringify(process.argv.slice(2)))`,
    )
    const linked = join(directory, '..', 'linked-app')
    symlinkSync(directory, linked, 'junction') // 'junction' needs no admin rights on Windows; ignored elsewhere
    const state = join(directory, '.strutvane', 'local', 'setup.json')
    mkdirSync(join(directory, '.strutvane', 'local'), { recursive: true })
    writeFileSync(state, JSON.stringify({ resumeWith: [process.execPath, script, '--resume'] }))
    try {
      expect(strut(['setup'], {}, linked).code).toBe(0)
      const args = JSON.parse(readFileSync(`${script}.args`, 'utf8')) as string[]
      expect(args[0]).toBe('--resume')
      expect(sameFolder(args[1], linked)).toBe(true)
      expect(sameFolder(args[1], directory)).toBe(true)
    } finally {
      rmSync(state)
      rmSync(linked, { recursive: false, force: true })
    }
  })

  it('refuses services:* without Docker, with a reason', () => {
    // A per-computer override (decision #110) switches this copy to host mode.
    const envJson = join(directory, '.strutvane', 'local', 'env.json')
    mkdirSync(join(directory, '.strutvane', 'local'), { recursive: true })
    writeFileSync(envJson, JSON.stringify({ mode: 'host' }))
    try {
      const result = strut(['services:up'])
      expect(result.code).toBe(1)
      expect(result.output).toContain('This project runs without Docker')
    } finally {
      rmSync(envJson)
    }
  })
})

/** Arguments a shell would interpret. They must arrive untouched: there is no shell anywhere. */
const TRICKY = [
  'a&b',
  '$(touch pwned)',
  '; rm -rf /',
  '"quoted"',
  "it's",
  '%PATH%',
  '^caret',
  '|pipe',
  '`tick`',
]

describe('Sail-style pass-throughs: node strut npm|npx|node|shell', () => {
  it('npm run dev is node strut dev, and it is forwarded into the app container', () => {
    const manifest = JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8')) as {
      scripts: Record<string, string>
    }
    expect(manifest.scripts['dev']).toBe('node strut dev')
    expect(composeCall(strut(['dev']).calls, 'exec')?.slice(-5)).toEqual(
      ['exec', '-T', 'app', 'node', 'strut', 'dev'].slice(-5),
    )
  })

  it('Docker mode: npm, npx and node run inside the app container with their arguments verbatim', () => {
    expect(composeCall(strut(['npm', 'install', 'left-pad']).calls, 'exec')?.slice(-5)).toEqual([
      '-T',
      'app',
      'npm',
      'install',
      'left-pad',
    ])
    expect(composeCall(strut(['npx', 'vitest', 'run']).calls, 'exec')?.slice(-5)).toEqual([
      '-T',
      'app',
      'npx',
      'vitest',
      'run',
    ])
    const tricky = strut(['node', '-e', 'x', ...TRICKY])
    expect(composeCall(tricky.calls, 'exec')?.slice(-(TRICKY.length + 4))).toEqual([
      'app',
      'node',
      '-e',
      'x',
      ...TRICKY,
    ])
  })

  it('Docker mode: shell opens bash, or sh when the image has no bash (a fixed script, no user input)', () => {
    const exec = composeCall(strut(['shell', 'ignored; rm -rf /']).calls, 'exec') ?? []
    expect(exec.slice(-4)).toEqual([
      'app',
      'sh',
      '-c',
      'if command -v bash >/dev/null 2>&1; then exec bash; else exec sh; fi',
    ])
    expect(exec.join(' ')).not.toContain('ignored')
  })

  it('Docker mode: the exit code comes back', () => {
    expect(strut(['npm', 'test'], { FAKE_EXIT: '7' }).code).toBe(7)
    expect(strut(['migrate'], { FAKE_EXIT: '3' }).code).toBe(3)
  })

  it('host mode: npm, npx and node run here (never in Docker), arguments verbatim, exit code passed through', () => {
    // A per-computer override (decision #110) switches this copy to host mode.
    const envJson = join(directory, '.strutvane', 'local', 'env.json')
    mkdirSync(join(directory, '.strutvane', 'local'), { recursive: true })
    writeFileSync(envJson, JSON.stringify({ mode: 'host' }))
    try {
      const echo = strut([
        'node',
        '-e',
        'process.stdout.write(JSON.stringify(process.argv.slice(1)))',
        ...TRICKY,
      ])
      expect(echo.calls).toHaveLength(0)
      expect(echo.code).toBe(0)
      expect(JSON.parse(echo.output) as string[]).toEqual(TRICKY)
      expect(strut(['node', '-e', 'process.exit(7)']).code).toBe(7)
      const npm = strut(['npm', '--version'])
      expect(npm.code, npm.output).toBe(0)
      expect(npm.output.trim()).toMatch(/^\d+\.\d+\.\d+/)
      expect(npm.calls).toHaveLength(0)
    } finally {
      rmSync(envJson)
    }
  })

  it('inside the container the pass-throughs run right there (no forwarding loop)', () => {
    const result = strut(['node', '-e', 'process.stdout.write("inside")'], {
      STRUTVANE_IN_CONTAINER: '1',
    })
    expect(result.calls).toHaveLength(0)
    expect(result.output).toBe('inside')
  })
})
