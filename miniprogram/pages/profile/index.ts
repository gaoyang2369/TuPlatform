import { api, ApiFailure } from "../../utils/api"
import { pages } from "../../utils/auth-flow"
import { areaNames, categoryNames, modeNames, type Identity, type Profile, type ProfileOptions } from "../../utils/domain"
import { contactsDirty, contactsError, contactsForm, contactsPayload, reconcileContacts } from "../../utils/contacts-form"
import { shareCard, type Contacts } from "../../utils/match-composer"
import { confirmAction, matchAvatar, WriteAttempt } from "../../utils/page-actions"
import { actions, cancelled, openFile, selectFile, uploadFile } from "../../utils/profile-files"
import { emptyCase, fieldTab, lengthOf, previewTeacher, profileForm, profilePayload, profileTabs, reconcileForm,
  styles, trialPolicies, validateProfile, visibilityError, type Tab, type ProfileForm } from "../../utils/profile-form"
import { teacherView } from "../../utils/listing-display"
import { message, requireAccount } from "../../utils/session-flow"
import { storage } from "../../utils/storage"

type Tap = WechatMiniprogram.TouchEvent
type ChoiceKey = keyof ProfileOptions | "trialPolicy" | "teachingStyleTags"
const emptyOptions: ProfileOptions = { categoryCodes: [], serviceModes: [], areaCodes: [] }
const basicFields = [
  { key: "schoolName", label: "所在院校" }, { key: "collegeMajor", label: "学院与专业" },
  { key: "gradeLevel", label: "在读年级" }, { key: "yearsExp", label: "辅导经验" }
]
function choiceGroups(opts: ProfileOptions, f: ProfileForm) {
  const choices = (key: ChoiceKey, values: string[], names: Record<string, string> = {}) =>
    values.map(value => ({ value, label: names[value] || value, selected: key === "trialPolicy" ? f[key] === value : f[key].includes(value) }))
  return { categoryCodes: choices("categoryCodes", opts.categoryCodes, categoryNames), serviceModes: choices("serviceModes", opts.serviceModes, modeNames),
    areaCodes: choices("areaCodes", opts.areaCodes, areaNames), trialPolicy: choices("trialPolicy", trialPolicies),
    teachingStyleTags: choices("teachingStyleTags", styles) }
}
const fieldLabels: Record<keyof ProfileForm, string> = {
  displayName: "展示名", schoolName: "所在院校", collegeMajor: "学院与专业", gradeLevel: "在读年级", yearsExp: "辅导经验",
  gradesText: "可授年级", subjectsText: "教授科目", introduction: "个人介绍", categoryCodes: "服务类别", serviceModes: "服务方式",
  areaCodes: "服务区域", availabilityText: "可服务时间", priceMin: "报价下限", priceMax: "报价上限",
  trialPolicy: "试课政策", teachingStyleTags: "教学风格", casesJson: "辅导案例"
}
function compareText(value: ProfileForm[keyof ProfileForm]) {
  if (typeof value === "string") return value || "未填写"
  return value.map(v => typeof v === "string" ? categoryNames[v] || modeNames[v] || areaNames[v] || v :
    [v.student_grade, v.focus, v.outcome].join(" · ")).join("、") || "未填写"
}
Page({
  data: {
    active: pages.profile, role: null as Identity | null, tab: "basic" as Tab, tabs: profileTabs("REQUESTER"), basicFields,
    loading: true, busy: false, error: "", notice: "", avatar: "", initial: "", profile: null as Profile | null,
    form: profileForm(), groups: choiceGroups(emptyOptions, profileForm()), introCount: 0, dirty: false, caseIndices: [0, 1, 2],
    fieldError: "", hiddenEdits: false,
    profileConflict: false, contactConflict: false, latestRead: false, differences: [] as { label: string; value: string }[],
    contact: contactsForm(), contactLoaded: false, contactDirty: false,
    tutor: null as ReturnType<typeof teacherView> | null, publishPreview: false, uncertain: false
  },
  token: "", visible: false, readId: 0, optionsList: emptyOptions, contacts: null as Contacts | null,
  latestProfile: null as Profile | null, latestContacts: null as Contacts | null, visibilityWrite: null as WriteAttempt | null,
  contactDraft: null as { base: Contacts; form: ReturnType<typeof contactsForm> } | null,
  onLoad(q) {
    this.setData({ tab: q.tab === "contacts" || q.section === "contacts" ? "contacts" : q.section === "verifications" ? "verifications" : "basic" })
  },
  onShow() {
    this.visible = true
    const tab = this.data.tab
    const target = pages.profile + (tab === "contacts" ? "?tab=contacts" : tab === "verifications" ? "?section=verifications" : "")
    const account = requireAccount(target)
    if (!account) return
    const token = storage.read()!.sessionToken
    if (this.token && this.token !== token) { wx.reLaunch({ url: pages.profile }); return }
    this.token = token
    const tabs = profileTabs(account.businessIdentity!)
    this.setData({ role: account.businessIdentity, tabs, tab: tabs.some(t => t.key === tab) ? tab : "basic" })
    if (!this.data.busy && (!this.data.profile || this.data.tab === "contacts" && !this.data.contactLoaded)) return this.load()
  },
  onHide() {
    this.visible = false
    this.readId++
    // Remove private values from the rendering tree. Keep unsaved edits in this page instance only.
    if (this.contacts && this.data.contactDirty) this.contactDraft = { base: this.contacts, form: this.data.contact }
    this.contacts = this.latestContacts = null
    this.setData({ contact: contactsForm(), contactLoaded: false, contactDirty: false, hiddenEdits: !!this.contactDraft, contactConflict: false,
      loading: false, latestRead: false, differences: [] })
  },
  onUnload() { this.token = ""; this.onHide(); this.contactDraft = null },
  current() { return !!this.token && this.token === storage.read()?.sessionToken },
  async load() {
    const read = ++this.readId
    this.setData({ loading: true, error: "", notice: "" })
    try {
      if (!this.data.profile) {
        const [profile, opts] = await Promise.all([api.request<Profile>("/me/profile"),
          this.data.role === "TUTOR" ? api.request<ProfileOptions>("/profile-options") : Promise.resolve(emptyOptions)])
        if (!this.current() || read !== this.readId) return
        this.optionsList = opts
        this.applyProfile(profile)
      }
      if (this.data.tab === "contacts" && !this.data.contactLoaded) {
        const c = await api.request<Contacts>("/me/contacts")
        if (!this.current() || read !== this.readId) return
        const draft = this.contactDraft
        this.contactDraft = null
        this.contacts = draft?.base || c
        this.setData({ contact: draft?.form || contactsForm(c), contactLoaded: true, contactDirty: !!draft, hiddenEdits: false,
          contactConflict: !!draft && draft.base.version !== c.version })
      }
    } catch (err) { if (this.current() && read === this.readId) this.setData({ error: message(err) }) }
    finally { if (read === this.readId) this.setData({ loading: false }) }
  },
  applyProfile(profile: Profile, form = profileForm(profile)) {
    const old = this.data.profile
    this.setData({ profile, profileConflict: false })
    this.change(form)
    if (!old || old.avatar_url !== profile.avatar_url) {
      this.setData({ avatar: "" })
      if (profile.avatar_url) void matchAvatar(profile.avatar_url).then(avatar => {
        if (this.current() && this.data.profile?.avatar_url === profile.avatar_url) this.setData({ avatar })
      })
    }
    if (profile.teacher?.public) wx.showShareMenu?.({ menus: ["shareAppMessage"] })
    else wx.hideShareMenu?.({})
  },
  change(form: ProfileForm) {
    this.setData({ form, groups: choiceGroups(this.optionsList, form), initial: Array.from(form.displayName || "我")[0],
      introCount: lengthOf(form.introduction), dirty: JSON.stringify(form) !== JSON.stringify(profileForm(this.data.profile ?? undefined)) })
  },
  async switchTab(e: Tap) {
    const tab = e.currentTarget.dataset.tab as Tab
    if (this.data.busy || this.data.tab === tab || !this.data.tabs.some(t => t.key === tab)) return
    this.setData({ tab, error: "", notice: "", fieldError: "", latestRead: false, differences: [], publishPreview: false })
    wx.pageScrollTo?.({ scrollTop: 0, duration: 0 })
    if (!this.data.profile || tab === "contacts" && !this.data.contactLoaded) return this.load()
  },
  input(e: WechatMiniprogram.Input) {
    if (this.data.busy || this.data.uncertain && this.data.tab !== "contacts") return
    const { key, index } = e.currentTarget.dataset, value = e.detail.value
    this.setData({ notice: "", error: "", fieldError: "" })
    if (this.data.tab === "contacts") {
      if (!this.contacts) return
      const contact = { ...this.data.contact, [key]: value }
      this.setData({ contact, contactDirty: contactsDirty(contact, this.contacts) })
    } else if (index !== undefined) {
      this.change({ ...this.data.form, casesJson: this.data.form.casesJson.map((c, i) => i === Number(index) ? { ...c, [key]: value } : c) })
    } else this.change({ ...this.data.form, [key]: value })
  },
  select(e: Tap) {
    if (this.data.busy || this.data.uncertain) return
    const key = e.currentTarget.dataset.key as ChoiceKey, value = e.currentTarget.dataset.value as string
    const form = this.data.form
    if (key === "trialPolicy") this.change({ ...form, trialPolicy: value })
    else {
      const list = form[key].includes(value) ? form[key].filter(v => v !== value) : [...form[key], value]
      if (key === "teachingStyleTags" && list.length > 3) { this.setData({ error: "最多选择三个教学风格" }); return }
      this.change({ ...form, [key]: list })
    }
    this.setData({ error: "", notice: "", fieldError: "" })
  },
  editCases(e: Tap) {
    if (this.data.busy || this.data.uncertain) return
    const list = this.data.form.casesJson, index = e.currentTarget.dataset.index
    if (index === undefined && list.length < 3) this.change({ ...this.data.form, casesJson: [...list, emptyCase()] })
    if (index !== undefined && list.length > 1) this.change({ ...this.data.form, casesJson: list.filter((_, i) => i !== Number(index)) })
  },
  fields(errors: Record<string, string>) {
    const key = Object.keys(errors)[0]
    if (key) {
      this.setData({ tab: fieldTab(key), fieldError: errors[key], error: Object.values(errors).join("；"), publishPreview: false }, () =>
        wx.pageScrollTo?.({ selector: "#field-" + key.split(/[.\[]/)[0], offsetTop: -148, duration: 150 }))
    }
    return !!key
  },
  async run(task: () => Promise<void>, scope: "profile" | "contacts" | "file" = "profile") {
    if (this.data.busy || !this.current()) return
    this.setData({ busy: true, error: "", notice: "", fieldError: "" })
    try { await task() }
    catch (err) {
      if (!this.current() || cancelled(err)) return
      const contacts = scope === "contacts"
      if (err instanceof ApiFailure && err.code === "VERSION_CONFLICT")
        this.setData({ [contacts ? "contactConflict" : "profileConflict"]: true,
          tab: contacts ? "contacts" : this.data.tab === "resume" ? "resume" : "basic", publishPreview: false, latestRead: false, differences: [] })
      if (scope === "profile" && err instanceof ApiFailure && this.fields(err.fieldErrors)) return
      this.setData({ error: message(err) })
    } finally {
      if (this.current()) {
        this.setData({ busy: false })
        if (this.visible && this.data.tab === "contacts" && !this.data.contactLoaded && !this.data.loading && this.data.profile) void this.load()
      }
    }
  },
  save() {
    const { profile, role, form, profileConflict, uncertain } = this.data
    if (!profile || !role || profileConflict || uncertain || !this.data.dirty) return
    return this.run(async () => {
      if (this.fields(validateProfile(role, form, !!profile.teacher?.public, this.optionsList))) return
      const result = await api.request<Profile>(role === "TUTOR" ? "/me/teacher-profile" : "/me/profile", "PUT",
        profilePayload(role, form, profile.version))
      if (this.current()) { this.applyProfile(result); this.setData({ notice: "资料已保存" }) }
    })
  },
  saveContacts() {
    const { contact, contactDirty, contactConflict } = this.data, original = this.contacts
    if (!original || !contactDirty || contactConflict) return
    return this.run(async () => {
      const error = contactsError(contact)
      if (error) throw new Error(error)
      if (!await confirmAction("保存私密联系方式？", "修改或删除已分享字段后，相关撮合将停止展示联系方式，需双方重新确认。") ||
          !this.current() || this.contacts !== original) return
      const result = await api.request<{ contacts: Contacts; affectedGrantCount: number }>("/me/contacts", "PUT",
        contactsPayload(contact, original.version))
      if (!this.current()) return
      if (this.contactDraft?.base === original) this.contactDraft = null
      if (this.contacts !== original) return
      this.contacts = result.contacts
      this.setData({ contact: contactsForm(result.contacts), contactDirty: false,
        notice: result.affectedGrantCount ? "已保存，相关撮合需双方重新确认" : "私密联系方式已保存" })
    }, "contacts")
  },
  readLatest() {
    return this.run(async () => {
      if (this.data.tab === "contacts") {
        const latest = await api.request<Contacts>("/me/contacts")
        if (!this.current() || !this.visible || !this.contacts) return
        this.latestContacts = latest
        this.setData({ differences: [{ label: "最新手机号", value: latest.phone || "未填写" }, { label: "最新微信号", value: latest.wechat || "未填写" }] })
      } else {
        const latest = await api.request<Profile>("/me/profile")
        if (!this.current() || !this.visible) return
        this.latestProfile = latest
        const form = profileForm(latest), draft = this.data.form
        const differences = (Object.keys(form) as (keyof ProfileForm)[]).filter(k => JSON.stringify(form[k]) !== JSON.stringify(draft[k]))
          .map(k => ({ label: fieldLabels[k], value: compareText(form[k]) }))
        this.setData({ differences: [...differences, { label: "保存版本", value: String(latest.version) }] })
      }
      this.setData({ latestRead: true, notice: "请核对最新保存内容" })
    }, this.data.tab === "contacts" ? "contacts" : "profile")
  },
  resolveConflict(e: Tap) {
    const keep = e.currentTarget.dataset.keep === "yes"
    if (this.data.busy || !this.data.latestRead) return
    if (this.data.tab === "contacts" && this.latestContacts && this.contacts) {
      const contact = reconcileContacts(this.contacts, this.data.contact, this.latestContacts, keep)
      this.contacts = this.latestContacts
      this.setData({ contact, contactConflict: false, contactDirty: contactsDirty(contact, this.contacts) })
    } else if (this.latestProfile && this.data.profile) {
      const latest = this.latestProfile
      this.applyProfile(latest, reconcileForm(profileForm(this.data.profile), this.data.form, profileForm(latest), keep))
    }
    this.latestContacts = this.latestProfile = null
    this.setData({ latestRead: false, differences: [], error: "", notice: keep ? "已保留你的修改，可核对后保存" : "已载入最新保存内容" })
  },
  draftPreview(id: string) {
    const { profile, form } = this.data
    if (!this.current() || !profile?.teacher || storage.read()?.account.id !== id) return null
    return { ...teacherView(previewTeacher(id, profile, form)), avatar: this.data.avatar }
  },
  preview() {
    const id = storage.read()?.account.id
    if (id && this.current() && this.data.profile?.teacher)
      wx.navigateTo({ url: pages.teacher + "?id=" + encodeURIComponent(id) + "&preview=1" })
  },
  previewPublish() {
    const { profile, form, dirty, profileConflict } = this.data
    if (!profile || this.data.busy || this.data.uncertain) return
    const error = visibilityError(profile, dirty, profileConflict, true)
    if (error) { this.setData({ error }); return }
    if (this.fields(validateProfile("TUTOR", form, true, this.optionsList))) return
    this.setData({ tutor: this.draftPreview(storage.read()!.account.id), publishPreview: true, error: "", notice: "" })
  },
  closePreview() { this.setData({ publishPreview: false, tutor: null }) },
  publish() { return this.visibility(true) },
  async visibility(publish: boolean) {
    const { profile, profileConflict, dirty } = this.data
    if (!profile) return
    return this.run(async () => {
      const write: WriteAttempt = this.visibilityWrite ||= new WriteAttempt()
      if (!write.unresolved) {
        const error = visibilityError(profile, dirty, profileConflict, publish)
        if (error) throw new Error(error)
        if (!await confirmAction(publish ? "公开老师资料？" : "停止公开资料？", publish ?
          "需求方可查看已保存的教学资料并邀请你。请确认公开内容与 PDF 已移除私人联系方式。" : "停止后，名片将无法打开，已有撮合关系会保留。") || !this.current()) return
      }
      try {
        const result = await write.send<Profile>({ path: "/me/teacher-profile/" + (publish ? "publish" : "unpublish"),
          method: "POST", body: { expectedVersion: profile.version } })
        if (!this.current()) return
        this.applyProfile(result, this.data.dirty ? this.data.form : profileForm(result))
        this.setData({ notice: result.teacher?.public ? "资料已公开，可以分享名片" : "已停止公开" })
      } finally {
        if (this.current()) this.setData({ uncertain: write.unresolved, publishPreview: false, tutor: null })
      }
    })
  },
  retryVisibility() { if (this.visibilityWrite?.unresolved) return this.visibility(!this.data.profile?.teacher?.public) },
  avatarUpload() {
    return this.run(async () => {
      const file = await selectFile("avatar", false)
      const result = await uploadFile<{ avatar_url: string }>("/upload/avatar", file, {}, () => this.current())
      const session = storage.read(), profile = this.data.profile
      if (!this.current() || !session || !profile) return
      storage.save({ ...session, account: { ...session.account, avatar_url: result.avatar_url } })
      this.setData({ avatar: file.path, profile: { ...profile, avatar_url: result.avatar_url }, notice: "头像已保存" })
    }, "file")
  },
  resume(e: Tap) {
    const profile = this.data.profile, action = e.currentTarget.dataset.action
    if (!profile?.teacher || this.data.profileConflict || this.data.uncertain) return
    return this.run(async () => {
      type Attachment = { version: number; resumePdfUrl: string | null; resumePdfName: string | null }
      let result: Attachment
      if (action === "remove") {
        if (!await confirmAction("删除 PDF 简历？", "删除后，资料页将移除这份附件。") || !this.current()) return
        result = await api.request<Attachment>("/upload/resume?expectedVersion=" + profile.version, "DELETE")
      } else {
        const file = await selectFile("resume", true)
        result = await uploadFile<Attachment>("/upload/resume", file, { expectedVersion: String(profile.version) }, () => this.current())
      }
      if (!this.current()) return
      this.setData({ profile: { ...profile, version: result.version, teacher: { ...profile.teacher!, ...result } },
        notice: result.resumePdfUrl ? "PDF 简历已上传" : "PDF 简历已删除" })
    }, "file")
  },
  openResume() {
    const path = this.data.profile?.teacher?.resumePdfUrl
    if (path) return openFile(path.replace(/^\/api\/v1/, ""), true, () => this.current() && this.visible)
  },
  previewPdf() { return this.run(async () => { await this.openResume() }) },
  verified(e: WechatMiniprogram.CustomEvent<{ school: boolean; skill: boolean }>) {
    const profile = this.data.profile
    if (profile?.teacher) this.setData({ profile: { ...profile, teacher: { ...profile.teacher,
      is_school_verified: e.detail.school, is_skill_verified: e.detail.skill } } })
  },
  onShareAppMessage() {
    const profile = this.data.profile
    if (this.current() && profile?.teacher?.public) return shareCard(true, storage.read()!.account.id, profile.displayName)
    return { title: "邻课坪山", path: "/pages/index/index", imageUrl: "/assets/share.png" }
  },
  async more() {
    if (this.data.busy || !this.current()) return
    const items = [...(this.data.profile?.teacher?.public ? ["停止公开"] : []), "切换账号", "退出登录"]
    try {
      const selected = items[await actions(items)]
      if (!this.current() || !selected) return
      if (selected === "停止公开") return this.visibility(false)
      return this.logout()
    } catch (e) { if (!cancelled(e)) this.setData({ error: message(e) }) }
  },
  logout() {
    return this.run(async () => {
      if ((this.data.dirty || this.data.contactDirty || this.contactDraft) && !await confirmAction("放弃未保存的修改？", "退出后需要重新填写这些修改。")) return
      if (!this.current()) return
      await api.request("/auth/miniprogram/logout", "POST")
      if (this.current()) { storage.clear(); wx.reLaunch({ url: pages.login }) }
    })
  }
})
