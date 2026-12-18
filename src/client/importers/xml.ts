export function getElementsByTag(node: Document | Element, tagName: string): Element[] {
  return Array.from(node.getElementsByTagNameNS('*', tagName))
}

export function readTagText(node: Element, tagName: string): string | undefined {
  return getElementsByTag(node, tagName)[0]?.textContent?.trim()
}

export function extractIsoDate(value: string | undefined): string {
  if (!value) throw new Error('Missing workout date.')
  return value.slice(0, 10)
}

export function parseSafeXml(source: string): Document {
  if (/<!DOCTYPE|<!ENTITY/i.test(source)) {
    throw new Error('Unsupported XML declarations.')
  }
  const doc = new DOMParser().parseFromString(source, 'application/xml')
  if (getElementsByTag(doc, 'parsererror').length) {
    throw new Error('Invalid workout XML.')
  }
  return doc
}
