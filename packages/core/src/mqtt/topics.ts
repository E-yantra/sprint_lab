/** MQTT 3.1.1 topic names and subscription filters: validation and matching, as mosquitto does them. */

const MAX_BYTES = 65535;
const utf8Length = (s: string) => new TextEncoder().encode(s).length;

/** Why `name` cannot be published to, or null. */
export function topicError(name: string): string | null {
  if (name.length === 0) return 'a topic cannot be empty';
  if (name.includes('\0')) return 'a topic cannot contain NUL';
  if (/[+#]/.test(name)) return 'a topic to publish to cannot contain the wildcards + or #';
  if (utf8Length(name) > MAX_BYTES) return 'a topic can be at most 65535 bytes';
  return null;
}

/** Why `filter` is not a valid subscription filter, or null. */
export function filterError(filter: string): string | null {
  if (filter.length === 0) return 'a subscription filter cannot be empty';
  if (filter.includes('\0')) return 'a subscription filter cannot contain NUL';
  if (utf8Length(filter) > MAX_BYTES) return 'a subscription filter can be at most 65535 bytes';
  const levels = filter.split('/');
  for (let i = 0; i < levels.length; i += 1) {
    const level = levels[i];
    if (level.includes('#') && (level !== '#' || i !== levels.length - 1)) return '# must be a whole level, and the last one';
    if (level.includes('+') && level !== '+') return '+ must be a whole level';
  }
  return null;
}

/** Whether a valid filter matches a valid topic. Wildcards at the first level do not match $-topics. */
export function topicMatches(filter: string, topic: string): boolean {
  const f = filter.split('/');
  const t = topic.split('/');
  if (topic.startsWith('$') && (f[0] === '+' || f[0] === '#')) return false;
  for (let i = 0; i < f.length; i += 1) {
    if (f[i] === '#') return true; // also matches the parent level: a/# matches a
    if (i >= t.length) return false;
    if (f[i] !== '+' && f[i] !== t[i]) return false;
  }
  return f.length === t.length;
}
