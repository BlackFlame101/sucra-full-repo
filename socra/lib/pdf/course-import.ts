import { Unzip, UnzipInflate } from "fflate"

async function officePages(file: File, slides: boolean): Promise<string[][]> {
  const entries = new Map<string, Document>()
  let total = 0
  const unzip = new Unzip(entry => {
    if (!/^(word\/document|ppt\/(presentation|_rels\/presentation\.xml|slides\/slide\d+|slides\/_rels\/slide\d+\.xml|notesSlides\/notesSlide\d+))\.(xml|rels)$/.test(entry.name)) return
    if ((entry.originalSize ?? 0) > 12_000_000 - total) throw new Error("The document contains too much text to import.")
    const decoder = new TextDecoder()
    let content = ""
    entry.ondata = (error, data, final) => {
      if (error) throw error
      total += data.length
      if (total > 12_000_000) throw new Error("The document contains too much text to import.")
      content += decoder.decode(data, { stream: !final })
      if (!final) return
      const xml = new DOMParser().parseFromString(content, "application/xml")
      if (xml.querySelector("parsererror")) throw new Error("The Office document contains invalid XML.")
      entries.set(entry.name, xml)
    }
    entry.start()
  })
  unzip.register(UnzipInflate)
  unzip.push(new Uint8Array(await file.arrayBuffer()), true)
  const paragraphs = (name: string) => Array.from(entries.get(name)?.getElementsByTagNameNS("*", "p") ?? [],
    paragraph => Array.from(paragraph.getElementsByTagNameNS("*", "t"), text => text.textContent ?? "").join("")).filter(Boolean)
  if (!slides) return [paragraphs("word/document.xml")]
  const relations = entries.get("ppt/_rels/presentation.xml.rels")
  const targets = new Map(Array.from(relations?.getElementsByTagNameNS("*", "Relationship") ?? [],
    node => [node.getAttribute("Id"), node.getAttribute("Target")]))
  return Array.from(entries.get("ppt/presentation.xml")?.getElementsByTagNameNS("*", "sldId") ?? [], (node, i) => {
    const target = targets.get(node.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id"))
    const match = target?.match(/slides\/slide(\d+)\.xml$/)
    if (!match) throw new Error("A slide could not be read.")
    const links = entries.get("ppt/slides/_rels/slide" + match[1] + ".xml.rels")
    const notesTarget = Array.from(links?.getElementsByTagNameNS("*", "Relationship") ?? [])
      .find(link => link.getAttribute("Type")?.endsWith("/notesSlide"))?.getAttribute("Target")
    const notesPath = notesTarget?.match(/notesSlides\/notesSlide\d+\.xml$/)?.[0]
    const notes = notesPath ? paragraphs("ppt/" + notesPath) : []
    return ["Slide " + (i + 1), ...paragraphs("ppt/slides/slide" + match[1] + ".xml"),
      ...(notes.length ? ["Speaker notes", ...notes] : [])]
  })
}

export async function toCoursePdf(file: File, signal: AbortSignal): Promise<File> {
  if (/\.pdf$/i.test(file.name)) return file
  const { jsPDF } = await import("jspdf")
  const pdf = new jsPDF()
  let pages: string[][]
  if (/\.(docx|pptx)$/i.test(file.name)) {
    pages = await officePages(file, /\.pptx$/i.test(file.name))
  } else {
    const { createWorker } = await import("tesseract.js")
    const worker = await createWorker("eng+fra")
    try {
      signal.throwIfAborted()
      const abort = () => { void worker.terminate() }
      signal.addEventListener("abort", abort, { once: true })
      const { data } = await Promise.race([
        worker.recognize(file),
        new Promise<never>((_, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true })),
      ]).finally(() => signal.removeEventListener("abort", abort))
      pages = [data.text.split("\n")]
    } finally {
      await worker.terminate()
    }
  }
  signal.throwIfAborted()
  if (!pages.some(page => page.some(line => line.trim()))) throw new Error("No readable text was found.")
  for (const [index, page] of pages.entries()) {
    if (index) pdf.addPage()
    let y = 18
    for (const paragraph of page) {
      for (const line of pdf.splitTextToSize(paragraph, 178) as string[]) {
        if (y > 278) { pdf.addPage(); y = 18 }
        if (pdf.getNumberOfPages() > 300) throw new Error("The converted document exceeds 300 pages.")
        pdf.text(line, 16, y)
        y += 7
      }
    }
  }
  return new File([pdf.output("arraybuffer")], file.name.replace(/\.[^.]+$/, ".pdf"), { type: "application/pdf" })
}
