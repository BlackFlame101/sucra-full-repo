import assert from "node:assert/strict"
import test from "node:test"
import { createRequire } from "node:module"
import { readFileSync } from "node:fs"
import { getDocumentProxy } from "unpdf"
import { zipSync, strToU8 } from "fflate"
import ts from "typescript"

const require = createRequire(import.meta.url)
const source = readFileSync(new URL("../lib/pdf/course-import.ts", import.meta.url), "utf8")
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
const api = {}
new Function("exports", "require", compiled)(api, require)

async function indexedText(file) {
  const result = await api.toCoursePdf(file, new AbortController().signal)
  const pdf = await getDocumentProxy(new Uint8Array(await result.arrayBuffer()))
  const pages = []
  try {
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i)
      pages.push((await page.getTextContent()).items.map(item => item.str).join(" "))
    }
    return pages
  } finally { await pdf.destroy() }
}

test("semicolon CSV preserves quoted separators, empty cells and multiline values", async () => {
  const [text] = await indexedText(new File(['team;city;goals\r\n"A;B";;2\r\nC;"New\nTown";3'], "foot1.csv"))
  assert.match(text, /\["team","city","goals"\]/)
  assert.match(text, /\["A;B","","2"\]/)
  assert.match(text, /New\\nTown/)
})

test("Excel import follows sheet names, shared strings and sparse columns", async () => {
  const previous = globalThis.DOMParser
  globalThis.DOMParser = require("@oozcitak/dom").DOMParser
  const prefix = 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
  const xml = {
    "xl/workbook.xml": '<workbook '+prefix+'><sheets><sheet name="Sales" r:id="r2"/><sheet name="Teams" r:id="r1"/></sheets></workbook>',
    "xl/_rels/workbook.xml.rels": '<Relationships><Relationship Id="r1" Target="worksheets/sheet1.xml"/><Relationship Id="r2" Target="worksheets/sheet2.xml"/></Relationships>',
    "xl/sharedStrings.xml": '<sst><si><t>Country</t></si></sst>',
    "xl/worksheets/sheet1.xml": '<worksheet><row r="1"><c r="A1" t="inlineStr"><is><t>Team</t></is></c></row></worksheet>',
    "xl/worksheets/sheet2.xml": '<worksheet><row r="4"><c r="A4" t="s"><v>0</v></c><c r="C4"><v>12.5</v></c></row></worksheet>',
  }
  try {
    const bytes = zipSync(Object.fromEntries(Object.entries(xml).map(([k,v]) => [k,strToU8(v)])))
    const pages = await indexedText(new File([bytes], "results.xlsx"))
    assert.equal(pages.length, 2)
    assert.match(pages[0], /Sheet: Sales.*Row 4: \["Country",null,"12.5"\]/)
    assert.match(pages[1], /Sheet: Teams.*Team/)
  } finally { globalThis.DOMParser = previous }
})
