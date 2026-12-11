export const COURSE_ORIGINAL_BUCKET = "course-originals"

export function originalCourseMime(filename: string): string | undefined {
  const extension = filename.split(".").pop()?.toLowerCase()
  const types: Record<string, string> = {
    csv: "text/csv", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp",
  }
  return extension && Object.hasOwn(types, extension) ? types[extension] : undefined
}

export const MAX_PDF_BYTES = 50 * 1024 * 1024
export const TUS_CHUNK_BYTES = 6 * 1024 * 1024

export function isPdfProcessing(document: { index_stage?: string | null; summary_stage?: string | null }) {
  return Boolean(document.index_stage || document.summary_stage)
}

export async function requestPdfProcessing(documentId: string, kind: "index" | "summary" | "ocr") {
  let googleApiKey: string | undefined
  try { googleApiKey = JSON.parse(localStorage.getItem("socra_api_keys") || "{}").google } catch { /* Use server key. */ }
  const response = await fetch(`/api/documents/reembed/${encodeURIComponent(documentId)}`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ kind, googleApiKey }),
  })
  if (!response.ok) throw new Error((await response.json().catch(() => null))?.error ?? "Could not queue this PDF.")
}
