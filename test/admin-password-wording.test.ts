/**
 * Acceptance H-07 (0.4 run, 2026-12-06): `--admin-password generate` promised "shown once", but a
 * run with `--yes` never showed the password. The behaviour is the secure one and stays: a
 * generated password is printed only in an interactive terminal, because the output of `--yes`,
 * CI or a run without a terminal usually ends up in a kept log. These tests pin the wording to that
 * behaviour everywhere a user reads it: the `--help` line, the question, the "Ready" box and the
 * README.
 *
 * @module
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { helpText } from '../src/args.ts'
import { readyLines } from '../src/finish.ts'
import { resolveOptions } from '../src/options.ts'
import type { Prompter } from '../src/prompter.ts'
import { QUESTIONS } from '../src/question-registry.ts'
import { renderProject } from '../src/templates/project.ts'
import { scriptedPrompter, tempFolder } from './helpers/fakes.ts'

const FOLDERS: string[] = []
afterAll(() => {
  for (const path of FOLDERS) rmSync(path, { recursive: true, force: true })
})

/** An email + password app with its `.env` written, so the "Ready" box can read the admin. */
function emailApp() {
  const cwd = tempFolder('h07-')
  FOLDERS.push(cwd)
  const options = resolveOptions(
    { name: 'acme', auth: 'email', database: 'sqlite', docker: false, adminEmail: 'a@acme.test' },
    cwd,
  )
  mkdirSync(options.directory, { recursive: true })
  const env = renderProject(options).find((file) => file.path === '.env')?.content ?? ''
  writeFileSync(join(options.directory, '.env'), env)
  return options
}

/** The text after the "Password" label of the "Ready" box. */
function passwordLine(lines: readonly string[]): string {
  return lines.find((line) => line.startsWith('Password'))?.slice(13) ?? ''
}

describe('--admin-password generate says what really happens (H-07)', () => {
  it('the --help line limits "shown once" to interactive runs', () => {
    const lines = helpText('0.0.0').split('\n')
    // The usage is long, so its help sits on the next line.
    const at = lines.findIndex((text) => text.includes('--admin-password'))
    const help = `${lines[at] ?? ''} ${lines[at + 1] ?? ''}`
    expect(help).toContain('generate (shown once, interactive runs only')
    expect(help).toContain('never printed with --yes or in CI')
  })

  it('the question (asked only in a terminal) promises the password at the end', async () => {
    const question = QUESTIONS.find((candidate) => candidate.id === 'adminPasswordMode')
    const { prompter } = scriptedPrompter({ adminPasswordMode: 'generate' })
    const labels: string[] = []
    const recording: Prompter = {
      ...prompter,
      select: (spec) => {
        labels.push(...spec.options.map((option) => option.label ?? ''))
        return prompter.select(spec)
      },
    }
    await question?.ask(
      recording,
      { auth: 'email' },
      { cwd: '/code', targetProblem: () => undefined },
    )
    expect(labels).toContain('Generate one and show it once at the end')
    expect(question?.describe({ adminPasswordMode: 'generate' })).toBe('generated, shown once')
  })

  it('a non-interactive run says the password was not printed, and how to set one', () => {
    const line = passwordLine(readyLines(emailApp(), [], true, true))
    expect(line).toBe(
      'not printed (runs with --yes, in CI or without a terminal never print it). Set one with: node strut auth:user:password a@acme.test',
    )
    expect(line).not.toContain('shown once')
  })

  it('an interactive run shows the password once', () => {
    const lines = readyLines(emailApp(), [{ label: 'Password', value: 'Abcd-Efgh-Jkmn-Pqrs' }]) // trufflehog:ignore
    expect(passwordLine(lines)).toBe(
      'Abcd-Efgh-Jkmn-Pqrs   (shown once; change it at first sign-in)', // trufflehog:ignore
    )
  })

  it('an existing admin (nothing new made) keeps the neutral line', () => {
    expect(passwordLine(readyLines(emailApp(), []))).toBe(
      'not shown here. Set one with: node strut auth:user:password a@acme.test',
    )
  })

  it('the README describes the same rule', () => {
    const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8')
    expect(readme).toContain('It is shown once, at the end, and only in an interactive run')
    expect(readme).toContain('`node strut auth:user:password <email>`')
    expect(readme).not.toContain('one-time password shown once')
  })
})
