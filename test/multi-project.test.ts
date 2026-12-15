/**
 * Several Strutvane projects on one computer in Docker mode (issue #20).
 *
 * - A new project's Docker name is its folder name plus a code for the folder's path, so two
 *   projects named alike in different folders never share containers, volumes or a network.
 * - The generated compose file leaves no anonymous volume behind: every VOLUME its images declare
 *   has a named volume mounted.
 * - The vendored strut.js carries the runtime half (port checks, services:destroy, no Docker
 *   hints); the skeleton's own tests cover its behaviour.
 */
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { parseEnv } from '../src/env-file.ts'
import { readyLines } from '../src/finish.ts'
import { composeProjectName, folderCode, uniqueComposeName } from '../src/names.ts'
import { resolveOptions } from '../src/options.ts'
import { IMAGE_VOLUMES, IMAGES, renderCompose } from '../src/templates/compose.ts'
import { renderProject } from '../src/templates/project.ts'
import { tempFolder } from './helpers/fakes.ts'

const options = (extra: Parameters<typeof resolveOptions>[0] = {}, cwd = '/code') =>
  resolveOptions({ name: 'shop', adminEmail: 'a@shop.test', docker: true, ...extra }, cwd)

const envOf = (files: { path: string; content: string }[], path = '.env') =>
  parseEnv(files.find((file) => file.path === path)?.content ?? '')

/** Docker's rule for a Compose project name. */
const COMPOSE_NAME = /^[a-z0-9][a-z0-9_-]*$/

describe('a new project gets a Docker name of its own', () => {
  it('folder name plus the first 6 hex digits of the SHA-256 of the absolute path', () => {
    const folder = resolve('/work/a/shop')
    const expected = createHash('sha256').update(folder).digest('hex').slice(0, 6)
    expect(folderCode(folder, 'linux')).toBe(expected)
    expect(uniqueComposeName('shop', folder, 'linux')).toBe(`shop-${expected}`)
  })

  it('two folders named alike get different names; the same folder always the same one', () => {
    const a = uniqueComposeName('shop', resolve('/work/a/shop'))
    const b = uniqueComposeName('shop', resolve('/work/b/shop'))
    expect(a).not.toBe(b)
    expect(uniqueComposeName('shop', resolve('/work/a/shop'))).toBe(a)
    for (const name of [a, b]) expect(name).toMatch(COMPOSE_NAME)
  })

  it('Windows paths ignore case, so C:\\Work\\shop and c:\\work\\shop are one folder', () => {
    expect(uniqueComposeName('shop', 'C:\\Work\\Shop', 'win32')).toBe(
      uniqueComposeName('shop', 'c:\\work\\shop', 'win32'),
    )
  })

  it('a name with characters Docker refuses is cleaned first', () => {
    expect(uniqueComposeName('Acme.Portal', resolve('/x/acme.portal'))).toMatch(
      /^acme-portal-[0-9a-f]{6}$/,
    )
  })

  it('.env holds the unique name, .env.example the plain one (setup writes .env per computer)', () => {
    const a = options({}, resolve('/work/a'))
    const b = options({}, resolve('/work/b'))
    const envA = envOf(renderProject(a)).get('COMPOSE_PROJECT_NAME')
    const envB = envOf(renderProject(b)).get('COMPOSE_PROJECT_NAME')
    expect(envA).toBe(uniqueComposeName('shop', a.directory))
    expect(envB).toBe(uniqueComposeName('shop', b.directory))
    expect(envA).not.toBe(envB)
    expect(envOf(renderProject(a), '.env.example').get('COMPOSE_PROJECT_NAME')).toBe(
      composeProjectName('shop'),
    )
  })

  it('a restored .env (fresh clone, deleted .env) gets the same name back, so its data is found', () => {
    const first = envOf(renderProject(options({}, resolve('/work/a'))))
    const again = envOf(renderProject(options({}, resolve('/work/a'))))
    expect(again.get('COMPOSE_PROJECT_NAME')).toBe(first.get('COMPOSE_PROJECT_NAME'))
  })

  it('without Docker there is no Docker name at all', () => {
    expect(envOf(renderProject(options({ docker: false }))).get('COMPOSE_PROJECT_NAME')).toBe(
      undefined,
    )
  })
})

/** Each service of a rendered compose file: its image and the named volumes it mounts. */
function services(compose: string): { name: string; image: string; mounts: string[] }[] {
  const body = compose.slice(compose.indexOf('services:\n'), compose.indexOf('\nvolumes:\n'))
  return body
    .split(/\n(?= {2}[a-z][a-z0-9-]*:\n)/)
    .slice(1)
    .map((block) => ({
      name: /^ {2}([a-z][a-z0-9-]*):/.exec(block)?.[1] ?? '',
      image: /\n {4}image: (\S+)/.exec(block)?.[1] ?? '',
      mounts: [...block.matchAll(/\n {6}- ([a-z][a-z0-9-]*):(\/[^\s:]*)/g)].map(
        (match) => `${match[1]}:${match[2]}`,
      ),
    }))
}

describe('no anonymous volumes from the generated compose file', () => {
  const combinations = ['mysql', 'postgres', 'sqlite'].flatMap((database) =>
    [[], ['redis'], ['search']].map((features) => ({
      ...options({ database: database as 'mysql', features }),
      featureOptions: { 'search.engine': 'meilisearch' },
    })),
  )

  it('every VOLUME a pinned image declares has a named volume mounted, declared at the top level', () => {
    const images = Object.entries(IMAGES) as [keyof typeof IMAGES, string][]
    for (const picked of combinations) {
      const compose = renderCompose(picked)
      const declared = compose.slice(compose.indexOf('\nvolumes:\n'))
      for (const service of services(compose)) {
        const key = images.find(([, image]) => image === service.image)?.[0]
        expect(key, `${service.name}: ${service.image} is not a pinned image`).toBeDefined()
        for (const path of IMAGE_VOLUMES[key ?? 'node']) {
          const mount = service.mounts.find((entry) => entry.endsWith(`:${path}`))
          expect(mount, `${service.name} needs a named volume at ${path}`).toBeDefined()
          expect(declared).toContain(`\n  ${mount?.split(':')[0]}:\n`)
        }
      }
    }
  })

  it('the list covers every pinned image, so a new image cannot slip through unchecked', () => {
    expect(Object.keys(IMAGE_VOLUMES).sort()).toEqual(Object.keys(IMAGES).sort())
  })
})

describe('the vendored strut.js carries the multi-project runtime (strutvane-skeleton)', () => {
  const strut = readFileSync(
    join(import.meta.dirname, '..', 'skeleton', 'template', 'strut.js'),
    'utf8',
  )

  it('services:destroy, the port checks and the Docker-name guard are there', () => {
    expect(strut).toContain("command === 'services:destroy'")
    expect(strut).toContain('async function ensureServices()')
    expect(strut).toContain('function ownProject(')
  })

  it('docker never prints its hints, and strut.js suggests the same name this installer writes', () => {
    expect(strut).toContain("DOCKER_CLI_HINTS: 'false'")
    // The same rule as folderCode: sha256 of the path (lower-cased on Windows), 6 hex digits.
    expect(strut).toContain("createHash('sha256').update(path).digest('hex').slice(0, 6)")
    expect(strut).toContain("process.platform === 'win32' ? resolve(folder).toLowerCase()")
  })
})

describe('the Ready box says how the log viewer and the inspector open in Docker', () => {
  const folders: string[] = []
  afterAll(() => {
    for (const folder of folders) rmSync(folder, { recursive: true, force: true })
  })

  /** A created app with its .env on disk (the box reads APP_URL from it). */
  function created(extra: Parameters<typeof resolveOptions>[0]) {
    const cwd = tempFolder('multi-ready-')
    folders.push(cwd)
    const picked = resolveOptions({ name: 'shop', adminEmail: 'a@shop.test', ...extra }, cwd)
    mkdirSync(picked.directory, { recursive: true })
    const env = renderProject(picked).find((file) => file.path === '.env')?.content ?? ''
    writeFileSync(
      join(picked.directory, '.env'),
      env.replace(/^APP_URL=.*$/m, 'APP_URL=http://localhost:3004'),
    )
    return picked
  }

  it('Docker + log viewer: the token key and where to sign in; Docker + inspector: the gate', () => {
    const lines = readyLines(created({ docker: true, features: ['log-viewer', 'inspector'] }), [])
    const viewer = lines.find((line) => line.startsWith('Log viewer'))
    expect(viewer).toContain('http://localhost:3004/_strutvane/logs')
    expect(viewer).toContain('LOG_VIEWER_TOKEN')
    expect(viewer).toContain('16+')
    const inspector = lines.find((line) => line.startsWith('Inspector'))
    expect(inspector).toContain('INSPECTOR_ENABLED=true')
    expect(inspector).toContain('permissionGate()')
    expect(inspector).toContain('app/providers/app.provider.ts')
    expect(inspector).toContain('inspector.view')
  })

  it('only the add-ons picked get a line', () => {
    const lines = readyLines(created({ docker: true, features: ['log-viewer'] }), [])
    expect(lines.some((line) => line.startsWith('Log viewer'))).toBe(true)
    expect(lines.some((line) => line.startsWith('Inspector'))).toBe(false)
  })

  it('without Docker both open on localhost in local development: no extra line', () => {
    const lines = readyLines(
      created({ docker: false, database: 'sqlite', features: ['log-viewer', 'inspector'] }),
      [],
    )
    expect(lines.some((line) => /^(Log viewer|Inspector)/.test(line))).toBe(false)
  })
})
