import type { Match } from "./domain"
import { matchLabel, matchSummary, localTime } from "./display"
import type { Contacts } from "./match-composer"
export interface OwnContacts extends Contacts {
  fieldVersions: { phone: number; wechat: number }
}
export interface Grant {
  roundId: string
  version: number
  myConsent: boolean
  canViewContacts: boolean
  requiresReconfirmation: boolean
  otherSharedContacts?: { phone?: string; wechat?: string }
}
export const privateFields = () => ({ phone: "", wechat: "", address: "", revealed: false })
export const contactStage = (state: Match["state"]) => ["MUTUAL", "in_cooperation", "completed"].includes(state)
export function disclosed(match: Match, grant: Grant, address = "") {
  if (!contactStage(match.state) || grant.roundId !== match.roundId || !grant.canViewContacts)
    return privateFields()
  return {
    phone: grant.otherSharedContacts?.phone || "",
    wechat: grant.otherSharedContacts?.wechat || "",
    address: match.myRole === "TUTOR" && match.requestId ? address : "",
    revealed: true
  }
}
export function exchangeNotice(c: Contacts) {
  const values = [c.phone && "手机号 " + c.phone, c.wechat && "微信 " + c.wechat].filter(Boolean)
  return values.length
    ? "双方同意后，本轮将向对方分享你的" + values.join("、") + "。"
    : "你尚未填写联系方式。之后填写并同意交换，才会向对方分享。"
}
export function consentBody(m: Match, g: Grant, c: OwnContacts, agree: boolean) {
  if (!contactStage(m.state) || m.roundId !== g.roundId) throw new Error("联系轮次已变化，请重新读取")
  const version = { roundId: m.roundId, expectedGrantVersion: g.version }
  if (!agree) return version
  const fields = [c.phone && "PHONE", c.wechat && "WECHAT"].filter(Boolean)
  if (!fields.length) throw new Error("请先填写联系方式")
  return { ...version, agree: true, selectedFields: fields, expectedContactFieldVersions: c.fieldVersions }
}
export function matchCard(m: Match) {
  const name =
    (m.myRole === "REQUESTER" ? m.teacherSnapshot.displayName : m.submissionSnapshot.publisherDisplayName) ||
    "邻课用户"
  return {
    id: m.id,
    name,
    initial: Array.from(name)[0],
    avatar: "",
    avatarPath: m.avatar_url || "",
    waiting: m.waitingForMe,
    source: m.requestId ? m.submissionSnapshot.title : "直接邀请",
    badge: matchLabel(m),
    summary: matchSummary(m),
    link: m.waitingForMe ? "去回应" : m.state === "MUTUAL" ? "去联系" : "查看详情"
  }
}
const steps = ["发出意向", "对方回应", "双方确认", "交换联系方式", "试课/合作中", "完结互评"]
export function stepper(state: Match["state"], shared: boolean) {
  const current = {
    WAITING: 1,
    REJECTED: 1,
    WITHDRAWN: 0,
    MUTUAL: shared ? 3 : 2,
    in_cooperation: 4,
    completed: 5,
    closed_no_deal: 3
  }[state]
  const ended = ["WITHDRAWN", "REJECTED", "closed_no_deal"].includes(state)
  return steps.map((label, i) => ({
    label,
    phase: i < current ? "done" : i > current ? "later" : ended ? "ended" : "current",
    mark: i < current ? "✓" : i === current && ended ? "止" : String(i + 1)
  }))
}
export const actionText = {
  accept: ["接受意向", "接受后双方达成互选。"],
  reject: ["婉拒", "婉拒后，本轮意向将结束。"],
  "withdraw-intent": ["撤回意向", "撤回后，对方将无法接受本轮意向。"],
  "request-cooperation": ["已约试课 / 开始合作", "请在约好试课或开始合作后发起，对方会收到确认提醒。"],
  "confirm-cooperation": ["确认开始合作", "确认后双方将进入合作中。"],
  "close-no-deal": ["沟通后暂未合作", "本轮停止展示联系方式，也不会进入互评。"],
  "request-completion": ["标记阶段完结", "请在试课或本阶段合作结束后发起。"],
  "confirm-completion": ["确认阶段完结", "确认后双方将获得 14 天互评资格。"],
  "continue-cooperation": ["仍在合作", "本次完结请求将取消，之后可重新发起。"]
} as const
export type Action = keyof typeof actionText
export function lifecycle(m: Match, actor: string, shared: boolean) {
  const actions: Action[] = []
  let hint = matchSummary(m)
  if (m.state === "WAITING") {
    if (m.canAccept) actions.push("accept")
    if (m.canReject) actions.push("reject")
    if (m.canWithdraw) actions.push("withdraw-intent")
  } else if (m.state === "MUTUAL" && shared) {
    const sender = m.cooperationRequestedBy
    hint = sender
      ? (sender === actor ? "已发起合作确认" : "对方已发起合作确认") + "，3 天内无异议将进入合作中。"
      : "约好试课或开始合作后，可以在此记录进展。"
    if (sender !== actor) actions.push(sender ? "confirm-cooperation" : "request-cooperation")
    actions.push("close-no-deal")
  } else if (m.state === "in_cooperation") {
    const sender = m.completionRequestedBy
    if (!sender) actions.push("request-completion")
    else {
      hint = (sender === actor ? "已发起完结确认" : "对方已标记阶段完结") + "，3 天内无异议将自动完结。"
      if (sender !== actor) actions.push("confirm-completion", "continue-cooperation")
    }
  } else if (m.state === "completed") {
    const deadline = localTime(m.reviewDeadlineAt)
    hint = deadline ? "本阶段已完结，互评截止于 " + deadline + "（北京时间）。" : "本阶段已完结。"
  }
  return { hint, actions: actions.map((id) => ({ id, label: actionText[id][0] })) }
}
export function reviewEntry(m: Match, now = Date.now()) {
  if (m.state === "completed") {
    if (m.reviewsPublished) return "查看互评"
    if (m.ownReviewSubmitted) return "已提交评价，等待双盲公开"
    const days = Math.ceil((Date.parse(m.reviewDeadlineAt || "") - now) / 86400000)
    if (m.reviewEligible && days > 0) return "去评价（剩余 " + days + " 天）"
    return "查看互评"
  }
  return m.hasPastReviews ? "查看往期互评" : ""
}
export interface ReviewForm {
  dimensions: string[]
  tags: string[]
}
export function reviewBody(
  roundId: string,
  form: ReviewForm,
  scores: Record<string, number>,
  tags: string[],
  content: string
) {
  if (
    !form.dimensions.length ||
    !form.dimensions.every((d) => Number.isInteger(scores[d]) && scores[d] >= 1 && scores[d] <= 5)
  )
    throw new Error("请为每个维度选择 1 至 5 星")
  if (tags.length > 4 || new Set(tags).size !== tags.length || tags.some((t) => !form.tags.includes(t)))
    throw new Error("请选择最多 4 个快捷标签")
  if (Array.from(content).length > 300) throw new Error("评语最多 300 字")
  return { roundId, subScores: Object.fromEntries(form.dimensions.map((d) => [d, scores[d]])), tags, content }
}
