export interface ServerTimingSpan {
  readonly durationMs: number;
  readonly name: string;
}

/**
 * Formats non-sensitive phase durations into an RFC-compliant `Server-Timing`
 * header value (e.g. `org;dur=4.2, session;dur=11.5, authz;dur=6.1, do;dur=3.8`).
 */
export function formatServerTiming(spans: readonly ServerTimingSpan[]): string {
  return spans
    .filter((span) => Number.isFinite(span.durationMs) && span.durationMs >= 0)
    .map((span) => `${span.name};dur=${span.durationMs.toFixed(1)}`)
    .join(", ");
}

export class RequestTimer {
  private readonly spans: ServerTimingSpan[] = [];

  async measure<T>(name: string, fn: () => Promise<T>): Promise<T> {
    const startedAt = performance.now();
    try {
      return await fn();
    } finally {
      this.spans.push({
        durationMs: Math.max(0, performance.now() - startedAt),
        name,
      });
    }
  }

  headerValue(): string {
    return formatServerTiming(this.spans);
  }
}
