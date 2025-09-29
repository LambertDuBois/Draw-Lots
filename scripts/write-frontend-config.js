const fs = require('fs')
const path = require('path')

function getArg(name, def) {
  const i = process.argv.indexOf(`--${name}`)
  if (i >= 0 && process.argv[i + 1]) return process.argv[i + 1]
  return def
}

const network = getArg('network', 'localhost')
const deploymentsPath = path.join(__dirname, '..', 'deployments', `${network}.json`)
if (!fs.existsSync(deploymentsPath)) {
  console.error('Deployment file not found:', deploymentsPath)
  process.exit(1)
}

const { address } = JSON.parse(fs.readFileSync(deploymentsPath, 'utf8'))

const envPath = path.join(__dirname, '..', 'frontend', '.env')
let env = ''
if (fs.existsSync(envPath)) {
  env = fs.readFileSync(envPath, 'utf8')
}
const lines = env.split(/\r?\n/).filter(Boolean)
const kv = Object.fromEntries(lines.map(l => l.split('=')))
kv.VITE_CONTRACT_ADDRESS = address
kv.VITE_BACKEND_URL = kv.VITE_BACKEND_URL || 'http://localhost:3001'

const newEnv = Object.entries(kv).map(([k, v]) => `${k}=${v}`).join('\n') + '\n'
fs.writeFileSync(envPath, newEnv)
console.log('Wrote frontend .env with contract address:', address)


