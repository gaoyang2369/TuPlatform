import { areaNames, categoryNames, modeNames, stageNames, type PublicRequest, type PublicTeacher } from "./domain"
import { compactTeachingText, comparableText, moneyText, remainingCategories, requestPlace, teachingIntroduction, timeSummary } from "./display"
import { API_BASE_URL } from "./config"

const joined = (parts: (string | undefined)[]) => parts.filter(Boolean).join(" · ")
function labels(values: string[], names: Record<string,string>) { return values.map(v => names[v] || v) }
function rate(min: unknown, max: unknown) {
  const lo = moneyText(min), hi = moneyText(max)
  return lo && hi ? "¥" + (lo === hi ? lo : lo + "–" + hi) : "面议"
}
export function teacherView(t: PublicTeacher) {
  const intro = teachingIntroduction(t.introduction)
  const grades = t.teachGrades?.length ? t.teachGrades : intro.grade.split(" / ").filter(Boolean)
  const subjects = t.teachSubjects?.length ? t.teachSubjects : intro.subject.split(" / ").filter(Boolean)
  const cats = labels(t.categoryCodes, categoryNames), modes = labels(t.serviceModes, modeNames).join("/")
  const main = compactTeachingText(intro.direction || intro.paragraphs[0]?.text || subjects.join("/") || cats.join("/"), grades, subjects)
  const streets = labels(t.areaCodes, areaNames).map(x => x + "街道").join("/")
  const time = t.availabilityText || "时间可协商"
  const trial = t.trialPolicy && t.trialPolicy !== "暂不支持试课" ? (t.trialPolicy.includes("免费沟通") ? "可试聊" : "可试课") : ""
  return {
    id: t.id, title: t.displayName, initial: t.displayName.slice(0,1),
    avatar: t.avatar_url ? API_BASE_URL + "/public/teachers/" + encodeURIComponent(t.id) + "/avatar" : "",
    badge: t.is_school_verified ? "本校学籍已核验" : "邮箱已验证", skillVerified: !!t.is_skill_verified, rate: rate(t.priceMin, t.priceMax), trial,
    direction: main.direction, detailDirection: intro.direction, time,
    metadata: joined([main.metadata, remainingCategories(cats, [...subjects,main.direction]).join("/"), streets, modes]),
    facts: [["服务类别",cats.join("/")],["授课方式",modes],["年级范围",grades.join("/")],["教授科目",subjects.join("/")],
      ["服务街道",streets],["可授时段",time],["试课政策",t.trialPolicy]].filter(([,v]) => v).map(([label,value]) => ({label,value})),
    experience: t.yearsExp && !comparableText(t.introduction).includes(comparableText(t.yearsExp)) ? t.yearsExp : "",
    paragraphs: intro.paragraphs, styles: t.teachingStyleTags || [],
    cases: (t.casesJson || []).map((entry,index) => ({ ...entry, key: "case-" + index })),
    education: joined([t.schoolName,t.collegeMajor,t.gradeLevel]), resume: t.resumePdfUrl || "", resumeName: t.resumePdfName || "完整简历.pdf"
  }
}

export function teacherCard(t: PublicTeacher) {
  const { id, title, initial, avatar, badge, rate, trial, direction, metadata, time } = teacherView(t)
  return { id, title, initial, avatar, badge, rate, trial, direction, metadata, time }
}

export function requestCard(r: PublicRequest) {
  const { id, title, category, rate, audience, goal, metadata, time, publisher } = requestView(r)
  return { id, title, category, rate, audience, goal, metadata, time, publisher }
}
export function requestView(r: PublicRequest) {
  const val = (key: string) => String(r[key] ?? "").trim()
  const category = categoryNames[val("categoryCode")] || val("categoryCode")
  const audience = joined([val("grade"), val("subject")]) || stageNames[val("audienceStageCode")] || ""
  const mode = modeNames[val("serviceMode")] || ""
  const street = val("street") || (areaNames[val("areaCode")] ? areaNames[val("areaCode")] + "街道" : "")
  const place = requestPlace(street, val("area_hint")) || (mode === "线上" ? "" : "坪山区")
  const time = timeSummary(r)
  const [schedule, ...frequency] = time.split(" · ")
  return {id: r.id, title: r.title, rate: rate(r.budgetMin,r.budgetMax), category, audience, goal: val("goal"),
    metadata: joined([place,mode]), time, publisher: r.publisherDisplayName, note: val("availabilityNote"),
    expectations: val("tutorExpectations"), credit: r.completed_match_count == null ? "" : "已完成 " + r.completed_match_count + " 次合作",
    tags: (r.parent_top_tags || []).join(" · "),
    facts: [{ label:"服务对象",value:joined([audience,category]) },{ label:"授课安排",value:frequency.join(" · ") },
      { label:"方式与地点",value:joined([mode,place]) },{ label:"可约时间",value:joined([schedule,val("expectedStartDate")]) }]
  }
}
