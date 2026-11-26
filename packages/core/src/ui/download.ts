/** Save text through the browser's download, from `doc` (so it also works from a pop-out window). */
export function downloadText(doc: Document, filename: string, text: string): void {
  downloadBlob(doc, filename, new Blob([text], { type: filename.endsWith('.py') ? 'text/x-python' : 'text/plain' }));
}

/** Save any bytes (e.g. a .zip) through the browser's download. */
export function downloadBlob(doc: Document, filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = doc.createElement('a');
  a.href = url;
  a.download = filename;
  a.hidden = true;
  doc.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
