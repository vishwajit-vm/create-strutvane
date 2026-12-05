// Binds where @strutvane/auth sends its mail (AuthMailerToken): app/mail/auth-mailer.ts, on top
// of the framework's mailer (config from MAIL_MAILER, MAIL_HOST, ... in .env). Without a binding
// auth would drop every reset, confirmation and invitation mail. Listed before auth in
// bootstrap/providers.ts.

import { join } from 'node:path'
import { AuthMailerToken } from '@strutvane/auth'
import { type Application, MailManagerToken, ServiceProvider } from '@strutvane/framework'
import { LoggerToken } from '@strutvane/framework/core'
import { createAuthMailer } from '../mail/auth-mailer.ts'

export class AuthMailServiceProvider extends ServiceProvider {
  override register(app: Application): void {
    // Resolved when auth boots, after the framework has read the environment and the mail config.
    app.container.singleton(AuthMailerToken, () =>
      createAuthMailer({
        environment: app.environment,
        mailer: app.container.has(MailManagerToken)
          ? app.make(MailManagerToken).mailer()
          : undefined,
        devLogFile: join(app.basePath, 'storage', 'logs', 'mail.log'),
        warn: (message) => app.make(LoggerToken).warn(message),
      }),
    )
  }
}
