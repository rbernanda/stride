import { execFile } from 'node:child_process'
import { createServer } from './http.js'
import { existsSync } from 'node:fs'
if (existsSync('.env') && process.env.STRIDE_TEST !== '1') process.loadEnvFile('.env')
const port = Number(process.env.PORT || 4380)
if (!Number.isInteger(port) || port < 1 || port > 65535)
  throw new Error('PORT must be between 1 and 65535')
const server = createServer()
server.listen(port, '127.0.0.1', () => {
  const home = 'http://127.0.0.1:' + port
  console.log('Stride is running at ' + home)
  if (process.argv.includes('--open') && process.platform === 'darwin') execFile('open', [home])
})
