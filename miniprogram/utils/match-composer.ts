import { pages } from "./auth-flow"
import type { Identity, Profile } from "./domain"

export interface Contacts { version: number; phone: string | null; wechat: string | null }
export type Intent =
  | { kind: "DIRECT_INVITATION"; tutorUserId: string; expectedTeacherProfileVersion: number; introduction: string }
  | { kind: "APPLICATION"; requestId: string; expectedSubmissionId: string; expectedTeacherProfileVersion: number }

export function intentBody(role: Identity | null, intent: Intent, contacts: Contacts) {
  const direct = intent.kind === "DIRECT_INVITATION"
  if (role !== (direct ? "REQUESTER" : "TUTOR")) throw new Error("当前身份无法发出本次意向")
  if (!Number.isSafeInteger(contacts.version) || contacts.version < 0 ||
    !Number.isSafeInteger(intent.expectedTeacherProfileVersion) || intent.expectedTeacherProfileVersion < 0) throw new Error("请重新读取并核对资料")
  if (direct ? !intent.tutorUserId : !intent.requestId || !intent.expectedSubmissionId) throw new Error("请重新读取意向对象")
  if (direct && [...intent.introduction.trim()].length > 500) throw new Error("留言最多 500 字")
  return { ...intent, ...(direct ? { introduction: intent.introduction.trim() } : {}), contactExchange: { agree: true, expectedVersion: contacts.version } }
}
export function publicProfileVersion(profile: Profile) {
  if (!profile.teacher?.public) throw new Error("请先完善并公开本人老师资料，再投递需求")
  return profile.version
}
export function unknownOutcome(err: unknown) {
  const e = err as { status?: number; code?: string } | null
  return !e?.status || e.status >= 500 || e.code === "INVALID_RESPONSE"
}
type Body = ReturnType<typeof intentBody>
export class IntentAttempt {
  private pending: { key: string; body: Body } | null = null
  get unknown() { return this.pending !== null }
  async send(build: () => Body, newKey: () => Promise<string>, post: (body: Body,key: string) => Promise<{match:{id:string}}>) {
    if (!this.pending) {
      const body = build()
      this.pending = { body, key: await newKey() }
    }
    try {
      const { body, key } = this.pending
      const result = await post(body,key)
      if (!result?.match?.id) throw new Error("上次意向结果待确认")
      this.pending = null
      return result.match.id
    } catch (err) {
      if (!unknownOutcome(err)) this.pending = null
      throw err
    }
  }
}
export function shareCard(teacher: boolean, id: string, title: string, direction = "") {
  return {
    title: [title, teacher && direction].filter(Boolean).join(" · ").slice(0,64) + " - 邻课坪山",
    path: (teacher ? pages.teacher : pages.request) + "?id=" + encodeURIComponent(id) + (teacher ? "&shared=1" : ""),
    // Native shares otherwise capture the current viewport, which may include the sender's exchange notice.
    imageUrl: "/assets/share.png"
  }
}
