import { dbGet, dbRun } from "./db";
import type { BudgetRow } from "./types";

export async function getBudget(): Promise<BudgetRow> {
  const row = await dbGet<BudgetRow>("SELECT * FROM budget WHERE id = 1");
  if (!row) throw new Error("Budget non inizializzato");
  return row;
}

export async function updateBudget(totalEur: number, tariffEur: number) {
  await dbRun(
    `UPDATE budget SET total_eur = ?, tariff_eur = ?, updated_at = datetime('now') WHERE id = 1`,
    [totalEur, tariffEur]
  );
}

/** Solo assegnazioni a pagamento (non recupero). */
const PAID = `a.status IN ('pending', 'confirmed') AND a.is_recupero = 0`;

export async function getImpegnoEur(): Promise<number> {
  const row = await dbGet<{ totale: number }>(
    `SELECT COALESCE(SUM(s.importo_eur), 0) AS totale
     FROM assignments a JOIN slots s ON s.id = a.slot_id
     WHERE ${PAID}`
  );
  return Number(row?.totale ?? 0);
}

export async function getDovutoEur(): Promise<number> {
  const row = await dbGet<{ totale: number }>(
    `SELECT COALESCE(SUM(s.importo_eur), 0) AS totale
     FROM assignments a JOIN slots s ON s.id = a.slot_id
     WHERE a.status = 'confirmed' AND a.is_recupero = 0`
  );
  return Number(row?.totale ?? 0);
}

export async function getPendingEur(): Promise<number> {
  const row = await dbGet<{ totale: number }>(
    `SELECT COALESCE(SUM(s.importo_eur), 0) AS totale
     FROM assignments a JOIN slots s ON s.id = a.slot_id
     WHERE a.status = 'pending' AND a.is_recupero = 0`
  );
  return Number(row?.totale ?? 0);
}

export async function getBudgetSummary() {
  const [budget, impegnato, dovuto, pending] = await Promise.all([
    getBudget(),
    getImpegnoEur(),
    getDovutoEur(),
    getPendingEur(),
  ]);
  return {
    totale: budget.total_eur,
    tariffa: budget.tariff_eur,
    impegnato,
    dovuto,
    pending,
    residuo: budget.total_eur - impegnato,
  };
}

export async function canAfford(
  importo: number,
  excludeAssignmentId?: number
): Promise<boolean> {
  const budget = await getBudget();
  let sql = `SELECT COALESCE(SUM(s.importo_eur), 0) AS totale
             FROM assignments a JOIN slots s ON s.id = a.slot_id
             WHERE ${PAID}`;
  const params: number[] = [];
  if (excludeAssignmentId) {
    sql += ` AND a.id != ?`;
    params.push(excludeAssignmentId);
  }
  const row = await dbGet<{ totale: number }>(sql, params);
  return Number(row?.totale ?? 0) + importo <= budget.total_eur + 1e-9;
}
