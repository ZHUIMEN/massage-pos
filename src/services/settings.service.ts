// src/services/settings.service.ts
import type { Database } from 'bun:sqlite'
import { BizError } from '@/lib/errors'

export interface Settings {
  storeName: string
  storePhone: string | null
  storeAddress: string | null
  businessHours: string | null
  lowBalanceThresholdCents: number
}

const DEFAULTS: Settings = {
  storeName: '按摩养生馆',
  storePhone: null,
  storeAddress: null,
  businessHours: '10:00-23:00',
  lowBalanceThresholdCents: 5000,
}

export function getSettings(db: Database): Settings {
  const row = db
    .query<
      {
        store_name: string
        store_phone: string | null
        store_address: string | null
        business_hours: string | null
        low_balance_threshold_cents: number
      },
      []
    >(
      `SELECT store_name, store_phone, store_address, business_hours, low_balance_threshold_cents
         FROM settings WHERE id = 1`
    )
    .get()
  if (!row) return { ...DEFAULTS }
  return {
    storeName: row.store_name,
    storePhone: row.store_phone,
    storeAddress: row.store_address,
    businessHours: row.business_hours,
    lowBalanceThresholdCents: row.low_balance_threshold_cents,
  }
}

export interface UpdateSettingsInput {
  storeName: string
  storePhone?: string | null
  storeAddress?: string | null
  businessHours?: string | null
  lowBalanceThresholdCents: number
}

export function updateSettings(db: Database, input: UpdateSettingsInput): Settings {
  const name = input.storeName.trim()
  if (!name) throw new BizError('INVALID_INPUT', '门店名称不能为空')
  if (!Number.isInteger(input.lowBalanceThresholdCents) || input.lowBalanceThresholdCents < 0) {
    throw new BizError('INVALID_INPUT', '余额预警阈值不能为负')
  }

  // INSERT OR REPLACE 兼顾首次写入与更新，settings 行被误删也能自愈
  db.run(
    `INSERT INTO settings (id, store_name, store_phone, store_address, business_hours,
       low_balance_threshold_cents)
     VALUES (1, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       store_name = excluded.store_name,
       store_phone = excluded.store_phone,
       store_address = excluded.store_address,
       business_hours = excluded.business_hours,
       low_balance_threshold_cents = excluded.low_balance_threshold_cents`,
    [
      name,
      input.storePhone ?? null,
      input.storeAddress ?? null,
      input.businessHours ?? null,
      input.lowBalanceThresholdCents,
    ]
  )
  return getSettings(db)
}
