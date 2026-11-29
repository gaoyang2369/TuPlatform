import { api, ApiFailure } from "./api"
import { pages, withRedirect } from "./auth-flow"
import { API_BASE_URL } from "./config"
import type { PublicRequest, PublicTeacher, Profile } from "./domain"
import { teacherView, requestView } from "./listing-display"
import { IntentAttempt, intentBody, publicProfileVersion, shareCard, type Contacts, type Intent } from "./match-composer"
import { message, requireAccount } from "./session-flow"
import { storage } from "./storage"
import { idempotencyKey } from "./uuid"

interface Review {
  id: string; parent_name: string; grade: string | null; subject: string | null
  tags: string[]; content: string | null; reply_content: string | null; sub_scores: Record<string,number>
}
type ReviewRow = Review & { scores: {label:string; value:number}[] }

export function detailPage(teacher: boolean) {
  Page({
    data: { teacher, id: "", shared: false, target: "", role: "", logged: false, loading: true, error: "",
      tutor: null as ReturnType<typeof teacherView> | null, request: null as ReturnType<typeof requestView> | null,
      reviews: [] as ReviewRow[], reviewCursor: null as string | null, reviewError: "", reviewBusy: false,
      opened: false, busy: false, ready: false, unknown: false, introduction: "", formError: "", needsProfile: false,
      contacts: null as Contacts | null, fileError: "" },
    profileVersion: -1, submissionId: "", generation: 0, actorToken: "", attempt: null as IntentAttempt | null,
    visible: false, sending: false, sentId: "",
    onLoad(query) {
      const id = query.id || "", shared = teacher && query.shared === "1"
      const target = (teacher ? pages.teacher : pages.request) + "?id=" + encodeURIComponent(id) + (shared ? "&shared=1" : "")
      this.setData({id, shared, target})
    },
    onShow() {
      this.visible = true
      const account = teacher && !this.data.shared ? requireAccount(this.data.target,true) : storage.read()?.account
      if (teacher && !this.data.shared && !account) return
      this.setData({role: account?.businessIdentity || "", logged: !!account})
      const sameActor = this.actorToken && this.actorToken === storage.read()?.sessionToken
      if (!sameActor) {
        this.attempt = null
        this.sentId = ""
        this.setData({ opened: false, unknown: false, introduction: "", formError: "" })
      }
      if (this.sentId) { this.showMatch(); return }
      if (this.data.opened && (this.sending || this.attempt?.unknown) && sameActor) return
      return this.load()
    },
    onHide() {
      this.visible = false
      this.generation++
      this.setData({contacts:null, ready:false, opened: this.sending || !!this.attempt?.unknown, reviewBusy:false})
    },
    onUnload() { this.visible = false; this.actorToken = ""; this.generation++ },
    showMatch() {
      wx.reLaunch({url:pages.matches + "?matchId=" + encodeURIComponent(this.sentId)})
    },
    async load() {
      const gen = ++this.generation
      this.setData({loading:true, error:"", request:null, tutor:null, reviews:[], reviewCursor:null, reviewError:"", reviewBusy:false, fileError:""})
      try {
        if (!/^[\w-]{1,64}$/.test(this.data.id)) throw new Error("分享链接缺少有效编号，请重新打开")
        const id = encodeURIComponent(this.data.id)
        if (teacher) {
          const t = await api.request<PublicTeacher>((this.data.shared ? "/public/teachers/" : "/teachers/") + id)
          if (gen !== this.generation) return
          this.profileVersion = t.profileVersion
          this.setData({ tutor: teacherView(t) })
          if (!this.data.shared) void this.loadReviews()
        } else {
          const r = await api.request<PublicRequest>("/public/requests/" + id)
          if (gen !== this.generation) return
          this.submissionId = r.submissionId
          this.setData({request:requestView(r)})
        }
      } catch (err) { if (gen === this.generation) this.setData({error:message(err)}) }
      finally { if (gen === this.generation) this.setData({loading:false}) }
    },
    async loadReviews() {
      if (this.data.reviewBusy || this.data.shared) return
      const gen = this.generation
      this.setData({reviewBusy:true, reviewError:""})
      try {
        const cursor = this.data.reviewCursor
        const p = await api.request<{items:Review[]; nextCursor:string|null}>("/teachers/" + encodeURIComponent(this.data.id) +
          "/reviews" + (cursor ? "?cursor=" + encodeURIComponent(cursor) : ""))
        if (gen === this.generation) {
          const rows = p.items.map(item => ({ ...item, scores:Object.entries(item.sub_scores).map(([label,value]) => ({label,value})) }))
          this.setData({ reviews:[...this.data.reviews,...rows], reviewCursor:p.nextCursor })
        }
      } catch (err) { if (gen === this.generation) this.setData({reviewError:message(err)}) }
      finally { if (gen === this.generation) this.setData({reviewBusy:false}) }
    },
    onShareAppMessage() {
      return shareCard(teacher,this.data.id,this.data.tutor?.title || this.data.request?.title || "邻课",this.data.tutor?.direction)
    },
    async preview() {
      const path = this.data.tutor?.resume, session = storage.read()
      if (!path || !session || !/^\/api\/v1\/resumes\/[\w-]+\.pdf$/.test(path)) return
      this.setData({fileError:""})
      try {
        const file = await new Promise<WechatMiniprogram.DownloadFileSuccessCallbackResult>((resolve,reject) =>
          wx.downloadFile({ url: API_BASE_URL + path.slice("/api/v1".length), success:resolve, fail:reject,
            header:{ Authorization:"Bearer " + session.sessionToken,"X-Account-Id":session.account.id } }))
        if (storage.read()?.sessionToken !== session.sessionToken) return
        if (file.statusCode === 401) await api.request("/me")
        if (file.statusCode !== 200) throw new Error()
        await new Promise<void>((resolve,reject) => wx.openDocument({
          filePath:file.tempFilePath, fileType:"pdf", success:() => resolve(), fail:reject
        }))
      } catch { this.setData({fileError:"无法预览简历，请重新打开资料后再试"}) }
    },
    async open() {
      if (this.data.busy) return
      const session = storage.read()
      if (!session || !session.account.businessIdentity) {
        wx.navigateTo({ url:withRedirect(session ? pages.identity : pages.login,this.data.target) })
        return
      }
      if (session.account.businessIdentity !== (teacher ? "REQUESTER" : "TUTOR")) return
      const gen = this.generation
      this.actorToken = session.sessionToken
      this.setData({opened:true,busy:true,ready:false,contacts:null,needsProfile:false,formError:""})
      try {
        if (!teacher) {
          const profile = await api.request<Profile>("/me/profile")
          if (gen !== this.generation) return
          if (!profile.teacher?.public) this.setData({needsProfile:true})
          this.profileVersion = publicProfileVersion(profile)
        }
        const contacts = await api.request<Contacts>("/me/contacts")
        if (gen === this.generation && this.actorToken === storage.read()?.sessionToken) this.setData({contacts, ready:true})
      } catch (err) { if (gen === this.generation) this.setData({formError:message(err)}) }
      finally { this.setData({busy:false}) }
    },
    intro(e: WechatMiniprogram.Input) { if (!this.data.unknown) this.setData({introduction:e.detail.value}) },
    close() {
      if (this.data.busy || this.data.unknown) return
      this.setData({opened:false, contacts:null, ready:false, formError:""})
    },
    profile(e: WechatMiniprogram.TouchEvent) {
      wx.navigateTo({url:pages.profile + (e.currentTarget.dataset.contacts ? "?section=contacts" : "")})
    },
    async reread() {
      if (this.data.busy || this.data.unknown) return
      this.close()
      await this.load()
      if (!this.data.error) await this.open()
    },
    noop() {},
    async send() {
      if (this.data.busy || !this.data.ready && !this.data.unknown) return
      const session = storage.read()
      if (!session || session.sessionToken !== this.actorToken) { wx.reLaunch({url:"/pages/index/index"}); return }
      this.sending = true
      this.setData({busy:true,formError:""})
      try {
        const attempt: IntentAttempt = this.attempt ||= new IntentAttempt()
        const id = await attempt.send(() => {
          const intent: Intent = teacher ? {kind:"DIRECT_INVITATION",tutorUserId:this.data.id,
            expectedTeacherProfileVersion:this.profileVersion,introduction:this.data.introduction} :
            {kind:"APPLICATION",requestId:this.data.id,expectedSubmissionId:this.submissionId,expectedTeacherProfileVersion:this.profileVersion}
          return intentBody(session.account.businessIdentity,intent,this.data.contacts!)
        }, idempotencyKey, (body,key) => {
          if (session.sessionToken !== this.actorToken || storage.read()?.sessionToken !== session.sessionToken)
            throw new ApiFailure(409,"SESSION_CHANGED","账号已变化")
          return api.request("/matches","POST",body,key)
        })
        if (storage.read()?.sessionToken !== session.sessionToken) return
        this.sentId = id
        if (this.visible) this.showMatch()
      } catch (err) {
        const unknown = !!this.attempt?.unknown
        this.setData({unknown,ready:false,formError:unknown ? "上次结果尚未确认，请重试同一次意向。" : message(err),
          needsProfile:err instanceof ApiFailure && err.code === "PROFILE_REQUIRED"})
      } finally { this.sending = false; this.setData({busy:false}) }
    }
  })
}
