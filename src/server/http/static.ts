import { readFile } from 'node:fs/promises'
import type { ServerResponse } from 'node:http'
import { sendJson } from './response.js'

const JS_BUNDLE_PATTERN = /^\/[A-Za-z0-9_-]+\.js$/
const LOCAL_INDEX_URL = new URL('../../client/index.html', import.meta.url)
const WEB_ROOT_URL = new URL('../../web/', import.meta.url)

function resolveAsset(pathname: string): { fileUrl: URL; contentType: string } | null {
  if (pathname === '/') {
    return { fileUrl: LOCAL_INDEX_URL, contentType: 'text/html; charset=utf-8' }
  }
  if (pathname === '/THIRD_PARTY_NOTICES.txt') {
    return {
      fileUrl: new URL('THIRD_PARTY_NOTICES.txt', WEB_ROOT_URL),
      contentType: 'text/plain; charset=utf-8',
    }
  }
  if (pathname === '/style.css') {
    return {
      fileUrl: new URL('style.css', WEB_ROOT_URL),
      contentType: 'text/css; charset=utf-8',
    }
  }
  if (JS_BUNDLE_PATTERN.test(pathname)) {
    return {
      fileUrl: new URL(pathname.slice(1), WEB_ROOT_URL),
      contentType: 'text/javascript; charset=utf-8',
    }
  }
  return null
}

export async function serveStaticAsset(pathname: string, res: ServerResponse): Promise<void> {
  const asset = resolveAsset(pathname)
  if (!asset) {
    sendJson(res, {}, 404)
    return
  }

  try {
    const content = await readFile(asset.fileUrl)
    res.setHeader('Content-Type', asset.contentType)
    res.end(content)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      sendJson(res, {}, 404)
      return
    }
    throw error
  }
}
