import { api } from "../../utils/api"
import { afterLogin, pages, readRedirect, withRedirect } from "../../utils/auth-flow"
import { storage } from "../../utils/storage"
import { message, refreshAccount } from "../../utils/session-flow"
import type { Identity } from "../../utils/domain"
import { idempotencyKey } from "../../utils/uuid"

Page({
  data: { role: "" as Identity | "", confirmed: false, error: "", busy: false, redirect: "" },
  key: "",
  onLoad(query) {
    const redirect = readRedirect(query.redirect)
    this.setData({ redirect })
    const session = storage.read()
    if (!session) wx.reLaunch({ url: withRedirect(pages.login, redirect) })
    else if (session.account.businessIdentity) wx.reLaunch({ url: afterLogin(session.account.businessIdentity, redirect) })
  },
  choose(e: WechatMiniprogram.RadioGroupChange) {
    this.key = ""
    this.setData({ role: e.detail.value as Identity, confirmed: false })
  },
  confirm(e: WechatMiniprogram.CheckboxGroupChange) { this.setData({ confirmed: !!e.detail.value.length }) },
  async submit() {
    const { role, confirmed, busy, redirect } = this.data
    if (!role || !confirmed || busy) return
    this.setData({ busy: true, error: "" })
    try {
      this.key ||= await idempotencyKey()
      await api.request("/me/business-identity", "PUT", { identity: role }, this.key)
      const me = await refreshAccount()
      if (me) wx.reLaunch({ url: afterLogin(me.businessIdentity, redirect) })
    } catch (err) { this.setData({ error: message(err) }) }
    finally { this.setData({ busy: false }) }
  }
})
