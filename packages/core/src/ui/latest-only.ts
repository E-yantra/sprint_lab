/**
 * Lets the most recently started async load win. On slow Wi-Fi the default
 * exercise can still be downloading when a participant drops a zip; the
 * stale download must not replace the drop when it finally arrives.
 */
export class LatestOnly {
  private latest = 0;

  begin(): number {
    this.latest += 1;
    return this.latest;
  }

  isCurrent(token: number): boolean {
    return token === this.latest;
  }
}
