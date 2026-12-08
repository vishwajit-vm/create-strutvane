/**
 * A picked catalogue add-on is only added as a dependency by setup; its own installer (config,
 * `.env` keys, migrations, provider) runs with `node strut add <package>`. The "Ready" box must
 * say so, one line per add-on, or a picked add-on is installed but silently unused (0.4.1 review).
 *
 * @module
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { readyLines } from '../src/finish.ts'
import { resolveOptions } from '../src/options.ts'
import { renderProject } from '../src/templates/project.ts'
import { tempFolder } from './helpers/fakes.ts'

const FOLDERS: string[] = []
afterAll(() => {
  for (const path of FOLDERS) rmSync(path, { recursive: true, force: true })
})

/** An app with its `.env` written (the "Ready" box reads it), with the given add-ons picked. */
function app(features: readonly string[]) {
  const cwd = tempFolder('ready-addons-')
  FOLDERS.push(cwd)
  const options = resolveOptions(
    {
      name: 'acme',
      auth: 'email',
      database: 'sqlite',
      docker: false,
      adminEmail: 'a@acme.test',
      features,
    },
    cwd,
  )
  mkdirSync(options.directory, { recursive: true })
  const env = renderProject(options).find((file) => file.path === '.env')?.content ?? ''
  writeFileSync(join(options.directory, '.env'), env)
  return options
}

const finishLines = (lines: readonly string[]) => lines.filter((line) => line.startsWith('Finish:'))

describe('the Ready box names the step that installs each picked add-on', () => {
  it('lists node strut add for a picked add-on', () => {
    const lines = finishLines(readyLines(app(['health']), []))
    expect(lines).toEqual([
      'Finish:      node strut add @strutvane/health   (its config, .env and migrations)',
    ])
  })

  it('lists one line per add-on, sorted', () => {
    const lines = finishLines(readyLines(app(['redis', 'health']), []))
    expect(lines.map((line) => line.split(' ').find((word) => word.startsWith('@')))).toEqual([
      '@strutvane/health',
      '@strutvane/redis',
    ])
  })

  it('never lists the core train, which setup wires itself', () => {
    expect(finishLines(readyLines(app([]), []))).toEqual([])
  })
})
