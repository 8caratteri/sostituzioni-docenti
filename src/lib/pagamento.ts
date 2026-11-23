import { dbGet, dbRun } from "./db";
import { getBudget } from "./budget";

export async function getOreRecupero(userId: string): Promise<number> {
  const row = await dbGet<{ ore: number }>(
    `SELECT ore FROM recuperi WHERE user_id = ?`,
    [userId]
  );
  return Number(row?.ore ?? 0);
}

export async function setOreRecupero(userId: string, ore: number) {
  const n = Math.max(0, Number(ore) || 0);
  await dbRun(
    `INSERT INTO recuperi (user_id, ore, updated_at) VALUES (?, ?, datetime('now'))
     ON CONFLICT(user_id) DO UPDATE SET ore = excluded.ore, updated_at = datetime('now')`,
    [userId, n]
  );
}

/** Decide se l'assegnazione è recupero (0 €) o a pagamento. */
export async function resolvePagamento(docenteId: string): Promise<{
  isRecupero: boolean;
  importoEur: number;
}> {
  const ore = await getOreRecupero(docenteId);
  if (ore > 0) {
    return { isRecupero: true, importoEur: 0 };
  }
  const budget = await getBudget();
  return { isRecupero: false, importoEur: budget.tariff_eur };
}

/** Scala 1 ora di recupero all'assegnazione. */
export async function consumeRecupero(docenteId: string): Promise<void> {
  const ore = await getOreRecupero(docenteId);
  if (ore <= 0) return;
  await dbRun(
    `UPDATE recuperi SET ore = ?, updated_at = datetime('now') WHERE user_id = ?`,
    [Math.max(0, ore - 1), docenteId]
  );
}

/** Restituisce l'ora di recupero se l'assegnazione era un recupero. */
export async function restoreRecupero(
  docenteId: string,
  wasRecupero: boolean
): Promise<void> {
  if (!wasRecupero) return;
  const ore = await getOreRecupero(docenteId);
  await dbRun(
    `INSERT INTO recuperi (user_id, ore, updated_at) VALUES (?, ?, datetime('now'))
     ON CONFLICT(user_id) DO UPDATE SET ore = ?, updated_at = datetime('now')`,
    [docenteId, ore + 1, ore + 1]
  );
}

export function effectiveImporto(
  slotImporto: number,
  isRecupero: number | boolean | null | undefined
): number {
  if (isRecupero) return 0;
  return slotImporto;
}
