import {
  areaNames,
  categoryNames,
  declarationNames,
  minuteText,
  modeNames,
  stageNames,
  statusNames,
  weekdayNames,
  type SavedRequest
} from "./domain"
import { requestPlace, timeSummary, moneyText, localTime } from "./display"

export interface Options {
  categories: string[]
  streets: string[]
  areaHints: string[]
  audienceStages: string[]
  serviceModes: string[]
  publisherDeclarations: { code: string; label: string; version: string }[]
  policiesAccepted: boolean
}
export const emptyOptions: Options = {
  categories: [],
  streets: [],
  areaHints: [],
  audienceStages: [],
  serviceModes: [],
  publisherDeclarations: [],
  policiesAccepted: false
}
const textFields = [
  "title",
  "categoryCode",
  "audienceStageCode",
  "street",
  "area_hint",
  "exact_address",
  "grade",
  "subject",
  "goal",
  "serviceMode",
  "budgetMin",
  "budgetMax",
  "durationHours",
  "availabilityNote",
  "expectedStartDate",
  "tutorExpectations"
] as const
export interface Slot {
  key: string
  weekday: number
  start: string
  end: string
}
export type DraftForm = Record<(typeof textFields)[number], string> & {
  frequencyMode: string
  frequencyCount: string
  availabilityMode: string
  preferredDays: number[]
  preferredPeriods: string[]
  availableSlots: Slot[]
}
export function readForm(fields: Record<string, unknown>): DraftForm {
  const text = Object.fromEntries(textFields.map((k) => [k, String(fields[k] ?? "")])) as Record<
    (typeof textFields)[number],
    string
  >
  text.durationHours ||= "2"
  if (!text.street && areaNames[String(fields.areaCode)]) text.street = areaNames[String(fields.areaCode)] + "街道"
  const freq = fields.frequency as { mode: string; count: number | null } | null
  const pref = fields.availabilityPreference as { mode: string; weekdays: number[]; periods: string[] } | null
  const slots = (fields.availableSlots || []) as { weekday: number; startMinute: number; endMinute: number }[]
  return {
    ...text,
    frequencyMode: freq?.mode || "",
    frequencyCount: String(freq?.count ?? ""),
    availabilityMode: pref?.mode || (slots.length ? "EXACT" : "NEGOTIABLE"),
    preferredDays: [...(pref?.weekdays || [])],
    preferredPeriods: [...(pref?.periods || [])],
    availableSlots: slots.map((s, i) => ({
      key: "saved-" + i,
      weekday: s.weekday,
      start: minuteText(s.startMinute),
      end: minuteText(s.endMinute)
    }))
  }
}
export class DraftError extends Error {
  constructor(
    readonly field: string,
    message: string
  ) {
    super(message)
  }
}
function minute(value: string, end: boolean) {
  if (!/^\d{2}:\d{2}$/.test(value)) throw new DraftError("availableSlots", "时段请按 09:00 填写")
  const [h, m] = value.split(":").map(Number)
  if (m > 59 || h * 60 + m > (end ? 1440 : 1439)) throw new DraftError("availableSlots", "24:00 只可作为结束时间")
  return h * 60 + m
}
export function writeFields(form: DraftForm) {
  if (form.frequencyMode === "PER_WEEK" && form.frequencyCount && !/^(?:[1-9]|1[0-4])$/.test(form.frequencyCount))
    throw new DraftError("frequency", "每周次数须为 1 至 14 的整数")
  const slots =
    form.availabilityMode === "EXACT"
      ? form.availableSlots.map((s) => ({
          weekday: s.weekday,
          startMinute: minute(s.start, false),
          endMinute: minute(s.end, true)
        }))
      : []
  if (slots.length > 21) throw new DraftError("availableSlots", "最多填写 21 个时段")
  for (const [i, s] of slots.entries()) {
    if (!Number.isInteger(s.weekday) || s.weekday < 1 || s.weekday > 7 || s.startMinute >= s.endMinute)
      throw new DraftError("availableSlots", "请填写同一天内有效的起止时刻")
    if (
      slots
        .slice(0, i)
        .some((t) => s.weekday === t.weekday && s.startMinute < t.endMinute && t.startMinute < s.endMinute)
    )
      throw new DraftError("availableSlots", "同一天的时段不能重叠")
  }
  return {
    ...Object.fromEntries(textFields.map((k) => [k, form[k] || null])),
    districtCode: "SZ_PINGSHAN",
    areaCode: null,
    grade: form.categoryCode === "EXTRACURRICULAR_STUDY" ? form.grade || null : null,
    subject: form.categoryCode === "EXTRACURRICULAR_STUDY" ? form.subject || null : null,
    frequency: form.frequencyMode
      ? {
          mode: form.frequencyMode,
          count: form.frequencyMode === "PER_WEEK" && form.frequencyCount ? Number(form.frequencyCount) : null
        }
      : null,
    availableSlots: slots,
    availabilityPreference:
      form.availabilityMode === "EXACT"
        ? null
        : {
            mode: form.availabilityMode,
            weekdays: form.availabilityMode === "PREFERRED" ? form.preferredDays : [],
            periods: form.availabilityMode === "PREFERRED" ? form.preferredPeriods : []
          }
  }
}
export function declarations(stage: string, options: Options) {
  return options.publisherDeclarations.filter((d) =>
    stage === "ADULT"
      ? d.code === "SELF_ADULT"
      : ["PRIMARY", "JUNIOR", "SENIOR"].includes(stage)
        ? d.code === "GUARDIAN_OF_MINOR"
        : true
  )
}
export function fieldStep(field: string) {
  if (["publisherDeclaration", "declarationVersion", "policiesAccepted", "displayName"].includes(field)) return 3
  return [
    "budgetMin",
    "budgetMax",
    "durationHours",
    "frequency",
    "availabilityPreference",
    "availableSlots",
    "availabilityNote",
    "expectedStartDate",
    "tutorExpectations"
  ].includes(field)
    ? 2
    : 1
}
export const fieldLabels: Record<string, string> = {
  title: "需求标题",
  categoryCode: "服务类别",
  audienceStageCode: "对象阶段",
  street: "公开街道",
  area_hint: "大致片区",
  exact_address: "具体地址",
  grade: "年级",
  subject: "科目",
  goal: "目标与现状",
  serviceMode: "服务方式",
  budgetMin: "预算下限",
  budgetMax: "预算上限",
  durationHours: "单次时长",
  frequency: "频率",
  availableSlots: "指定时段",
  availabilityPreference: "可约时间",
  availabilityNote: "时间备注",
  expectedStartDate: "期望开始日期",
  tutorExpectations: "对老师的期待",
  displayName: "本人展示名",
  publisherDeclaration: "发布声明",
  policiesAccepted: "发布政策"
}
export const statusHints: Record<string, string> = {
  PENDING_REVIEW: "已提交，正在等待审核。",
  OPEN: "需求已公开，可查看候选与撮合进度。",
  REJECTED: "请根据审核反馈修改后重新提交。",
  EXPIRED: "本次需求已到期，可修订后重新提交。"
}
export function requestRow(r: SavedRequest) {
  return {
    id: r.id,
    status: r.status,
    badge: statusNames[r.status],
    title: String(r.fields.title || "未命名需求"),
    goal: String(r.fields.goal || "尚未填写目标"),
    saved: localTime(r.lastSavedAt),
    reminder: r.retentionReminder,
    deletable: r.status === "DRAFT" && !r.latestSubmission,
    version: r.version
  }
}
export function summary(f: Record<string, unknown>) {
  const v = (key: string) => String(f[key] ?? "")
  const slots = (f.availableSlots || []) as { weekday: number; startMinute: number; endMinute: number }[]
  return [
    ["需求标题", v("title")],
    [
      "服务对象",
      [categoryNames[v("categoryCode")], stageNames[v("audienceStageCode")], v("grade"), v("subject")]
        .filter(Boolean)
        .join(" · ")
    ],
    [
      "方式与地点",
      [modeNames[v("serviceMode")], requestPlace(v("street") || areaNames[v("areaCode")] || "", v("area_hint"))]
        .filter(Boolean)
        .join(" · ")
    ],
    ["具体地址（私密）", v("exact_address")],
    ["目标与现状", v("goal")],
    [
      "预算",
      f.budgetMin || f.budgetMax
        ? [moneyText(f.budgetMin) || "待填", moneyText(f.budgetMax) || "待填"].join("–") + " 元/小时"
        : ""
    ],
    ["授课安排", timeSummary(f)],
    [
      "指定时段",
      slots
        .map((s) => weekdayNames[s.weekday - 1] + " " + minuteText(s.startMinute) + "–" + minuteText(s.endMinute))
        .join("、")
    ],
    ["时间备注", v("availabilityNote")],
    ["期望开始", v("expectedStartDate")],
    ["对老师的期待", v("tutorExpectations")]
  ]
    .filter(([, value]) => value)
    .map(([label, value]) => ({ label, value }))
}
export function submissionText(r: SavedRequest) {
  const s = r.latestSubmission
  return s
    ? [
        declarationNames[s.publisherDeclaration],
        s.publisherDisplayName,
        localTime(s.submittedAt),
        s.declarationVersion
      ]
        .filter(Boolean)
        .join(" · ")
    : ""
}
export function choices(options: Options) {
  const group = (
    key: keyof DraftForm,
    title: string,
    values: string[],
    names: Record<string, string> = {},
    empty = ""
  ) => ({
    key,
    title,
    options: [
      ...(empty ? [{ value: "", label: empty }] : []),
      ...values.map((value) => ({ value, label: names[value] || value }))
    ]
  })
  return [
    group("categoryCode", "服务类别", options.categories, categoryNames),
    group("audienceStageCode", "对象阶段", options.audienceStages, stageNames),
    group("serviceMode", "服务方式", options.serviceModes, modeNames, "待沟通"),
    group(
      "street",
      "公开街道",
      options.streets.map((k) => (areaNames[k] ? areaNames[k] + "街道" : k)),
      {},
      "待填写"
    ),
    group("area_hint", "大致片区", options.areaHints, {}, "仅公开街道")
  ]
}
