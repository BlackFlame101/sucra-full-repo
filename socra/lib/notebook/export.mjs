import HTMLtoDOCX from "@turbodocx/html-to-docx"
import Turndown from "turndown"
import { gfm } from "turndown-plugin-gfm"

const escape = value => String(value ?? "").replace(/[&<>"']/g, char =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char])

const tags = {
  paragraph: "p", bulletList: "ul", orderedList: "ol", taskList: "ul", taskItem: "li",
  listItem: "li", blockquote: "blockquote", table: "table", tableRow: "tr",
  tableHeader: "th", tableCell: "td",
}

export async function exportNote(format, title, doc, plainText, loadImage, origin) {
  if (format === "txt") return title + "\n\n" + plainText + "\n"
  async function render(node) {
    const attrs = node.attrs ?? {}
    if (node.type === "image") {
      const image = await loadImage(attrs.src)
      const mime = image.data[0] === 137 ? "image/png" : "image/jpeg"
      return '<p><img alt="' + escape(attrs.alt) + '" src="data:' + mime + ';base64,' +
        image.data.toString("base64") + '" width="' + Math.min(600, image.width) + '"></p>'
    }
    if (node.type === "text") {
      let html = escape(node.text)
      for (const mark of node.marks ?? []) {
        const tag = { bold: "strong", italic: "em", strike: "del", code: "code", underline: "u" }[mark.type]
        if (tag) html = "<" + tag + ">" + html + "</" + tag + ">"
        if (mark.type === "link" && /^(https?:|mailto:|\/(?!\/))/i.test(mark.attrs?.href ?? "")) {
          html = '<a href="' + escape(new URL(mark.attrs.href, origin).href) + '">' + html + "</a>"
        }
      }
      return html
    }
    if (node.type === "inlineMath") return "$" + escape(attrs.latex) + "$"
    if (node.type === "blockMath") return "<p>$$" + escape(attrs.latex) + "$$</p>"
    if (node.type === "hardBreak") return "<br>"
    if (node.type === "horizontalRule") return "<hr>"
    if (node.type === "codeBlock") return '<pre><code class="language-' + escape(attrs.language) + '">' +
      escape((node.content ?? []).map(child => child.text ?? "").join("")) + "</code></pre>"
    const children = []
    for (const child of node.content ?? []) children.push(await render(child))
    const tag = node.type === "heading" ? "h" + Math.max(1, Math.min(6, Number(attrs.level) || 1)) : tags[node.type]
    const content = children.join("")
    return tag ? "<" + tag + ">" + content + "</" + tag + ">" : content
  }
  const html = "<h1>" + escape(title) + "</h1>" + await render(doc)
  if (format === "docx") return new Uint8Array(await HTMLtoDOCX(html))
  const markdown = new Turndown({ headingStyle: "atx", codeBlockStyle: "fenced" })
  markdown.use(gfm)
  markdown.addRule("embeddedImage", {
    filter: "img",
    replacement: (_, node) => "![" + (node.getAttribute("alt") ?? "").replace(/[\[\]]/g, "") +
      "](" + node.getAttribute("src") + ")",
  })
  return markdown.turndown(html) + "\n"
}
