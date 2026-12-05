// Where @strutvane/auth's mail goes: password reset, email confirmation, sign-in links, team
// invitations and security notices. app/providers/auth-mail.provider.ts binds it.
//
// The rules, in order:
// 1. A real mail transport (MAIL_MAILER=smtp, or a package driver) sends every mail, in every
//    environment.
// 2. No real transport (MAIL_MAILER unset, `log` or `array`) in local development or tests: the
//    whole mail, link included, is appended to storage/logs/mail.log, so you can click it.
// 3. No real transport anywhere else (staging, production): nothing is written anywhere (the links
//    are secrets) and every mail fails with a setup error that names MAIL_MAILER. Auth reports the
//    failure to the log without the link and answers the request as usual, so a missing mail
//    server never tells a visitor whether an account exists.
//
// Change the wording here: this file is yours. No package import on purpose, so it is easy to test.
import { appendFile, mkdir } from 'node:fs/promises'
import { dirname } from 'node:path'

/** What a recovery path removed (names and counts only, never a secret). */
export interface RemovedLike {
  readonly password: boolean
  readonly passkeys: readonly string[]
  readonly twoFactor: boolean
  readonly recoveryCodes: number
  readonly personalAccessTokens: readonly string[]
  readonly sessions: number
}

/** One mail from @strutvane/auth (its `AuthMail` type fits this shape). `url` is a secret. */
export interface AuthMailLike {
  readonly kind: string
  readonly to: string
  readonly url?: string
  readonly teamName?: string
  readonly role?: string
  readonly via?: string
  readonly removed?: RemovedLike
}

/** The part of the framework's mailer this file uses (`app.make(MailManagerToken).mailer()`). */
export interface FrameworkMailerLike {
  /** `smtp`, `log`, `array` or a package driver's name. */
  readonly transportName: string
  raw(text: string, options: { readonly to: string; readonly subject: string }): Promise<unknown>
}

/** Where a mail goes; what @strutvane/auth expects under `AuthMailerToken`. */
export interface AuthMailSender {
  send(mail: AuthMailLike): Promise<void>
}

/** Thrown for every mail outside local development when no real transport is configured. */
export class AuthMailNotConfiguredError extends Error {
  constructor(environment: string) {
    super(
      `Sign-in mail cannot be sent: APP_ENV=${environment} has no mail transport. Set MAIL_MAILER=smtp ` +
        'with MAIL_HOST, MAIL_PORT, MAIL_USERNAME and MAIL_PASSWORD in .env (or use a mail package), ' +
        'then restart. Check it with `node strut mail:test you@example.com`.',
    )
    this.name = 'AuthMailNotConfiguredError'
  }
}

/** Environments where mail may be kept in a local file instead of being sent. */
const LOCAL_ENVIRONMENTS: ReadonlySet<string> = new Set(['local', 'testing'])
/** Framework transports that deliver nothing to a mailbox. */
const UNDELIVERED_TRANSPORTS: ReadonlySet<string> = new Set(['log', 'array'])

/**
 * The subject and plain text of one auth mail.
 *
 * @example
 * authMailContent({ kind: 'password-reset', to: 'ada@example.com', url }).subject // 'Reset your password'
 */
export function authMailContent(mail: AuthMailLike): { subject: string; text: string } {
  const link = mail.url ?? ''
  switch (mail.kind) {
    case 'password-reset':
      return {
        subject: 'Reset your password',
        text: `Someone asked to reset the password of this account.\n\nChoose a new one here: ${link}\n\nIf it wasn't you, ignore this mail: your password stays as it is.`,
      }
    case 'verify-email':
      return {
        subject: 'Confirm your email address',
        text: `Confirm this address to finish setting up your account: ${link}`,
      }
    case 'email-link':
      return {
        subject: 'Your sign-in link',
        text: `Sign in with this link: ${link}\n\nIt works once and expires soon. If you didn't ask for it, ignore this mail.`,
      }
    case 'team-invitation':
      return {
        subject: `You're invited to join ${mail.teamName ?? 'a team'}`,
        text: `You were invited to join ${mail.teamName ?? 'a team'} as ${mail.role ?? 'a member'}.\n\nAccept the invitation here: ${link}`,
      }
    case 'registration-attempt':
      return {
        subject: 'Someone tried to sign up with your address',
        text: 'Someone tried to create an account with this address, but you already have one. If it was you, sign in or reset your password instead. If not, you can ignore this mail.',
      }
    case 'password-changed':
      return {
        subject: 'Your password was changed',
        text: [
          mail.via === 'system'
            ? 'The password of your account was changed by an administrator.'
            : 'The password of your account was changed.',
          ...removedLines(mail.removed),
          "If you didn't expect this, contact your administrator.",
        ].join('\n\n'),
      }
    case 'credentials-removed':
      return {
        subject: 'Your account was secured',
        text: [
          'Your address was confirmed, so what had been set up on this account before was removed.',
          ...removedLines(mail.removed),
        ].join('\n\n'),
      }
    default:
      return { subject: 'A message about your account', text: link === '' ? '' : `Link: ${link}` }
  }
}

function removedLines(removed: RemovedLike | undefined): string[] {
  if (removed === undefined) return []
  const lines: string[] = []
  if (removed.sessions > 0) lines.push(`Signed out: ${removed.sessions} session(s).`)
  if (removed.personalAccessTokens.length > 0)
    lines.push(`API tokens revoked: ${removed.personalAccessTokens.join(', ')}.`)
  if (removed.passkeys.length > 0) lines.push(`Passkeys removed: ${removed.passkeys.join(', ')}.`)
  if (removed.twoFactor) lines.push('Two-factor authentication was turned off.')
  if (removed.recoveryCodes > 0) lines.push(`Recovery codes deleted: ${removed.recoveryCodes}.`)
  if (removed.password) lines.push('The previous password was cleared.')
  return lines
}

/**
 * The auth mailer for this app.
 *
 * @example
 * createAuthMailer({ environment: 'local', devLogFile: 'storage/logs/mail.log', warn: console.warn })
 */
export function createAuthMailer(options: {
  /** APP_ENV. */
  readonly environment: string
  /** The framework's default mailer, when the app has one. */
  readonly mailer?: FrameworkMailerLike | undefined
  /** Where local development keeps the mails (storage/logs/mail.log). */
  readonly devLogFile: string
  /** Logs one warning; called at most once, at boot, and never with a link. */
  readonly warn: (message: string) => void
}): AuthMailSender {
  const { environment, mailer, devLogFile } = options
  if (mailer !== undefined && !UNDELIVERED_TRANSPORTS.has(mailer.transportName)) {
    return {
      async send(mail) {
        const { subject, text } = authMailContent(mail)
        await mailer.raw(text, { to: mail.to, subject })
      },
    }
  }
  if (LOCAL_ENVIRONMENTS.has(environment)) {
    return {
      async send(mail) {
        const { subject, text } = authMailContent(mail)
        await mkdir(dirname(devLogFile), { recursive: true })
        await appendFile(
          devLogFile,
          `--- ${new Date().toISOString()} (not sent: APP_ENV=${environment}, no mail transport)\nTo: ${mail.to}\nSubject: ${subject}\n\n${text}\n\n`,
          { encoding: 'utf8', mode: 0o600 },
        )
      },
    }
  }
  options.warn(
    `Sign-in mail is off: APP_ENV=${environment} has no mail transport (MAIL_MAILER), so password resets, confirmations and invitations fail until one is set.`,
  )
  return {
    async send() {
      throw new AuthMailNotConfiguredError(environment)
    },
  }
}
