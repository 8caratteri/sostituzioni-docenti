import type { InStatement } from "@libsql/client";
import { dbAll, dbBatch, dbGet, dbRun } from "./db";
import { setOreRecupero } from "./pagamento";
import type { ClasseRow, Fascia, SedeRow, UserRow } from "./types";

export async function listSedi(): Promise<SedeRow[]> {
  return dbAll<SedeRow>(`SELECT * FROM sedi ORDER BY name COLLATE NOCASE`);
}

export async function listClassi(
  sedeId?: number
): Promise<(ClasseRow & { sede_name?: string })[]> {
  if (sedeId) {
    return dbAll<ClasseRow & { sede_name?: string }>(
      `SELECT c.*, s.name AS sede_name FROM classi c
       JOIN sedi s ON s.id = c.sede_id
       WHERE c.sede_id = ?
       ORDER BY c.fascia, c.name`,
      [sedeId]
    );
  }
  return dbAll<ClasseRow & { sede_name?: string }>(
    `SELECT c.*, s.name AS sede_name FROM classi c
     JOIN sedi s ON s.id = c.sede_id
     ORDER BY s.name, c.fascia, c.name`
  );
}

export async function addSede(
  name: string,
  fasciaDefault: Fascia | "mista" = "mattina"
) {
  await dbRun(`INSERT INTO sedi (name, fascia_default) VALUES (?, ?)`, [
    name.trim(),
    fasciaDefault,
  ]);
}

export async function deleteSede(id: number) {
  await dbRun(`DELETE FROM sedi WHERE id = ?`, [id]);
}

export async function addClasse(name: string, sedeId: number, fascia: Fascia) {
  await dbRun(`INSERT INTO classi (name, sede_id, fascia) VALUES (?, ?, ?)`, [
    name.trim(),
    sedeId,
    fascia,
  ]);
}

export async function deleteClasse(id: number) {
  await dbRun(`DELETE FROM classi WHERE id = ?`, [id]);
}

export async function listDocenti(opts?: {
  includeInactive?: boolean;
}): Promise<UserRow[]> {
  if (opts?.includeInactive) {
    return dbAll<UserRow>(
      `SELECT * FROM users WHERE role = 'docente' ORDER BY name COLLATE NOCASE`
    );
  }
  return dbAll<UserRow>(
    `SELECT * FROM users WHERE role = 'docente' AND active = 1 ORDER BY name COLLATE NOCASE`
  );
}

export async function getDocente(id: string): Promise<UserRow | undefined> {
  return dbGet<UserRow>(
    `SELECT * FROM users WHERE id = ? AND role = 'docente'`,
    [id]
  );
}

export type PlessoWithClassi = SedeRow & {
  classi: (ClasseRow & { sede_name?: string })[];
};

export async function listPlessiNested(): Promise<PlessoWithClassi[]> {
  const [sedi, classi] = await Promise.all([listSedi(), listClassi()]);
  return sedi.map((s) => ({
    ...s,
    classi: classi.filter((c) => c.sede_id === s.id),
  }));
}

export async function listDisponibilitaOre(userId: string) {
  return dbAll<{
    sede_id: number;
    fascia: Fascia;
    weekday: number;
    ora: number;
  }>(
    `SELECT sede_id, fascia, weekday, ora FROM disponibilita_ore WHERE user_id = ?`,
    [userId]
  );
}

export async function setDisponibilitaOre(
  userId: string,
  cells: {
    sede_id: number;
    fascia: Fascia;
    weekday: number;
    ora: number;
  }[]
) {
  const statements: InStatement[] = [
    {
      sql: `DELETE FROM disponibilita_ore WHERE user_id = ?`,
      args: [userId],
    },
    ...cells.map((c) => ({
      sql: `INSERT INTO disponibilita_ore (user_id, sede_id, fascia, weekday, ora)
            VALUES (?, ?, ?, ?, ?)`,
      args: [userId, c.sede_id, c.fascia, c.weekday, c.ora],
    })),
  ];
  await dbBatch(statements);
}

export async function addDocente(name: string, email: string | null) {
  const id =
    name
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || `docente-${Date.now()}`;
  const mail = email?.trim() || `${id}@demo.local`;
  await dbRun(
    `INSERT INTO users (id, email, name, role) VALUES (?, ?, ?, 'docente')`,
    [id, mail, name.trim()]
  );
  await setOreRecupero(id, 0);
  return id;
}

export async function deleteDocente(id: string) {
  await dbRun(`UPDATE users SET active = 0 WHERE id = ? AND role = 'docente'`, [
    id,
  ]);
}

export async function listDisponibilitaFor(userId: string) {
  return dbAll<{
    id: number;
    user_id: string;
    sede_id: number;
    fascia: Fascia;
    weekday: number;
    ora: number;
    sede_name: string;
  }>(
    `SELECT d.*, s.name AS sede_name
     FROM disponibilita_ore d
     JOIN sedi s ON s.id = d.sede_id
     WHERE d.user_id = ?
     ORDER BY s.name, d.fascia, d.weekday, d.ora`,
    [userId]
  );
}

export async function toggleDisponibilitaCell(input: {
  userId: string;
  sedeId: number;
  fascia: Fascia;
  weekday: number;
  ora: number;
}) {
  const existing = await dbGet<{ id: number }>(
    `SELECT id FROM disponibilita_ore
     WHERE user_id = ? AND sede_id = ? AND fascia = ? AND weekday = ? AND ora = ?`,
    [input.userId, input.sedeId, input.fascia, input.weekday, input.ora]
  );
  if (existing) {
    await dbRun(`DELETE FROM disponibilita_ore WHERE id = ?`, [existing.id]);
    return false;
  }
  await dbRun(
    `INSERT INTO disponibilita_ore (user_id, sede_id, fascia, weekday, ora)
     VALUES (?, ?, ?, ?, ?)`,
    [input.userId, input.sedeId, input.fascia, input.weekday, input.ora]
  );
  return true;
}
