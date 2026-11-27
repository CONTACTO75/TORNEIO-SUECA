import { db } from './db'

const FORMAT = 'torneio-sueca'

/** Guarda o torneio completo num ficheiro .json (para passar entre o site e o portátil). */
export function downloadTournamentFile({ tournament, teams, matches, adjustments }) {
  const payload = {
    format: FORMAT,
    version: 1,
    exportedAt: new Date().toISOString(),
    tournament: { name: tournament.name, settings: tournament.settings },
    teams: teams.map(({ tournamentId, ...t }) => t),
    matches: matches.map(({ tournamentId, ...m }) => m),
    adjustments: adjustments.map(({ tournamentId, ...a }) => a),
  }
  const blob = new Blob([JSON.stringify(payload, null, 1)], { type: 'application/json' })
  const a = document.createElement('a')
  const safe = tournament.name.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'torneio'
  a.href = URL.createObjectURL(blob)
  a.download = `${safe}.torneio.json`
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}

/** Cria um torneio novo a partir de um ficheiro exportado. Devolve o id. */
export async function importTournamentFile(file) {
  let p
  try {
    p = JSON.parse(await file.text())
  } catch {
    throw new Error('Este ficheiro não é um torneio válido.')
  }
  if (p?.format !== FORMAT || !p.tournament) throw new Error('Este ficheiro não é um torneio exportado por esta app.')

  const t = await db.saveTournament({ name: p.tournament.name, settings: p.tournament.settings || {}, isActive: false })
  const created = await db.saveTeams(
    (p.teams || []).map(({ id, ...team }) => ({ ...team, tournamentId: t.id })),
  )
  const byCode = Object.fromEntries(created.map((x) => [x.code, x.id]))
  const oldToNew = Object.fromEntries((p.teams || []).map((x) => [x.id, byCode[x.code]]))
  await db.replaceMatches(
    t.id,
    (p.matches || [])
      .filter((m) => oldToNew[m.homeId])
      .map((m) => ({
        round: m.round,
        tableNo: m.tableNo ?? null,
        homeId: oldToNew[m.homeId],
        awayId: m.awayId ? oldToNew[m.awayId] ?? null : null,
        homePoints: m.homePoints ?? null,
        awayPoints: m.awayPoints ?? null,
        updatedBy: m.updatedBy ?? null,
      })),
  )
  for (const a of p.adjustments || []) {
    if (oldToNew[a.teamId]) {
      await db.saveAdjustment({ tournamentId: t.id, teamId: oldToNew[a.teamId], round: a.round ?? null, points: a.points, reason: a.reason || '' })
    }
  }
  return t.id
}
