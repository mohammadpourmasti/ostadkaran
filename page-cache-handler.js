/* eslint-disable @typescript-eslint/no-require-imports -- Next loads this file with require() */
// Next's own page cache, except that pages generated at runtime (ISR) stay in memory only (capped at 50 MB by
// default) and are not written to disk. Otherwise every made-up address under a dynamic route would leave a cached
// "not found" page on the small server's disk, without limit. Pages built by `next build` are still read from disk.
// The image cache is separate and not affected. (Do NOT use experimental.isrFlushToDisk for this: it also turns the
// image cache off.) Relies on a Next internal: re-check after upgrading Next.
const FileSystemCache = require("next/dist/server/lib/incremental-cache/file-system-cache").default;

module.exports = class MemoryOnlyRuntimeCache extends FileSystemCache {
  constructor(context) {
    super({ ...context, flushToDisk: false });
  }
};
