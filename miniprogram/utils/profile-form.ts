import type { Identity, Profile, ProfileOptions, PublicTeacher, TeachingCase } from "./domain"

export const styles = ["耐心细致", "擅长基础巩固", "习惯培养", "善于引导思考", "备课认真"]
export const trialPolicies = ["支持线上免费沟通15分钟", "支持首次试课半价", "按正常时薪试课", "暂不支持试课"]
export const emptyCase = (): TeachingCase => ({ student_grade: "", focus: "", outcome: "" })
export const lengthOf = (value: string) => Array.from(value).length
export const tabs = [
  { key: "basic", label: "基本资料" }, { key: "resume", label: "案例与简历" },
  { key: "verifications", label: "学籍认证" }, { key: "contacts", label: "联系方式" }
] as const
export type Tab = typeof tabs[number]["key"]
export function profileTabs(role: Identity) {
  return tabs.filter(t => role === "TUTOR" || t.key === "basic" || t.key === "contacts")
}
export function fieldTab(key: string): Tab {
  return /^(casesJson|teachingStyleTags|resumePdf|file)/.test(key) ? "resume" : "basic"
}
export function profileForm(profile?: Profile) {
  const t = profile?.teacher
  return {
    displayName: profile?.displayName ?? "", schoolName: t?.schoolName ?? "", collegeMajor: t?.collegeMajor ?? "",
    gradeLevel: t?.gradeLevel ?? "", yearsExp: t?.yearsExp ?? "", gradesText: t?.teachGrades?.join("、") ?? "",
    subjectsText: t?.teachSubjects?.join("、") ?? "", introduction: t?.introduction ?? "",
    categoryCodes: [...(t?.categoryCodes ?? [])], serviceModes: [...(t?.serviceModes ?? [])], areaCodes: [...(t?.areaCodes ?? [])],
    availabilityText: t?.availabilityText ?? "", priceMin: t?.priceMin ?? "", priceMax: t?.priceMax ?? "",
    trialPolicy: t?.trialPolicy || trialPolicies[3], teachingStyleTags: [...(t?.teachingStyleTags ?? [])],
    casesJson: t?.casesJson?.length ? t.casesJson.map(item => ({ ...item })) : [emptyCase()]
  }
}
export type ProfileForm = ReturnType<typeof profileForm>
const labels = (value: string) => value.split(/[、，,]/).map(s => s.trim()).filter(Boolean)
function teacherValues(form: ProfileForm) {
  const { gradesText, subjectsText, ...values } = form
  return { ...values, teachGrades: labels(gradesText), teachSubjects: labels(subjectsText) }
}
export function profilePayload(role: Identity, form: ProfileForm, expectedVersion: number) {
  return role === "TUTOR" ? { ...teacherValues(form), expectedVersion } : { displayName: form.displayName, expectedVersion }
}
export function previewTeacher(id: string, profile: Profile, form: ProfileForm): PublicTeacher {
  return { ...teacherValues(form), displayName: form.displayName || "尚未填写展示名", id, profileVersion: profile.version,
    avatar_url: profile.avatar_url, resumePdfUrl: profile.teacher?.resumePdfUrl, resumePdfName: profile.teacher?.resumePdfName,
    is_school_verified: profile.teacher?.is_school_verified, is_skill_verified: profile.teacher?.is_skill_verified }
}
export function validateProfile(role: Identity, form: ProfileForm, complete = false, options?: ProfileOptions) {
  const errors: Record<string, string> = {}
  if ((!form.displayName.trim() && (complete || role === "REQUESTER")) || lengthOf(form.displayName) > 30)
    errors.displayName = "展示名须为 1–30 字"
  if (role === "REQUESTER") return errors
  const t = teacherValues(form)
  for (const [key, limit, label] of [
    ["schoolName", 100, "所在院校"], ["collegeMajor", 100, "学院与专业"], ["gradeLevel", 30, "在读年级"],
    ["yearsExp", 80, "辅导经验"], ["introduction", 1000, "个人介绍"], ["availabilityText", 300, "可服务时间"]
  ] as const) if (lengthOf(t[key]) > limit) errors[key] = label + "最多 " + limit + " 字"
  if (complete && !t.introduction.trim()) errors.introduction = "请填写个人介绍"
  for (const [key, label] of [["teachGrades", "可授年级"], ["teachSubjects", "教授科目"]] as const) {
    const list = t[key]
    if (!list.length || list.length > 32 || list.some(s => lengthOf(s) > 40) || list.length !== new Set(list).size)
      errors[key] = label + "须填写 1–32 项，每项最多 40 字，请移除重复项"
  }
  for (const [key, label] of [["categoryCodes", "服务类别"], ["serviceModes", "服务方式"], ["areaCodes", "线下服务街道"]] as const) {
    if (new Set(t[key]).size !== t[key].length || (complete && (key !== "areaCodes" || t.serviceModes.includes("OFFLINE")) && !t[key].length) ||
      (options && t[key].some(v => !options[key].includes(v)))) errors[key] = "请选择有效的" + label
  }
  if (t.priceMin || t.priceMax) {
    const valid = (s: string) => /^\d{1,12}(\.\d{1,2})?$/.test(s) && Number(s) > 0
    if (!valid(t.priceMin) || !valid(t.priceMax) || Number(t.priceMin) > Number(t.priceMax))
      errors.priceMax = "报价须同时填写正数，上限不低于下限，最多两位小数"
  }
  if (!trialPolicies.includes(t.trialPolicy)) errors.trialPolicy = "请选择首次试课政策"
  if (t.teachingStyleTags.length > 3 || new Set(t.teachingStyleTags).size !== t.teachingStyleTags.length ||
      t.teachingStyleTags.some(s => !styles.includes(s))) errors.teachingStyleTags = "最多选择三个不同的教学风格"
  if (!t.casesJson.length || t.casesJson.length > 3 || t.casesJson.some(c =>
    !c.student_grade.trim() || lengthOf(c.student_grade) > 40 || [c.focus, c.outcome].some(s => !s.trim() || lengthOf(s) > 300)))
    errors.casesJson = "请填写 1–3 条完整案例，学生年级最多 40 字，辅导内容与阶段变化各最多 300 字"
  return errors
}
export function visibilityError(profile: Profile | null, dirty: boolean, conflict: boolean, publish: boolean) {
  if (!profile?.teacher || conflict) return "请先读取并核对最新资料"
  if (publish && dirty) return "请先保存资料，再预览并公开"
  if (profile.teacher.public === publish) return publish ? "资料已公开" : "资料已停止公开"
  return ""
}
// Retain only fields actually edited here. Untouched fields follow the newly read version.
export function reconcileForm<T extends object>(base: T, draft: T, latest: T, keep: boolean): T {
  const result = { ...latest }
  if (keep) for (const key of Object.keys(base) as (keyof T)[])
    if (JSON.stringify(base[key]) !== JSON.stringify(draft[key])) result[key] = draft[key]
  return result
}
export type FilePurpose = "avatar" | "resume" | "verification"
export function validateFile(kind: FilePurpose, name: string, size: number) {
  const image = /\.(jpe?g|png|webp)$/i.test(name), pdf = /\.pdf$/i.test(name)
  const limit = kind === "avatar" ? 2 : 5
  if (!(kind === "avatar" ? image : kind === "resume" ? pdf : image || pdf))
    return kind === "avatar" ? "请选择 JPG、PNG 或 WebP 图片" : kind === "resume" ? "请选择 PDF 简历" : "请选择 JPG、PNG、WebP 或 PDF 材料"
  return Number.isSafeInteger(size) && size > 0 && size <= limit * 1024 * 1024 ? "" : "文件须非空且不超过 " + limit + " MB"
}
