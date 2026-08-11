// src/db/index.ts
import { Database } from 'bun:sqlite'
import schemaSql from './schema.sql' with { type: 'text' }

/** 执行建表 DDL。幂等，可重复调用。 */
export function initSchema(db: Database): void {
  db.run(schemaSql)
}

/**
 * 创建并初始化数据库连接。
 * @param path 文件路径，或 `:memory:`（测试用）
 */
export function createDb(path: string): Database {
  const db = new Database(path, { create: true })
  // WAL 让读写不互斥；内存库不支持 WAL，静默跳过
  if (path !== ':memory:') db.run('PRAGMA journal_mode = WAL')
  db.run('PRAGMA busy_timeout = 5000')
  db.run('PRAGMA foreign_keys = ON')
  initSchema(db)
  return db
}

let instance: Database | null = null

/** 进程级单例，供 routes 与 server 使用。测试请直接用 createDb。 */
export function getDb(): Database {
  if (!instance) throw new Error('数据库未初始化，请先调用 setDb')
  return instance
}

export function setDb(db: Database): void {
  instance = db
}
