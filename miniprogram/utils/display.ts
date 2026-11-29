import { type Match, weekdayNames, minuteText } from "./domain";

export function localTime(value?: string | null) {
  if (!value) return ""
  const time = Date.parse(value)
  if (!Number.isFinite(time)) return ""
  return new Date(time + 8 * 3600000).toISOString().slice(0,16).replace("T"," ")
}

export function moneyText(value: unknown): string {
  return String(value ?? "").replace(/(\.\d*?[1-9])0+$/, "$1").replace(/\.0+$/, "");
}

export function requestPlace(street: string, areaHint: string): string {
  const base = (label: string) => label.trim().replace(/(?:街道|片区|区)$/, "").trim();
  const streetName = base(street), areaName = base(areaHint);
  if (streetName && areaName) {
    if (streetName.includes(areaName)) return street;
    if (areaName.includes(streetName)) return areaHint;
  }
  return [street, areaHint].filter(Boolean).join(" · ");
}
export function timeSummary(fields: Record<string, unknown>): string {
  const pref = fields.availabilityPreference as { mode?: string; weekdays?: number[]; periods?: string[] } | undefined;
  const slots = fields.availableSlots as { weekday: number; startMinute: number; endMinute: number }[] | undefined;
  const periods: Record<string, string> = { MORNING: "上午", AFTERNOON: "下午", EVENING: "晚上" };
  let time = "时间可协商";
  if (pref && pref.mode !== "NEGOTIABLE" && pref.weekdays?.length) {
    const days = [...pref.weekdays].sort().join(",");
    const label = days === "6,7" ? "周末" : days === "1,2,3,4,5" ? "工作日" : pref.weekdays.map(d => weekdayNames[d - 1]).join("、");
    time = label + (pref.periods?.length ? " " + pref.periods.map(p => periods[p] || p).join("/") : " 时段不限");
  } else if (slots?.length) {
    const first = slots[0]!;
    time = `${weekdayNames[first.weekday - 1]} ${minuteText(first.startMinute)}—${minuteText(first.endMinute)}` + (slots.length > 1 ? ` 等${slots.length}个时段` : "");
  }
  const frequency = fields.frequency as { mode?: string; count?: number } | undefined;
  return [time, frequency?.mode === "PER_WEEK" ? (frequency.count ? `每周${frequency.count}次` : "每周次数待填") : "频率可协商", fields.durationHours ? `每次${moneyText(fields.durationHours)}小时` : ""].filter(Boolean).join(" · ");
}
export function teachingIntroduction(introduction: string) {
  const fields: Record<"direction" | "grade" | "subject" | "background" | "method" | "notes" | "prose", string[]> = {
    direction: [], grade: [], subject: [], background: [], method: [], notes: [], prose: [],
  };
  let section: keyof typeof fields = "prose";
  for (const raw of (introduction || "").split(/\r?\n/)) {
    const line = raw.trim();
    const match = line.match(/^(教学背景|教育背景|背景|教学经历|教学方式|教学方法|教学方向|服务说明|方向|擅长(?:领域|技能|科目)?|特长|技能|适教(?:范围|年级)?|年级(?:范围)?|科目|学科)\s*[：:]\s*(.*)$/);
    if (!match) {
      if (/^[^：:]{1,12}[：:]/.test(line)) section = "prose";
      if (line) fields[section].push(line);
      else section = "prose";
      continue;
    }
    const [, label, value] = match;
    if (/背景|经历/.test(label)) section = "background";
    else if (/教学方[式法]/.test(label)) section = "method";
    else if (label === "服务说明") section = "notes";
    else if (/^(?:适教|年级)/.test(label)) section = "grade";
    else if (label === "科目" || label === "学科") section = "subject";
    else section = "direction";
    if (value) fields[section].push(value);
  }
  return {
    direction: fields.direction.join(" · "),
    grade: fields.grade.join(" / "),
    subject: fields.subject.join(" / ").replace(/\s*、\s*/g, " / "),
    paragraphs: [
      { label: "教学背景与方式", text: fields.prose.join("\n") },
      { label: "教学背景", text: fields.background.join("\n") },
      { label: "教学方式", text: fields.method.join("\n") },
      { label: "服务说明", text: fields.notes.join("\n") },
    ].filter(part => part.text),
  };
}

export function comparableText(text: string) {
  return text.normalize("NFKC").replace(/[\s\p{P}]+/gu, "").toLowerCase();
}

export function remainingCategories(categories: string[], subjects: string[]) {
  const subjectNames = new Set(subjects.flatMap(subject =>
    subject.normalize("NFKC").split(/[\/、,\s]+/).map(comparableText)
  ));
  return categories.filter(name => !subjectNames.has(comparableText(name)));
}

export function compactTeachingText(direction: string, grades: string[], subjects: string[]) {
  const directionKey = comparableText(direction);
  // Keep the fuller subject when a short direction is already part of its name.
  const main = (directionKey && subjects.find(subject => {
    const key = comparableText(subject);
    return key.length > directionKey.length && key.includes(directionKey);
  })) || direction;
  const mainKey = comparableText(main);
  const remaining = (values: string[]) => values
    .filter(value => !mainKey.includes(comparableText(value))).join(" / ");
  return { direction: main, metadata: [remaining(grades), remaining(subjects)].filter(Boolean).join(" · ") };
}
export function matchLabel(match:Match) {
  if (match.state === "in_cooperation") return "合作中";
  if (match.state === "completed") return "已完结";
  if (match.state === "closed_no_deal") return "暂未合作";
  return match.state==="WAITING"?(match.waitingForMe?"等待我回应":"等待对方回应"):
    match.state==="MUTUAL"?"已互选":match.state==="REJECTED"?"已拒绝":"已撤回";
}

export function matchFilterGroup(state: string | null) {
  switch (state) {
    case "WAITING": case "MUTUAL": case "in_cooperation": return "active";
    case "closed_no_deal": case "REJECTED": case "WITHDRAWN": return "ended";
    default: return state ?? "";
  }
}

export function matchSummary(match: Match) {
  switch (match.state) {
    case "WAITING": return match.waitingForMe ? "待你回应意向" : "意向已送达，等待对方回应";
    case "MUTUAL": return match.contactsExchanged ? "已交换联系方式，可沟通试课" : "双方同意后可交换联系方式";
    case "in_cooperation": return match.completionRequestedBy ? "等待确认阶段完结" : "试课与合作进行中";
    case "completed": return match.reviewEligible ? "本阶段已完成，可查看互评进度" : "本阶段已完成，互评期已结束";
    case "closed_no_deal": return "本轮沟通结束，未进入合作";
    case "REJECTED": return "本轮意向已被婉拒";
    case "WITHDRAWN": return "发起方已收回本轮意向";
  }
}

export const groupLabels = { "": "全部", active: "进行中", completed: "已完成", ended: "已结束" } as const
