import type { Identity } from "./domain"

export const pages = {
  teachers: "/pages/teachers/index", requests: "/pages/requests/index",
  identity: "/pages/identity/index", login: "/pages/login/index",
  matches: "/pages/matches/index", profile: "/pages/profile/index", mine: "/pages/my-requests/index",
  teacher: "/pages/teacher-detail/index", request: "/pages/request-detail/index",
  matchDetail: "/pages/match-detail/index", reviews: "/pages/match-reviews/index", editor: "/pages/request-editor/index"
}

export function safeRedirect(value = "") {
  if ([pages.teachers, pages.requests, pages.profile, pages.matches, pages.mine].includes(value)) return value
  if (/^\/pages\/(teacher-detail|request-detail)\/index\?id=[\w-]{1,64}(&shared=1)?$/.test(value)) return value
  if (/^\/pages\/matches\/index\?(matchId|requestId)=[\w-]{1,64}$/.test(value)) return value
  if (/^\/pages\/(match-detail|request-editor)\/index\?id=[\w-]{1,64}$/.test(value)) return value
  if (/^\/pages\/match-reviews\/index\?id=[\w-]{1,64}&roundId=[\w-]{1,64}$/.test(value)) return value
  if ([pages.editor + "?create=1", pages.profile + "?tab=contacts", pages.profile + "?section=verifications"].includes(value)) return value
  return ""
}

export function readRedirect(value?: string) {
  try { return safeRedirect(decodeURIComponent(value || "")) } catch { return "" }
}

export function withRedirect(page: string, redirect: string) {
  return safeRedirect(redirect) ? page + "?redirect=" + encodeURIComponent(redirect) : page
}

export function afterLogin(role: Identity | null, redirect = "") {
  if (!role) return withRedirect(pages.identity, redirect)
  const target = safeRedirect(redirect)
  const requesterOnly = target === pages.teachers || target === pages.mine || target.startsWith(pages.editor + "?") ||
    (target.startsWith(pages.teacher + "?") && !target.endsWith("&shared=1"))
  if (target && (!requesterOnly || role === "REQUESTER")) return target
  return role === "REQUESTER" ? pages.teachers : pages.requests
}

export function tabs(role: string) {
  if (role !== "REQUESTER" && role !== "TUTOR") return []
  const requester = role === "REQUESTER"
  return [
    ...(requester ? [{ label: "发现老师", url: pages.teachers }, { label: "我的需求", url: pages.mine }]
      : [{ label: "浏览需求", url: pages.requests }]),
    { label: "撮合进度", url: pages.matches }, { label: requester ? "我的" : "我的资料", url: pages.profile }
  ]
}
