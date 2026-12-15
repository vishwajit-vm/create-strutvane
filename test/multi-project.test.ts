/**
 * Several Strutvane projects on one computer in Docker mode (issue #20).
 *
 * - A new project's Docker name is its folder name plus a random code, written once into .env, so
 *   two projects named alike never share containers, volumes or a network (not even a new one
 *   made at a moved project's old path).
 * - The generated compose file leaves no anonymous volume behind: every VOLUME its images declare
 *   has a named volume mounted.
 * - The vendored strut.js carries the runtime half (port checks, services:destroy, no Docker
 *   hints); the skeleton's own tests cover its behaviour.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { parseEnv } from '../src/env-file.ts'
import { readyLines } from '../src/finish.ts'
import {
  COMPOSE_NAME_PATTERN,
  composeProjectName,
  hasOwnCode,
  newComposeName,
} from '../src/names.ts'
import { resolveOptions } from '../src/options.ts'
import { IMAGE_VOLUMES, IMAGES, renderCompose } from '../src/templates/compose.ts'
import { renderProject } from '../src/templates/project.ts'
import { tempFolder } from './helpers/fakes.ts'

const options = (extra: Parameters<typeof resolveOptions>[0] = {}, cwd = '/code') =>
  resolveOptions({ name: 'shop', adminEmail: 'a@shop.test', docker: true, ...extra }, cwd)

const envOf = (files: { path: string; content: string }[], path = '.env') =>
  parseEnv(files.find((file) => file.path === path)?.content ?? '')

describe('a new project gets a Docker name of its own', () => {
  it('the folder name plus six random hex digits, different every time', () => {
    const names = new Set(Array.from({ length: 20 }, () => newComposeName('shop')))
    expect(names.size).toBe(20)
    for (const name of names) {
      expect(name).toMatch(/^shop-[0-9a-f]{6}$/)
      expect(hasOwnCode(name)).toBe(true)
    }
    expect(newComposeName('shop', 'c0ffee')).toBe('shop-c0ffee')
  })

  it('never from the path: a new project at a moved project’s old path gets another name', () => {
    const first = envOf(renderProject(options({}, resolve('/work/a')))).get('COMPOSE_PROJECT_NAME')
    const again = envOf(renderProject(options({}, resolve('/work/a')))).get('COMPOSE_PROJECT_NAME')
    expect(first).not.toBe(again)
  })

  it('only lowercase letters, digits and "-", never "_" or a leading "-"', () => {
    for (const name of ['Acme.Portal', 'my_app', '-dash', '__x__', '___', 'ÄÖÜ', '9lives']) {
      expect(composeProjectName(name), name).toMatch(COMPOSE_NAME_PATTERN)
      expect(newComposeName(name), name).toMatch(COMPOSE_NAME_PATTERN)
    }
    expect(composeProjectName('Acme.Portal')).toBe('acme-portal')
    expect(composeProjectName('my_app')).toBe('my-app')
    expect(hasOwnCode('shop')).toBe(false)
  })

  it('.env holds the unique name, .env.example the plain one (setup writes .env per computer)', () => {
    const files = renderProject(options({}, resolve('/work/a')))
    expect(envOf(files).get('COMPOSE_PROJECT_NAME')).toMatch(/^shop-[0-9a-f]{6}$/)
    expect(envOf(files, '.env.example').get('COMPOSE_PROJECT_NAME')).toBe(
      composeProjectName('shop'),
    )
  })

  it('the session cookie carries the same code, so projects on localhost never share a session', () => {
    const files = renderProject(options({}, resolve('/work/a')))
    const code = /-([0-9a-f]{6})$/.exec(envOf(files).get('COMPOSE_PROJECT_NAME') ?? '')?.[1]
    expect(code).toBeDefined()
    expect(envOf(files).get('SESSION_COOKIE')).toBe(`shop_${code}_session`)
    expect(envOf(files, '.env.example').get('SESSION_COOKIE')).toBe('shop_session')
    const plain = renderProject(options({ docker: false }, resolve('/work/b')))
    expect(envOf(plain).get('SESSION_COOKIE')).toMatch(/^shop_[0-9a-f]{6}_session$/)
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

  it('docker never prints its hints; names are checked, random and treated as shared when plain', () => {
    expect(strut).toContain("DOCKER_CLI_HINTS: 'false'")
    // The same rule as COMPOSE_NAME_PATTERN and newComposeName here.
    expect(strut).toContain(`const COMPOSE_NAME = ${COMPOSE_NAME_PATTERN.toString()}`)
    expect(strut).toContain("randomBytes(3).toString('hex')")
    expect(strut).toContain("command === 'services:rename'")
    expect(strut).toContain('function confirmSharedName(')
    // Nothing derived from the folder's path any more.
    expect(strut).not.toContain('createHash')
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
