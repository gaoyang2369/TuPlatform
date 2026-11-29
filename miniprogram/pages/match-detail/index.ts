import { api, ApiFailure } from "../../utils/api"
import { pages } from "../../utils/auth-flow"
import type { Match, PublicTeacher, PublicRequest } from "../../utils/domain"
import { teacherView, requestView } from "../../utils/listing-display"
import {
  actionText,
  consentBody,
  contactStage,
  disclosed,
  exchangeNotice,
  lifecycle,
  matchCard,
  privateFields,
  reviewEntry,
  stepper,
  type Action,
  type Grant,
  type OwnContacts
} from "../../utils/match-flow"
import { confirmAction, matchAvatar, WriteAttempt, type Write } from "../../utils/page-actions"
import { message, requireAccount } from "../../utils/session-flow"
import { storage } from "../../utils/storage"

Page({
  data: {
    id: "",
    loading: true,
    busy: false,
    error: "",
    notice: "",
    unknown: false,
    conflict: false,
    card: null as ReturnType<typeof matchCard> | null,
    steps: [] as ReturnType<typeof stepper>,
    panel: null as ReturnType<typeof lifecycle> | null,
    contactsAllowed: false,
    grant: null as Pick<Grant, "myConsent" | "requiresReconfirmation" | "canViewContacts"> | null,
    hasOwn: false,
    ...privateFields(),
    review: "",
    expanded: false,
    again: false,
    introduction: "",
    snapshot: [] as { label: string; value: string }[],
    recordNote: ""
  },
  epoch: 0,
  visible: false,
  writing: false,
  checking: false,
  timer: 0,
  actor: "",
  token: "",
  match: null as Match | null,
  grant: null as Grant | null,
  own: null as OwnContacts | null,
  attempt: null as WriteAttempt | null,
  operation: "",
  path: "",
  onLoad(q) {
    this.setData({ id: q.id || "" })
    this.path = "/matches/" + encodeURIComponent(q.id || "")
  },
  onShow() {
    const me = requireAccount(pages.matchDetail + "?id=" + encodeURIComponent(this.data.id))
    if (!me) return
    this.visible = true
    this.setData({ busy: this.writing })
    const token = storage.read()!.sessionToken
    if (this.token !== token) {
      this.attempt = new WriteAttempt()
      this.setData({ unknown: false, conflict: false, expanded: false, notice: "" })
    }
    this.setData({ unknown: !!this.attempt?.unresolved })
    this.actor = me.id
    this.token = token
    clearInterval(this.timer)
    this.timer = setInterval(() => {
      if (
        this.data.contactsAllowed &&
        !this.checking &&
        !this.data.busy &&
        !this.data.loading &&
        !this.data.unknown &&
        !this.data.conflict
      )
        void this.checkConsent()
    }, 15000)
    return this.refresh()
  },
  active(epoch: number) {
    return this.visible && epoch === this.epoch && this.token === storage.read()?.sessionToken
  },
  hide() {
    clearInterval(this.timer)
    this.visible = false
    this.checking = false
    this.epoch++
    this.own = null
    this.grant = null
    this.match = null
    this.setData({
      ...privateFields(),
      grant: null,
      card: null,
      snapshot: [],
      hasOwn: false,
      contactsAllowed: false,
      panel: null
    })
  },
  onHide() {
    this.hide()
  },
  onUnload() {
    this.hide()
    this.attempt = null
  },
  async refresh() {
    const epoch = ++this.epoch
    this.checking = false
    this.own = null
    this.grant = null
    this.match = null
    this.setData({
      ...privateFields(),
      grant: null,
      card: null,
      contactsAllowed: false,
      panel: null,
      error: "",
      loading: true,
      conflict: false
    })
    try {
      const { exact_address: _discard, ...m } = await api.request<Match & { exact_address?: string }>(this.path)
      if (!this.active(epoch)) return
      this.match = m
      const card = matchCard(m)
      const tutor = teacherView(m.teacherSnapshot)
      const req = requestView(m.submissionSnapshot as PublicRequest)
      const snapshot = [
        ...(m.requestId
          ? [
              {
                label: "发起时的需求",
                value: [
                  req.title,
                  req.publisher,
                  req.goal,
                  req.rate,
                  ...req.facts.map((f) => f.value),
                  req.note,
                  req.expectations
                ]
                  .filter(Boolean)
                  .join("\n")
              }
            ]
          : []),
        {
          label: "发起时的老师资料",
          value: [
            tutor.title,
            tutor.education,
            tutor.rate,
            ...tutor.facts.map((f) => f.label + " · " + f.value),
            m.teacherSnapshot.introduction,
            tutor.experience,
            ...tutor.styles,
            ...tutor.cases.map((c) => [c.student_grade, c.focus, c.outcome].join(" · "))
          ]
            .filter(Boolean)
            .join("\n")
        }
      ].filter((s) => s.value)
      this.setData({
        card,
        snapshot,
        introduction: m.requestId ? "" : m.submissionSnapshot.introduction || "",
        review: reviewEntry(m),
        again: m.canInitiateAgain,
        contactsAllowed: contactStage(m.state),
        steps: stepper(m.state, false),
        panel: lifecycle(m, this.actor, false),
        recordNote: [
          m.requestExpired && "原需求已到期，本轮已有意向仍可回应。",
          !m.teacherPublic && "老师已停止公开。",
          (m.teacherProfileChanged || m.submissionChanged) && "资料已有更新，此处保留发起时的记录。"
        ]
          .filter(Boolean)
          .join("")
      })
      if (card.avatarPath)
        void matchAvatar(card.avatarPath).then((avatar) => {
          if (this.active(epoch)) this.setData({ "card.avatar": avatar })
        })
      if (contactStage(m.state)) await this.readConsent(epoch, false)
    } catch (e) {
      if (this.active(epoch)) this.setData({ error: message(e) })
    } finally {
      if (this.active(epoch)) this.setData({ loading: false })
    }
  },
  async readConsent(epoch: number, reveal: boolean) {
    const m = this.match
    if (!m || !contactStage(m.state)) return
    const [g, c] = await Promise.all([
      api.request<Grant>(this.path + "/contact-consent?" + (reveal ? "reveal=true" : "statusOnly=true")),
      api.request<OwnContacts>("/me/contacts")
    ])
    if (!this.active(epoch)) return
    if (g.roundId !== m.roundId) throw new Error("联系已进入新轮次，请重新读取进度")
    let address = ""
    if (reveal && g.canViewContacts && m.myRole === "TUTOR" && m.requestId) {
      const detail = await api.request<Match & { exact_address?: string }>(this.path)
      if (!this.active(epoch)) return
      const status = await api.request<Grant>(this.path + "/contact-consent?statusOnly=true")
      if (!this.active(epoch)) return
      if (
        detail.roundId !== g.roundId ||
        !contactStage(detail.state) ||
        !status.canViewContacts ||
        status.roundId !== g.roundId ||
        status.version !== g.version
      )
        throw new ApiFailure(409, "CONTACT_FIELD_CHANGED", "联系方式授权已变化，请重新读取")
      address = detail.exact_address || ""
    }
    const keep = this.data.revealed && g.canViewContacts && this.grant?.version === g.version
    this.own = c
    this.grant = {
      roundId: g.roundId,
      version: g.version,
      myConsent: g.myConsent,
      canViewContacts: g.canViewContacts,
      requiresReconfirmation: g.requiresReconfirmation
    }
    this.setData({
      grant: this.grant,
      hasOwn: !!(c.phone || c.wechat),
      steps: stepper(m.state, g.canViewContacts),
      panel: lifecycle(m, this.actor, g.canViewContacts),
      ...(reveal ? disclosed(m, g, address) : keep ? {} : privateFields())
    })
  },
  async checkConsent(reveal = false) {
    const epoch = ++this.epoch
    this.checking = true
    try {
      await this.readConsent(epoch, reveal)
    } catch (e) {
      if (this.active(epoch)) {
        this.grant = null
        this.own = null
        this.setData({
          ...privateFields(),
          grant: null,
          error: message(e),
          conflict: e instanceof ApiFailure && e.status === 409,
          panel: this.match && lifecycle(this.match, this.actor, false)
        })
      }
    } finally {
      if (epoch === this.epoch) this.checking = false
    }
  },
  reveal() {
    if (!this.data.busy && !this.data.unknown && !this.data.conflict && this.grant?.canViewContacts)
      return this.checkConsent(true)
  },
  copy() {
    if (this.data.revealed && this.data.wechat) wx.setClipboardData({ data: this.data.wechat })
  },
  call() {
    if (this.data.revealed && this.data.phone) wx.makePhoneCall({ phoneNumber: this.data.phone })
  },
  profile() {
    wx.navigateTo({ url: pages.profile + "?tab=contacts" })
  },
  toggle() {
    this.setData({ expanded: !this.data.expanded })
  },
  reviews() {
    if (this.match)
      wx.navigateTo({
        url:
          pages.reviews +
          "?id=" +
          encodeURIComponent(this.data.id) +
          "&roundId=" +
          encodeURIComponent(this.match.roundId)
      })
  },
  async prepare(action: string): Promise<Write | null> {
    const m = this.match!,
      epoch = this.epoch
    if (action === "agree" || action === "stop") {
      if (!this.grant || !this.own) return null
      const agree = action === "agree",
        body = consentBody(m, this.grant, this.own, agree)
      if (
        !(await confirmAction(
          agree ? "同意交换联系方式？" : "停止分享？",
          agree ? exchangeNotice(this.own) : "双方将无法在这里查看联系方式。对方已保存的信息不受影响。"
        ))
      )
        return null
      return { path: this.path + "/contact-consent", method: agree ? "PUT" : "DELETE", body }
    }
    if (action === "again") {
      if (!m.canInitiateAgain) return null
      if (m.myRole === "TUTOR" || !m.requestId) {
        const url =
          m.myRole === "TUTOR"
            ? pages.request + "?id=" + encodeURIComponent(m.requestId!)
            : pages.teacher + "?id=" + encodeURIComponent(m.teacherSnapshot.id)
        wx.navigateTo({ url })
        return null
      }
      const [teacher, request, c] = await Promise.all([
        api.request<PublicTeacher>("/teachers/" + encodeURIComponent(m.teacherSnapshot.id)),
        api.request<PublicRequest>("/public/requests/" + encodeURIComponent(m.requestId)),
        api.request<OwnContacts>("/me/contacts")
      ])
      if (
        !this.active(epoch) ||
        !(await confirmAction(
          "再次邀请老师？",
          request.title + " · " + teacher.displayName + "\n" + exchangeNotice(c)
        ))
      )
        return null
      return {
        path: "/matches",
        method: "POST",
        body: {
          kind: "INVITATION",
          requestId: m.requestId,
          tutorUserId: teacher.id,
          expectedSubmissionId: request.submissionId,
          expectedTeacherProfileVersion: teacher.profileVersion,
          contactExchange: { agree: true, expectedVersion: c.version }
        }
      }
    }
    const id = action as Action
    if (!this.data.panel?.actions.some((a) => a.id === id)) return null
    const contacts = id === "accept" ? await api.request<OwnContacts>("/me/contacts") : null
    if (
      !this.active(epoch) ||
      !(await confirmAction(
        actionText[id][0] + "？",
        actionText[id][1] + (contacts ? exchangeNotice(contacts) : "")
      ))
    )
      return null
    return {
      path: this.path + "/" + action,
      method: "POST",
      body: {
        roundId: m.roundId,
        expectedVersion: m.version,
        ...(contacts ? { contactExchange: { agree: true, expectedVersion: contacts.version } } : {})
      }
    }
  },
  async act(e: WechatMiniprogram.TouchEvent) {
    if (
      this.writing ||
      !this.active(this.epoch) ||
      this.data.busy ||
      this.data.loading ||
      this.data.conflict ||
      !this.match ||
      !this.attempt
    )
      return
    const epoch = ++this.epoch,
      attempt: WriteAttempt = this.attempt
    this.checking = false
    this.writing = true
    this.setData({ busy: true, error: "", notice: "" })
    try {
      let write: Write | undefined
      if (!attempt.unresolved) {
        this.operation = e.currentTarget.dataset.action
        write = (await this.prepare(this.operation)) || undefined
        if (!write || !this.active(epoch)) return
      }
      this.setData(privateFields())
      const result = await attempt.send<{ match?: { id: string } }>(write)
      if (!this.active(epoch)) {
        if (this.visible && this.attempt === attempt && this.token === storage.read()?.sessionToken)
          await this.refresh()
        return
      }
      this.setData({ unknown: false, notice: "操作已保存。" })
      if (this.operation === "again" && result?.match?.id && result.match.id !== this.data.id) {
        wx.redirectTo({ url: pages.matchDetail + "?id=" + encodeURIComponent(result.match.id) })
        return
      }
      await this.refresh()
    } catch (err) {
      if (this.active(epoch))
        this.setData({
          error: message(err),
          unknown: attempt.unresolved,
          conflict: err instanceof ApiFailure && err.status === 409,
          ...privateFields()
        })
    } finally {
      this.writing = false
      if (this.visible && this.attempt === attempt) this.setData({ busy: false, unknown: attempt.unresolved })
    }
  }
})
