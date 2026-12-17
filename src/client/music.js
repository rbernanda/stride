import { render } from './render.js'
self.onmessage = ({ data: { p, voices } }) => {
  const out = render(p, voices, (text) => self.postMessage(text))
  self.postMessage(out, [out])
}
