import { api } from "../../utils/api"
import type { Me } from "../../utils/domain"
import { storage } from "../../utils/storage"

Page({
  data: { loading: true, error: "", name: "", role: "" },
  onShow() { this.refresh() },
  login() { wx.navigateTo({ url: "/pages/login/index" }) },
  async refresh() {
    this.setData({ loading: true, error: "", name: "", role: "" })
    try {
      if (!storage.read()) return
      const me = await api.request<Me>("/me")
      this.setData({ name: me.account, role: me.businessIdentity === "TUTOR" ? "老师" : me.businessIdentity === "REQUESTER" ? "需求方" : "尚未选择身份" })
    } catch (err) { this.setData({ error: (err as Error).message }) }
    finally { this.setData({ loading: false }) }
  },
  async logout() {
    if (this.data.loading) return
    this.setData({ loading: true })
    try {
      await api.request("/auth/miniprogram/logout", "POST")
      storage.clear()
      await this.refresh()
    } catch (err) { this.setData({ loading: false, error: (err as Error).message }) }
  }
})
