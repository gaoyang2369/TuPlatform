import { api } from "./api"
import { pages, withRedirect } from "./auth-flow"
import { areaNames, categoryNames, modeNames, type ProfileOptions, type PublicTeacher, type PublicRequest } from "./domain"
import { bands, mergePage, nextPage, resetFilters, selectedCounts, type Choice, type Filters, type Listing, type Slice } from "./discovery"
import { teacherCard, requestCard } from "./listing-display"
import { message, requireAccount } from "./session-flow"
import { storage } from "./storage"

type Group = "area" | "mode" | "price"
type Card = ReturnType<typeof teacherCard> | ReturnType<typeof requestCard>
const choices = (codes: string[], names: Record<string,string>) => codes.map(code => ({code, label: names[code] || code}))

export function discoveryPage(kind: Listing) {
  const teacher = kind === "teachers", active = pages[kind]
  Page({
    data: { teacher, active, account: false, role: "", loading: true, error: "", optionsError: "",
      categories: [] as Choice[], areas: [] as Choice[], modes: [] as Choice[], filters: resetFilters(),
      count: selectedCounts(resetFilters()), panel: "", options: [] as (Choice & {checked:boolean})[],
      items: [] as Card[], cursor: null as string | null },
    generation: 0, started: false, loadedOptions: false,
    onShow() {
      const account = teacher ? requireAccount(active, true) : storage.read()?.account
      if (teacher && !account) return
      this.setData({ role: account?.businessIdentity || "", account: !!account })
      if (!this.started) { this.started = true; return this.refresh() }
    },
    onUnload() { this.generation++ },
    async loadOptions() {
      this.setData({ optionsError: "" })
      try {
        if (teacher) {
          const o = await api.request<ProfileOptions>("/profile-options")
          this.setData({ categories: choices(o.categoryCodes,categoryNames), areas: choices(o.areaCodes,areaNames), modes: choices(o.serviceModes,modeNames) })
        } else {
          const o = await api.request<{categories:string[]; districts:Choice[]; serviceModes:string[]}>("/publishing-options")
          this.setData({ categories: choices(o.categories,categoryNames), areas: o.districts, modes: choices(o.serviceModes,modeNames) })
        }
        this.loadedOptions = true
      } catch (err) { this.setData({optionsError: message(err)}) }
    },
    async refresh() {
      await Promise.all([this.loadedOptions || this.loadOptions(), this.load(true)])
    },
    async onPullDownRefresh() {
      try { await this.refresh() } finally { wx.stopPullDownRefresh() }
    },
    onReachBottom() { if (this.data.cursor && !this.data.loading && !this.data.error) return this.load(false) },
    retry() { return this.load(!this.data.items.length) },
    async load(reset: boolean) {
      if (!reset && this.data.loading) return
      const generation = ++this.generation
      const current = () => generation === this.generation
      if (reset) this.setData({ items: [], cursor: null })
      this.setData({ loading: true, error: "" })
      try {
        const page = await nextPage(kind, this.data.filters, this.data.cursor,
          path => api.request<Slice<PublicTeacher | PublicRequest>>(path), current)
        if (!current()) return
        const cards = page.items.map(item => teacher ? teacherCard(item as PublicTeacher) : requestCard(item as PublicRequest))
        this.setData({ items: mergePage(this.data.items,cards), cursor: page.nextCursor })
      } catch (err) { if (current()) this.setData({ error: message(err) }) }
      finally { if (current()) this.setData({ loading: false }) }
    },
    apply(filters: Filters) {
      this.setData({ filters, count: selectedCounts(filters) })
      this.panelOptions(this.data.panel)
      return this.load(true)
    },
    reset() { this.setData({ panel: "" }); return this.apply(resetFilters()) },
    category(e: WechatMiniprogram.TouchEvent) {
      const category = String(e.currentTarget.dataset.code || "")
      const study = teacher || !category || category === "EXTRACURRICULAR_STUDY"
      return this.apply({ ...this.data.filters, category, ...(!study ? { grade: "", subject: "" } : {}) })
    },
    open(e: WechatMiniprogram.TouchEvent) {
      const panel = String(e.currentTarget.dataset.panel)
      this.setData({ panel })
      this.panelOptions(panel)
    },
    panelOptions(panel: string) {
      const source = panel === "area" ? this.data.areas : panel === "mode" ? this.data.modes :
        panel === "price" ? bands.filter(b => teacher || b.code !== "negotiable") : []
      this.setData({ options: source.map(({code,label}) => ({code,label,checked:this.data.filters[panel as Group].includes(code)})) })
    },
    toggle(e: WechatMiniprogram.TouchEvent) {
      const group = this.data.panel as Group, code = String(e.currentTarget.dataset.code)
      const selected = this.data.filters[group]
      return this.apply({ ...this.data.filters, [group]: selected.includes(code) ? selected.filter(x => x !== code) : [...selected,code] })
    },
    study(e: WechatMiniprogram.Input) { return this.apply({ ...this.data.filters, [e.currentTarget.dataset.key]: e.detail.value.trim() }) },
    flag(e: WechatMiniprogram.SwitchChange) { return this.apply({ ...this.data.filters, [e.currentTarget.dataset.key]: e.detail.value }) },
    close() { this.setData({panel:""}) },
    noop() {},
    detail(e: WechatMiniprogram.TouchEvent) {
      wx.navigateTo({ url: (teacher ? pages.teacher : pages.request) + "?id=" + encodeURIComponent(e.currentTarget.dataset.id) })
    },
    login() { wx.navigateTo({url: withRedirect(pages.login, active)}) }
  })
}
