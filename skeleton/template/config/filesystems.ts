// File storage disks (Laravel's config/filesystems.php). Relative roots resolve against the
// project root, never the working directory.
//
// - `local`: private files in storage/app/private. Hand them out with signed, expiring links.
// - `public`: files anyone may read, in storage/app/public (`node strut storage:link` exposes it).
//
// Each local disk needs its own folder: the framework refuses to boot
// (`invalid_filesystems_config`) when two disks share a folder or one sits inside another,
// because a private disk around the public one would make private files reachable through the
// public link. That is why `local` is storage/app/private, not storage/app (Laravel 11's layout).
//
// File modes (framework 0.8+): local disks write private files as 0o600 and folders as 0o700 (only
// the app's account can read them), public files as 0o644 and folders as 0o755. When another OS
// account must read private files (a backup agent, a second service), give it the app's group and
// set, on that disk:
//   permissions: { file: { private: 0o640 }, dir: { private: 0o750 } },
// Files already on disk keep their modes until they are written again. World-writable modes, and
// private modes that give anything to other accounts, stop the boot.
//
// More disk kinds (framework 0.8+): `readOnly: true` on any disk refuses every write
// (`storage_read_only`); `{ driver: 'scoped', disk: 'public', prefix: 'avatars' }` keeps every key
// under a prefix of another disk; `{ driver: 'read-through', primary, fallback }` reads the primary
// first and copies a file found only on the fallback. `node strut storage:unlink` removes the
// links `storage:link` made.
//
// Cloud disks (S3, R2, MinIO, Azure Blob) come from `@strutvane/storage`
// (`node strut add storage`); their bucket and keys live only in .env.
import { defineConfig } from '@strutvane/framework'

export default defineConfig((env) => ({
  /** The disk `Storage.put()` uses when none is named. */
  default: env.string('FILESYSTEM_DISK', 'local'),
  disks: {
    local: { driver: 'local', root: 'storage/app/private', visibility: 'private' },
    public: {
      driver: 'local',
      root: 'storage/app/public',
      visibility: 'public',
      url: `${env.url('APP_URL', 'http://localhost:3000')}/storage`,
    },
  },
}))
