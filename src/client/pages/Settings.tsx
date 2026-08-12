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

      <section className="space-y-3 rounded-xl bg-card p-5 shadow-sm">
        <h2 className="font-medium">修改密码</h2>
        <Input label="原密码" type="password" value={oldPw} onChange={e => setOldPw(e.target.value)} />
        <Input label="新密码（至少 6 位）" type="password" value={newPw} onChange={e => setNewPw(e.target.value)} />
        <Input label="确认新密码" type="password" value={newPw2} onChange={e => setNewPw2(e.target.value)} />
        {pwError && <p className="text-sm text-destructive">{pwError}</p>}
        <Button onClick={submitPassword} disabled={changePassword.isPending || !oldPw || !newPw}>
          {changePassword.isPending ? '修改中…' : '修改密码'}
        </Button>
      </section>

      {isAdmin() && (
        <>
          <section className="space-y-3 rounded-xl bg-card p-5 shadow-sm">
            <h2 className="font-medium">门店信息</h2>
            <Input label="门店名称" value={storeName} onChange={e => setStoreName(e.target.value)} />
            <Input label="联系电话" value={phone} onChange={e => setPhone(e.target.value)} />
            <Input label="门店地址" value={address} onChange={e => setAddress(e.target.value)} />
            <Input label="营业时间" value={hours} onChange={e => setHours(e.target.value)} />
            <MoneyInput label="余额预警阈值" value={threshold} onChange={setThreshold} />
            <p className="text-sm text-muted-foreground">会员余额低于此金额时，列表中会标为橙色</p>
            <Button onClick={submitSettings} disabled={saveSettings.isPending}>
              {saveSettings.isPending ? '保存中…' : '保存设置'}
            </Button>
          </section>

          <section className="space-y-3 rounded-xl bg-card p-5 shadow-sm">
            <h2 className="font-medium">数据备份</h2>
            <p className="text-sm text-muted-foreground">
              所有数据保存在本机单个文件里。建议定期备份并拷到 U 盘或网盘，防止电脑损坏丢失数据。
            </p>
            <Button variant="secondary" onClick={downloadBackup}>
              下载备份文件
            </Button>

            <div className="border-t border-border pt-3">
              <h3 className="mb-2 font-medium text-destructive">恢复数据</h3>
              <p className="mb-2 text-sm text-muted-foreground">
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
