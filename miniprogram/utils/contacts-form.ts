import type { Contacts } from "./match-composer"
import { reconcileForm } from "./profile-form"

export function contactsForm(record?: Contacts) {
  return { phone: record?.phone ?? "", wechat: record?.wechat ?? "" }
}
export type ContactsForm = ReturnType<typeof contactsForm>
export function contactsDirty(form: ContactsForm, record: Contacts) {
  return form.phone !== (record.phone ?? "") || form.wechat !== (record.wechat ?? "")
}
export function contactsError({ phone, wechat }: ContactsForm) {
  if (phone && !/^1[0-9]{10}$/.test(phone)) return "手机号须为以 1 开头的 11 位中国大陆手机号"
  if ([...wechat].length > 64 || /[\s\p{Cc}\p{Cf}]/u.test(wechat)) return "微信号须为 1–64 个字符，不含空格或控制字符"
  return ""
}
export function contactsPayload(form: ContactsForm, expectedVersion: number) {
  return { expectedVersion, phone: form.phone || null, wechat: form.wechat || null }
}
export function reconcileContacts(base: Contacts, form: ContactsForm, latest: Contacts, keep: boolean) {
  return reconcileForm(contactsForm(base), form, contactsForm(latest), keep)
}
