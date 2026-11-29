import { api } from "../../utils/api"
import { pages } from "../../utils/auth-flow"
import { mergePage } from "../../utils/discovery"
import type { SavedRequest } from "../../utils/domain"
import { confirmAction } from "../../utils/page-actions"
import { recommendations } from "../../utils/recommendations"
import { requestRow } from "../../utils/request-draft"
import { message, requireAccount } from "../../utils/session-flow"

Page({
  data: {
    role: "",
    active: pages.mine,
    items: [] as ReturnType<typeof requestRow>[],
    cursor: "",
    loading: false,
    busy: false,
    error: "",
    notice: "",
    recommended: {} as Record<string, Awaited<ReturnType<typeof recommendations>>>
  },
  gen: 0,
  onShow() {
    const me = requireAccount(pages.mine, true)
    if (me) {
      this.setData({ role: me.businessIdentity! })
      return this.refresh()
    }
  },
  onHide() {
    this.gen++
  },
  onUnload() {
    this.gen++
  },
  refresh() {
    return this.load(false)
  },
  async load(append: boolean) {
    const gen = ++this.gen
    this.setData({ loading: true, error: "", ...(!append ? { items: [], cursor: "", recommended: {} } : {}) })
    try {
      const p = await api.request<{ items: SavedRequest[]; nextCursor: string | null }>(
        "/me/requests" + (append ? "?cursor=" + encodeURIComponent(this.data.cursor) : "")
      )
      if (gen !== this.gen) return
      const items = mergePage(this.data.items, p.items.map(requestRow))
      this.setData({ items, cursor: p.nextCursor || "" })
      await Promise.all(
        items
          .filter((r) => r.status === "PENDING_REVIEW" && !this.data.recommended[r.id])
          .map((r) => this.readTeachers(r.id, gen))
      )
    } catch (e) {
      if (gen === this.gen) this.setData({ error: message(e) })
    } finally {
      if (gen === this.gen) this.setData({ loading: false })
    }
  },
  async readTeachers(id: string, gen: number) {
    const rec = await recommendations(id)
    if (gen === this.gen) this.setData({ ["recommended." + id]: rec })
  },
  retryTeachers(e: WechatMiniprogram.TouchEvent) {
    return this.readTeachers(e.currentTarget.dataset.id, this.gen)
  },
  teacher(e: WechatMiniprogram.TouchEvent) {
    wx.navigateTo({ url: pages.teacher + "?id=" + encodeURIComponent(e.currentTarget.dataset.id) })
  },
  onPullDownRefresh() {
    return this.refresh().finally(() => wx.stopPullDownRefresh())
  },
  onReachBottom() {
    if (this.data.cursor && !this.data.loading) return this.load(true)
  },
  open(e: WechatMiniprogram.TouchEvent) {
    const id = e.currentTarget.dataset.id
    wx.navigateTo({ url: pages.editor + (id ? "?id=" + encodeURIComponent(id) : "?create=1") })
  },
  async remove(e: WechatMiniprogram.TouchEvent) {
    if (this.data.busy) return
    const r = this.data.items.find((r) => r.id === e.currentTarget.dataset.id),
      gen = this.gen
    if (!r?.deletable) return
    this.setData({ busy: true, error: "", notice: "" })
    try {
      if (!(await confirmAction("删除草稿？", "「" + r.title + "」删除后无法恢复。")) || gen !== this.gen) return
      await api.request("/requests/" + encodeURIComponent(r.id), "DELETE", { expectedVersion: r.version })
      if (gen === this.gen) {
        this.setData({ notice: "草稿已删除。" })
        await this.refresh()
      }
    } catch (e) {
      if (gen === this.gen) this.setData({ error: message(e) })
    } finally {
      this.setData({ busy: false })
    }
  }
})
