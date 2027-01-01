import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { StudioStylePicker } from './StudioStylePicker'
import { Button } from '@/components/ui/button'
import { AndroidImageViewer } from './AndroidStudioUi'
import { AndroidHistoryImagePicker } from './AndroidHistoryImagePicker'
import { androidStudio } from '@/lib/androidStudio'
import { BACK_FACE_SHAPES, BACK_REFERENCE_ROLES, resolveBackReferenceStyle, stageBackReferencePhoto, type BackReferenceInputs, type BackFaceShape, type BackReferenceRole } from '@/lib/androidStudio3BackReference'

export function Studio3BackReferenceForm({ inputs, onChange, disabled, limit, onBusy }: {
  inputs: BackReferenceInputs; onChange: (inputs: BackReferenceInputs) => void; disabled: boolean; limit: number; onBusy: (busy: boolean) => void
}) {
  const [historySlot, setHistorySlot] = useState<'rear' | 'extra'>()
  const [preview, setPreview] = useState<string>()
  const [error, setError] = useState('')
  const [picking, setPicking] = useState(false)
  const pending = useRef(false)
  const live = useRef(true)
  const current = useRef(inputs)
  useLayoutEffect(() => { current.current = inputs }, [inputs])
  useEffect(() => { live.current = true; return () => { live.current = false } }, [])
  const full = inputs.extras.length + 1 >= limit
  async function take(slot: 'rear' | 'extra', url: string) {
    const photo = await stageBackReferencePhoto(url)
    if (!live.current) return
    const base = current.current
    if (base.extras.some(row => row.photo.image.id === photo.image.id) || (slot === 'extra' && base.rear?.image.id === photo.image.id)) throw Error('同一张图已经在参考列表中')
    if (slot === 'rear') onChange({ ...base, rear: photo, confirmed: false, correctRear: false })
    else {
      if (base.extras.length + 1 >= limit) throw Error('已达到所选厂商参考图数量上限')
      onChange({ ...base, extras: [...base.extras, { photo, role: 'body' }] })
    }
  }
  async function run(work: () => Promise<void>) {
    if (pending.current) return
    pending.current = true
    setPicking(true); setError(''); onBusy(true)
    try { await work() } catch (failure) {
      if (live.current) setError(failure instanceof Error ? failure.message : '无法读取参考图')
    } finally {
      pending.current = false
      onBusy(false)
      if (live.current) setPicking(false)
    }
  }
  function pick(slot: 'rear' | 'extra') {
    return run(async () => { const photo = await androidStudio.pickImage(); if (!('cancelled' in photo)) await take(slot, photo.dataUrl) })
  }
  return <section className="min-w-0 space-y-3" aria-label="背影生成三视图">
    <h2 className="text-sm font-semibold">图1 · 背影主基准（必选）</h2>
    {inputs.rear && <button type="button" aria-label="查看背影主基准原图" className="block mx-auto cursor-zoom-in" onClick={() => setPreview(inputs.rear!.value)}>
      <img src={inputs.rear.thumb} alt="背影主基准" className="max-h-52 max-w-full rounded object-contain" />
    </button>}
    <div className="flex flex-wrap gap-2">
      <Button type="button" variant="outline" className="min-h-11" disabled={disabled || picking} onClick={() => void pick('rear')}>{inputs.rear ? '更换背影' : '从相册选择背影'}</Button>
      <Button type="button" variant="outline" className="min-h-11" disabled={disabled || picking} onClick={() => setHistorySlot('rear')}>从历史选择背影</Button>
      {inputs.rear && <Button type="button" variant="ghost" disabled={disabled || picking} onClick={() => onChange({ ...inputs, rear: undefined, confirmed: false, correctRear: false })}>移除背影</Button>}
    </div>
    <label className="flex min-h-11 items-center gap-2 text-sm">
      <input type="checkbox" checked={inputs.correctRear === true} disabled={disabled || picking || !inputs.rear}
        onChange={e => onChange({ ...inputs, correctRear: e.currentTarget.checked, confirmed: false })} />
      纠正背面图（清理背景和机位、补全缺失）
    </label>
    {inputs.correctRear && <p className="text-xs font-medium text-muted-foreground">开启后本次模型一次生成正面、左侧面、校正背面三格。原背影会另存，但第三格会重绘像素；无法保证推断部位绝对保真，须核对肩宽、胯宽、腿粗与姿态后确认。</p>}
    <label className="flex min-h-11 items-center gap-2 text-sm">
      <input type="checkbox" checked={inputs.confirmed} disabled={disabled || picking || !inputs.rear}
        onChange={e => onChange({ ...inputs, confirmed: e.currentTarget.checked })} />
      {inputs.correctRear ? '我确认图1是可辨认的单人背面或近背面，非拼图，允许清背景、纠正为正后方 180° 并补全缺失。' : '我确认图1是单人正后方 180° 背影，非三视图拼图。'}
    </label>
    <p className="text-xs text-muted-foreground">图1锁定已知头身比、肩宽、胯宽及腿粗等轮廓。生成格从头顶到鞋底完整入镜，合理补全缺失四肢，不继承马赛克或裁切；没有清晰脸部参考时设计虚构五官。自然自遮挡不强行露出。{inputs.correctRear ? '模型额外生成正后方校正候选，原背影始终独立保留，不作为第三格。' : '关闭校正时，模型只补正面和左侧面，导入后背影本地等比排版，不重绘、不拉伸、不裁切；原背影有马赛克或缺失也会原样保留，如需补全右格请开启校正。'}系统相册沿用原有等比导入规格（最长边不超过 1024 像素）。</p>
    <label className="grid gap-1 text-sm">脸型
      <select aria-label="脸型" className="min-h-11 rounded border bg-background px-2" disabled={disabled || picking} value={inputs.face}
        onChange={e => onChange({ ...inputs, face: e.currentTarget.value as BackFaceShape })}>
        {Object.entries(BACK_FACE_SHAPES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
    </label>
    <StudioStylePicker value={resolveBackReferenceStyle(inputs.stylePreset)} onValueChange={stylePreset => onChange({ ...inputs, stylePreset })} android disabled={disabled || picking} />
    <p className="text-xs text-muted-foreground">{inputs.correctRear ? '画风预设仅改变三个生成格的视觉表现，原背影独立保存。' : '画风预设仅改变正面与左侧面生成格；右格保持背影原图，可能与生成格画风不同。'}</p>
    <p className="text-xs text-muted-foreground">胸部体量优先参考明确信息，否则按图1可确认的整体比例、衣物合理补全。背影无法确定真实脸型及不可见胸部尺寸。</p>
    <section className="min-w-0 space-y-2 rounded-lg border p-2" aria-label="附加参考图">
      <h3 className="text-sm font-semibold">附加参考图（可选 · {inputs.extras.length}/{limit - 1}）</h3>
      <p className="text-xs text-muted-foreground">正面、侧面、脸部或形体均可，指定每张图的用途。冲突时以图1已知轮廓为准。同一人物正面／左侧面只适用于确为该角色的照片。</p>
      {inputs.extras.map(({ photo, role }, index) => <div key={photo.image.id} className="flex min-w-0 items-center gap-2 rounded border p-1.5">
        <button type="button" className="shrink-0 cursor-zoom-in" aria-label={'查看图' + (index + 2)} onClick={() => setPreview(photo.value)}>
          <img src={photo.thumb} alt="" className="h-16 w-12 rounded object-contain" />
        </button>
        <label className="grid min-w-0 flex-1 gap-1 text-xs">图{index + 2} · 仅参考
          <select aria-label={'图' + (index + 2) + ' · 仅参考'} value={role} disabled={disabled || picking} className="min-h-11 min-w-0 rounded border bg-background px-1"
            onChange={e => onChange({ ...inputs, extras: inputs.extras.map((item, i) => i === index ? { ...item, role: e.currentTarget.value as BackReferenceRole } : item) })}>
            {Object.entries(BACK_REFERENCE_ROLES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        <Button type="button" variant="ghost" className="shrink-0 px-2" aria-label={'移除图' + (index + 2)}
          disabled={disabled || picking} onClick={() => onChange({ ...inputs, extras: inputs.extras.filter((_, i) => i !== index) })}>移除</Button>
      </div>)}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" className="min-h-11" disabled={disabled || picking || full} onClick={() => void pick('extra')}>从相册添加参考</Button>
        <Button type="button" variant="outline" className="min-h-11" disabled={disabled || picking || full} onClick={() => setHistorySlot('extra')}>从历史添加参考</Button>
      </div>
      {inputs.extras.length + 1 > limit && <p role="alert" className="text-xs text-destructive">当前厂商上限较小，请移除多余参考图或切换厂商。不自动丢弃。</p>}
      <p className="text-xs text-muted-foreground">图片按图1、图2…顺序发送；每张最多 5 MiB。仅在明确提交生成／审核时发送选中图片，可能产生模型费用。</p>
    </section>
    {error && <p role="alert" className="break-words text-sm text-destructive">{error}</p>}
    {historySlot && <AndroidHistoryImagePicker currentSource="studio3" pngJpegOnly onClose={() => setHistorySlot(undefined)}
      onPick={async url => { const slot = historySlot; setHistorySlot(undefined); await run(() => take(slot, url)) }} />}
    {preview && <AndroidImageViewer open imageUrl={preview} onOpenChange={open => { if (!open) setPreview(undefined) }} />}
  </section>
}
