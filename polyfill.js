// Node 18 compatibility for newer undici releases used by got-scraping.
if (typeof globalThis.File === "undefined") {
  globalThis.File = class File extends Blob {
    constructor(parts = [], name = "", options = {}) {
      super(parts, options);
      this.name = String(name);
      this.lastModified = Number(options.lastModified) || Date.now();
    }
  };
}
