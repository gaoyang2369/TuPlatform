import assert from "node:assert/strict";
import test from "node:test";
import { matchFilterGroup, matchSummary } from "../src/match-types.ts";

test("七个旧状态映射到列表分组，已有分组和非法值传给服务端校验", () => {
  for (const state of ["WAITING", "MUTUAL", "in_cooperation", "active"]) assert.equal(matchFilterGroup(state), "active");
  for (const state of ["closed_no_deal", "REJECTED", "WITHDRAWN", "ended"]) assert.equal(matchFilterGroup(state), "ended");
  for (const state of ["completed", "", "unknown"]) assert.equal(matchFilterGroup(state), state);
  assert.equal(matchFilterGroup(null), "");
});

test("撮合摘要区分回应方和当前联系方式交换状态", () => {
  assert.equal(matchSummary({state:"WAITING", waitingForMe:true}), "待你回应意向");
  assert.equal(matchSummary({state:"WAITING", waitingForMe:false}), "意向已送达，等待对方回应");
  assert.equal(matchSummary({state:"MUTUAL", contactsExchanged:true}), "已交换联系方式，可沟通试课");
  assert.equal(matchSummary({state:"MUTUAL", contactsExchanged:false}), "双方同意后可交换联系方式");
});
