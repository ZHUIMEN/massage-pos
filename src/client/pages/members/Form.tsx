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
          <span className="mb-1 block text-sm text-muted-foreground">性别</span>
          <div className="flex gap-2">
            {GENDERS.map(g => (
              <button
                key={g}
                type="button"
                onClick={() => setGender(g)}
                className={`rounded-lg border px-4 py-1.5 text-sm ${
                  gender === g ? 'border-primary bg-accent text-primary' : 'border-border'
                }`}
              >
                {g}
              </button>
            ))}
          </div>
        </div>
        <Input label="生日" type="date" value={birthday} onChange={e => setBirthday(e.target.value)} />
        <Input label="备注" value={remark} onChange={e => setRemark(e.target.value)} />
        {error && <p className="text-sm text-destructive">{error}</p>}
      </div>
    </Modal>
  )
}
