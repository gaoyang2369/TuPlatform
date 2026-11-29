import { api } from "./api"
import { pages } from "./auth-flow"
import { WEB_BASE_URL } from "./config"
import type { Contacts } from "./match-composer"
import { confirmAction } from "./page-actions"
import { message, requireAccount } from "./session-flow"
import { storage } from "./storage"

export function accountPage(active: string, title: string, hint: string) {
  Page({
    data: {
      active,
      title,
      hint,
      role: "",
      name: "",
      busy: false,
      error: "",
      copied: false,
      contacts: false,
      loaded: false,
      phone: "",
      wechat: "",
      dirty: false,
      notice: ""
    },
    original: null as Contacts | null,
    epoch: 0,
    onLoad(q) {
      this.setData({ contacts: q.tab === "contacts" || q.section === "contacts" })
    },
    onShow() {
      const me = requireAccount(this.data.contacts ? pages.profile + "?tab=contacts" : active)
      if (!me) return
      this.setData({ role: me.businessIdentity || "", name: me.account })
      if (this.data.contacts) return this.load()
    },
    clear() {
      this.epoch++
      this.original = null
      this.setData({ phone: "", wechat: "", loaded: false, dirty: false, busy: false })
    },
    onHide() {
      this.clear()
    },
    onUnload() {
      this.clear()
    },
    async load() {
      const epoch = ++this.epoch
      this.setData({ error: "", busy: true })
      try {
        const c = await api.request<Contacts>("/me/contacts")
        if (epoch === this.epoch) {
          this.original = c
          this.setData({ phone: c.phone || "", wechat: c.wechat || "", loaded: true, dirty: false })
        }
      } catch (e) {
        if (epoch === this.epoch) this.setData({ error: message(e) })
      } finally {
        if (epoch === this.epoch) this.setData({ busy: false })
      }
    },
    input(e: WechatMiniprogram.Input) {
      this.setData({ [e.currentTarget.dataset.key]: e.detail.value, notice: "" })
      this.setData({
        dirty:
          this.data.phone !== (this.original?.phone || "") || this.data.wechat !== (this.original?.wechat || "")
      })
    },
    async saveContacts() {
      const epoch = this.epoch
      if (this.data.busy || !this.original || !this.data.dirty) return
      this.setData({ busy: true, error: "", notice: "" })
      try {
        if (
          !(await confirmAction(
            "保存私密联系方式？",
            "已分享的字段发生变化时，相关撮合将暂停展示，需双方重新确认。"
          )) ||
          epoch !== this.epoch
        )
          return
        const r = await api.request<{ contacts: Contacts; affectedGrantCount: number }>("/me/contacts", "PUT", {
          expectedVersion: this.original.version,
          phone: this.data.phone || null,
          wechat: this.data.wechat || null
        })
        if (epoch !== this.epoch) return
        this.original = r.contacts
        this.setData({
          dirty: false,
          notice: r.affectedGrantCount ? "已保存，相关撮合需要重新确认。" : "联系方式已保存。"
        })
      } catch (e) {
        if (epoch === this.epoch) this.setData({ error: message(e) })
      } finally {
        if (epoch === this.epoch) this.setData({ busy: false })
      }
    },
    copyLink() {
      wx.setClipboardData({
        data: WEB_BASE_URL + "/?view=profile",
        success: () => this.setData({ copied: true, error: "" }),
        fail: () => this.setData({ error: "复制失败，请重试" })
      })
    },
    async logout() {
      if (this.data.busy) return
      const token = storage.read()?.sessionToken
      this.setData({ busy: true, error: "" })
      try {
        await api.request("/auth/miniprogram/logout", "POST")
        if (token === storage.read()?.sessionToken) storage.clear()
        wx.reLaunch({ url: "/pages/index/index" })
      } catch (e) {
        this.setData({ error: message(e) })
      } finally {
        this.setData({ busy: false })
      }
    }
  })
}
