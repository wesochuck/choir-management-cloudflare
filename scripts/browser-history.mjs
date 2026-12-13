import { join } from "node:path";
import { releasesDir, writeReceiptAtomic } from "./release-shared.mjs";

// Keep only test identifiers, source locations and counts. Never store errors,
// attachments, trace contents, test data or request bodies in release history.
export default class BrowserHistory {
  onBegin(config, suite) {
    this.workers = config.workers;
    this.suite = suite;
  }

  async onEnd() {
    const id = process.env.RELEASE_HISTORY_ID;
    if (!id || !/^[a-f0-9-]{36}$/u.test(id)) return;
    const tests = this.suite.allTests();
    const issues = tests
      .filter((test) => test.results.length > 1 || test.outcome() === "unexpected")
      .map((test) => ({
        id: test.id,
        file: test.location.file.split(/[\\/]/u).at(-1),
        line: test.location.line,
        project: test.parent.project()?.name,
        retries: Math.max(0, test.results.length - 1),
        outcome: test.outcome(),
      }));
    await writeReceiptAtomic(join(releasesDir(), "history", id + ".browser.json"), {
      workers: this.workers,
      total: tests.length,
      issues,
    }).catch(() => console.warn("Could not save browser test history."));
  }
}
