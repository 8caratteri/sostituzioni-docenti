import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import Google from "next-auth/providers/google";
import { dbAll, dbGet, dbRun, getDb } from "./db";
import type { Role, SessionUser } from "./types";

const demoMode = process.env.AUTH_DEMO_MODE !== "false";

const DEMO_STAFF: SessionUser[] = [
  {
    id: "segreteria-demo",
    email: "segreteria@demo.local",
    name: "Segreteria Demo",
    role: "segreteria",
  },
  {
    id: "vicepreside-demo",
    email: "vicepreside@demo.local",
    name: "Vicepreside Demo",
    role: "vicepreside",
  },
  {
    id: "dirigente-demo",
    email: "dirigente@demo.local",
    name: "Dirigente Demo",
    role: "dirigente",
  },
];

async function findOrCreateGoogleUser(
  email: string,
  name: string
): Promise<SessionUser> {
  const existing = await dbGet<SessionUser>(
    `SELECT id, email, name, role FROM users WHERE email = ?`,
    [email]
  );
  if (existing) return existing;

  const id = `google-${Buffer.from(email).toString("base64url").slice(0, 24)}`;
  await dbRun(
    `INSERT INTO users (id, email, name, role) VALUES (?, ?, ?, 'docente')`,
    [id, email, name || email]
  );
  return { id, email, name: name || email, role: "docente" };
}

const providers = [];

if (demoMode) {
  providers.push(
    Credentials({
      id: "demo",
      name: "Demo",
      credentials: {
        userId: { label: "Utente", type: "text" },
      },
      async authorize(credentials) {
        const userId = credentials?.userId as string | undefined;
        if (!userId) return null;
        const row = await dbGet<SessionUser>(
          `SELECT id, email, name, role FROM users WHERE id = ? AND active = 1`,
          [userId]
        );
        if (!row) return null;
        return {
          id: row.id,
          email: row.email,
          name: row.name,
          role: row.role,
        };
      },
    })
  );
}

if (process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET) {
  providers.push(
    Google({
      clientId: process.env.AUTH_GOOGLE_ID,
      clientSecret: process.env.AUTH_GOOGLE_SECRET,
    })
  );
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers,
  session: { strategy: "jwt" },
  pages: { signIn: "/login" },
  callbacks: {
    async signIn({ user, account }) {
      if (account?.provider === "google" && user.email) {
        const row = await findOrCreateGoogleUser(
          user.email,
          user.name || user.email
        );
        user.id = row.id;
        (user as { role?: Role }).role = row.role;
        user.name = row.name;
      }
      return true;
    },
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.role = (user as { role?: Role }).role;
        token.name = user.name;
        token.email = user.email;
      }
      if (!token.role && token.email) {
        const row = await dbGet<{ id: string; role: Role; name: string }>(
          `SELECT id, role, name FROM users WHERE email = ?`,
          [token.email as string]
        );
        if (row) {
          token.id = row.id;
          token.role = row.role;
          token.name = row.name;
        }
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        session.user.id = token.id as string;
        session.user.role = token.role as Role;
        session.user.name = (token.name as string) || session.user.name;
        session.user.email = (token.email as string) || session.user.email;
      }
      return session;
    },
  },
  trustHost: true,
});

export function getDemoStaff() {
  return DEMO_STAFF;
}

/** @deprecated use getDemoStaff + listDocenti */
export async function getDemoUsers() {
  await getDb();
  const docenti = await dbAll<SessionUser>(
    `SELECT id, email, name, role FROM users WHERE role = 'docente' AND active = 1 ORDER BY name`
  );
  return [...DEMO_STAFF, ...docenti];
}

export async function requireSession(): Promise<SessionUser> {
  const session = await auth();
  if (!session?.user?.id || !session.user.role) {
    throw new Error("Non autenticato");
  }
  return {
    id: session.user.id,
    email: session.user.email || "",
    name: session.user.name || "",
    role: session.user.role,
  };
}
