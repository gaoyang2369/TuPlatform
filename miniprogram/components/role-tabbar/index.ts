import { tabs } from "../../utils/auth-flow"
import { confirmAction } from "../../utils/page-actions"

Component({
  properties: { role: String, active: String, locked: Boolean, confirmDiscard: Boolean },
  data: { items: [] as ReturnType<typeof tabs> },
  observers: { role(role: string) { this.setData({ items: tabs(role) }) } },
  methods: {
    async go(event: WechatMiniprogram.TouchEvent) {
      const url = event.currentTarget.dataset.url as string
      if (this.data.locked || url === this.data.active) return
      if (this.data.confirmDiscard && !await confirmAction("放弃未保存的修改？", "离开资料页后需要重新填写这些修改。")) return
      wx.reLaunch({ url })
    }
  }
})
