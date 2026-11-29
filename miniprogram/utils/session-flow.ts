import { api, ApiFailure } from "./api"
import { afterLogin, pages, withRedirect } from "./auth-flow"
import type { Me } from "./domain"
import { storage } from "./storage"

export async function refreshAccount() {
  const session = storage.read()
  if (!session) return null
  const account = await api.request<Me>("/me")
  if (storage.read()?.sessionToken !== session.sessionToken) throw new Error("账号已变化，请重新进入")
  storage.save({ ...session, account })
  return account
}

export function requireAccount(target: string, requesterOnly = false) {
  const session = storage.read()
  if (!session || !session.account.businessIdentity || requesterOnly && session.account.businessIdentity !== "REQUESTER") {
    const url = session ? afterLogin(session.account.businessIdentity, target) : withRedirect(pages.login, target)
    wx.reLaunch({ url })
    return null
  }
  return session.account
}

export function message(err: unknown) {
  if (err instanceof ApiFailure) return Object.values(err.fieldErrors).filter(Boolean).join("；") || err.message
  return err instanceof Error ? err.message : "操作失败，请重试"
}
