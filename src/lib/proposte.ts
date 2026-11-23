import { dbAll, dbGet, dbRun } from "./db";
import { listCandidatiForSlot } from "./candidati";
import { assignTeacher } from "./slots";
import type { SessionUser } from "./types";

export type PropostaListItem = {
  id: number;
  slot_id: number;
  docente_id: string;
  docente_name: string;
  status: string;
  created_at: string;
};

export async function listProposteForSlot(
  slotId: number
): Promise<PropostaListItem[]> {
  return dbAll<PropostaListItem>(
    `SELECT p.*, u.name AS docente_name
     FROM proposte p
     JOIN users u ON u.id = p.docente_id
     WHERE p.status = 'pending' AND p.slot_id = ?
     ORDER BY p.created_at ASC`,
    [slotId]
  );
}

export async function listPendingProposteBySlots(slotIds: number[]) {
  const map = new Map<number, PropostaListItem[]>();
  if (slotIds.length === 0) return map;
  const placeholders = slotIds.map(() => "?").join(",");
  const rows = await dbAll<PropostaListItem>(
    `SELECT p.*, u.name AS docente_name
     FROM proposte p
     JOIN users u ON u.id = p.docente_id
     WHERE p.status = 'pending' AND p.slot_id IN (${placeholders})
     ORDER BY p.created_at ASC`,
    slotIds
  );
  for (const r of rows) {
    const list = map.get(r.slot_id) || [];
    list.push(r);
    map.set(r.slot_id, list);
  }
  return map;
}

export async function teacherHasPendingProposta(
  slotId: number,
  docenteId: string
) {
  const row = await dbGet<{ id: number }>(
    `SELECT id FROM proposte WHERE slot_id = ? AND docente_id = ? AND status = 'pending'`,
    [slotId, docenteId]
  );
  return !!row;
}

export async function teacherPropose(slotId: number, docenteId: string) {
  const slot = await dbGet<{
    id: number;
    sede_id: number | null;
    fascia: "mattina" | "pomeriggio";
    date: string;
    ora: number;
  }>(`SELECT * FROM slots WHERE id = ?`, [slotId]);
  if (!slot) throw new Error("Slot non trovato");

  const active = await dbGet<{ id: number }>(
    `SELECT id FROM assignments WHERE slot_id = ? AND status IN ('pending','confirmed')`,
    [slotId]
  );
  if (active) throw new Error("Slot già assegnato");

  const candidati = await listCandidatiForSlot({
    sede_id: slot.sede_id,
    fascia: slot.fascia,
    date: slot.date,
    ora: slot.ora,
  });
  const ok = candidati.some((c) => c.id === docenteId && c.available);
  if (!ok) {
    throw new Error("Non risulti disponibile per questo plesso, giorno e ora");
  }

  const existing = await dbGet<{ id: number; status: string }>(
    `SELECT id, status FROM proposte WHERE slot_id = ? AND docente_id = ?`,
    [slotId, docenteId]
  );

  if (existing?.status === "pending") return;
  if (existing) {
    await dbRun(
      `UPDATE proposte SET status = 'pending', created_at = datetime('now') WHERE id = ?`,
      [existing.id]
    );
  } else {
    await dbRun(
      `INSERT INTO proposte (slot_id, docente_id, status) VALUES (?, ?, 'pending')`,
      [slotId, docenteId]
    );
  }
}

export async function acceptProposta(propostaId: number, actor: SessionUser) {
  const p = await dbGet<{
    id: number;
    slot_id: number;
    docente_id: string;
    status: string;
  }>(`SELECT * FROM proposte WHERE id = ?`, [propostaId]);
  if (!p || p.status !== "pending") {
    throw new Error("Proposta non più in attesa");
  }
  await assignTeacher({
    slotId: p.slot_id,
    docenteId: p.docente_id,
    actor,
    allowOutsideDisponibilita: true,
  });
  await dbRun(`UPDATE proposte SET status = 'accepted' WHERE id = ?`, [
    propostaId,
  ]);
  await dbRun(
    `UPDATE proposte SET status = 'rejected' WHERE slot_id = ? AND status = 'pending'`,
    [p.slot_id]
  );
}

export async function rejectProposta(propostaId: number, actor: SessionUser) {
  void actor;
  const p = await dbGet<{ status: string }>(
    `SELECT * FROM proposte WHERE id = ?`,
    [propostaId]
  );
  if (!p || p.status !== "pending") {
    throw new Error("Proposta non più in attesa");
  }
  await dbRun(`UPDATE proposte SET status = 'rejected' WHERE id = ?`, [
    propostaId,
  ]);
}
