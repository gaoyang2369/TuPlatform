import { compactTeachingText } from "../src/teacher-introduction.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { codePointLength, passwordError, moneyError } from "../src/account-form.ts";

test("密码按Unicode码点计长，保留空格和长密码", () => {
  assert.equal(codePointLength("🙂".repeat(15)), 15);
  assert.equal(passwordError("🙂".repeat(15)), "");
  assert.equal(passwordError(" ".repeat(15)), "");
  assert.equal(passwordError("密".repeat(64)), "");
  assert.equal(passwordError("🙂".repeat(8)), "");
  assert.equal(passwordError("1234 678"), "");
  assert.ok(passwordError("密".repeat(65)));
  assert.ok(passwordError("1234567"));
  assert.ok(passwordError("short"));
});
test("报价双端及精确金额，不沿用999元上限或自动舍入", () => {
  assert.equal(moneyError("", ""), "");
  assert.equal(moneyError("1000", "999999999999.99"), "");
  assert.equal(moneyError("999999999999.98", "999999999999.99"), "");
  for (const [min, max] of [["1", ""], ["", "1"], ["0", "1"], ["1.001", "2"], ["1e2", "200"], ["2", "1"], ["1", "1000000000000"]]) assert.ok(moneyError(min, max));
});

test("卡片方向只显示一次，保留不同的科目和年级", () => {
  assert.deepEqual(compactTeachingText("少儿围棋，规则与复盘。", ["小学"], ["少儿围棋规则与复盘", "象棋"]), {
    direction: "少儿围棋，规则与复盘。", metadata: "小学 · 象棋",
  });
  assert.deepEqual(compactTeachingText("数学", ["小学"], ["小学数学"]), {direction: "小学数学", metadata: ""});
  assert.deepEqual(compactTeachingText("", ["初一"], ["英语"]), {direction: "", metadata: "初一 · 英语"});
});
