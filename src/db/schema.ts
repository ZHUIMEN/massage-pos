// src/db/schema.ts
// 内联的 DDL，避免 bun build --compile 无法嵌入 .sql 文件
export const SCHEMA_SQL = `-- src/db/schema.sql
CREATE TABLE IF NOT EXISTS admins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'staff' CHECK(role IN ('admin','staff')),
  must_change_password INTEGER NOT NULL DEFAULT 0,
  status INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE IF NOT EXISTS settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  store_name TEXT NOT NULL DEFAULT '按摩养生馆',
  store_phone TEXT,
  store_address TEXT,
  business_hours TEXT DEFAULT '10:00-23:00',
  low_balance_threshold_cents INTEGER NOT NULL DEFAULT 5000
);

CREATE TABLE IF NOT EXISTS members (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  card_no TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  gender TEXT NOT NULL DEFAULT '未知' CHECK(gender IN ('男','女','未知')),
  birthday TEXT,
  balance_cents INTEGER NOT NULL DEFAULT 0 CHECK(balance_cents >= 0),
  total_recharge_cents INTEGER NOT NULL DEFAULT 0,
  total_consume_cents INTEGER NOT NULL DEFAULT 0,
  consume_count INTEGER NOT NULL DEFAULT 0,
  remark TEXT,
  deleted_at INTEGER,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_members_phone_active
  ON members(phone) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_members_name ON members(name);
CREATE INDEX IF NOT EXISTS idx_members_created ON members(created_at DESC);

CREATE TABLE IF NOT EXISTS services (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  price_cents INTEGER NOT NULL CHECK(price_cents > 0),
  duration_minutes INTEGER,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_enabled INTEGER NOT NULL DEFAULT 1,
  deleted_at INTEGER,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE IF NOT EXISTS recharge_plans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  pay_cents INTEGER NOT NULL CHECK(pay_cents > 0),
  gift_cents INTEGER NOT NULL DEFAULT 0 CHECK(gift_cents >= 0),
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_enabled INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS recharges (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  recharge_no TEXT UNIQUE NOT NULL,
  member_id INTEGER NOT NULL,
  plan_id INTEGER,
  pay_cents INTEGER NOT NULL CHECK(pay_cents > 0),
  gift_cents INTEGER NOT NULL DEFAULT 0 CHECK(gift_cents >= 0),
  total_cents INTEGER NOT NULL CHECK(total_cents > 0),
  pay_method TEXT NOT NULL
    CHECK(pay_method IN ('现金','微信','支付宝','银行卡','其他')),
  status TEXT NOT NULL DEFAULT 'completed'
    CHECK(status IN ('completed','cancelled')),
  cancelled_at INTEGER,
  cancelled_by INTEGER,
  remark TEXT,
  operator_id INTEGER NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  CHECK (total_cents = pay_cents + gift_cents),
  FOREIGN KEY (member_id) REFERENCES members(id),
  FOREIGN KEY (operator_id) REFERENCES admins(id),
  FOREIGN KEY (cancelled_by) REFERENCES admins(id),
  FOREIGN KEY (plan_id) REFERENCES recharge_plans(id)
);
CREATE INDEX IF NOT EXISTS idx_recharges_member ON recharges(member_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_recharges_created ON recharges(created_at DESC);

CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_no TEXT UNIQUE NOT NULL,
  member_id INTEGER,
  member_name TEXT,
  total_cents INTEGER NOT NULL CHECK(total_cents >= 0),
  pay_cents INTEGER NOT NULL,
  pay_method TEXT NOT NULL
    CHECK(pay_method IN ('余额','现金','微信','支付宝','银行卡','其他')),
  balance_after_cents INTEGER,
  status TEXT NOT NULL DEFAULT 'completed'
    CHECK(status IN ('completed','cancelled')),
  cancelled_at INTEGER,
  cancelled_by INTEGER,
  remark TEXT,
  operator_id INTEGER NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  CHECK (pay_cents >= 0 AND pay_cents <= total_cents),
  CHECK (pay_method != '余额' OR member_id IS NOT NULL),
  FOREIGN KEY (member_id) REFERENCES members(id),
  FOREIGN KEY (operator_id) REFERENCES admins(id),
  FOREIGN KEY (cancelled_by) REFERENCES admins(id)
);
CREATE INDEX IF NOT EXISTS idx_orders_member ON orders(member_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_created ON orders(created_at DESC);

CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL,
  service_id INTEGER,
  service_name TEXT NOT NULL,
  price_cents INTEGER NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 1 CHECK(quantity > 0),
  subtotal_cents INTEGER NOT NULL,
  FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
  FOREIGN KEY (service_id) REFERENCES services(id)
);
CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id);
CREATE INDEX IF NOT EXISTS idx_order_items_service ON order_items(service_id);

CREATE TABLE IF NOT EXISTS balance_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  member_id INTEGER NOT NULL,
  type TEXT NOT NULL
    CHECK(type IN ('recharge','consume','recharge_cancel','order_cancel')),
  change_cents INTEGER NOT NULL,
  before_cents INTEGER NOT NULL,
  after_cents INTEGER NOT NULL,
  related_type TEXT CHECK(related_type IN ('recharge','order')),
  related_id INTEGER,
  remark TEXT,
  operator_id INTEGER NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  CHECK (after_cents = before_cents + change_cents),
  FOREIGN KEY (member_id) REFERENCES members(id),
  FOREIGN KEY (operator_id) REFERENCES admins(id)
);
CREATE INDEX IF NOT EXISTS idx_balance_logs_member ON balance_logs(member_id, created_at DESC);
`
