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
