import { api, ApiFailure } from "../../utils/api"
import { pages } from "../../utils/auth-flow"
import { reviewBody, type ReviewForm } from "../../utils/match-flow"
import { WriteAttempt, type Write } from "../../utils/page-actions"
import { localTime } from "../../utils/display"
import { message, requireAccount } from "../../utils/session-flow"
import { storage } from "../../utils/storage"

interface Review {
  id: string
  roundId: string
  mine: boolean
  published: boolean
  overallScore: number
  subScores: Record<string, number>
  tags: string[]
  content: string
  replyContent: string | null
  createdAt: string
}
interface ReviewPage {
  roundId: string
  canSubmit: boolean
  form: ReviewForm
  reviews: Review[]
}
function row(r: Review, round: string) {
  return {
    ...r,
    title: (r.roundId === round ? "" : "往期 · ") + (r.mine ? "我给对方的评价" : "对方给我的评价"),
    date: localTime(r.createdAt),
    dimensions: Object.entries(r.subScores).map(([name, score]) => ({ name, score }))
  }
}
Page({
  data: {
    id: "",
    round: "",
    loading: true,
    busy: false,
    unknown: false,
    error: "",
    notice: "",
    canSubmit: false,
    dimensions: [] as string[],
    tags: [] as { label: string; selected: boolean }[],
    scores: {} as Record<string, number>,
    stars: [1, 2, 3, 4, 5],
    content: "",
    reviews: [] as ReturnType<typeof row>[],
    replies: {} as Record<string, string>
  },
  form: null as ReviewForm | null,
  attempt: null as WriteAttempt | null,
  gen: 0,
  token: "",
  onLoad(q) {
    this.setData({ id: q.id || "", round: q.roundId || "" })
  },
  onShow() {
    const me = requireAccount(
      pages.reviews + "?id=" + encodeURIComponent(this.data.id) + "&roundId=" + encodeURIComponent(this.data.round)
    )
    if (!me) return
    const token = storage.read()!.sessionToken
    if (this.token !== token) {
      this.attempt = new WriteAttempt()
      this.setData({ scores: {}, tags: [], content: "", replies: {}, unknown: false, notice: "" })
    }
    this.token = token
    return this.load()
  },
  onHide() {
    this.gen++
    this.setData({ reviews: [], canSubmit: false })
  },
  onUnload() {
    this.gen++
  },
  async load() {
    const gen = ++this.gen
    this.form = null
    this.setData({ loading: true, error: "", canSubmit: false, reviews: [] })
    try {
      const p = await api.request<ReviewPage>("/matches/" + encodeURIComponent(this.data.id) + "/reviews")
      if (gen !== this.gen || this.token !== storage.read()?.sessionToken) return
      if (p.roundId !== this.data.round) throw new Error("这段联系已进入新轮次，请返回撮合详情重新打开。")
      this.form = p.form
      const selected = this.data.tags.filter((t) => t.selected).map((t) => t.label)
      this.setData({
        canSubmit: p.canSubmit,
        dimensions: p.form.dimensions,
        tags: p.form.tags.map((label) => ({ label, selected: selected.includes(label) })),
        reviews: p.reviews.filter((r) => r.mine || r.published).map((r) => row(r, p.roundId))
      })
    } catch (e) {
      if (gen === this.gen) this.setData({ error: message(e) })
    } finally {
      if (gen === this.gen) this.setData({ loading: false })
    }
  },
  score(e: WechatMiniprogram.TouchEvent) {
    if (!this.data.busy && !this.data.unknown)
      this.setData({
        scores: { ...this.data.scores, [e.currentTarget.dataset.name]: Number(e.currentTarget.dataset.n) }
      })
  },
  tag(e: WechatMiniprogram.TouchEvent) {
    if (this.data.busy || this.data.unknown) return
    const tag = e.currentTarget.dataset.tag
    const selected = this.data.tags.filter((t) => t.selected)
    if (selected.length === 4 && !selected.some((t) => t.label === tag)) {
      this.setData({ error: "最多选择 4 个标签" })
      return
    }
    this.setData({
      error: "",
      tags: this.data.tags.map((t) => (t.label === tag ? { ...t, selected: !t.selected } : t))
    })
  },
  input(e: WechatMiniprogram.Input) {
    const id = e.currentTarget.dataset.id
    if (id) this.setData({ replies: { ...this.data.replies, [id]: e.detail.value } })
    else this.setData({ content: e.detail.value })
  },
  async save(e: WechatMiniprogram.TouchEvent) {
    const attempt = this.attempt
    if (!attempt || this.data.loading || this.data.busy || !this.form) return
    const gen = this.gen
    this.setData({ busy: true, error: "", notice: "" })
    try {
      let write: Write | undefined
      if (!attempt.unresolved) {
        const id = e.currentTarget.dataset.id
        if (id) {
          const r = this.data.reviews.find((r) => r.id === id)
          if (!r || r.mine || !r.published || r.replyContent) return
          const content = this.data.replies[id] || ""
          if (!content.trim() || Array.from(content).length > 200) throw new Error("请填写 1 至 200 字的回复")
          write = { path: "/reviews/" + encodeURIComponent(id) + "/reply", method: "POST", body: { content } }
        } else {
          if (!this.data.canSubmit) return
          write = {
            path: "/matches/" + encodeURIComponent(this.data.id) + "/reviews",
            method: "POST",
            body: reviewBody(
              this.data.round,
              this.form,
              this.data.scores,
              this.data.tags.filter((t) => t.selected).map((t) => t.label),
              this.data.content
            )
          }
        }
      }
      await attempt.send(write)
      if (gen !== this.gen) return
      this.setData({ notice: "已提交。", unknown: false, canSubmit: false, replies: {}, content: "", scores: {} })
      await this.load()
    } catch (e) {
      if (gen === this.gen) {
        if (e instanceof ApiFailure && e.status === 409) {
          this.form = null
          this.setData({ canSubmit: false, reviews: [] })
        }
        this.setData({ error: message(e) })
      }
    } finally {
      if (attempt === this.attempt) this.setData({ busy: false, unknown: attempt.unresolved })
    }
  }
})
