# 按摩店会员收银管理系统 — 设计文档

> **业态**：按摩店（单店）
> **技术栈**：Bun + Elysia + React 19 + TailwindCSS 4 + SQLite（`bun:sqlite`）
> **交付形态**：单一可执行文件（`bun build --compile`）
> **日期**：2026-08-11

---

## 一、范围与决策

本文档整合 `doc/设计文档系统初版1.md` 与 `doc/设计文档系统初版2.md`，取前者的表结构与功能分级、后者的金额拆分与快照审计思路，收敛为一个可实施的单业态版本。

### 1.1 已确定的决策

| 决策项 | 结论 |
|---|---|
| 业态 | 先做按摩店一种，做透后再扩展 |
| 技师管理 | 第一版不做（无技师档案、无提成） |
| 充值赠送 | 固定档位预设，收银时选择档位 |
| 表结构基础 | 采用文档1方案：余额在会员表，充值/订单分表 + `balance_logs` 流水 |
| 小票打印 | 不做 |
| 收银场景 | 会员划卡扣余额、散客现金收银、当日撤销；不做混合支付 |
| 账号与部署 | 多账号（admin/staff）+ 单机部署 |
| 代码架构 | 经典分层 SPA + 手写共享类型（不用 Eden Treaty） |

### 1.2 功能范围

包含：管理员登录与改密、会员增删改查与详情、固定档位充值、收银扣款、散客收银、当日撤销、项目管理、充值档位管理、消费/充值记录查询、会员余额流水、今日概览、项目消费排行、门店设置、数据备份与恢复。

不包含（后续阶段）：技师管理、混合支付、小票打印、会员等级与折扣、会员标签、营收趋势图表、会员消费排行、Excel 导入导出、操作日志表、局域网多设备访问。

### 1.3 界面与预置数据

- 桌面端鼠标键盘操作，最小适配 1366×768，收银按钮放大便于快速点选
- 预置项目：足疗 ¥60（60 分钟）、全身按摩 ¥128（90 分钟）、精油开背 ¥168（60 分钟）
- 预置充值档位：充 300 送 30、充 500 送 80、充 1000 送 200

---

## 二、架构与目录

```
massage-pos/
├── src/
│   ├── server.ts              入口：建库、挂路由、静态资源、监听 3000
│   ├── db/
│   │   ├── index.ts           连接 + PRAGMA + 迁移执行
│   │   ├── schema.sql         建表 DDL
│   │   └── seed.ts            首次启动预置数据
│   ├── services/              业务逻辑，事务边界，不认识 HTTP
│   │   ├── member.service.ts
│   │   ├── recharge.service.ts
│   │   ├── order.service.ts
│   │   ├── service.service.ts
│   │   └── stats.service.ts
│   ├── routes/                参数校验 + 调 service + 组装响应
│   │   ├── auth.route.ts
│   │   ├── member.route.ts
│   │   ├── recharge.route.ts
│   │   ├── order.route.ts
│   │   ├── service.route.ts
│   │   ├── stats.route.ts
│   │   └── settings.route.ts
│   ├── lib/
│   │   ├── auth.ts            JWT 签发校验、密码哈希、权限守卫
│   │   ├── errors.ts          BizError + 统一错误处理
│   │   ├── money.ts           元 / 分转换与格式化
│   │   ├── date.ts            本地自然日边界计算
│   │   └── no-gen.ts          卡号 / 订单号 / 充值号生成
│   ├── client/
│   │   ├── main.tsx
│   │   ├── api/               请求封装 + React Query hooks
│   │   ├── pages/
│   │   ├── components/
│   │   └── store/auth.ts      Zustand 存登录态
│   └── shared/types.ts        前后端共用 DTO 类型
└── data/store.db              运行时数据库
```

依赖方向单向：`routes → services → db`。service 层不 import Elysia，因此扣款、撤销等逻辑可用内存库直接单测，无需启动 HTTP 服务。

---

## 三、数据库设计

### 3.1 两处关键设计决定

**金额一律用整数分（INTEGER）存储。** SQLite 无真正的 DECIMAL 类型，声明为 `DECIMAL` 仍按 REAL 存为浮点数。浮点运算会产生误差（`0.1 + 0.2 = 0.30000000000000004`、`168.7 - 68.7 = 100.00000000000001`），逐笔累加后会出现无法追查的「余额差 1 分」，且 `CHECK(balance >= 0)` 约束可能因误差误判。改用整数分：`¥168.00` 存 `16800`。SQLite 的 INTEGER 为 64 位，量级足够。`lib/money.ts` 负责边界转换，数据库与 service 层内部全程整数，仅在 API 出入口与前端交换「元」。字段命名统一带 `_cents` 后缀以防混用。

**营收按实收现金流统计。** 会员划卡消费扣减的是充值时已收的钱，若营收同时计充值与划卡消费，同一笔钱会被记两次。定义如下：

- `今日营收 = 今日充值实付 + 今日非余额支付订单实收`
- `今日服务流水 = 今日所有订单实收`（含划卡）

首页展示四个指标：今日营收、今日服务流水、今日订单数、今日新增会员。

### 3.2 相对初版文档的调整

| 调整 | 原因 |
|---|---|
| 删除 `member_levels` 表 | 会员等级属后续阶段 |
| 删除 `categories` 表 | 单店按摩项目约十个，`services.sort_order` 排序足够，不值得额外表与管理界面 |
| 删除 `operation_logs` 表 | 撤销行为已在 `balance_logs` 留痕 |
| 删除文档2 的 `member_cards` 表 | 单店会员与卡 1:1，余额直接放会员表 |
| 不设 `orders.order_type` | 冗余字段。`member_id IS NULL` 即散客，`pay_method = '余额'` 即划卡，两字段可推导且能自然表达「会员付现」场景 |
| 移除 `settings` 的小票字段 | 不做打印 |
| 新增 `recharge_plans` 表 | 支撑固定充值档位 |
| 新增 `recharges.recharge_no` | 与订单号一致，便于对账引用 |

### 3.3 表结构 DDL

```sql
PRAGMA journal_mode = WAL;      -- 读写不互斥
PRAGMA busy_timeout = 5000;     -- 锁等待 5 秒，避免立即 SQLITE_BUSY
PRAGMA foreign_keys = ON;

-- 管理员
CREATE TABLE admins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'staff' CHECK(role IN ('admin','staff')),
  must_change_password INTEGER NOT NULL DEFAULT 0,
  status INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);

-- 门店设置（单行）
CREATE TABLE settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  store_name TEXT NOT NULL DEFAULT '按摩养生馆',
  store_phone TEXT,
  store_address TEXT,
  business_hours TEXT DEFAULT '10:00-23:00',
  low_balance_threshold_cents INTEGER NOT NULL DEFAULT 5000
);

-- 会员
CREATE TABLE members (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  card_no TEXT UNIQUE NOT NULL,                      -- M202608110001
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  gender TEXT NOT NULL DEFAULT '未知' CHECK(gender IN ('男','女','未知')),
  birthday TEXT,
  balance_cents INTEGER NOT NULL DEFAULT 0 CHECK(balance_cents >= 0),
  total_recharge_cents INTEGER NOT NULL DEFAULT 0,   -- 累计实付，不含赠送
  total_consume_cents INTEGER NOT NULL DEFAULT 0,
  consume_count INTEGER NOT NULL DEFAULT 0,
  remark TEXT,
  deleted_at INTEGER,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE UNIQUE INDEX idx_members_phone_active
  ON members(phone) WHERE deleted_at IS NULL;        -- 删除后手机号可复用
CREATE INDEX idx_members_name ON members(name);

-- 服务项目
CREATE TABLE services (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  price_cents INTEGER NOT NULL CHECK(price_cents > 0),
  duration_minutes INTEGER,                          -- 展示用
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_enabled INTEGER NOT NULL DEFAULT 1,
  deleted_at INTEGER,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);

-- 充值档位
CREATE TABLE recharge_plans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  pay_cents INTEGER NOT NULL CHECK(pay_cents > 0),
  gift_cents INTEGER NOT NULL DEFAULT 0 CHECK(gift_cents >= 0),
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_enabled INTEGER NOT NULL DEFAULT 1
);

-- 充值记录
CREATE TABLE recharges (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  recharge_no TEXT UNIQUE NOT NULL,                  -- R202608111430001
  member_id INTEGER NOT NULL,
  plan_id INTEGER,                                   -- NULL = 自定义金额
  pay_cents INTEGER NOT NULL,                        -- 顾客实付，计营收
  gift_cents INTEGER NOT NULL DEFAULT 0,             -- 赠送，营销成本
  total_cents INTEGER NOT NULL,                      -- 到账 = pay + gift
  pay_method TEXT NOT NULL
    CHECK(pay_method IN ('现金','微信','支付宝','银行卡','其他')),
  status TEXT NOT NULL DEFAULT 'completed'
    CHECK(status IN ('completed','cancelled')),
  cancelled_at INTEGER,
  cancelled_by INTEGER,
  remark TEXT,
  operator_id INTEGER NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  FOREIGN KEY (member_id) REFERENCES members(id),
  FOREIGN KEY (operator_id) REFERENCES admins(id),
  FOREIGN KEY (cancelled_by) REFERENCES admins(id),
  FOREIGN KEY (plan_id) REFERENCES recharge_plans(id)
);
CREATE INDEX idx_recharges_member ON recharges(member_id, created_at DESC);
CREATE INDEX idx_recharges_created ON recharges(created_at DESC);

-- 消费订单
CREATE TABLE orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_no TEXT UNIQUE NOT NULL,                     -- O202608111430001
  member_id INTEGER,                                 -- NULL = 散客
  member_name TEXT,                                  -- 快照
  total_cents INTEGER NOT NULL,                      -- 项目原价合计
  pay_cents INTEGER NOT NULL,                        -- 实收，可低于原价（抹零）
  pay_method TEXT NOT NULL
    CHECK(pay_method IN ('余额','现金','微信','支付宝','银行卡','其他')),
  balance_after_cents INTEGER,                       -- 划卡单：扣后余额快照
  status TEXT NOT NULL DEFAULT 'completed'
    CHECK(status IN ('completed','cancelled')),
  cancelled_at INTEGER,
  cancelled_by INTEGER,
  remark TEXT,
  operator_id INTEGER NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  CHECK (pay_cents >= 0 AND pay_cents <= total_cents),
  CHECK (pay_method != '余额' OR member_id IS NOT NULL),   -- 散客不可用余额
  FOREIGN KEY (member_id) REFERENCES members(id),
  FOREIGN KEY (operator_id) REFERENCES admins(id),
  FOREIGN KEY (cancelled_by) REFERENCES admins(id)
);
CREATE INDEX idx_orders_member ON orders(member_id, created_at DESC);
CREATE INDEX idx_orders_created ON orders(created_at DESC);

-- 订单明细
CREATE TABLE order_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL,
  service_id INTEGER,                                -- 项目删除后置 NULL
  service_name TEXT NOT NULL,                        -- 快照，防改名
  price_cents INTEGER NOT NULL,                      -- 快照，防改价
  quantity INTEGER NOT NULL DEFAULT 1 CHECK(quantity > 0),
  subtotal_cents INTEGER NOT NULL,
  FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
  FOREIGN KEY (service_id) REFERENCES services(id)
);
CREATE INDEX idx_order_items_order ON order_items(order_id);
CREATE INDEX idx_order_items_service ON order_items(service_id);

-- 余额变动流水
CREATE TABLE balance_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  member_id INTEGER NOT NULL,
  type TEXT NOT NULL
    CHECK(type IN ('recharge','consume','recharge_cancel','order_cancel')),
  change_cents INTEGER NOT NULL,                     -- 正 = 增，负 = 减
  before_cents INTEGER NOT NULL,
  after_cents INTEGER NOT NULL,
  related_type TEXT CHECK(related_type IN ('recharge','order')),
  related_id INTEGER,
  remark TEXT,
  operator_id INTEGER NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  FOREIGN KEY (member_id) REFERENCES members(id),
  FOREIGN KEY (operator_id) REFERENCES admins(id)
);
CREATE INDEX idx_balance_logs_member ON balance_logs(member_id, created_at DESC);
```

### 3.4 审计与快照机制

- **价格快照**：`order_items` 冗余 `service_name` 与 `price_cents`。项目改价或改名后，历史订单金额与名称不变，报表不会被追溯篡改。
- **余额快照**：`orders.balance_after_cents` 记录扣款那一刻的余额。核对时按时间排列该会员流水，上一笔 `after` 加本笔 `change` 应等于本笔 `after`；对不上即说明存在并发问题或数据被直接改动。
- **软删除**：会员与项目均用 `deleted_at` 软删除，历史记录始终可读。手机号唯一索引限定 `deleted_at IS NULL`，删除后号码可重新办卡。
- **累计口径**：`total_recharge_cents` 只累加实付，不含赠送，反映会员真实付费额。

---

## 四、核心业务逻辑

### 4.1 三种收银场景

`order_type` 字段不存在，场景由两个字段推导：

| 场景 | `member_id` | `pay_method` | 动余额 | 计营收 |
|---|---|---|---|---|
| 会员划卡 | 有 | `余额` | 扣减 | 否（充值时已收） |
| 会员付现 | 有 | 现金/微信等 | 不动 | 是 |
| 散客付现 | NULL | 现金/微信等 | 不动 | 是 |

### 4.2 并发与事务

单机也会同时打开多个浏览器标签，扣款必须防并发。三层保护：

1. **PRAGMA**：WAL 模式让读写不互斥，`busy_timeout = 5000` 让锁冲突等待而非立即失败。
2. **IMMEDIATE 事务**：所有写事务以 IMMEDIATE 开启，一开始即取写锁，避免 DEFERRED 事务升级锁时撞 `SQLITE_BUSY`。`bun:sqlite` 的 transaction API 对齐 better-sqlite3，实现时先验证 `tx.immediate()` 调用形式可用。
3. **条件原子 UPDATE**：扣款不用「先查余额再减」，而将判断与扣减合并为一条语句：

```ts
const res = db.query(
  `UPDATE members
      SET balance_cents = balance_cents - $amt,
          total_consume_cents = total_consume_cents + $amt,
          consume_count = consume_count + 1,
          updated_at = unixepoch()
    WHERE id = $id AND deleted_at IS NULL AND balance_cents >= $amt`
).run({ $amt: payCents, $id: memberId })

if (res.changes === 0) throw balanceError(memberId, payCents)
```

`changes === 0` 时再查会员状态，区分「余额不足」与「会员已删除」，返回精确提示。两个标签同时提交也不可能扣成负数。

### 4.3 会员划卡消费

```ts
export const createMemberOrder = (input: CreateOrderInput, operatorId: number) =>
  db.transaction(() => {
    // 1. 从库中取当前价快照出明细，不信前端传的价格
    const items = input.items.map(it => {
      const svc = queryEnabledService(it.serviceId)
      if (!svc) throw new BizError('SERVICE_UNAVAILABLE', `项目已下架`)
      return {
        serviceId: svc.id,
        serviceName: svc.name,
        priceCents: svc.price_cents,
        quantity: it.quantity,
        subtotalCents: svc.price_cents * it.quantity,
      }
    })

    const totalCents = items.reduce((s, i) => s + i.subtotalCents, 0)
    const payCents = input.payCents ?? totalCents
    if (payCents < 0 || payCents > totalCents)
      throw new BizError('INVALID_PAY_AMOUNT', '实收金额不合法')

    // 2. 原子扣款
    const before = getBalanceOrThrow(input.memberId)
    const res = deductBalance(input.memberId, payCents)
    if (res.changes === 0) throw balanceError(input.memberId, payCents)
    const after = before - payCents

    // 3. 写订单 + 明细 + 流水
    const order = insertOrder({ ..., payMethod: '余额', balanceAfterCents: after })
    items.forEach(i => insertOrderItem(order.id, i))
    insertBalanceLog({
      type: 'consume', changeCents: -payCents,
      beforeCents: before, afterCents: after,
      relatedType: 'order', relatedId: order.id, operatorId,
    })

    return { orderNo: order.order_no, balanceAfterCents: after }
  }).immediate()
```

**价格一律以数据库为准。** 前端提交的 `serviceName`、`price` 仅用于界面回显，不参与计算，否则伪造请求即可低价消费。实收金额允许收银员改低（抹零、优惠），差额记为优惠；不允许改高或为负。

散客单流程相同，跳过扣款与流水，`member_id` 为 NULL、`pay_method` 为现金类。会员付现走同一路径但保留 `member_id`，便于在会员详情看到全部到店记录。

**会员累计字段的口径**：`total_consume_cents` 与 `consume_count` 统计该会员的**全部消费**，含付现单，反映真实到店贡献。因此扣余额与累加消费统计是两件事，需分开处理：

- 划卡单：一条 UPDATE 同时扣余额并累加消费统计（即 4.2 的条件 UPDATE）
- 会员付现单：仅累加消费统计，不动余额
- 散客单：无会员，不涉及

撤销时按同样口径反向回滚：撤划卡单退余额并回滚消费统计；撤会员付现单仅回滚消费统计，不产生 `balance_logs`（无余额变动）；撤散客单仅将 `status` 置 `cancelled`。

### 4.4 充值

档位充值的 `pay_cents`、`gift_cents` 从 `recharge_plans` 读取，不接受前端传值；自定义金额充值 `plan_id = NULL`、`gift_cents = 0`。事务内四步：余额增加 `total_cents`、`total_recharge_cents` 累加 `pay_cents`（不含赠送）、写 `recharges`、写 `balance_logs`。

### 4.5 当日撤销

**权限**：仅 `admin` 可撤销。前台点错需由店主操作，以角色实现文档1「需管理员密码确认」的意图。

**时间窗**：仅当天的记录可撤销。「当天」按**本地自然日**判定（00:00 至次日 00:00），非「24 小时内」——晚 11 点的单次日早上不可撤，符合按天对账习惯。时间戳以 UTC 秒存储，需 `lib/date.ts` 的 `startOfLocalDay()` 换算，此处易错，单独覆盖测试。

**撤销充值的余额约束**：会员充 500 送 80（到账 580），随后消费 200（余额 380），此时撤销需退回 580，超过当前余额。规则为**余额不足时禁止撤销**，提示「该会员余额不足，无法撤销此笔充值（需退回 ¥580.00，当前余额 ¥380.00）」。同样以条件 UPDATE 保证余额不会为负。

**撤销动作统一四步**：原记录 `status` 置 `cancelled` 并记录 `cancelled_at` / `cancelled_by`；反向调整余额；回滚会员累计字段（`total_consume_cents`、`consume_count` 或 `total_recharge_cents`）；写一条 `recharge_cancel` / `order_cancel` 流水。原记录不物理删除，列表中以删除线展示，账目可追溯。已撤销的记录不可重复撤销。

### 4.6 统计口径

```sql
-- 今日营收 = 充值实付 + 非余额支付订单实收
SELECT
  (SELECT COALESCE(SUM(pay_cents),0) FROM recharges
    WHERE status='completed' AND created_at >= :dayStart AND created_at < :dayEnd)
  + (SELECT COALESCE(SUM(pay_cents),0) FROM orders
    WHERE status='completed' AND pay_method != '余额'
      AND created_at >= :dayStart AND created_at < :dayEnd) AS revenue_cents;
```

所有统计查询一律附带 `status = 'completed'`，撤销记录不计入。项目排行按 `order_items` 聚合并 join `orders` 过滤已撤销单。

---

## 五、API 设计

### 5.1 响应格式

```ts
{ success: true, data: T }
{ success: false, error: { code: 'BALANCE_NOT_ENOUGH', message: '余额不足，请先充值' } }
```

金额出入口统一为**元**（number，两位小数），`routes` 层负责与内部「分」互转，前端不接触分。

### 5.2 接口清单

| 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|
| POST | `/api/auth/login` | 公开 | 返回 JWT（7 天）+ 用户信息 + `mustChangePassword` |
| GET | `/api/auth/me` | 登录 | 当前用户 |
| POST | `/api/auth/password` | 登录 | 改自己密码（校验旧密码） |
| GET | `/api/members` | 登录 | 分页 + `q` 模糊搜索（姓名/手机/卡号）+ `lowBalance` 筛选 |
| POST | `/api/members` | 登录 | 新建会员，自动生成卡号 |
| GET | `/api/members/:id` | 登录 | 详情（余额、累计、最近充值/消费） |
| PUT | `/api/members/:id` | 登录 | 改资料（手机号查重排除已删会员） |
| DELETE | `/api/members/:id` | admin | 软删除；余额 > 0 时返回需二次确认标记 |
| GET | `/api/members/:id/logs` | 登录 | 余额变动流水，分页 |
| GET | `/api/services` | 登录 | 项目列表，`includeDisabled` 可选 |
| POST | `/api/services` | admin | 新建项目 |
| PUT | `/api/services/:id` | admin | 修改项目 |
| DELETE | `/api/services/:id` | admin | 软删除 |
| GET | `/api/recharge-plans` | 登录 | 充值档位列表 |
| PUT | `/api/recharge-plans` | admin | 覆盖式保存档位 |
| POST | `/api/recharges` | 登录 | 充值（`planId` 或 `customAmount`） |
| GET | `/api/recharges` | 登录 | 记录查询：日期区间、会员、支付方式、状态 |
| POST | `/api/recharges/:id/cancel` | admin | 当日撤销 |
| POST | `/api/orders` | 登录 | 收银下单 |
| GET | `/api/orders` | 登录 | 订单查询：日期区间、会员、支付方式、状态 |
| GET | `/api/orders/:id` | 登录 | 订单详情含明细 |
| POST | `/api/orders/:id/cancel` | admin | 当日撤销 |
| GET | `/api/stats/today` | 登录 | 首页四项指标 |
| GET | `/api/stats/services` | 登录 | 项目消费排行（次数、金额） |
| GET | `/api/settings` | 登录 | 门店设置 |
| PUT | `/api/settings` | admin | 修改设置 |
| GET | `/api/backup` | admin | 下载 `.db` 备份 |
| POST | `/api/restore` | admin | 上传 `.db` 恢复（先自动备份当前库） |

### 5.3 校验与错误处理

请求体用 Elysia 的 `t` schema 校验，不合法直接 422，不进入 service 层。JWT 置于 `Authorization: Bearer`，在 `onBeforeHandle` 统一校验，`requireAdmin` 作为可复用守卫。

业务异常统一抛 `BizError(code, message)`，全局 `onError` 转换为失败响应并映射状态码：400 业务错误、401 未登录、403 越权、404 不存在、422 参数错误、500 兜底。500 仅在服务端打印完整堆栈，返回前端「系统繁忙，请重试」，不泄露内部信息。

---

## 六、前端设计

固定左侧导航 + 右侧内容区。导航按使用频率排列：**收银台 / 充值 / 会员 / 记录 / 项目 / 统计 / 设置**。`staff` 角色隐藏「项目」「设置」入口，记录页不显示撤销按钮。

```
pages/
  Login.tsx                登录（首次登录强制改密码）
  Dashboard.tsx            今日概览：四项指标 + 今日订单列表
  Checkout.tsx             收银台（核心）
  Recharge.tsx             充值（核心）
  members/List.tsx         会员列表（搜索、余额预警标记）
  members/Detail.tsx       会员详情 + 充值/消费/流水三个 tab
  members/Form.tsx         新增/编辑（Modal）
  records/Orders.tsx       消费记录（筛选、撤销）
  records/Recharges.tsx    充值记录（筛选、撤销）
  Services.tsx             项目管理 + 充值档位管理
  Stats.tsx                项目消费排行
  Settings.tsx             门店信息 + 备份恢复 + 改密码
```

### 6.1 收银台布局

单屏完成，不跳页：

```
┌── 左：选客人 ──────────┬── 右：选项目 ─────────────┐
│ [搜索 姓名/手机/卡号 ] │  足疗          ¥60  60分钟 │
│                        │  全身按摩     ¥128  90分钟 │
│ ┌ 张三  138****8888 ┐  │  精油开背     ¥168  60分钟 │
│ │ 余额 ¥380.00      │  │  ...                       │
│ └───────────────────┘  │  （大按钮网格，点击加入）  │
│ [ 或：散客消费 ]       │                            │
├────────────────────────┴────────────────────────────┤
│ 已选：足疗 ×1 ¥60   全身按摩 ×1 ¥128    合计 ¥188  │
│ 实收 [ 188.00 ]  支付方式 (余额|现金|微信|支付宝)   │
│ 备注 [        ]              [ 确认收银 ]           │
└─────────────────────────────────────────────────────┘
```

交互要点：

- 搜索框自动聚焦，输入防抖 300ms，回车选中唯一结果，支持全键盘操作
- 选中会员后默认支付方式为「余额」；余额不足时该选项禁用并提示「余额 ¥380.00，不足 ¥188.00 请先充值或改现金」，旁附「去充值」按钮携带该会员跳转充值页
- 未选会员即散客，支付方式中无「余额」
- 实收金额可下调（抹零），高于合计时报错，差额实时显示为「优惠 ¥8.00」
- 确认按钮点击后立即禁用至请求返回，防连点重复扣款；成功后展示结果条（订单号、实收、扣后余额），3 秒后自动清空进入下一单

### 6.2 充值交互

选会员 → 点击档位卡片（`充500 送80 → 到账580`）或填写自定义金额 → 选支付方式 → 确认。确认前显示「充值后余额 ¥960.00」供收银员与顾客核对。同样做防连点处理。

### 6.3 前端约定

- **React Query** 管理服务端状态，key 形如 `['members', params]`、`['stats','today']`；充值/收银成功后 `invalidateQueries` 相关 key，余额自动刷新
- **Zustand** 仅存 token 与当前用户；401 响应统一清 token 并跳转登录
- 金额显示统一走 `formatYuan()`，输入使用受限 number input（两位小数）
- 表单校验前后端各做一遍：手机号 11 位、姓名非空、金额 > 0
- 组件控制在单文件 200 行内；`MemberSearchInput`、`ServiceGrid`、`MoneyInput`、`ConfirmDialog`、`DateRangePicker` 抽为公共组件

---

## 七、测试策略

service 层不依赖 HTTP，用 `bun test` 配内存库直接测试。每个用例前以同一份 `schema.sql` 建库并插入最小种子数据，测后丢弃，用例间不共享状态。

### 7.1 必测场景

| 场景 | 断言 |
|---|---|
| 正常划卡消费 | 余额准确减少；订单、明细、流水各一条；`balance_after` 与余额一致 |
| 余额恰好等于消费额 | 允许扣款，余额归零 |
| 余额不足 1 分 | 抛 `BALANCE_NOT_ENOUGH`，余额与记录均不变 |
| 并发两笔扣款（余额仅够一笔） | 一成一败，余额不为负 |
| 充 500 送 80 | 余额 +580，`total_recharge_cents` 仅 +500 |
| 消费后撤销充值（余额不足退回） | 抛错，充值单仍为 completed，余额不变 |
| 撤销划卡单 | 余额回补；`consume_count`、`total_consume_cents` 回滚；原单标 cancelled；新增一条 `order_cancel` 流水 |
| 会员付现单 | 余额不变；消费统计累加；无 `balance_logs` 记录 |
| 撤销会员付现单 | 余额不变；消费统计回滚；不产生 `balance_logs` |
| 重复撤销 | 第二次抛错 |
| 撤销昨日记录 | 抛错（跨自然日判定） |
| 项目改价后查历史订单 | 明细仍为旧价，订单总额不变 |
| 项目下架后下单 | 抛 `SERVICE_UNAVAILABLE` |
| 前端提交伪造价格 | 按库中价格计算，请求内价格被忽略 |
| 流水链完整性 | 连续操作后逐条 `before + change === after`，末条 `after === members.balance_cents` |
| 统计口径 | 划卡消费不计营收；会员付现计入；撤销单不计入 |
| 金额转换 | `yuanToCents(0.1+0.2)`、`168.7` 等易错值往返无误差 |
| 软删除会员手机号复用 | 删除后同号可重新建会员 |

### 7.2 路由层测试

用 Elysia 的 `app.handle()` 发送模拟请求，覆盖鉴权（无 token 401、staff 撤销 403）与参数校验（负数金额 422）。

前端第一版不写自动化测试，靠手工过流程验证。

---

## 八、构建与部署

```bash
bun run build   # vite build 前端 → bun build --compile 输出单文件
```

`server.ts` 启动顺序：读取端口（默认 3000，可由 `PORT` 覆盖）→ 确保 `data/` 存在 → 建库并执行 `schema.sql` → 首次运行插入种子数据（管理员 `admin/admin123` 且 `must_change_password = 1`、三个按摩项目、三档充值）→ 挂载 API 路由 → 挂载静态资源（未匹配路径回落 `index.html` 交前端路由）→ 监听并在控制台打印访问地址。

前端静态资源用 Bun 的 embed 能力打入二进制；`data/store.db` 置于可执行文件同级目录，便于店主直接拷贝备份。

Windows 交付：

```bash
bun build ./src/server.ts --compile --minify \
  --target=bun-windows-x64 --outfile ./dist/massage-pos.exe
```

双击运行，浏览器访问 `http://localhost:3000`。

### 8.1 需要注意的风险

**服务默认绑定 `127.0.0.1`**，仅本机可访问。这是有意选择：绑 `0.0.0.0` 会使同一 WiFi 下任意设备都能打开登录页，而门店 WiFi 密码通常是共享的。若后续确需局域网多设备访问，再单独评估认证强度与网络策略。

**恢复功能会覆盖整个数据库**。实现上先将当前库自动备份为 `store.backup.<时间戳>.db` 再覆盖，界面上做二次确认。

**SQLite 并发写入**：已通过 WAL + `busy_timeout` + IMMEDIATE 事务 + 条件 UPDATE 处理；单店场景下同时开 1-2 个收银页面为推荐用法。

**数据安全**：数据仅存本地单文件，需提示店主定期备份，防设备损坏丢失数据。

---

## 九、实施顺序

| 阶段 | 内容 |
|---|---|
| 1 | 项目骨架、db 层、schema、seed，money / errors / date / no-gen 工具 |
| 2 | 认证：登录、JWT、权限守卫、改密码 |
| 3 | 会员 CRUD + 搜索 + 详情 |
| 4 | 项目管理 + 充值档位管理 |
| 5 | 充值：service + 测试 + 页面 |
| 6 | 收银：service + 测试 + 页面（核心） |
| 7 | 撤销：充值撤销 + 订单撤销 |
| 8 | 记录查询页 + 会员余额流水 |
| 9 | 首页概览 + 项目消费排行 |
| 10 | 门店设置 + 备份恢复 |
| 11 | 编译单文件 + Windows 实机验证 |

每阶段结束时系统可运行、效果可见。涉及资金的阶段（5、6、7）先写 service 与测试，再接入页面。

