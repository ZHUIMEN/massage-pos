// src/lib/money.ts

/** 元转分。四舍五入到分，规避浮点误差。 */
export function yuanToCents(yuan: number): number {
  if (!Number.isFinite(yuan)) throw new Error('金额不合法')
  if (yuan < 0) throw new Error('金额不能为负')
  // 使用 Number 的最短十进制表示做整数舍入，避免二进制浮点误差，
  // 同时不把真实的第五位小数（如 1.2349999）错误截掉。
  const decimal = yuan.toString()
  const exponentIndex = decimal.indexOf('e')
  const mantissa = exponentIndex === -1 ? decimal : decimal.slice(0, exponentIndex)
  const exponent = exponentIndex === -1 ? 0 : Number(decimal.slice(exponentIndex + 1))
  const pointIndex = mantissa.indexOf('.')
  const integerPart = pointIndex === -1 ? mantissa : mantissa.slice(0, pointIndex)
  const fractionPart = pointIndex === -1 ? '' : mantissa.slice(pointIndex + 1)
  const digits = BigInt(`${integerPart}${fractionPart}`)
  const decimalPlaces = fractionPart.length - exponent
  const scale = decimalPlaces - 2

  const roundedCents = scale <= 0
    ? digits * 10n ** BigInt(-scale)
    : (() => {
        const divisor = 10n ** BigInt(scale)
        const quotient = digits / divisor
        const remainder = digits % divisor
        return quotient + (remainder * 2n >= divisor ? 1n : 0n)
      })()

  if (roundedCents > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('金额不合法')
  return Number(roundedCents)
}

/** 分转元，用于 API 输出。 */
export function centsToYuan(cents: number): number {
  return Math.round(cents) / 100
}

/** 分格式化为两位小数字符串，用于界面显示。 */
export function formatYuan(cents: number): string {
  return (Math.round(cents) / 100).toFixed(2)
}
