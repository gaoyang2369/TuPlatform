import { api } from "../../utils/api"
import { pages } from "../../utils/auth-flow"
import { groupLabels } from "../../utils/display"
import { mergePage } from "../../utils/discovery"
import type { Match } from "../../utils/domain"
import { matchCard } from "../../utils/match-flow"
import { matchAvatar } from "../../utils/page-actions"
import { requireAccount, message } from "../../utils/session-flow"

Page({
  data: {
    role: "",
    active: pages.matches,
    items: [] as ReturnType<typeof matchCard>[],
    avatars: {} as Record<string, string>,
    filters: Object.entries(groupLabels).map(([id, label]) => ({ id, label })),
    filter: "",
    count: 0,
    cursor: "",
    loading: false,
    error: ""
  },
  requestId: "",
  matchId: "",
  generation: 0,
  onLoad(q) {
    this.requestId = q.requestId || ""
    this.matchId = q.matchId || ""
  },
  onShow() {
    const suffix = this.matchId
      ? "?matchId=" + encodeURIComponent(this.matchId)
      : this.requestId
        ? "?requestId=" + encodeURIComponent(this.requestId)
        : ""
    const me = requireAccount(pages.matches + suffix)
    if (!me) return
    this.setData({ role: me.businessIdentity! })
    if (this.matchId) {
      const id = this.matchId
      this.matchId = ""
      wx.navigateTo({ url: pages.matchDetail + "?id=" + encodeURIComponent(id), fail: () => this.load(false) })
      return
    }
    return this.load(false)
  },
  onHide() {
    this.generation++
  },
  onUnload() {
    this.generation++
  },
  async load(append: boolean) {
    const gen = ++this.generation
    this.setData({ loading: true, error: "", ...(!append ? { items: [], avatars: {}, count: 0, cursor: "" } : {}) })
    try {
      const q = Object.entries({
        state: this.data.filter,
        requestId: this.requestId,
        cursor: append ? this.data.cursor : ""
      })
        .filter(([, v]) => v)
        .map(([k, v]) => k + "=" + encodeURIComponent(v))
        .join("&")
      const page = await api.request<{ items: Match[]; nextCursor: string | null }>(
        "/me/matches" + (q ? "?" + q : "")
      )
      if (gen !== this.generation) return
      const rows = page.items.map(matchCard)
      const items = mergePage(this.data.items, rows).sort((a, b) => Number(b.waiting) - Number(a.waiting))
      this.setData({ items, count: items.filter((m) => m.waiting).length, cursor: page.nextCursor || "" })
      for (const m of items.filter((m) => m.avatarPath && !this.data.avatars[m.id]))
        void matchAvatar(m.avatarPath).then((avatar) => {
          if (gen === this.generation && avatar)
            this.setData({ ["avatars." + m.id]: avatar })
        })
    } catch (e) {
      if (gen === this.generation) this.setData({ error: message(e) })
    } finally {
      if (gen === this.generation) this.setData({ loading: false })
    }
  },
  filter(e: WechatMiniprogram.TouchEvent) {
    this.setData({ filter: e.currentTarget.dataset.id })
    return this.load(false)
  },
  refresh() {
    return this.load(false)
  },
  onPullDownRefresh() {
    return this.refresh().finally(() => wx.stopPullDownRefresh())
  },
  onReachBottom() {
    if (this.data.cursor && !this.data.loading) return this.load(true)
  },
  open(e: WechatMiniprogram.TouchEvent) {
    wx.navigateTo({ url: pages.matchDetail + "?id=" + encodeURIComponent(e.currentTarget.dataset.id) })
  },
  browse() {
    wx.reLaunch({ url: this.data.role === "TUTOR" ? pages.requests : pages.teachers })
  }
})
