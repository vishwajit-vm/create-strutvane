/**
 * The packages the installer writes satisfy the peer ranges of the core-train releases a new app
 * installs, checked against the npm registry (acceptance 2026-12-29 A-01, issue #39).
 *
 * What broke: framework 0.5.9 raised its `mysql2` peer to `>=3.27.0` for an advisory while
 * `DRIVERS` pinned `mysql2 3.24.6`; `^0.5.7` resolves to 0.5.9, so `npm install` of every new MySQL
 * app (the default database) failed with ERESOLVE. Nothing here saw it: the end-to-end suites
 * install local stand-ins for the Strutvane packages (`STRUT_LOCAL_PACKAGES`), whose peers are not
 * the published ones, and the offline tests only compare our own constants.
 *
 * So this suite asks npm (`npm view`, npm's own semver): for each core-train range, the newest
 * release it resolves to (what `npm install` picks), and for each of its peers the installer also
 * writes (`DRIVERS`, `VITEST`), both the lowest version our spec allows and the newest one npm
 * would install today must satisfy the peer range. It needs the registry and fails, never skips,
 * without it: a silent skip is how the gap stayed open.
 */
import { spawn } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import { resolveNpmCli } from '../src/npm-cli.ts'
import { CORE_RANGES, DRIVERS, VITEST } from '../src/version.ts'

/** One `npm view … --json` row: a version and, when asked for, its peers. */
interface ViewRow {
  readonly version: string
  readonly peerDependencies?: Readonly<Record<string, string>>
}

/** Run `npm view <spec> <fields> --json`; rows oldest first, `[]` when nothing matches. */
function npmView(spec: string, fields: readonly string[]): Promise<ViewRow[]> {
  const npm = resolveNpmCli(process.env, process.execPath)
  return new Promise((resolveRows, reject) => {
    const child = spawn(process.execPath, [npm, 'view', spec, ...fields, '--json'], {
      windowsHide: true,
      env: { ...process.env, npm_config_update_notifier: 'false', npm_config_fund: 'false' },
    })
    let out = ''
    let err = ''
    child.stdout.on('data', (chunk: Buffer) => {
      out += chunk.toString('utf8')
    })
    child.stderr.on('data', (chunk: Buffer) => {
      err += chunk.toString('utf8')
    })
    child.once('error', reject)
    child.once('close', (code) => {
      if (code !== 0) {
        reject(
          new Error(
            `npm view ${spec} failed (exit ${code}); this suite needs the registry.\n${err}`,
          ),
        )
        return
      }
      const text = out.trim()
      if (text === '') {
        resolveRows([])
        return
      }
      // One match prints an object (or a bare string for one field); several print an array.
      const parsed: unknown = JSON.parse(text)
      const list: unknown[] = Array.isArray(parsed) ? parsed : [parsed]
      resolveRows(
        list.map((entry) => (typeof entry === 'string' ? { version: entry } : (entry as ViewRow))),
      )
    })
  })
}

/** The lowest version an exact (`1.2.3`) or caret (`^1.2.3`) spec allows. */
function floorOf(spec: string): string | undefined {
  return /^\^?(\d+\.\d+\.\d+)$/.exec(spec)?.[1]
}

/** What the installer writes besides the core train, by package name. */
const WRITTEN: ReadonlyMap<string, string> = new Map([
  [DRIVERS.mysql.name, DRIVERS.mysql.range],
  [DRIVERS.postgres.name, DRIVERS.postgres.range],
  [VITEST.name, VITEST.version],
])

describe('written packages against the published core-train peers (npm registry)', () => {
  it('every written spec is exact or caret, so its lowest version is well defined', () => {
    for (const [name, spec] of WRITTEN) expect(floorOf(spec), `${name} "${spec}"`).toBeDefined()
  })

  it('satisfies every peer of the newest release each core-train range installs', async () => {
    const problems: string[] = []
    await Promise.all(
      Object.entries(CORE_RANGES).map(async ([name, range]) => {
        const newest = (await npmView(`${name}@${range}`, ['version', 'peerDependencies'])).at(-1)
        if (newest === undefined) {
          problems.push(`${name}@${range} matches no release on npm`)
          return
        }
        const peers = Object.entries(newest.peerDependencies ?? {}).filter(([peer]) =>
          WRITTEN.has(peer),
        )
        await Promise.all(
          peers.map(async ([peer, peerRange]) => {
            const ours = WRITTEN.get(peer) ?? ''
            const [allowed, installed] = await Promise.all([
              npmView(`${peer}@${peerRange}`, ['version']),
              npmView(`${peer}@${ours}`, ['version']),
            ])
            const versions = new Set(allowed.map((row) => row.version))
            for (const [what, version] of [
              ['lowest allowed', floorOf(ours)],
              ['installed today', installed.at(-1)?.version],
            ] as const)
              if (version === undefined || !versions.has(version))
                problems.push(
                  `${name}@${newest.version} needs ${peer} "${peerRange}", but the installer writes "${ours}" (${what}: ${version ?? 'none'}). Raise it in src/version.ts and in the skeleton (then re-vendor).`,
                )
          }),
        )
      }),
    )
    expect(problems).toEqual([])
  }, 120_000)
})
