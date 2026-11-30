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
// Cloud disks (S3 and compatible) come from `@strutvane/files` (`node strut install:files`);
// their bucket and keys live only in .env.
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
