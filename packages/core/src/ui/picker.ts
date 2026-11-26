/** Exercise list: index.json parsing and ?exercise= resolution. */
import { isValidExerciseId } from '../exercise/loader';

export interface ExerciseIndexEntry {
  /** The folder under exercises/: 01-meet-your-tidy-bot, or theme/exercise (pacbot/2a-maze-navigation). */
  id: string;
  title: string;
  /** The theme's title (from its theme.yaml) for exercises in a theme folder. */
  theme?: string;
  /** The exercise has Python (boot preloads Pyodide). */
  python?: boolean;
  /** The exercise has a C program (firmware:). */
  firmware?: boolean;
}

export function parseIndex(json: unknown): ExerciseIndexEntry[] {
  const ok = Array.isArray(json) && json.every((e) =>
    typeof e === 'object' && e !== null && typeof e.id === 'string' && typeof e.title === 'string');
  if (!ok) throw new Error('exercises/index.json is not a list of { id, title } (run npm run index)');
  return json as ExerciseIndexEntry[];
}

export function resolveExerciseId(search: string, entries: ExerciseIndexEntry[]): { id: string } | { error: string } {
  if (entries.length === 0) return { error: 'No exercises are published (exercises/index.json is empty).' };
  const requested = new URLSearchParams(search).get('exercise');
  if (requested === null || requested === '') return { id: entries[0].id };
  if (isValidExerciseId(requested) && entries.some((e) => e.id === requested)) return { id: requested };
  // Old links name the folder alone (before exercises moved into theme folders).
  const moved = isValidExerciseId(requested) && !requested.includes('/') ? entries.filter((e) => e.id.endsWith(`/${requested}`)) : [];
  if (moved.length === 1) return { id: moved[0].id };
  return {
    error: `Unknown exercise "${requested}". Available: ${entries.map((e) => e.id).join(', ')}`,
  };
}
