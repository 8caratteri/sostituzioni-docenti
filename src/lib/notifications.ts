import { dbExec, dbGet, dbRun } from "./db";
import type { Role } from "./types";

export type NavChannel = "elenco" | "mie-ore";

async function ensureNavSeenTable() {
  await dbExec(`
    CREATE TABLE IF NOT EXISTS nav_seen (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      channel TEXT NOT NULL,
      seen_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, channel)
    );
  `);
}

export async function getNavSeenAt(
  userId: string,
  channel: NavChannel
): Promise<string> {
  await ensureNavSeenTable();
  const row = await dbGet<{ seen_at: string }>(
    `SELECT seen_at FROM nav_seen WHERE user_id = ? AND channel = ?`,
    [userId, channel]
  );
  return row?.seen_at ?? "1970-01-01T00:00:00";
}

export async function markNavSeen(userId: string, channel: NavChannel) {
  await ensureNavSeenTable();
  await dbRun(
    `INSERT INTO nav_seen (user_id, channel, seen_at)
     VALUES (?, ?, datetime('now'))
     ON CONFLICT(user_id, channel) DO UPDATE SET seen_at = datetime('now')`,
    [userId, channel]
  );
}

export type NavBadges = { elenco: number; mieOre: number };

export async function getNavBadges(
  userId: string,
  role: Role
): Promise<NavBadges> {
  await ensureNavSeenTable();
  const elencoSeen = await getNavSeenAt(userId, "elenco");
  let elenco = 0;
  let mieOre = 0;

  if (role === "vicepreside") {
    const refusals = await dbGet<{ c: number }>(
      `SELECT COUNT(*) AS c FROM assignments
       WHERE status = 'refused' AND responded_at IS NOT NULL AND responded_at > ?`,
      [elencoSeen]
    );
    const proposte = await dbGet<{ c: number }>(
      `SELECT COUNT(*) AS c FROM proposte WHERE status = 'pending' AND created_at > ?`,
      [elencoSeen]
    );
    elenco = Number(refusals?.c ?? 0) + Number(proposte?.c ?? 0);
  }

  if (role === "dirigente") {
    const visti = await dbGet<{ c: number }>(
      `SELECT COUNT(*) AS c FROM slots WHERE visa_status = 'awaiting'`
    );
    elenco = Number(visti?.c ?? 0);
  }

  if (role === "docente") {
    const accetta = await dbGet<{ c: number }>(
      `SELECT COUNT(*) AS c
       FROM assignments a
       JOIN slots s ON s.id = a.slot_id
       WHERE a.docente_id = ?
         AND a.status = 'pending'
         AND a.is_ufficio = 0
         AND s.visa_status = 'approved'`,
      [userId]
    );
    mieOre = Number(accetta?.c ?? 0);
  }

  return { elenco, mieOre };
}

/** Badge Elenco per staff (vicepreside / dirigente). */
export async function navBadgeFor(role: Role, userId: string): Promise<number> {
  return (await getNavBadges(userId, role)).elenco;
}

/** Badge «Le mie ore» per docente (da Accettare). */
export async function countDocenteBadge(userId: string): Promise<number> {
  return (await getNavBadges(userId, "docente")).mieOre;
}
