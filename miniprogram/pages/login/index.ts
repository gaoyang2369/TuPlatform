import { api } from "../../utils/api"
import { storage, type Session } from "../../utils/storage"

Page({
  data: { account: "", password: "", error: "", loading: false },
  onLoad(query) {
    if (query.expired) this.setData({ error: "登录已失效，请重新登录" })
  },
  accountInput(e: WechatMiniprogram.Input) { this.setData({ account: e.detail.value }) },
  passwordInput(e: WechatMiniprogram.Input) { this.setData({ password: e.detail.value }) },
  async login() {
    if (this.data.loading) return
    const { account, password } = this.data
    this.setData({ loading: true, error: "" })
    try {
      const session = await api.request<Session>("/auth/miniprogram/login", "POST", { account: account.trim(), password })
      storage.save(session)
      this.setData({ password: "" })
      wx.reLaunch({ url: "/pages/index/index" })
    } catch (err) { this.setData({ error: (err as Error).message }) }
    finally { this.setData({ loading: false }) }
  }
})
