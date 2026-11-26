/**
 * The code editor: CodeMirror 6 with one view that switches between open
 * files, each keeping its own state and undo history. Python and C files get
 * highlighting; read-only files can be read and selected but not changed.
 */
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { cpp } from '@codemirror/lang-cpp';
import { python } from '@codemirror/lang-python';
import { bracketMatching, HighlightStyle, indentOnInput, syntaxHighlighting } from '@codemirror/language';
import { EditorState, StateEffect, StateField } from '@codemirror/state';
import { Decoration, type DecorationSet, drawSelection, EditorView, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers } from '@codemirror/view';
import { tags } from '@lezer/highlight';
import type { FileEditor } from './editor-group';

const highlight = HighlightStyle.define([
  { tag: tags.keyword, color: '#f2b33d' },
  { tag: [tags.string, tags.special(tags.string)], color: '#9ece6a' },
  { tag: tags.comment, color: '#7a8194', fontStyle: 'italic' },
  { tag: [tags.number, tags.bool, tags.null], color: '#ff9e64' },
  { tag: [tags.function(tags.variableName), tags.function(tags.propertyName)], color: '#7aa2f7' },
  { tag: tags.className, color: '#bb9af7' },
]);

const theme = EditorView.theme({
  '&': { height: '100%', backgroundColor: 'var(--bg)', color: 'var(--text)' },
  '.cm-scroller': { fontFamily: 'var(--mono)', fontSize: '13px', lineHeight: '1.5' },
  '.cm-gutters': { backgroundColor: 'var(--panel)', color: 'var(--muted)', border: 'none' },
  '.cm-activeLine': { backgroundColor: 'rgb(255 255 255 / 4%)' },
  '.cm-activeLineGutter': { backgroundColor: 'rgb(255 255 255 / 6%)' },
  '&.cm-focused .cm-cursor': { borderLeftColor: 'var(--accent)' },
  '&.cm-focused': { outline: 'none' },
}, { dark: true });

/** The line a run failed on: highlighted until the text changes. */
const setErrorLine = StateEffect.define<number | null>();
const errorLine = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(deco, tr) {
    for (const e of tr.effects) {
      if (!e.is(setErrorLine)) continue;
      if (e.value === null || e.value < 1 || e.value > tr.state.doc.lines) return Decoration.none;
      return Decoration.set([Decoration.line({ class: 'cm-error-line' }).range(tr.state.doc.line(e.value).from)]);
    }
    return tr.docChanged ? Decoration.none : deco;
  },
  provide: (field) => EditorView.decorations.from(field),
});

export class CodeEditor implements FileEditor {
  private view: EditorView;
  private readonly states = new Map<string, EditorState>();
  private current = '';
  private readonly listeners = new Set<(text: string, path: string) => void>();

  constructor(private readonly parent: HTMLElement) {
    this.view = new EditorView({ state: this.create('', '', true), parent });
  }

  get text(): string {
    return this.view.state.doc.toString();
  }

  get path(): string {
    return this.current;
  }

  open(path: string, text: string, readOnly: boolean): void {
    if (path === this.current) return;
    if (this.current) this.states.set(this.current, this.view.state);
    this.current = path;
    this.view.setState(this.states.get(path) ?? this.create(path, text, readOnly));
  }

  close(path: string): void {
    this.states.delete(path);
    if (path !== this.current) return;
    this.current = '';
    this.view.setState(this.create('', '', true));
  }

  closeAll(): void {
    this.states.clear();
    this.current = '';
    this.view.setState(this.create('', '', true));
  }

  setText(text: string): void {
    this.view.dispatch({ changes: { from: 0, to: this.view.state.doc.length, insert: text } });
  }

  onChange(cb: (text: string, path: string) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  remount(): void {
    const state = this.view.state;
    this.view.destroy();
    this.view = new EditorView({ state, parent: this.parent });
  }

  focus(): void {
    this.view.focus();
  }

  markError(path: string, line: number | null): void {
    if (path !== this.current) return;
    const effects: StateEffect<unknown>[] = [setErrorLine.of(line)];
    if (line !== null && line >= 1 && line <= this.view.state.doc.lines) {
      effects.push(EditorView.scrollIntoView(this.view.state.doc.line(line).from, { y: 'center' }));
    }
    this.view.dispatch({ effects });
  }

  private create(path: string, text: string, readOnly: boolean): EditorState {
    return EditorState.create({
      doc: text,
      extensions: [
        lineNumbers(), highlightActiveLineGutter(), highlightActiveLine(), history(), drawSelection(),
        indentOnInput(), bracketMatching(),
        ...(path.endsWith('.py') ? [python()] : /\.(ino|cpp|c|h|hpp)$/.test(path) ? [cpp()] : []),
        syntaxHighlighting(highlight), theme, errorLine, EditorState.tabSize.of(4),
        ...(readOnly ? [EditorState.readOnly.of(true), EditorView.editable.of(false)] : []),
        keymap.of([indentWithTab, ...defaultKeymap, ...historyKeymap]),
        EditorView.updateListener.of((update) => {
          if (!update.docChanged) return;
          const t = update.state.doc.toString();
          for (const l of this.listeners) l(t, path);
        }),
      ],
    });
  }
}
