import type { Me } from "./domain"

export interface Session {
  sessionToken: string
  account: Me
}
const key = "linke.session.v1"
export const storage = {
  read(): Session | null {
    const value = wx.getStorageSync(key)
    return typeof value?.sessionToken === "string" && value.account?.id ? value : null
  },
  save(session: Session) { wx.setStorageSync(key, session) },
  clear() { wx.removeStorageSync(key) }
}
