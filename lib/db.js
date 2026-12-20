import { neon } from "@neondatabase/serverless";

export function getDb() {
  const url =
    process.env.ENZO_ENGINE_DB_DATABASE_URL ||
    process.env.DATABASE_URL ||
    process.env.POSTGRES_URL;

  if (!url) throw new Error("DATABASE_URL_MISSING");
  return neon(url);
}

export async function ensureSchema(sql) {
  await sql`
    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'Other',
      emoji TEXT NOT NULL DEFAULT '🎮',
      price_minor INTEGER NOT NULL CHECK (price_minor >= 0),
      currency TEXT NOT NULL DEFAULT 'MAD',
      file_key TEXT,
      is_active BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;
  await sql`
    ALTER TABLE products
      ADD COLUMN IF NOT EXISTS product_code TEXT,
      ADD COLUMN IF NOT EXISTS delivery_type TEXT NOT NULL DEFAULT 'key',
      ADD COLUMN IF NOT EXISTS delivery_url TEXT,
      ADD COLUMN IF NOT EXISTS is_maintenance BOOLEAN NOT NULL DEFAULT FALSE
  `;
  await sql`CREATE UNIQUE INDEX IF NOT EXISTS products_product_code_idx ON products(product_code) WHERE product_code IS NOT NULL`;
  await sql`
    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending','paid','failed','refunded')),
      amount_minor INTEGER NOT NULL CHECK (amount_minor >= 0),
      currency TEXT NOT NULL DEFAULT 'MAD',
      provider TEXT NOT NULL DEFAULT 'youcanpay',
      provider_token_id TEXT,
      provider_transaction_id TEXT UNIQUE,
      customer_email TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      paid_at TIMESTAMPTZ
    )
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS order_items (
      id BIGSERIAL PRIMARY KEY,
      order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      product_id TEXT NOT NULL REFERENCES products(id),
      product_name TEXT NOT NULL,
      quantity INTEGER NOT NULL CHECK (quantity > 0),
      unit_price_minor INTEGER NOT NULL CHECK (unit_price_minor >= 0)
    )
  `;
  await sql`CREATE INDEX IF NOT EXISTS order_items_order_id_idx ON order_items(order_id)`;
  await sql`CREATE INDEX IF NOT EXISTS products_active_idx ON products(is_active)`;
}
