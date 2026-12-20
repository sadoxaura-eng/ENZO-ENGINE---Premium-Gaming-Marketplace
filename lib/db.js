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
      ADD COLUMN IF NOT EXISTS is_maintenance BOOLEAN NOT NULL DEFAULT FALSE,
      ADD COLUMN IF NOT EXISTS image_url TEXT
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
  await sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS access_token_hash TEXT`;
  await sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS customer_email TEXT`;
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
  await sql`ALTER TABLE products ADD COLUMN IF NOT EXISTS validity_days INTEGER NOT NULL DEFAULT 30`;
  await sql`ALTER TABLE products ADD COLUMN IF NOT EXISTS key_duration_prices JSONB NOT NULL DEFAULT '{}'::jsonb`;
  await sql`UPDATE products SET key_duration_prices=jsonb_build_object('1',price_minor) WHERE delivery_type='key' AND key_duration_prices='{}'::jsonb`;
  await sql`ALTER TABLE order_items ADD COLUMN IF NOT EXISTS validity_days INTEGER`;
  await sql`CREATE TABLE IF NOT EXISTS key_inventory (
    id BIGSERIAL PRIMARY KEY,
    product_id TEXT NOT NULL REFERENCES products(id),
    key_value TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available','assigned')),
    assigned_order_id TEXT REFERENCES orders(id),
    assigned_order_item_id BIGINT REFERENCES order_items(id),
    assigned_at TIMESTAMPTZ,
    expires_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`;
  await sql`CREATE INDEX IF NOT EXISTS key_inventory_available_idx ON key_inventory(product_id, status, id)`;
  await sql`CREATE TABLE IF NOT EXISTS order_deliveries (
    id BIGSERIAL PRIMARY KEY,
    order_item_id BIGINT NOT NULL REFERENCES order_items(id) ON DELETE CASCADE,
    key_inventory_id BIGINT NOT NULL UNIQUE REFERENCES key_inventory(id),
    product_name TEXT NOT NULL,
    key_value TEXT NOT NULL,
    expires_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`;
  await sql`CREATE INDEX IF NOT EXISTS order_deliveries_order_item_idx ON order_deliveries(order_item_id)`;
  await sql`CREATE INDEX IF NOT EXISTS order_items_order_id_idx ON order_items(order_id)`;
  await sql`CREATE INDEX IF NOT EXISTS products_active_idx ON products(is_active)`;

  await sql`CREATE TABLE IF NOT EXISTS customer_users (
    id BIGSERIAL PRIMARY KEY,
    google_sub TEXT NOT NULL UNIQUE,
    email TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL DEFAULT '',
    picture_url TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_login_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`;
  await sql`CREATE TABLE IF NOT EXISTS customer_sessions (
    token_hash TEXT PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES customer_users(id) ON DELETE CASCADE,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`;
  await sql`CREATE INDEX IF NOT EXISTS customer_sessions_user_idx ON customer_sessions(user_id)`;


  await sql`CREATE TABLE IF NOT EXISTS site_visitors (
    visitor_id UUID PRIMARY KEY,
    first_seen TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_seen TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    total_visits INTEGER NOT NULL DEFAULT 1
  )`;
  await sql`CREATE TABLE IF NOT EXISTS site_visit_days (
    visitor_id UUID NOT NULL REFERENCES site_visitors(visitor_id) ON DELETE CASCADE,
    visit_date DATE NOT NULL DEFAULT CURRENT_DATE,
    views INTEGER NOT NULL DEFAULT 1,
    last_seen TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY(visitor_id, visit_date)
  )`;
  await sql`CREATE INDEX IF NOT EXISTS site_visit_days_date_idx ON site_visit_days(visit_date)`;
}
