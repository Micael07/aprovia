import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

const g = globalThis as typeof globalThis & { __aprovia_pool?: Pool };

function makePool(): Pool {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL não definida (veja .env.example)");
  const needsSsl = /sslmode=require|neon\.tech|supabase\.co|render\.com/.test(url);
  return new Pool({
    connectionString: url,
    max: 8,
    ssl: needsSsl ? { rejectUnauthorized: false } : undefined,
  });
}

// o pool só é criado no primeiro uso (o build do Next não precisa do banco)
function getPool(): Pool {
  if (!g.__aprovia_pool) g.__aprovia_pool = makePool();
  return g.__aprovia_pool;
}

type Db = ReturnType<typeof drizzle<typeof schema>>;
let _db: Db | null = null;

export const db: Db = new Proxy({} as Db, {
  get(_t, prop) {
    if (!_db) _db = drizzle(getPool(), { schema });
    return Reflect.get(_db, prop);
  },
});

export const pool = () => getPool();
