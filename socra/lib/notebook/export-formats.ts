export const notebookFormats = {
  pdf: { label: "PDF", mime: "application/pdf" },
  docx: { label: "Word", mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" },
  md: { label: "Markdown", mime: "text/markdown" },
  txt: { label: "Plain text", mime: "text/plain" },
} as const
export type NotebookFormat = keyof typeof notebookFormats
