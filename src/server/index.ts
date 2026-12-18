import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { parsePort } from './config.js'
import { createServer } from './http/server.js'

if (existsSync('.env') && process.env.STRIDE_TEST !== '1') {
  process.loadEnvFile('.env')
}

const port = parsePort(process.env.PORT)
const server = createServer()

server.listen(port, '127.0.0.1', () => {
  const home = `http://127.0.0.1:${port}`
  console.log(`Stride is running at ${home}`)
  if (process.argv.includes('--open') && process.platform === 'darwin') {
    execFile('open', [home])
  }
})
