const { test } = require("node:test")
const assert = require("node:assert/strict")
const {
  readForm,
  writeFields,
  declarations,
  fieldStep,
  summary,
  requestRow,
  statusHints
} = require("../dist/utils/request-draft")
test("往返草稿保留精确金额、旧街道、科目、偏好和私密地址", () => {
  const f = {
    categoryCode: "EXTRACURRICULAR_STUDY",
    areaCode: "PS_PINGSHAN",
    grade: "初一",
    subject: "数学",
    exact_address: "合成地点",
    budgetMin: "100.05",
    frequency: { mode: "PER_WEEK", count: 3 },
    availabilityPreference: { mode: "PREFERRED", weekdays: [1, 7], periods: ["MORNING"] }
  }
  const form = readForm(f),
    fields = writeFields(form)
  assert.equal(form.street, "坪山街道")
  assert.equal(fields.areaCode, null)
  assert.equal(fields.budgetMin, "100.05")
  assert.equal(fields.durationHours, "2")
  assert.deepEqual(readForm(fields), form)
  assert.equal(writeFields({ ...form, categoryCode: "DRAWING" }).grade, null)
  assert.equal(writeFields({ ...form, frequencyMode: "NEGOTIABLE" }).frequency.count, null)
  for (const count of ["0", "15", "1.2", "01"])
    assert.throws(
      () => writeFields({ ...form, frequencyCount: count }),
      (e) => e.field === "frequency"
    )
  assert.deepEqual(writeFields({ ...form, availabilityMode: "NEGOTIABLE" }).availabilityPreference, {
    mode: "NEGOTIABLE",
    weekdays: [],
    periods: []
  })
})
test("精确时段支持相邻与午夜结束，拒绝重叠、无效星期、跨日和超量", () => {
  const slot = (start, end, weekday = 1) => ({ start, end, weekday }),
    form = {
      ...readForm({}),
      availabilityMode: "EXACT",
      availableSlots: [slot("09:00", "10:00"), slot("10:00", "24:00")]
    }
  assert.deepEqual(readForm(writeFields(form)).availableSlots.map(({ key, ...slot }) => slot), form.availableSlots)
  assert.equal(writeFields(form).availabilityPreference, null)
  for (const slots of [
    [slot("24:00", "24:00")],
    [slot("10:00", "09:00")],
    [slot("09:60", "12:00")],
    [slot("9:00", "12:00")],
    [slot("10:00", "11:00", 0)],
    [slot("09:00", "11:00"), slot("10:30", "12:00")],
    Array(22).fill(slot("09:00", "10:00"))
  ])
    assert.throws(
      () => writeFields({ ...form, availableSlots: slots }),
      (e) => e.field === "availableSlots"
    )
  assert.equal(
    summary(writeFields(form)).find((s) => s.label === "指定时段").value,
    "周一 09:00–10:00、周一 10:00–24:00"
  )
})
test("按阶段过滤声明，校验能定位到对应步骤，历史修订不可删除", () => {
  const options = { publisherDeclarations: [{ code: "SELF_ADULT" }, { code: "GUARDIAN_OF_MINOR" }] }
  for (const stage of ["PRIMARY", "JUNIOR", "SENIOR"])
    assert.deepEqual(declarations(stage, options), [options.publisherDeclarations[1]])
  assert.deepEqual(declarations("ADULT", options), [options.publisherDeclarations[0]])
  assert.equal(declarations("OTHER", options).length, 2)
  for (const field of ["budgetMax", "availableSlots", "frequency", "tutorExpectations"])
    assert.equal(fieldStep(field), 2)
  assert.equal(fieldStep("exact_address"), 1)
  assert.equal(fieldStep("publisherDeclaration"), 3)
  const draft = { status: "DRAFT", fields: {}, latestSubmission: null }
  assert.equal(requestRow(draft).deletable, true)
  assert.equal(requestRow({ ...draft, latestSubmission: {} }).deletable, false)
  for (const status of ["OPEN", "PENDING_REVIEW", "REJECTED", "EXPIRED"]) {
    assert.ok(statusHints[status])
    assert.equal(requestRow({ ...draft, status }).deletable, false)
  }
})
