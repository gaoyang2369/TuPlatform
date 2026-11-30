import { api } from "../../utils/api"
import { actions, cancelled, openFile, selectFile, uploadFile, type LocalFile } from "../../utils/profile-files"
import { message } from "../../utils/session-flow"
import { storage } from "../../utils/storage"

type Kind = "student_id" | "skill_cert"
interface Proof {
  id: string; verify_type: Kind; status: "pending" | "approved" | "rejected"; reject_reason?: string; proof_available: boolean
}
const labels = { pending: "审核中", approved: "已通过", rejected: "已驳回" }
function cards(records: Proof[]) {
  return (["student_id", "skill_cert"] as const).map(kind => {
    const proof = records.find(r => r.verify_type === kind)
    return { kind, title: kind === "student_id" ? "本校学籍" : "技能证书", id: proof?.id || "",
      status: proof ? labels[proof.status] : "未提交", reason: proof?.reject_reason || "",
      available: !!proof?.proof_available, editable: !proof || proof.status === "rejected" }
  })
}
type Tap = WechatMiniprogram.TouchEvent
const owners = new WeakMap<object, string>()
const hidden = new WeakSet<object>()
Component({
  data: { cards: cards([]), files: {} as Partial<Record<Kind, LocalFile>>, agreed: false,
    busy: false, loaded: false, error: "", notice: "" },
  lifetimes: {
    attached() { owners.set(this, storage.read()?.sessionToken || ""); void this.load() },
    detached() { owners.delete(this) }
  },
  pageLifetimes: { show() { hidden.delete(this) }, hide() { hidden.add(this) } },
  methods: {
    current() { return owners.has(this) && owners.get(this) === storage.read()?.sessionToken },
    async run(task: () => Promise<void>) {
      if (this.data.busy || !this.current()) return
      this.setData({ busy: true, error: "", notice: "" })
      try { await task() }
      catch (err) { if (this.current() && !cancelled(err)) this.setData({ error: message(err) }) }
      finally { if (this.current()) this.setData({ busy: false }) }
    },
    async read() {
      const records = await api.request<Proof[]>("/verifications")
      if (!this.current()) return
      this.setData({ loaded: true, cards: cards(records) })
      this.triggerEvent("verified", { school: records.some(r => r.verify_type === "student_id" && r.status === "approved"),
        skill: records.some(r => r.verify_type === "skill_cert" && r.status === "approved") })
    },
    load() { return this.run(() => this.read()) },
    choose(e: Tap) {
      const kind = e.currentTarget.dataset.kind as Kind
      return this.run(async () => {
        const index = await actions(["从相册/拍照选图片", "从微信聊天选 PDF"])
        try {
          const file = await selectFile("verification", index === 1)
          if (this.current()) this.setData({ files: { ...this.data.files, [kind]: file } })
        } catch (err) {
          if (!cancelled(err) && this.current()) {
            const files = { ...this.data.files }
            delete files[kind]
            this.setData({ files })
          }
          throw err
        }
      })
    },
    agree(e: WechatMiniprogram.CheckboxGroupChange) { this.setData({ agreed: !!e.detail.value.length }) },
    submit(e: Tap) {
      const kind = e.currentTarget.dataset.kind as Kind, file = this.data.files[kind]
      if (!file || !this.data.cards.find(c => c.kind === kind)?.editable || kind === "student_id" && !this.data.agreed) return
      return this.run(async () => {
        const data: Record<string, string> = { verify_type: kind }
        if (kind === "student_id") data.policiesAccepted = "true"
        const record = await uploadFile<Proof>("/verifications", file, data, () => this.current())
        if (!this.current()) return
        const updated = cards([record]).find(c => c.kind === kind)!
        const files = { ...this.data.files }
        delete files[kind]
        this.setData({ files, agreed: kind === "student_id" ? false : this.data.agreed,
          cards: this.data.cards.map(c => c.kind === kind ? updated : c), notice: "材料已提交，等待审核" })
      })
    },
    preview(e: Tap) {
      const card = this.data.cards.find(c => c.kind === e.currentTarget.dataset.kind)
      if (card?.available) return this.run(() => openFile("/verifications/" + encodeURIComponent(card.id) + "/proof",
        false, () => this.current() && !hidden.has(this)))
    }
  }
})
