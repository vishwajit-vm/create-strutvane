/**
 * Files around the app rather than in it: the CI workflow, editor settings, the deploy recipe,
 * and the two opt-in container setups.
 *
 * Docker files, two different rules:
 * - the local Sail-style stack (`docker/compose.yaml`, compose.ts) is git-ignored (ADR-0006);
 * - a production `Dockerfile` + `.dockerignore` (deploy target "Docker image") and a
 *   `.devcontainer/` (question 36) are committed, but ONLY when the developer picks them
 *   (ADR-0021). They never contain or copy a secret: settings arrive as environment variables
 *   at runtime, and `.dockerignore` keeps every `.env*` file out of the build context.
 *
 * @module
 */
import type { ProjectOptions } from '../options.ts'
import type { GeneratedFile } from './app-files.ts'

/** The Node major the containers pin (the generated app's engines field says >=24.3). */
export const CONTAINER_NODE_MAJOR = 24

/**
 * Every workflow/deploy file these options ask for.
 *
 * @example
 * workflowFiles(options).map((f) => f.path) // ['.github/workflows/ci.yml', '.vscode/settings.json', ...]
 */
export function workflowFiles(options: ProjectOptions): GeneratedFile[] {
  const files: GeneratedFile[] = []
  if (options.ci) files.push({ path: '.github/workflows/ci.yml', content: ciWorkflow(options) })
  if (options.editor) files.push(...editorFiles(options))
  if (options.devContainer) files.push(...devContainerFiles(options))
  if (options.deploy !== 'later')
    files.push({ path: 'deploy/README.md', content: deployRecipe(options) })
  if (options.deploy === 'docker') {
    files.push(
      { path: 'Dockerfile', content: dockerfile(options) },
      { path: '.dockerignore', content: DOCKERIGNORE },
    )
  }
  return files
}

/** GitHub Actions: install exactly the locked versions, then run the tests. Read-only token. */
function ciWorkflow(options: ProjectOptions): string {
  const test = options.testing === 'none' ? '' : '\n      - run: npm test'
  return `# Runs on every push and pull request. Action versions pinned to a major tag (unverified for
# your date: check for newer majors). The token is read-only.
name: CI
on: [push, pull_request]
permissions:
  contents: read
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: ${CONTAINER_NODE_MAJOR}
          cache: npm
      # Same as the first install: the lockfile's versions, no install scripts.
      - run: npm ci --ignore-scripts${test}
`
}

/** VS Code: Biome formats on save; the recommended extensions match the chosen tools. */
function editorFiles(options: ProjectOptions): GeneratedFile[] {
  const extensions = [
    'biomejs.biome',
    ...(options.testing === 'vitest-playwright' ? ['ms-playwright.playwright'] : []),
  ]
  const settings = {
    'editor.formatOnSave': true,
    'editor.defaultFormatter': 'biomejs.biome',
    'editor.codeActionsOnSave': { 'source.organizeImports.biome': 'explicit' },
    'typescript.tsdk': 'node_modules/typescript/lib',
  }
  return [
    { path: '.vscode/settings.json', content: `${JSON.stringify(settings, null, 2)}\n` },
    {
      path: '.vscode/extensions.json',
      content: `${JSON.stringify({ recommendations: extensions }, null, 2)}\n`,
    },
  ]
}

/**
 * Dev container for Codespaces / VS Code Dev Containers (ADR-0021, opt-in, committed). Only the
 * app container: settings come from the git-ignored `.env` at runtime (optional, so a fresh
 * Codespace still opens), never from these files.
 */
function devContainerFiles(options: ProjectOptions): GeneratedFile[] {
  const devcontainer = {
    name: options.name,
    dockerComposeFile: 'compose.yaml',
    service: 'app',
    workspaceFolder: '/workspace',
    forwardPorts: [3000],
    // No install scripts, exactly like the installer (security review F-12).
    postCreateCommand: 'npm ci --ignore-scripts',
    remoteUser: 'node',
    customizations: { vscode: { extensions: ['biomejs.biome'] } },
  }
  return [
    {
      path: '.devcontainer/devcontainer.json',
      content: `${JSON.stringify(devcontainer, null, 2)}\n`,
    },
    {
      path: '.devcontainer/compose.yaml',
      content: `# Dev container (ADR-0021: committed because you chose it in the installer).
# No secrets here: the app reads ../.env at runtime (git-ignored; create it with npm run setup,
# or set Codespaces secrets). Database: SQLite works as is; for MySQL/PostgreSQL point DB_* at a
# server you run. The local Sail-style stack is separate: docker/compose.yaml (git-ignored, ADR-0006).
services:
  app:
    image: node:${CONTAINER_NODE_MAJOR}-bookworm
    command: sleep infinity
    user: node
    working_dir: /workspace
    volumes:
      - ..:/workspace:cached
    env_file:
      - path: ../.env
        required: false
`,
    },
  ]
}

/** The deploy recipe for the chosen target (plain steps; the platform holds the secrets). */
function deployRecipe(options: ProjectOptions): string {
  const common = `Settings come from environment variables set in your host's dashboard (the keys are listed in
\`.env.example\`). Never upload \`.env\`. The app answers \`GET /up\` with \`{"status":"ok"}\` for health checks.`
  if (options.deploy === 'docker') {
    return `# Deploy ${options.name} as a Docker image

\`\`\`text
docker build -t ${options.name} .
docker run -p 3000:3000 --env APP_KEY=... --env DB_HOST=... ${options.name}
\`\`\`

Works on Kubernetes, Fly, Cloud Run, ECS and any container host. The \`Dockerfile\` builds in a
separate stage, ships the app's sources (Node runs the TypeScript directly), the built UI in
\`dist/\` and production dependencies, runs \`node strut start\` as the non-root \`node\` user and
checks \`/up\`. \`.dockerignore\` keeps \`.env*\`, \`.git\`, \`node_modules\`, \`storage/\`
and tests out of the image. Both files are yours: edit them as the app grows (nothing regenerates
or overwrites them).

${common}
`
  }
  return `# Deploy ${options.name} to a Node host (VPS, Railway, Render)

\`\`\`text
npm ci --ignore-scripts
node strut build
node strut migrate --force
npm start            (node strut start)
\`\`\`

${common}
`
}

/**
 * The production image (ADR-0021). Three stages so the final image holds only what runs:
 * no dev dependencies, no tests, no secrets, and a non-root user. The app runs from its sources
 * with `node strut start` (framework 0.2 has no compiled server file).
 */
function dockerfile(options: ProjectOptions): string {
  const node = `node:${CONTAINER_NODE_MAJOR}-bookworm-slim`
  return `# Production image for ${options.name} (ADR-0021: committed because you chose "Docker image").
# Secrets are never copied in: .dockerignore excludes every .env* file, and the platform passes
# settings as environment variables when the container starts. This file is yours to edit:
# nothing regenerates or overwrites it.
# No "# syntax=" line on purpose: it would fetch an unpinned build frontend from a registry on
# every build; nothing here needs more than the builder's own Dockerfile support.

# 1. Build: install everything (dev dependencies too), check that the app loads and build the web
#    UI into dist/ (an API-only app has none: the folder is created empty).
FROM ${node} AS build
WORKDIR /app
# Inside a container: strut.js runs commands here instead of forwarding them (Docker mode).
ENV STRUTVANE_IN_CONTAINER=1
COPY package.json package-lock.json .npmrc ./
RUN npm ci --ignore-scripts
COPY . .
RUN node strut build && mkdir -p dist

# 2. Production dependencies only.
FROM ${node} AS deps
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci --omit=dev --ignore-scripts

# 3. Run: the app's sources (Node runs the TypeScript files directly, no compile step), the built
#    UI and production dependencies, as the image's non-root "node" user. No tests, no .env. The
#    files stay owned by root, so the app cannot change its own code (it also runs with --read-only).
FROM ${node}
ENV NODE_ENV=production
# strut.js runs commands itself here instead of forwarding them to a compose stack.
ENV STRUTVANE_IN_CONTAINER=1
# Logs go to stderr as JSON lines, where container platforms collect them (ADR-0022, decision #7).
ENV LOG_CHANNEL=stderr
ENV LOG_FORMAT=json
# Listen on the container's network; you decide where it is published (docker run -p ...).
ENV APP_HOST=0.0.0.0
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/package.json /app/strut.js ./
COPY --from=build /app/app ./app
COPY --from=build /app/bootstrap ./bootstrap
COPY --from=build /app/config ./config
COPY --from=build /app/database ./database
COPY --from=build /app/routes ./routes
COPY --from=build /app/public ./public
COPY --from=build /app/.strutvane ./.strutvane
COPY --from=build /app/dist ./dist
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=15s --start-interval=2s --retries=3 \\
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.APP_PORT || 3000) + '/up').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
# The framework's own CLI runs as PID 1 so it receives SIGTERM and shuts down gracefully.
# (strut.js waits for its child synchronously, so as PID 1 it can't pass the signal on and
# docker stop would kill the app after the grace period.) npm links the framework's
# \`strutvane\` command into node_modules/.bin, so this never depends on the package's layout.
CMD ["node", "node_modules/.bin/strutvane", "start"]
`
}

/**
 * What never enters the build context (ADR-0021). The first five lines are required by the ADR
 * and checked by tests: secrets, git history, local installs, local data and tests.
 */
export const DOCKERIGNORE = `# Never sent to docker build (ADR-0021): secrets, git history, local installs, data and tests.
.env*
.git
node_modules
storage/
tests/
**/*.test.ts
**/*.spec.ts
# Local-only things that have no place in an image.
docker/
.strutvane/local/
.devcontainer/
.vscode/
database/*.sqlite*
`
