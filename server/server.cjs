'use strict'
/*
 * Torneio de Sueca: servidor local para correr no portátil (Windows, Mac ou Linux).
 * - Serve a app e guarda os dados num ficheiro JSON ao lado do executável.
 * - O próprio portátil tem acesso total sem palavra-passe.
 * - Telemóveis na mesma rede Wi-Fi entram com a palavra-passe da organização.
 * - Atualizações em tempo real por Server-Sent Events (TV e telemóveis).
 * Sem dependências externas: só módulos do Node.
 */
const http = require('http')
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const os = require('os')
const { exec } = require('child_process')

const APP_ID = 'torneio-sueca'
const IS_PKG = !!process.pkg
const BASE_DIR = IS_PKG ? path.dirname(process.execPath) : process.cwd()
// Instalado (instalador do Windows deixa "instalado.txt" ao lado do .exe): dados em
// Documentos\Torneio de Sueca. Sem esse ficheiro (versão portátil): ao lado do .exe.
const INSTALLED = fs.existsSync(path.join(BASE_DIR, 'instalado.txt'))
function documentsDir() {
  const home = os.homedir()
  for (const d of [path.join(home, 'Documents'), path.join(home, 'Documentos'), path.join(home, 'OneDrive', 'Documents'), path.join(home, 'OneDrive', 'Documentos')]) {
    try { if (fs.statSync(d).isDirectory()) return d } catch {}
  }
  return home
}
const DATA_DIR = INSTALLED ? path.join(documentsDir(), 'Torneio de Sueca') : path.join(BASE_DIR, 'dados-torneio')
const DATA_FILE = path.join(DATA_DIR, 'dados.json')
const BACKUP_DIR = path.join(DATA_DIR, 'copias-de-seguranca')
const STATIC_DIR = path.join(__dirname, '..', 'dist-local')
const START_PORT = Number(process.env.PORT) || 3000
const MAX_BACKUPS = 40

// ---------------------------------------------------------------- dados
const empty = () => ({ tournaments: [], teams: [], matches: [], adjustments: [], config: { sessions: {} } })
let data = empty()
let dirtySinceBackup = false

function load() {
  fs.mkdirSync(BACKUP_DIR, { recursive: true })
  if (fs.existsSync(DATA_FILE)) {
    const raw = fs.readFileSync(DATA_FILE, 'utf8')
    try {
      data = { ...empty(), ...JSON.parse(raw) }
      data.config = { sessions: {}, ...(data.config || {}) }
    } catch (e) {
      const bad = path.join(DATA_DIR, `dados-danificado-${stamp()}.json`)
      fs.copyFileSync(DATA_FILE, bad)
      throw new Error(`O ficheiro de dados está danificado. Foi guardada uma cópia em ${bad}. ` +
        `Pode recuperar a última cópia de segurança da pasta ${BACKUP_DIR}.`)
    }
    backup('arranque')
  } else {
    persist()
  }
}

function stamp() {
  const d = new Date()
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}h${p(d.getMinutes())}m${p(d.getSeconds())}s`
}

function persist() {
  const tmp = `${DATA_FILE}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(data))
  fs.renameSync(tmp, DATA_FILE)
  dirtySinceBackup = true
}

function backup(reason) {
  if (!fs.existsSync(DATA_FILE)) return
  fs.copyFileSync(DATA_FILE, path.join(BACKUP_DIR, `dados_${stamp()}_${reason}.json`))
  dirtySinceBackup = false
  const files = fs.readdirSync(BACKUP_DIR).filter((f) => f.endsWith('.json')).sort()
  for (const f of files.slice(0, Math.max(0, files.length - MAX_BACKUPS))) fs.unlinkSync(path.join(BACKUP_DIR, f))
}
// Cópia de segurança a cada 10 minutos, se houver alterações.
setInterval(() => dirtySinceBackup && backup('auto'), 10 * 60 * 1000).unref()

const uid = () => crypto.randomUUID()
const sortTeams = (a, b) => a.code.length - b.code.length || a.code.localeCompare(b.code)
const byRoundTable = (a, b) => a.round - b.round || (a.tableNo ?? 999) - (b.tableNo ?? 999)
const publicTournament = (t) => t

// Operações (espelham a interface usada pela app no navegador)
const ops = {
  saveTournament(t) {
    let saved
    if (t.id && data.tournaments.some((x) => x.id === t.id)) {
      data.tournaments = data.tournaments.map((x) => (x.id === t.id ? (saved = { ...x, ...t }) : x))
    } else {
      saved = { isActive: false, ...t, id: uid(), createdAt: new Date().toISOString() }
      data.tournaments.push(saved)
    }
    if (saved.isActive) data.tournaments.forEach((x) => (x.isActive = x.id === saved.id))
    return saved
  },
  deleteTournament(id) {
    data.tournaments = data.tournaments.filter((x) => x.id !== id)
    data.teams = data.teams.filter((x) => x.tournamentId !== id)
    data.matches = data.matches.filter((x) => x.tournamentId !== id)
    data.adjustments = data.adjustments.filter((x) => x.tournamentId !== id)
  },
  saveTeam(team) {
    let saved
    if (team.id) data.teams = data.teams.map((x) => (x.id === team.id ? (saved = { ...x, ...team }) : x))
    else data.teams.push((saved = { paid: false, ...team, id: uid() }))
    return saved
  },
  saveTeams(list) {
    const saved = (list || []).map((t) => ({ paid: false, ...t, id: uid() }))
    data.teams.push(...saved)
    return saved
  },
  deleteTeam(id) {
    data.teams = data.teams.filter((x) => x.id !== id)
    data.matches = data.matches.filter((m) => m.homeId !== id && m.awayId !== id)
    data.adjustments = data.adjustments.filter((a) => a.teamId !== id)
  },
  replaceMatches(tid, list) {
    data.matches = data.matches.filter((m) => m.tournamentId !== tid)
    data.matches.push(...(list || []).map((m) => ({
      homePoints: null, awayPoints: null, updatedAt: null, updatedBy: null,
      ...m, id: uid(), tournamentId: tid,
    })))
  },
  saveMatchResult(id, homePoints, awayPoints, by) {
    const ok = (v) => v === null || (Number.isInteger(v) && v >= 0)
    if (!ok(homePoints) || !ok(awayPoints) || (homePoints === null) !== (awayPoints === null)) {
      throw Object.assign(new Error('Resultado inválido.'), { status: 400 })
    }
    data.matches = data.matches.map((m) =>
      m.id === id ? { ...m, homePoints, awayPoints, updatedAt: new Date().toISOString(), updatedBy: by || null } : m)
  },
  saveAdjustment(a) {
    data.adjustments.push({ ...a, id: uid(), createdAt: new Date().toISOString() })
  },
  deleteAdjustment(id) {
    data.adjustments = data.adjustments.filter((x) => x.id !== id)
  },
}

// ---------------------------------------------------------------- autenticação
const LOCAL = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])
const isLocal = (req) => LOCAL.has(req.socket.remoteAddress)
const hashPassword = (pw, salt) => crypto.scryptSync(String(pw), salt, 32).toString('hex')

function sessionOf(req) {
  const m = /^Bearer (.+)$/.exec(req.headers.authorization || '')
  return m ? data.config.sessions[m[1]] : null
}
function userOf(req) {
  if (isLocal(req)) return { email: 'Portátil', local: true }
  const s = sessionOf(req)
  return s ? { email: s.name || 'Organização', local: false } : null
}

// ---------------------------------------------------------------- tempo real
const clients = new Set()
function broadcast() {
  for (const res of clients) res.write('data: change\n\n')
}
setInterval(() => { for (const res of clients) res.write(': ping\n\n') }, 25000).unref()

// ---------------------------------------------------------------- rede
function lanAddresses() {
  const out = []
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal) out.push(a.address)
  }
  // Redes domésticas típicas primeiro
  return out.sort((a, b) => Number(!/^192\.168\./.test(a)) - Number(!/^192\.168\./.test(b)))
}

// ---------------------------------------------------------------- HTTP
function send(res, status, body) {
  const json = JSON.stringify(body)
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(json)
}

function readBody(req, limit = 20 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (c) => {
      size += c.length
      if (size > limit) {
        reject(Object.assign(new Error('Pedido demasiado grande.'), { status: 413 }))
        req.destroy()
      } else chunks.push(c)
    })
    req.on('end', () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {})
      } catch {
        reject(Object.assign(new Error('Pedido inválido.'), { status: 400 }))
      }
    })
    req.on('error', reject)
  })
}

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.webp': 'image/webp',
}

function serveStatic(req, res, pathname) {
  let file = path.normalize(path.join(STATIC_DIR, decodeURIComponent(pathname)))
  if (!file.startsWith(STATIC_DIR)) return send(res, 403, { error: 'Proibido' })
  let exists = false
  try { exists = fs.statSync(file).isFile() } catch {}
  if (!exists) file = path.join(STATIC_DIR, 'index.html') // rotas da app (SPA)
  const ext = path.extname(file)
  const immutable = pathname.startsWith('/assets/')
  res.writeHead(200, {
    'Content-Type': TYPES[ext] || 'application/octet-stream',
    'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
  })
  fs.createReadStream(file).pipe(res)
}

async function handle(req, res) {
  const url = new URL(req.url, 'http://x')
  const p = url.pathname
  if (!p.startsWith('/api/')) return serveStatic(req, res, p)

  if (req.method === 'GET' && p === '/api/info') {
    return send(res, 200, {
      app: APP_ID, port: server.address().port, addresses: lanAddresses(), hasPassword: !!data.config.passwordHash, isLocal: isLocal(req),
      dataDir: isLocal(req) ? DATA_DIR : undefined,
    })
  }
  if (req.method === 'POST' && p === '/api/open-data-dir') {
    if (!isLocal(req)) return send(res, 403, { error: 'Só no próprio portátil.' })
    const cmd = process.platform === 'win32' ? `explorer "${DATA_DIR}"` : process.platform === 'darwin' ? `open "${DATA_DIR}"` : `xdg-open "${DATA_DIR}"`
    exec(cmd, () => {})
    return send(res, 200, { ok: true })
  }
  if (req.method === 'GET' && p === '/api/me') return send(res, 200, { user: userOf(req) })

  if (req.method === 'POST' && p === '/api/login') {
    const { password, name } = await readBody(req)
    if (!data.config.passwordHash) return send(res, 400, { error: 'Ainda não foi definida a palavra-passe. Defina-a no portátil, na gestão.' })
    if (hashPassword(password || '', data.config.salt) !== data.config.passwordHash) {
      await new Promise((r) => setTimeout(r, 600))
      return send(res, 401, { error: 'Palavra-passe errada.' })
    }
    const token = crypto.randomBytes(24).toString('hex')
    data.config.sessions[token] = { name: String(name || '').trim().slice(0, 40) || 'Organização', createdAt: new Date().toISOString() }
    persist()
    return send(res, 200, { token })
  }
  if (req.method === 'POST' && p === '/api/logout') {
    const m = /^Bearer (.+)$/.exec(req.headers.authorization || '')
    if (m && data.config.sessions[m[1]]) {
      delete data.config.sessions[m[1]]
      persist()
    }
    return send(res, 200, { ok: true })
  }
  if (req.method === 'POST' && p === '/api/password') {
    if (!isLocal(req)) return send(res, 403, { error: 'A palavra-passe só pode ser mudada no próprio portátil.' })
    const { password } = await readBody(req)
    if (!password || String(password).length < 4) return send(res, 400, { error: 'Use pelo menos 4 caracteres.' })
    data.config.salt = crypto.randomBytes(16).toString('hex')
    data.config.passwordHash = hashPassword(password, data.config.salt)
    data.config.sessions = {} // quem estava ligado tem de voltar a entrar
    persist()
    return send(res, 200, { ok: true })
  }

  if (req.method === 'GET' && p === '/api/tournaments') {
    return send(res, 200, { tournaments: [...data.tournaments].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(publicTournament) })
  }
  const tm = /^\/api\/tournaments\/([^/]+)$/.exec(p)
  if (req.method === 'GET' && tm) {
    const tid = decodeURIComponent(tm[1])
    const t = data.tournaments.find((x) => x.id === tid)
    return send(res, 200, {
      tournament: t || null,
      teams: data.teams.filter((x) => x.tournamentId === tid).sort(sortTeams),
      matches: data.matches.filter((x) => x.tournamentId === tid).sort(byRoundTable),
      adjustments: data.adjustments.filter((x) => x.tournamentId === tid),
    })
  }

  if (req.method === 'GET' && p === '/api/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' })
    res.write('retry: 2000\n\n')
    clients.add(res)
    req.on('close', () => clients.delete(res))
    return
  }

  if (req.method === 'POST' && p === '/api/op') {
    if (!userOf(req)) return send(res, 401, { error: 'Sessão terminada. Volte a entrar na gestão.' })
    const { op, args } = await readBody(req)
    if (!Object.prototype.hasOwnProperty.call(ops, op)) return send(res, 400, { error: 'Operação desconhecida.' })
    const result = ops[op](...(Array.isArray(args) ? args : []))
    persist()
    broadcast()
    return send(res, 200, { result: result ?? null })
  }

  if (req.method === 'GET' && p === '/api/backup') {
    if (!userOf(req)) return send(res, 401, { error: 'Sem autorização.' })
    const { config, ...rest } = data
    res.writeHead(200, {
      'Content-Type': 'application/json',
      'Content-Disposition': `attachment; filename="torneio-sueca_copia_${stamp()}.json"`,
    })
    return res.end(JSON.stringify(rest))
  }

  send(res, 404, { error: 'Não encontrado.' })
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((err) => {
    if (!res.headersSent) send(res, err.status || 500, { error: err.message || 'Erro interno.' })
  })
})

// ---------------------------------------------------------------- arranque
function openBrowser(url) {
  if (process.env.NO_BROWSER) return
  const cmd = process.platform === 'win32' ? `start "" "${url}"` : process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`
  exec(cmd, () => {})
}

function banner(port) {
  const ips = lanAddresses()
  const line = '='.repeat(64)
  console.log(`\n${line}\n  TORNEIO DE SUECA está a funcionar\n${line}\n`)
  console.log(`  Neste portátil:      http://localhost:${port}`)
  if (ips.length) {
    console.log(`  Telemóveis e outros aparelhos na mesma rede Wi-Fi:`)
    for (const ip of ips) console.log(`                       http://${ip}:${port}`)
  } else {
    console.log('  (Sem ligação de rede: só funciona neste portátil.)')
  }
  console.log(`\n  Dados guardados em:  ${DATA_DIR}`)
  console.log(`\n  NÃO FECHE ESTA JANELA enquanto o torneio estiver a decorrer.`)
  console.log(`  Para desligar a app, feche esta janela.\n${line}\n`)
}

function isOurServer(port) {
  return new Promise((resolve) => {
    http.get({ host: '127.0.0.1', port, path: '/api/info', timeout: 1500 }, (res) => {
      let body = ''
      res.on('data', (c) => (body += c))
      res.on('end', () => {
        try { resolve(JSON.parse(body).app === APP_ID) } catch { resolve(false) }
      })
    }).on('error', () => resolve(false)).on('timeout', function () { this.destroy(); resolve(false) })
  })
}

function listen(port, attempts = 0) {
  server.once('error', async (err) => {
    if (err.code === 'EADDRINUSE' && attempts < 10) {
      if (await isOurServer(port)) {
        console.log('\nA app já está aberta noutra janela. Vou abrir o navegador.')
        openBrowser(`http://localhost:${port}/admin`)
        setTimeout(() => process.exit(0), 4000)
        return
      }
      listen(port + 1, attempts + 1)
    } else fatal(err)
  })
  server.listen(port, '0.0.0.0', () => {
    banner(port)
    openBrowser(`http://localhost:${port}/admin`)
  })
}

function fatal(err) {
  console.error(`\nERRO: ${err.message}\n`)
  console.error('Esta janela fecha dentro de 2 minutos.')
  setTimeout(() => process.exit(1), 120000)
}

function shutdown() {
  try { if (dirtySinceBackup) backup('fecho') } catch {}
  process.exit(0)
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
process.on('SIGHUP', shutdown)

try {
  if (!fs.existsSync(path.join(STATIC_DIR, 'index.html'))) {
    throw new Error(`Não encontrei a app em ${STATIC_DIR}. Corra primeiro "npm run build:local".`)
  }
  load()
  listen(START_PORT)
} catch (err) {
  fatal(err)
}
