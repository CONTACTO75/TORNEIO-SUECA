import { withDefaults } from './defaults'

// Modo portátil: a app fala com o servidor local (server/server.cjs).
const TOKEN_KEY = 'torneio-sueca:token'
const getToken = () => {
  try {
    return localStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
}
const setToken = (t) => {
  try {
    t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY)
  } catch {
    /* navegador sem armazenamento: a sessão dura até fechar a página */
  }
}

async function api(method, url, body) {
  const token = getToken()
  let res
  try {
    res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new Error('Sem ligação ao portátil. Confirme que está na mesma rede Wi-Fi e que a app está aberta no portátil.')
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw Object.assign(new Error(data.error || `Erro ${res.status}`), { status: res.status })
  return data
}

const norm = (t) => (t ? { ...t, settings: withDefaults(t.settings) } : null)

const authListeners = new Set()
const changeListeners = new Set()
let source = null
function ensureEvents() {
  if (source) return
  source = new EventSource('/api/events')
  source.onmessage = () => changeListeners.forEach((f) => f())
  // Depois de uma falha de rede, recarrega tudo ao voltar a ligar.
  source.onopen = () => changeListeners.forEach((f) => f())
}

export function createServerDb() {
  const op = (name, ...args) => api('POST', '/api/op', { op: name, args }).then((r) => r.result)
  const me = () => api('GET', '/api/me').then((r) => r.user).catch(() => null)
  return {
    mode: 'server',
    auth: {
      getUser: me,
      async signIn(name, password) {
        const r = await api('POST', '/api/login', { name, password })
        setToken(r.token)
        const u = await me()
        authListeners.forEach((f) => f(u))
        return u
      },
      async signOut() {
        await api('POST', '/api/logout').catch(() => {})
        setToken(null)
        authListeners.forEach((f) => f(null))
      },
      onChange(cb) {
        authListeners.add(cb)
        return () => authListeners.delete(cb)
      },
    },
    info: () => api('GET', '/api/info'),
    setPassword: (password) => api('POST', '/api/password', { password }),
    openDataDir: () => api('POST', '/api/open-data-dir'),

    listTournaments: () => api('GET', '/api/tournaments').then((r) => r.tournaments.map(norm)),
    loadAll: (tid) =>
      api('GET', `/api/tournaments/${encodeURIComponent(tid)}`).then((d) => ({ ...d, tournament: norm(d.tournament) })),
    saveTournament: (t) => op('saveTournament', t).then(norm),
    deleteTournament: (id) => op('deleteTournament', id),
    saveTeam: (t) => op('saveTeam', t),
    saveTeams: (list) => op('saveTeams', list),
    deleteTeam: (id) => op('deleteTeam', id),
    replaceMatches: (tid, list) => op('replaceMatches', tid, list),
    saveMatchResult: (id, h, a, by) => op('saveMatchResult', id, h, a, by),
    saveAdjustment: (a) => op('saveAdjustment', a),
    deleteAdjustment: (id) => op('deleteAdjustment', id),

    subscribe(_tid, cb) {
      ensureEvents()
      changeListeners.add(cb)
      return () => changeListeners.delete(cb)
    },
  }
}
