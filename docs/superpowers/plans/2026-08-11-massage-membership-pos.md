# 按摩店会员收银管理系统 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 构建一个按摩店会员收银管理系统，编译为单一 Windows 可执行文件，支持会员管理、固定档位充值、划卡/现金收银、当日撤销与营业统计。

**Architecture:** 分层单体架构，依赖方向单向 `routes → services → db`。service 层不 import Elysia，因此所有资金逻辑（充值、扣款、撤销）可用内存 SQLite 直接单测。前端为 React SPA，构建产物由 Elysia 静态托管，最终 `bun build --compile` 打包成单文件。所有金额在数据库与 service 层内部一律用**整数分**（INTEGER）存储，仅在 API 出入口与前端交换「元」。

**Tech Stack:** Bun 1.3.14 · Elysia 1.4.29 · `bun:sqlite` · React 19.2.8 · TanStack Query 5.101.4 · Zustand 5.0.14 · TailwindCSS 4.3.3 · Vite 8.2.1 · TypeScript 5.9.3 · `bun test`

**Spec:** `docs/superpowers/specs/2026-08-11-massage-membership-pos-design.md`

---

## 环境已验证事实

写此计划前已在本机实测确认，实现时可直接依赖：

| 事实 | 验证结果 |
|---|---|
| `bun --version` | `1.3.14` |
| `db.transaction(fn).immediate()` | 存在且可用，返回 fn 的返回值 |
| `db.run(sql)` / `query.run()` 返回值 | `{ changes, lastInsertRowid }` |
| SQLite `unixepoch()` | 可用，返回秒级 Unix 时间戳 |
| 带 `WHERE deleted_at IS NULL` 的 partial unique index | 生效；软删除后手机号可复用 |
| 多条表级 `CHECK` 约束 | 生效，含 `pay_method != '余额' OR member_id IS NOT NULL` |
| `Bun.password.hash(s, {algorithm:'bcrypt', cost:10})` | 输出 `$2b$10$` 前缀、60 字符 |
| `Bun.password.verify()` | 正确密码 true，错误密码 false |

---

## File Structure

| 文件 | 职责 |
|---|---|
| `package.json` | 依赖与脚本 |
| `tsconfig.json` | TS 配置（server 与 client 共用） |
| `src/lib/money.ts` | 元/分转换、格式化。纯函数，无依赖 |
| `src/lib/date.ts` | 本地自然日边界计算 |
| `src/lib/errors.ts` | `BizError` 类 + 错误码到 HTTP 状态映射 |
| `src/lib/no-gen.ts` | 卡号/订单号/充值号生成 |
| `src/lib/auth.ts` | 密码哈希校验、JWT 载荷类型、权限守卫 |
| `src/db/schema.sql` | 建表 DDL，唯一的 schema 来源 |
| `src/db/index.ts` | 数据库连接、PRAGMA、schema 执行 |
| `src/db/seed.ts` | 首次启动预置数据 |
| `src/services/member.service.ts` | 会员 CRUD、搜索、详情、余额流水查询 |
| `src/services/service.service.ts` | 项目与充值档位的增删改查 |
| `src/services/recharge.service.ts` | 充值、充值撤销、充值记录查询 |
| `src/services/order.service.ts` | 收银下单、订单撤销、订单查询 |
| `src/services/stats.service.ts` | 今日指标、项目排行 |
| `src/services/admin.service.ts` | 管理员登录校验、改密码 |
| `src/services/settings.service.ts` | 门店设置读写、备份恢复 |
| `src/routes/*.route.ts` | 参数校验、单位换算、调 service、组装响应 |
| `src/shared/types.ts` | 前后端共用 DTO 类型 |
| `src/server.ts` | 入口：建库、seed、挂路由、静态资源、监听 |
| `src/client/**` | React SPA |
| `tests/**` | 与 `src` 平行的测试目录 |

**关键约束：** service 层函数签名一律接收/返回**分**（字段名带 `Cents`）。routes 层负责元↔分换算。前端只见元。

---

## Stage 1：项目骨架与工具层

### Task 1: 初始化项目与依赖

**Files:**
- Create: `package.json`, `tsconfig.json`, `.gitignore`

- [ ] **Step 1: 创建 package.json**

```json
{
  "name": "massage-pos",
  "version": "1.0.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev:server": "bun --watch src/server.ts",
    "dev:client": "vite",
    "build:client": "vite build",
    "build": "bun run build:client && bun build ./src/server.ts --compile --minify --target=bun-windows-x64 --outfile ./dist/massage-pos.exe",
    "test": "bun test",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "elysia": "1.4.29",
    "@elysiajs/jwt": "1.4.2",
    "@elysiajs/static": "1.4.10",
    "react": "19.2.8",
    "react-dom": "19.2.8",
    "react-router-dom": "7.18.2",
    "@tanstack/react-query": "5.101.4",
    "zustand": "5.0.14"
  },
  "devDependencies": {
    "typescript": "5.9.3",
    "vite": "8.2.1",
    "@vitejs/plugin-react": "6.0.5",
    "tailwindcss": "4.3.3",
    "@tailwindcss/vite": "4.3.3",
    "@types/react": "19.2.18",
    "@types/react-dom": "19.2.4",
    "@types/bun": "latest"
  }
}
```

- [ ] **Step 2: 创建 tsconfig.json**

```json
{
  "compilerOptions": {
    "target": "ESNext",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "lib": ["ESNext", "DOM", "DOM.Iterable"],
    "jsx": "react-jsx",
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "skipLibCheck": true,
    "types": ["bun-types"],
    "baseUrl": ".",
    "paths": { "@/*": ["./src/*"] },
    "noEmit": true
  },
  "include": ["src", "tests"]
}
```

- [ ] **Step 3: 创建 .gitignore**

```
node_modules/
dist/
data/
*.db
*.db-shm
*.db-wal
.DS_Store
```

- [ ] **Step 4: 安装依赖**

Run: `bun install`
Expected: 安装成功，生成 `bun.lock`

- [ ] **Step 5: 提交**

```bash
git add package.json tsconfig.json .gitignore bun.lock
git commit -m "chore: 初始化项目骨架与依赖"
```

---

### Task 2: money.ts — 元分转换

金额精度是全系统的地基，先做这个。

**Files:**
- Create: `src/lib/money.ts`
- Test: `tests/lib/money.test.ts`

- [ ] **Step 1: 写失败测试**

```ts
// tests/lib/money.test.ts
import { describe, expect, test } from 'bun:test'
import { yuanToCents, centsToYuan, formatYuan } from '@/lib/money'

describe('yuanToCents', () => {
  test('整数元', () => {
    expect(yuanToCents(168)).toBe(16800)
    expect(yuanToCents(0)).toBe(0)
  })

  test('两位小数', () => {
    expect(yuanToCents(168.7)).toBe(16870)
    expect(yuanToCents(0.01)).toBe(1)
    expect(yuanToCents(99.99)).toBe(9999)
  })

  test('浮点误差易错值不产生偏差', () => {
    expect(yuanToCents(0.1 + 0.2)).toBe(30)
    expect(yuanToCents(168.7 - 68.7)).toBe(10000)
    expect(yuanToCents(1.005)).toBe(101)
    expect(yuanToCents(8.165)).toBe(817)
  })

  test('超过两位小数四舍五入', () => {
    expect(yuanToCents(1.234)).toBe(123)
    expect(yuanToCents(1.235)).toBe(124)
  })

  test('拒绝非法输入', () => {
    expect(() => yuanToCents(NaN)).toThrow('金额不合法')
    expect(() => yuanToCents(Infinity)).toThrow('金额不合法')
    expect(() => yuanToCents(-1)).toThrow('金额不能为负')
  })
})

describe('centsToYuan', () => {
  test('分转元', () => {
    expect(centsToYuan(16800)).toBe(168)
    expect(centsToYuan(1)).toBe(0.01)
    expect(centsToYuan(0)).toBe(0)
  })

  test('往返转换无损', () => {
    for (const y of [0.01, 0.1, 1.005, 8.165, 168.7, 99.99, 1000]) {
      expect(centsToYuan(yuanToCents(y))).toBeCloseTo(Math.round(y * 100) / 100, 10)
    }
  })
})

describe('formatYuan', () => {
  test('始终两位小数', () => {
    expect(formatYuan(16800)).toBe('168.00')
    expect(formatYuan(1)).toBe('0.01')
    expect(formatYuan(0)).toBe('0.00')
    expect(formatYuan(-6800)).toBe('-68.00')
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `bun test tests/lib/money.test.ts`
Expected: FAIL — `Cannot find module '@/lib/money'`

- [ ] **Step 3: 实现 money.ts**

```ts
// src/lib/money.ts

/** 元转分。四舍五入到分，规避浮点误差。 */
export function yuanToCents(yuan: number): number {
  if (!Number.isFinite(yuan)) throw new Error('金额不合法')
  if (yuan < 0) throw new Error('金额不能为负')
  // 先放大再 round：直接 yuan*100 会因浮点表示产生 1 分偏差
  return Math.round((yuan + Number.EPSILON) * 100)
}

/** 分转元，用于 API 输出。 */
export function centsToYuan(cents: number): number {
  return Math.round(cents) / 100
}

/** 分格式化为两位小数字符串，用于界面显示。 */
export function formatYuan(cents: number): string {
  return (Math.round(cents) / 100).toFixed(2)
}
```

- [ ] **Step 4: 运行测试确认通过**

Run: `bun test tests/lib/money.test.ts`
Expected: PASS，全部用例通过。若 `yuanToCents(1.005)` 失败，说明 `Number.EPSILON` 补偿不足，改用 `Math.round(Number((yuan * 100).toFixed(4)))`

- [ ] **Step 5: 提交**

```bash
git add src/lib/money.ts tests/lib/money.test.ts
git commit -m "feat: 金额元分转换工具"
```

---

### Task 3: date.ts — 本地自然日边界

撤销功能依赖它判断「是否当天」，逻辑易错，单独测。

**Files:**
- Create: `src/lib/date.ts`
- Test: `tests/lib/date.test.ts`

- [ ] **Step 1: 写失败测试**

```ts
// tests/lib/date.test.ts
import { describe, expect, test } from 'bun:test'
import { startOfLocalDay, endOfLocalDay, isSameLocalDay, todayRange } from '@/lib/date'

describe('startOfLocalDay', () => {
  test('返回当地 00:00:00 的秒级时间戳', () => {
    const ts = Math.floor(new Date(2026, 7, 11, 15, 30, 45).getTime() / 1000)
    const start = startOfLocalDay(ts)
    const d = new Date(start * 1000)
    expect(d.getFullYear()).toBe(2026)
    expect(d.getMonth()).toBe(7)
    expect(d.getDate()).toBe(11)
    expect(d.getHours()).toBe(0)
    expect(d.getMinutes()).toBe(0)
    expect(d.getSeconds()).toBe(0)
  })

  test('同一天不同时刻得到同一起点', () => {
    const morning = Math.floor(new Date(2026, 7, 11, 0, 0, 1).getTime() / 1000)
    const night = Math.floor(new Date(2026, 7, 11, 23, 59, 59).getTime() / 1000)
    expect(startOfLocalDay(morning)).toBe(startOfLocalDay(night))
  })
})

describe('endOfLocalDay', () => {
  test('等于次日 00:00（右开区间）', () => {
    const ts = Math.floor(new Date(2026, 7, 11, 12, 0, 0).getTime() / 1000)
    expect(endOfLocalDay(ts) - startOfLocalDay(ts)).toBe(86400)
    const d = new Date(endOfLocalDay(ts) * 1000)
    expect(d.getDate()).toBe(12)
    expect(d.getHours()).toBe(0)
  })
})

describe('isSameLocalDay', () => {
  test('同一自然日', () => {
    const a = Math.floor(new Date(2026, 7, 11, 0, 0, 1).getTime() / 1000)
    const b = Math.floor(new Date(2026, 7, 11, 23, 59, 59).getTime() / 1000)
    expect(isSameLocalDay(a, b)).toBe(true)
  })

  test('相差仅 2 秒但跨午夜 → 不同日', () => {
    const before = Math.floor(new Date(2026, 7, 11, 23, 59, 59).getTime() / 1000)
    const after = Math.floor(new Date(2026, 7, 12, 0, 0, 1).getTime() / 1000)
    expect(isSameLocalDay(before, after)).toBe(false)
  })

  test('相差 20 小时但同一日 → 同日', () => {
    const a = Math.floor(new Date(2026, 7, 11, 1, 0, 0).getTime() / 1000)
    const b = Math.floor(new Date(2026, 7, 11, 21, 0, 0).getTime() / 1000)
    expect(isSameLocalDay(a, b)).toBe(true)
  })

  test('跨月与跨年边界', () => {
    const aug31 = Math.floor(new Date(2026, 7, 31, 23, 0, 0).getTime() / 1000)
    const sep1 = Math.floor(new Date(2026, 8, 1, 1, 0, 0).getTime() / 1000)
    expect(isSameLocalDay(aug31, sep1)).toBe(false)

    const dec31 = Math.floor(new Date(2026, 11, 31, 23, 0, 0).getTime() / 1000)
    const jan1 = Math.floor(new Date(2027, 0, 1, 1, 0, 0).getTime() / 1000)
    expect(isSameLocalDay(dec31, jan1)).toBe(false)
  })
})

describe('todayRange', () => {
  test('返回今日左闭右开区间', () => {
    const { startTs, endTs } = todayRange()
    const now = Math.floor(Date.now() / 1000)
    expect(startTs).toBeLessThanOrEqual(now)
    expect(endTs).toBeGreaterThan(now)
    expect(endTs - startTs).toBe(86400)
  })
})

describe('dayRange from date string', () => {
  test('按 YYYY-MM-DD 解析为本地日区间', () => {
    const { startTs, endTs } = todayRange('2026-08-11')
    const s = new Date(startTs * 1000)
    expect(s.getFullYear()).toBe(2026)
    expect(s.getMonth()).toBe(7)
    expect(s.getDate()).toBe(11)
    expect(s.getHours()).toBe(0)
    expect(endTs - startTs).toBe(86400)
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `bun test tests/lib/date.test.ts`
Expected: FAIL — `Cannot find module '@/lib/date'`

- [ ] **Step 3: 实现 date.ts**

```ts
// src/lib/date.ts

/** 当前秒级时间戳。 */
export const nowTs = (): number => Math.floor(Date.now() / 1000)

/** 给定秒级时间戳所在本地自然日的 00:00:00 秒级时间戳。 */
export function startOfLocalDay(ts: number): number {
  const d = new Date(ts * 1000)
  d.setHours(0, 0, 0, 0)
  return Math.floor(d.getTime() / 1000)
}

/** 次日 00:00:00，作为右开区间上界。 */
export function endOfLocalDay(ts: number): number {
  const d = new Date(ts * 1000)
  d.setHours(0, 0, 0, 0)
  d.setDate(d.getDate() + 1)
  return Math.floor(d.getTime() / 1000)
}

/** 两个时间戳是否落在同一本地自然日。 */
export function isSameLocalDay(a: number, b: number): boolean {
  return startOfLocalDay(a) === startOfLocalDay(b)
}

/**
 * 某一天的左闭右开区间。
 * @param dateStr `YYYY-MM-DD`，省略则为今天
 */
export function todayRange(dateStr?: string): { startTs: number; endTs: number } {
  let base: number
  if (dateStr) {
    const [y, m, d] = dateStr.split('-').map(Number)
    if (!y || !m || !d) throw new Error('日期格式应为 YYYY-MM-DD')
    base = Math.floor(new Date(y, m - 1, d, 12, 0, 0).getTime() / 1000)
  } else {
    base = nowTs()
  }
  return { startTs: startOfLocalDay(base), endTs: endOfLocalDay(base) }
}
```

注意 `dateStr` 解析用中午 12 点作基准再取当日起点，避免夏令时切换日 00:00 不存在导致的偏移。

- [ ] **Step 4: 运行测试确认通过**

Run: `bun test tests/lib/date.test.ts`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add src/lib/date.ts tests/lib/date.test.ts
git commit -m "feat: 本地自然日边界计算工具"
```

---

### Task 4: errors.ts — 业务异常

**Files:**
- Create: `src/lib/errors.ts`
- Test: `tests/lib/errors.test.ts`

- [ ] **Step 1: 写失败测试**

```ts
// tests/lib/errors.test.ts
import { describe, expect, test } from 'bun:test'
import { BizError, httpStatusForCode } from '@/lib/errors'

describe('BizError', () => {
  test('携带 code 与 message', () => {
    const e = new BizError('BALANCE_NOT_ENOUGH', '余额不足，请先充值')
    expect(e).toBeInstanceOf(Error)
    expect(e.code).toBe('BALANCE_NOT_ENOUGH')
    expect(e.message).toBe('余额不足，请先充值')
    expect(e.name).toBe('BizError')
  })
})

describe('httpStatusForCode', () => {
  test('业务错误 → 400', () => {
    expect(httpStatusForCode('BALANCE_NOT_ENOUGH')).toBe(400)
    expect(httpStatusForCode('SERVICE_UNAVAILABLE')).toBe(400)
    expect(httpStatusForCode('NOT_TODAY')).toBe(400)
    expect(httpStatusForCode('ALREADY_CANCELLED')).toBe(400)
    expect(httpStatusForCode('PHONE_DUPLICATED')).toBe(400)
  })

  test('鉴权与权限', () => {
    expect(httpStatusForCode('UNAUTHORIZED')).toBe(401)
    expect(httpStatusForCode('FORBIDDEN')).toBe(403)
  })

  test('不存在 → 404', () => {
    expect(httpStatusForCode('MEMBER_NOT_FOUND')).toBe(404)
    expect(httpStatusForCode('ORDER_NOT_FOUND')).toBe(404)
  })

  test('未知 code → 400', () => {
    expect(httpStatusForCode('SOMETHING_ELSE')).toBe(400)
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `bun test tests/lib/errors.test.ts`
Expected: FAIL — 模块不存在

- [ ] **Step 3: 实现 errors.ts**

```ts
// src/lib/errors.ts

export type BizErrorCode =
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'BAD_CREDENTIALS'
  | 'MEMBER_NOT_FOUND'
  | 'MEMBER_DELETED'
  | 'PHONE_DUPLICATED'
  | 'BALANCE_NOT_ENOUGH'
  | 'SERVICE_NOT_FOUND'
  | 'SERVICE_UNAVAILABLE'
  | 'PLAN_NOT_FOUND'
  | 'INVALID_PAY_AMOUNT'
  | 'INVALID_PAY_METHOD'
  | 'EMPTY_ITEMS'
  | 'RECHARGE_NOT_FOUND'
  | 'ORDER_NOT_FOUND'
  | 'ALREADY_CANCELLED'
  | 'NOT_TODAY'
  | 'CANCEL_BALANCE_NOT_ENOUGH'
  | 'BACKUP_FAILED'
  | 'RESTORE_FAILED'
  | (string & {})

/** 可预期的业务异常，会被 routes 层转成结构化失败响应。 */
export class BizError extends Error {
  readonly code: string

  constructor(code: BizErrorCode, message: string) {
    super(message)
    this.name = 'BizError'
    this.code = code
  }
}

const STATUS_MAP: Record<string, number> = {
  UNAUTHORIZED: 401,
  BAD_CREDENTIALS: 401,
  FORBIDDEN: 403,
  MEMBER_NOT_FOUND: 404,
  SERVICE_NOT_FOUND: 404,
  PLAN_NOT_FOUND: 404,
  RECHARGE_NOT_FOUND: 404,
  ORDER_NOT_FOUND: 404,
}

/** 业务错误码到 HTTP 状态码的映射，默认 400。 */
export function httpStatusForCode(code: string): number {
  return STATUS_MAP[code] ?? 400
}
```

- [ ] **Step 4: 运行测试确认通过**

Run: `bun test tests/lib/errors.test.ts`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add src/lib/errors.ts tests/lib/errors.test.ts
git commit -m "feat: 业务异常类与状态码映射"
```

---

### Task 5: no-gen.ts — 单号生成

**Files:**
- Create: `src/lib/no-gen.ts`
- Test: `tests/lib/no-gen.test.ts`

- [ ] **Step 1: 写失败测试**

```ts
// tests/lib/no-gen.test.ts
import { describe, expect, test } from 'bun:test'
import { genCardNo, genOrderNo, genRechargeNo } from '@/lib/no-gen'

describe('genCardNo', () => {
  test('M + YYYYMMDD + 4 位序号', () => {
    const no = genCardNo(1)
    expect(no).toMatch(/^M\d{8}\d{4}$/)
    expect(no.length).toBe(13)
  })

  test('序号补零递增', () => {
    expect(genCardNo(1).slice(-4)).toBe('0001')
    expect(genCardNo(42).slice(-4)).toBe('0042')
    expect(genCardNo(9999).slice(-4)).toBe('9999')
  })

  test('序号超过 9999 时不截断', () => {
    expect(genCardNo(10000).slice(9)).toBe('10000')
  })

  test('日期段为当天本地日期', () => {
    const d = new Date()
    const y = d.getFullYear()
    const m = String(d.getMonth() + 1).padStart(2, '0')
    const day = String(d.getDate()).padStart(2, '0')
    expect(genCardNo(1).slice(1, 9)).toBe(`${y}${m}${day}`)
  })
})

describe('genOrderNo', () => {
  test('O + YYYYMMDDHHmm + 3 位序号', () => {
    const no = genOrderNo(1)
    expect(no).toMatch(/^O\d{12}\d{3}$/)
    expect(no.startsWith('O')).toBe(true)
  })
})

describe('genRechargeNo', () => {
  test('R 前缀且与订单号格式一致', () => {
    const no = genRechargeNo(7)
    expect(no).toMatch(/^R\d{12}\d{3}$/)
    expect(no.slice(-3)).toBe('007')
  })
})

describe('唯一性', () => {
  test('同一时刻不同序号产出不同单号', () => {
    const set = new Set(Array.from({ length: 50 }, (_, i) => genOrderNo(i + 1)))
    expect(set.size).toBe(50)
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `bun test tests/lib/no-gen.test.ts`
Expected: FAIL — 模块不存在

- [ ] **Step 3: 实现 no-gen.ts**

```ts
// src/lib/no-gen.ts

const pad = (n: number, width: number) => String(n).padStart(width, '0')

function ymd(d = new Date()): string {
  return `${d.getFullYear()}${pad(d.getMonth() + 1, 2)}${pad(d.getDate(), 2)}`
}

function ymdhm(d = new Date()): string {
  return `${ymd(d)}${pad(d.getHours(), 2)}${pad(d.getMinutes(), 2)}`
}

/** 会员卡号：M20260811 + 4 位当日序号。 */
export const genCardNo = (seq: number): string => `M${ymd()}${pad(seq, 4)}`

/** 订单号：O202608111430 + 3 位当分钟序号。 */
export const genOrderNo = (seq: number): string => `O${ymdhm()}${pad(seq, 3)}`

/** 充值单号：R202608111430 + 3 位当分钟序号。 */
export const genRechargeNo = (seq: number): string => `R${ymdhm()}${pad(seq, 3)}`
```

序号由调用方从数据库当前计数推导（见 Task 8、Task 16）。数据库层的 UNIQUE 约束是最终防线。

- [ ] **Step 4: 运行测试确认通过**

Run: `bun test tests/lib/no-gen.test.ts`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add src/lib/no-gen.ts tests/lib/no-gen.test.ts
git commit -m "feat: 卡号与单号生成工具"
```

---

## Stage 2：数据库层

### Task 6: schema.sql — 建表 DDL

**Files:**
- Create: `src/db/schema.sql`

- [ ] **Step 1: 写入 DDL（第一段：admins / settings / members）**

```sql
-- src/db/schema.sql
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
```

- [ ] **Step 2: 追加第二段（services / recharge_plans）**

```sql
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
```

- [ ] **Step 3: 追加第三段（recharges）**

```sql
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
```

- [ ] **Step 4: 追加第四段（orders / order_items / balance_logs）**

```sql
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
```

两条新增的表级 CHECK（`total_cents = pay_cents + gift_cents`、`after_cents = before_cents + change_cents`）把账目自洽性下沉到数据库，代码算错会直接插入失败。

- [ ] **Step 5: 提交**

```bash
git add src/db/schema.sql
git commit -m "feat: 数据库 schema DDL"
```

---

### Task 7: db/index.ts — 连接与初始化

**Files:**
- Create: `src/db/index.ts`
- Test: `tests/db/index.test.ts`

- [ ] **Step 1: 写失败测试**

```ts
// tests/db/index.test.ts
import { describe, expect, test } from 'bun:test'
import { createDb } from '@/db'

describe('createDb', () => {
  test('内存库建表成功', () => {
    const db = createDb(':memory:')
    const tables = db
      .query<{ name: string }, []>(
        `SELECT name FROM sqlite_master WHERE type='table' ORDER BY name`
      )
      .all()
      .map(r => r.name)
    for (const t of [
      'admins', 'balance_logs', 'members', 'order_items',
      'orders', 'recharge_plans', 'recharges', 'services', 'settings',
    ]) {
      expect(tables).toContain(t)
    }
    db.close()
  })

  test('外键约束已开启', () => {
    const db = createDb(':memory:')
    expect(db.query<{ v: number }, []>('PRAGMA foreign_keys').get()?.v).toBe(1)
    db.close()
  })

  test('外键真实生效：插入不存在的 member_id 被拒', () => {
    const db = createDb(':memory:')
    db.run(
      `INSERT INTO admins (username, password_hash, display_name, role)
       VALUES ('a', 'h', '店长', 'admin')`
    )
    expect(() =>
      db.run(
        `INSERT INTO recharges
           (recharge_no, member_id, pay_cents, gift_cents, total_cents, pay_method, operator_id)
         VALUES ('R1', 999, 100, 0, 100, '现金', 1)`
      )
    ).toThrow()
    db.close()
  })

  test('余额非负约束生效', () => {
    const db = createDb(':memory:')
    db.run(`INSERT INTO members (card_no, name, phone) VALUES ('M1', '张三', '13800000000')`)
    expect(() => db.run(`UPDATE members SET balance_cents = -1 WHERE id = 1`)).toThrow()
    db.close()
  })

  test('balance_logs 账目自洽约束生效', () => {
    const db = createDb(':memory:')
    db.run(`INSERT INTO admins (username,password_hash,display_name,role) VALUES ('a','h','店长','admin')`)
    db.run(`INSERT INTO members (card_no,name,phone) VALUES ('M1','张三','13800000000')`)
    expect(() =>
      db.run(
        `INSERT INTO balance_logs (member_id,type,change_cents,before_cents,after_cents,operator_id)
         VALUES (1,'recharge',100,0,999,1)`
      )
    ).toThrow()
    db.close()
  })

  test('重复调用不报错（IF NOT EXISTS 幂等）', () => {
    const db = createDb(':memory:')
    expect(() => initSchema(db)).not.toThrow()
    db.close()
  })
})

import { initSchema } from '@/db'
```

- [ ] **Step 2: 运行测试确认失败**

Run: `bun test tests/db/index.test.ts`
Expected: FAIL — 模块不存在

- [ ] **Step 3: 实现 db/index.ts**

```ts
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
```

若 `with { type: 'text' }` 导入在当前 Bun 版本不被支持，改为 `const schemaSql = await Bun.file(new URL('./schema.sql', import.meta.url)).text()` 并把 `initSchema` 改为 async；`--compile` 打包时前者能把 SQL 内联进二进制，优先尝试。

- [ ] **Step 4: 运行测试确认通过**

Run: `bun test tests/db/index.test.ts`
Expected: PASS，6 个用例全过

- [ ] **Step 5: 提交**

```bash
git add src/db/index.ts tests/db/index.test.ts
git commit -m "feat: 数据库连接与 schema 初始化"
```

> 已实测：`import x from './s.sql' with { type: 'text' }` 在 Bun 1.3.14 可用，优先用它。

---

### Task 8: seed.ts — 预置数据

**Files:**
- Create: `src/db/seed.ts`
- Test: `tests/db/seed.test.ts`

- [ ] **Step 1: 写失败测试**

```ts
// tests/db/seed.test.ts
import { describe, expect, test } from 'bun:test'
import { createDb } from '@/db'
import { seedIfEmpty } from '@/db/seed'

describe('seedIfEmpty', () => {
  test('空库插入默认管理员', async () => {
    const db = createDb(':memory:')
    await seedIfEmpty(db)
    const admin = db
      .query<{ username: string; role: string; must_change_password: number }, []>(
        `SELECT username, role, must_change_password FROM admins`
      )
      .get()
    expect(admin?.username).toBe('admin')
    expect(admin?.role).toBe('admin')
    expect(admin?.must_change_password).toBe(1)
    db.close()
  })

  test('默认密码为 admin123 且已哈希', async () => {
    const db = createDb(':memory:')
    await seedIfEmpty(db)
    const hash = db.query<{ password_hash: string }, []>(`SELECT password_hash FROM admins`).get()!
      .password_hash
    expect(hash).not.toBe('admin123')
    expect(hash.startsWith('$2')).toBe(true)
    expect(await Bun.password.verify('admin123', hash)).toBe(true)
    db.close()
  })

  test('插入三个按摩项目', async () => {
    const db = createDb(':memory:')
    await seedIfEmpty(db)
    const rows = db
      .query<{ name: string; price_cents: number; duration_minutes: number }, []>(
        `SELECT name, price_cents, duration_minutes FROM services ORDER BY sort_order`
      )
      .all()
    expect(rows).toHaveLength(3)
    expect(rows[0]).toEqual({ name: '足疗', price_cents: 6000, duration_minutes: 60 })
    expect(rows[1]).toEqual({ name: '全身按摩', price_cents: 12800, duration_minutes: 90 })
    expect(rows[2]).toEqual({ name: '精油开背', price_cents: 16800, duration_minutes: 60 })
    db.close()
  })

  test('插入三档充值方案', async () => {
    const db = createDb(':memory:')
    await seedIfEmpty(db)
    const rows = db
      .query<{ pay_cents: number; gift_cents: number }, []>(
        `SELECT pay_cents, gift_cents FROM recharge_plans ORDER BY sort_order`
      )
      .all()
    expect(rows).toEqual([
      { pay_cents: 30000, gift_cents: 3000 },
      { pay_cents: 50000, gift_cents: 8000 },
      { pay_cents: 100000, gift_cents: 20000 },
    ])
    db.close()
  })

  test('插入门店设置单行', async () => {
    const db = createDb(':memory:')
    await seedIfEmpty(db)
    const s = db.query<{ id: number; store_name: string }, []>(`SELECT id, store_name FROM settings`).all()
    expect(s).toHaveLength(1)
    expect(s[0]!.id).toBe(1)
    db.close()
  })

  test('已有管理员时不重复插入', async () => {
    const db = createDb(':memory:')
    await seedIfEmpty(db)
    db.run(`UPDATE services SET price_cents = 9999 WHERE name = '足疗'`)
    await seedIfEmpty(db)
    expect(db.query<{ c: number }, []>(`SELECT COUNT(*) c FROM admins`).get()?.c).toBe(1)
    expect(db.query<{ c: number }, []>(`SELECT COUNT(*) c FROM services`).get()?.c).toBe(3)
    // 二次 seed 不覆盖已改的数据
    expect(
      db.query<{ p: number }, []>(`SELECT price_cents p FROM services WHERE name='足疗'`).get()?.p
    ).toBe(9999)
    db.close()
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `bun test tests/db/seed.test.ts`
Expected: FAIL — 模块不存在

- [ ] **Step 3: 实现 seed.ts**

```ts
// src/db/seed.ts
import type { Database } from 'bun:sqlite'

export const DEFAULT_ADMIN = { username: 'admin', password: 'admin123' } as const

/** 密码哈希。bcrypt cost 10，单机场景下约 50-80ms，够安全也不卡。 */
export function hashPassword(plain: string): Promise<string> {
  return Bun.password.hash(plain, { algorithm: 'bcrypt', cost: 10 })
}

/**
 * 首次启动预置数据。以 admins 表是否为空判断是否已初始化，
 * 已初始化则整体跳过，不覆盖店主改过的项目和档位。
 */
export async function seedIfEmpty(db: Database): Promise<void> {
  const { c } = db.query<{ c: number }, []>(`SELECT COUNT(*) c FROM admins`).get()!
  if (c > 0) return

  const hash = await hashPassword(DEFAULT_ADMIN.password)

  db.transaction(() => {
    db.run(
      `INSERT INTO admins (username, password_hash, display_name, role, must_change_password)
       VALUES (?, ?, ?, 'admin', 1)`,
      [DEFAULT_ADMIN.username, hash, '店长']
    )

    const insertService = db.prepare(
      `INSERT INTO services (name, price_cents, duration_minutes, sort_order) VALUES (?, ?, ?, ?)`
    )
    insertService.run('足疗', 6000, 60, 1)
    insertService.run('全身按摩', 12800, 90, 2)
    insertService.run('精油开背', 16800, 60, 3)

    const insertPlan = db.prepare(
      `INSERT INTO recharge_plans (pay_cents, gift_cents, sort_order) VALUES (?, ?, ?)`
    )
    insertPlan.run(30000, 3000, 1)
    insertPlan.run(50000, 8000, 2)
    insertPlan.run(100000, 20000, 3)

    db.run(`INSERT INTO settings (id) VALUES (1)`)
  }).immediate()
}
```

- [ ] **Step 4: 运行测试确认通过**

Run: `bun test tests/db/seed.test.ts`
Expected: PASS，6 个用例全过

- [ ] **Step 5: 提交**

```bash
git add src/db/seed.ts tests/db/seed.test.ts
git commit -m "feat: 首次启动预置数据"
```

---

### Task 9: 测试夹具

后续每个 service 测试都要建库 + 插种子，抽成夹具避免重复。

**Files:**
- Create: `tests/helpers/fixture.ts`

- [ ] **Step 1: 实现夹具**

```ts
// tests/helpers/fixture.ts
import type { Database } from 'bun:sqlite'
import { createDb } from '@/db'
import { hashPassword } from '@/db/seed'

export interface Fixture {
  db: Database
  adminId: number
  staffId: number
  /** 足疗 ¥60 */
  svcFoot: number
  /** 全身按摩 ¥128 */
  svcFull: number
  /** 精油开背 ¥168 */
  svcOil: number
  /** 充 500 送 80 */
  plan500: number
}

/** 建内存库并插入测试基础数据。每个用例独立调用，互不干扰。 */
export async function makeFixture(): Promise<Fixture> {
  const db = createDb(':memory:')
  const hash = await hashPassword('pw123456')

  const adminId = Number(
    db.run(
      `INSERT INTO admins (username, password_hash, display_name, role) VALUES ('boss', ?, '店长', 'admin')`,
      [hash]
    ).lastInsertRowid
  )
  const staffId = Number(
    db.run(
      `INSERT INTO admins (username, password_hash, display_name, role) VALUES ('qt', ?, '前台小李', 'staff')`,
      [hash]
    ).lastInsertRowid
  )

  const svcFoot = Number(
    db.run(`INSERT INTO services (name, price_cents, duration_minutes, sort_order) VALUES ('足疗', 6000, 60, 1)`)
      .lastInsertRowid
  )
  const svcFull = Number(
    db.run(`INSERT INTO services (name, price_cents, duration_minutes, sort_order) VALUES ('全身按摩', 12800, 90, 2)`)
      .lastInsertRowid
  )
  const svcOil = Number(
    db.run(`INSERT INTO services (name, price_cents, duration_minutes, sort_order) VALUES ('精油开背', 16800, 60, 3)`)
      .lastInsertRowid
  )

  const plan500 = Number(
    db.run(`INSERT INTO recharge_plans (pay_cents, gift_cents, sort_order) VALUES (50000, 8000, 1)`)
      .lastInsertRowid
  )

  db.run(`INSERT INTO settings (id) VALUES (1)`)

  return { db, adminId, staffId, svcFoot, svcFull, svcOil, plan500 }
}

/** 插一个会员，可指定初始余额（分）。 */
export function makeMember(
  db: Database,
  opts: { name?: string; phone?: string; balanceCents?: number } = {}
): number {
  const name = opts.name ?? '张三'
  const phone = opts.phone ?? '13800000001'
  const balance = opts.balanceCents ?? 0
  const id = Number(
    db.run(
      `INSERT INTO members (card_no, name, phone, balance_cents) VALUES (?, ?, ?, ?)`,
      [`M-${phone}`, name, phone, balance]
    ).lastInsertRowid
  )
  return id
}

/** 读会员当前余额（分）。 */
export function balanceOf(db: Database, memberId: number): number {
  return db
    .query<{ b: number }, [number]>(`SELECT balance_cents b FROM members WHERE id = ?`)
    .get(memberId)!.b
}
```

- [ ] **Step 2: 冒烟验证夹具可用**

Run: `bun test tests/db/seed.test.ts`
Expected: PASS（夹具尚未被引用，此步仅确认没有语法错误影响既有测试）

- [ ] **Step 3: 提交**

```bash
git add tests/helpers/fixture.ts
git commit -m "test: 测试夹具"
```

---

## Stage 3：共享类型与认证

### Task 10: shared/types.ts — 前后端共用 DTO

**Files:**
- Create: `src/shared/types.ts`

- [ ] **Step 1: 写入类型定义（第一段：通用与认证）**

```ts
// src/shared/types.ts
// 前后端共用的 DTO。约定：本文件所有金额字段单位为「元」（number，两位小数）。
// service 层内部与数据库一律用「分」，字段名带 Cents 后缀以区分。

export type ApiOk<T> = { success: true; data: T }
export type ApiErr = { success: false; error: { code: string; message: string } }
export type ApiResp<T> = ApiOk<T> | ApiErr

export type Role = 'admin' | 'staff'
export type Gender = '男' | '女' | '未知'
export type RechargePayMethod = '现金' | '微信' | '支付宝' | '银行卡' | '其他'
export type OrderPayMethod = '余额' | RechargePayMethod
export type RecordStatus = 'completed' | 'cancelled'
export type BalanceLogType = 'recharge' | 'consume' | 'recharge_cancel' | 'order_cancel'

export const RECHARGE_PAY_METHODS: RechargePayMethod[] = ['现金', '微信', '支付宝', '银行卡', '其他']
export const ORDER_PAY_METHODS: OrderPayMethod[] = ['余额', '现金', '微信', '支付宝', '银行卡', '其他']

export interface CurrentUser {
  id: number
  username: string
  displayName: string
  role: Role
  mustChangePassword: boolean
}

export interface LoginResp {
  token: string
  user: CurrentUser
}

export interface Paged<T> {
  items: T[]
  total: number
  page: number
  pageSize: number
}
```

- [ ] **Step 2: 追加第二段（会员、项目、档位）**

```ts
export interface MemberDto {
  id: number
  cardNo: string
  name: string
  phone: string
  gender: Gender
  birthday: string | null
  balance: number
  totalRecharge: number
  totalConsume: number
  consumeCount: number
  remark: string | null
  createdAt: number
  /** 余额低于门店阈值 */
  lowBalance: boolean
}

export interface MemberDetailDto extends MemberDto {
  recentRecharges: RechargeDto[]
  recentOrders: OrderDto[]
}

export interface SaveMemberReq {
  name: string
  phone: string
  gender?: Gender
  birthday?: string | null
  remark?: string | null
}

export interface ServiceDto {
  id: number
  name: string
  price: number
  durationMinutes: number | null
  sortOrder: number
  isEnabled: boolean
}

export interface SaveServiceReq {
  name: string
  price: number
  durationMinutes?: number | null
  sortOrder?: number
  isEnabled?: boolean
}

export interface RechargePlanDto {
  id: number
  pay: number
  gift: number
  /** 到账 = pay + gift */
  total: number
  sortOrder: number
  isEnabled: boolean
}

export interface SaveRechargePlansReq {
  plans: Array<{ pay: number; gift: number; sortOrder?: number; isEnabled?: boolean }>
}
```

- [ ] **Step 3: 追加第三段（充值、订单、流水、统计）**

```ts
export interface RechargeDto {
  id: number
  rechargeNo: string
  memberId: number
  memberName: string
  planId: number | null
  pay: number
  gift: number
  total: number
  payMethod: RechargePayMethod
  status: RecordStatus
  cancelledAt: number | null
  remark: string | null
  operatorName: string
  createdAt: number
}

export interface CreateRechargeReq {
  memberId: number
  /** 二选一：选档位 或 自定义金额（元） */
  planId?: number
  customAmount?: number
  payMethod: RechargePayMethod
  remark?: string
}

export interface CreateRechargeResp {
  rechargeNo: string
  total: number
  balanceAfter: number
}

export interface OrderItemDto {
  serviceId: number | null
  serviceName: string
  price: number
  quantity: number
  subtotal: number
}

export interface OrderDto {
  id: number
  orderNo: string
  memberId: number | null
  memberName: string | null
  total: number
  pay: number
  discount: number
  payMethod: OrderPayMethod
  balanceAfter: number | null
  status: RecordStatus
  cancelledAt: number | null
  remark: string | null
  operatorName: string
  createdAt: number
  items: OrderItemDto[]
}

export interface CreateOrderReq {
  /** 省略即散客 */
  memberId?: number
  items: Array<{ serviceId: number; quantity: number }>
  payMethod: OrderPayMethod
  /** 实收，省略则等于原价合计。允许低于原价（抹零） */
  payAmount?: number
  remark?: string
}

export interface CreateOrderResp {
  orderNo: string
  total: number
  pay: number
  balanceAfter: number | null
}

export interface BalanceLogDto {
  id: number
  type: BalanceLogType
  change: number
  before: number
  after: number
  relatedType: 'recharge' | 'order' | null
  relatedId: number | null
  remark: string | null
  operatorName: string
  createdAt: number
}

export interface TodayStatsDto {
  /** 实收现金流 = 充值实付 + 非余额支付订单实收 */
  revenue: number
  /** 全部订单实收，含划卡 */
  serviceFlow: number
  orderCount: number
  newMemberCount: number
  rechargeAmount: number
  giftAmount: number
}

export interface ServiceRankDto {
  serviceId: number | null
  serviceName: string
  count: number
  amount: number
}

export interface SettingsDto {
  storeName: string
  storePhone: string | null
  storeAddress: string | null
  businessHours: string | null
  lowBalanceThreshold: number
}
```

- [ ] **Step 4: 类型检查**

Run: `bun run typecheck`
Expected: 无错误（此时只有类型定义，无实现引用）

- [ ] **Step 5: 提交**

```bash
git add src/shared/types.ts
git commit -m "feat: 前后端共享 DTO 类型"
```

---

### Task 11: auth.ts + admin.service.ts — 登录与改密

**Files:**
- Create: `src/lib/auth.ts`, `src/services/admin.service.ts`
- Test: `tests/services/admin.service.test.ts`

- [ ] **Step 1: 写失败测试**

```ts
// tests/services/admin.service.test.ts
import { describe, expect, test } from 'bun:test'
import { makeFixture } from '../helpers/fixture'
import { login, changePassword, getAdminById } from '@/services/admin.service'
import { BizError } from '@/lib/errors'

describe('login', () => {
  test('正确凭据返回用户信息', async () => {
    const { db } = await makeFixture()
    const user = await login(db, 'boss', 'pw123456')
    expect(user.username).toBe('boss')
    expect(user.role).toBe('admin')
    expect(user.displayName).toBe('店长')
    db.close()
  })

  test('密码错误抛 BAD_CREDENTIALS', async () => {
    const { db } = await makeFixture()
    await expect(login(db, 'boss', 'wrong')).rejects.toThrow(BizError)
    await expect(login(db, 'boss', 'wrong')).rejects.toMatchObject({ code: 'BAD_CREDENTIALS' })
    db.close()
  })

  test('用户不存在抛 BAD_CREDENTIALS（不泄露账号是否存在）', async () => {
    const { db } = await makeFixture()
    await expect(login(db, 'nobody', 'pw123456')).rejects.toMatchObject({
      code: 'BAD_CREDENTIALS',
      message: '账号或密码错误',
    })
    db.close()
  })

  test('账号被停用抛 FORBIDDEN', async () => {
    const { db, staffId } = await makeFixture()
    db.run(`UPDATE admins SET status = 0 WHERE id = ?`, [staffId])
    await expect(login(db, 'qt', 'pw123456')).rejects.toMatchObject({ code: 'FORBIDDEN' })
    db.close()
  })
})

describe('changePassword', () => {
  test('旧密码正确则更新成功，并清除强制改密标记', async () => {
    const { db, adminId } = await makeFixture()
    db.run(`UPDATE admins SET must_change_password = 1 WHERE id = ?`, [adminId])
    await changePassword(db, adminId, 'pw123456', 'newpw8888')
    const user = await login(db, 'boss', 'newpw8888')
    expect(user.mustChangePassword).toBe(false)
    db.close()
  })

  test('旧密码错误抛 BAD_CREDENTIALS，密码不变', async () => {
    const { db, adminId } = await makeFixture()
    await expect(changePassword(db, adminId, 'wrong', 'newpw8888')).rejects.toMatchObject({
      code: 'BAD_CREDENTIALS',
    })
    await expect(login(db, 'boss', 'pw123456')).resolves.toBeTruthy()
    db.close()
  })

  test('新密码少于 6 位被拒', async () => {
    const { db, adminId } = await makeFixture()
    await expect(changePassword(db, adminId, 'pw123456', '123')).rejects.toMatchObject({
      code: 'WEAK_PASSWORD',
    })
    db.close()
  })

  test('新密码与旧密码相同被拒', async () => {
    const { db, adminId } = await makeFixture()
    await expect(changePassword(db, adminId, 'pw123456', 'pw123456')).rejects.toMatchObject({
      code: 'SAME_PASSWORD',
    })
    db.close()
  })
})

describe('getAdminById', () => {
  test('存在则返回，不存在抛错', async () => {
    const { db, adminId } = await makeFixture()
    expect(getAdminById(db, adminId).username).toBe('boss')
    expect(() => getAdminById(db, 9999)).toThrow(BizError)
    db.close()
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `bun test tests/services/admin.service.test.ts`
Expected: FAIL — 模块不存在

- [ ] **Step 3: 实现 auth.ts**

```ts
// src/lib/auth.ts
import type { Role } from '@/shared/types'

export interface JwtPayload {
  sub: number
  username: string
  role: Role
}

/** JWT 密钥。生产环境由环境变量提供，缺省时用固定值（单机本地服务，风险可接受）。 */
export const JWT_SECRET = process.env.JWT_SECRET ?? 'massage-pos-local-secret-2026'

export const JWT_EXP = '7d'

export function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return Bun.password.verify(plain, hash)
}
```

- [ ] **Step 4: 实现 admin.service.ts**

```ts
// src/services/admin.service.ts
import type { Database } from 'bun:sqlite'
import { BizError } from '@/lib/errors'
import { verifyPassword } from '@/lib/auth'
import { hashPassword } from '@/db/seed'
import type { CurrentUser, Role } from '@/shared/types'

interface AdminRow {
  id: number
  username: string
  password_hash: string
  display_name: string
  role: Role
  must_change_password: number
  status: number
}

const SELECT_ADMIN = `SELECT id, username, password_hash, display_name, role,
  must_change_password, status FROM admins`

const toCurrentUser = (r: AdminRow): CurrentUser => ({
  id: r.id,
  username: r.username,
  displayName: r.display_name,
  role: r.role,
  mustChangePassword: r.must_change_password === 1,
})

/** 校验账号密码。失败时统一报「账号或密码错误」，不区分账号是否存在。 */
export async function login(db: Database, username: string, password: string): Promise<CurrentUser> {
  const row = db.query<AdminRow, [string]>(`${SELECT_ADMIN} WHERE username = ?`).get(username)
  if (!row) throw new BizError('BAD_CREDENTIALS', '账号或密码错误')
  if (!(await verifyPassword(password, row.password_hash))) {
    throw new BizError('BAD_CREDENTIALS', '账号或密码错误')
  }
  if (row.status !== 1) throw new BizError('FORBIDDEN', '账号已停用，请联系店长')
  return toCurrentUser(row)
}

export function getAdminById(db: Database, id: number): CurrentUser {
  const row = db.query<AdminRow, [number]>(`${SELECT_ADMIN} WHERE id = ?`).get(id)
  if (!row) throw new BizError('UNAUTHORIZED', '登录状态已失效，请重新登录')
  return toCurrentUser(row)
}

export async function changePassword(
  db: Database,
  adminId: number,
  oldPassword: string,
  newPassword: string
): Promise<void> {
  const row = db.query<AdminRow, [number]>(`${SELECT_ADMIN} WHERE id = ?`).get(adminId)
  if (!row) throw new BizError('UNAUTHORIZED', '登录状态已失效，请重新登录')
  if (!(await verifyPassword(oldPassword, row.password_hash))) {
    throw new BizError('BAD_CREDENTIALS', '原密码错误')
  }
  if (newPassword.length < 6) throw new BizError('WEAK_PASSWORD', '新密码至少 6 位')
  if (newPassword === oldPassword) throw new BizError('SAME_PASSWORD', '新密码不能与原密码相同')

  const hash = await hashPassword(newPassword)
  db.run(`UPDATE admins SET password_hash = ?, must_change_password = 0 WHERE id = ?`, [hash, adminId])
}
```

- [ ] **Step 5: 运行测试确认通过**

Run: `bun test tests/services/admin.service.test.ts`
Expected: PASS，9 个用例全过

- [ ] **Step 6: 提交**

```bash
git add src/lib/auth.ts src/services/admin.service.ts tests/services/admin.service.test.ts
git commit -m "feat: 管理员登录与改密码"
```

---

## Stage 4：会员与项目 service

### Task 12: member.service.ts — 会员 CRUD

**Files:**
- Create: `src/services/member.service.ts`
- Test: `tests/services/member.service.test.ts`

- [ ] **Step 1: 写失败测试（第一段：创建与查重）**

```ts
// tests/services/member.service.test.ts
import { describe, expect, test } from 'bun:test'
import { makeFixture, makeMember } from '../helpers/fixture'
import {
  createMember, updateMember, deleteMember, getMemberById,
  listMembers, listBalanceLogs,
} from '@/services/member.service'

describe('createMember', () => {
  test('创建成功并自动生成卡号', async () => {
    const { db, adminId } = await makeFixture()
    const m = createMember(db, { name: '王五', phone: '13900000001' }, adminId)
    expect(m.id).toBeGreaterThan(0)
    expect(m.cardNo).toMatch(/^M\d{8}\d{4}$/)
    expect(m.balanceCents).toBe(0)
    expect(m.gender).toBe('未知')
    db.close()
  })

  test('卡号序号按当日已有会员数递增', async () => {
    const { db, adminId } = await makeFixture()
    const a = createMember(db, { name: 'A', phone: '13900000001' }, adminId)
    const b = createMember(db, { name: 'B', phone: '13900000002' }, adminId)
    expect(a.cardNo).not.toBe(b.cardNo)
    expect(Number(b.cardNo.slice(-4))).toBe(Number(a.cardNo.slice(-4)) + 1)
    db.close()
  })

  test('手机号重复抛 PHONE_DUPLICATED', async () => {
    const { db, adminId } = await makeFixture()
    createMember(db, { name: 'A', phone: '13900000001' }, adminId)
    expect(() => createMember(db, { name: 'B', phone: '13900000001' }, adminId)).toThrow(
      '该手机号已被使用'
    )
    db.close()
  })

  test('软删除后手机号可复用', async () => {
    const { db, adminId } = await makeFixture()
    const a = createMember(db, { name: 'A', phone: '13900000001' }, adminId)
    deleteMember(db, a.id)
    const b = createMember(db, { name: 'B', phone: '13900000001' }, adminId)
    expect(b.id).not.toBe(a.id)
    db.close()
  })

  test('姓名为空或手机号非 11 位被拒', async () => {
    const { db, adminId } = await makeFixture()
    expect(() => createMember(db, { name: '  ', phone: '13900000001' }, adminId)).toThrow('姓名不能为空')
    expect(() => createMember(db, { name: 'A', phone: '139' }, adminId)).toThrow('手机号应为 11 位数字')
    db.close()
  })

  test('姓名首尾空格被裁剪', async () => {
    const { db, adminId } = await makeFixture()
    const m = createMember(db, { name: '  李四  ', phone: '13900000009' }, adminId)
    expect(m.name).toBe('李四')
    db.close()
  })
})
```

- [ ] **Step 2: 追加测试（第二段：更新、删除、查询）**

```ts
describe('updateMember', () => {
  test('更新姓名与备注', async () => {
    const { db, adminId } = await makeFixture()
    const m = createMember(db, { name: 'A', phone: '13900000001' }, adminId)
    updateMember(db, m.id, { name: '新名', phone: '13900000001', remark: '老顾客' })
    const got = getMemberById(db, m.id)
    expect(got.name).toBe('新名')
    expect(got.remark).toBe('老顾客')
    db.close()
  })

  test('改成别人的手机号被拒', async () => {
    const { db, adminId } = await makeFixture()
    const a = createMember(db, { name: 'A', phone: '13900000001' }, adminId)
    createMember(db, { name: 'B', phone: '13900000002' }, adminId)
    expect(() => updateMember(db, a.id, { name: 'A', phone: '13900000002' })).toThrow('该手机号已被使用')
    db.close()
  })

  test('保持自己的手机号不报重复', async () => {
    const { db, adminId } = await makeFixture()
    const a = createMember(db, { name: 'A', phone: '13900000001' }, adminId)
    expect(() => updateMember(db, a.id, { name: 'A2', phone: '13900000001' })).not.toThrow()
    db.close()
  })

  test('查重忽略已删除会员', async () => {
    const { db, adminId } = await makeFixture()
    const dead = createMember(db, { name: 'D', phone: '13900000003' }, adminId)
    deleteMember(db, dead.id)
    const a = createMember(db, { name: 'A', phone: '13900000001' }, adminId)
    expect(() => updateMember(db, a.id, { name: 'A', phone: '13900000003' })).not.toThrow()
    db.close()
  })

  test('更新不存在的会员抛 MEMBER_NOT_FOUND', async () => {
    const { db } = await makeFixture()
    expect(() => updateMember(db, 9999, { name: 'X', phone: '13900000001' })).toThrow('会员不存在')
    db.close()
  })
})

describe('deleteMember / getMemberById', () => {
  test('软删除后查不到', async () => {
    const { db, adminId } = await makeFixture()
    const m = createMember(db, { name: 'A', phone: '13900000001' }, adminId)
    deleteMember(db, m.id)
    expect(() => getMemberById(db, m.id)).toThrow('会员不存在')
    db.close()
  })

  test('删除时返回是否有余额，供前端二次确认', async () => {
    const { db } = await makeFixture()
    const id = makeMember(db, { balanceCents: 38000 })
    const res = deleteMember(db, id)
    expect(res.hadBalanceCents).toBe(38000)
    db.close()
  })

  test('重复删除抛 MEMBER_NOT_FOUND', async () => {
    const { db, adminId } = await makeFixture()
    const m = createMember(db, { name: 'A', phone: '13900000001' }, adminId)
    deleteMember(db, m.id)
    expect(() => deleteMember(db, m.id)).toThrow('会员不存在')
    db.close()
  })
})

describe('listMembers', () => {
  test('分页返回并按创建时间倒序', async () => {
    const { db, adminId } = await makeFixture()
    for (let i = 1; i <= 5; i++) {
      createMember(db, { name: `会员${i}`, phone: `1390000000${i}` }, adminId)
    }
    const page1 = listMembers(db, { page: 1, pageSize: 2 })
    expect(page1.total).toBe(5)
    expect(page1.items).toHaveLength(2)
    const page3 = listMembers(db, { page: 3, pageSize: 2 })
    expect(page3.items).toHaveLength(1)
    db.close()
  })

  test('按姓名、手机号、卡号模糊搜索', async () => {
    const { db, adminId } = await makeFixture()
    const m = createMember(db, { name: '张伟', phone: '13911112222' }, adminId)
    createMember(db, { name: '李娜', phone: '13833334444' }, adminId)
    expect(listMembers(db, { q: '张' }).items).toHaveLength(1)
    expect(listMembers(db, { q: '1111' }).items).toHaveLength(1)
    expect(listMembers(db, { q: m.cardNo }).items).toHaveLength(1)
    expect(listMembers(db, { q: '不存在' }).items).toHaveLength(0)
    db.close()
  })

  test('不返回已删除会员', async () => {
    const { db, adminId } = await makeFixture()
    const m = createMember(db, { name: 'A', phone: '13900000001' }, adminId)
    deleteMember(db, m.id)
    expect(listMembers(db, {}).total).toBe(0)
    db.close()
  })

  test('lowBalance 筛选低于阈值的会员', async () => {
    const { db } = await makeFixture()
    makeMember(db, { phone: '13900000001', balanceCents: 1000 })
    makeMember(db, { phone: '13900000002', balanceCents: 90000 })
    const res = listMembers(db, { lowBalance: true })
    expect(res.items).toHaveLength(1)
    expect(res.items[0]!.balanceCents).toBe(1000)
    db.close()
  })
})
```

- [ ] **Step 3: 运行测试确认失败**

Run: `bun test tests/services/member.service.test.ts`
Expected: FAIL — 模块不存在

- [ ] **Step 4: 实现 member.service.ts（第一段：类型与查询）**

```ts
// src/services/member.service.ts
import type { Database } from 'bun:sqlite'
import { BizError } from '@/lib/errors'
import { genCardNo } from '@/lib/no-gen'
import { nowTs, todayRange } from '@/lib/date'
import type { Gender } from '@/shared/types'

export interface MemberRow {
  id: number
  card_no: string
  name: string
  phone: string
  gender: Gender
  birthday: string | null
  balance_cents: number
  total_recharge_cents: number
  total_consume_cents: number
  consume_count: number
  remark: string | null
  created_at: number
}

/** service 层对外的会员模型，金额单位为分。 */
export interface Member {
  id: number
  cardNo: string
  name: string
  phone: string
  gender: Gender
  birthday: string | null
  balanceCents: number
  totalRechargeCents: number
  totalConsumeCents: number
  consumeCount: number
  remark: string | null
  createdAt: number
}

const SELECT_MEMBER = `SELECT id, card_no, name, phone, gender, birthday, balance_cents,
  total_recharge_cents, total_consume_cents, consume_count, remark, created_at FROM members`

export const toMember = (r: MemberRow): Member => ({
  id: r.id,
  cardNo: r.card_no,
  name: r.name,
  phone: r.phone,
  gender: r.gender,
  birthday: r.birthday,
  balanceCents: r.balance_cents,
  totalRechargeCents: r.total_recharge_cents,
  totalConsumeCents: r.total_consume_cents,
  consumeCount: r.consume_count,
  remark: r.remark,
  createdAt: r.created_at,
})

/** 取活跃会员，不存在或已删除则抛错。收银与充值都靠它做前置校验。 */
export function getMemberById(db: Database, id: number): Member {
  const row = db
    .query<MemberRow, [number]>(`${SELECT_MEMBER} WHERE id = ? AND deleted_at IS NULL`)
    .get(id)
  if (!row) throw new BizError('MEMBER_NOT_FOUND', '会员不存在')
  return toMember(row)
}

export function getLowBalanceThreshold(db: Database): number {
  return (
    db
      .query<{ t: number }, []>(`SELECT low_balance_threshold_cents t FROM settings WHERE id = 1`)
      .get()?.t ?? 5000
  )
}
```

- [ ] **Step 5: 实现第二段（创建、更新、删除）**

```ts
function assertValidInput(name: string, phone: string): { name: string; phone: string } {
  const n = name.trim()
  if (!n) throw new BizError('INVALID_INPUT', '姓名不能为空')
  const p = phone.trim()
  if (!/^\d{11}$/.test(p)) throw new BizError('INVALID_INPUT', '手机号应为 11 位数字')
  return { name: n, phone: p }
}

/** 手机号查重，只看未删除的会员。excludeId 用于更新时排除自己。 */
function assertPhoneAvailable(db: Database, phone: string, excludeId?: number): void {
  const row = db
    .query<{ id: number }, [string]>(
      `SELECT id FROM members WHERE phone = ? AND deleted_at IS NULL`
    )
    .get(phone)
  if (row && row.id !== excludeId) throw new BizError('PHONE_DUPLICATED', '该手机号已被使用')
}

export interface SaveMemberInput {
  name: string
  phone: string
  gender?: Gender
  birthday?: string | null
  remark?: string | null
}

export function createMember(db: Database, input: SaveMemberInput, _operatorId: number): Member {
  const { name, phone } = assertValidInput(input.name, input.phone)
  assertPhoneAvailable(db, phone)

  // 卡号序号 = 当日已建会员数 + 1，UNIQUE 约束兜底
  const { startTs, endTs } = todayRange()
  const { c } = db
    .query<{ c: number }, [number, number]>(
      `SELECT COUNT(*) c FROM members WHERE created_at >= ? AND created_at < ?`
    )
    .get(startTs, endTs)!
  const cardNo = genCardNo(c + 1)

  const id = Number(
    db.run(
      `INSERT INTO members (card_no, name, phone, gender, birthday, remark)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [cardNo, name, phone, input.gender ?? '未知', input.birthday ?? null, input.remark ?? null]
    ).lastInsertRowid
  )
  return getMemberById(db, id)
}

export function updateMember(db: Database, id: number, input: SaveMemberInput): Member {
  getMemberById(db, id)
  const { name, phone } = assertValidInput(input.name, input.phone)
  assertPhoneAvailable(db, phone, id)

  db.run(
    `UPDATE members SET name = ?, phone = ?, gender = ?, birthday = ?, remark = ?,
       updated_at = ? WHERE id = ?`,
    [name, phone, input.gender ?? '未知', input.birthday ?? null, input.remark ?? null, nowTs(), id]
  )
  return getMemberById(db, id)
}

/** 软删除。返回删除时的余额，供前端提示「该会员仍有余额」。 */
export function deleteMember(db: Database, id: number): { hadBalanceCents: number } {
  const m = getMemberById(db, id)
  db.run(`UPDATE members SET deleted_at = ?, updated_at = ? WHERE id = ?`, [nowTs(), nowTs(), id])
  return { hadBalanceCents: m.balanceCents }
}
```

- [ ] **Step 6: 实现第三段（列表与流水）**

```ts
export interface ListMembersQuery {
  q?: string
  page?: number
  pageSize?: number
  lowBalance?: boolean
}

export function listMembers(
  db: Database,
  query: ListMembersQuery
): { items: Member[]; total: number; page: number; pageSize: number } {
  const page = Math.max(1, query.page ?? 1)
  const pageSize = Math.min(100, Math.max(1, query.pageSize ?? 20))

  const where: string[] = ['deleted_at IS NULL']
  const params: (string | number)[] = []

  if (query.q?.trim()) {
    where.push('(name LIKE ? OR phone LIKE ? OR card_no LIKE ?)')
    const like = `%${query.q.trim()}%`
    params.push(like, like, like)
  }
  if (query.lowBalance) {
    where.push('balance_cents < ?')
    params.push(getLowBalanceThreshold(db))
  }

  const whereSql = `WHERE ${where.join(' AND ')}`
  const { total } = db
    .query<{ total: number }, any[]>(`SELECT COUNT(*) total FROM members ${whereSql}`)
    .get(...params)!

  const items = db
    .query<MemberRow, any[]>(
      `${SELECT_MEMBER} ${whereSql} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`
    )
    .all(...params, pageSize, (page - 1) * pageSize)
    .map(toMember)

  return { items, total, page, pageSize }
}

export interface BalanceLog {
  id: number
  type: 'recharge' | 'consume' | 'recharge_cancel' | 'order_cancel'
  changeCents: number
  beforeCents: number
  afterCents: number
  relatedType: 'recharge' | 'order' | null
  relatedId: number | null
  remark: string | null
  operatorName: string
  createdAt: number
}

export function listBalanceLogs(
  db: Database,
  memberId: number,
  opts: { page?: number; pageSize?: number } = {}
): { items: BalanceLog[]; total: number; page: number; pageSize: number } {
  const page = Math.max(1, opts.page ?? 1)
  const pageSize = Math.min(100, Math.max(1, opts.pageSize ?? 20))

  const { total } = db
    .query<{ total: number }, [number]>(`SELECT COUNT(*) total FROM balance_logs WHERE member_id = ?`)
    .get(memberId)!

  const items = db
    .query<any, [number, number, number]>(
      `SELECT bl.id, bl.type, bl.change_cents, bl.before_cents, bl.after_cents,
              bl.related_type, bl.related_id, bl.remark, bl.created_at,
              a.display_name AS operator_name
         FROM balance_logs bl
         JOIN admins a ON a.id = bl.operator_id
        WHERE bl.member_id = ?
        ORDER BY bl.created_at DESC, bl.id DESC
        LIMIT ? OFFSET ?`
    )
    .all(memberId, pageSize, (page - 1) * pageSize)
    .map(r => ({
      id: r.id,
      type: r.type,
      changeCents: r.change_cents,
      beforeCents: r.before_cents,
      afterCents: r.after_cents,
      relatedType: r.related_type,
      relatedId: r.related_id,
      remark: r.remark,
      operatorName: r.operator_name,
      createdAt: r.created_at,
    }))

  return { items, total, page, pageSize }
}
```

- [ ] **Step 7: 运行测试确认通过**

Run: `bun test tests/services/member.service.test.ts`
Expected: PASS，18 个用例全过

- [ ] **Step 8: 提交**

```bash
git add src/services/member.service.ts tests/services/member.service.test.ts
git commit -m "feat: 会员 CRUD 与搜索"
```

---

### Task 13: service.service.ts — 项目与充值档位

**Files:**
- Create: `src/services/service.service.ts`
- Test: `tests/services/service.service.test.ts`

- [ ] **Step 1: 写失败测试**

```ts
// tests/services/service.service.test.ts
import { describe, expect, test } from 'bun:test'
import { makeFixture } from '../helpers/fixture'
import {
  listServices, createService, updateService, deleteService, getEnabledService,
  listRechargePlans, replaceRechargePlans, getRechargePlan,
} from '@/services/service.service'

describe('listServices', () => {
  test('默认只返回启用项目，按 sort_order 升序', async () => {
    const { db, svcFoot } = await makeFixture()
    db.run(`UPDATE services SET is_enabled = 0 WHERE id = ?`, [svcFoot])
    const list = listServices(db, {})
    expect(list).toHaveLength(2)
    expect(list[0]!.name).toBe('全身按摩')
    db.close()
  })

  test('includeDisabled 返回全部（含停用，不含已删）', async () => {
    const { db, svcFoot, svcOil } = await makeFixture()
    db.run(`UPDATE services SET is_enabled = 0 WHERE id = ?`, [svcFoot])
    deleteService(db, svcOil)
    expect(listServices(db, { includeDisabled: true })).toHaveLength(2)
    db.close()
  })
})

describe('createService', () => {
  test('创建成功', async () => {
    const { db } = await makeFixture()
    const s = createService(db, { name: '肩颈理疗', priceCents: 9800, durationMinutes: 45 })
    expect(s.id).toBeGreaterThan(0)
    expect(s.priceCents).toBe(9800)
    expect(s.isEnabled).toBe(true)
    db.close()
  })

  test('价格必须大于 0', async () => {
    const { db } = await makeFixture()
    expect(() => createService(db, { name: 'X', priceCents: 0 })).toThrow('价格必须大于 0')
    expect(() => createService(db, { name: 'X', priceCents: -100 })).toThrow('价格必须大于 0')
    db.close()
  })

  test('名称不能为空', async () => {
    const { db } = await makeFixture()
    expect(() => createService(db, { name: '   ', priceCents: 100 })).toThrow('项目名称不能为空')
    db.close()
  })
})

describe('updateService', () => {
  test('改价不影响已有订单明细（明细为快照）', async () => {
    const { db, svcFoot, adminId } = await makeFixture()
    db.run(
      `INSERT INTO orders (order_no, total_cents, pay_cents, pay_method, operator_id)
       VALUES ('O1', 6000, 6000, '现金', ?)`,
      [adminId]
    )
    db.run(
      `INSERT INTO order_items (order_id, service_id, service_name, price_cents, quantity, subtotal_cents)
       VALUES (1, ?, '足疗', 6000, 1, 6000)`,
      [svcFoot]
    )
    updateService(db, svcFoot, { name: '足疗（升级）', priceCents: 8800 })
    const item = db
      .query<{ service_name: string; price_cents: number }, []>(
        `SELECT service_name, price_cents FROM order_items WHERE order_id = 1`
      )
      .get()!
    expect(item.service_name).toBe('足疗')
    expect(item.price_cents).toBe(6000)
    db.close()
  })

  test('停用项目', async () => {
    const { db, svcFoot } = await makeFixture()
    updateService(db, svcFoot, { name: '足疗', priceCents: 6000, isEnabled: false })
    expect(listServices(db, {})).toHaveLength(2)
    db.close()
  })

  test('不存在抛 SERVICE_NOT_FOUND', async () => {
    const { db } = await makeFixture()
    expect(() => updateService(db, 9999, { name: 'X', priceCents: 100 })).toThrow('项目不存在')
    db.close()
  })
})

describe('getEnabledService', () => {
  test('启用项目返回，停用项目返回 null', async () => {
    const { db, svcFoot } = await makeFixture()
    expect(getEnabledService(db, svcFoot)?.name).toBe('足疗')
    updateService(db, svcFoot, { name: '足疗', priceCents: 6000, isEnabled: false })
    expect(getEnabledService(db, svcFoot)).toBeNull()
    db.close()
  })

  test('已删除项目返回 null', async () => {
    const { db, svcFoot } = await makeFixture()
    deleteService(db, svcFoot)
    expect(getEnabledService(db, svcFoot)).toBeNull()
    db.close()
  })
})

describe('recharge plans', () => {
  test('列出启用档位并计算到账总额', async () => {
    const { db } = await makeFixture()
    const plans = listRechargePlans(db)
    expect(plans).toHaveLength(1)
    expect(plans[0]!.payCents).toBe(50000)
    expect(plans[0]!.giftCents).toBe(8000)
    expect(plans[0]!.totalCents).toBe(58000)
    db.close()
  })

  test('覆盖式保存档位', async () => {
    const { db } = await makeFixture()
    replaceRechargePlans(db, [
      { payCents: 20000, giftCents: 1000 },
      { payCents: 100000, giftCents: 25000 },
    ])
    const plans = listRechargePlans(db)
    expect(plans).toHaveLength(2)
    expect(plans[0]!.payCents).toBe(20000)
    expect(plans[1]!.giftCents).toBe(25000)
    db.close()
  })

  test('保存时校验金额', async () => {
    const { db } = await makeFixture()
    expect(() => replaceRechargePlans(db, [{ payCents: 0, giftCents: 0 }])).toThrow('充值金额必须大于 0')
    expect(() => replaceRechargePlans(db, [{ payCents: 100, giftCents: -1 }])).toThrow('赠送金额不能为负')
    db.close()
  })

  test('已被历史充值引用的旧档位不会被物理删除', async () => {
    const { db, plan500, adminId } = await makeFixture()
    db.run(`INSERT INTO members (card_no, name, phone) VALUES ('M1', '张三', '13800000001')`)
    db.run(
      `INSERT INTO recharges (recharge_no, member_id, plan_id, pay_cents, gift_cents, total_cents, pay_method, operator_id)
       VALUES ('R1', 1, ?, 50000, 8000, 58000, '现金', ?)`,
      [plan500, adminId]
    )
    replaceRechargePlans(db, [{ payCents: 20000, giftCents: 1000 }])
    // 旧档位被停用而非删除，外键不断裂
    const old = db
      .query<{ is_enabled: number }, [number]>(`SELECT is_enabled FROM recharge_plans WHERE id = ?`)
      .get(plan500)
    expect(old?.is_enabled).toBe(0)
    expect(listRechargePlans(db)).toHaveLength(1)
    db.close()
  })

  test('getRechargePlan 只返回启用档位', async () => {
    const { db, plan500 } = await makeFixture()
    expect(getRechargePlan(db, plan500)?.payCents).toBe(50000)
    db.run(`UPDATE recharge_plans SET is_enabled = 0 WHERE id = ?`, [plan500])
    expect(getRechargePlan(db, plan500)).toBeNull()
    db.close()
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `bun test tests/services/service.service.test.ts`
Expected: FAIL — 模块不存在

- [ ] **Step 3: 实现第一段（项目）**

```ts
// src/services/service.service.ts
import type { Database } from 'bun:sqlite'
import { BizError } from '@/lib/errors'
import { nowTs } from '@/lib/date'

export interface ServiceItem {
  id: number
  name: string
  priceCents: number
  durationMinutes: number | null
  sortOrder: number
  isEnabled: boolean
}

interface ServiceRow {
  id: number
  name: string
  price_cents: number
  duration_minutes: number | null
  sort_order: number
  is_enabled: number
}

const SELECT_SERVICE = `SELECT id, name, price_cents, duration_minutes, sort_order, is_enabled FROM services`

const toService = (r: ServiceRow): ServiceItem => ({
  id: r.id,
  name: r.name,
  priceCents: r.price_cents,
  durationMinutes: r.duration_minutes,
  sortOrder: r.sort_order,
  isEnabled: r.is_enabled === 1,
})

export function listServices(db: Database, opts: { includeDisabled?: boolean }): ServiceItem[] {
  const cond = opts.includeDisabled ? '' : 'AND is_enabled = 1'
  return db
    .query<ServiceRow, []>(
      `${SELECT_SERVICE} WHERE deleted_at IS NULL ${cond} ORDER BY sort_order ASC, id ASC`
    )
    .all()
    .map(toService)
}

/** 收银时取项目。停用或已删除返回 null，由调用方决定报什么错。 */
export function getEnabledService(db: Database, id: number): ServiceItem | null {
  const row = db
    .query<ServiceRow, [number]>(
      `${SELECT_SERVICE} WHERE id = ? AND deleted_at IS NULL AND is_enabled = 1`
    )
    .get(id)
  return row ? toService(row) : null
}

export interface SaveServiceInput {
  name: string
  priceCents: number
  durationMinutes?: number | null
  sortOrder?: number
  isEnabled?: boolean
}

function assertServiceInput(input: SaveServiceInput): string {
  const name = input.name.trim()
  if (!name) throw new BizError('INVALID_INPUT', '项目名称不能为空')
  if (!Number.isInteger(input.priceCents) || input.priceCents <= 0) {
    throw new BizError('INVALID_INPUT', '价格必须大于 0')
  }
  return name
}

export function createService(db: Database, input: SaveServiceInput): ServiceItem {
  const name = assertServiceInput(input)
  const id = Number(
    db.run(
      `INSERT INTO services (name, price_cents, duration_minutes, sort_order, is_enabled)
       VALUES (?, ?, ?, ?, ?)`,
      [
        name,
        input.priceCents,
        input.durationMinutes ?? null,
        input.sortOrder ?? 0,
        input.isEnabled === false ? 0 : 1,
      ]
    ).lastInsertRowid
  )
  return toService(db.query<ServiceRow, [number]>(`${SELECT_SERVICE} WHERE id = ?`).get(id)!)
}

export function updateService(db: Database, id: number, input: SaveServiceInput): ServiceItem {
  const existing = db
    .query<ServiceRow, [number]>(`${SELECT_SERVICE} WHERE id = ? AND deleted_at IS NULL`)
    .get(id)
  if (!existing) throw new BizError('SERVICE_NOT_FOUND', '项目不存在')

  const name = assertServiceInput(input)
  db.run(
    `UPDATE services SET name = ?, price_cents = ?, duration_minutes = ?, sort_order = ?, is_enabled = ?
       WHERE id = ?`,
    [
      name,
      input.priceCents,
      input.durationMinutes ?? null,
      input.sortOrder ?? existing.sort_order,
      input.isEnabled === false ? 0 : 1,
      id,
    ]
  )
  return toService(db.query<ServiceRow, [number]>(`${SELECT_SERVICE} WHERE id = ?`).get(id)!)
}

/** 软删除。历史订单明细已有名称与价格快照，不受影响。 */
export function deleteService(db: Database, id: number): void {
  const row = db
    .query<{ id: number }, [number]>(`SELECT id FROM services WHERE id = ? AND deleted_at IS NULL`)
    .get(id)
  if (!row) throw new BizError('SERVICE_NOT_FOUND', '项目不存在')
  db.run(`UPDATE services SET deleted_at = ? WHERE id = ?`, [nowTs(), id])
}
```

- [ ] **Step 4: 实现第二段（充值档位）**

```ts
export interface RechargePlan {
  id: number
  payCents: number
  giftCents: number
  totalCents: number
  sortOrder: number
  isEnabled: boolean
}

interface PlanRow {
  id: number
  pay_cents: number
  gift_cents: number
  sort_order: number
  is_enabled: number
}

const toPlan = (r: PlanRow): RechargePlan => ({
  id: r.id,
  payCents: r.pay_cents,
  giftCents: r.gift_cents,
  totalCents: r.pay_cents + r.gift_cents,
  sortOrder: r.sort_order,
  isEnabled: r.is_enabled === 1,
})

export function listRechargePlans(db: Database): RechargePlan[] {
  return db
    .query<PlanRow, []>(
      `SELECT id, pay_cents, gift_cents, sort_order, is_enabled FROM recharge_plans
        WHERE is_enabled = 1 ORDER BY sort_order ASC, id ASC`
    )
    .all()
    .map(toPlan)
}

/** 充值时取档位。停用的返回 null。 */
export function getRechargePlan(db: Database, id: number): RechargePlan | null {
  const row = db
    .query<PlanRow, [number]>(
      `SELECT id, pay_cents, gift_cents, sort_order, is_enabled FROM recharge_plans
        WHERE id = ? AND is_enabled = 1`
    )
    .get(id)
  return row ? toPlan(row) : null
}

export interface SavePlanInput {
  payCents: number
  giftCents: number
  sortOrder?: number
}

/**
 * 覆盖式保存档位。旧档位停用而非删除——历史充值记录通过 plan_id 引用它们，
 * 物理删除会断裂外键。
 */
export function replaceRechargePlans(db: Database, plans: SavePlanInput[]): RechargePlan[] {
  for (const p of plans) {
    if (!Number.isInteger(p.payCents) || p.payCents <= 0) {
      throw new BizError('INVALID_INPUT', '充值金额必须大于 0')
    }
    if (!Number.isInteger(p.giftCents) || p.giftCents < 0) {
      throw new BizError('INVALID_INPUT', '赠送金额不能为负')
    }
  }

  db.transaction(() => {
    db.run(`UPDATE recharge_plans SET is_enabled = 0`)
    const insert = db.prepare(
      `INSERT INTO recharge_plans (pay_cents, gift_cents, sort_order, is_enabled) VALUES (?, ?, ?, 1)`
    )
    plans.forEach((p, i) => insert.run(p.payCents, p.giftCents, p.sortOrder ?? i + 1))
  }).immediate()

  return listRechargePlans(db)
}
```

- [ ] **Step 5: 运行测试确认通过**

Run: `bun test tests/services/service.service.test.ts`
Expected: PASS，13 个用例全过

- [ ] **Step 6: 提交**

```bash
git add src/services/service.service.ts tests/services/service.service.test.ts
git commit -m "feat: 项目与充值档位管理"
```

---

## Stage 5：充值（资金逻辑，先测后写）

### Task 14: recharge.service.ts — 充值

**Files:**
- Create: `src/services/recharge.service.ts`
- Test: `tests/services/recharge.service.test.ts`

- [ ] **Step 1: 写失败测试**

```ts
// tests/services/recharge.service.test.ts
import { describe, expect, test } from 'bun:test'
import { makeFixture, makeMember, balanceOf } from '../helpers/fixture'
import { createRecharge, listRecharges } from '@/services/recharge.service'

describe('createRecharge 按档位', () => {
  test('充 500 送 80：余额 +580，累计实付只 +500', async () => {
    const { db, adminId, plan500 } = await makeFixture()
    const memberId = makeMember(db)

    const res = createRecharge(db, { memberId, planId: plan500, payMethod: '现金' }, adminId)

    expect(res.payCents).toBe(50000)
    expect(res.giftCents).toBe(8000)
    expect(res.totalCents).toBe(58000)
    expect(res.balanceAfterCents).toBe(58000)
    expect(balanceOf(db, memberId)).toBe(58000)

    const m = db
      .query<{ total_recharge_cents: number }, [number]>(
        `SELECT total_recharge_cents FROM members WHERE id = ?`
      )
      .get(memberId)!
    expect(m.total_recharge_cents).toBe(50000)
    db.close()
  })

  test('写入充值记录与余额流水各一条', async () => {
    const { db, adminId, plan500 } = await makeFixture()
    const memberId = makeMember(db)
    createRecharge(db, { memberId, planId: plan500, payMethod: '微信' }, adminId)

    const r = db
      .query<any, []>(`SELECT * FROM recharges`)
      .all()
    expect(r).toHaveLength(1)
    expect(r[0].pay_method).toBe('微信')
    expect(r[0].status).toBe('completed')
    expect(r[0].recharge_no).toMatch(/^R\d{12}\d{3}$/)

    const logs = db.query<any, []>(`SELECT * FROM balance_logs`).all()
    expect(logs).toHaveLength(1)
    expect(logs[0].type).toBe('recharge')
    expect(logs[0].change_cents).toBe(58000)
    expect(logs[0].before_cents).toBe(0)
    expect(logs[0].after_cents).toBe(58000)
    expect(logs[0].related_type).toBe('recharge')
    expect(logs[0].related_id).toBe(r[0].id)
    db.close()
  })

  test('在已有余额上叠加', async () => {
    const { db, adminId, plan500 } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 12000 })
    const res = createRecharge(db, { memberId, planId: plan500, payMethod: '现金' }, adminId)
    expect(res.balanceAfterCents).toBe(70000)
    db.close()
  })

  test('档位金额不受前端传值影响', async () => {
    const { db, adminId, plan500 } = await makeFixture()
    const memberId = makeMember(db)
    // 即使多传了 customAmount，选了 planId 就按档位算
    const res = createRecharge(
      db,
      { memberId, planId: plan500, customAmount: 1, payMethod: '现金' } as any,
      adminId
    )
    expect(res.payCents).toBe(50000)
    expect(res.giftCents).toBe(8000)
    db.close()
  })

  test('档位不存在或已停用抛 PLAN_NOT_FOUND', async () => {
    const { db, adminId, plan500 } = await makeFixture()
    const memberId = makeMember(db)
    expect(() => createRecharge(db, { memberId, planId: 9999, payMethod: '现金' }, adminId)).toThrow(
      '充值档位不存在或已停用'
    )
    db.run(`UPDATE recharge_plans SET is_enabled = 0 WHERE id = ?`, [plan500])
    expect(() => createRecharge(db, { memberId, planId: plan500, payMethod: '现金' }, adminId)).toThrow(
      '充值档位不存在或已停用'
    )
    db.close()
  })
})

describe('createRecharge 自定义金额', () => {
  test('自定义金额无赠送，plan_id 为 NULL', async () => {
    const { db, adminId } = await makeFixture()
    const memberId = makeMember(db)
    const res = createRecharge(db, { memberId, customAmountCents: 23400, payMethod: '支付宝' }, adminId)
    expect(res.payCents).toBe(23400)
    expect(res.giftCents).toBe(0)
    expect(res.totalCents).toBe(23400)
    expect(balanceOf(db, memberId)).toBe(23400)
    const row = db.query<{ plan_id: number | null }, []>(`SELECT plan_id FROM recharges`).get()!
    expect(row.plan_id).toBeNull()
    db.close()
  })

  test('金额必须大于 0', async () => {
    const { db, adminId } = await makeFixture()
    const memberId = makeMember(db)
    expect(() => createRecharge(db, { memberId, customAmountCents: 0, payMethod: '现金' }, adminId)).toThrow(
      '充值金额必须大于 0'
    )
    db.close()
  })

  test('既没给档位也没给金额被拒', async () => {
    const { db, adminId } = await makeFixture()
    const memberId = makeMember(db)
    expect(() => createRecharge(db, { memberId, payMethod: '现金' }, adminId)).toThrow(
      '请选择充值档位或输入充值金额'
    )
    db.close()
  })
})

describe('createRecharge 前置校验', () => {
  test('会员不存在抛 MEMBER_NOT_FOUND', async () => {
    const { db, adminId, plan500 } = await makeFixture()
    expect(() => createRecharge(db, { memberId: 9999, planId: plan500, payMethod: '现金' }, adminId)).toThrow(
      '会员不存在'
    )
    db.close()
  })

  test('已删除会员不能充值', async () => {
    const { db, adminId, plan500 } = await makeFixture()
    const memberId = makeMember(db)
    db.run(`UPDATE members SET deleted_at = unixepoch() WHERE id = ?`, [memberId])
    expect(() => createRecharge(db, { memberId, planId: plan500, payMethod: '现金' }, adminId)).toThrow(
      '会员不存在'
    )
    db.close()
  })

  test('支付方式非法被拒', async () => {
    const { db, adminId, plan500 } = await makeFixture()
    const memberId = makeMember(db)
    expect(() =>
      createRecharge(db, { memberId, planId: plan500, payMethod: '余额' as any }, adminId)
    ).toThrow('支付方式不合法')
    db.close()
  })

  test('失败时余额与记录均不变（事务回滚）', async () => {
    const { db, adminId } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 10000 })
    expect(() => createRecharge(db, { memberId, customAmountCents: -1, payMethod: '现金' }, adminId)).toThrow()
    expect(balanceOf(db, memberId)).toBe(10000)
    expect(db.query<{ c: number }, []>(`SELECT COUNT(*) c FROM recharges`).get()?.c).toBe(0)
    expect(db.query<{ c: number }, []>(`SELECT COUNT(*) c FROM balance_logs`).get()?.c).toBe(0)
    db.close()
  })
})

describe('listRecharges', () => {
  test('按会员筛选并倒序', async () => {
    const { db, adminId, plan500 } = await makeFixture()
    const a = makeMember(db, { phone: '13900000001' })
    const b = makeMember(db, { phone: '13900000002' })
    createRecharge(db, { memberId: a, planId: plan500, payMethod: '现金' }, adminId)
    createRecharge(db, { memberId: b, planId: plan500, payMethod: '现金' }, adminId)
    createRecharge(db, { memberId: a, customAmountCents: 5000, payMethod: '微信' }, adminId)

    const res = listRecharges(db, { memberId: a })
    expect(res.total).toBe(2)
    expect(res.items[0]!.payCents).toBe(5000)
    expect(res.items[0]!.memberName).toBe('张三')
    expect(res.items[0]!.operatorName).toBe('店长')
    db.close()
  })

  test('按支付方式与日期区间筛选', async () => {
    const { db, adminId, plan500 } = await makeFixture()
    const m = makeMember(db)
    createRecharge(db, { memberId: m, planId: plan500, payMethod: '现金' }, adminId)
    createRecharge(db, { memberId: m, customAmountCents: 5000, payMethod: '微信' }, adminId)

    expect(listRecharges(db, { payMethod: '微信' }).total).toBe(1)

    const today = new Date()
    const ymd = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(
      today.getDate()
    ).padStart(2, '0')}`
    expect(listRecharges(db, { dateFrom: ymd, dateTo: ymd }).total).toBe(2)
    expect(listRecharges(db, { dateFrom: '2020-01-01', dateTo: '2020-01-02' }).total).toBe(0)
    db.close()
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `bun test tests/services/recharge.service.test.ts`
Expected: FAIL — 模块不存在

- [ ] **Step 3: 实现第一段（类型与充值）**

```ts
// src/services/recharge.service.ts
import type { Database } from 'bun:sqlite'
import { BizError } from '@/lib/errors'
import { genRechargeNo } from '@/lib/no-gen'
import { nowTs, todayRange } from '@/lib/date'
import { getMemberById } from '@/services/member.service'
import { getRechargePlan } from '@/services/service.service'
import { RECHARGE_PAY_METHODS, type RechargePayMethod, type RecordStatus } from '@/shared/types'

export interface CreateRechargeInput {
  memberId: number
  /** 二选一 */
  planId?: number
  customAmountCents?: number
  payMethod: RechargePayMethod
  remark?: string
}

export interface CreateRechargeResult {
  id: number
  rechargeNo: string
  payCents: number
  giftCents: number
  totalCents: number
  balanceAfterCents: number
}

/** 当分钟内已有充值数 + 1，作为单号序号。UNIQUE 约束兜底。 */
function nextRechargeSeq(db: Database): number {
  const from = nowTs() - 60
  const { c } = db
    .query<{ c: number }, [number]>(`SELECT COUNT(*) c FROM recharges WHERE created_at >= ?`)
    .get(from)!
  return c + 1
}

/**
 * 会员充值。金额一律由服务端决定：选档位则从 recharge_plans 读，
 * 自定义金额无赠送。前端传的金额不参与档位计算。
 */
export function createRecharge(
  db: Database,
  input: CreateRechargeInput,
  operatorId: number
): CreateRechargeResult {
  if (!RECHARGE_PAY_METHODS.includes(input.payMethod)) {
    throw new BizError('INVALID_PAY_METHOD', '支付方式不合法')
  }

  const member = getMemberById(db, input.memberId)

  let payCents: number
  let giftCents: number
  let planId: number | null = null

  if (input.planId !== undefined) {
    const plan = getRechargePlan(db, input.planId)
    if (!plan) throw new BizError('PLAN_NOT_FOUND', '充值档位不存在或已停用')
    payCents = plan.payCents
    giftCents = plan.giftCents
    planId = plan.id
  } else if (input.customAmountCents !== undefined) {
    if (!Number.isInteger(input.customAmountCents) || input.customAmountCents <= 0) {
      throw new BizError('INVALID_INPUT', '充值金额必须大于 0')
    }
    payCents = input.customAmountCents
    giftCents = 0
  } else {
    throw new BizError('INVALID_INPUT', '请选择充值档位或输入充值金额')
  }

  const totalCents = payCents + giftCents
  const beforeCents = member.balanceCents
  const afterCents = beforeCents + totalCents
  const rechargeNo = genRechargeNo(nextRechargeSeq(db))
  const ts = nowTs()

  return db.transaction(() => {
    db.run(
      `UPDATE members SET balance_cents = balance_cents + ?,
         total_recharge_cents = total_recharge_cents + ?, updated_at = ?
       WHERE id = ? AND deleted_at IS NULL`,
      [totalCents, payCents, ts, input.memberId]
    )

    const rechargeId = Number(
      db.run(
        `INSERT INTO recharges (recharge_no, member_id, plan_id, pay_cents, gift_cents, total_cents,
           pay_method, remark, operator_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          rechargeNo, input.memberId, planId, payCents, giftCents, totalCents,
          input.payMethod, input.remark ?? null, operatorId, ts,
        ]
      ).lastInsertRowid
    )

    db.run(
      `INSERT INTO balance_logs (member_id, type, change_cents, before_cents, after_cents,
         related_type, related_id, remark, operator_id, created_at)
       VALUES (?, 'recharge', ?, ?, ?, 'recharge', ?, ?, ?, ?)`,
      [
        input.memberId, totalCents, beforeCents, afterCents,
        rechargeId, input.remark ?? null, operatorId, ts,
      ]
    )

    return {
      id: rechargeId,
      rechargeNo,
      payCents,
      giftCents,
      totalCents,
      balanceAfterCents: afterCents,
    }
  }).immediate()
}
```

- [ ] **Step 4: 实现第二段（查询）**

```ts
export interface RechargeRecord {
  id: number
  rechargeNo: string
  memberId: number
  memberName: string
  planId: number | null
  payCents: number
  giftCents: number
  totalCents: number
  payMethod: RechargePayMethod
  status: RecordStatus
  cancelledAt: number | null
  remark: string | null
  operatorName: string
  createdAt: number
}

export interface ListRechargesQuery {
  memberId?: number
  payMethod?: RechargePayMethod
  status?: RecordStatus
  /** YYYY-MM-DD，含当日 */
  dateFrom?: string
  dateTo?: string
  page?: number
  pageSize?: number
}

const mapRecharge = (r: any): RechargeRecord => ({
  id: r.id,
  rechargeNo: r.recharge_no,
  memberId: r.member_id,
  memberName: r.member_name,
  planId: r.plan_id,
  payCents: r.pay_cents,
  giftCents: r.gift_cents,
  totalCents: r.total_cents,
  payMethod: r.pay_method,
  status: r.status,
  cancelledAt: r.cancelled_at,
  remark: r.remark,
  operatorName: r.operator_name,
  createdAt: r.created_at,
})

/** 构造日期区间条件。dateFrom 取当日 00:00，dateTo 取次日 00:00（右开）。 */
export function buildDateWhere(
  dateFrom?: string,
  dateTo?: string
): { sql: string; params: number[] } {
  const parts: string[] = []
  const params: number[] = []
  if (dateFrom) {
    parts.push('created_at >= ?')
    params.push(todayRange(dateFrom).startTs)
  }
  if (dateTo) {
    parts.push('created_at < ?')
    params.push(todayRange(dateTo).endTs)
  }
  return { sql: parts.length ? ` AND ${parts.join(' AND ')}` : '', params }
}

export function listRecharges(
  db: Database,
  query: ListRechargesQuery
): { items: RechargeRecord[]; total: number; page: number; pageSize: number } {
  const page = Math.max(1, query.page ?? 1)
  const pageSize = Math.min(100, Math.max(1, query.pageSize ?? 20))

  const where: string[] = ['1 = 1']
  const params: (string | number)[] = []

  if (query.memberId !== undefined) {
    where.push('r.member_id = ?')
    params.push(query.memberId)
  }
  if (query.payMethod) {
    where.push('r.pay_method = ?')
    params.push(query.payMethod)
  }
  if (query.status) {
    where.push('r.status = ?')
    params.push(query.status)
  }
  const dateCond = buildDateWhere(query.dateFrom, query.dateTo)
  const whereSql = `WHERE ${where.join(' AND ')}${dateCond.sql.replace(/created_at/g, 'r.created_at')}`
  params.push(...dateCond.params)

  const { total } = db
    .query<{ total: number }, any[]>(`SELECT COUNT(*) total FROM recharges r ${whereSql}`)
    .get(...params)!

  const items = db
    .query<any, any[]>(
      `SELECT r.*, m.name AS member_name, a.display_name AS operator_name
         FROM recharges r
         JOIN members m ON m.id = r.member_id
         JOIN admins a ON a.id = r.operator_id
         ${whereSql}
        ORDER BY r.created_at DESC, r.id DESC
        LIMIT ? OFFSET ?`
    )
    .all(...params, pageSize, (page - 1) * pageSize)
    .map(mapRecharge)

  return { items, total, page, pageSize }
}
```

- [ ] **Step 5: 运行测试确认通过**

Run: `bun test tests/services/recharge.service.test.ts`
Expected: PASS，13 个用例全过

- [ ] **Step 6: 提交**

```bash
git add src/services/recharge.service.ts tests/services/recharge.service.test.ts
git commit -m "feat: 会员充值（档位与自定义金额）"
```

---

## Stage 6：收银（核心，先测后写）

### Task 15: order.service.ts — 下单

三种场景（划卡 / 会员付现 / 散客付现）走同一入口，由 `memberId` 与 `payMethod` 决定资金流向。

**Files:**
- Create: `src/services/order.service.ts`
- Test: `tests/services/order.service.test.ts`

- [ ] **Step 1: 写失败测试（第一段：划卡消费）**

```ts
// tests/services/order.service.test.ts
import { describe, expect, test } from 'bun:test'
import { makeFixture, makeMember, balanceOf } from '../helpers/fixture'
import { createOrder, listOrders, getOrderDetail } from '@/services/order.service'

describe('划卡消费', () => {
  test('正常扣款：余额准确减少，订单+明细+流水齐全', async () => {
    const { db, adminId, svcFoot, svcFull } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 50000 })

    const res = createOrder(
      db,
      {
        memberId,
        items: [{ serviceId: svcFoot, quantity: 1 }, { serviceId: svcFull, quantity: 1 }],
        payMethod: '余额',
      },
      adminId
    )

    expect(res.totalCents).toBe(18800)
    expect(res.payCents).toBe(18800)
    expect(res.balanceAfterCents).toBe(31200)
    expect(balanceOf(db, memberId)).toBe(31200)
    expect(res.orderNo).toMatch(/^O\d{12}\d{3}$/)

    const order = db.query<any, []>(`SELECT * FROM orders`).get()!
    expect(order.balance_after_cents).toBe(31200)
    expect(order.member_name).toBe('张三')
    expect(order.status).toBe('completed')

    const items = db.query<any, []>(`SELECT * FROM order_items ORDER BY id`).all()
    expect(items).toHaveLength(2)
    expect(items[0].service_name).toBe('足疗')
    expect(items[0].price_cents).toBe(6000)
    expect(items[0].subtotal_cents).toBe(6000)

    const logs = db.query<any, []>(`SELECT * FROM balance_logs`).all()
    expect(logs).toHaveLength(1)
    expect(logs[0].type).toBe('consume')
    expect(logs[0].change_cents).toBe(-18800)
    expect(logs[0].before_cents).toBe(50000)
    expect(logs[0].after_cents).toBe(31200)
    db.close()
  })

  test('数量大于 1 时小计正确', async () => {
    const { db, adminId, svcFoot } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 50000 })
    const res = createOrder(
      db,
      { memberId, items: [{ serviceId: svcFoot, quantity: 3 }], payMethod: '余额' },
      adminId
    )
    expect(res.totalCents).toBe(18000)
    expect(balanceOf(db, memberId)).toBe(32000)
    db.close()
  })

  test('余额恰好等于消费额：允许扣，余额归零', async () => {
    const { db, adminId, svcFoot } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 6000 })
    const res = createOrder(
      db,
      { memberId, items: [{ serviceId: svcFoot, quantity: 1 }], payMethod: '余额' },
      adminId
    )
    expect(res.balanceAfterCents).toBe(0)
    expect(balanceOf(db, memberId)).toBe(0)
    db.close()
  })

  test('余额差 1 分：抛 BALANCE_NOT_ENOUGH，余额与记录不变', async () => {
    const { db, adminId, svcFoot } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 5999 })

    expect(() =>
      createOrder(db, { memberId, items: [{ serviceId: svcFoot, quantity: 1 }], payMethod: '余额' }, adminId)
    ).toThrow('余额不足')

    expect(balanceOf(db, memberId)).toBe(5999)
    expect(db.query<{ c: number }, []>(`SELECT COUNT(*) c FROM orders`).get()?.c).toBe(0)
    expect(db.query<{ c: number }, []>(`SELECT COUNT(*) c FROM order_items`).get()?.c).toBe(0)
    expect(db.query<{ c: number }, []>(`SELECT COUNT(*) c FROM balance_logs`).get()?.c).toBe(0)
    db.close()
  })

  test('余额不足的报错信息带上具体数字', async () => {
    const { db, adminId, svcFull } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 10000 })
    expect(() =>
      createOrder(db, { memberId, items: [{ serviceId: svcFull, quantity: 1 }], payMethod: '余额' }, adminId)
    ).toThrow('余额不足，当前余额 ¥100.00，本次需 ¥128.00')
    db.close()
  })

  test('抹零：实收低于原价，按实收扣款并记录优惠', async () => {
    const { db, adminId, svcFull } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 50000 })
    const res = createOrder(
      db,
      { memberId, items: [{ serviceId: svcFull, quantity: 1 }], payMethod: '余额', payAmountCents: 12000 },
      adminId
    )
    expect(res.totalCents).toBe(12800)
    expect(res.payCents).toBe(12000)
    expect(balanceOf(db, memberId)).toBe(38000)
    db.close()
  })

  test('实收高于原价被拒', async () => {
    const { db, adminId, svcFoot } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 50000 })
    expect(() =>
      createOrder(
        db,
        { memberId, items: [{ serviceId: svcFoot, quantity: 1 }], payMethod: '余额', payAmountCents: 9999 },
        adminId
      )
    ).toThrow('实收金额不能高于原价')
    db.close()
  })

  test('实收为负被拒', async () => {
    const { db, adminId, svcFoot } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 50000 })
    expect(() =>
      createOrder(
        db,
        { memberId, items: [{ serviceId: svcFoot, quantity: 1 }], payMethod: '余额', payAmountCents: -1 },
        adminId
      )
    ).toThrow('实收金额不合法')
    db.close()
  })

  test('累计消费与消费次数同步更新', async () => {
    const { db, adminId, svcFoot } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 50000 })
    createOrder(db, { memberId, items: [{ serviceId: svcFoot, quantity: 1 }], payMethod: '余额' }, adminId)
    createOrder(db, { memberId, items: [{ serviceId: svcFoot, quantity: 1 }], payMethod: '余额' }, adminId)
    const m = db
      .query<{ total_consume_cents: number; consume_count: number }, [number]>(
        `SELECT total_consume_cents, consume_count FROM members WHERE id = ?`
      )
      .get(memberId)!
    expect(m.total_consume_cents).toBe(12000)
    expect(m.consume_count).toBe(2)
    db.close()
  })
})
```

- [ ] **Step 2: 追加测试（第二段：付现、防篡改、并发）**

```ts
describe('会员付现', () => {
  test('余额不动，消费统计仍累加，不产生 balance_logs', async () => {
    const { db, adminId, svcFoot } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 50000 })

    const res = createOrder(
      db,
      { memberId, items: [{ serviceId: svcFoot, quantity: 1 }], payMethod: '现金' },
      adminId
    )

    expect(res.balanceAfterCents).toBeNull()
    expect(balanceOf(db, memberId)).toBe(50000)
    expect(db.query<{ c: number }, []>(`SELECT COUNT(*) c FROM balance_logs`).get()?.c).toBe(0)

    const m = db
      .query<{ total_consume_cents: number; consume_count: number }, [number]>(
        `SELECT total_consume_cents, consume_count FROM members WHERE id = ?`
      )
      .get(memberId)!
    expect(m.total_consume_cents).toBe(6000)
    expect(m.consume_count).toBe(1)
    db.close()
  })

  test('余额为 0 也能付现', async () => {
    const { db, adminId, svcFoot } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 0 })
    expect(() =>
      createOrder(db, { memberId, items: [{ serviceId: svcFoot, quantity: 1 }], payMethod: '微信' }, adminId)
    ).not.toThrow()
    db.close()
  })
})

describe('散客消费', () => {
  test('无会员，不动余额，记入订单', async () => {
    const { db, adminId, svcOil } = await makeFixture()
    const res = createOrder(
      db,
      { items: [{ serviceId: svcOil, quantity: 1 }], payMethod: '现金' },
      adminId
    )
    expect(res.payCents).toBe(16800)
    expect(res.balanceAfterCents).toBeNull()
    const order = db.query<any, []>(`SELECT * FROM orders`).get()!
    expect(order.member_id).toBeNull()
    expect(order.member_name).toBeNull()
    db.close()
  })

  test('散客用余额支付被拒', async () => {
    const { db, adminId, svcFoot } = await makeFixture()
    expect(() =>
      createOrder(db, { items: [{ serviceId: svcFoot, quantity: 1 }], payMethod: '余额' }, adminId)
    ).toThrow('散客消费不能使用余额支付')
    db.close()
  })
})

describe('价格以数据库为准', () => {
  test('前端传的价格被忽略', async () => {
    const { db, adminId, svcFull } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 50000 })
    const res = createOrder(
      db,
      {
        memberId,
        // 伪造 1 分钱单价
        items: [{ serviceId: svcFull, quantity: 1, priceCents: 1, serviceName: '假名字' } as any],
        payMethod: '余额',
      },
      adminId
    )
    expect(res.totalCents).toBe(12800)
    const item = db.query<any, []>(`SELECT * FROM order_items`).get()!
    expect(item.price_cents).toBe(12800)
    expect(item.service_name).toBe('全身按摩')
    db.close()
  })

  test('项目下架后下单抛 SERVICE_UNAVAILABLE', async () => {
    const { db, adminId, svcFoot } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 50000 })
    db.run(`UPDATE services SET is_enabled = 0 WHERE id = ?`, [svcFoot])
    expect(() =>
      createOrder(db, { memberId, items: [{ serviceId: svcFoot, quantity: 1 }], payMethod: '余额' }, adminId)
    ).toThrow('已下架')
    db.close()
  })

  test('项目改价后新订单用新价', async () => {
    const { db, adminId, svcFoot } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 50000 })
    db.run(`UPDATE services SET price_cents = 7500 WHERE id = ?`, [svcFoot])
    const res = createOrder(
      db,
      { memberId, items: [{ serviceId: svcFoot, quantity: 1 }], payMethod: '余额' },
      adminId
    )
    expect(res.totalCents).toBe(7500)
    db.close()
  })

  test('空项目列表被拒', async () => {
    const { db, adminId } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 50000 })
    expect(() => createOrder(db, { memberId, items: [], payMethod: '余额' }, adminId)).toThrow(
      '请至少选择一个项目'
    )
    db.close()
  })

  test('数量为 0 或负数被拒', async () => {
    const { db, adminId, svcFoot } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 50000 })
    expect(() =>
      createOrder(db, { memberId, items: [{ serviceId: svcFoot, quantity: 0 }], payMethod: '余额' }, adminId)
    ).toThrow('数量必须大于 0')
    db.close()
  })
})

describe('并发扣款', () => {
  test('余额只够一笔时，两笔并发只有一笔成功，余额不为负', async () => {
    const { db, adminId, svcFull } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 12800 })

    const attempt = () => {
      try {
        createOrder(
          db,
          { memberId, items: [{ serviceId: svcFull, quantity: 1 }], payMethod: '余额' },
          adminId
        )
        return 'ok'
      } catch {
        return 'fail'
      }
    }

    const results = [attempt(), attempt()]
    expect(results.filter(r => r === 'ok')).toHaveLength(1)
    expect(results.filter(r => r === 'fail')).toHaveLength(1)
    expect(balanceOf(db, memberId)).toBe(0)
    expect(db.query<{ c: number }, []>(`SELECT COUNT(*) c FROM orders`).get()?.c).toBe(1)
    db.close()
  })
})

describe('流水链完整性', () => {
  test('多次充值消费后，逐条 before+change=after，末条等于当前余额', async () => {
    const { db, adminId, svcFoot, plan500 } = await makeFixture()
    const { createRecharge } = await import('@/services/recharge.service')
    const memberId = makeMember(db)

    createRecharge(db, { memberId, planId: plan500, payMethod: '现金' }, adminId)
    createOrder(db, { memberId, items: [{ serviceId: svcFoot, quantity: 1 }], payMethod: '余额' }, adminId)
    createRecharge(db, { memberId, customAmountCents: 10000, payMethod: '微信' }, adminId)
    createOrder(db, { memberId, items: [{ serviceId: svcFoot, quantity: 2 }], payMethod: '余额' }, adminId)

    const logs = db
      .query<any, [number]>(
        `SELECT before_cents, change_cents, after_cents FROM balance_logs
          WHERE member_id = ? ORDER BY id ASC`
      )
      .all(memberId)

    expect(logs).toHaveLength(4)
    let expected = 0
    for (const l of logs) {
      expect(l.before_cents).toBe(expected)
      expect(l.after_cents).toBe(l.before_cents + l.change_cents)
      expected = l.after_cents
    }
    expect(expected).toBe(balanceOf(db, memberId))
    db.close()
  })
})

describe('listOrders / getOrderDetail', () => {
  test('列表含明细与操作员，按时间倒序', async () => {
    const { db, adminId, svcFoot, svcFull } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 50000 })
    createOrder(db, { memberId, items: [{ serviceId: svcFoot, quantity: 1 }], payMethod: '余额' }, adminId)
    const second = createOrder(
      db,
      { memberId, items: [{ serviceId: svcFull, quantity: 2 }], payMethod: '余额' },
      adminId
    )

    const res = listOrders(db, {})
    expect(res.total).toBe(2)
    expect(res.items[0]!.orderNo).toBe(second.orderNo)
    expect(res.items[0]!.items).toHaveLength(1)
    expect(res.items[0]!.items[0]!.quantity).toBe(2)
    expect(res.items[0]!.operatorName).toBe('店长')
    expect(res.items[0]!.discountCents).toBe(0)
    db.close()
  })

  test('按会员与支付方式筛选', async () => {
    const { db, adminId, svcFoot } = await makeFixture()
    const a = makeMember(db, { phone: '13900000001', balanceCents: 50000 })
    const b = makeMember(db, { phone: '13900000002', balanceCents: 50000 })
    createOrder(db, { memberId: a, items: [{ serviceId: svcFoot, quantity: 1 }], payMethod: '余额' }, adminId)
    createOrder(db, { memberId: b, items: [{ serviceId: svcFoot, quantity: 1 }], payMethod: '现金' }, adminId)
    createOrder(db, { items: [{ serviceId: svcFoot, quantity: 1 }], payMethod: '现金' }, adminId)

    expect(listOrders(db, { memberId: a }).total).toBe(1)
    expect(listOrders(db, { payMethod: '现金' }).total).toBe(2)
    db.close()
  })

  test('getOrderDetail 返回明细，不存在抛错', async () => {
    const { db, adminId, svcFoot } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 50000 })
    const res = createOrder(
      db,
      { memberId, items: [{ serviceId: svcFoot, quantity: 1 }], payMethod: '余额' },
      adminId
    )
    const detail = getOrderDetail(db, res.id)
    expect(detail.orderNo).toBe(res.orderNo)
    expect(detail.items).toHaveLength(1)
    expect(() => getOrderDetail(db, 9999)).toThrow('订单不存在')
    db.close()
  })
})
```

- [ ] **Step 3: 运行测试确认失败**

Run: `bun test tests/services/order.service.test.ts`
Expected: FAIL — 模块不存在

- [ ] **Step 4: 实现第一段（类型与校验）**

```ts
// src/services/order.service.ts
import type { Database } from 'bun:sqlite'
import { BizError } from '@/lib/errors'
import { genOrderNo } from '@/lib/no-gen'
import { nowTs } from '@/lib/date'
import { formatYuan } from '@/lib/money'
import { getMemberById } from '@/services/member.service'
import { getEnabledService } from '@/services/service.service'
import { buildDateWhere } from '@/services/recharge.service'
import { ORDER_PAY_METHODS, type OrderPayMethod, type RecordStatus } from '@/shared/types'

export interface CreateOrderInput {
  /** 省略即散客 */
  memberId?: number
  items: Array<{ serviceId: number; quantity: number }>
  payMethod: OrderPayMethod
  /** 实收（分），省略则等于原价合计 */
  payAmountCents?: number
  remark?: string
}

export interface CreateOrderResult {
  id: number
  orderNo: string
  totalCents: number
  payCents: number
  balanceAfterCents: number | null
}

interface ResolvedItem {
  serviceId: number
  serviceName: string
  priceCents: number
  quantity: number
  subtotalCents: number
}

/** 从数据库取当前价快照出明细。前端传的价格与名称一律忽略。 */
function resolveItems(db: Database, input: CreateOrderInput): ResolvedItem[] {
  if (!input.items?.length) throw new BizError('EMPTY_ITEMS', '请至少选择一个项目')

  return input.items.map(it => {
    if (!Number.isInteger(it.quantity) || it.quantity <= 0) {
      throw new BizError('INVALID_INPUT', '数量必须大于 0')
    }
    const svc = getEnabledService(db, it.serviceId)
    if (!svc) throw new BizError('SERVICE_UNAVAILABLE', '所选项目已下架，请重新选择')
    return {
      serviceId: svc.id,
      serviceName: svc.name,
      priceCents: svc.priceCents,
      quantity: it.quantity,
      subtotalCents: svc.priceCents * it.quantity,
    }
  })
}

function nextOrderSeq(db: Database): number {
  const from = nowTs() - 60
  const { c } = db
    .query<{ c: number }, [number]>(`SELECT COUNT(*) c FROM orders WHERE created_at >= ?`)
    .get(from)!
  return c + 1
}
```

- [ ] **Step 5: 实现第二段（下单主流程）**

```ts
/**
 * 收银下单。三种场景共用：
 * - 划卡（memberId + payMethod='余额'）：原子扣余额、累加消费统计、写 balance_logs
 * - 会员付现（memberId + 其他 payMethod）：只累加消费统计，不动余额、无流水
 * - 散客（无 memberId）：只写订单
 */
export function createOrder(
  db: Database,
  input: CreateOrderInput,
  operatorId: number
): CreateOrderResult {
  if (!ORDER_PAY_METHODS.includes(input.payMethod)) {
    throw new BizError('INVALID_PAY_METHOD', '支付方式不合法')
  }
  const useBalance = input.payMethod === '余额'
  if (useBalance && input.memberId === undefined) {
    throw new BizError('INVALID_PAY_METHOD', '散客消费不能使用余额支付')
  }

  const member = input.memberId !== undefined ? getMemberById(db, input.memberId) : null
  const items = resolveItems(db, input)
  const totalCents = items.reduce((s, i) => s + i.subtotalCents, 0)

  const payCents = input.payAmountCents ?? totalCents
  if (!Number.isInteger(payCents) || payCents < 0) {
    throw new BizError('INVALID_PAY_AMOUNT', '实收金额不合法')
  }
  if (payCents > totalCents) {
    throw new BizError('INVALID_PAY_AMOUNT', '实收金额不能高于原价')
  }

  // 事务外先判一次，给出带具体数字的友好提示；事务内的条件 UPDATE 才是真正的防线
  if (useBalance && member!.balanceCents < payCents) {
    throw new BizError(
      'BALANCE_NOT_ENOUGH',
      `余额不足，当前余额 ¥${formatYuan(member!.balanceCents)}，本次需 ¥${formatYuan(payCents)}`
    )
  }

  const orderNo = genOrderNo(nextOrderSeq(db))
  const ts = nowTs()

  return db.transaction(() => {
    let balanceAfterCents: number | null = null

    if (useBalance) {
      const beforeCents = db
        .query<{ b: number }, [number]>(`SELECT balance_cents b FROM members WHERE id = ?`)
        .get(input.memberId!)!.b

      // 判断与扣减合并为一条语句，并发下不可能扣成负数
      const res = db.run(
        `UPDATE members
            SET balance_cents = balance_cents - ?,
                total_consume_cents = total_consume_cents + ?,
                consume_count = consume_count + 1,
                updated_at = ?
          WHERE id = ? AND deleted_at IS NULL AND balance_cents >= ?`,
        [payCents, payCents, ts, input.memberId!, payCents]
      )
      if (res.changes === 0) {
        const cur = db
          .query<{ b: number }, [number]>(
            `SELECT balance_cents b FROM members WHERE id = ? AND deleted_at IS NULL`
          )
          .get(input.memberId!)
        if (!cur) throw new BizError('MEMBER_NOT_FOUND', '会员不存在')
        throw new BizError(
          'BALANCE_NOT_ENOUGH',
          `余额不足，当前余额 ¥${formatYuan(cur.b)}，本次需 ¥${formatYuan(payCents)}`
        )
      }
      balanceAfterCents = beforeCents - payCents
    } else if (input.memberId !== undefined) {
      // 会员付现：只累加消费统计
      db.run(
        `UPDATE members
            SET total_consume_cents = total_consume_cents + ?,
                consume_count = consume_count + 1,
                updated_at = ?
          WHERE id = ? AND deleted_at IS NULL`,
        [payCents, ts, input.memberId]
      )
    }

    const orderId = Number(
      db.run(
        `INSERT INTO orders (order_no, member_id, member_name, total_cents, pay_cents, pay_method,
           balance_after_cents, remark, operator_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          orderNo, input.memberId ?? null, member?.name ?? null, totalCents, payCents,
          input.payMethod, balanceAfterCents, input.remark ?? null, operatorId, ts,
        ]
      ).lastInsertRowid
    )

    const insertItem = db.prepare(
      `INSERT INTO order_items (order_id, service_id, service_name, price_cents, quantity, subtotal_cents)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    for (const i of items) {
      insertItem.run(orderId, i.serviceId, i.serviceName, i.priceCents, i.quantity, i.subtotalCents)
    }

    if (useBalance) {
      db.run(
        `INSERT INTO balance_logs (member_id, type, change_cents, before_cents, after_cents,
           related_type, related_id, remark, operator_id, created_at)
         VALUES (?, 'consume', ?, ?, ?, 'order', ?, ?, ?, ?)`,
        [
          input.memberId!, -payCents, balanceAfterCents! + payCents, balanceAfterCents!,
          orderId, input.remark ?? null, operatorId, ts,
        ]
      )
    }

    return { id: orderId, orderNo, totalCents, payCents, balanceAfterCents }
  }).immediate()
}
```

- [ ] **Step 6: 实现第三段（查询）**

```ts
export interface OrderItemRecord {
  serviceId: number | null
  serviceName: string
  priceCents: number
  quantity: number
  subtotalCents: number
}

export interface OrderRecord {
  id: number
  orderNo: string
  memberId: number | null
  memberName: string | null
  totalCents: number
  payCents: number
  discountCents: number
  payMethod: OrderPayMethod
  balanceAfterCents: number | null
  status: RecordStatus
  cancelledAt: number | null
  remark: string | null
  operatorName: string
  createdAt: number
  items: OrderItemRecord[]
}

export interface ListOrdersQuery {
  memberId?: number
  payMethod?: OrderPayMethod
  status?: RecordStatus
  dateFrom?: string
  dateTo?: string
  page?: number
  pageSize?: number
}

function loadItems(db: Database, orderIds: number[]): Map<number, OrderItemRecord[]> {
  const map = new Map<number, OrderItemRecord[]>()
  if (!orderIds.length) return map
  const placeholders = orderIds.map(() => '?').join(',')
  const rows = db
    .query<any, number[]>(
      `SELECT order_id, service_id, service_name, price_cents, quantity, subtotal_cents
         FROM order_items WHERE order_id IN (${placeholders}) ORDER BY id ASC`
    )
    .all(...orderIds)
  for (const r of rows) {
    const list = map.get(r.order_id) ?? []
    list.push({
      serviceId: r.service_id,
      serviceName: r.service_name,
      priceCents: r.price_cents,
      quantity: r.quantity,
      subtotalCents: r.subtotal_cents,
    })
    map.set(r.order_id, list)
  }
  return map
}

const mapOrder = (r: any, items: OrderItemRecord[]): OrderRecord => ({
  id: r.id,
  orderNo: r.order_no,
  memberId: r.member_id,
  memberName: r.member_name,
  totalCents: r.total_cents,
  payCents: r.pay_cents,
  discountCents: r.total_cents - r.pay_cents,
  payMethod: r.pay_method,
  balanceAfterCents: r.balance_after_cents,
  status: r.status,
  cancelledAt: r.cancelled_at,
  remark: r.remark,
  operatorName: r.operator_name,
  createdAt: r.created_at,
  items,
})

export function listOrders(
  db: Database,
  query: ListOrdersQuery
): { items: OrderRecord[]; total: number; page: number; pageSize: number } {
  const page = Math.max(1, query.page ?? 1)
  const pageSize = Math.min(100, Math.max(1, query.pageSize ?? 20))

  const where: string[] = ['1 = 1']
  const params: (string | number)[] = []

  if (query.memberId !== undefined) {
    where.push('o.member_id = ?')
    params.push(query.memberId)
  }
  if (query.payMethod) {
    where.push('o.pay_method = ?')
    params.push(query.payMethod)
  }
  if (query.status) {
    where.push('o.status = ?')
    params.push(query.status)
  }
  const dateCond = buildDateWhere(query.dateFrom, query.dateTo)
  const whereSql = `WHERE ${where.join(' AND ')}${dateCond.sql.replace(/created_at/g, 'o.created_at')}`
  params.push(...dateCond.params)

  const { total } = db
    .query<{ total: number }, any[]>(`SELECT COUNT(*) total FROM orders o ${whereSql}`)
    .get(...params)!

  const rows = db
    .query<any, any[]>(
      `SELECT o.*, a.display_name AS operator_name
         FROM orders o JOIN admins a ON a.id = o.operator_id
         ${whereSql}
        ORDER BY o.created_at DESC, o.id DESC
        LIMIT ? OFFSET ?`
    )
    .all(...params, pageSize, (page - 1) * pageSize)

  const itemMap = loadItems(db, rows.map(r => r.id))
  return {
    items: rows.map(r => mapOrder(r, itemMap.get(r.id) ?? [])),
    total,
    page,
    pageSize,
  }
}

export function getOrderDetail(db: Database, id: number): OrderRecord {
  const row = db
    .query<any, [number]>(
      `SELECT o.*, a.display_name AS operator_name
         FROM orders o JOIN admins a ON a.id = o.operator_id WHERE o.id = ?`
    )
    .get(id)
  if (!row) throw new BizError('ORDER_NOT_FOUND', '订单不存在')
  return mapOrder(row, loadItems(db, [id]).get(id) ?? [])
}
```

- [ ] **Step 7: 运行测试确认通过**

Run: `bun test tests/services/order.service.test.ts`
Expected: PASS，21 个用例全过。若「流水链完整性」用例失败，检查 `balance_logs` 的 `before_cents` 是否用了事务内读到的余额而非事务外的旧值

- [ ] **Step 8: 全量回归**

Run: `bun test`
Expected: 全部 PASS

- [ ] **Step 9: 提交**

```bash
git add src/services/order.service.ts tests/services/order.service.test.ts
git commit -m "feat: 收银下单（划卡/会员付现/散客）"
```

---

## Stage 7：当日撤销

### Task 16: 撤销充值与订单

**Files:**
- Modify: `src/services/recharge.service.ts`（追加 `cancelRecharge`）
- Modify: `src/services/order.service.ts`（追加 `cancelOrder`）
- Create: `src/lib/cancel-guard.ts`
- Test: `tests/services/cancel.test.ts`

- [ ] **Step 1: 写失败测试（第一段：撤销充值）**

```ts
// tests/services/cancel.test.ts
import { describe, expect, test } from 'bun:test'
import { makeFixture, makeMember, balanceOf } from '../helpers/fixture'
import { createRecharge, cancelRecharge } from '@/services/recharge.service'
import { createOrder, cancelOrder } from '@/services/order.service'

describe('cancelRecharge', () => {
  test('正常撤销：余额退回、累计实付回滚、原单标记、新增流水', async () => {
    const { db, adminId, plan500 } = await makeFixture()
    const memberId = makeMember(db)
    const r = createRecharge(db, { memberId, planId: plan500, payMethod: '现金' }, adminId)
    expect(balanceOf(db, memberId)).toBe(58000)

    cancelRecharge(db, r.id, adminId)

    expect(balanceOf(db, memberId)).toBe(0)
    const m = db
      .query<{ total_recharge_cents: number }, [number]>(
        `SELECT total_recharge_cents FROM members WHERE id = ?`
      )
      .get(memberId)!
    expect(m.total_recharge_cents).toBe(0)

    const row = db
      .query<any, [number]>(`SELECT status, cancelled_at, cancelled_by FROM recharges WHERE id = ?`)
      .get(r.id)!
    expect(row.status).toBe('cancelled')
    expect(row.cancelled_at).toBeGreaterThan(0)
    expect(row.cancelled_by).toBe(adminId)

    const logs = db.query<any, []>(`SELECT * FROM balance_logs ORDER BY id`).all()
    expect(logs).toHaveLength(2)
    expect(logs[1].type).toBe('recharge_cancel')
    expect(logs[1].change_cents).toBe(-58000)
    expect(logs[1].before_cents).toBe(58000)
    expect(logs[1].after_cents).toBe(0)
    db.close()
  })

  test('原记录不被物理删除', async () => {
    const { db, adminId, plan500 } = await makeFixture()
    const memberId = makeMember(db)
    const r = createRecharge(db, { memberId, planId: plan500, payMethod: '现金' }, adminId)
    cancelRecharge(db, r.id, adminId)
    expect(db.query<{ c: number }, []>(`SELECT COUNT(*) c FROM recharges`).get()?.c).toBe(1)
    db.close()
  })

  test('消费后余额不足退回：拒绝撤销，一切不变', async () => {
    const { db, adminId, plan500, svcFull } = await makeFixture()
    const memberId = makeMember(db)
    const r = createRecharge(db, { memberId, planId: plan500, payMethod: '现金' }, adminId)
    // 消费 200 元，余额 580 → 380，不足退回 580
    createOrder(
      db,
      { memberId, items: [{ serviceId: svcFull, quantity: 1 }], payMethod: '余额', payAmountCents: 20000 },
      adminId
    )
    expect(balanceOf(db, memberId)).toBe(38000)

    expect(() => cancelRecharge(db, r.id, adminId)).toThrow(
      '该会员余额不足，无法撤销此笔充值（需退回 ¥580.00，当前余额 ¥380.00）'
    )

    expect(balanceOf(db, memberId)).toBe(38000)
    expect(
      db.query<{ status: string }, [number]>(`SELECT status FROM recharges WHERE id = ?`).get(r.id)?.status
    ).toBe('completed')
    db.close()
  })

  test('余额恰好等于退回额时允许撤销', async () => {
    const { db, adminId, plan500 } = await makeFixture()
    const memberId = makeMember(db)
    const r = createRecharge(db, { memberId, planId: plan500, payMethod: '现金' }, adminId)
    cancelRecharge(db, r.id, adminId)
    expect(balanceOf(db, memberId)).toBe(0)
    db.close()
  })

  test('重复撤销抛 ALREADY_CANCELLED', async () => {
    const { db, adminId, plan500 } = await makeFixture()
    const memberId = makeMember(db)
    const r = createRecharge(db, { memberId, planId: plan500, payMethod: '现金' }, adminId)
    cancelRecharge(db, r.id, adminId)
    expect(() => cancelRecharge(db, r.id, adminId)).toThrow('该记录已撤销')
    db.close()
  })

  test('撤销昨天的充值抛 NOT_TODAY', async () => {
    const { db, adminId, plan500 } = await makeFixture()
    const memberId = makeMember(db)
    const r = createRecharge(db, { memberId, planId: plan500, payMethod: '现金' }, adminId)
    // 把创建时间改成昨天同一时刻
    db.run(`UPDATE recharges SET created_at = created_at - 86400 WHERE id = ?`, [r.id])
    expect(() => cancelRecharge(db, r.id, adminId)).toThrow('只能撤销当天的记录')
    expect(balanceOf(db, memberId)).toBe(58000)
    db.close()
  })

  test('不存在抛 RECHARGE_NOT_FOUND', async () => {
    const { db, adminId } = await makeFixture()
    expect(() => cancelRecharge(db, 9999, adminId)).toThrow('充值记录不存在')
    db.close()
  })
})
```

- [ ] **Step 2: 追加测试（第二段：撤销订单）**

```ts
describe('cancelOrder 划卡单', () => {
  test('余额回补、消费统计回滚、原单标记、新增流水', async () => {
    const { db, adminId, svcFull } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 50000 })
    const o = createOrder(
      db,
      { memberId, items: [{ serviceId: svcFull, quantity: 1 }], payMethod: '余额' },
      adminId
    )
    expect(balanceOf(db, memberId)).toBe(37200)

    cancelOrder(db, o.id, adminId)

    expect(balanceOf(db, memberId)).toBe(50000)
    const m = db
      .query<{ total_consume_cents: number; consume_count: number }, [number]>(
        `SELECT total_consume_cents, consume_count FROM members WHERE id = ?`
      )
      .get(memberId)!
    expect(m.total_consume_cents).toBe(0)
    expect(m.consume_count).toBe(0)

    const row = db.query<any, [number]>(`SELECT * FROM orders WHERE id = ?`).get(o.id)!
    expect(row.status).toBe('cancelled')
    expect(row.cancelled_by).toBe(adminId)

    const logs = db.query<any, []>(`SELECT * FROM balance_logs ORDER BY id`).all()
    expect(logs).toHaveLength(2)
    expect(logs[1].type).toBe('order_cancel')
    expect(logs[1].change_cents).toBe(12800)
    expect(logs[1].after_cents).toBe(50000)
    db.close()
  })

  test('抹零单按实收退回', async () => {
    const { db, adminId, svcFull } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 50000 })
    const o = createOrder(
      db,
      { memberId, items: [{ serviceId: svcFull, quantity: 1 }], payMethod: '余额', payAmountCents: 12000 },
      adminId
    )
    cancelOrder(db, o.id, adminId)
    expect(balanceOf(db, memberId)).toBe(50000)
    db.close()
  })

  test('明细保留，可追溯', async () => {
    const { db, adminId, svcFoot } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 50000 })
    const o = createOrder(
      db,
      { memberId, items: [{ serviceId: svcFoot, quantity: 2 }], payMethod: '余额' },
      adminId
    )
    cancelOrder(db, o.id, adminId)
    expect(db.query<{ c: number }, []>(`SELECT COUNT(*) c FROM order_items`).get()?.c).toBe(1)
    db.close()
  })
})

describe('cancelOrder 会员付现单', () => {
  test('余额不变、消费统计回滚、不产生流水', async () => {
    const { db, adminId, svcFoot } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 50000 })
    const o = createOrder(
      db,
      { memberId, items: [{ serviceId: svcFoot, quantity: 1 }], payMethod: '现金' },
      adminId
    )
    cancelOrder(db, o.id, adminId)

    expect(balanceOf(db, memberId)).toBe(50000)
    const m = db
      .query<{ total_consume_cents: number; consume_count: number }, [number]>(
        `SELECT total_consume_cents, consume_count FROM members WHERE id = ?`
      )
      .get(memberId)!
    expect(m.total_consume_cents).toBe(0)
    expect(m.consume_count).toBe(0)
    expect(db.query<{ c: number }, []>(`SELECT COUNT(*) c FROM balance_logs`).get()?.c).toBe(0)
    db.close()
  })
})

describe('cancelOrder 散客单', () => {
  test('仅标记 cancelled，无余额与流水变化', async () => {
    const { db, adminId, svcOil } = await makeFixture()
    const o = createOrder(db, { items: [{ serviceId: svcOil, quantity: 1 }], payMethod: '现金' }, adminId)
    cancelOrder(db, o.id, adminId)
    expect(
      db.query<{ status: string }, [number]>(`SELECT status FROM orders WHERE id = ?`).get(o.id)?.status
    ).toBe('cancelled')
    expect(db.query<{ c: number }, []>(`SELECT COUNT(*) c FROM balance_logs`).get()?.c).toBe(0)
    db.close()
  })
})

describe('cancelOrder 边界', () => {
  test('重复撤销抛 ALREADY_CANCELLED', async () => {
    const { db, adminId, svcFoot } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 50000 })
    const o = createOrder(
      db,
      { memberId, items: [{ serviceId: svcFoot, quantity: 1 }], payMethod: '余额' },
      adminId
    )
    cancelOrder(db, o.id, adminId)
    expect(() => cancelOrder(db, o.id, adminId)).toThrow('该记录已撤销')
    db.close()
  })

  test('撤销昨天的订单抛 NOT_TODAY', async () => {
    const { db, adminId, svcFoot } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 50000 })
    const o = createOrder(
      db,
      { memberId, items: [{ serviceId: svcFoot, quantity: 1 }], payMethod: '余额' },
      adminId
    )
    db.run(`UPDATE orders SET created_at = created_at - 86400 WHERE id = ?`, [o.id])
    expect(() => cancelOrder(db, o.id, adminId)).toThrow('只能撤销当天的记录')
    expect(balanceOf(db, memberId)).toBe(44000)
    db.close()
  })

  test('会员已删除时撤销划卡单不报错，余额仍回补', async () => {
    const { db, adminId, svcFoot } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 50000 })
    const o = createOrder(
      db,
      { memberId, items: [{ serviceId: svcFoot, quantity: 1 }], payMethod: '余额' },
      adminId
    )
    db.run(`UPDATE members SET deleted_at = unixepoch() WHERE id = ?`, [memberId])
    expect(() => cancelOrder(db, o.id, adminId)).not.toThrow()
    expect(balanceOf(db, memberId)).toBe(50000)
    db.close()
  })

  test('不存在抛 ORDER_NOT_FOUND', async () => {
    const { db, adminId } = await makeFixture()
    expect(() => cancelOrder(db, 9999, adminId)).toThrow('订单不存在')
    db.close()
  })
})

describe('撤销后统计不计入', () => {
  test('撤销的充值与订单不进营收', async () => {
    const { db, adminId, plan500, svcFoot } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 50000 })
    const r = createRecharge(db, { memberId, planId: plan500, payMethod: '现金' }, adminId)
    const o = createOrder(db, { items: [{ serviceId: svcFoot, quantity: 1 }], payMethod: '现金' }, adminId)
    cancelRecharge(db, r.id, adminId)
    cancelOrder(db, o.id, adminId)

    const revenue = db
      .query<{ v: number }, []>(
        `SELECT (SELECT COALESCE(SUM(pay_cents),0) FROM recharges WHERE status='completed')
              + (SELECT COALESCE(SUM(pay_cents),0) FROM orders WHERE status='completed' AND pay_method != '余额') v`
      )
      .get()!
    expect(revenue.v).toBe(0)
    db.close()
  })
})
```

- [ ] **Step 3: 运行测试确认失败**

Run: `bun test tests/services/cancel.test.ts`
Expected: FAIL — `cancelRecharge` / `cancelOrder` 不存在

- [ ] **Step 4: 实现 cancel-guard.ts**

```ts
// src/lib/cancel-guard.ts
import { BizError } from '@/lib/errors'
import { isSameLocalDay, nowTs } from '@/lib/date'

/**
 * 撤销前置校验：必须未撤销，且创建于本地自然日的今天。
 * 「当天」按自然日算而非 24 小时内——晚 11 点的单次日早上不可撤，符合按天对账习惯。
 */
export function assertCancellable(record: { status: string; created_at: number }): void {
  if (record.status === 'cancelled') throw new BizError('ALREADY_CANCELLED', '该记录已撤销')
  if (!isSameLocalDay(record.created_at, nowTs())) {
    throw new BizError('NOT_TODAY', '只能撤销当天的记录')
  }
}
```

- [ ] **Step 5: 追加 cancelRecharge 到 recharge.service.ts**

新增的 import 要合并进文件顶部已有的 import 区，不要在文件中间再写一遍——同一模块重复 import 会报错。

```ts
// src/services/recharge.service.ts 顶部补上这两行
import { assertCancellable } from '@/lib/cancel-guard'
import { formatYuan } from '@/lib/money'

// 以下函数追加到文件末尾

/**
 * 撤销当日充值。退回到账总额（含赠送），余额不足则拒绝——
 * 例如充 500 送 80 后已消费 200，退回 580 会使余额为负。
 */
export function cancelRecharge(db: Database, rechargeId: number, operatorId: number): void {
  const row = db
    .query<
      { id: number; member_id: number; pay_cents: number; total_cents: number; status: string; created_at: number },
      [number]
    >(`SELECT id, member_id, pay_cents, total_cents, status, created_at FROM recharges WHERE id = ?`)
    .get(rechargeId)
  if (!row) throw new BizError('RECHARGE_NOT_FOUND', '充值记录不存在')
  assertCancellable(row)

  const ts = nowTs()

  db.transaction(() => {
    const before = db
      .query<{ b: number }, [number]>(`SELECT balance_cents b FROM members WHERE id = ?`)
      .get(row.member_id)!.b

    // 条件 UPDATE：余额不足则 changes=0，保证不会扣成负数
    const res = db.run(
      `UPDATE members
          SET balance_cents = balance_cents - ?,
              total_recharge_cents = total_recharge_cents - ?,
              updated_at = ?
        WHERE id = ? AND balance_cents >= ?`,
      [row.total_cents, row.pay_cents, ts, row.member_id, row.total_cents]
    )
    if (res.changes === 0) {
      throw new BizError(
        'CANCEL_BALANCE_NOT_ENOUGH',
        `该会员余额不足，无法撤销此笔充值（需退回 ¥${formatYuan(row.total_cents)}，当前余额 ¥${formatYuan(before)}）`
      )
    }

    db.run(`UPDATE recharges SET status = 'cancelled', cancelled_at = ?, cancelled_by = ? WHERE id = ?`, [
      ts, operatorId, rechargeId,
    ])

    db.run(
      `INSERT INTO balance_logs (member_id, type, change_cents, before_cents, after_cents,
         related_type, related_id, remark, operator_id, created_at)
       VALUES (?, 'recharge_cancel', ?, ?, ?, 'recharge', ?, ?, ?, ?)`,
      [
        row.member_id, -row.total_cents, before, before - row.total_cents,
        rechargeId, '撤销充值', operatorId, ts,
      ]
    )
  }).immediate()
}
```

- [ ] **Step 6: 追加 cancelOrder 到 order.service.ts**

同样把 import 合并进文件顶部已有的 import 区。

```ts
// src/services/order.service.ts 顶部补上这一行
import { assertCancellable } from '@/lib/cancel-guard'

// 以下函数追加到文件末尾

/**
 * 撤销当日订单。三种单子回滚方式不同：
 * - 划卡单：退回实收到余额 + 回滚消费统计 + 写 order_cancel 流水
 * - 会员付现单：仅回滚消费统计，无余额变动因而无流水
 * - 散客单：仅标记 cancelled
 * 会员已被软删除时仍照常回补余额，账目优先于会员状态。
 */
export function cancelOrder(db: Database, orderId: number, operatorId: number): void {
  const row = db
    .query<
      { id: number; member_id: number | null; pay_cents: number; pay_method: string; status: string; created_at: number },
      [number]
    >(`SELECT id, member_id, pay_cents, pay_method, status, created_at FROM orders WHERE id = ?`)
    .get(orderId)
  if (!row) throw new BizError('ORDER_NOT_FOUND', '订单不存在')
  assertCancellable(row)

  const ts = nowTs()
  const usedBalance = row.pay_method === '余额'

  db.transaction(() => {
    if (row.member_id !== null) {
      if (usedBalance) {
        const before = db
          .query<{ b: number }, [number]>(`SELECT balance_cents b FROM members WHERE id = ?`)
          .get(row.member_id)!.b

        db.run(
          `UPDATE members
              SET balance_cents = balance_cents + ?,
                  total_consume_cents = total_consume_cents - ?,
                  consume_count = consume_count - 1,
                  updated_at = ?
            WHERE id = ?`,
          [row.pay_cents, row.pay_cents, ts, row.member_id]
        )

        db.run(
          `INSERT INTO balance_logs (member_id, type, change_cents, before_cents, after_cents,
             related_type, related_id, remark, operator_id, created_at)
           VALUES (?, 'order_cancel', ?, ?, ?, 'order', ?, ?, ?, ?)`,
          [
            row.member_id, row.pay_cents, before, before + row.pay_cents,
            orderId, '撤销消费', operatorId, ts,
          ]
        )
      } else {
        db.run(
          `UPDATE members
              SET total_consume_cents = total_consume_cents - ?,
                  consume_count = consume_count - 1,
                  updated_at = ?
            WHERE id = ?`,
          [row.pay_cents, ts, row.member_id]
        )
      }
    }

    db.run(`UPDATE orders SET status = 'cancelled', cancelled_at = ?, cancelled_by = ? WHERE id = ?`, [
      ts, operatorId, orderId,
    ])
  }).immediate()
}
```

- [ ] **Step 7: 运行测试确认通过**

Run: `bun test tests/services/cancel.test.ts`
Expected: PASS，16 个用例全过

- [ ] **Step 8: 全量回归**

Run: `bun test`
Expected: 全部 PASS

- [ ] **Step 9: 提交**

```bash
git add src/lib/cancel-guard.ts src/services/recharge.service.ts src/services/order.service.ts tests/services/cancel.test.ts
git commit -m "feat: 当日撤销充值与订单"
```

---

## Stage 8：统计与设置

### Task 17: stats.service.ts — 今日指标与项目排行

**Files:**
- Create: `src/services/stats.service.ts`
- Test: `tests/services/stats.service.test.ts`

- [ ] **Step 1: 写失败测试**

```ts
// tests/services/stats.service.test.ts
import { describe, expect, test } from 'bun:test'
import { makeFixture, makeMember } from '../helpers/fixture'
import { createRecharge, cancelRecharge } from '@/services/recharge.service'
import { createOrder, cancelOrder } from '@/services/order.service'
import { createMember } from '@/services/member.service'
import { todayStats, serviceRanking } from '@/services/stats.service'

describe('todayStats 营收口径', () => {
  test('划卡消费不计营收，计入服务流水', async () => {
    const { db, adminId, svcFull } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 50000 })
    createOrder(db, { memberId, items: [{ serviceId: svcFull, quantity: 1 }], payMethod: '余额' }, adminId)

    const s = todayStats(db)
    expect(s.revenueCents).toBe(0)
    expect(s.serviceFlowCents).toBe(12800)
    expect(s.orderCount).toBe(1)
    db.close()
  })

  test('充值实付计营收，赠送不计', async () => {
    const { db, adminId, plan500 } = await makeFixture()
    const memberId = makeMember(db)
    createRecharge(db, { memberId, planId: plan500, payMethod: '现金' }, adminId)

    const s = todayStats(db)
    expect(s.revenueCents).toBe(50000)
    expect(s.rechargeAmountCents).toBe(50000)
    expect(s.giftAmountCents).toBe(8000)
    expect(s.serviceFlowCents).toBe(0)
    db.close()
  })

  test('散客付现计营收', async () => {
    const { db, adminId, svcOil } = await makeFixture()
    createOrder(db, { items: [{ serviceId: svcOil, quantity: 1 }], payMethod: '现金' }, adminId)

    const s = todayStats(db)
    expect(s.revenueCents).toBe(16800)
    expect(s.serviceFlowCents).toBe(16800)
    db.close()
  })

  test('会员付现计营收', async () => {
    const { db, adminId, svcFoot } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 50000 })
    createOrder(db, { memberId, items: [{ serviceId: svcFoot, quantity: 1 }], payMethod: '微信' }, adminId)

    const s = todayStats(db)
    expect(s.revenueCents).toBe(6000)
    expect(s.serviceFlowCents).toBe(6000)
    db.close()
  })

  test('营收 = 充值实付 + 非余额订单实收', async () => {
    const { db, adminId, plan500, svcFoot, svcOil } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 50000 })
    createRecharge(db, { memberId, planId: plan500, payMethod: '现金' }, adminId)      // +500
    createOrder(db, { items: [{ serviceId: svcOil, quantity: 1 }], payMethod: '现金' }, adminId)  // +168
    createOrder(db, { memberId, items: [{ serviceId: svcFoot, quantity: 1 }], payMethod: '余额' }, adminId) // 不计

    const s = todayStats(db)
    expect(s.revenueCents).toBe(66800)
    expect(s.serviceFlowCents).toBe(22800)
    expect(s.orderCount).toBe(2)
    db.close()
  })

  test('撤销的记录不计入', async () => {
    const { db, adminId, plan500, svcOil } = await makeFixture()
    const memberId = makeMember(db)
    const r = createRecharge(db, { memberId, planId: plan500, payMethod: '现金' }, adminId)
    const o = createOrder(db, { items: [{ serviceId: svcOil, quantity: 1 }], payMethod: '现金' }, adminId)
    cancelRecharge(db, r.id, adminId)
    cancelOrder(db, o.id, adminId)

    const s = todayStats(db)
    expect(s.revenueCents).toBe(0)
    expect(s.serviceFlowCents).toBe(0)
    expect(s.orderCount).toBe(0)
    db.close()
  })

  test('抹零后按实收统计', async () => {
    const { db, adminId, svcOil } = await makeFixture()
    createOrder(
      db,
      { items: [{ serviceId: svcOil, quantity: 1 }], payMethod: '现金', payAmountCents: 16000 },
      adminId
    )
    expect(todayStats(db).revenueCents).toBe(16000)
    db.close()
  })

  test('今日新增会员数', async () => {
    const { db, adminId } = await makeFixture()
    createMember(db, { name: 'A', phone: '13900000001' }, adminId)
    createMember(db, { name: 'B', phone: '13900000002' }, adminId)
    expect(todayStats(db).newMemberCount).toBe(2)
    db.close()
  })

  test('昨天的数据不计入今日', async () => {
    const { db, adminId, plan500 } = await makeFixture()
    const memberId = makeMember(db)
    const r = createRecharge(db, { memberId, planId: plan500, payMethod: '现金' }, adminId)
    db.run(`UPDATE recharges SET created_at = created_at - 86400 WHERE id = ?`, [r.id])
    expect(todayStats(db).revenueCents).toBe(0)
    db.close()
  })

  test('空库返回全 0', async () => {
    const { db } = await makeFixture()
    const s = todayStats(db)
    expect(s).toEqual({
      revenueCents: 0,
      serviceFlowCents: 0,
      orderCount: 0,
      newMemberCount: 0,
      rechargeAmountCents: 0,
      giftAmountCents: 0,
    })
    db.close()
  })
})

describe('serviceRanking', () => {
  test('按金额倒序，统计次数与金额', async () => {
    const { db, adminId, svcFoot, svcFull } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 200000 })
    createOrder(db, { memberId, items: [{ serviceId: svcFoot, quantity: 1 }], payMethod: '余额' }, adminId)
    createOrder(db, { memberId, items: [{ serviceId: svcFoot, quantity: 2 }], payMethod: '余额' }, adminId)
    createOrder(db, { memberId, items: [{ serviceId: svcFull, quantity: 1 }], payMethod: '余额' }, adminId)

    const rank = serviceRanking(db, {})
    expect(rank).toHaveLength(2)
    expect(rank[0]!.serviceName).toBe('足疗')
    expect(rank[0]!.count).toBe(3)
    expect(rank[0]!.amountCents).toBe(18000)
    expect(rank[1]!.serviceName).toBe('全身按摩')
    expect(rank[1]!.count).toBe(1)
    db.close()
  })

  test('撤销单不计入排行', async () => {
    const { db, adminId, svcFoot } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 50000 })
    const o = createOrder(
      db,
      { memberId, items: [{ serviceId: svcFoot, quantity: 1 }], payMethod: '余额' },
      adminId
    )
    cancelOrder(db, o.id, adminId)
    expect(serviceRanking(db, {})).toHaveLength(0)
    db.close()
  })

  test('项目删除后仍按名称快照统计', async () => {
    const { db, adminId, svcFoot } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 50000 })
    createOrder(db, { memberId, items: [{ serviceId: svcFoot, quantity: 1 }], payMethod: '余额' }, adminId)
    db.run(`UPDATE services SET deleted_at = unixepoch() WHERE id = ?`, [svcFoot])
    const rank = serviceRanking(db, {})
    expect(rank[0]!.serviceName).toBe('足疗')
    db.close()
  })

  test('按日期区间筛选', async () => {
    const { db, adminId, svcFoot } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 50000 })
    createOrder(db, { memberId, items: [{ serviceId: svcFoot, quantity: 1 }], payMethod: '余额' }, adminId)
    expect(serviceRanking(db, { dateFrom: '2020-01-01', dateTo: '2020-01-02' })).toHaveLength(0)
    db.close()
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `bun test tests/services/stats.service.test.ts`
Expected: FAIL — 模块不存在

- [ ] **Step 3: 实现 stats.service.ts**

```ts
// src/services/stats.service.ts
import type { Database } from 'bun:sqlite'
import { todayRange } from '@/lib/date'
import { buildDateWhere } from '@/services/recharge.service'

export interface TodayStats {
  /** 实收现金流 = 充值实付 + 非余额支付订单实收 */
  revenueCents: number
  /** 全部订单实收，含划卡 */
  serviceFlowCents: number
  orderCount: number
  newMemberCount: number
  rechargeAmountCents: number
  giftAmountCents: number
}

/**
 * 今日经营指标。营收只算真实进店的钱：
 * 划卡消费扣的是充值时已收过的款，计入会重复记账，因此单列为「服务流水」。
 */
export function todayStats(db: Database): TodayStats {
  const { startTs, endTs } = todayRange()

  const recharge = db
    .query<{ pay: number; gift: number }, [number, number]>(
      `SELECT COALESCE(SUM(pay_cents),0) pay, COALESCE(SUM(gift_cents),0) gift
         FROM recharges
        WHERE status = 'completed' AND created_at >= ? AND created_at < ?`
    )
    .get(startTs, endTs)!

  const orders = db
    .query<{ flow: number; cash: number; cnt: number }, [number, number]>(
      `SELECT COALESCE(SUM(pay_cents),0) flow,
              COALESCE(SUM(CASE WHEN pay_method != '余额' THEN pay_cents ELSE 0 END),0) cash,
              COUNT(*) cnt
         FROM orders
        WHERE status = 'completed' AND created_at >= ? AND created_at < ?`
    )
    .get(startTs, endTs)!

  const members = db
    .query<{ cnt: number }, [number, number]>(
      `SELECT COUNT(*) cnt FROM members
        WHERE deleted_at IS NULL AND created_at >= ? AND created_at < ?`
    )
    .get(startTs, endTs)!

  return {
    revenueCents: recharge.pay + orders.cash,
    serviceFlowCents: orders.flow,
    orderCount: orders.cnt,
    newMemberCount: members.cnt,
    rechargeAmountCents: recharge.pay,
    giftAmountCents: recharge.gift,
  }
}

export interface ServiceRank {
  serviceId: number | null
  serviceName: string
  count: number
  amountCents: number
}

/**
 * 项目消费排行。按 order_items 的名称快照分组，
 * 项目被删或改名后历史数据仍按当时名称归集。
 */
export function serviceRanking(
  db: Database,
  query: { dateFrom?: string; dateTo?: string; limit?: number }
): ServiceRank[] {
  const dateCond = buildDateWhere(query.dateFrom, query.dateTo)
  const limit = Math.min(100, Math.max(1, query.limit ?? 20))

  return db
    .query<{ service_id: number | null; service_name: string; cnt: number; amount: number }, any[]>(
      `SELECT oi.service_id, oi.service_name,
              SUM(oi.quantity) cnt, SUM(oi.subtotal_cents) amount
         FROM order_items oi
         JOIN orders o ON o.id = oi.order_id
        WHERE o.status = 'completed'${dateCond.sql.replace(/created_at/g, 'o.created_at')}
        GROUP BY oi.service_name
        ORDER BY amount DESC, cnt DESC
        LIMIT ?`
    )
    .all(...dateCond.params, limit)
    .map(r => ({
      serviceId: r.service_id,
      serviceName: r.service_name,
      count: r.cnt,
      amountCents: r.amount,
    }))
}
```

- [ ] **Step 4: 运行测试确认通过**

Run: `bun test tests/services/stats.service.test.ts`
Expected: PASS，14 个用例全过

- [ ] **Step 5: 提交**

```bash
git add src/services/stats.service.ts tests/services/stats.service.test.ts
git commit -m "feat: 今日指标与项目排行统计"
```

---

### Task 18: settings.service.ts — 门店设置与备份

**Files:**
- Create: `src/services/settings.service.ts`
- Test: `tests/services/settings.service.test.ts`

- [ ] **Step 1: 写失败测试**

```ts
// tests/services/settings.service.test.ts
import { describe, expect, test } from 'bun:test'
import { makeFixture } from '../helpers/fixture'
import { getSettings, updateSettings } from '@/services/settings.service'

describe('getSettings', () => {
  test('返回默认设置', async () => {
    const { db } = await makeFixture()
    const s = getSettings(db)
    expect(s.storeName).toBe('按摩养生馆')
    expect(s.lowBalanceThresholdCents).toBe(5000)
    db.close()
  })

  test('settings 行缺失时回落默认值而非崩溃', async () => {
    const { db } = await makeFixture()
    db.run(`DELETE FROM settings`)
    const s = getSettings(db)
    expect(s.storeName).toBe('按摩养生馆')
    expect(s.lowBalanceThresholdCents).toBe(5000)
    db.close()
  })
})

describe('updateSettings', () => {
  test('更新门店信息', async () => {
    const { db } = await makeFixture()
    updateSettings(db, {
      storeName: '康泰按摩',
      storePhone: '010-88886666',
      storeAddress: '朝阳区某街 1 号',
      businessHours: '09:00-24:00',
      lowBalanceThresholdCents: 10000,
    })
    const s = getSettings(db)
    expect(s.storeName).toBe('康泰按摩')
    expect(s.storePhone).toBe('010-88886666')
    expect(s.lowBalanceThresholdCents).toBe(10000)
    db.close()
  })

  test('settings 行缺失时自动补建', async () => {
    const { db } = await makeFixture()
    db.run(`DELETE FROM settings`)
    updateSettings(db, { storeName: '新店', lowBalanceThresholdCents: 3000 })
    expect(getSettings(db).storeName).toBe('新店')
    db.close()
  })

  test('店名为空被拒', async () => {
    const { db } = await makeFixture()
    expect(() => updateSettings(db, { storeName: '  ', lowBalanceThresholdCents: 5000 })).toThrow(
      '门店名称不能为空'
    )
    db.close()
  })

  test('预警阈值为负被拒', async () => {
    const { db } = await makeFixture()
    expect(() => updateSettings(db, { storeName: 'A', lowBalanceThresholdCents: -1 })).toThrow(
      '余额预警阈值不能为负'
    )
    db.close()
  })

  test('阈值影响会员低余额判定', async () => {
    const { db } = await makeFixture()
    const { makeMember } = await import('../helpers/fixture')
    const { listMembers } = await import('@/services/member.service')
    makeMember(db, { phone: '13900000001', balanceCents: 8000 })

    expect(listMembers(db, { lowBalance: true }).total).toBe(0)
    updateSettings(db, { storeName: 'A', lowBalanceThresholdCents: 10000 })
    expect(listMembers(db, { lowBalance: true }).total).toBe(1)
    db.close()
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `bun test tests/services/settings.service.test.ts`
Expected: FAIL — 模块不存在

- [ ] **Step 3: 实现 settings.service.ts**

```ts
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
```

- [ ] **Step 4: 运行测试确认通过**

Run: `bun test tests/services/settings.service.test.ts`
Expected: PASS，8 个用例全过

- [ ] **Step 5: 提交**

```bash
git add src/services/settings.service.ts tests/services/settings.service.test.ts
git commit -m "feat: 门店设置读写"
```

---

## Stage 9：HTTP 路由层

### Task 19: 响应封装、错误处理与鉴权

**Files:**
- Create: `src/routes/common.ts`, `src/routes/dto.ts`

DTO 映射函数集中放 `dto.ts`，不放各自的 route 文件——会员详情要返回充值与订单摘要，若映射函数散落在 `recharge.route.ts` / `order.route.ts`，`member.route.ts` 导入它们就会形成循环依赖。

- [ ] **Step 1: 实现 common.ts**

```ts
// src/routes/common.ts
import { Elysia, t } from 'elysia'
import jwt from '@elysiajs/jwt'
import { BizError, httpStatusForCode } from '@/lib/errors'
import { JWT_SECRET, JWT_EXP, type JwtPayload } from '@/lib/auth'
import { getDb } from '@/db'
import { centsToYuan, yuanToCents } from '@/lib/money'
import type { ApiErr, ApiOk } from '@/shared/types'

export const ok = <T>(data: T): ApiOk<T> => ({ success: true, data })
export const fail = (code: string, message: string): ApiErr => ({
  success: false,
  error: { code, message },
})

/** 元 → 分，输入非法时抛业务错误而非 Error。 */
export function toCents(yuan: number, label = '金额'): number {
  try {
    return yuanToCents(yuan)
  } catch {
    throw new BizError('INVALID_INPUT', `${label}不合法`)
  }
}

export const toYuan = centsToYuan

/** 分页查询参数，所有列表接口共用。 */
export const pageQuery = {
  page: t.Optional(t.Numeric({ minimum: 1 })),
  pageSize: t.Optional(t.Numeric({ minimum: 1, maximum: 100 })),
}

export const dateQuery = {
  dateFrom: t.Optional(t.String({ pattern: '^\\d{4}-\\d{2}-\\d{2}$' })),
  dateTo: t.Optional(t.String({ pattern: '^\\d{4}-\\d{2}-\\d{2}$' })),
}

/**
 * 基础插件：JWT、数据库、统一错误处理。
 * 所有路由模块都 .use(base) 以获得 db / jwt / 错误格式。
 */
export const base = new Elysia({ name: 'base' })
  .use(jwt({ name: 'jwt', secret: JWT_SECRET, exp: JWT_EXP }))
  // derive 而非 decorate：decorate 在模块导入时就求值 getDb()，
  // 而单例要等 server.ts / 测试工厂调用 setDb 才有值，会在 import 阶段抛错
  .derive({ as: 'global' }, () => ({ db: getDb() }))
  // as: 'global' 是必须的。真实结构是 base → authed → route → app 共三层，
  // Elysia 的 scoped 只向上传播一层，实测 scoped 下会出三个问题：
  // 嵌套处理器里 db 为 undefined、鉴权失败返回 500 纯文本而非 401 JSON、404 不走包装
  .onError({ as: 'global' }, ({ code, error, set }) => {
    if (error instanceof BizError) {
      set.status = httpStatusForCode(error.code)
      return fail(error.code, error.message)
    }
    if (code === 'VALIDATION') {
      set.status = 422
      return fail('VALIDATION', '请求参数不合法')
    }
    if (code === 'NOT_FOUND') {
      set.status = 404
      return fail('NOT_FOUND', '接口不存在')
    }
    // 未预期异常：服务端打完整堆栈，返回给前端的信息不泄露内部细节
    console.error('[unhandled]', error)
    set.status = 500
    return fail('INTERNAL', '系统繁忙，请重试')
  })

/** 需要登录的路由用它派生 currentUser。 */
export const authed = new Elysia({ name: 'authed' })
  .use(base)
  .derive({ as: 'scoped' }, async ({ jwt, headers }) => {
    const raw = headers.authorization
    const token = raw?.startsWith('Bearer ') ? raw.slice(7) : null
    if (!token) throw new BizError('UNAUTHORIZED', '请先登录')
    const payload = (await jwt.verify(token)) as JwtPayload | false
    if (!payload) throw new BizError('UNAUTHORIZED', '登录状态已失效，请重新登录')
    return { currentUser: payload }
  })

/** 需要 admin 角色的路由用它。撤销、改项目、改设置都走这里。 */
export const adminOnly = new Elysia({ name: 'adminOnly' })
  .use(authed)
  .onBeforeHandle({ as: 'scoped' }, ({ currentUser }) => {
    if (currentUser.role !== 'admin') throw new BizError('FORBIDDEN', '仅店长可执行此操作')
  })
```

- [ ] **Step 2: 实现 dto.ts**

```ts
// src/routes/dto.ts
// service 层模型（分）→ API DTO（元）。集中在此避免 route 文件互相导入。
import { centsToYuan } from '@/lib/money'
import type { Member, BalanceLog } from '@/services/member.service'
import type { ServiceItem, RechargePlan } from '@/services/service.service'
import type { RechargeRecord } from '@/services/recharge.service'
import type { OrderRecord } from '@/services/order.service'
import type { Settings } from '@/services/settings.service'
import type { TodayStats, ServiceRank } from '@/services/stats.service'
import type {
  MemberDto, ServiceDto, RechargePlanDto, RechargeDto, OrderDto,
  BalanceLogDto, SettingsDto, TodayStatsDto, ServiceRankDto,
} from '@/shared/types'

const y = centsToYuan

export const toMemberDto = (m: Member, thresholdCents: number): MemberDto => ({
  id: m.id,
  cardNo: m.cardNo,
  name: m.name,
  phone: m.phone,
  gender: m.gender,
  birthday: m.birthday,
  balance: y(m.balanceCents),
  totalRecharge: y(m.totalRechargeCents),
  totalConsume: y(m.totalConsumeCents),
  consumeCount: m.consumeCount,
  remark: m.remark,
  createdAt: m.createdAt,
  lowBalance: m.balanceCents < thresholdCents,
})

export const toServiceDto = (s: ServiceItem): ServiceDto => ({
  id: s.id,
  name: s.name,
  price: y(s.priceCents),
  durationMinutes: s.durationMinutes,
  sortOrder: s.sortOrder,
  isEnabled: s.isEnabled,
})

export const toPlanDto = (p: RechargePlan): RechargePlanDto => ({
  id: p.id,
  pay: y(p.payCents),
  gift: y(p.giftCents),
  total: y(p.totalCents),
  sortOrder: p.sortOrder,
  isEnabled: p.isEnabled,
})

export const toRechargeDto = (r: RechargeRecord): RechargeDto => ({
  id: r.id,
  rechargeNo: r.rechargeNo,
  memberId: r.memberId,
  memberName: r.memberName,
  planId: r.planId,
  pay: y(r.payCents),
  gift: y(r.giftCents),
  total: y(r.totalCents),
  payMethod: r.payMethod,
  status: r.status,
  cancelledAt: r.cancelledAt,
  remark: r.remark,
  operatorName: r.operatorName,
  createdAt: r.createdAt,
})

export const toOrderDto = (o: OrderRecord): OrderDto => ({
  id: o.id,
  orderNo: o.orderNo,
  memberId: o.memberId,
  memberName: o.memberName,
  total: y(o.totalCents),
  pay: y(o.payCents),
  discount: y(o.discountCents),
  payMethod: o.payMethod,
  balanceAfter: o.balanceAfterCents === null ? null : y(o.balanceAfterCents),
  status: o.status,
  cancelledAt: o.cancelledAt,
  remark: o.remark,
  operatorName: o.operatorName,
  createdAt: o.createdAt,
  items: o.items.map(i => ({
    serviceId: i.serviceId,
    serviceName: i.serviceName,
    price: y(i.priceCents),
    quantity: i.quantity,
    subtotal: y(i.subtotalCents),
  })),
})

export const toBalanceLogDto = (l: BalanceLog): BalanceLogDto => ({
  id: l.id,
  type: l.type,
  change: y(l.changeCents),
  before: y(l.beforeCents),
  after: y(l.afterCents),
  relatedType: l.relatedType,
  relatedId: l.relatedId,
  remark: l.remark,
  operatorName: l.operatorName,
  createdAt: l.createdAt,
})

export const toSettingsDto = (s: Settings): SettingsDto => ({
  storeName: s.storeName,
  storePhone: s.storePhone,
  storeAddress: s.storeAddress,
  businessHours: s.businessHours,
  lowBalanceThreshold: y(s.lowBalanceThresholdCents),
})

export const toTodayStatsDto = (s: TodayStats): TodayStatsDto => ({
  revenue: y(s.revenueCents),
  serviceFlow: y(s.serviceFlowCents),
  orderCount: s.orderCount,
  newMemberCount: s.newMemberCount,
  rechargeAmount: y(s.rechargeAmountCents),
  giftAmount: y(s.giftAmountCents),
})

export const toServiceRankDto = (r: ServiceRank): ServiceRankDto => ({
  serviceId: r.serviceId,
  serviceName: r.serviceName,
  count: r.count,
  amount: y(r.amountCents),
})
```

- [ ] **Step 3: 类型检查**

Run: `bun run typecheck`
Expected: 无错误。

两个已实测的坑，代码里已按正确写法给出：`db` 必须用 `.derive` 而非 `.decorate`（后者在 import 阶段就求值单例），且 `derive`/`onError` 必须带 `as: 'global'`（`scoped` 只向上传播一层，撑不到三层嵌套）。`adminOnly` 的 `onBeforeHandle` 里要显式判 `if (!currentUser)`，否则 strict 模式下 `currentUser.role` 会报可能为 undefined。

- [ ] **Step 4: 提交**

```bash
git add src/routes/common.ts src/routes/dto.ts
git commit -m "feat: 路由基础插件、统一错误处理与 DTO 映射"
```

---

### Task 20: auth.route.ts — 登录接口

**Files:**
- Create: `src/routes/auth.route.ts`
- Test: `tests/routes/auth.route.test.ts`
- Create: `tests/helpers/app.ts`

- [ ] **Step 1: 实现测试用 app 工厂**

```ts
// tests/helpers/app.ts
import { Elysia } from 'elysia'
import { setDb } from '@/db'
import { makeFixture, type Fixture } from './fixture'

/**
 * 建内存库 + 挂路由，返回可用 app.handle() 发模拟请求的实例。
 * routes 层通过 getDb() 单例取库，所以要先 setDb。
 */
export async function makeApp(
  mount: (app: Elysia) => Elysia
): Promise<{ app: Elysia; fx: Fixture; token: (role?: 'admin' | 'staff') => Promise<string> }> {
  const fx = await makeFixture()
  setDb(fx.db)

  const app = mount(new Elysia())

  const token = async (role: 'admin' | 'staff' = 'admin') => {
    const res = await app.handle(
      new Request('http://localhost/api/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          username: role === 'admin' ? 'boss' : 'qt',
          password: 'pw123456',
        }),
      })
    )
    const body = (await res.json()) as any
    if (!body.success) throw new Error(`登录失败: ${JSON.stringify(body)}`)
    return body.data.token as string
  }

  return { app, fx, token }
}

export const jsonReq = (url: string, method: string, body?: unknown, token?: string) =>
  new Request(`http://localhost${url}`, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  })
```

- [ ] **Step 2: 写失败测试**

```ts
// tests/routes/auth.route.test.ts
import { describe, expect, test } from 'bun:test'
import { makeApp, jsonReq } from '../helpers/app'
import { authRoute } from '@/routes/auth.route'

const mount = (app: any) => app.use(authRoute)

describe('POST /api/auth/login', () => {
  test('成功返回 token 与用户信息', async () => {
    const { app } = await makeApp(mount)
    const res = await app.handle(
      jsonReq('/api/auth/login', 'POST', { username: 'boss', password: 'pw123456' })
    )
    expect(res.status).toBe(200)
    const body = (await res.json()) as any
    expect(body.success).toBe(true)
    expect(body.data.token).toBeTruthy()
    expect(body.data.user).toMatchObject({ username: 'boss', role: 'admin', displayName: '店长' })
  })

  test('密码错误返回 401', async () => {
    const { app } = await makeApp(mount)
    const res = await app.handle(
      jsonReq('/api/auth/login', 'POST', { username: 'boss', password: 'wrong' })
    )
    expect(res.status).toBe(401)
    const body = (await res.json()) as any
    expect(body.success).toBe(false)
    expect(body.error.code).toBe('BAD_CREDENTIALS')
  })

  test('缺参数返回 422', async () => {
    const { app } = await makeApp(mount)
    const res = await app.handle(jsonReq('/api/auth/login', 'POST', { username: 'boss' }))
    expect(res.status).toBe(422)
  })
})

describe('GET /api/auth/me', () => {
  test('带 token 返回当前用户', async () => {
    const { app, token } = await makeApp(mount)
    const t = await token('admin')
    const res = await app.handle(jsonReq('/api/auth/me', 'GET', undefined, t))
    expect(res.status).toBe(200)
    const body = (await res.json()) as any
    expect(body.data.username).toBe('boss')
  })

  test('无 token 返回 401', async () => {
    const { app } = await makeApp(mount)
    const res = await app.handle(jsonReq('/api/auth/me', 'GET'))
    expect(res.status).toBe(401)
    const body = (await res.json()) as any
    expect(body.error.code).toBe('UNAUTHORIZED')
  })

  test('伪造 token 返回 401', async () => {
    const { app } = await makeApp(mount)
    const res = await app.handle(jsonReq('/api/auth/me', 'GET', undefined, 'not-a-real-token'))
    expect(res.status).toBe(401)
  })
})

describe('POST /api/auth/password', () => {
  test('改密成功后可用新密码登录', async () => {
    const { app, token } = await makeApp(mount)
    const t = await token('admin')
    const res = await app.handle(
      jsonReq('/api/auth/password', 'POST', { oldPassword: 'pw123456', newPassword: 'newpw8888' }, t)
    )
    expect(res.status).toBe(200)

    const login = await app.handle(
      jsonReq('/api/auth/login', 'POST', { username: 'boss', password: 'newpw8888' })
    )
    expect(login.status).toBe(200)
  })

  test('原密码错误返回 401', async () => {
    const { app, token } = await makeApp(mount)
    const t = await token('admin')
    const res = await app.handle(
      jsonReq('/api/auth/password', 'POST', { oldPassword: 'wrong', newPassword: 'newpw8888' }, t)
    )
    expect(res.status).toBe(401)
  })

  test('新密码太短返回 400', async () => {
    const { app, token } = await makeApp(mount)
    const t = await token('admin')
    const res = await app.handle(
      jsonReq('/api/auth/password', 'POST', { oldPassword: 'pw123456', newPassword: '123' }, t)
    )
    expect(res.status).toBe(400)
    const body = (await res.json()) as any
    expect(body.error.code).toBe('WEAK_PASSWORD')
  })
})
```

- [ ] **Step 3: 运行测试确认失败**

Run: `bun test tests/routes/auth.route.test.ts`
Expected: FAIL — `@/routes/auth.route` 不存在

- [ ] **Step 4: 实现 auth.route.ts**

```ts
// src/routes/auth.route.ts
import { Elysia, t } from 'elysia'
import { base, authed, ok } from '@/routes/common'
import { login, changePassword, getAdminById } from '@/services/admin.service'

export const authRoute = new Elysia({ prefix: '/api/auth' })
  .use(base)
  .post(
    '/login',
    async ({ body, db, jwt }) => {
      const user = await login(db, body.username, body.password)
      const token = await jwt.sign({ sub: user.id, username: user.username, role: user.role })
      return ok({ token, user })
    },
    {
      body: t.Object({
        username: t.String({ minLength: 1 }),
        password: t.String({ minLength: 1 }),
      }),
    }
  )
  .use(authed)
  .get('/me', ({ db, currentUser }) => ok(getAdminById(db, currentUser.sub)))
  .post(
    '/password',
    async ({ body, db, currentUser }) => {
      await changePassword(db, currentUser.sub, body.oldPassword, body.newPassword)
      return ok({ changed: true })
    },
    {
      body: t.Object({
        oldPassword: t.String({ minLength: 1 }),
        newPassword: t.String({ minLength: 1 }),
      }),
    }
  )
```

- [ ] **Step 5: 运行测试确认通过**

Run: `bun test tests/routes/auth.route.test.ts`
Expected: PASS，9 个用例全过

- [ ] **Step 6: 提交**

```bash
git add src/routes/auth.route.ts tests/routes/auth.route.test.ts tests/helpers/app.ts
git commit -m "feat: 认证接口"
```

---

### Task 21: member.route.ts + service.route.ts

**Files:**
- Create: `src/routes/member.route.ts`, `src/routes/service.route.ts`
- Test: `tests/routes/member.route.test.ts`

- [ ] **Step 1: 写失败测试**

```ts
// tests/routes/member.route.test.ts
import { describe, expect, test } from 'bun:test'
import { makeApp, jsonReq } from '../helpers/app'
import { authRoute } from '@/routes/auth.route'
import { memberRoute } from '@/routes/member.route'
import { serviceRoute } from '@/routes/service.route'

const mount = (app: any) => app.use(authRoute).use(memberRoute).use(serviceRoute)

describe('会员接口', () => {
  test('新建会员，金额以元返回', async () => {
    const { app, token } = await makeApp(mount)
    const t = await token()
    const res = await app.handle(
      jsonReq('/api/members', 'POST', { name: '王五', phone: '13900000001' }, t)
    )
    expect(res.status).toBe(200)
    const body = (await res.json()) as any
    expect(body.data.balance).toBe(0)
    expect(body.data.cardNo).toMatch(/^M/)
    expect(body.data.lowBalance).toBe(true)
  })

  test('手机号重复返回 400', async () => {
    const { app, token } = await makeApp(mount)
    const t = await token()
    await app.handle(jsonReq('/api/members', 'POST', { name: 'A', phone: '13900000001' }, t))
    const res = await app.handle(jsonReq('/api/members', 'POST', { name: 'B', phone: '13900000001' }, t))
    expect(res.status).toBe(400)
    expect(((await res.json()) as any).error.code).toBe('PHONE_DUPLICATED')
  })

  test('手机号格式非法返回 422', async () => {
    const { app, token } = await makeApp(mount)
    const t = await token()
    const res = await app.handle(jsonReq('/api/members', 'POST', { name: 'A', phone: '139' }, t))
    expect(res.status).toBe(422)
  })

  test('列表分页与搜索', async () => {
    const { app, token } = await makeApp(mount)
    const t = await token()
    await app.handle(jsonReq('/api/members', 'POST', { name: '张伟', phone: '13911112222' }, t))
    await app.handle(jsonReq('/api/members', 'POST', { name: '李娜', phone: '13833334444' }, t))

    const all = await app.handle(jsonReq('/api/members?page=1&pageSize=10', 'GET', undefined, t))
    expect(((await all.json()) as any).data.total).toBe(2)

    const q = await app.handle(jsonReq('/api/members?q=张', 'GET', undefined, t))
    expect(((await q.json()) as any).data.items).toHaveLength(1)
  })

  test('余额以元返回（分转元正确）', async () => {
    const { app, token, fx } = await makeApp(mount)
    const t = await token()
    const created = await app.handle(
      jsonReq('/api/members', 'POST', { name: 'A', phone: '13900000001' }, t)
    )
    const id = ((await created.json()) as any).data.id
    fx.db.run(`UPDATE members SET balance_cents = 12345 WHERE id = ?`, [id])

    const res = await app.handle(jsonReq(`/api/members/${id}`, 'GET', undefined, t))
    expect(((await res.json()) as any).data.balance).toBe(123.45)
  })

  test('staff 不能删除会员（403）', async () => {
    const { app, token } = await makeApp(mount)
    const admin = await token('admin')
    const staff = await token('staff')
    const created = await app.handle(
      jsonReq('/api/members', 'POST', { name: 'A', phone: '13900000001' }, admin)
    )
    const id = ((await created.json()) as any).data.id

    const res = await app.handle(jsonReq(`/api/members/${id}`, 'DELETE', undefined, staff))
    expect(res.status).toBe(403)
    expect(((await res.json()) as any).error.code).toBe('FORBIDDEN')
  })

  test('admin 删除会员返回余额提示', async () => {
    const { app, token, fx } = await makeApp(mount)
    const t = await token('admin')
    const created = await app.handle(
      jsonReq('/api/members', 'POST', { name: 'A', phone: '13900000001' }, t)
    )
    const id = ((await created.json()) as any).data.id
    fx.db.run(`UPDATE members SET balance_cents = 38000 WHERE id = ?`, [id])

    const res = await app.handle(jsonReq(`/api/members/${id}`, 'DELETE', undefined, t))
    expect(res.status).toBe(200)
    expect(((await res.json()) as any).data.hadBalance).toBe(380)
  })

  test('未登录访问返回 401', async () => {
    const { app } = await makeApp(mount)
    const res = await app.handle(jsonReq('/api/members', 'GET'))
    expect(res.status).toBe(401)
  })
})

describe('项目接口', () => {
  test('列表以元返回价格', async () => {
    const { app, token } = await makeApp(mount)
    const t = await token()
    const res = await app.handle(jsonReq('/api/services', 'GET', undefined, t))
    const body = (await res.json()) as any
    expect(body.data).toHaveLength(3)
    expect(body.data[0].price).toBe(60)
    expect(body.data[0].name).toBe('足疗')
  })

  test('staff 不能新建项目（403）', async () => {
    const { app, token } = await makeApp(mount)
    const staff = await token('staff')
    const res = await app.handle(
      jsonReq('/api/services', 'POST', { name: 'X', price: 88 }, staff)
    )
    expect(res.status).toBe(403)
  })

  test('admin 新建项目，元转分正确', async () => {
    const { app, token, fx } = await makeApp(mount)
    const t = await token('admin')
    const res = await app.handle(
      jsonReq('/api/services', 'POST', { name: '肩颈理疗', price: 98.5, durationMinutes: 45 }, t)
    )
    expect(res.status).toBe(200)
    expect(((await res.json()) as any).data.price).toBe(98.5)
    const row = fx.db
      .query<{ price_cents: number }, []>(`SELECT price_cents FROM services WHERE name='肩颈理疗'`)
      .get()!
    expect(row.price_cents).toBe(9850)
  })

  test('价格为 0 返回 422', async () => {
    const { app, token } = await makeApp(mount)
    const t = await token('admin')
    const res = await app.handle(jsonReq('/api/services', 'POST', { name: 'X', price: 0 }, t))
    expect(res.status).toBe(422)
  })

  test('充值档位返回到账总额', async () => {
    const { app, token } = await makeApp(mount)
    const t = await token()
    const res = await app.handle(jsonReq('/api/recharge-plans', 'GET', undefined, t))
    const body = (await res.json()) as any
    expect(body.data[0]).toMatchObject({ pay: 500, gift: 80, total: 580 })
  })

  test('admin 覆盖保存档位', async () => {
    const { app, token } = await makeApp(mount)
    const t = await token('admin')
    const res = await app.handle(
      jsonReq('/api/recharge-plans', 'PUT', { plans: [{ pay: 200, gift: 10 }] }, t)
    )
    expect(res.status).toBe(200)
    const body = (await res.json()) as any
    expect(body.data).toHaveLength(1)
    expect(body.data[0].total).toBe(210)
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `bun test tests/routes/member.route.test.ts`
Expected: FAIL — 路由模块不存在

- [ ] **Step 3: 实现 member.route.ts**

```ts
// src/routes/member.route.ts
import { Elysia, t } from 'elysia'
import { authed, adminOnly, ok, toYuan, pageQuery } from '@/routes/common'
import { toMemberDto, toOrderDto, toRechargeDto, toBalanceLogDto } from '@/routes/dto'
import {
  createMember, updateMember, deleteMember, getMemberById, listMembers,
  listBalanceLogs, getLowBalanceThreshold,
} from '@/services/member.service'
import { listRecharges } from '@/services/recharge.service'
import { listOrders } from '@/services/order.service'

const memberBody = t.Object({
  name: t.String({ minLength: 1, maxLength: 50 }),
  phone: t.String({ pattern: '^\\d{11}$' }),
  gender: t.Optional(t.Union([t.Literal('男'), t.Literal('女'), t.Literal('未知')])),
  birthday: t.Optional(t.Nullable(t.String())),
  remark: t.Optional(t.Nullable(t.String({ maxLength: 200 }))),
})

export const memberRoute = new Elysia({ prefix: '/api/members' })
  .use(authed)
  .get(
    '/',
    ({ db, query }) => {
      const threshold = getLowBalanceThreshold(db)
      const res = listMembers(db, {
        q: query.q,
        page: query.page,
        pageSize: query.pageSize,
        lowBalance: query.lowBalance === 'true',
      })
      return ok({ ...res, items: res.items.map(m => toMemberDto(m, threshold)) })
    },
    { query: t.Object({ q: t.Optional(t.String()), lowBalance: t.Optional(t.String()), ...pageQuery }) }
  )
  .post(
    '/',
    ({ db, body, currentUser }) =>
      ok(toMemberDto(createMember(db, body, currentUser.sub), getLowBalanceThreshold(db))),
    { body: memberBody }
  )
  .get(
    '/:id',
    ({ db, params }) => {
      const m = getMemberById(db, params.id)
      const threshold = getLowBalanceThreshold(db)
      const recharges = listRecharges(db, { memberId: m.id, pageSize: 10 })
      const orders = listOrders(db, { memberId: m.id, pageSize: 10 })
      return ok({
        ...toMemberDto(m, threshold),
        recentRecharges: recharges.items.map(toRechargeDto),
        recentOrders: orders.items.map(toOrderDto),
      })
    },
    { params: t.Object({ id: t.Numeric() }) }
  )
  .put(
    '/:id',
    ({ db, params, body }) =>
      ok(toMemberDto(updateMember(db, params.id, body), getLowBalanceThreshold(db))),
    { params: t.Object({ id: t.Numeric() }), body: memberBody }
  )
  .get(
    '/:id/logs',
    ({ db, params, query }) => {
      const res = listBalanceLogs(db, params.id, query)
      return ok({ ...res, items: res.items.map(toBalanceLogDto) })
    },
    { params: t.Object({ id: t.Numeric() }), query: t.Object(pageQuery) }
  )
  .use(adminOnly)
  .delete(
    '/:id',
    ({ db, params }) => {
      const { hadBalanceCents } = deleteMember(db, params.id)
      return ok({ hadBalance: toYuan(hadBalanceCents) })
    },
    { params: t.Object({ id: t.Numeric() }) }
  )
```

- [ ] **Step 4: 实现 service.route.ts**

```ts
// src/routes/service.route.ts
import { Elysia, t } from 'elysia'
import { authed, adminOnly, ok, toCents } from '@/routes/common'
import { toServiceDto, toPlanDto } from '@/routes/dto'
import {
  listServices, createService, updateService, deleteService,
  listRechargePlans, replaceRechargePlans,
} from '@/services/service.service'

const serviceBody = t.Object({
  name: t.String({ minLength: 1, maxLength: 50 }),
  price: t.Number({ exclusiveMinimum: 0 }),
  durationMinutes: t.Optional(t.Nullable(t.Integer({ minimum: 1 }))),
  sortOrder: t.Optional(t.Integer()),
  isEnabled: t.Optional(t.Boolean()),
})

export const serviceRoute = new Elysia()
  .use(authed)
  .get(
    '/api/services',
    ({ db, query }) =>
      ok(listServices(db, { includeDisabled: query.includeDisabled === 'true' }).map(toServiceDto)),
    { query: t.Object({ includeDisabled: t.Optional(t.String()) }) }
  )
  .get('/api/recharge-plans', ({ db }) => ok(listRechargePlans(db).map(toPlanDto)))
  .use(adminOnly)
  .post(
    '/api/services',
    ({ db, body }) =>
      ok(
        toServiceDto(
          createService(db, {
            name: body.name,
            priceCents: toCents(body.price, '价格'),
            durationMinutes: body.durationMinutes,
            sortOrder: body.sortOrder,
            isEnabled: body.isEnabled,
          })
        )
      ),
    { body: serviceBody }
  )
  .put(
    '/api/services/:id',
    ({ db, params, body }) =>
      ok(
        toServiceDto(
          updateService(db, params.id, {
            name: body.name,
            priceCents: toCents(body.price, '价格'),
            durationMinutes: body.durationMinutes,
            sortOrder: body.sortOrder,
            isEnabled: body.isEnabled,
          })
        )
      ),
    { params: t.Object({ id: t.Numeric() }), body: serviceBody }
  )
  .delete(
    '/api/services/:id',
    ({ db, params }) => {
      deleteService(db, params.id)
      return ok({ deleted: true })
    },
    { params: t.Object({ id: t.Numeric() }) }
  )
  .put(
    '/api/recharge-plans',
    ({ db, body }) =>
      ok(
        replaceRechargePlans(
          db,
          body.plans.map((p, i) => ({
            payCents: toCents(p.pay, '充值金额'),
            giftCents: toCents(p.gift ?? 0, '赠送金额'),
            sortOrder: p.sortOrder ?? i + 1,
          }))
        ).map(toPlanDto)
      ),
    {
      body: t.Object({
        plans: t.Array(
          t.Object({
            pay: t.Number({ exclusiveMinimum: 0 }),
            gift: t.Optional(t.Number({ minimum: 0 })),
            sortOrder: t.Optional(t.Integer()),
          }),
          { minItems: 1, maxItems: 20 }
        ),
      }),
    }
  )
```

- [ ] **Step 5: 运行测试确认通过**

Run: `bun test tests/routes/member.route.test.ts`
Expected: PASS，14 个用例全过

- [ ] **Step 6: 提交**

```bash
git add src/routes/member.route.ts src/routes/service.route.ts tests/routes/member.route.test.ts
git commit -m "feat: 会员与项目接口"
```

---

### Task 22: recharge.route.ts + order.route.ts + stats/settings 路由

**Files:**
- Create: `src/routes/recharge.route.ts`, `src/routes/order.route.ts`, `src/routes/stats.route.ts`, `src/routes/settings.route.ts`
- Test: `tests/routes/cashier.route.test.ts`

- [ ] **Step 1: 写失败测试**

```ts
// tests/routes/cashier.route.test.ts
import { describe, expect, test } from 'bun:test'
import { makeApp, jsonReq } from '../helpers/app'
import { authRoute } from '@/routes/auth.route'
import { rechargeRoute } from '@/routes/recharge.route'
import { orderRoute } from '@/routes/order.route'
import { statsRoute } from '@/routes/stats.route'
import { settingsRoute } from '@/routes/settings.route'
import { makeMember } from '../helpers/fixture'

const mount = (app: any) =>
  app.use(authRoute).use(rechargeRoute).use(orderRoute).use(statsRoute).use(settingsRoute)

describe('POST /api/recharges', () => {
  test('按档位充值，返回元单位', async () => {
    const { app, token, fx } = await makeApp(mount)
    const t = await token()
    const memberId = makeMember(fx.db)

    const res = await app.handle(
      jsonReq('/api/recharges', 'POST', { memberId, planId: fx.plan500, payMethod: '现金' }, t)
    )
    expect(res.status).toBe(200)
    const body = (await res.json()) as any
    expect(body.data.total).toBe(580)
    expect(body.data.balanceAfter).toBe(580)
    expect(body.data.rechargeNo).toMatch(/^R/)
  })

  test('自定义金额充值，元转分正确', async () => {
    const { app, token, fx } = await makeApp(mount)
    const t = await token()
    const memberId = makeMember(fx.db)

    const res = await app.handle(
      jsonReq('/api/recharges', 'POST', { memberId, customAmount: 234.5, payMethod: '微信' }, t)
    )
    expect(((await res.json()) as any).data.total).toBe(234.5)
    const row = fx.db.query<{ pay_cents: number }, []>(`SELECT pay_cents FROM recharges`).get()!
    expect(row.pay_cents).toBe(23450)
  })

  test('会员不存在返回 404', async () => {
    const { app, token, fx } = await makeApp(mount)
    const t = await token()
    const res = await app.handle(
      jsonReq('/api/recharges', 'POST', { memberId: 9999, planId: fx.plan500, payMethod: '现金' }, t)
    )
    expect(res.status).toBe(404)
  })

  test('支付方式非法返回 422', async () => {
    const { app, token, fx } = await makeApp(mount)
    const t = await token()
    const memberId = makeMember(fx.db)
    const res = await app.handle(
      jsonReq('/api/recharges', 'POST', { memberId, planId: fx.plan500, payMethod: '余额' }, t)
    )
    expect(res.status).toBe(422)
  })

  test('staff 可以充值', async () => {
    const { app, token, fx } = await makeApp(mount)
    const t = await token('staff')
    const memberId = makeMember(fx.db)
    const res = await app.handle(
      jsonReq('/api/recharges', 'POST', { memberId, planId: fx.plan500, payMethod: '现金' }, t)
    )
    expect(res.status).toBe(200)
  })
})

describe('POST /api/orders', () => {
  test('划卡消费返回扣后余额', async () => {
    const { app, token, fx } = await makeApp(mount)
    const t = await token()
    const memberId = makeMember(fx.db, { balanceCents: 50000 })

    const res = await app.handle(
      jsonReq(
        '/api/orders',
        'POST',
        { memberId, items: [{ serviceId: fx.svcFull, quantity: 1 }], payMethod: '余额' },
        t
      )
    )
    expect(res.status).toBe(200)
    const body = (await res.json()) as any
    expect(body.data.total).toBe(128)
    expect(body.data.pay).toBe(128)
    expect(body.data.balanceAfter).toBe(372)
  })

  test('余额不足返回 400 且带具体金额', async () => {
    const { app, token, fx } = await makeApp(mount)
    const t = await token()
    const memberId = makeMember(fx.db, { balanceCents: 5999 })

    const res = await app.handle(
      jsonReq(
        '/api/orders',
        'POST',
        { memberId, items: [{ serviceId: fx.svcFoot, quantity: 1 }], payMethod: '余额' },
        t
      )
    )
    expect(res.status).toBe(400)
    const body = (await res.json()) as any
    expect(body.error.code).toBe('BALANCE_NOT_ENOUGH')
    expect(body.error.message).toContain('¥59.99')
  })

  test('散客付现', async () => {
    const { app, token, fx } = await makeApp(mount)
    const t = await token()
    const res = await app.handle(
      jsonReq('/api/orders', 'POST', { items: [{ serviceId: fx.svcOil, quantity: 1 }], payMethod: '现金' }, t)
    )
    expect(res.status).toBe(200)
    const body = (await res.json()) as any
    expect(body.data.pay).toBe(168)
    expect(body.data.balanceAfter).toBeNull()
  })

  test('抹零：实收 120 元，原价 128 元', async () => {
    const { app, token, fx } = await makeApp(mount)
    const t = await token()
    const memberId = makeMember(fx.db, { balanceCents: 50000 })
    const res = await app.handle(
      jsonReq(
        '/api/orders',
        'POST',
        {
          memberId,
          items: [{ serviceId: fx.svcFull, quantity: 1 }],
          payMethod: '余额',
          payAmount: 120,
        },
        t
      )
    )
    const body = (await res.json()) as any
    expect(body.data.total).toBe(128)
    expect(body.data.pay).toBe(120)
  })

  test('空项目返回 422', async () => {
    const { app, token } = await makeApp(mount)
    const t = await token()
    const res = await app.handle(jsonReq('/api/orders', 'POST', { items: [], payMethod: '现金' }, t))
    expect(res.status).toBe(422)
  })
})

describe('撤销权限', () => {
  test('staff 撤销订单返回 403', async () => {
    const { app, token, fx } = await makeApp(mount)
    const admin = await token('admin')
    const staff = await token('staff')
    const memberId = makeMember(fx.db, { balanceCents: 50000 })

    const created = await app.handle(
      jsonReq(
        '/api/orders',
        'POST',
        { memberId, items: [{ serviceId: fx.svcFoot, quantity: 1 }], payMethod: '余额' },
        admin
      )
    )
    const id = ((await created.json()) as any).data.id

    const res = await app.handle(jsonReq(`/api/orders/${id}/cancel`, 'POST', undefined, staff))
    expect(res.status).toBe(403)
  })

  test('admin 撤销订单成功，余额回补', async () => {
    const { app, token, fx } = await makeApp(mount)
    const t = await token('admin')
    const memberId = makeMember(fx.db, { balanceCents: 50000 })

    const created = await app.handle(
      jsonReq(
        '/api/orders',
        'POST',
        { memberId, items: [{ serviceId: fx.svcFoot, quantity: 1 }], payMethod: '余额' },
        t
      )
    )
    const id = ((await created.json()) as any).data.id

    const res = await app.handle(jsonReq(`/api/orders/${id}/cancel`, 'POST', undefined, t))
    expect(res.status).toBe(200)

    const balance = fx.db
      .query<{ b: number }, [number]>(`SELECT balance_cents b FROM members WHERE id = ?`)
      .get(memberId)!.b
    expect(balance).toBe(50000)
  })

  test('staff 撤销充值返回 403', async () => {
    const { app, token, fx } = await makeApp(mount)
    const admin = await token('admin')
    const staff = await token('staff')
    const memberId = makeMember(fx.db)

    const created = await app.handle(
      jsonReq('/api/recharges', 'POST', { memberId, planId: fx.plan500, payMethod: '现金' }, admin)
    )
    const id = ((await created.json()) as any).data.id

    const res = await app.handle(jsonReq(`/api/recharges/${id}/cancel`, 'POST', undefined, staff))
    expect(res.status).toBe(403)
  })
})

describe('GET /api/stats/today', () => {
  test('营收口径正确：充值计入，划卡不计入', async () => {
    const { app, token, fx } = await makeApp(mount)
    const t = await token()
    const memberId = makeMember(fx.db, { balanceCents: 50000 })

    await app.handle(jsonReq('/api/recharges', 'POST', { memberId, planId: fx.plan500, payMethod: '现金' }, t))
    await app.handle(
      jsonReq(
        '/api/orders',
        'POST',
        { memberId, items: [{ serviceId: fx.svcFoot, quantity: 1 }], payMethod: '余额' },
        t
      )
    )

    const res = await app.handle(jsonReq('/api/stats/today', 'GET', undefined, t))
    const body = (await res.json()) as any
    expect(body.data.revenue).toBe(500)
    expect(body.data.serviceFlow).toBe(60)
    expect(body.data.giftAmount).toBe(80)
    expect(body.data.orderCount).toBe(1)
  })

  test('项目排行以元返回', async () => {
    const { app, token, fx } = await makeApp(mount)
    const t = await token()
    const memberId = makeMember(fx.db, { balanceCents: 50000 })
    await app.handle(
      jsonReq(
        '/api/orders',
        'POST',
        { memberId, items: [{ serviceId: fx.svcFoot, quantity: 2 }], payMethod: '余额' },
        t
      )
    )
    const res = await app.handle(jsonReq('/api/stats/services', 'GET', undefined, t))
    const body = (await res.json()) as any
    expect(body.data[0]).toMatchObject({ serviceName: '足疗', count: 2, amount: 120 })
  })
})

describe('设置接口', () => {
  test('staff 读取设置可以，修改返回 403', async () => {
    const { app, token } = await makeApp(mount)
    const staff = await token('staff')
    expect((await app.handle(jsonReq('/api/settings', 'GET', undefined, staff))).status).toBe(200)
    const res = await app.handle(
      jsonReq('/api/settings', 'PUT', { storeName: 'X', lowBalanceThreshold: 50 }, staff)
    )
    expect(res.status).toBe(403)
  })

  test('admin 修改设置，阈值元转分', async () => {
    const { app, token, fx } = await makeApp(mount)
    const t = await token('admin')
    const res = await app.handle(
      jsonReq('/api/settings', 'PUT', { storeName: '康泰按摩', lowBalanceThreshold: 100 }, t)
    )
    expect(res.status).toBe(200)
    expect(((await res.json()) as any).data.lowBalanceThreshold).toBe(100)
    const row = fx.db
      .query<{ low_balance_threshold_cents: number }, []>(
        `SELECT low_balance_threshold_cents FROM settings WHERE id = 1`
      )
      .get()!
    expect(row.low_balance_threshold_cents).toBe(10000)
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `bun test tests/routes/cashier.route.test.ts`
Expected: FAIL — 路由模块不存在

- [ ] **Step 3: 实现 recharge.route.ts**

```ts
// src/routes/recharge.route.ts
import { Elysia, t } from 'elysia'
import { authed, adminOnly, ok, toCents, toYuan, pageQuery, dateQuery } from '@/routes/common'
import { toRechargeDto } from '@/routes/dto'
import { createRecharge, cancelRecharge, listRecharges } from '@/services/recharge.service'
import { BizError } from '@/lib/errors'

const payMethod = t.Union([
  t.Literal('现金'), t.Literal('微信'), t.Literal('支付宝'),
  t.Literal('银行卡'), t.Literal('其他'),
])

export const rechargeRoute = new Elysia({ prefix: '/api/recharges' })
  .use(authed)
  .post(
    '/',
    ({ db, body, currentUser }) => {
      if (body.planId === undefined && body.customAmount === undefined) {
        throw new BizError('INVALID_INPUT', '请选择充值档位或输入充值金额')
      }
      const res = createRecharge(
        db,
        {
          memberId: body.memberId,
          planId: body.planId,
          customAmountCents:
            body.planId === undefined && body.customAmount !== undefined
              ? toCents(body.customAmount, '充值金额')
              : undefined,
          payMethod: body.payMethod,
          remark: body.remark,
        },
        currentUser.sub
      )
      return ok({
        id: res.id,
        rechargeNo: res.rechargeNo,
        pay: toYuan(res.payCents),
        gift: toYuan(res.giftCents),
        total: toYuan(res.totalCents),
        balanceAfter: toYuan(res.balanceAfterCents),
      })
    },
    {
      body: t.Object({
        memberId: t.Integer({ minimum: 1 }),
        planId: t.Optional(t.Integer({ minimum: 1 })),
        customAmount: t.Optional(t.Number({ exclusiveMinimum: 0 })),
        payMethod,
        remark: t.Optional(t.String({ maxLength: 200 })),
      }),
    }
  )
  .get(
    '/',
    ({ db, query }) => {
      const res = listRecharges(db, {
        memberId: query.memberId,
        payMethod: query.payMethod,
        status: query.status,
        dateFrom: query.dateFrom,
        dateTo: query.dateTo,
        page: query.page,
        pageSize: query.pageSize,
      })
      return ok({ ...res, items: res.items.map(toRechargeDto) })
    },
    {
      query: t.Object({
        memberId: t.Optional(t.Numeric()),
        payMethod: t.Optional(payMethod),
        status: t.Optional(t.Union([t.Literal('completed'), t.Literal('cancelled')])),
        ...dateQuery,
        ...pageQuery,
      }),
    }
  )
  .use(adminOnly)
  .post(
    '/:id/cancel',
    ({ db, params, currentUser }) => {
      cancelRecharge(db, params.id, currentUser.sub)
      return ok({ cancelled: true })
    },
    { params: t.Object({ id: t.Numeric() }) }
  )
```

- [ ] **Step 4: 实现 order.route.ts**

```ts
// src/routes/order.route.ts
import { Elysia, t } from 'elysia'
import { authed, adminOnly, ok, toCents, toYuan, pageQuery, dateQuery } from '@/routes/common'
import { toOrderDto } from '@/routes/dto'
import { createOrder, cancelOrder, listOrders, getOrderDetail } from '@/services/order.service'

const orderPayMethod = t.Union([
  t.Literal('余额'), t.Literal('现金'), t.Literal('微信'),
  t.Literal('支付宝'), t.Literal('银行卡'), t.Literal('其他'),
])

export const orderRoute = new Elysia({ prefix: '/api/orders' })
  .use(authed)
  .post(
    '/',
    ({ db, body, currentUser }) => {
      const res = createOrder(
        db,
        {
          memberId: body.memberId,
          items: body.items,
          payMethod: body.payMethod,
          payAmountCents: body.payAmount !== undefined ? toCents(body.payAmount, '实收金额') : undefined,
          remark: body.remark,
        },
        currentUser.sub
      )
      return ok({
        id: res.id,
        orderNo: res.orderNo,
        total: toYuan(res.totalCents),
        pay: toYuan(res.payCents),
        balanceAfter: res.balanceAfterCents === null ? null : toYuan(res.balanceAfterCents),
      })
    },
    {
      body: t.Object({
        memberId: t.Optional(t.Integer({ minimum: 1 })),
        items: t.Array(
          t.Object({
            serviceId: t.Integer({ minimum: 1 }),
            quantity: t.Integer({ minimum: 1, maximum: 999 }),
          }),
          { minItems: 1, maxItems: 50 }
        ),
        payMethod: orderPayMethod,
        payAmount: t.Optional(t.Number({ minimum: 0 })),
        remark: t.Optional(t.String({ maxLength: 200 })),
      }),
    }
  )
  .get(
    '/',
    ({ db, query }) => {
      const res = listOrders(db, {
        memberId: query.memberId,
        payMethod: query.payMethod,
        status: query.status,
        dateFrom: query.dateFrom,
        dateTo: query.dateTo,
        page: query.page,
        pageSize: query.pageSize,
      })
      return ok({ ...res, items: res.items.map(toOrderDto) })
    },
    {
      query: t.Object({
        memberId: t.Optional(t.Numeric()),
        payMethod: t.Optional(orderPayMethod),
        status: t.Optional(t.Union([t.Literal('completed'), t.Literal('cancelled')])),
        ...dateQuery,
        ...pageQuery,
      }),
    }
  )
  .get('/:id', ({ db, params }) => ok(toOrderDto(getOrderDetail(db, params.id))), {
    params: t.Object({ id: t.Numeric() }),
  })
  .use(adminOnly)
  .post(
    '/:id/cancel',
    ({ db, params, currentUser }) => {
      cancelOrder(db, params.id, currentUser.sub)
      return ok({ cancelled: true })
    },
    { params: t.Object({ id: t.Numeric() }) }
  )
```

- [ ] **Step 5: 实现 stats.route.ts 与 settings.route.ts**

```ts
// src/routes/stats.route.ts
import { Elysia, t } from 'elysia'
import { authed, ok, dateQuery } from '@/routes/common'
import { toTodayStatsDto, toServiceRankDto } from '@/routes/dto'
import { todayStats, serviceRanking } from '@/services/stats.service'

export const statsRoute = new Elysia({ prefix: '/api/stats' })
  .use(authed)
  .get('/today', ({ db }) => ok(toTodayStatsDto(todayStats(db))))
  .get(
    '/services',
    ({ db, query }) =>
      ok(
        serviceRanking(db, {
          dateFrom: query.dateFrom,
          dateTo: query.dateTo,
          limit: query.limit,
        }).map(toServiceRankDto)
      ),
    { query: t.Object({ ...dateQuery, limit: t.Optional(t.Numeric({ minimum: 1, maximum: 100 })) }) }
  )
```

```ts
// src/routes/settings.route.ts
import { Elysia, t } from 'elysia'
import { authed, adminOnly, ok, toCents } from '@/routes/common'
import { toSettingsDto } from '@/routes/dto'
import { getSettings, updateSettings } from '@/services/settings.service'

export const settingsRoute = new Elysia({ prefix: '/api/settings' })
  .use(authed)
  .get('/', ({ db }) => ok(toSettingsDto(getSettings(db))))
  .use(adminOnly)
  .put(
    '/',
    ({ db, body }) =>
      ok(
        toSettingsDto(
          updateSettings(db, {
            storeName: body.storeName,
            storePhone: body.storePhone,
            storeAddress: body.storeAddress,
            businessHours: body.businessHours,
            lowBalanceThresholdCents: toCents(body.lowBalanceThreshold, '余额预警阈值'),
          })
        )
      ),
    {
      body: t.Object({
        storeName: t.String({ minLength: 1, maxLength: 50 }),
        storePhone: t.Optional(t.Nullable(t.String({ maxLength: 30 }))),
        storeAddress: t.Optional(t.Nullable(t.String({ maxLength: 100 }))),
        businessHours: t.Optional(t.Nullable(t.String({ maxLength: 30 }))),
        lowBalanceThreshold: t.Number({ minimum: 0 }),
      }),
    }
  )
```

- [ ] **Step 6: 运行测试确认通过**

Run: `bun test tests/routes/cashier.route.test.ts`
Expected: PASS，15 个用例全过

- [ ] **Step 7: 全量回归**

Run: `bun test && bun run typecheck`
Expected: 全部 PASS，类型无错误

- [ ] **Step 8: 提交**

```bash
git add src/routes/ tests/routes/
git commit -m "feat: 充值、收银、统计与设置接口"
```

---

### Task 23: backup.route.ts — 备份与恢复

**Files:**
- Create: `src/routes/backup.route.ts`
- Test: `tests/routes/backup.route.test.ts`

- [ ] **Step 1: 写失败测试**

```ts
// tests/routes/backup.route.test.ts
import { describe, expect, test, afterEach } from 'bun:test'
import { rmSync, existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { makeApp, jsonReq } from '../helpers/app'
import { authRoute } from '@/routes/auth.route'
import { backupRoute } from '@/routes/backup.route'

const TMP = join(import.meta.dir, '__tmp_backup')
const mount = (app: any) => app.use(authRoute).use(backupRoute)

afterEach(() => {
  if (existsSync(TMP)) rmSync(TMP, { recursive: true, force: true })
})

describe('GET /api/backup', () => {
  test('staff 下载备份返回 403', async () => {
    const { app, token } = await makeApp(mount)
    const staff = await token('staff')
    const res = await app.handle(jsonReq('/api/backup', 'GET', undefined, staff))
    expect(res.status).toBe(403)
  })

  test('admin 下载返回 sqlite 文件与下载头', async () => {
    mkdirSync(TMP, { recursive: true })
    const dbPath = join(TMP, 'store.db')
    // 用真实文件库替换内存库，备份需要读磁盘文件
    const { createDb, setDb } = await import('@/db')
    const fileDb = createDb(dbPath)
    const { hashPassword } = await import('@/db/seed')
    fileDb.run(
      `INSERT INTO admins (username, password_hash, display_name, role) VALUES ('boss', ?, '店长', 'admin')`,
      [await hashPassword('pw123456')]
    )
    setDb(fileDb)

    process.env.DB_PATH = dbPath
    const { Elysia } = await import('elysia')
    const app = mount(new Elysia())

    const login = await app.handle(
      jsonReq('/api/auth/login', 'POST', { username: 'boss', password: 'pw123456' })
    )
    const t = ((await login.json()) as any).data.token

    const res = await app.handle(jsonReq('/api/backup', 'GET', undefined, t))
    expect(res.status).toBe(200)
    expect(res.headers.get('content-disposition')).toContain('attachment')
    expect(res.headers.get('content-disposition')).toMatch(/massage-pos-backup-\d{8}-\d{4}\.db/)

    const buf = await res.arrayBuffer()
    // SQLite 文件头固定为 "SQLite format 3\0"
    expect(new TextDecoder().decode(buf.slice(0, 15))).toBe('SQLite format 3')

    fileDb.close()
    delete process.env.DB_PATH
  })
})

describe('POST /api/restore', () => {
  test('staff 恢复返回 403', async () => {
    const { app, token } = await makeApp(mount)
    const staff = await token('staff')
    const form = new FormData()
    form.append('file', new Blob([new Uint8Array([1, 2, 3])]), 'x.db')
    const res = await app.handle(
      new Request('http://localhost/api/restore', {
        method: 'POST',
        headers: { authorization: `Bearer ${staff}` },
        body: form,
      })
    )
    expect(res.status).toBe(403)
  })

  test('非 SQLite 文件被拒（校验文件头）', async () => {
    const { app, token } = await makeApp(mount)
    const t = await token('admin')
    const form = new FormData()
    form.append('file', new Blob([new TextEncoder().encode('not a database at all')]), 'fake.db')
    const res = await app.handle(
      new Request('http://localhost/api/restore', {
        method: 'POST',
        headers: { authorization: `Bearer ${t}` },
        body: form,
      })
    )
    expect(res.status).toBe(400)
    const body = (await res.json()) as any
    expect(body.error.code).toBe('RESTORE_FAILED')
    expect(body.error.message).toContain('不是有效的数据库文件')
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `bun test tests/routes/backup.route.test.ts`
Expected: FAIL — 模块不存在

- [ ] **Step 3: 实现 backup.route.ts**

```ts
// src/routes/backup.route.ts
import { Elysia, t } from 'elysia'
import { copyFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { adminOnly, ok } from '@/routes/common'
import { BizError } from '@/lib/errors'

/** SQLite 文件头，用于校验上传的确实是数据库文件。 */
const SQLITE_MAGIC = 'SQLite format 3'

export const dbFilePath = (): string => process.env.DB_PATH ?? join(process.cwd(), 'data', 'store.db')

const stamp = (): string => {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`
}

export const backupRoute = new Elysia()
  .use(adminOnly)
  .get('/api/backup', async ({ set }) => {
    const path = dbFilePath()
    if (!existsSync(path)) throw new BizError('BACKUP_FAILED', '数据库文件不存在，无法备份')

    // WAL 模式下部分数据可能还在 -wal 文件里，先 checkpoint 落盘再拷贝
    const { getDb } = await import('@/db')
    try {
      getDb().run('PRAGMA wal_checkpoint(TRUNCATE)')
    } catch {
      // 内存库或 checkpoint 失败不阻断备份
    }

    const file = Bun.file(path)
    set.headers['content-type'] = 'application/octet-stream'
    set.headers['content-disposition'] = `attachment; filename="massage-pos-backup-${stamp()}.db"`
    return file
  })
  .post(
    '/api/restore',
    async ({ body }) => {
      const upload = body.file
      if (!upload) throw new BizError('RESTORE_FAILED', '请选择要恢复的备份文件')

      const bytes = new Uint8Array(await upload.arrayBuffer())
      const head = new TextDecoder().decode(bytes.slice(0, SQLITE_MAGIC.length))
      if (head !== SQLITE_MAGIC) {
        throw new BizError('RESTORE_FAILED', '所选文件不是有效的数据库文件')
      }

      const target = dbFilePath()
      if (existsSync(target)) {
        // 覆盖前自动备份当前库，误操作可回退
        const safety = join(dirname(target), `store.backup.${stamp()}.db`)
        copyFileSync(target, safety)
      }

      await Bun.write(target, bytes)

      return ok({
        restored: true,
        message: '恢复成功，请重启程序使新数据生效',
      })
    },
    { body: t.Object({ file: t.File() }) }
  )
```

恢复后不热重载数据库连接——旧连接仍指向被覆盖的文件，行为不可预期。提示用户重启是最稳的做法。

- [ ] **Step 4: 运行测试确认通过**

Run: `bun test tests/routes/backup.route.test.ts`
Expected: PASS，4 个用例全过

- [ ] **Step 5: 提交**

```bash
git add src/routes/backup.route.ts tests/routes/backup.route.test.ts
git commit -m "feat: 数据备份与恢复接口"
```

---

### Task 24: server.ts — 入口

**Files:**
- Create: `src/server.ts`

- [ ] **Step 1: 实现 server.ts**

```ts
// src/server.ts
import { Elysia } from 'elysia'
import { staticPlugin } from '@elysiajs/static'
import { existsSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { createDb, setDb } from '@/db'
import { seedIfEmpty, DEFAULT_ADMIN } from '@/db/seed'
import { authRoute } from '@/routes/auth.route'
import { memberRoute } from '@/routes/member.route'
import { serviceRoute } from '@/routes/service.route'
import { rechargeRoute } from '@/routes/recharge.route'
import { orderRoute } from '@/routes/order.route'
import { statsRoute } from '@/routes/stats.route'
import { settingsRoute } from '@/routes/settings.route'
import { backupRoute, dbFilePath } from '@/routes/backup.route'

const PORT = Number(process.env.PORT ?? 3000)
// 只绑本机：绑 0.0.0.0 会让同一 WiFi 下任何设备都能打开登录页，
// 而门店 WiFi 密码通常是共享的。需要局域网访问时再单独评估。
const HOSTNAME = process.env.HOST ?? '127.0.0.1'

const dbPath = dbFilePath()
mkdirSync(dirname(dbPath), { recursive: true })

const db = createDb(dbPath)
setDb(db)
const isFirstRun = db.query<{ c: number }, []>(`SELECT COUNT(*) c FROM admins`).get()!.c === 0
await seedIfEmpty(db)

const clientDist = join(import.meta.dir, 'client', 'dist')

const app = new Elysia()
  .use(authRoute)
  .use(memberRoute)
  .use(serviceRoute)
  .use(rechargeRoute)
  .use(orderRoute)
  .use(statsRoute)
  .use(settingsRoute)
  .use(backupRoute)

// 从磁盘托管前端产物。这条路径用于未编译运行（bun run src/server.ts），
// 编译成单文件后磁盘上没有这个目录，Task 33 会加上资源内联的分支。
if (existsSync(clientDist)) {
  app.use(staticPlugin({ assets: clientDist, prefix: '/', indexHTML: true }))
  // SPA 回落：非 /api 的未匹配路径交给前端路由
  app.get('/*', ({ path, set }) => {
    if (path.startsWith('/api')) {
      set.status = 404
      return { success: false, error: { code: 'NOT_FOUND', message: '接口不存在' } }
    }
    return Bun.file(join(clientDist, 'index.html'))
  })
}

app.listen({ port: PORT, hostname: HOSTNAME })

console.log('')
console.log('  按摩店会员收银系统已启动')
console.log(`  访问地址：http://localhost:${PORT}`)
console.log(`  数据文件：${dbPath}`)
if (isFirstRun) {
  console.log('')
  console.log(`  首次运行，默认账号：${DEFAULT_ADMIN.username} / ${DEFAULT_ADMIN.password}`)
  console.log('  登录后会要求立即修改密码')
}
console.log('')
console.log('  关闭此窗口即停止服务，数据已保存在本地')
console.log('')
```

- [ ] **Step 2: 启动验证**

Run: `bun run src/server.ts`
Expected: 控制台打印启动信息与首次运行提示；`data/store.db` 被创建

- [ ] **Step 3: 手工验证登录接口**

Run（另开终端）:
```bash
curl -s -X POST http://localhost:3000/api/auth/login \
  -H 'content-type: application/json' \
  -d '{"username":"admin","password":"admin123"}'
```
Expected: 返回 `{"success":true,"data":{"token":"...","user":{...,"mustChangePassword":true}}}`

- [ ] **Step 4: 停止服务并清理测试库**

Run: `rm -rf data/`

- [ ] **Step 5: 提交**

```bash
git add src/server.ts
git commit -m "feat: 服务入口与静态资源托管"
```

---

## Stage 10：前端

前端不写自动化测试，每个 Task 结束后手工过一遍对应流程。

### Task 25: 前端脚手架与 API 客户端

**Files:**
- Create: `vite.config.ts`, `index.html`, `src/client/main.tsx`, `src/client/index.css`, `src/client/api/client.ts`, `src/client/store/auth.ts`

- [ ] **Step 1: 创建 vite.config.ts 与 index.html**

```ts
// vite.config.ts
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { resolve } from 'node:path'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': resolve(__dirname, 'src') } },
  root: __dirname,
  build: { outDir: 'src/client/dist', emptyOutDir: true },
  server: {
    port: 5173,
    proxy: { '/api': 'http://127.0.0.1:3000' },
  },
})
```

```html
<!-- index.html -->
<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>按摩店会员收银系统</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/client/main.tsx"></script>
  </body>
</html>
```

- [ ] **Step 2: 创建 index.css**

```css
/* src/client/index.css */
@import 'tailwindcss';

@layer base {
  html {
    font-family: system-ui, -apple-system, 'Microsoft YaHei', sans-serif;
  }
  body {
    @apply bg-slate-50 text-slate-900;
  }
  /* 收银台需要频繁点击，按钮统一给足点击区域 */
  button {
    @apply cursor-pointer;
  }
}
```

- [ ] **Step 3: 实现 API 客户端**

```ts
// src/client/api/client.ts
import type { ApiResp } from '@/shared/types'
import { useAuthStore } from '@/client/store/auth'

export class ApiError extends Error {
  constructor(readonly code: string, message: string) {
    super(message)
    this.name = 'ApiError'
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = useAuthStore.getState().token
  const res = await fetch(path, {
    ...init,
    headers: {
      ...(init.body instanceof FormData ? {} : { 'content-type': 'application/json' }),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...init.headers,
    },
  })

  if (res.status === 401) {
    useAuthStore.getState().logout()
    throw new ApiError('UNAUTHORIZED', '登录已过期，请重新登录')
  }

  const body = (await res.json()) as ApiResp<T>
  if (!body.success) throw new ApiError(body.error.code, body.error.message)
  return body.data
}

const qs = (params: Record<string, unknown>): string => {
  const sp = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') sp.set(k, String(v))
  }
  const s = sp.toString()
  return s ? `?${s}` : ''
}

export const api = {
  get: <T>(path: string, params?: Record<string, unknown>) =>
    request<T>(`${path}${params ? qs(params) : ''}`),
  post: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) }),
  put: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: 'PUT', body: body === undefined ? undefined : JSON.stringify(body) }),
  del: <T>(path: string) => request<T>(path, { method: 'DELETE' }),
  postForm: <T>(path: string, form: FormData) => request<T>(path, { method: 'POST', body: form }),
}
```

- [ ] **Step 4: 实现 auth store**

```ts
// src/client/store/auth.ts
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { CurrentUser } from '@/shared/types'

interface AuthState {
  token: string | null
  user: CurrentUser | null
  login: (token: string, user: CurrentUser) => void
  logout: () => void
  setUser: (user: CurrentUser) => void
  isAdmin: () => boolean
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      token: null,
      user: null,
      login: (token, user) => set({ token, user }),
      logout: () => set({ token: null, user: null }),
      setUser: user => set({ user }),
      isAdmin: () => get().user?.role === 'admin',
    }),
    { name: 'massage-pos-auth' }
  )
)
```

- [ ] **Step 5: 实现 main.tsx**

```tsx
// src/client/main.tsx
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter } from 'react-router-dom'
import { App } from '@/client/App'
import '@/client/index.css'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, refetchOnWindowFocus: false, staleTime: 10_000 },
  },
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>
)
```

- [ ] **Step 6: 提交**

```bash
git add vite.config.ts index.html src/client/main.tsx src/client/index.css src/client/api/client.ts src/client/store/auth.ts
git commit -m "feat: 前端脚手架与 API 客户端"
```

---

### Task 26: 公共组件与布局

**Files:**
- Create: `src/client/components/{Button,Input,MoneyInput,Modal,ConfirmDialog,Toast,Money,Empty}.tsx`, `src/client/components/Layout.tsx`, `src/client/App.tsx`

- [ ] **Step 1: 实现基础组件**

```tsx
// src/client/components/Button.tsx
import type { ButtonHTMLAttributes, ReactNode } from 'react'

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost'
type Size = 'sm' | 'md' | 'lg'

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-teal-600 text-white hover:bg-teal-700 disabled:bg-teal-300',
  secondary: 'bg-white text-slate-700 border border-slate-300 hover:bg-slate-50 disabled:text-slate-400',
  danger: 'bg-rose-600 text-white hover:bg-rose-700 disabled:bg-rose-300',
  ghost: 'text-slate-600 hover:bg-slate-100',
}

const SIZES: Record<Size, string> = {
  sm: 'px-3 py-1.5 text-sm',
  md: 'px-4 py-2',
  lg: 'px-6 py-3 text-lg',
}

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  size?: Size
  children: ReactNode
}

export function Button({ variant = 'primary', size = 'md', className = '', ...rest }: Props) {
  return (
    <button
      className={`rounded-lg font-medium transition-colors disabled:cursor-not-allowed ${VARIANTS[variant]} ${SIZES[size]} ${className}`}
      {...rest}
    />
  )
}
```

```tsx
// src/client/components/Money.tsx
/** 金额展示。统一两位小数，负数标红。 */
export function Money({ value, className = '' }: { value: number; className?: string }) {
  const negative = value < 0
  return (
    <span className={`${negative ? 'text-rose-600' : ''} ${className}`}>
      ¥{value.toFixed(2)}
    </span>
  )
}
```

```tsx
// src/client/components/Input.tsx
import type { InputHTMLAttributes } from 'react'

interface Props extends InputHTMLAttributes<HTMLInputElement> {
  label?: string
  error?: string
}

export function Input({ label, error, className = '', ...rest }: Props) {
  return (
    <label className="block">
      {label && <span className="mb-1 block text-sm text-slate-600">{label}</span>}
      <input
        className={`w-full rounded-lg border px-3 py-2 outline-none focus:ring-2 focus:ring-teal-500 ${
          error ? 'border-rose-400' : 'border-slate-300'
        } ${className}`}
        {...rest}
      />
      {error && <span className="mt-1 block text-sm text-rose-600">{error}</span>}
    </label>
  )
}
```

```tsx
// src/client/components/MoneyInput.tsx
import { Input } from '@/client/components/Input'

/**
 * 金额输入。对外始终是「元」的 number，限制两位小数。
 * 空值回调 0，避免受控组件在清空时变成 NaN。
 */
export function MoneyInput({
  label,
  value,
  onChange,
  max,
  error,
  autoFocus,
}: {
  label?: string
  value: number
  onChange: (v: number) => void
  max?: number
  error?: string
  autoFocus?: boolean
}) {
  return (
    <Input
      label={label}
      type="number"
      step="0.01"
      min={0}
      max={max}
      value={Number.isFinite(value) ? value : 0}
      error={error}
      autoFocus={autoFocus}
      onChange={e => {
        const n = Number.parseFloat(e.target.value)
        onChange(Number.isFinite(n) ? Math.round(n * 100) / 100 : 0)
      }}
    />
  )
}
```

- [ ] **Step 2: 实现 Modal / ConfirmDialog / Toast / Empty**

```tsx
// src/client/components/Modal.tsx
import type { ReactNode } from 'react'

export function Modal({
  open,
  title,
  onClose,
  children,
  footer,
}: {
  open: boolean
  title: string
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
}) {
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-lg rounded-xl bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
          <h3 className="text-lg font-medium">{title}</h3>
          <button className="text-slate-400 hover:text-slate-600" onClick={onClose} aria-label="关闭">
            ✕
          </button>
        </div>
        <div className="px-5 py-4">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-slate-200 px-5 py-3">{footer}</div>}
      </div>
    </div>
  )
}
```

```tsx
// src/client/components/ConfirmDialog.tsx
import { Modal } from '@/client/components/Modal'
import { Button } from '@/client/components/Button'

export function ConfirmDialog({
  open,
  title,
  message,
  confirmText = '确认',
  danger,
  onConfirm,
  onCancel,
  loading,
}: {
  open: boolean
  title: string
  message: string
  confirmText?: string
  danger?: boolean
  onConfirm: () => void
  onCancel: () => void
  loading?: boolean
}) {
  return (
    <Modal
      open={open}
      title={title}
      onClose={onCancel}
      footer={
        <>
          <Button variant="secondary" onClick={onCancel} disabled={loading}>
            取消
          </Button>
          <Button variant={danger ? 'danger' : 'primary'} onClick={onConfirm} disabled={loading}>
            {loading ? '处理中…' : confirmText}
          </Button>
        </>
      }
    >
      <p className="whitespace-pre-line text-slate-700">{message}</p>
    </Modal>
  )
}
```

```tsx
// src/client/components/Toast.tsx
import { create } from 'zustand'

interface ToastState {
  message: string | null
  tone: 'ok' | 'error'
  show: (message: string, tone?: 'ok' | 'error') => void
  hide: () => void
}

export const useToast = create<ToastState>(set => ({
  message: null,
  tone: 'ok',
  show: (message, tone = 'ok') => {
    set({ message, tone })
    setTimeout(() => set({ message: null }), 3000)
  },
  hide: () => set({ message: null }),
}))

export function ToastHost() {
  const { message, tone, hide } = useToast()
  if (!message) return null
  return (
    <div
      className={`fixed left-1/2 top-6 z-[60] -translate-x-1/2 rounded-lg px-5 py-3 text-white shadow-lg ${
        tone === 'ok' ? 'bg-teal-600' : 'bg-rose-600'
      }`}
      onClick={hide}
      role="status"
    >
      {message}
    </div>
  )
}
```

```tsx
// src/client/components/Empty.tsx
export function Empty({ text = '暂无数据' }: { text?: string }) {
  return <div className="py-12 text-center text-slate-400">{text}</div>
}
```

- [ ] **Step 3: 实现 Layout 与 App**

```tsx
// src/client/components/Layout.tsx
import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { useAuthStore } from '@/client/store/auth'
import { ToastHost } from '@/client/components/Toast'

const NAV = [
  { to: '/checkout', label: '收银台' },
  { to: '/recharge', label: '充值' },
  { to: '/members', label: '会员' },
  { to: '/records/orders', label: '消费记录' },
  { to: '/records/recharges', label: '充值记录' },
  { to: '/services', label: '项目管理', adminOnly: true },
  { to: '/stats', label: '统计' },
  { to: '/settings', label: '设置', adminOnly: true },
]

export function Layout() {
  const { user, logout, isAdmin } = useAuthStore()
  const navigate = useNavigate()

  return (
    <div className="flex min-h-screen">
      <aside className="flex w-48 shrink-0 flex-col bg-slate-800 text-slate-200">
        <div className="px-5 py-4 text-lg font-medium text-white">按摩店收银</div>
        <NavLink to="/" end className="px-5 py-2.5 text-sm hover:bg-slate-700">
          今日概览
        </NavLink>
        {NAV.filter(n => !n.adminOnly || isAdmin()).map(n => (
          <NavLink
            key={n.to}
            to={n.to}
            className={({ isActive }) =>
              `px-5 py-2.5 text-sm hover:bg-slate-700 ${isActive ? 'bg-teal-600 text-white' : ''}`
            }
          >
            {n.label}
          </NavLink>
        ))}
        <div className="mt-auto border-t border-slate-700 px-5 py-4 text-sm">
          <div>{user?.displayName}</div>
          <div className="text-xs text-slate-400">{isAdmin() ? '店长' : '前台'}</div>
          <button
            className="mt-2 text-xs text-slate-400 hover:text-white"
            onClick={() => {
              logout()
              navigate('/login')
            }}
          >
            退出登录
          </button>
        </div>
      </aside>
      <main className="flex-1 overflow-auto p-6">
        <Outlet />
      </main>
      <ToastHost />
    </div>
  )
}
```

```tsx
// src/client/App.tsx
import { Navigate, Route, Routes } from 'react-router-dom'
import { useAuthStore } from '@/client/store/auth'
import { Layout } from '@/client/components/Layout'
import { Login } from '@/client/pages/Login'
import { Dashboard } from '@/client/pages/Dashboard'
import { Checkout } from '@/client/pages/Checkout'
import { Recharge } from '@/client/pages/Recharge'
import { MemberList } from '@/client/pages/members/List'
import { MemberDetail } from '@/client/pages/members/Detail'
import { OrderRecords } from '@/client/pages/records/Orders'
import { RechargeRecords } from '@/client/pages/records/Recharges'
import { Services } from '@/client/pages/Services'
import { Stats } from '@/client/pages/Stats'
import { Settings } from '@/client/pages/Settings'

/**
 * 未登录跳登录页；首次登录未改密码时只放行设置页。
 * 用 useLocation 判断当前路径，避免「强制跳设置页」与「设置页也被拦截」形成死循环。
 */
function RequireAuth() {
  const token = useAuthStore(s => s.token)
  const user = useAuthStore(s => s.user)
  const { pathname } = useLocation()

  if (!token) return <Navigate to="/login" replace />
  if (user?.mustChangePassword && pathname !== '/settings') {
    return <Navigate to="/settings?forceChangePassword=1" replace />
  }
  return <Layout />
}

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route element={<RequireAuth />}>
        <Route path="/" element={<Dashboard />} />
        <Route path="/checkout" element={<Checkout />} />
        <Route path="/recharge" element={<Recharge />} />
        <Route path="/members" element={<MemberList />} />
        <Route path="/members/:id" element={<MemberDetail />} />
        <Route path="/records/orders" element={<OrderRecords />} />
        <Route path="/records/recharges" element={<RechargeRecords />} />
        <Route path="/services" element={<Services />} />
        <Route path="/stats" element={<Stats />} />
        <Route path="/settings" element={<Settings />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
```

`import` 行相应改为：

```tsx
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
```

- [ ] **Step 4: 提交**

```bash
git add src/client/components/ src/client/App.tsx
git commit -m "feat: 前端公共组件与布局"
```

---

### Task 27: API hooks 与登录页

**Files:**
- Create: `src/client/api/hooks.ts`, `src/client/pages/Login.tsx`

- [ ] **Step 1: 实现 hooks（第一段：查询）**

```ts
// src/client/api/hooks.ts
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/client/api/client'
import type {
  LoginResp, MemberDto, MemberDetailDto, Paged, ServiceDto, RechargePlanDto,
  RechargeDto, OrderDto, BalanceLogDto, TodayStatsDto, ServiceRankDto, SettingsDto,
  CreateRechargeReq, CreateRechargeResp, CreateOrderReq, CreateOrderResp, SaveMemberReq,
} from '@/shared/types'

export const qk = {
  me: ['me'] as const,
  members: (p: Record<string, unknown>) => ['members', p] as const,
  member: (id: number) => ['member', id] as const,
  memberLogs: (id: number, p: Record<string, unknown>) => ['memberLogs', id, p] as const,
  services: (includeDisabled: boolean) => ['services', includeDisabled] as const,
  plans: ['rechargePlans'] as const,
  orders: (p: Record<string, unknown>) => ['orders', p] as const,
  recharges: (p: Record<string, unknown>) => ['recharges', p] as const,
  statsToday: ['stats', 'today'] as const,
  statsServices: (p: Record<string, unknown>) => ['stats', 'services', p] as const,
  settings: ['settings'] as const,
}

/** enabled=false 时不发请求，用于搜索框未输入时避免无意义查询。 */
export const useMembers = (params: Record<string, unknown>, enabled = true) =>
  useQuery({
    queryKey: qk.members(params),
    queryFn: () => api.get<Paged<MemberDto>>('/api/members', params),
    enabled,
  })

export const useMember = (id: number) =>
  useQuery({
    queryKey: qk.member(id),
    queryFn: () => api.get<MemberDetailDto>(`/api/members/${id}`),
    enabled: id > 0,
  })

export const useMemberLogs = (id: number, params: Record<string, unknown>) =>
  useQuery({
    queryKey: qk.memberLogs(id, params),
    queryFn: () => api.get<Paged<BalanceLogDto>>(`/api/members/${id}/logs`, params),
    enabled: id > 0,
  })

export const useServices = (includeDisabled = false) =>
  useQuery({
    queryKey: qk.services(includeDisabled),
    queryFn: () =>
      api.get<ServiceDto[]>('/api/services', includeDisabled ? { includeDisabled: 'true' } : {}),
  })

export const useRechargePlans = () =>
  useQuery({ queryKey: qk.plans, queryFn: () => api.get<RechargePlanDto[]>('/api/recharge-plans') })

export const useOrders = (params: Record<string, unknown>) =>
  useQuery({ queryKey: qk.orders(params), queryFn: () => api.get<Paged<OrderDto>>('/api/orders', params) })

export const useRecharges = (params: Record<string, unknown>) =>
  useQuery({
    queryKey: qk.recharges(params),
    queryFn: () => api.get<Paged<RechargeDto>>('/api/recharges', params),
  })

export const useTodayStats = () =>
  useQuery({ queryKey: qk.statsToday, queryFn: () => api.get<TodayStatsDto>('/api/stats/today') })

export const useServiceRanking = (params: Record<string, unknown>) =>
  useQuery({
    queryKey: qk.statsServices(params),
    queryFn: () => api.get<ServiceRankDto[]>('/api/stats/services', params),
  })

export const useSettings = () =>
  useQuery({ queryKey: qk.settings, queryFn: () => api.get<SettingsDto>('/api/settings') })
```

- [ ] **Step 2: 实现 hooks（第二段：变更）**

```ts
/** 资金相关操作成功后要刷新的 key。会员余额、统计、记录都可能变。 */
function invalidateMoney(qc: ReturnType<typeof useQueryClient>, memberId?: number) {
  qc.invalidateQueries({ queryKey: ['members'] })
  qc.invalidateQueries({ queryKey: ['orders'] })
  qc.invalidateQueries({ queryKey: ['recharges'] })
  qc.invalidateQueries({ queryKey: ['stats'] })
  if (memberId) {
    qc.invalidateQueries({ queryKey: qk.member(memberId) })
    qc.invalidateQueries({ queryKey: ['memberLogs', memberId] })
  }
}

export const useLogin = () =>
  useMutation({
    mutationFn: (body: { username: string; password: string }) =>
      api.post<LoginResp>('/api/auth/login', body),
  })

export const useChangePassword = () =>
  useMutation({
    mutationFn: (body: { oldPassword: string; newPassword: string }) =>
      api.post<{ changed: boolean }>('/api/auth/password', body),
  })

export const useSaveMember = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...body }: SaveMemberReq & { id?: number }) =>
      id ? api.put<MemberDto>(`/api/members/${id}`, body) : api.post<MemberDto>('/api/members', body),
    onSuccess: m => {
      qc.invalidateQueries({ queryKey: ['members'] })
      qc.invalidateQueries({ queryKey: qk.member(m.id) })
    },
  })
}

export const useDeleteMember = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => api.del<{ hadBalance: number }>(`/api/members/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['members'] }),
  })
}

export const useCreateRecharge = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: CreateRechargeReq) =>
      api.post<CreateRechargeResp & { id: number }>('/api/recharges', body),
    onSuccess: (_d, vars) => invalidateMoney(qc, vars.memberId),
  })
}

export const useCreateOrder = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: CreateOrderReq) =>
      api.post<CreateOrderResp & { id: number }>('/api/orders', body),
    onSuccess: (_d, vars) => invalidateMoney(qc, vars.memberId),
  })
}

export const useCancelOrder = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => api.post<{ cancelled: boolean }>(`/api/orders/${id}/cancel`),
    onSuccess: () => invalidateMoney(qc),
  })
}

export const useCancelRecharge = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => api.post<{ cancelled: boolean }>(`/api/recharges/${id}/cancel`),
    onSuccess: () => invalidateMoney(qc),
  })
}

export const useSaveService = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...body }: { id?: number; name: string; price: number; durationMinutes?: number | null; sortOrder?: number; isEnabled?: boolean }) =>
      id ? api.put<ServiceDto>(`/api/services/${id}`, body) : api.post<ServiceDto>('/api/services', body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['services'] }),
  })
}

export const useDeleteService = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => api.del<{ deleted: boolean }>(`/api/services/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['services'] }),
  })
}

export const useSavePlans = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (plans: Array<{ pay: number; gift: number }>) =>
      api.put<RechargePlanDto[]>('/api/recharge-plans', { plans }),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.plans }),
  })
}

export const useSaveSettings = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: SettingsDto) => api.put<SettingsDto>('/api/settings', body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qk.settings })
      qc.invalidateQueries({ queryKey: ['members'] })
    },
  })
}
```

- [ ] **Step 3: 实现登录页**

```tsx
// src/client/pages/Login.tsx
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useLogin } from '@/client/api/hooks'
import { useAuthStore } from '@/client/store/auth'
import { Button } from '@/client/components/Button'
import { Input } from '@/client/components/Input'
import { ApiError } from '@/client/api/client'

export function Login() {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const login = useLogin()
  const setAuth = useAuthStore(s => s.login)
  const navigate = useNavigate()

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    try {
      const data = await login.mutateAsync({ username, password })
      setAuth(data.token, data.user)
      navigate(data.user.mustChangePassword ? '/settings?forceChangePassword=1' : '/', { replace: true })
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '登录失败，请重试')
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-100">
      <form onSubmit={submit} className="w-full max-w-sm rounded-xl bg-white p-8 shadow-lg">
        <h1 className="mb-6 text-center text-xl font-medium">按摩店会员收银系统</h1>
        <div className="space-y-4">
          <Input
            label="账号"
            value={username}
            autoFocus
            autoComplete="username"
            onChange={e => setUsername(e.target.value)}
          />
          <Input
            label="密码"
            type="password"
            value={password}
            autoComplete="current-password"
            onChange={e => setPassword(e.target.value)}
          />
        </div>
        {error && <p className="mt-3 text-sm text-rose-600">{error}</p>}
        <Button
          type="submit"
          size="lg"
          className="mt-6 w-full"
          disabled={login.isPending || !username || !password}
        >
          {login.isPending ? '登录中…' : '登录'}
        </Button>
      </form>
    </div>
  )
}
```

- [ ] **Step 4: 提交**

```bash
git add src/client/api/hooks.ts src/client/pages/Login.tsx
git commit -m "feat: API hooks 与登录页"
```

---

### Task 28: 会员搜索组件与收银台

收银台是最高频页面，单独一个 Task。

**Files:**
- Create: `src/client/components/MemberSearchInput.tsx`, `src/client/components/ServiceGrid.tsx`, `src/client/pages/Checkout.tsx`

- [ ] **Step 1: 实现会员搜索组件**

```tsx
// src/client/components/MemberSearchInput.tsx
import { useEffect, useState } from 'react'
import { useMembers } from '@/client/api/hooks'
import { Input } from '@/client/components/Input'
import { Money } from '@/client/components/Money'
import type { MemberDto } from '@/shared/types'

/**
 * 会员搜索选择器。输入防抖 300ms，回车选中唯一结果，方便前台全键盘操作。
 */
export function MemberSearchInput({
  onSelect,
  autoFocus,
}: {
  onSelect: (m: MemberDto) => void
  autoFocus?: boolean
}) {
  const [input, setInput] = useState('')
  const [q, setQ] = useState('')

  useEffect(() => {
    const timer = setTimeout(() => setQ(input.trim()), 300)
    return () => clearTimeout(timer)
  }, [input])

  // q 为空时不发请求（pageSize 必须 ≥ 1，传 0 会被后端 422 拒掉）
  const { data, isFetching } = useMembers({ q, pageSize: 8 }, q.length > 0)
  const items = q ? (data?.items ?? []) : []

  return (
    <div>
      <Input
        label="搜索会员"
        placeholder="姓名 / 手机号 / 卡号"
        value={input}
        autoFocus={autoFocus}
        onChange={e => setInput(e.target.value)}
        onKeyDown={e => {
          // 唯一结果时回车直接选中
          if (e.key === 'Enter' && items.length === 1) {
            onSelect(items[0]!)
            setInput('')
          }
        }}
      />
      {q && (
        <div className="mt-2 max-h-72 overflow-auto rounded-lg border border-slate-200 bg-white">
          {isFetching && items.length === 0 && (
            <div className="px-3 py-3 text-sm text-slate-400">搜索中…</div>
          )}
          {!isFetching && items.length === 0 && (
            <div className="px-3 py-3 text-sm text-slate-400">没找到会员</div>
          )}
          {items.map(m => (
            <button
              key={m.id}
              type="button"
              className="flex w-full items-center justify-between px-3 py-2.5 text-left hover:bg-slate-50"
              onClick={() => {
                onSelect(m)
                setInput('')
              }}
            >
              <span>
                <span className="font-medium">{m.name}</span>
                <span className="ml-2 text-sm text-slate-500">{m.phone}</span>
              </span>
              <Money value={m.balance} className={m.lowBalance ? 'text-amber-600' : 'text-teal-700'} />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
```

- [ ] **Step 2: 实现项目网格**

```tsx
// src/client/components/ServiceGrid.tsx
import type { ServiceDto } from '@/shared/types'

/** 项目大按钮网格。收银时高频点击，按钮做大。 */
export function ServiceGrid({
  services,
  onPick,
}: {
  services: ServiceDto[]
  onPick: (s: ServiceDto) => void
}) {
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
      {services.map(s => (
        <button
          key={s.id}
          type="button"
          onClick={() => onPick(s)}
          className="rounded-xl border border-slate-200 bg-white px-4 py-4 text-left transition-colors hover:border-teal-400 hover:bg-teal-50"
        >
          <div className="font-medium">{s.name}</div>
          <div className="mt-1 text-lg text-teal-700">¥{s.price.toFixed(2)}</div>
          {s.durationMinutes && <div className="text-xs text-slate-400">{s.durationMinutes} 分钟</div>}
        </button>
      ))}
    </div>
  )
}
```

- [ ] **Step 3: 实现收银台（第一段：状态与计算）**

```tsx
// src/client/pages/Checkout.tsx
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useCreateOrder, useServices } from '@/client/api/hooks'
import { MemberSearchInput } from '@/client/components/MemberSearchInput'
import { ServiceGrid } from '@/client/components/ServiceGrid'
import { Button } from '@/client/components/Button'
import { Input } from '@/client/components/Input'
import { MoneyInput } from '@/client/components/MoneyInput'
import { Money } from '@/client/components/Money'
import { useToast } from '@/client/components/Toast'
import { ApiError } from '@/client/api/client'
import type { MemberDto, OrderPayMethod, ServiceDto } from '@/shared/types'

interface CartLine {
  service: ServiceDto
  quantity: number
}

const CASH_METHODS: OrderPayMethod[] = ['现金', '微信', '支付宝', '银行卡', '其他']

export function Checkout() {
  const [member, setMember] = useState<MemberDto | null>(null)
  const [cart, setCart] = useState<CartLine[]>([])
  const [payMethod, setPayMethod] = useState<OrderPayMethod>('余额')
  const [payAmount, setPayAmount] = useState<number | null>(null)
  const [remark, setRemark] = useState('')
  const [result, setResult] = useState<{ orderNo: string; pay: number; balanceAfter: number | null } | null>(null)

  const { data: services = [] } = useServices()
  const createOrder = useCreateOrder()
  const toast = useToast()
  const navigate = useNavigate()

  const total = useMemo(
    () => cart.reduce((s, l) => s + l.service.price * l.quantity, 0),
    [cart]
  )
  const actualPay = payAmount ?? total
  const discount = Math.max(0, total - actualPay)
  const balanceNotEnough = payMethod === '余额' && member !== null && member.balance < actualPay

  const addToCart = (s: ServiceDto) =>
    setCart(prev => {
      const hit = prev.find(l => l.service.id === s.id)
      return hit
        ? prev.map(l => (l.service.id === s.id ? { ...l, quantity: l.quantity + 1 } : l))
        : [...prev, { service: s, quantity: 1 }]
    })

  const setQuantity = (id: number, q: number) =>
    setCart(prev => (q <= 0 ? prev.filter(l => l.service.id !== id) : prev.map(l => (l.service.id === id ? { ...l, quantity: q } : l))))

  const reset = () => {
    setMember(null)
    setCart([])
    setPayMethod('余额')
    setPayAmount(null)
    setRemark('')
  }

  const pickMember = (m: MemberDto) => {
    setMember(m)
    setPayMethod('余额')
  }

  const clearMember = () => {
    setMember(null)
    setPayMethod('现金')
  }
```

- [ ] **Step 4: 实现收银台（第二段：提交与渲染）**

```tsx
  const submit = async () => {
    if (!cart.length) return
    try {
      const res = await createOrder.mutateAsync({
        memberId: member?.id,
        items: cart.map(l => ({ serviceId: l.service.id, quantity: l.quantity })),
        payMethod,
        payAmount: payAmount ?? undefined,
        remark: remark || undefined,
      })
      setResult({ orderNo: res.orderNo, pay: res.pay, balanceAfter: res.balanceAfter })
      reset()
      // 结果条展示 3 秒后自动清空，进入下一单
      setTimeout(() => setResult(null), 3000)
    } catch (err) {
      toast.show(err instanceof ApiError ? err.message : '收银失败，请重试', 'error')
    }
  }

  const methods: OrderPayMethod[] = member ? ['余额', ...CASH_METHODS] : CASH_METHODS

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-medium">收银台</h1>

      {result && (
        <div className="flex items-center gap-4 rounded-lg bg-teal-50 px-4 py-3 text-teal-800">
          <span>收银成功</span>
          <span className="text-sm">单号 {result.orderNo}</span>
          <span>
            实收 <Money value={result.pay} />
          </span>
          {result.balanceAfter !== null && (
            <span>
              卡内余额 <Money value={result.balanceAfter} />
            </span>
          )}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[20rem_1fr]">
        <div className="space-y-3 rounded-xl bg-white p-4 shadow-sm">
          {member ? (
            <div className="rounded-lg border border-teal-200 bg-teal-50 p-3">
              <div className="flex items-start justify-between">
                <div>
                  <div className="font-medium">{member.name}</div>
                  <div className="text-sm text-slate-500">{member.phone}</div>
                  <div className="mt-1 text-sm">
                    余额 <Money value={member.balance} className="font-medium" />
                  </div>
                </div>
                <Button variant="ghost" size="sm" onClick={clearMember}>
                  换人
                </Button>
              </div>
              {balanceNotEnough && (
                <div className="mt-2 rounded bg-amber-100 px-2 py-1.5 text-sm text-amber-800">
                  余额 ¥{member.balance.toFixed(2)}，不足 ¥{actualPay.toFixed(2)}
                  <button
                    className="ml-2 underline"
                    onClick={() => navigate(`/recharge?memberId=${member.id}`)}
                  >
                    去充值
                  </button>
                </div>
              )}
            </div>
          ) : (
            <>
              <MemberSearchInput onSelect={pickMember} autoFocus />
              <p className="text-sm text-slate-400">不选会员即按散客消费</p>
            </>
          )}
        </div>

        <div className="rounded-xl bg-white p-4 shadow-sm">
          <ServiceGrid services={services} onPick={addToCart} />
        </div>
      </div>

      <div className="rounded-xl bg-white p-4 shadow-sm">
        {cart.length === 0 ? (
          <p className="py-4 text-center text-slate-400">点击上方项目开始收银</p>
        ) : (
          <>
            <div className="divide-y divide-slate-100">
              {cart.map(l => (
                <div key={l.service.id} className="flex items-center justify-between py-2">
                  <span className="flex-1">{l.service.name}</span>
                  <div className="flex items-center gap-2">
                    <Button variant="secondary" size="sm" onClick={() => setQuantity(l.service.id, l.quantity - 1)}>
                      −
                    </Button>
                    <span className="w-8 text-center">{l.quantity}</span>
                    <Button variant="secondary" size="sm" onClick={() => setQuantity(l.service.id, l.quantity + 1)}>
                      ＋
                    </Button>
                  </div>
                  <Money value={l.service.price * l.quantity} className="w-24 text-right" />
                </div>
              ))}
            </div>

            <div className="mt-4 flex flex-wrap items-end gap-4 border-t border-slate-200 pt-4">
              <div>
                <div className="text-sm text-slate-500">原价合计</div>
                <Money value={total} className="text-lg" />
              </div>
              <div className="w-32">
                <MoneyInput
                  label="实收"
                  value={actualPay}
                  max={total}
                  onChange={v => setPayAmount(v)}
                  error={actualPay > total ? '不能高于原价' : undefined}
                />
              </div>
              {discount > 0 && (
                <div className="text-sm text-amber-600">
                  优惠 <Money value={discount} />
                </div>
              )}
              <div>
                <div className="mb-1 text-sm text-slate-600">支付方式</div>
                <div className="flex gap-2">
                  {methods.map(m => (
                    <button
                      key={m}
                      type="button"
                      disabled={m === '余额' && balanceNotEnough}
                      onClick={() => setPayMethod(m)}
                      className={`rounded-lg border px-3 py-1.5 text-sm disabled:cursor-not-allowed disabled:opacity-40 ${
                        payMethod === m ? 'border-teal-500 bg-teal-50 text-teal-700' : 'border-slate-300'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>
              <Input
                label="备注"
                className="w-40"
                value={remark}
                onChange={e => setRemark(e.target.value)}
              />
              <Button
                size="lg"
                className="ml-auto"
                onClick={submit}
                disabled={createOrder.isPending || !cart.length || actualPay > total || balanceNotEnough}
              >
                {createOrder.isPending ? '处理中…' : '确认收银'}
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
```

- [ ] **Step 5: 手工验证**

Run（两个终端）:
```bash
bun run dev:server
bun run dev:client
```
浏览器打开 `http://localhost:5173`，用 `admin/admin123` 登录并改密后：
1. 收银台选项目 → 散客现金收银 → 成功并出现结果条
2. 建一个会员 → 充值 → 回收银台搜到该会员 → 划卡消费 → 余额减少
3. 余额不足时确认按钮禁用且出现「去充值」

- [ ] **Step 6: 提交**

```bash
git add src/client/components/MemberSearchInput.tsx src/client/components/ServiceGrid.tsx src/client/pages/Checkout.tsx
git commit -m "feat: 收银台页面"
```

---

### Task 29: 充值页

**Files:**
- Create: `src/client/pages/Recharge.tsx`

- [ ] **Step 1: 实现充值页**

```tsx
// src/client/pages/Recharge.tsx
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useCreateRecharge, useMember, useRechargePlans } from '@/client/api/hooks'
import { MemberSearchInput } from '@/client/components/MemberSearchInput'
import { Button } from '@/client/components/Button'
import { Input } from '@/client/components/Input'
import { MoneyInput } from '@/client/components/MoneyInput'
import { Money } from '@/client/components/Money'
import { useToast } from '@/client/components/Toast'
import { ApiError } from '@/client/api/client'
import type { MemberDto, RechargePayMethod } from '@/shared/types'

const METHODS: RechargePayMethod[] = ['现金', '微信', '支付宝', '银行卡', '其他']

export function Recharge() {
  const [params] = useSearchParams()
  const presetId = Number(params.get('memberId') ?? 0)

  const [member, setMember] = useState<MemberDto | null>(null)
  const [planId, setPlanId] = useState<number | null>(null)
  const [custom, setCustom] = useState(0)
  const [payMethod, setPayMethod] = useState<RechargePayMethod>('现金')
  const [remark, setRemark] = useState('')
  const [result, setResult] = useState<{ total: number; balanceAfter: number } | null>(null)

  const { data: plans = [] } = useRechargePlans()
  // 从收银台带 memberId 跳过来时自动选中该会员
  const { data: preset } = useMember(presetId)
  const createRecharge = useCreateRecharge()
  const toast = useToast()

  useEffect(() => {
    if (preset && !member) setMember(preset)
  }, [preset, member])

  const plan = plans.find(p => p.id === planId) ?? null
  const payAmount = plan ? plan.pay : custom
  const giftAmount = plan ? plan.gift : 0
  const arrival = payAmount + giftAmount
  const canSubmit = member !== null && arrival > 0 && !createRecharge.isPending

  const submit = async () => {
    if (!member || arrival <= 0) return
    try {
      const res = await createRecharge.mutateAsync({
        memberId: member.id,
        planId: plan?.id,
        customAmount: plan ? undefined : custom,
        payMethod,
        remark: remark || undefined,
      })
      setResult({ total: res.total, balanceAfter: res.balanceAfter })
      setMember({ ...member, balance: res.balanceAfter })
      setPlanId(null)
      setCustom(0)
      setRemark('')
      setTimeout(() => setResult(null), 4000)
    } catch (err) {
      toast.show(err instanceof ApiError ? err.message : '充值失败，请重试', 'error')
    }
  }

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-medium">会员充值</h1>

      {result && (
        <div className="flex items-center gap-4 rounded-lg bg-teal-50 px-4 py-3 text-teal-800">
          <span>充值成功</span>
          <span>
            到账 <Money value={result.total} />
          </span>
          <span>
            当前余额 <Money value={result.balanceAfter} />
          </span>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[20rem_1fr]">
        <div className="rounded-xl bg-white p-4 shadow-sm">
          {member ? (
            <div className="rounded-lg border border-teal-200 bg-teal-50 p-3">
              <div className="flex items-start justify-between">
                <div>
                  <div className="font-medium">{member.name}</div>
                  <div className="text-sm text-slate-500">{member.phone}</div>
                  <div className="mt-1 text-sm">
                    当前余额 <Money value={member.balance} className="font-medium" />
                  </div>
                </div>
                <Button variant="ghost" size="sm" onClick={() => setMember(null)}>
                  换人
                </Button>
              </div>
            </div>
          ) : (
            <MemberSearchInput onSelect={setMember} autoFocus />
          )}
        </div>

        <div className="space-y-4 rounded-xl bg-white p-4 shadow-sm">
          <div>
            <div className="mb-2 text-sm text-slate-600">选择充值档位</div>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
              {plans.map(p => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setPlanId(p.id)
                    setCustom(0)
                  }}
                  className={`rounded-xl border px-4 py-4 text-left transition-colors ${
                    planId === p.id
                      ? 'border-teal-500 bg-teal-50'
                      : 'border-slate-200 hover:border-teal-300'
                  }`}
                >
                  <div className="text-lg font-medium">充 ¥{p.pay.toFixed(0)}</div>
                  {p.gift > 0 && <div className="text-sm text-amber-600">送 ¥{p.gift.toFixed(0)}</div>}
                  <div className="mt-1 text-sm text-slate-500">到账 ¥{p.total.toFixed(2)}</div>
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-end gap-4 border-t border-slate-200 pt-4">
            <div className="w-40">
              <MoneyInput
                label="或自定义金额（无赠送）"
                value={custom}
                onChange={v => {
                  setCustom(v)
                  setPlanId(null)
                }}
              />
            </div>
            <div>
              <div className="mb-1 text-sm text-slate-600">支付方式</div>
              <div className="flex gap-2">
                {METHODS.map(m => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setPayMethod(m)}
                    className={`rounded-lg border px-3 py-1.5 text-sm ${
                      payMethod === m ? 'border-teal-500 bg-teal-50 text-teal-700' : 'border-slate-300'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>
            <Input label="备注" className="w-40" value={remark} onChange={e => setRemark(e.target.value)} />
          </div>

          {member && arrival > 0 && (
            <div className="rounded-lg bg-slate-50 px-4 py-3">
              <div className="flex gap-6 text-sm">
                <span>
                  实付 <Money value={payAmount} className="font-medium" />
                </span>
                {giftAmount > 0 && (
                  <span>
                    赠送 <Money value={giftAmount} className="font-medium text-amber-600" />
                  </span>
                )}
                <span>
                  到账 <Money value={arrival} className="font-medium" />
                </span>
                <span className="ml-auto">
                  充值后余额 <Money value={member.balance + arrival} className="font-medium text-teal-700" />
                </span>
              </div>
            </div>
          )}

          <Button size="lg" className="w-full" onClick={submit} disabled={!canSubmit}>
            {createRecharge.isPending ? '处理中…' : '确认充值'}
          </Button>
        </div>
      </div>
    </div>
  )
}
```

- [ ] **Step 2: 手工验证**

浏览器操作：选会员 → 点「充500送80」→ 确认前看到「充值后余额」→ 确认 → 余额增加 580；再用自定义金额充 234.5 元，余额精确增加。

- [ ] **Step 3: 提交**

```bash
git add src/client/pages/Recharge.tsx
git commit -m "feat: 充值页面"
```

---

### Task 30: 会员列表与详情

**Files:**
- Create: `src/client/pages/members/List.tsx`, `src/client/pages/members/Form.tsx`, `src/client/pages/members/Detail.tsx`

- [ ] **Step 1: 实现会员表单**

```tsx
// src/client/pages/members/Form.tsx
import { useEffect, useState } from 'react'
import { useSaveMember } from '@/client/api/hooks'
import { Modal } from '@/client/components/Modal'
import { Button } from '@/client/components/Button'
import { Input } from '@/client/components/Input'
import { useToast } from '@/client/components/Toast'
import { ApiError } from '@/client/api/client'
import type { Gender, MemberDto } from '@/shared/types'

const GENDERS: Gender[] = ['男', '女', '未知']

export function MemberForm({
  open,
  member,
  onClose,
}: {
  open: boolean
  member: MemberDto | null
  onClose: () => void
}) {
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [gender, setGender] = useState<Gender>('未知')
  const [birthday, setBirthday] = useState('')
  const [remark, setRemark] = useState('')
  const [error, setError] = useState('')

  const save = useSaveMember()
  const toast = useToast()

  useEffect(() => {
    if (!open) return
    setName(member?.name ?? '')
    setPhone(member?.phone ?? '')
    setGender(member?.gender ?? '未知')
    setBirthday(member?.birthday ?? '')
    setRemark(member?.remark ?? '')
    setError('')
  }, [open, member])

  const submit = async () => {
    setError('')
    if (!name.trim()) return setError('请填写姓名')
    if (!/^\d{11}$/.test(phone)) return setError('手机号应为 11 位数字')
    try {
      await save.mutateAsync({
        id: member?.id,
        name: name.trim(),
        phone,
        gender,
        birthday: birthday || null,
        remark: remark || null,
      })
      toast.show(member ? '会员信息已更新' : '会员已添加')
      onClose()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '保存失败')
    }
  }

  return (
    <Modal
      open={open}
      title={member ? '编辑会员' : '新增会员'}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
            取消
          </Button>
          <Button onClick={submit} disabled={save.isPending}>
            {save.isPending ? '保存中…' : '保存'}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Input label="姓名" value={name} autoFocus onChange={e => setName(e.target.value)} />
        <Input
          label="手机号"
          value={phone}
          inputMode="numeric"
          maxLength={11}
          onChange={e => setPhone(e.target.value.replace(/\D/g, ''))}
        />
        <div>
          <span className="mb-1 block text-sm text-slate-600">性别</span>
          <div className="flex gap-2">
            {GENDERS.map(g => (
              <button
                key={g}
                type="button"
                onClick={() => setGender(g)}
                className={`rounded-lg border px-4 py-1.5 text-sm ${
                  gender === g ? 'border-teal-500 bg-teal-50 text-teal-700' : 'border-slate-300'
                }`}
              >
                {g}
              </button>
            ))}
          </div>
        </div>
        <Input label="生日" type="date" value={birthday} onChange={e => setBirthday(e.target.value)} />
        <Input label="备注" value={remark} onChange={e => setRemark(e.target.value)} />
        {error && <p className="text-sm text-rose-600">{error}</p>}
      </div>
    </Modal>
  )
}
```

- [ ] **Step 2: 实现会员列表**

```tsx
// src/client/pages/members/List.tsx
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useDeleteMember, useMembers } from '@/client/api/hooks'
import { useAuthStore } from '@/client/store/auth'
import { Button } from '@/client/components/Button'
import { Input } from '@/client/components/Input'
import { Money } from '@/client/components/Money'
import { Empty } from '@/client/components/Empty'
import { ConfirmDialog } from '@/client/components/ConfirmDialog'
import { MemberForm } from '@/client/pages/members/Form'
import { useToast } from '@/client/components/Toast'
import { ApiError } from '@/client/api/client'
import type { MemberDto } from '@/shared/types'

export function MemberList() {
  const [q, setQ] = useState('')
  const [lowOnly, setLowOnly] = useState(false)
  const [page, setPage] = useState(1)
  const [editing, setEditing] = useState<MemberDto | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [deleting, setDeleting] = useState<MemberDto | null>(null)

  const isAdmin = useAuthStore(s => s.isAdmin())
  const { data, isLoading } = useMembers({
    q: q || undefined,
    lowBalance: lowOnly ? 'true' : undefined,
    page,
    pageSize: 20,
  })
  const del = useDeleteMember()
  const toast = useToast()

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1

  const confirmDelete = async () => {
    if (!deleting) return
    try {
      await del.mutateAsync(deleting.id)
      toast.show('会员已删除')
      setDeleting(null)
    } catch (err) {
      toast.show(err instanceof ApiError ? err.message : '删除失败', 'error')
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <h1 className="text-xl font-medium">会员管理</h1>
        <Button
          className="ml-auto"
          onClick={() => {
            setEditing(null)
            setFormOpen(true)
          }}
        >
          新增会员
        </Button>
      </div>

      <div className="flex items-end gap-3 rounded-xl bg-white p-4 shadow-sm">
        <Input
          label="搜索"
          placeholder="姓名 / 手机号 / 卡号"
          className="w-64"
          value={q}
          onChange={e => {
            setQ(e.target.value)
            setPage(1)
          }}
        />
        <label className="flex items-center gap-2 pb-2 text-sm">
          <input
            type="checkbox"
            checked={lowOnly}
            onChange={e => {
              setLowOnly(e.target.checked)
              setPage(1)
            }}
          />
          只看余额不足
        </label>
      </div>

      <div className="overflow-hidden rounded-xl bg-white shadow-sm">
        <table className="w-full text-left">
          <thead className="bg-slate-50 text-sm text-slate-500">
            <tr>
              <th className="px-4 py-3">卡号</th>
              <th className="px-4 py-3">姓名</th>
              <th className="px-4 py-3">手机号</th>
              <th className="px-4 py-3 text-right">余额</th>
              <th className="px-4 py-3 text-right">累计消费</th>
              <th className="px-4 py-3 text-right">次数</th>
              <th className="px-4 py-3"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data?.items.map(m => (
              <tr key={m.id} className="hover:bg-slate-50">
                <td className="px-4 py-3 text-sm text-slate-500">{m.cardNo}</td>
                <td className="px-4 py-3">
                  <Link to={`/members/${m.id}`} className="font-medium text-teal-700 hover:underline">
                    {m.name}
                  </Link>
                </td>
                <td className="px-4 py-3">{m.phone}</td>
                <td className="px-4 py-3 text-right">
                  <Money value={m.balance} className={m.lowBalance ? 'text-amber-600' : ''} />
                </td>
                <td className="px-4 py-3 text-right">
                  <Money value={m.totalConsume} />
                </td>
                <td className="px-4 py-3 text-right">{m.consumeCount}</td>
                <td className="px-4 py-3 text-right">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setEditing(m)
                      setFormOpen(true)
                    }}
                  >
                    编辑
                  </Button>
                  {isAdmin && (
                    <Button variant="ghost" size="sm" onClick={() => setDeleting(m)}>
                      删除
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {isLoading && <div className="py-8 text-center text-slate-400">加载中…</div>}
        {!isLoading && !data?.items.length && <Empty text="还没有会员，点右上角新增" />}
      </div>

      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-3">
          <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>
            上一页
          </Button>
          <span className="text-sm text-slate-500">
            {page} / {totalPages}
          </span>
          <Button
            variant="secondary"
            size="sm"
            disabled={page >= totalPages}
            onClick={() => setPage(p => p + 1)}
          >
            下一页
          </Button>
        </div>
      )}

      <MemberForm open={formOpen} member={editing} onClose={() => setFormOpen(false)} />

      <ConfirmDialog
        open={deleting !== null}
        title="删除会员"
        danger
        confirmText="确认删除"
        loading={del.isPending}
        message={
          deleting
            ? deleting.balance > 0
              ? `${deleting.name} 卡内仍有余额 ¥${deleting.balance.toFixed(2)}，删除后该余额将无法使用。\n历史记录会保留，确认删除吗？`
              : `确认删除会员 ${deleting.name}？历史记录会保留。`
            : ''
        }
        onConfirm={confirmDelete}
        onCancel={() => setDeleting(null)}
      />
    </div>
  )
}
```

- [ ] **Step 3: 实现会员详情**

```tsx
// src/client/pages/members/Detail.tsx
import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { useMember, useMemberLogs } from '@/client/api/hooks'
import { Money } from '@/client/components/Money'
import { Empty } from '@/client/components/Empty'
import type { BalanceLogType } from '@/shared/types'

const LOG_LABEL: Record<BalanceLogType, string> = {
  recharge: '充值',
  consume: '消费',
  recharge_cancel: '撤销充值',
  order_cancel: '撤销消费',
}

const fmtTime = (ts: number) => new Date(ts * 1000).toLocaleString('zh-CN', { hour12: false })

type Tab = 'orders' | 'recharges' | 'logs'

export function MemberDetail() {
  const { id } = useParams()
  const memberId = Number(id ?? 0)
  const [tab, setTab] = useState<Tab>('orders')

  const { data: member, isLoading } = useMember(memberId)
  const { data: logs } = useMemberLogs(memberId, { pageSize: 50 })

  if (isLoading) return <div className="py-12 text-center text-slate-400">加载中…</div>
  if (!member) return <Empty text="会员不存在或已删除" />

  return (
    <div className="space-y-4">
      <div className="rounded-xl bg-white p-5 shadow-sm">
        <div className="flex items-start gap-8">
          <div>
            <h1 className="text-xl font-medium">{member.name}</h1>
            <div className="mt-1 text-sm text-slate-500">
              {member.cardNo} · {member.phone} · {member.gender}
            </div>
            {member.remark && <div className="mt-1 text-sm text-slate-500">备注：{member.remark}</div>}
          </div>
          <div className="ml-auto grid grid-cols-2 gap-6 text-right lg:grid-cols-4">
            <div>
              <div className="text-sm text-slate-500">卡内余额</div>
              <Money value={member.balance} className="text-xl font-medium text-teal-700" />
            </div>
            <div>
              <div className="text-sm text-slate-500">累计充值</div>
              <Money value={member.totalRecharge} className="text-xl" />
            </div>
            <div>
              <div className="text-sm text-slate-500">累计消费</div>
              <Money value={member.totalConsume} className="text-xl" />
            </div>
            <div>
              <div className="text-sm text-slate-500">消费次数</div>
              <span className="text-xl">{member.consumeCount}</span>
            </div>
          </div>
        </div>
      </div>

      <div className="rounded-xl bg-white shadow-sm">
        <div className="flex gap-1 border-b border-slate-200 px-4">
          {([['orders', '最近消费'], ['recharges', '最近充值'], ['logs', '余额流水']] as const).map(
            ([key, label]) => (
              <button
                key={key}
                onClick={() => setTab(key)}
                className={`px-4 py-3 text-sm ${
                  tab === key ? 'border-b-2 border-teal-600 font-medium text-teal-700' : 'text-slate-500'
                }`}
              >
                {label}
              </button>
            )
          )}
        </div>

        <div className="p-4">
          {tab === 'orders' &&
            (member.recentOrders.length ? (
              <table className="w-full text-left text-sm">
                <thead className="text-slate-500">
                  <tr>
                    <th className="py-2">时间</th>
                    <th className="py-2">单号</th>
                    <th className="py-2">项目</th>
                    <th className="py-2 text-right">实收</th>
                    <th className="py-2">方式</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {member.recentOrders.map(o => (
                    <tr key={o.id} className={o.status === 'cancelled' ? 'text-slate-400 line-through' : ''}>
                      <td className="py-2">{fmtTime(o.createdAt)}</td>
                      <td className="py-2">{o.orderNo}</td>
                      <td className="py-2">
                        {o.items.map(i => `${i.serviceName}×${i.quantity}`).join('、')}
                      </td>
                      <td className="py-2 text-right">
                        <Money value={o.pay} />
                      </td>
                      <td className="py-2">{o.payMethod}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <Empty text="还没有消费记录" />
            ))}

          {tab === 'recharges' &&
            (member.recentRecharges.length ? (
              <table className="w-full text-left text-sm">
                <thead className="text-slate-500">
                  <tr>
                    <th className="py-2">时间</th>
                    <th className="py-2">单号</th>
                    <th className="py-2 text-right">实付</th>
                    <th className="py-2 text-right">赠送</th>
                    <th className="py-2 text-right">到账</th>
                    <th className="py-2">方式</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {member.recentRecharges.map(r => (
                    <tr key={r.id} className={r.status === 'cancelled' ? 'text-slate-400 line-through' : ''}>
                      <td className="py-2">{fmtTime(r.createdAt)}</td>
                      <td className="py-2">{r.rechargeNo}</td>
                      <td className="py-2 text-right">
                        <Money value={r.pay} />
                      </td>
                      <td className="py-2 text-right text-amber-600">
                        {r.gift > 0 ? `+${r.gift.toFixed(2)}` : '—'}
                      </td>
                      <td className="py-2 text-right">
                        <Money value={r.total} />
                      </td>
                      <td className="py-2">{r.payMethod}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <Empty text="还没有充值记录" />
            ))}

          {tab === 'logs' &&
            (logs?.items.length ? (
              <table className="w-full text-left text-sm">
                <thead className="text-slate-500">
                  <tr>
                    <th className="py-2">时间</th>
                    <th className="py-2">类型</th>
                    <th className="py-2 text-right">变动</th>
                    <th className="py-2 text-right">变动前</th>
                    <th className="py-2 text-right">变动后</th>
                    <th className="py-2">操作员</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {logs.items.map(l => (
                    <tr key={l.id}>
                      <td className="py-2">{fmtTime(l.createdAt)}</td>
                      <td className="py-2">{LOG_LABEL[l.type]}</td>
                      <td className="py-2 text-right">
                        <Money value={l.change} className={l.change > 0 ? 'text-teal-700' : ''} />
                      </td>
                      <td className="py-2 text-right text-slate-500">
                        <Money value={l.before} />
                      </td>
                      <td className="py-2 text-right">
                        <Money value={l.after} />
                      </td>
                      <td className="py-2">{l.operatorName}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <Empty text="还没有余额变动" />
            ))}
        </div>
      </div>
    </div>
  )
}
```

- [ ] **Step 4: 手工验证**

会员列表能搜到人、能新增编辑、余额不足有标色；点进详情看到三个 tab，流水的「变动前 + 变动 = 变动后」逐行对得上。

- [ ] **Step 5: 提交**

```bash
git add src/client/pages/members/
git commit -m "feat: 会员列表与详情页"
```

---

### Task 31: 记录查询页（含撤销）

**Files:**
- Create: `src/client/components/DateRangePicker.tsx`, `src/client/pages/records/Orders.tsx`, `src/client/pages/records/Recharges.tsx`

- [ ] **Step 1: 实现日期区间组件**

```tsx
// src/client/components/DateRangePicker.tsx
import { Input } from '@/client/components/Input'
import { Button } from '@/client/components/Button'

const localYmd = (d: Date): string => {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

export const todayYmd = (): string => localYmd(new Date())

const daysAgoYmd = (n: number): string => {
  const d = new Date()
  d.setDate(d.getDate() - n)
  return localYmd(d)
}

export function DateRangePicker({
  from,
  to,
  onChange,
}: {
  from: string
  to: string
  onChange: (from: string, to: string) => void
}) {
  return (
    <div className="flex items-end gap-2">
      <Input label="开始日期" type="date" value={from} onChange={e => onChange(e.target.value, to)} />
      <Input label="结束日期" type="date" value={to} onChange={e => onChange(from, e.target.value)} />
      <Button variant="secondary" size="sm" onClick={() => onChange(todayYmd(), todayYmd())}>
        今天
      </Button>
      <Button variant="secondary" size="sm" onClick={() => onChange(daysAgoYmd(6), todayYmd())}>
        近 7 天
      </Button>
      <Button variant="secondary" size="sm" onClick={() => onChange(daysAgoYmd(29), todayYmd())}>
        近 30 天
      </Button>
      <Button variant="ghost" size="sm" onClick={() => onChange('', '')}>
        全部
      </Button>
    </div>
  )
}
```

- [ ] **Step 2: 实现消费记录页**

```tsx
// src/client/pages/records/Orders.tsx
import { useState } from 'react'
import { useCancelOrder, useOrders } from '@/client/api/hooks'
import { useAuthStore } from '@/client/store/auth'
import { Button } from '@/client/components/Button'
import { Money } from '@/client/components/Money'
import { Empty } from '@/client/components/Empty'
import { ConfirmDialog } from '@/client/components/ConfirmDialog'
import { DateRangePicker, todayYmd } from '@/client/components/DateRangePicker'
import { useToast } from '@/client/components/Toast'
import { ApiError } from '@/client/api/client'
import type { OrderDto, OrderPayMethod } from '@/shared/types'

const METHODS: OrderPayMethod[] = ['余额', '现金', '微信', '支付宝', '银行卡', '其他']
const fmtTime = (ts: number) => new Date(ts * 1000).toLocaleString('zh-CN', { hour12: false })

export function OrderRecords() {
  const [from, setFrom] = useState(todayYmd())
  const [to, setTo] = useState(todayYmd())
  const [method, setMethod] = useState<OrderPayMethod | ''>('')
  const [page, setPage] = useState(1)
  const [cancelling, setCancelling] = useState<OrderDto | null>(null)

  const isAdmin = useAuthStore(s => s.isAdmin())
  const { data, isLoading } = useOrders({
    dateFrom: from || undefined,
    dateTo: to || undefined,
    payMethod: method || undefined,
    page,
    pageSize: 20,
  })
  const cancel = useCancelOrder()
  const toast = useToast()

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1
  const sumPay = data?.items.filter(o => o.status === 'completed').reduce((s, o) => s + o.pay, 0) ?? 0

  const confirmCancel = async () => {
    if (!cancelling) return
    try {
      await cancel.mutateAsync(cancelling.id)
      toast.show('订单已撤销，余额已退回')
      setCancelling(null)
    } catch (err) {
      toast.show(err instanceof ApiError ? err.message : '撤销失败', 'error')
      setCancelling(null)
    }
  }

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-medium">消费记录</h1>

      <div className="space-y-3 rounded-xl bg-white p-4 shadow-sm">
        <DateRangePicker
          from={from}
          to={to}
          onChange={(f, t) => {
            setFrom(f)
            setTo(t)
            setPage(1)
          }}
        />
        <div className="flex items-center gap-2">
          <span className="text-sm text-slate-600">支付方式</span>
          <button
            onClick={() => {
              setMethod('')
              setPage(1)
            }}
            className={`rounded-lg border px-3 py-1 text-sm ${
              method === '' ? 'border-teal-500 bg-teal-50 text-teal-700' : 'border-slate-300'
            }`}
          >
            全部
          </button>
          {METHODS.map(m => (
            <button
              key={m}
              onClick={() => {
                setMethod(m)
                setPage(1)
              }}
              className={`rounded-lg border px-3 py-1 text-sm ${
                method === m ? 'border-teal-500 bg-teal-50 text-teal-700' : 'border-slate-300'
              }`}
            >
              {m}
            </button>
          ))}
        </div>
      </div>

      <div className="flex gap-6 rounded-xl bg-white px-4 py-3 shadow-sm text-sm">
        <span>
          共 <span className="font-medium">{data?.total ?? 0}</span> 笔
        </span>
        <span>
          本页有效实收 <Money value={sumPay} className="font-medium" />
        </span>
      </div>

      <div className="overflow-hidden rounded-xl bg-white shadow-sm">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-slate-500">
            <tr>
              <th className="px-4 py-3">时间</th>
              <th className="px-4 py-3">单号</th>
              <th className="px-4 py-3">客人</th>
              <th className="px-4 py-3">项目</th>
              <th className="px-4 py-3 text-right">原价</th>
              <th className="px-4 py-3 text-right">实收</th>
              <th className="px-4 py-3">方式</th>
              <th className="px-4 py-3">操作员</th>
              <th className="px-4 py-3"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data?.items.map(o => (
              <tr
                key={o.id}
                className={o.status === 'cancelled' ? 'text-slate-400 line-through' : 'hover:bg-slate-50'}
              >
                <td className="px-4 py-3">{fmtTime(o.createdAt)}</td>
                <td className="px-4 py-3">{o.orderNo}</td>
                <td className="px-4 py-3">{o.memberName ?? '散客'}</td>
                <td className="px-4 py-3">{o.items.map(i => `${i.serviceName}×${i.quantity}`).join('、')}</td>
                <td className="px-4 py-3 text-right">
                  <Money value={o.total} />
                </td>
                <td className="px-4 py-3 text-right">
                  <Money value={o.pay} />
                  {o.discount > 0 && <span className="ml-1 text-xs text-amber-600">优惠{o.discount.toFixed(2)}</span>}
                </td>
                <td className="px-4 py-3">{o.payMethod}</td>
                <td className="px-4 py-3">{o.operatorName}</td>
                <td className="px-4 py-3 text-right">
                  {isAdmin && o.status === 'completed' && (
                    <Button variant="ghost" size="sm" onClick={() => setCancelling(o)}>
                      撤销
                    </Button>
                  )}
                  {o.status === 'cancelled' && <span className="text-xs">已撤销</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {isLoading && <div className="py-8 text-center text-slate-400">加载中…</div>}
        {!isLoading && !data?.items.length && <Empty text="该时间段没有消费记录" />}
      </div>

      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-3">
          <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>
            上一页
          </Button>
          <span className="text-sm text-slate-500">
            {page} / {totalPages}
          </span>
          <Button
            variant="secondary"
            size="sm"
            disabled={page >= totalPages}
            onClick={() => setPage(p => p + 1)}
          >
            下一页
          </Button>
        </div>
      )}

      <ConfirmDialog
        open={cancelling !== null}
        title="撤销消费"
        danger
        confirmText="确认撤销"
        loading={cancel.isPending}
        message={
          cancelling
            ? `撤销单号 ${cancelling.orderNo}（实收 ¥${cancelling.pay.toFixed(2)}）。\n${
                cancelling.payMethod === '余额'
                  ? '金额会退回该会员卡内余额。'
                  : '该单未使用余额，仅标记为已撤销、不计入营收。'
              }\n只能撤销当天的记录，此操作不可再撤销。`
            : ''
        }
        onConfirm={confirmCancel}
        onCancel={() => setCancelling(null)}
      />
    </div>
  )
}
```

- [ ] **Step 3: 实现充值记录页**

```tsx
// src/client/pages/records/Recharges.tsx
import { useState } from 'react'
import { useCancelRecharge, useRecharges } from '@/client/api/hooks'
import { useAuthStore } from '@/client/store/auth'
import { Button } from '@/client/components/Button'
import { Money } from '@/client/components/Money'
import { Empty } from '@/client/components/Empty'
import { ConfirmDialog } from '@/client/components/ConfirmDialog'
import { DateRangePicker, todayYmd } from '@/client/components/DateRangePicker'
import { useToast } from '@/client/components/Toast'
import { ApiError } from '@/client/api/client'
import type { RechargeDto } from '@/shared/types'

const fmtTime = (ts: number) => new Date(ts * 1000).toLocaleString('zh-CN', { hour12: false })

export function RechargeRecords() {
  const [from, setFrom] = useState(todayYmd())
  const [to, setTo] = useState(todayYmd())
  const [page, setPage] = useState(1)
  const [cancelling, setCancelling] = useState<RechargeDto | null>(null)

  const isAdmin = useAuthStore(s => s.isAdmin())
  const { data, isLoading } = useRecharges({
    dateFrom: from || undefined,
    dateTo: to || undefined,
    page,
    pageSize: 20,
  })
  const cancel = useCancelRecharge()
  const toast = useToast()

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1
  const valid = data?.items.filter(r => r.status === 'completed') ?? []
  const sumPay = valid.reduce((s, r) => s + r.pay, 0)
  const sumGift = valid.reduce((s, r) => s + r.gift, 0)

  const confirmCancel = async () => {
    if (!cancelling) return
    try {
      await cancel.mutateAsync(cancelling.id)
      toast.show('充值已撤销，余额已扣回')
      setCancelling(null)
    } catch (err) {
      toast.show(err instanceof ApiError ? err.message : '撤销失败', 'error')
      setCancelling(null)
    }
  }

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-medium">充值记录</h1>

      <div className="rounded-xl bg-white p-4 shadow-sm">
        <DateRangePicker
          from={from}
          to={to}
          onChange={(f, t) => {
            setFrom(f)
            setTo(t)
            setPage(1)
          }}
        />
      </div>

      <div className="flex gap-6 rounded-xl bg-white px-4 py-3 text-sm shadow-sm">
        <span>
          共 <span className="font-medium">{data?.total ?? 0}</span> 笔
        </span>
        <span>
          本页实收 <Money value={sumPay} className="font-medium" />
        </span>
        <span>
          本页赠送 <Money value={sumGift} className="font-medium text-amber-600" />
        </span>
      </div>

      <div className="overflow-hidden rounded-xl bg-white shadow-sm">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-slate-500">
            <tr>
              <th className="px-4 py-3">时间</th>
              <th className="px-4 py-3">单号</th>
              <th className="px-4 py-3">会员</th>
              <th className="px-4 py-3 text-right">实付</th>
              <th className="px-4 py-3 text-right">赠送</th>
              <th className="px-4 py-3 text-right">到账</th>
              <th className="px-4 py-3">方式</th>
              <th className="px-4 py-3">操作员</th>
              <th className="px-4 py-3"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data?.items.map(r => (
              <tr
                key={r.id}
                className={r.status === 'cancelled' ? 'text-slate-400 line-through' : 'hover:bg-slate-50'}
              >
                <td className="px-4 py-3">{fmtTime(r.createdAt)}</td>
                <td className="px-4 py-3">{r.rechargeNo}</td>
                <td className="px-4 py-3">{r.memberName}</td>
                <td className="px-4 py-3 text-right">
                  <Money value={r.pay} />
                </td>
                <td className="px-4 py-3 text-right text-amber-600">
                  {r.gift > 0 ? `+${r.gift.toFixed(2)}` : '—'}
                </td>
                <td className="px-4 py-3 text-right">
                  <Money value={r.total} />
                </td>
                <td className="px-4 py-3">{r.payMethod}</td>
                <td className="px-4 py-3">{r.operatorName}</td>
                <td className="px-4 py-3 text-right">
                  {isAdmin && r.status === 'completed' && (
                    <Button variant="ghost" size="sm" onClick={() => setCancelling(r)}>
                      撤销
                    </Button>
                  )}
                  {r.status === 'cancelled' && <span className="text-xs">已撤销</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {isLoading && <div className="py-8 text-center text-slate-400">加载中…</div>}
        {!isLoading && !data?.items.length && <Empty text="该时间段没有充值记录" />}
      </div>

      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-3">
          <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>
            上一页
          </Button>
          <span className="text-sm text-slate-500">
            {page} / {totalPages}
          </span>
          <Button
            variant="secondary"
            size="sm"
            disabled={page >= totalPages}
            onClick={() => setPage(p => p + 1)}
          >
            下一页
          </Button>
        </div>
      )}

      <ConfirmDialog
        open={cancelling !== null}
        title="撤销充值"
        danger
        confirmText="确认撤销"
        loading={cancel.isPending}
        message={
          cancelling
            ? `撤销单号 ${cancelling.rechargeNo}。\n将从 ${cancelling.memberName} 卡内扣回到账金额 ¥${cancelling.total.toFixed(
                2
              )}（含赠送 ¥${cancelling.gift.toFixed(2)}）。\n若该会员余额已不足此数，系统会拒绝撤销。`
            : ''
        }
        onConfirm={confirmCancel}
        onCancel={() => setCancelling(null)}
      />
    </div>
  )
}
```

- [ ] **Step 4: 手工验证**

以 admin 登录：能看到当天记录、撤销按钮生效、撤销后行显示删除线；把某条记录的 `created_at` 手工改成昨天（`sqlite3` 或临时脚本），确认撤销时报「只能撤销当天的记录」。以 staff 登录确认看不到撤销按钮。

- [ ] **Step 5: 提交**

```bash
git add src/client/components/DateRangePicker.tsx src/client/pages/records/
git commit -m "feat: 消费与充值记录页（含撤销）"
```

---

### Task 32: 概览、项目管理、统计、设置页

**Files:**
- Create: `src/client/pages/Dashboard.tsx`, `src/client/pages/Services.tsx`, `src/client/pages/Stats.tsx`, `src/client/pages/Settings.tsx`

- [ ] **Step 1: 实现今日概览**

```tsx
// src/client/pages/Dashboard.tsx
import { Link } from 'react-router-dom'
import { useOrders, useTodayStats } from '@/client/api/hooks'
import { Money } from '@/client/components/Money'
import { Empty } from '@/client/components/Empty'
import { todayYmd } from '@/client/components/DateRangePicker'

const fmtTime = (ts: number) => new Date(ts * 1000).toLocaleTimeString('zh-CN', { hour12: false })

function StatCard({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <div className="rounded-xl bg-white p-5 shadow-sm">
      <div className="text-sm text-slate-500">{label}</div>
      <div className="mt-1 text-2xl font-medium">{children}</div>
      {hint && <div className="mt-1 text-xs text-slate-400">{hint}</div>}
    </div>
  )
}

export function Dashboard() {
  const { data: stats } = useTodayStats()
  const { data: orders } = useOrders({ dateFrom: todayYmd(), dateTo: todayYmd(), pageSize: 10 })

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-medium">今日概览</h1>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="今日营收" hint="充值实付 + 现金类消费">
          <Money value={stats?.revenue ?? 0} className="text-teal-700" />
        </StatCard>
        <StatCard label="今日服务流水" hint="含划卡消费">
          <Money value={stats?.serviceFlow ?? 0} />
        </StatCard>
        <StatCard label="今日订单数">{stats?.orderCount ?? 0}</StatCard>
        <StatCard label="今日新增会员">{stats?.newMemberCount ?? 0}</StatCard>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <StatCard label="今日充值实收">
          <Money value={stats?.rechargeAmount ?? 0} />
        </StatCard>
        <StatCard label="今日赠送成本">
          <Money value={stats?.giftAmount ?? 0} className="text-amber-600" />
        </StatCard>
      </div>

      <div className="rounded-xl bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
          <h2 className="font-medium">今日订单</h2>
          <Link to="/records/orders" className="text-sm text-teal-700 hover:underline">
            查看全部
          </Link>
        </div>
        {orders?.items.length ? (
          <table className="w-full text-left text-sm">
            <thead className="text-slate-500">
              <tr>
                <th className="px-4 py-2">时间</th>
                <th className="px-4 py-2">客人</th>
                <th className="px-4 py-2">项目</th>
                <th className="px-4 py-2 text-right">实收</th>
                <th className="px-4 py-2">方式</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {orders.items.map(o => (
                <tr key={o.id} className={o.status === 'cancelled' ? 'text-slate-400 line-through' : ''}>
                  <td className="px-4 py-2">{fmtTime(o.createdAt)}</td>
                  <td className="px-4 py-2">{o.memberName ?? '散客'}</td>
                  <td className="px-4 py-2">{o.items.map(i => `${i.serviceName}×${i.quantity}`).join('、')}</td>
                  <td className="px-4 py-2 text-right">
                    <Money value={o.pay} />
                  </td>
                  <td className="px-4 py-2">{o.payMethod}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <Empty text="今天还没有订单" />
        )}
      </div>
    </div>
  )
}
```

- [ ] **Step 2: 实现项目与档位管理**

```tsx
// src/client/pages/Services.tsx
import { useEffect, useState } from 'react'
import {
  useDeleteService, useRechargePlans, useSavePlans, useSaveService, useServices,
} from '@/client/api/hooks'
import { Button } from '@/client/components/Button'
import { Input } from '@/client/components/Input'
import { MoneyInput } from '@/client/components/MoneyInput'
import { Modal } from '@/client/components/Modal'
import { ConfirmDialog } from '@/client/components/ConfirmDialog'
import { Money } from '@/client/components/Money'
import { useToast } from '@/client/components/Toast'
import { ApiError } from '@/client/api/client'
import type { ServiceDto } from '@/shared/types'

interface PlanDraft {
  pay: number
  gift: number
}

export function Services() {
  const { data: services = [] } = useServices(true)
  const { data: plans = [] } = useRechargePlans()
  const saveService = useSaveService()
  const delService = useDeleteService()
  const savePlans = useSavePlans()
  const toast = useToast()

  const [editing, setEditing] = useState<ServiceDto | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [name, setName] = useState('')
  const [price, setPrice] = useState(0)
  const [duration, setDuration] = useState('')
  const [enabled, setEnabled] = useState(true)
  const [formError, setFormError] = useState('')
  const [deleting, setDeleting] = useState<ServiceDto | null>(null)

  const [drafts, setDrafts] = useState<PlanDraft[]>([])

  useEffect(() => {
    setDrafts(plans.map(p => ({ pay: p.pay, gift: p.gift })))
  }, [plans])

  const openForm = (s: ServiceDto | null) => {
    setEditing(s)
    setName(s?.name ?? '')
    setPrice(s?.price ?? 0)
    setDuration(s?.durationMinutes ? String(s.durationMinutes) : '')
    setEnabled(s?.isEnabled ?? true)
    setFormError('')
    setFormOpen(true)
  }

  const submitService = async () => {
    setFormError('')
    if (!name.trim()) return setFormError('请填写项目名称')
    if (price <= 0) return setFormError('价格必须大于 0')
    try {
      await saveService.mutateAsync({
        id: editing?.id,
        name: name.trim(),
        price,
        durationMinutes: duration ? Number(duration) : null,
        isEnabled: enabled,
      })
      toast.show(editing ? '项目已更新' : '项目已添加')
      setFormOpen(false)
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : '保存失败')
    }
  }

  const submitPlans = async () => {
    const valid = drafts.filter(d => d.pay > 0)
    if (!valid.length) return toast.show('至少保留一个充值档位', 'error')
    try {
      await savePlans.mutateAsync(valid)
      toast.show('充值档位已保存')
    } catch (err) {
      toast.show(err instanceof ApiError ? err.message : '保存失败', 'error')
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <div className="mb-3 flex items-center gap-3">
          <h1 className="text-xl font-medium">项目管理</h1>
          <Button className="ml-auto" onClick={() => openForm(null)}>
            新增项目
          </Button>
        </div>

        <div className="overflow-hidden rounded-xl bg-white shadow-sm">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-slate-500">
              <tr>
                <th className="px-4 py-3">项目名称</th>
                <th className="px-4 py-3 text-right">价格</th>
                <th className="px-4 py-3">时长</th>
                <th className="px-4 py-3">状态</th>
                <th className="px-4 py-3"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {services.map(s => (
                <tr key={s.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-medium">{s.name}</td>
                  <td className="px-4 py-3 text-right">
                    <Money value={s.price} />
                  </td>
                  <td className="px-4 py-3">{s.durationMinutes ? `${s.durationMinutes} 分钟` : '—'}</td>
                  <td className="px-4 py-3">
                    {s.isEnabled ? (
                      <span className="text-teal-700">已上架</span>
                    ) : (
                      <span className="text-slate-400">已下架</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Button variant="ghost" size="sm" onClick={() => openForm(s)}>
                      编辑
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => setDeleting(s)}>
                      删除
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-sm text-slate-400">
          改价不影响历史订单，历史记录保存的是下单时的价格
        </p>
      </div>

      <div>
        <h2 className="mb-3 text-lg font-medium">充值档位</h2>
        <div className="space-y-3 rounded-xl bg-white p-4 shadow-sm">
          {drafts.map((d, i) => (
            <div key={i} className="flex items-end gap-3">
              <div className="w-32">
                <MoneyInput
                  label="充值金额"
                  value={d.pay}
                  onChange={v => setDrafts(prev => prev.map((x, j) => (j === i ? { ...x, pay: v } : x)))}
                />
              </div>
              <div className="w-32">
                <MoneyInput
                  label="赠送金额"
                  value={d.gift}
                  onChange={v => setDrafts(prev => prev.map((x, j) => (j === i ? { ...x, gift: v } : x)))}
                />
              </div>
              <div className="pb-2 text-sm text-slate-500">
                到账 <Money value={d.pay + d.gift} className="font-medium" />
              </div>
              <Button
                variant="ghost"
                size="sm"
                className="ml-auto"
                onClick={() => setDrafts(prev => prev.filter((_, j) => j !== i))}
              >
                移除
              </Button>
            </div>
          ))}
          <div className="flex gap-2 border-t border-slate-200 pt-3">
            <Button variant="secondary" onClick={() => setDrafts(prev => [...prev, { pay: 0, gift: 0 }])}>
              添加档位
            </Button>
            <Button onClick={submitPlans} disabled={savePlans.isPending}>
              {savePlans.isPending ? '保存中…' : '保存档位'}
            </Button>
          </div>
          <p className="text-sm text-slate-400">
            保存会用当前列表整体替换旧档位。历史充值记录不受影响
          </p>
        </div>
      </div>

      <Modal
        open={formOpen}
        title={editing ? '编辑项目' : '新增项目'}
        onClose={() => setFormOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setFormOpen(false)} disabled={saveService.isPending}>
              取消
            </Button>
            <Button onClick={submitService} disabled={saveService.isPending}>
              {saveService.isPending ? '保存中…' : '保存'}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Input label="项目名称" value={name} autoFocus onChange={e => setName(e.target.value)} />
          <MoneyInput label="价格" value={price} onChange={setPrice} />
          <Input
            label="时长（分钟，可留空）"
            type="number"
            min={1}
            value={duration}
            onChange={e => setDuration(e.target.value)}
          />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={enabled} onChange={e => setEnabled(e.target.checked)} />
            上架（收银台可选）
          </label>
          {formError && <p className="text-sm text-rose-600">{formError}</p>}
        </div>
      </Modal>

      <ConfirmDialog
        open={deleting !== null}
        title="删除项目"
        danger
        confirmText="确认删除"
        loading={delService.isPending}
        message={
          deleting
            ? `确认删除项目「${deleting.name}」？\n历史订单中的该项目记录会保留，收银台将不再显示它。`
            : ''
        }
        onConfirm={async () => {
          if (!deleting) return
          try {
            await delService.mutateAsync(deleting.id)
            toast.show('项目已删除')
          } catch (err) {
            toast.show(err instanceof ApiError ? err.message : '删除失败', 'error')
          }
          setDeleting(null)
        }}
        onCancel={() => setDeleting(null)}
      />
    </div>
  )
}
```

- [ ] **Step 3: 实现统计页**

```tsx
// src/client/pages/Stats.tsx
import { useState } from 'react'
import { useServiceRanking } from '@/client/api/hooks'
import { Money } from '@/client/components/Money'
import { Empty } from '@/client/components/Empty'
import { DateRangePicker, todayYmd } from '@/client/components/DateRangePicker'

export function Stats() {
  const [from, setFrom] = useState(todayYmd())
  const [to, setTo] = useState(todayYmd())
  const { data = [], isLoading } = useServiceRanking({
    dateFrom: from || undefined,
    dateTo: to || undefined,
    limit: 20,
  })

  const maxAmount = data.length ? Math.max(...data.map(d => d.amount)) : 0
  const totalAmount = data.reduce((s, d) => s + d.amount, 0)

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-medium">项目消费排行</h1>

      <div className="rounded-xl bg-white p-4 shadow-sm">
        <DateRangePicker
          from={from}
          to={to}
          onChange={(f, t) => {
            setFrom(f)
            setTo(t)
          }}
        />
      </div>

      <div className="rounded-xl bg-white p-4 shadow-sm">
        <div className="mb-4 text-sm">
          该时间段项目消费合计 <Money value={totalAmount} className="font-medium" />
        </div>
        {isLoading && <div className="py-8 text-center text-slate-400">加载中…</div>}
        {!isLoading && !data.length && <Empty text="该时间段没有消费数据" />}
        <div className="space-y-3">
          {data.map((d, i) => (
            <div key={`${d.serviceName}-${i}`}>
              <div className="mb-1 flex items-baseline justify-between text-sm">
                <span>
                  <span className="mr-2 text-slate-400">{i + 1}</span>
                  <span className="font-medium">{d.serviceName}</span>
                  <span className="ml-2 text-slate-500">{d.count} 次</span>
                </span>
                <Money value={d.amount} className="font-medium" />
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full rounded-full bg-teal-500"
                  style={{ width: maxAmount ? `${(d.amount / maxAmount) * 100}%` : '0%' }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
```

- [ ] **Step 4: 实现设置页**

```tsx
// src/client/pages/Settings.tsx
import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useChangePassword, useSaveSettings, useSettings } from '@/client/api/hooks'
import { useAuthStore } from '@/client/store/auth'
import { Button } from '@/client/components/Button'
import { Input } from '@/client/components/Input'
import { MoneyInput } from '@/client/components/MoneyInput'
import { ConfirmDialog } from '@/client/components/ConfirmDialog'
import { useToast } from '@/client/components/Toast'
import { api, ApiError } from '@/client/api/client'

export function Settings() {
  const [params] = useSearchParams()
  const forceChange = params.get('forceChangePassword') === '1'

  const { data: settings } = useSettings()
  const saveSettings = useSaveSettings()
  const changePassword = useChangePassword()
  const { user, setUser, isAdmin } = useAuthStore()
  const toast = useToast()

  const [storeName, setStoreName] = useState('')
  const [phone, setPhone] = useState('')
  const [address, setAddress] = useState('')
  const [hours, setHours] = useState('')
  const [threshold, setThreshold] = useState(50)

  const [oldPw, setOldPw] = useState('')
  const [newPw, setNewPw] = useState('')
  const [newPw2, setNewPw2] = useState('')
  const [pwError, setPwError] = useState('')

  const fileRef = useRef<HTMLInputElement>(null)
  const [restoreFile, setRestoreFile] = useState<File | null>(null)
  const [restoring, setRestoring] = useState(false)

  useEffect(() => {
    if (!settings) return
    setStoreName(settings.storeName)
    setPhone(settings.storePhone ?? '')
    setAddress(settings.storeAddress ?? '')
    setHours(settings.businessHours ?? '')
    setThreshold(settings.lowBalanceThreshold)
  }, [settings])

  const submitSettings = async () => {
    try {
      await saveSettings.mutateAsync({
        storeName,
        storePhone: phone || null,
        storeAddress: address || null,
        businessHours: hours || null,
        lowBalanceThreshold: threshold,
      })
      toast.show('设置已保存')
    } catch (err) {
      toast.show(err instanceof ApiError ? err.message : '保存失败', 'error')
    }
  }

  const submitPassword = async () => {
    setPwError('')
    if (newPw.length < 6) return setPwError('新密码至少 6 位')
    if (newPw !== newPw2) return setPwError('两次输入的新密码不一致')
    try {
      await changePassword.mutateAsync({ oldPassword: oldPw, newPassword: newPw })
      if (user) setUser({ ...user, mustChangePassword: false })
      setOldPw('')
      setNewPw('')
      setNewPw2('')
      toast.show('密码已修改')
    } catch (err) {
      setPwError(err instanceof ApiError ? err.message : '修改失败')
    }
  }

  const downloadBackup = async () => {
    const token = useAuthStore.getState().token
    const res = await fetch('/api/backup', { headers: { authorization: `Bearer ${token}` } })
    if (!res.ok) return toast.show('备份失败', 'error')
    const blob = await res.blob()
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `massage-pos-backup-${Date.now()}.db`
    a.click()
    URL.revokeObjectURL(url)
    toast.show('备份文件已下载')
  }

  const doRestore = async () => {
    if (!restoreFile) return
    setRestoring(true)
    try {
      const form = new FormData()
      form.append('file', restoreFile)
      const res = await api.postForm<{ restored: boolean; message: string }>('/api/restore', form)
      toast.show(res.message)
    } catch (err) {
      toast.show(err instanceof ApiError ? err.message : '恢复失败', 'error')
    }
    setRestoring(false)
    setRestoreFile(null)
    if (fileRef.current) fileRef.current.value = ''
  }

  return (
    <div className="max-w-2xl space-y-6">
      <h1 className="text-xl font-medium">设置</h1>

      {forceChange && user?.mustChangePassword && (
        <div className="rounded-lg bg-amber-50 px-4 py-3 text-amber-800">
          当前仍在使用默认密码，请先修改密码后再使用系统
        </div>
      )}

      <section className="space-y-3 rounded-xl bg-white p-5 shadow-sm">
        <h2 className="font-medium">修改密码</h2>
        <Input label="原密码" type="password" value={oldPw} onChange={e => setOldPw(e.target.value)} />
        <Input label="新密码（至少 6 位）" type="password" value={newPw} onChange={e => setNewPw(e.target.value)} />
        <Input label="确认新密码" type="password" value={newPw2} onChange={e => setNewPw2(e.target.value)} />
        {pwError && <p className="text-sm text-rose-600">{pwError}</p>}
        <Button onClick={submitPassword} disabled={changePassword.isPending || !oldPw || !newPw}>
          {changePassword.isPending ? '修改中…' : '修改密码'}
        </Button>
      </section>

      {isAdmin() && (
        <>
          <section className="space-y-3 rounded-xl bg-white p-5 shadow-sm">
            <h2 className="font-medium">门店信息</h2>
            <Input label="门店名称" value={storeName} onChange={e => setStoreName(e.target.value)} />
            <Input label="联系电话" value={phone} onChange={e => setPhone(e.target.value)} />
            <Input label="门店地址" value={address} onChange={e => setAddress(e.target.value)} />
            <Input label="营业时间" value={hours} onChange={e => setHours(e.target.value)} />
            <MoneyInput label="余额预警阈值" value={threshold} onChange={setThreshold} />
            <p className="text-sm text-slate-400">会员余额低于此金额时，列表中会标为橙色</p>
            <Button onClick={submitSettings} disabled={saveSettings.isPending}>
              {saveSettings.isPending ? '保存中…' : '保存设置'}
            </Button>
          </section>

          <section className="space-y-3 rounded-xl bg-white p-5 shadow-sm">
            <h2 className="font-medium">数据备份</h2>
            <p className="text-sm text-slate-500">
              所有数据保存在本机单个文件里。建议定期备份并拷到 U 盘或网盘，防止电脑损坏丢失数据。
            </p>
            <Button variant="secondary" onClick={downloadBackup}>
              下载备份文件
            </Button>

            <div className="border-t border-slate-200 pt-3">
              <h3 className="mb-2 font-medium text-rose-700">恢复数据</h3>
              <p className="mb-2 text-sm text-slate-500">
                恢复会用备份文件覆盖当前所有数据。覆盖前系统会自动把当前数据另存一份。
              </p>
              <input
                ref={fileRef}
                type="file"
                accept=".db"
                className="text-sm"
                onChange={e => setRestoreFile(e.target.files?.[0] ?? null)}
              />
            </div>
          </section>
        </>
      )}

      <ConfirmDialog
        open={restoreFile !== null}
        title="恢复数据"
        danger
        confirmText="确认恢复"
        loading={restoring}
        message={`即将用「${restoreFile?.name ?? ''}」覆盖当前全部数据。\n当前数据会自动备份一份到数据目录。\n恢复后需要重启程序才能生效。`}
        onConfirm={doRestore}
        onCancel={() => {
          setRestoreFile(null)
          if (fileRef.current) fileRef.current.value = ''
        }}
      />
    </div>
  )
}
```

- [ ] **Step 5: 手工验证与类型检查**

Run: `bun run typecheck`
Expected: 无错误

浏览器逐页点一遍：概览四个数字对得上、项目能增删改、档位能改并在充值页生效、统计排行条形图正常、备份能下载。

- [ ] **Step 6: 提交**

```bash
git add src/client/pages/Dashboard.tsx src/client/pages/Services.tsx src/client/pages/Stats.tsx src/client/pages/Settings.tsx
git commit -m "feat: 概览、项目管理、统计与设置页"
```

---

## Stage 11：编译与验收

### Task 33: 编译单文件并实机验证

**Files:**
- Modify: `package.json`（如需调整构建脚本）
- Create: `README.md`

- [ ] **Step 1: 构建前端**

Run: `bun run build:client`
Expected: 生成 `src/client/dist/`，包含 `index.html` 与 `assets/`

- [ ] **Step 2: 以生产模式启动验证静态托管**

Run: `bun run src/server.ts`
浏览器打开 `http://localhost:3000`（不是 5173），确认：
- 登录页正常显示，样式加载正确
- 登录后刷新页面不出现 404（SPA 回落生效）
- 直接访问 `http://localhost:3000/members` 能正常进入而非 404

- [ ] **Step 3: 编译单文件**

Run: `bun run build`
Expected: 生成 `dist/massage-pos.exe`

**把 exe 拷到另一个空目录再运行**——这一步是真正的验证。有两处依赖打包时的资源内联，如果没生效，只有在原目录之外运行才会暴露：

**（1）`schema.sql` 未被内联** — 症状是启动即报找不到文件或建表失败。改为把 DDL 内联成 TS 常量：新建 `src/db/schema.ts`，内容为 `export const SCHEMA_SQL = \`<把 schema.sql 全文粘进来>\``，然后 `db/index.ts` 改成 `import { SCHEMA_SQL } from './schema'` + `db.run(SCHEMA_SQL)`，删掉 `.sql` 的 text 导入。

**（2）前端静态资源未被内联** — 症状是 API 能通但打开页面白屏/404，因为 `staticPlugin` 是运行时读磁盘目录，编译后那个目录不存在。改为用 `Bun.embeddedFiles` 之外最稳的办法：构建时把 dist 内容生成为一个 TS 模块再 import。

新建 `scripts/embed-client.ts`：

```ts
// scripts/embed-client.ts
// 把 vite 产物转成 TS 模块，让 bun build --compile 能把资源内联进二进制
import { readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

const DIST = join(import.meta.dir, '..', 'src', 'client', 'dist')
const OUT = join(import.meta.dir, '..', 'src', 'client', 'embedded.ts')

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap(name => {
    const full = join(dir, name)
    return statSync(full).isDirectory() ? walk(full) : [full]
  })

const files = walk(DIST)
const entries: string[] = []

for (const full of files) {
  const rel = relative(DIST, full).replace(/\\/g, '/')
  const bytes = new Uint8Array(await Bun.file(full).arrayBuffer())
  const b64 = Buffer.from(bytes).toString('base64')
  entries.push(`  ${JSON.stringify('/' + rel)}: '${b64}',`)
}

const src = `// 自动生成，请勿手改。由 scripts/embed-client.ts 生成。
const B64: Record<string, string> = {
${entries.join('\n')}
}

const MIME: Record<string, string> = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  ico: 'image/x-icon',
  woff2: 'font/woff2',
}

const cache = new Map<string, Uint8Array>()

function bytesOf(path: string): Uint8Array | null {
  const b64 = B64[path]
  if (!b64) return null
  let hit = cache.get(path)
  if (!hit) {
    hit = new Uint8Array(Buffer.from(b64, 'base64'))
    cache.set(path, hit)
  }
  return hit
}

/** 取内联的静态资源。未命中返回 null，由调用方回落 index.html。 */
export function embeddedResponse(path: string): Response | null {
  const bytes = bytesOf(path)
  if (!bytes) return null
  const ext = path.split('.').pop() ?? ''
  return new Response(bytes, {
    headers: { 'content-type': MIME[ext] ?? 'application/octet-stream' },
  })
}

export const hasEmbedded = Object.keys(B64).length > 0
`

await Bun.write(OUT, src)
console.log(`已内联 ${files.length} 个前端文件 → src/client/embedded.ts`)
```

`server.ts` 的静态托管段相应改为：

```ts
import { embeddedResponse, hasEmbedded } from '@/client/embedded'

// …路由挂载之后
if (hasEmbedded) {
  app.get('/*', ({ path, set }) => {
    if (path.startsWith('/api')) {
      set.status = 404
      return { success: false, error: { code: 'NOT_FOUND', message: '接口不存在' } }
    }
    // 命中静态资源直接返回，否则回落 index.html 交前端路由
    return embeddedResponse(path) ?? embeddedResponse('/index.html')!
  })
}
```

`package.json` 的 build 脚本插入生成步骤：

```json
"build": "bun run build:client && bun run scripts/embed-client.ts && bun build ./src/server.ts --compile --minify --target=bun-windows-x64 --outfile ./dist/massage-pos.exe"
```

并把 `src/client/embedded.ts` 加进 `.gitignore`（生成产物，不入库）。开发模式下该文件不存在，所以 `server.ts` 用动态判断而非硬依赖——若 typecheck 因文件缺失报错，先跑一次 `bun run build:client && bun run scripts/embed-client.ts` 生成占位。

- [ ] **Step 4: 实机验收**

在空目录运行 `dist/massage-pos.exe`，按以下清单逐项验证：

| # | 验收项 | 期望 |
|---|---|---|
| 1 | 双击运行 | 控制台打印访问地址与首次运行提示，同级生成 `data/store.db` |
| 2 | 打开 `localhost:3000` | 进入登录页 |
| 3 | `admin/admin123` 登录 | 强制跳转设置页要求改密码 |
| 4 | 改密码后 | 可正常进入其他页面 |
| 5 | 新增会员 | 卡号自动生成，出现在列表 |
| 6 | 充 500 送 80 | 余额 580，充值记录一条 |
| 7 | 划卡消费 128 | 余额 452，订单记录一条，概览「服务流水」+128 而「营收」不变 |
| 8 | 散客现金消费 168 | 概览「营收」+168 |
| 9 | 余额不足时划卡 | 确认按钮禁用，提示金额准确，出现「去充值」 |
| 10 | 撤销当日消费 | 余额回补，记录显示删除线 |
| 11 | 撤销已消费过的充值 | 若余额不足则明确拒绝并说明差额 |
| 12 | 改项目价格 | 历史订单金额不变，新订单用新价 |
| 13 | 改充值档位 | 充值页档位同步更新 |
| 14 | 会员详情流水 | 逐行「变动前 + 变动 = 变动后」，末行等于当前余额 |
| 15 | 下载备份 | 得到 `.db` 文件，可用 SQLite 工具打开 |
| 16 | 用备份恢复 | 提示重启生效，数据目录多出 `store.backup.*.db` |
| 17 | 建 staff 账号后以其登录 | 看不到项目管理/设置入口，记录页无撤销按钮 |
| 18 | 关闭程序再启动 | 数据仍在，不重复插种子数据 |

第 17 项需要手工建 staff 账号（第一版无账号管理界面），用以下命令：

```bash
bun -e "
const { Database } = require('bun:sqlite');
const db = new Database('./data/store.db');
const hash = await Bun.password.hash('qt123456', { algorithm: 'bcrypt', cost: 10 });
db.run(\`INSERT INTO admins (username, password_hash, display_name, role) VALUES ('qt', ?, '前台小李', 'staff')\`, [hash]);
console.log('staff 账号已创建：qt / qt123456');
"
```

- [ ] **Step 5: 编写 README**

```markdown
# 按摩店会员收银管理系统

单文件可执行的门店收银系统。会员充值、划卡消费、散客收银、当日撤销、营业统计。

## 运行

双击 `massage-pos.exe`，浏览器打开 `http://localhost:3000`。

首次运行默认账号 `admin / admin123`，登录后会要求立即修改密码。

数据保存在可执行文件同级的 `data/store.db`。**请定期用「设置 → 下载备份文件」备份并拷到别的地方。**

## 开发

```bash
bun install
bun run dev:server    # 后端 :3000
bun run dev:client    # 前端 :5173（代理 /api 到后端）
bun test              # 单元测试
bun run typecheck     # 类型检查
bun run build         # 编译 dist/massage-pos.exe
```

## 几个约定

- **金额一律用整数分存储**，避免浮点误差。`src/lib/money.ts` 负责边界转换，API 出入口用元
- **营收 = 充值实付 + 非余额支付订单实收**。划卡消费扣的是充值时已收的钱，计入会重复记账，单列为「服务流水」
- **撤销限当天、限店长**。「当天」按本地自然日算，晚 11 点的单次日早上不可撤
- **价格与名称在订单明细里存快照**，改价改名不影响历史记录
- 服务只绑 `127.0.0.1`，仅本机可访问

## 权限

| 角色 | 可做 |
|---|---|
| admin（店长） | 全部功能，含撤销、改项目、改设置、备份恢复 |
| staff（前台） | 收银、充值、会员管理、查记录 |

第一版无账号管理界面，新增 staff 账号需直接操作数据库（见 `docs/superpowers/plans/` 里的验收步骤）。
```

- [ ] **Step 6: 全量回归**

Run: `bun test && bun run typecheck`
Expected: 全部 PASS

- [ ] **Step 7: 提交**

```bash
git add README.md package.json
git commit -m "docs: README 与构建验收"
```

---

## 自查记录

写完后对照 spec 逐节核对的结果：

**已覆盖：** 认证与改密（Task 11/20）、会员 CRUD 与搜索与软删除（12/21/30）、固定档位充值与自定义金额（13/14/29）、三种收银场景（15/28）、当日撤销与余额约束（16/22/31）、项目管理与改价快照（13/21/32）、今日概览与项目排行（17/22/32）、门店设置与备份恢复（18/23/32）、金额整数分（2）、营收口径（17）、并发与事务（15）、错误码与状态映射（4/19）、单文件编译（33）。

**写计划过程中发现并修正的五处问题：**

1. **`orders` 表补两条 CHECK** — `pay_cents <= total_cents` 与 `pay_method != '余额' OR member_id IS NOT NULL`，把「实收不得高于原价」「散客不能刷余额」下沉到数据库。`recharges` 同理加了 `total_cents = pay_cents + gift_cents`，`balance_logs` 加了 `after_cents = before_cents + change_cents`——账目自洽性由数据库兜底，代码算错直接插入失败。

2. **DTO 映射集中到 `src/routes/dto.ts`** — 会员详情要返回充值与订单摘要，若映射函数放在各自的 route 文件里，`member.route.ts` 导入它们会形成循环依赖。

3. **`replaceRechargePlans` 改为停用旧档位而非删除** — `recharges.plan_id` 外键引用历史档位，物理删除会断裂外键。spec 只说「覆盖式保存」，未指明实现方式。

4. **前端静态资源需要显式内联进二进制** — spec 说「前端静态资源用 Bun 的 embed 能力打进二进制」，但 `staticPlugin` 是运行时读磁盘目录，编译后那个目录不存在，API 能通而页面白屏。Task 33 给了构建期生成 `embedded.ts` 的具体方案，并要求把 exe 拷到空目录运行才算验证通过。

5. **搜索框空输入时不能传 `pageSize: 0`** — 路由 schema 限定 `pageSize ≥ 1`，传 0 会被 422 拒掉。`useMembers` 加了 `enabled` 参数，未输入时不发请求。

**spec 未展开、本计划做的补充决定：**

- 会员卡号序号取「当日已建会员数 + 1」，订单/充值单号取「近 60 秒内单数 + 1」，唯一性由 UNIQUE 约束兜底
- 撤销会员付现单只回滚消费统计、不写 `balance_logs`（无余额变动，写流水会让链式校验失败）
- 恢复数据后提示重启而非热重载连接——旧连接指向被覆盖的文件，行为不可预期
- 第一版不做账号管理界面，新增 staff 账号走数据库脚本（已写进 README 与验收步骤）
