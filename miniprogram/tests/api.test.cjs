const { test } = require("node:test")
const assert = require("node:assert/strict")
const { ApiClient, ApiFailure } = require("../dist/utils/api")

function fixture(response) {
  let session = { sessionToken: "first", account: { id: "actor" } }
  const calls = []
  let expired = 0
  const sessions = {
    read: () => session,
    save: value => { session = value },
    clear: () => { session = null }
  }
  const api = new ApiClient(async options => {
    calls.push(options)
    return typeof response === "function" ? response(sessions) : response
  }, sessions, () => expired++)
  return { api, calls, sessions, expired: () => expired }
}

test("JSON 和上传操作使用相同会话、账号和调用者的重试键", async () => {
  const { api, calls } = fixture({ statusCode: 201, data: '{"ok":true}' })
  const file = { filePath: "/tmp/example", name: "file" }
  assert.deepEqual(await api.request("/matches", "POST", {}, "retry-key"), { ok: true })
  await api.upload("/upload/avatar", file, "retry-key")
  for (const { header } of calls) {
    assert.equal(header.Authorization, "Bearer first")
    assert.equal(header["X-Account-Id"], "actor")
    assert.equal(header["Idempotency-Key"], "retry-key")
    assert.equal(header["X-Client-Type"], "miniprogram")
  }
  assert.equal(calls[1].header["Content-Type"], undefined)
  assert.deepEqual(calls[1].file, file)
})

for (const [status, code] of [[401, "LOGIN_REQUIRED"], [409, "SESSION_CHANGED"]]) {
  test(code + " 清理会话并发出一次失效通知", async () => {
    const f = fixture({ statusCode: status, data: { code, message: "重新登录" } })
    await assert.rejects(f.api.request("/me"), { status, code, message: "重新登录" })
    assert.equal(f.sessions.read(), null)
    assert.equal(f.expired(), 1)
    await assert.rejects(f.api.request("/me"))
    assert.equal(f.calls[1].header.Authorization, undefined)
    assert.equal(f.expired(), 1)
  })
}
test("旧请求返回 401 时保留新账号", async () => {
  const f = fixture(store => {
    store.save({ sessionToken: "next", account: { id: "other" } })
    return { statusCode: 401, data: "" }
  })
  await assert.rejects(f.api.request("/me"), ApiFailure)
  assert.equal(f.sessions.read().sessionToken, "next")
  assert.equal(f.expired(), 0)
})
test("上传返回的字段错误保留原值和会话", async () => {
  const error = { code: "INVALID", message: "校验失败", fieldErrors: { file: "文件过大" } }
  const f = fixture({ statusCode: 422, data: JSON.stringify(error) })
  await assert.rejects(f.api.upload("/upload/avatar", { filePath: "example", name: "file" }), { status: 422, ...error })
  assert.equal(f.sessions.read().sessionToken, "first")
})
test("无内容、网络失败和无效 JSON", async () => {
  assert.equal(await fixture({ statusCode: 204 }).api.request("/empty"), undefined)
  await assert.rejects(fixture(() => { throw Error() }).api.request("/me"), { code: "NETWORK_ERROR" })
  await assert.rejects(fixture({ statusCode: 200, data: "<html>" }).api.request("/me"), { code: "INVALID_RESPONSE" })
})

test("简历与本人证件下载使用会话和账号头，仅接受本服务的文件路径", async () => {
  const file = { tempFilePath: "wxfile://temporary", contentType: "application/pdf" }
  const f = fixture({statusCode:200,data:file})
  for (const path of ["/resumes/demo.pdf","/verifications/demo/proof"]) assert.deepEqual(await f.api.download(path),file)
  for (const call of f.calls) {
    assert.equal(call.method,"GET");assert.equal(call.download,true)
    assert.equal(call.header.Authorization,"Bearer first");assert.equal(call.header["X-Account-Id"],"actor")
    assert.equal(call.header["Idempotency-Key"],undefined)
  }
  for (const path of ["https://example.invalid/private","//example.invalid","/../secret","/admin/verifications/demo/proof"])
    await assert.rejects(f.api.download(path),/文件地址无效/)
  f.sessions.clear();await assert.rejects(f.api.download("/resumes/demo.pdf"),/先登录/)
  assert.equal(f.calls.length,2)
})
test("下载清理失效会话，账号切换后迟到的文件不可交给查看器",async () => {
  const f=fixture({statusCode:409,data:JSON.stringify({code:"SESSION_CHANGED",message:"账号已变化"})})
  await assert.rejects(f.api.download("/resumes/demo.pdf"),{code:"SESSION_CHANGED"})
  assert.equal(f.expired(),1)
  const stale=fixture(store=>{
    store.save({sessionToken:"new",account:{id:"new"}})
    return {statusCode:200,data:{tempFilePath:"old"}}
  })
  await assert.rejects(stale.api.download("/verifications/old/proof"),/账号已变化/)
})
