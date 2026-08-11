export function Empty({ text = '暂无数据' }: { text?: string }) {
  return <div className="py-12 text-center text-slate-400">{text}</div>
}
