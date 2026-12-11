import { Unzip, UnzipInflate } from "fflate"

async function officeXml(file: File, wanted: RegExp) {
  const entries = new Map<string, Document>()
  let total = 0
  const unzip = new Unzip(entry => {
    if (!wanted.test(entry.name)) return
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
      if (xml.getElementsByTagNameNS("*", "parsererror").length) throw new Error("The Office document contains invalid XML.")
      entries.set(entry.name, xml)
    }
    entry.start()
  })
  unzip.register(UnzipInflate)
  const bytes = new Uint8Array(await file.arrayBuffer())
  for (let start = 0; start < bytes.length; start += 65536) {
    unzip.push(bytes.subarray(start, start + 65536), start + 65536 >= bytes.length)
  }
  return entries
}

async function officePages(file: File, slides: boolean): Promise<string[][]> {
  const entries = await officeXml(file, /^(word\/document|ppt\/(presentation|_rels\/presentation\.xml|slides\/slide\d+|slides\/_rels\/slide\d+\.xml|notesSlides\/notesSlide\d+))\.(xml|rels)$/)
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

const datasetLimit = 200_000

function datasetLines(name: string, rows: (string | null)[][]): string[] {
  if (!rows.length) return []
  return [name, `Rows including first row: ${rows.length}`, ...rows.map((row, index) =>
    `Row ${index + 1}: ${JSON.stringify(row)}`)]
}

async function datasetPages(file: File): Promise<string[][]> {
  if (file.size > 4 * 1024 * 1024) throw new Error("Datasets must be 4 MiB or smaller.")
  if (/\.csv$/i.test(file.name)) {
    const { parse } = await import("csv-parse/browser/esm/sync")
    const text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer())
    const separators = [",", ";", "\t"]
    const firstRecord = /^("(?:[^"]|"")*"|[^"\r\n])*/.exec(text)?.[0] ?? ""
    const header = firstRecord.replace(/"(?:[^"]|"")*"/g, "")
    const delimiter = separators.sort((a, b) => header.split(b).length - header.split(a).length)[0]
    let cells = 0
    const rows: string[][] = parse(text, { delimiter, skip_empty_lines: true, max_record_size: 32000,
      on_record(row: string[]) {
        cells += row.length
        if (cells > datasetLimit) throw new Error("The dataset exceeds 200,000 cells.")
        return row
      } })
    return [datasetLines(`${file.name} (delimiter ${JSON.stringify(delimiter)})`, rows)]
  }
  const entries = await officeXml(file, /^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/sheet[0-9]+\.xml)$/)
  const nodes = (doc: Document | Element | undefined, tag: string) =>
    Array.from(doc?.getElementsByTagNameNS("*", tag) ?? [])
  const cellText = (el: Element) => nodes(el, "t").map(t => t.textContent ?? "").join("")
  const strings = nodes(entries.get("xl/sharedStrings.xml"), "si").map(cellText)
  const targets = new Map(nodes(entries.get("xl/_rels/workbook.xml.rels"), "Relationship")
    .map(rel => [rel.getAttribute("Id"), rel.getAttribute("Target")]))
  let cells = 0
  return nodes(entries.get("xl/workbook.xml"), "sheet").map(sheet => {
    const target = targets.get(sheet.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id"))
    const doc = entries.get(target?.startsWith("/") ? target.slice(1) : "xl/" + target)
    if (!doc) throw new Error("This workbook contains an unsupported sheet.")
    const lines = [`Sheet: ${sheet.getAttribute("name")}`]
    for (const row of nodes(doc, "row")) {
      const values: (string | null)[] = []
      for (const cell of nodes(row, "c")) {
        const ref = /^([A-Z]+)\d+$/.exec(cell.getAttribute("r") ?? "")
        const col = ref ? [...ref[1]].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) : values.length + 1
        if (col > 16384 || col <= values.length) throw new Error("Invalid workbook column.")
        cells += col - values.length
        if (cells > datasetLimit) throw new Error("The dataset exceeds 200,000 cells.")
        const raw = nodes(cell, "v")[0]?.textContent
        const kind = cell.getAttribute("t")
        const value = kind === "s" ? strings[Number(raw)] : kind === "inlineStr" ? cellText(cell)
          : kind === "b" ? (raw === "1" ? "TRUE" : "FALSE") : raw
        values[col - 1] = value ?? (nodes(cell, "f").length ? "[formula without cached value]" : null)
      }
      if (values.some(v => v != null)) lines.push(`Row ${row.getAttribute("r") ?? lines.length}: ${JSON.stringify(values)}`)
    }
    return lines.length > 1 ? lines : []
  }).filter(lines => lines.length)
}

export async function toCoursePdf(file: File, signal: AbortSignal): Promise<File> {
  if (/\.pdf$/i.test(file.name)) return file
  const { jsPDF } = await import("jspdf")
  const pdf = new jsPDF()
  let pages: string[][]
  if (/\.(csv|xlsx)$/i.test(file.name)) {
    pages = await datasetPages(file)
  } else if (/\.(docx|pptx)$/i.test(file.name)) {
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
