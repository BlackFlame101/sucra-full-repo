export function exportNote(format: string, title: string, doc: import("./document").NoteDocument,
  plainText: string, loadImage: (path: string) => Promise<{ width: number; height: number; data: Buffer }>,
  origin: string): Promise<string | Uint8Array<ArrayBuffer>>
