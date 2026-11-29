import type { PublicRequest, PublicTeacher } from "./domain"

export type Listing = "teachers" | "requests"
export interface Choice { code: string; label: string }
export interface Filters {
  category: string; area: string[]; mode: string[]; price: string[]
  grade: string; subject: string; trialOnly: boolean; verifiedOnly: boolean
}
export function resetFilters(): Filters {
  return { category: "", area: [], mode: [], price: [], grade: "", subject: "", trialOnly: false, verifiedOnly: false }
}
export function selectedCounts(f: Filters) {
  const study = Number(!!f.grade.trim()) + Number(!!f.subject.trim())
  const more = Number(f.trialOnly) + Number(f.verifiedOnly)
  return { area: f.area.length, mode: f.mode.length, price: f.price.length, study, more,
    total: Number(!!f.category) + f.area.length + f.mode.length + f.price.length + study + more }
}
export const bands = [
  { code: "under100", label: "低于 100 元", min: 0, max: 100 },
  { code: "100to200", label: "100 至不足 200 元", min: 100, max: 200 },
  { code: "200plus", label: "200 元及以上", min: 200, max: Infinity },
  { code: "negotiable", label: "面议", min: 0, max: 0 }
]
export function listPath(kind: Listing, f: Filters, cursor: string | null) {
  const teacher = kind === "teachers"
  const params: Record<string, string> = {
    categoryCode: f.category, [teacher ? "areaCode" : "districtCode"]: f.area.length === 1 ? f.area[0] : "",
    serviceMode: f.mode.length === 1 ? f.mode[0] : "", grade: f.grade.trim(), subject: f.subject.trim(),
    trial_only: teacher && f.trialOnly ? "true" : "", verified_only: teacher && f.verifiedOnly ? "true" : "", cursor: cursor || ""
  }
  const query = Object.entries(params).filter(([,v]) => v).map(([k,v]) => k + "=" + encodeURIComponent(v)).join("&")
  return (teacher ? "/teachers" : "/public/requests") + (query ? "?" + query : "")
}
export function matchesFilters(kind: Listing, f: Filters, item: PublicTeacher | PublicRequest) {
  const t = item as PublicTeacher, r = item as PublicRequest
  const teacher = kind === "teachers"
  const areas = teacher ? t.areaCodes : [String(r.districtCode || "SZ_PINGSHAN")]
  const modes = teacher ? t.serviceModes : [String(r.serviceMode)]
  if (f.area.length > 1 && !areas.some(code => f.area.includes(code))) return false
  if (f.mode.length > 1 && !modes.some(code => f.mode.includes(code))) return false
  if (!f.price.length) return true
  const min = teacher ? t.priceMin : r.budgetMin, max = teacher ? t.priceMax : r.budgetMax
  if (min == null || max == null) return f.price.includes("negotiable")
  return bands.some(b => b.code !== "negotiable" && f.price.includes(b.code) && Number(max) >= b.min && Number(min) < b.max)
}
export interface Slice<T> { items: T[]; nextCursor: string | null }
export function mergePage<T extends { id: string }>(previous: T[], incoming: T[]) {
  const seen = new Set<string>()
  return [...previous, ...incoming].filter(item => {
    if (seen.has(item.id)) return false
    seen.add(item.id)
    return true
  })
}
// Consume complete server pages so a sparse local filter still fills a scrollable screen.
export async function nextPage<T extends PublicTeacher | PublicRequest>(kind: Listing, f: Filters, cursor: string | null,
  fetch: (path: string) => Promise<Slice<T>>, current: () => boolean) {
  let next = cursor
  const items: T[] = []
  const visited = new Set<string | null>()
  const local = f.price.length > 0 || f.area.length > 1 || f.mode.length > 1
  do {
    visited.add(next)
    const page = await fetch(listPath(kind, f, next))
    next = page.nextCursor
    if (next && visited.has(next)) throw new Error("列表位置已变化，请下拉刷新")
    items.push(...page.items.filter(item => matchesFilters(kind, f, item)))
    if (!local || items.length >= 10 || !next) return { items, nextCursor: next }
  } while (current())
  return { items: [], nextCursor: null }
}
