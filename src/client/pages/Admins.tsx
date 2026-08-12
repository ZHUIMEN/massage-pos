import { useState } from 'react'
import { useAdmins, useCreateAdmin, useUpdateAdmin, useToggleAdminStatus, useResetAdminPassword, useDeleteAdmin } from '@/client/api/hooks'
import { useAuthStore } from '@/client/store/auth'
import { Button } from '@/client/components/ui/button'
import { Input } from '@/client/components/ui/input'
import { Label } from '@/client/components/ui/label'
import { Badge } from '@/client/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/client/components/ui/card'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/client/components/ui/table'
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle,
} from '@/client/components/ui/dialog'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/client/components/ui/select'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/client/components/ui/alert-dialog'
import { toast } from 'sonner'
import { ApiError } from '@/client/api/client'
import type { AdminDto } from '@/shared/types'

const fmtTime = (ts: number) => new Date(ts * 1000).toLocaleString('zh-CN', { hour12: false })

export function Admins() {
  const { data: admins = [], isLoading } = useAdmins()
  const currentId = useAuthStore((s) => s.user?.id)
  const [createOpen, setCreateOpen] = useState(false)
  const [editing, setEditing] = useState<AdminDto | null>(null)
  const [editOpen, setEditOpen] = useState(false)
  const [resetting, setResetting] = useState<AdminDto | null>(null)
  const [resetOpen, setResetOpen] = useState(false)
  const [deleting, setDeleting] = useState<AdminDto | null>(null)

  // create form
  const [cUsername, setCUsername] = useState('')
  const [cDisplay, setCDisplay] = useState('')
  const [cRole, setCRole] = useState('staff')
  const [cPassword, setCPassword] = useState('')
  const [cError, setCError] = useState('')

  // edit form
  const [eDisplay, setEDisplay] = useState('')
  const [eRole, setERole] = useState('staff')

  // reset form
  const [rPassword, setRPassword] = useState('')

  const createMut = useCreateAdmin()
  const updateMut = useUpdateAdmin()
  const toggleMut = useToggleAdminStatus()
  const resetMut = useResetAdminPassword()
  const deleteMut = useDeleteAdmin()

  const openCreate = () => {
    setCUsername(''); setCDisplay(''); setCRole('staff'); setCPassword(''); setCError('')
    setCreateOpen(true)
  }

  const submitCreate = async () => {
    setCError('')
    if (!cUsername.trim()) return setCError('请填写用户名')
    if (cPassword.length < 6) return setCError('密码至少 6 位')
    try {
      await createMut.mutateAsync({
        username: cUsername.trim(),
        displayName: cDisplay.trim() || cUsername.trim(),
        role: cRole,
        password: cPassword,
      })
      toast.success('账号已创建')
      setCreateOpen(false)
    } catch (err) {
      setCError(err instanceof ApiError ? err.message : '创建失败')
    }
  }

  const openEdit = (a: AdminDto) => {
    setEditing(a)
    setEDisplay(a.displayName)
    setERole(a.role)
    setEditOpen(true)
  }

  const submitEdit = async () => {
    if (!editing) return
    try {
      await updateMut.mutateAsync({
        id: editing.id,
        displayName: eDisplay.trim() || editing.username,
        role: eRole,
      })
      toast.success('账号已更新')
      setEditOpen(false)
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : '更新失败')
    }
  }

  const submitReset = async () => {
    if (!resetting || rPassword.length < 6) return
    try {
      await resetMut.mutateAsync({ id: resetting.id, password: rPassword })
      toast.success('密码已重置，该账号下次登录需修改')
      setResetOpen(false)
      setRPassword('')
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : '重置失败')
    }
  }

  const submitDelete = async () => {
    if (!deleting) return
    try {
      await deleteMut.mutateAsync(deleting.id)
      toast.success('账号已删除')
      setDeleting(null)
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : '删除失败')
      setDeleting(null)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <h1 className="text-xl font-semibold">账号管理</h1>
        <Button className="ml-auto" onClick={openCreate}>新增账号</Button>
      </div>

      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>用户名</TableHead>
                <TableHead>姓名</TableHead>
                <TableHead>角色</TableHead>
                <TableHead>状态</TableHead>
                <TableHead>创建时间</TableHead>
                <TableHead className="text-right">操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {admins.map((a) => (
                <TableRow key={a.id}>
                  <TableCell className="font-medium">{a.username}</TableCell>
                  <TableCell>{a.displayName}</TableCell>
                  <TableCell>
                    <Badge variant={a.role === 'admin' ? 'default' : 'secondary'}>
                      {a.role === 'admin' ? '店长' : '前台'}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <Badge variant={a.status === 1 ? 'default' : 'destructive'}>
                      {a.status === 1 ? '启用' : '停用'}
                    </Badge>
                    {a.mustChangePassword && (
                      <span className="ml-2 text-xs text-amber-600">待改密</span>
                    )}
                  </TableCell>
                  <TableCell className="text-muted-foreground">{fmtTime(a.createdAt)}</TableCell>
                  <TableCell className="text-right space-x-1">
                    <Button variant="ghost" size="sm" onClick={() => openEdit(a)}>编辑</Button>
                    <Button
                      variant="ghost" size="sm"
                      onClick={() => { setResetting(a); setRPassword(''); setResetOpen(true) }}
                    >重置密码</Button>
                    <Button
                      variant="ghost" size="sm"
                      disabled={toggleMut.isPending}
                      onClick={async () => {
                        try { await toggleMut.mutateAsync(a.id); toast.success('状态已切换') }
                        catch (err) { toast.error(err instanceof ApiError ? err.message : '操作失败') }
                      }}
                    >{a.status === 1 ? '停用' : '启用'}</Button>
                    <Button
                      variant="ghost" size="sm"
                      className="text-destructive"
                      disabled={a.id === currentId}
                      onClick={() => setDeleting(a)}
                    >删除</Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {isLoading && <div className="py-8 text-center text-muted-foreground">加载中…</div>}
          {!isLoading && admins.length === 0 && <div className="py-8 text-center text-muted-foreground">暂无账号</div>}
        </CardContent>
      </Card>

      {/* 新增账号 Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>新增账号</DialogTitle></DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1.5">
              <Label>用户名</Label>
              <Input value={cUsername} autoFocus onChange={(e) => setCUsername(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>姓名</Label>
              <Input value={cDisplay} onChange={(e) => setCDisplay(e.target.value)} placeholder="留空则用用户名" />
            </div>
            <div className="space-y-1.5">
              <Label>角色</Label>
              <Select value={cRole} onValueChange={setCRole}>
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="staff">前台</SelectItem>
                  <SelectItem value="admin">店长</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>初始密码（至少 6 位）</Label>
              <Input type="password" value={cPassword} onChange={(e) => setCPassword(e.target.value)} />
            </div>
            {cError && <p className="text-sm text-destructive">{cError}</p>}
          </div>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>取消</Button>
            <Button onClick={submitCreate} disabled={createMut.isPending}>
              {createMut.isPending ? '创建中…' : '创建'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 编辑 Dialog */}
      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>编辑账号 — {editing?.username}</DialogTitle></DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1.5">
              <Label>姓名</Label>
              <Input value={eDisplay} onChange={(e) => setEDisplay(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>角色</Label>
              <Select value={eRole} onValueChange={setERole}>
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="staff">前台</SelectItem>
                  <SelectItem value="admin">店长</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setEditOpen(false)}>取消</Button>
            <Button onClick={submitEdit} disabled={updateMut.isPending}>
              {updateMut.isPending ? '保存中…' : '保存'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 重置密码 Dialog */}
      <Dialog open={resetOpen} onOpenChange={setResetOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>重置密码 — {resetting?.username}</DialogTitle></DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1.5">
              <Label>新密码（至少 6 位）</Label>
              <Input type="password" value={rPassword} onChange={(e) => setRPassword(e.target.value)} />
            </div>
            <p className="text-sm text-muted-foreground">重置后该账号下次登录需修改密码</p>
          </div>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setResetOpen(false)}>取消</Button>
            <Button onClick={submitReset} disabled={resetMut.isPending || rPassword.length < 6}>
              {resetMut.isPending ? '重置中…' : '确认重置'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 删除确认 */}
      <AlertDialog open={deleting !== null} onOpenChange={(v) => !v && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>删除账号</AlertDialogTitle>
            <AlertDialogDescription>
              确认删除账号「{deleting?.displayName}（{deleting?.username}）」？此操作不可撤销。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteMut.isPending}>取消</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => { e.preventDefault(); submitDelete() }}
              disabled={deleteMut.isPending}
              className="bg-destructive text-white hover:bg-destructive/90"
            >
              {deleteMut.isPending ? '删除中…' : '确认删除'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
