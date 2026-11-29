// 与网页版 PolicyPage 的注册协议保持一致。
Page({
  data: { privacy: false },
  onLoad(query) { this.setData({ privacy: query.privacy === "1" }) }
})
