const { test } = require("node:test")
const assert = require("node:assert/strict")
const { moneyText, requestPlace, remainingCategories, compactTeachingText, matchFilterGroup, groupLabels } = require("../dist/utils/display")
test("价格保留有效小数，空值留空", () => {
  for (const [value, label] of [[null, ""], ["100.00", "100"], ["39.50", "39.5"], [0, "0"], ["0.05", "0.05"]])
    assert.equal(moneyText(value), label)
})
test("同名街道和片区只显示一次", () => {
  assert.equal(requestPlace("坪山街道", "坪山片区"), "坪山街道")
  assert.equal(requestPlace("坑梓街道", "中心片区"), "坑梓街道 · 中心片区")
  assert.equal(requestPlace("", "中心片区"), "中心片区")
})
test("科目中已有的类别去重，方向保留完整名称", () => {
  assert.deepEqual(remainingCategories(["绘画", "舞蹈"], ["书法 / 绘画"]), ["舞蹈"])
  assert.deepEqual(compactTeachingText("绘画", ["小学"], ["创意绘画"]), { direction: "创意绘画", metadata: "小学" })
})
test("全部七种状态映射为相应列表分组", () => {
  for (const state of ["WAITING", "MUTUAL", "in_cooperation"]) assert.equal(groupLabels[matchFilterGroup(state)], "进行中")
  for (const state of ["REJECTED", "WITHDRAWN", "closed_no_deal"]) assert.equal(groupLabels[matchFilterGroup(state)], "已结束")
  assert.equal(groupLabels[matchFilterGroup("completed")], "已完成")
  assert.equal(groupLabels[matchFilterGroup(null)], "全部")
})
