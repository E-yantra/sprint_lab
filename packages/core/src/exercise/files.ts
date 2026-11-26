/** The files the Explorer lists for an exercise: instructions, its program (Python or C), the scene, then other text files. */
import type { ParsedExercise } from './manifest';

export type FileKind = 'instructions' | 'python' | 'cpp' | 'text';
export interface ExerciseFile { path: string; kind: FileKind; readOnly: boolean }

const TEXT = /\.(xml|py|c|h|md|ya?ml|txt|json|urdf)$/i;
const kindOf = (path: string): FileKind => (path.endsWith('.py') ? 'python' : /\.(ino|cpp|c|h|hpp)$/.test(path) ? 'cpp' : 'text');

export function exerciseFiles(parsed: ParsedExercise, files: Map<string, Uint8Array>, hasInstructions: boolean): ExerciseFile[] {
  const out: ExerciseFile[] = [];
  const listed = new Set<string>();
  const add = (path: string, kind: FileKind, readOnly: boolean) => {
    if (listed.has(path)) return;
    listed.add(path);
    out.push({ path, kind, readOnly });
  };
  if (hasInstructions) add('exercise.md', 'instructions', true);
  const py = parsed.manifest.python;
  if (py) {
    add(py.starter, 'python', false);
    for (const f of py.files) add(f, 'python', true);
  }
  const fw = parsed.manifest.firmware;
  if (fw) {
    add(fw.starter, 'cpp', false);
    for (const f of fw.files) add(f, 'cpp', true);
  }
  if (files.has(parsed.manifest.scene)) add(parsed.manifest.scene, 'text', true);
  for (const path of [...files.keys()].filter((p) => TEXT.test(p)).sort()) add(path, kindOf(path), true);
  return out;
}
