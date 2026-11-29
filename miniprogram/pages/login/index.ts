import { api } from "../../utils/api"
import { afterLogin, readRedirect } from "../../utils/auth-flow"
import { message } from "../../utils/session-flow"
import { storage, type Session } from "../../utils/storage"

Page({
  data: { account: "", password: "", error: "", loading: false, redirect: "", returnQuery: "" },
  onLoad(query) {
    const redirect = readRedirect(query.redirect)
    this.setData({ redirect, returnQuery: encodeURIComponent(redirect), error: query.expired === "1" ? "登录已失效，请重新登录" : "" })
  },
  accountInput(e: WechatMiniprogram.Input) { this.setData({ account: e.detail.value }) },
  passwordInput(e: WechatMiniprogram.Input) { this.setData({ password: e.detail.value }) },
  async login() {
    if (this.data.loading) return
    const { account, password, redirect } = this.data
    if (!account.trim() || !password) { this.setData({ error: "请填写账号和密码" }); return }
    this.setData({ loading: true, error: "" })
    try {
      const session = await api.request<Session>("/auth/miniprogram/login", "POST", { account: account.trim(), password })
      storage.save(session)
      this.setData({ password: "" })
      wx.reLaunch({ url: afterLogin(session.account.businessIdentity, redirect) })
    } catch (err) { this.setData({ error: message(err) }) }
    finally { this.setData({ loading: false }) }
  }
})
