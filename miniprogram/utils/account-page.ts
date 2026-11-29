import { api } from "./api"
import { pages } from "./auth-flow"
import { WEB_BASE_URL } from "./config"
import { message, requireAccount } from "./session-flow"
import { storage } from "./storage"

export function accountPage(active: string, title: string, hint: string) {
  Page({
    data: { active, title, hint, role: "", name: "", busy: false, error: "", receipt: false, copied: false },
    webQuery: "",
    onLoad(query) {
      this.webQuery = active === pages.matches ? "view=matches" : active === pages.mine ? "view=requests" : "view=profile"
      if (active === pages.matches && /^[\w-]{1,64}$/.test(query.matchId || "")) {
        this.webQuery += "&match=" + encodeURIComponent(query.matchId!)
        this.setData({ receipt: true })
      }
      if (active === pages.profile && query.section === "contacts") {
        this.webQuery = "view=contacts"
        this.setData({ hint: "请在邻课网页版「我的联系方式」填写手机号或微信。填写后回到详情，重新核对本次交换。" })
      }
    },
    copyLink() {
      wx.setClipboardData({ data: WEB_BASE_URL + "/?" + this.webQuery,
        success: () => this.setData({ copied: true, error: "" }),
        fail: () => this.setData({ error: "复制失败，请重试" })
      })
    },
    onShow() {
      const me = requireAccount(active, active === pages.mine)
      if (me) this.setData({ role: me.businessIdentity || "", name: me.account })
    },
    async logout() {
      if (this.data.busy) return
      const token = storage.read()?.sessionToken
      this.setData({ busy: true, error: "" })
      try {
        await api.request("/auth/miniprogram/logout", "POST")
        if (token === storage.read()?.sessionToken) storage.clear()
        wx.reLaunch({ url: "/pages/index/index" })
      } catch (err) { this.setData({ error: message(err) }) }
      finally { this.setData({ busy: false }) }
    }
  })
}
