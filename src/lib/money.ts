// src/lib/money.ts

/** 元转分。四舍五入到分，规避浮点误差。 */
export function yuanToCents(yuan: number): number {
  if (!Number.isFinite(yuan)) throw new Error('金额不合法')
  if (yuan < 0) throw new Error('金额不能为负')
  // 直接 yuan*100 会因浮点表示产生 1 分偏差（如 8.165*100 = 816.4999…），
  // 先 toFixed(4) 消掉表示误差再 round
  return Math.round(Number((yuan * 100).toFixed(4)))
}

/** 分转元，用于 API 输出。 */
export function centsToYuan(cents: number): number {
  return Math.round(cents) / 100
}

/** 分格式化为两位小数字符串，用于界面显示。 */
export function formatYuan(cents: number): string {
  return (Math.round(cents) / 100).toFixed(2)
}
