import { tabs } from "../../utils/auth-flow"

Component({
  properties: { role: String, active: String },
  data: { items: [] as ReturnType<typeof tabs> },
  observers: { role(role: string) { this.setData({ items: tabs(role) }) } },
  methods: {
    go(event: WechatMiniprogram.TouchEvent) {
      const url = event.currentTarget.dataset.url as string
      if (url !== this.data.active) wx.reLaunch({ url })
    }
  }
})
