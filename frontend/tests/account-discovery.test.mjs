import assert from "node:assert/strict";
import test from "node:test";
import { requestPlace } from "../src/discovery-display.ts";
import { remainingCategories } from "../src/teacher-introduction.ts";

test("需求地点合并同名街道和片区，保留具体地点和不同地名", () => {
  assert.equal(requestPlace("坪山街道", "坪山片区"), "坪山街道");
  assert.equal(requestPlace("碧岭街道", "碧岭区"), "碧岭街道");
  assert.equal(requestPlace("坪山街道", "坪山东部片区"), "坪山东部片区");
  assert.equal(requestPlace("坪山街道", "中心公园"), "坪山街道 · 中心公园");
  assert.equal(requestPlace("", "中心公园"), "中心公园");
  assert.equal(requestPlace("坪山街道", ""), "坪山街道");
  assert.equal(requestPlace("", ""), "");
});

test("老师卡片识别组合科目的分隔符，仅移除完全同名的类别", () => {
  for (const separator of ["/", "／", "、", ",", "，", " ", " / "]) {
    assert.deepEqual(remainingCategories(["绘画", "课外学习"], ["素描" + separator + "绘画"]), ["课外学习"]);
  }
  assert.deepEqual(remainingCategories(["绘画", "舞蹈"], ["儿童绘画", "舞蹈"]), ["绘画"]);
  assert.deepEqual(remainingCategories(["绘画"], []), ["绘画"]);
});
