const { test } = require("node:test")
const assert = require("node:assert/strict")
const {
  stepper,
  lifecycle,
  reviewEntry,
  reviewBody,
  matchCard,
  privateFields,
  disclosed,
  consentBody,
  exchangeNotice
} = require("../dist/utils/match-flow")
const m = {
  roundId: "round",
  myRole: "TUTOR",
  requestId: "request",
  teacherSnapshot: { displayName: "老师" },
  submissionSnapshot: { title: "合成需求", publisherDisplayName: "家长" }
}
test("七种撮合状态对应六步进度，互选区分交换前后", () => {
  for (const [state, shared, index, phase] of [
    ["WAITING", false, 1, "current"],
    ["MUTUAL", false, 2, "current"],
    ["MUTUAL", true, 3, "current"],
    ["in_cooperation", false, 4, "current"],
    ["completed", false, 5, "current"],
    ["REJECTED", false, 1, "ended"],
    ["WITHDRAWN", false, 0, "ended"],
    ["closed_no_deal", false, 3, "ended"]
  ]) {
    const steps = stepper(state, shared)
    assert.equal(steps.length, 6)
    assert.equal(steps[index].phase, phase)
    assert.equal(steps.filter((s) => s.phase === "done").length, index)
  }
  assert.equal(matchCard({ ...m, state: "WAITING", waitingForMe: true }).name, "家长")
  assert.equal(matchCard({ ...m, myRole: "REQUESTER", requestId: null, state: "WAITING" }).source, "直接邀请")
})
test("按权限、授权现状及请求发起者推导合作和完结动作", () => {
  const actions = (state, sender, shared = true, perms = {}) =>
    lifecycle(
      { ...m, state, cooperationRequestedBy: sender, completionRequestedBy: sender, ...perms },
      "me",
      shared
    ).actions.map((a) => a.id)
  assert.deepEqual(actions("WAITING", null, false, { canAccept: true, canReject: true }), ["accept", "reject"])
  assert.deepEqual(actions("WAITING", null, false, { canWithdraw: true }), ["withdraw-intent"])
  assert.deepEqual(actions("MUTUAL", null, false), [])
  assert.deepEqual(actions("MUTUAL", null), ["request-cooperation", "close-no-deal"])
  assert.deepEqual(actions("MUTUAL", "other"), ["confirm-cooperation", "close-no-deal"])
  assert.deepEqual(actions("MUTUAL", "me"), ["close-no-deal"])
  assert.deepEqual(actions("in_cooperation", null), ["request-completion"])
  assert.deepEqual(actions("in_cooperation", "other"), ["confirm-completion", "continue-cooperation"])
  assert.deepEqual(actions("in_cooperation", "me"), [])
  assert.deepEqual(actions("closed_no_deal", null), [])
})
test("明文须当前轮双方授权，具体地址只向关联需求的老师显示", () => {
  const match = { ...m, state: "completed" },
    grant = { roundId: "round", version: 4, canViewContacts: true, otherSharedContacts: { wechat: "synthetic" } }
  assert.deepEqual(disclosed(match, grant, "测试地点"), {
    phone: "",
    wechat: "synthetic",
    address: "测试地点",
    revealed: true
  })
  for (const [patch, g] of [
    [{ state: "WAITING" }, grant],
    [{}, { ...grant, roundId: "old" }],
    [{}, { ...grant, canViewContacts: false }]
  ])
    assert.deepEqual(disclosed({ ...match, ...patch }, g, "测试地点"), privateFields())
  for (const patch of [{ myRole: "REQUESTER" }, { requestId: null }])
    assert.equal(disclosed({ ...match, ...patch }, grant, "测试地点").address, "")
  const c = { phone: null, wechat: "fixture", version: 3, fieldVersions: { phone: 0, wechat: 3 } }
  assert.deepEqual(consentBody(match, grant, c, true), {
    roundId: "round",
    expectedGrantVersion: 4,
    agree: true,
    selectedFields: ["WECHAT"],
    expectedContactFieldVersions: c.fieldVersions
  })
  assert.deepEqual(consentBody(match, grant, c, false), { roundId: "round", expectedGrantVersion: 4 })
  assert.throws(() => consentBody(match, grant, { ...c, wechat: null }, true))
  assert.match(exchangeNotice(c), /fixture/)
  assert.match(exchangeNotice({ ...c, wechat: null }), /之后填写/)
})
test("双盲互评入口区分剩余天数、待公开、已公开和往期", () => {
  const now = Date.UTC(2026, 0, 1),
    match = { state: "completed", reviewEligible: true, reviewDeadlineAt: new Date(now + 86400001).toISOString() }
  assert.equal(reviewEntry(match, now), "去评价（剩余 2 天）")
  assert.equal(reviewEntry({ ...match, ownReviewSubmitted: true }, now), "已提交评价，等待双盲公开")
  assert.equal(reviewEntry({ ...match, reviewsPublished: true }, now), "查看互评")
  assert.equal(reviewEntry({ ...match, state: "WAITING", hasPastReviews: true }, now), "查看往期互评")
  assert.equal(reviewEntry({ state: "WAITING" }, now), "")
})
test("提交各维度 1–5 星、最多四个有效标签和 300 个 Unicode 码点", () => {
  const form = { dimensions: ["沟通", "履约"], tags: ["A", "B", "C", "D", "E"] },
    scores = { 沟通: 1, 履约: 5 }
  assert.deepEqual(
    reviewBody("round", form, { ...scores, extra: 4 }, ["A", "B", "C", "D"], "🙂".repeat(300)).subScores,
    scores
  )
  for (const score of [0, 6, 2.5, undefined])
    assert.throws(() => reviewBody("r", form, { ...scores, 沟通: score }, [], ""))
  for (const tags of [form.tags, ["A", "A"], ["未知"]])
    assert.throws(() => reviewBody("r", form, scores, tags, ""))
  assert.throws(() => reviewBody("r", form, scores, [], "🙂".repeat(301)))
})
