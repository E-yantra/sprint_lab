/**
 * A team's submission for a graded eLSI-Sprint task: the code they ran and
 * the log of that run (run-log.ts), as one JSON payload. Today the portal
 * offers it as a ZIP to download (submissionZip); the grading portal's upload
 * replaces that download (see docs/grading-portal-handoff.md): it takes the
 * same payload from buildSubmission().
 *
 * ZIP layout (graders read submission.json; the rest is for people):
 *   submission.json   everything below, in one file
 *   run_log.csv       the 20 Hz run log
 *   serial.txt        what the program printed
 *   code/<files>      the program as built
 */
import { strToU8, zipSync } from 'fflate';
import { LOG_COLUMNS, LOG_PERIOD, LOG_VERSION, type RunLog } from './run-log';

export const THEME_CODE = 'eLSI-Sprint-2';

export interface Submission {
  format: 'elsi-sprint-run';
  version: number;
  theme: string;
  task: string;
  teamId: string;
  /** The exercise the run came from, e.g. spark/05-task2-line-following. */
  exercise: string;
  /** The arena it ran on (arena.json name). */
  arena: string;
  /** When the payload was made (ISO 8601). */
  createdAt: string;
  /** The program's entry file and every file built. */
  main: string;
  code: Record<string, string>;
  /** SHA-256 of the code files (sorted by path, path NUL text NUL). */
  codeSha256: string;
  log: { period: number; columns: string[]; rows: number[][]; duration: number };
  serial: string;
  /** Task 1B: per millisecond, [millis, ir1..ir5] as the program read them (run-log.ts adcTrace). */
  adcTrace?: number[][];
}

/** Team IDs as e-Yantra issues them: letters, digits, '-' and '_'. */
export function validTeamId(id: string): boolean {
  return /^[A-Za-z0-9_-]{1,32}$/.test(id.trim());
}

export function submissionName(task: string, teamId: string): string {
  return `${THEME_CODE}_${teamId.trim()}_${task}.zip`;
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', strToU8(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function codeHash(code: Record<string, string>): Promise<string> {
  return sha256Hex(Object.keys(code).sort().map((p) => `${p}\0${code[p]}\0`).join(''));
}

export interface RunInfo { task: string; teamId: string; exercise: string; arena: string; main: string; code: Record<string, string> }

/** The payload the grading portal receives (and the ZIP holds). */
export async function buildSubmission(run: RunInfo, log: RunLog, now = new Date()): Promise<Submission> {
  if (!validTeamId(run.teamId)) throw new Error('enter your team ID (letters, digits, - and _)');
  if (!log.rows.length) throw new Error('no run recorded yet: press Build & Run and let the robot do its task');
  return {
    format: 'elsi-sprint-run',
    version: LOG_VERSION,
    theme: THEME_CODE,
    task: run.task,
    teamId: run.teamId.trim(),
    exercise: run.exercise,
    arena: run.arena,
    createdAt: now.toISOString(),
    main: run.main,
    code: { ...run.code },
    codeSha256: await codeHash(run.code),
    log: { period: LOG_PERIOD, columns: [...LOG_COLUMNS], rows: log.rows.map((r) => [...r]), duration: log.duration },
    serial: log.serial,
    ...(log.adcTrace.length ? { adcTrace: log.adcTrace.map((r) => [...r]) } : {}),
  };
}

/** The submission as a ZIP (see the layout above). */
export function submissionZip(s: Submission, log: RunLog): Uint8Array {
  const files: Record<string, Uint8Array> = {
    'submission.json': strToU8(JSON.stringify(s)),
    'run_log.csv': strToU8(log.csv()),
    'serial.txt': strToU8(s.serial),
  };
  for (const [path, text] of Object.entries(s.code)) files[`code/${path}`] = strToU8(text);
  return zipSync(files, { level: 6, mtime: new Date(s.createdAt) });
}
