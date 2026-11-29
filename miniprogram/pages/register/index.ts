import { api } from "../../utils/api"
import { readRedirect, withRedirect, pages } from "../../utils/auth-flow"
import { message } from "../../utils/session-flow"

interface Registration { registrationFlowId: string; registrationContext: string; mailAccepted: boolean }

Page({
  data: { forgot: false, done: false, busy: false, error: "", notice: "", redirect: "",
    account: "", email: "", password: "", confirm: "", adult: false, policies: false },
  registration: null as Registration | null,
  onLoad(query) {
    this.setData({ forgot: query.mode === "forgot", redirect: readRedirect(query.redirect) })
    wx.setNavigationBarTitle({ title: this.data.forgot ? "找回密码" : "注册账号" })
  },
  input(e: WechatMiniprogram.Input) {
    this.setData({ [e.currentTarget.dataset.key]: e.detail.value })
  },
  check(e: WechatMiniprogram.CheckboxGroupChange) {
    this.setData({ adult: e.detail.value.includes("adult"), policies: e.detail.value.includes("policies") })
  },
  async submit() {
    if (this.data.busy) return
    this.setData({ busy: true, error: "", notice: "" })
    const { forgot, email, account, password, confirm, adult, policies } = this.data
    try {
      if (forgot) {
        await api.request("/auth/forgot-password", "POST", { email: email.trim() })
        this.setData({ done: true, notice: "如果邮箱符合找回条件，你将收到重置链接。请在邮件中设置新密码，再返回登录。" })
      } else {
        if (confirm !== password) throw new Error("两次输入的密码不一致")
        if (!adult || !policies) throw new Error("请确认已年满 18 岁，并阅读同意协议与政策")
        this.registration = await api.request<Registration>("/auth/register", "POST", {
          account: account.trim(), email: email.trim(), password, adultConfirmed: adult, policiesAccepted: policies
        })
        this.setData({ done: true, password: "", confirm: "", notice: this.registration.mailAccepted ?
          "请打开验证邮件，按提示输入注册密码完成验证，再返回登录。" : "账号已创建，验证邮件暂未发出。请在此页重发。" })
      }
    } catch (err) { this.setData({ error: message(err) }) }
    finally { this.setData({ busy: false }) }
  },
  async resend() {
    if (!this.registration || this.data.busy) return
    this.setData({ busy: true, error: "" })
    try {
      const { registrationFlowId, registrationContext } = this.registration
      const { accepted } = await api.request<{ accepted: boolean }>("/auth/resend-verification", "POST", { registrationFlowId, registrationContext })
      this.setData({ notice: accepted ? "已受理重新发送请求，请查看收件箱或垃圾邮件。" : "邮件暂未发出，请稍后再试。" })
    } catch (err) { this.setData({ error: message(err) }) }
    finally { this.setData({ busy: false }) }
  },
  login() { wx.reLaunch({ url: withRedirect(pages.login, this.data.redirect) }) }
})
