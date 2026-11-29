import { api, ApiFailure } from "../../utils/api"
import { pages } from "../../utils/auth-flow"
import { statusNames, weekdayNames, type SavedRequest } from "../../utils/domain"
import { confirmAction, WriteAttempt } from "../../utils/page-actions"
import { localTime } from "../../utils/display"
import { recommendations } from "../../utils/recommendations"
import {
  choices,
  declarations,
  DraftError,
  emptyOptions,
  fieldLabels,
  fieldStep,
  readForm,
  statusHints,
  submissionText,
  summary,
  writeFields,
  type DraftForm,
  type Options
} from "../../utils/request-draft"
import { message, requireAccount } from "../../utils/session-flow"
import { storage } from "../../utils/storage"

const blank = (): SavedRequest => ({
  id: "",
  version: 0,
  status: "DRAFT",
  fields: {},
  lastSavedAt: "",
  retentionReminder: false,
  latestSubmission: null
})
const availability = [
  { value: "NEGOTIABLE", label: "时间可协商" },
  { value: "PREFERRED", label: "偏好日期与时段" },
  { value: "EXACT", label: "指定具体时段" }
]
const periods = [
  { value: "MORNING", label: "上午" },
  { value: "AFTERNOON", label: "下午" },
  { value: "EVENING", label: "晚上" }
]
Page({
  data: {
    id: "",
    loading: true,
    busy: false,
    autoSaving: false,
    editing: false,
    step: 1,
    steps: ["基本信息", "时间预算", "预览提交"],
    status: "",
    badge: "",
    hint: "",
    feedback: "",
    form: readForm({}),
    groups: choices(emptyOptions),
    declarations: declarations("", emptyOptions),
    declaration: "",
    policies: false,
    policyNeeded: true,
    weekdayNames,
    availability,
    frequencyOptions: [
      { value: "NEGOTIABLE", label: "可协商" },
      { value: "PER_WEEK", label: "每周 N 次" }
    ],
    latestEditable: false,
    days: [] as { value: number; label: string; selected: boolean }[],
    periods: [] as { value: string; label: string; selected: boolean }[],
    preview: [] as ReturnType<typeof summary>,
    latestSummary: [] as ReturnType<typeof summary>,
    rec: null as Awaited<ReturnType<typeof recommendations>> | null,
    submitted: "",
    expanded: false,
    error: "",
    errors: [] as { key: string; label: string; text: string }[],
    conflict: false,
    hasLatest: false,
    unknown: false,
    dirty: false,
    savedAt: "",
    notice: "",
    ready: false,
    refreshNeeded: false
  },
  publishing: emptyOptions,
  current: null as SavedRequest | null,
  latest: null as SavedRequest | null,
  baseline: "",
  timer: 0,
  alive: true,
  visible: false,
  token: "",
  nextSlotKey: 0,
  needsManualSave: false,
  createMode: false,
  initialId: "",
  creation: null as WriteAttempt | null,
  createdFields: "",
  action: null as WriteAttempt | null,
  actionKind: "",
  onLoad(q) {
    this.initialId = q.id || ""
    this.createMode = q.create === "1"
  },
  onShow() {
    this.visible = true
    const target = pages.editor + (this.initialId ? "?id=" + encodeURIComponent(this.initialId) : "?create=1")
    const me = requireAccount(target, true)
    if (!me) return
    const token = storage.read()!.sessionToken
    if (this.token && this.token !== token) {
      wx.reLaunch({ url: pages.mine })
      return
    }
    this.token = token
    if (!this.current) return this.init()
    if (this.data.dirty) this.schedule()
  },
  onHide() {
    this.visible = false
    clearTimeout(this.timer)
  },
  onUnload() {
    this.alive = false
    this.visible = false
    clearTimeout(this.timer)
  },
  valid() {
    return this.alive && this.token === storage.read()?.sessionToken
  },
  async init() {
    this.setData({ loading: true, error: "" })
    try {
      if (!this.initialId && !this.createMode) throw new Error("请从「我的需求」选择或新建需求")
      const [o, r] = await Promise.all([
        api.request<Options>("/publishing-options"),
        this.initialId
          ? api.request<SavedRequest>("/requests/" + encodeURIComponent(this.initialId))
          : Promise.resolve(blank())
      ])
      if (!this.valid()) return
      this.publishing = o
      this.creation = new WriteAttempt()
      this.action = new WriteAttempt()
      this.install(r)
    } catch (e) {
      if (this.valid()) this.fail(e)
    } finally {
      if (this.valid()) this.setData({ loading: false })
    }
  },
  install(r: SavedRequest) {
    this.current = r
    this.latest = null
    this.needsManualSave = false
    const form = readForm(r.fields)
    this.baseline = JSON.stringify(form)
    this.setData({
      id: r.id,
      form,
      editing: r.status === "DRAFT",
      status: r.status,
      badge: statusNames[r.status],
      hint: statusHints[r.status] || "",
      savedAt: localTime(r.lastSavedAt),
      feedback: r.latestSubmission?.reviewFeedback || "",
      submitted: submissionText(r),
      expanded: false,
      preview: summary(r.status === "DRAFT" ? r.fields : r.latestSubmission?.fields || r.fields),
      rec: null,
      groups: choices(this.publishing),
      step: 1,
      policyNeeded: !this.publishing.policiesAccepted,
      policies: false,
      declaration: "",
      errors: [],
      error: "",
      conflict: false,
      hasLatest: false,
      unknown: false,
      ready: true,
      refreshNeeded: false
    })
    this.derive(form)
    this.dirty(false)
    wx.pageScrollTo?.({ scrollTop: 0, duration: 0 })
    if (r.status === "PENDING_REVIEW") void this.retryTeachers()
  },
  derive(form: DraftForm) {
    this.setData({
      declarations: declarations(form.audienceStageCode, this.publishing),
      days: weekdayNames.map((label, i) => ({
        value: i + 1,
        label,
        selected: form.preferredDays.includes(i + 1)
      })),
      periods: periods.map((p) => ({ ...p, selected: form.preferredPeriods.includes(p.value) }))
    })
  },
  dirty(value: boolean) {
    this.setData({ dirty: value })
    if (value) wx.enableAlertBeforeUnload?.({ message: "草稿尚未保存，离开将丢失本次输入。" })
    else wx.disableAlertBeforeUnload?.({})
  },
  change(form: DraftForm) {
    if (
      !this.data.editing ||
      this.data.unknown ||
      (this.data.busy && !this.data.autoSaving) ||
      this.data.refreshNeeded
    )
      return
    this.setData({ form, policies: false, declaration: "", notice: "", errors: [], error: "" })
    this.derive(form)
    this.dirty(this.baseline !== JSON.stringify(form))
    this.schedule()
  },
  input(e: WechatMiniprogram.Input) {
    this.change({ ...this.data.form, [e.currentTarget.dataset.key]: e.detail.value })
  },
  choice(e: WechatMiniprogram.TouchEvent) {
    this.change({ ...this.data.form, [e.currentTarget.dataset.key]: e.currentTarget.dataset.value })
  },
  preferred(e: WechatMiniprogram.TouchEvent) {
    const f = this.data.form,
      { key, value } = e.currentTarget.dataset
    if (key === "preferredDays") {
      const day = Number(value)
      this.change({
        ...f,
        preferredDays: f.preferredDays.includes(day)
          ? f.preferredDays.filter((d) => d !== day)
          : [...f.preferredDays, day].sort()
      })
    } else
      this.change({
        ...f,
        preferredPeriods: f.preferredPeriods.includes(value)
          ? f.preferredPeriods.filter((p) => p !== value)
          : [...f.preferredPeriods, value]
      })
  },
  slot(e: WechatMiniprogram.CustomEvent<{ value: string }>) {
    const { i, key } = e.currentTarget.dataset,
      slots = [...this.data.form.availableSlots]
    slots[i] = { ...slots[i], [key]: key === "weekday" ? Number(e.detail.value) + 1 : e.detail.value }
    this.change({ ...this.data.form, availableSlots: slots })
  },
  addSlot() {
    const slots = this.data.form.availableSlots
    if (slots.length < 21)
      this.change({ ...this.data.form, availableSlots: [...slots, { key: "new-" + this.nextSlotKey++, weekday: 1, start: "09:00", end: "10:00" }] })
  },
  removeSlot(e: WechatMiniprogram.TouchEvent) {
    this.change({
      ...this.data.form,
      availableSlots: this.data.form.availableSlots.filter((_, i) => i !== Number(e.currentTarget.dataset.i))
    })
  },
  schedule() {
    clearTimeout(this.timer)
    if (this.visible && this.data.dirty && !this.needsManualSave && !this.data.conflict && !this.data.unknown)
      this.timer = setTimeout(() => void this.save(false, true), 1500)
  },
  fail(e: unknown) {
    const fields =
      e instanceof ApiFailure ? e.fieldErrors : e instanceof DraftError ? { [e.field]: e.message } : {}
    const errors = Object.entries(fields).map(([key, text]) => ({ key, label: fieldLabels[key] || key, text }))
    if (errors.length) wx.pageScrollTo?.({ scrollTop: 0, duration: 0 })
    this.setData({
      error: message(e),
      errors,
      ...(errors.length ? { step: fieldStep(errors[0].key) } : {}),
      conflict: e instanceof ApiFailure && e.status === 409,
      unknown: !!(this.creation?.unresolved || this.action?.unresolved)
    })
  },
  async persist() {
    const cur = this.current
    if (!cur || cur.status !== "DRAFT" || this.data.conflict || !this.valid()) throw new Error("请先核对最新草稿")
    if (cur.id && !this.data.dirty) return
    const form = this.data.form
    let saved = cur
    if (!cur.id) {
      const attempt: WriteAttempt = this.creation!
      // Resolve a lost creation receipt even if the user edited the form while it was in flight.
      if (attempt.unresolved) {
        saved = await attempt.send<SavedRequest>()
      } else {
        const fields = writeFields(form)
        this.createdFields = JSON.stringify(fields)
        saved = await attempt.send<SavedRequest>({ path: "/requests", method: "POST", body: { fields } })
      }
      if (!this.valid()) return
      this.current = saved
      this.initialId = saved.id
      this.setData({ id: saved.id, unknown: false })
      if (saved.version !== 0 || saved.status !== "DRAFT")
        throw new ApiFailure(409, "VERSION_CONFLICT", "首次保存的草稿已变化，请读取最新内容。")
    }
    const fields = writeFields(form)
    if (cur.id || this.createdFields !== JSON.stringify(fields)) {
      saved = await api.request<SavedRequest>("/requests/" + encodeURIComponent(saved.id) + "/draft", "PUT", {
        expectedVersion: saved.version,
        fields
      })
      if (!this.valid()) return
    }
    this.current = saved
    this.baseline = JSON.stringify(form)
    this.setData({ savedAt: localTime(saved.lastSavedAt), preview: summary(saved.fields), unknown: false })
    this.dirty(JSON.stringify(this.data.form) !== this.baseline)
  },
  async save(next = false, autoSaving = false) {
    if (this.data.busy || this.data.conflict || this.action?.unresolved) return
    clearTimeout(this.timer)
    const startForm = this.data.form
    this.setData({ busy: true, autoSaving, error: "", errors: [], notice: "" })
    try {
      await this.persist()
      if (this.valid()) {
        this.needsManualSave = false
        this.setData({ notice: this.data.dirty ? "" : "草稿已保存。" })
        if (next) this.goStep(Math.min(3, this.data.step + 1))
      }
    } catch (e) {
      if (this.valid()) this.fail(e)
    } finally {
      if (this.valid()) {
        this.setData({ busy: false, autoSaving: false })
        if (startForm !== this.data.form && this.data.dirty) this.schedule()
      }
    }
  },
  manual() {
    return this.save()
  },
  next() {
    return this.save(true)
  },
  goStep(step: number) {
    this.setData({ step })
    wx.pageScrollTo?.({ scrollTop: 0, duration: 0 })
  },
  previous() {
    if (!this.data.busy) this.goStep(Math.max(1, this.data.step - 1))
  },
  declare(e: WechatMiniprogram.RadioGroupChange) {
    this.setData({ declaration: e.detail.value })
  },
  policy(e: WechatMiniprogram.CheckboxGroupChange) {
    this.setData({ policies: e.detail.value.length > 0 })
  },
  async update(kind: "submit" | "revisions") {
    if (this.data.busy || this.data.conflict || !this.current?.id || !this.action || !this.valid()) return
    const r = this.current
    this.setData({ busy: true, error: "", notice: "", errors: [] })
    try {
      const body: Record<string, unknown> = { expectedVersion: r.version }
      if (!this.action.unresolved) {
        if (kind === "submit") {
          if (this.data.dirty || this.data.step !== 3) throw new Error("请先保存并预览需求")
          if (!this.data.declarations.some((d) => d.code === this.data.declaration))
            throw new DraftError("publisherDeclaration", "请选择本次发布声明")
          if (this.data.policyNeeded && !this.data.policies)
            throw new DraftError("policiesAccepted", "请阅读并同意发布政策")
          if (this.data.form.availabilityMode === "EXACT" && !this.data.form.availableSlots.length)
            throw new DraftError("availableSlots", "请至少填写一项具体时段")
          Object.assign(body, {
            publisherDeclaration: this.data.declaration,
            declarationVersion: "publisher-v1",
            policiesAccepted: this.data.policies
          })
        }
        this.actionKind = kind
      }
      await this.action.send({ path: "/requests/" + encodeURIComponent(r.id) + "/" + kind, method: "POST", body })
      if (!this.valid()) return
      if (kind === "submit") this.publishing = { ...this.publishing, policiesAccepted: true }
      this.setData({
        unknown: false,
        refreshNeeded: true,
        notice: kind === "submit" ? "需求已提交审核。" : "已生成修订草稿。"
      })
      await this.reload()
    } catch (e) {
      if (this.valid()) this.fail(e)
    } finally {
      if (this.valid()) this.setData({ busy: false })
    }
  },
  submit() {
    return this.update("submit")
  },
  revise() {
    return this.update("revisions")
  },
  retry() {
    if (this.action?.unresolved) return this.update(this.actionKind === "submit" ? "submit" : "revisions")
    return this.save()
  },
  async reload() {
    try {
      const r = await api.request<SavedRequest>("/requests/" + encodeURIComponent(this.data.id))
      if (this.valid()) this.install(r)
    } catch (e) {
      if (this.valid()) this.setData({ error: message(e) })
    }
  },
  async readLatest() {
    if (this.data.busy) return
    this.setData({ busy: true })
    try {
      const latest = await api.request<SavedRequest>("/requests/" + encodeURIComponent(this.data.id))
      if (this.valid()) {
        this.latest = latest
        this.setData({
          hasLatest: true,
          latestEditable: latest.status === "DRAFT",
          latestSummary: summary(latest.fields),
          notice: "已读取最新保存内容，请核对。"
        })
      }
    } catch (e) {
      if (this.valid()) this.setData({ error: message(e) })
    } finally {
      if (this.valid()) this.setData({ busy: false })
    }
  },
  useLatest(e: WechatMiniprogram.TouchEvent) {
    if (!this.latest) return
    const form = this.data.form,
      keep = e.currentTarget.dataset.keep === "yes" && this.latest.status === "DRAFT"
    this.install(this.latest)
    if (keep) {
      this.needsManualSave = true
      this.setData({ form, notice: "已保留输入，请核对后手动保存。" })
      this.derive(form)
      this.dirty(this.baseline !== JSON.stringify(form))
    }
  },
  locate(e: WechatMiniprogram.TouchEvent) {
    const key = e.currentTarget.dataset.key
    if (key === "displayName") {
      wx.navigateTo({ url: pages.profile })
      return
    }
    this.goStep(fieldStep(key))
  },
  toggle() {
    this.setData({ expanded: !this.data.expanded })
  },
  async retryTeachers() {
    const r = this.current
    if (!r || r.status !== "PENDING_REVIEW") return
    const rec = await recommendations(r.id)
    if (this.valid() && this.current === r) this.setData({ rec })
  },
  teacher(e: WechatMiniprogram.TouchEvent) {
    wx.navigateTo({ url: pages.teacher + "?id=" + encodeURIComponent(e.currentTarget.dataset.id) })
  },
  matches() {
    wx.navigateTo({ url: pages.matches + "?requestId=" + encodeURIComponent(this.data.id) })
  },
  async leave() {
    if (this.data.busy) return
    if (this.data.dirty) {
      clearTimeout(this.timer)
      const choice = await new Promise<number>((resolve) =>
        wx.showActionSheet({
          itemList: ["继续编辑", "保存后离开", "放弃本次修改"],
          success: (r) => resolve(r.tapIndex),
          fail: () => resolve(0)
        })
      )
      if (choice === 0) {
        this.schedule()
        return
      }
      if (choice === 1) {
        await this.save()
        if (this.data.dirty || this.data.error) return
      }
      if (choice === 2 && !(await confirmAction("放弃本次修改？", "离开后将保留上次成功保存的内容。"))) return
    }
    this.dirty(false)
    wx.reLaunch({ url: pages.mine })
  }
})
