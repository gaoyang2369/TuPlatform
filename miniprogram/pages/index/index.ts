import { afterLogin } from "../../utils/auth-flow"
import { refreshAccount, message } from "../../utils/session-flow"

Page({
  data: { loading: true, error: "" },
  onShow() { return this.refresh() },
  async refresh() {
    this.setData({ loading: true, error: "" })
    try {
      const account = await refreshAccount()
      if (account) wx.reLaunch({ url: afterLogin(account.businessIdentity) })
    } catch (err) { this.setData({ error: message(err) }) }
    finally { this.setData({ loading: false }) }
  }
})
