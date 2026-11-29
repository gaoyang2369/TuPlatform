const { test } = require("node:test")
const assert = require("node:assert/strict")
const { randomFillSync } = require("node:crypto")

// Run compiled native entry points with in-memory wx storage and transport.
for (const [identity, label] of [["REQUESTER", "需求方"], ["TUTOR", "老师"]]) {
  test(label + "从访客首页登录、刷新身份并退出", async t => {
    const account = { id: "fixture", account: "example", businessIdentity: identity }
    let session, route, page
    global.Page = options => {
      page = { ...options, setData(update) { Object.assign(this.data, update) } }
    }
    global.wx = {
      getStorageSync: () => session,
      setStorageSync: (_, value) => { session = value },
      removeStorageSync: () => { session = undefined },
      navigateTo: ({ url }) => { route = url },
      reLaunch: ({ url }) => { route = url },
      request({ url, data, header, success }) {
        if (url.endsWith("/login")) {
          assert.deepEqual(data, { account: "example", password: "fixture" })
          return success({ statusCode: 200, data: { account, sessionToken: "token" } })
        }
        assert.equal(header.Authorization, "Bearer token")
        assert.equal(header["X-Account-Id"], account.id)
        success(url.endsWith("/logout") ? { statusCode: 204 } : { statusCode: 200, data: account })
      }
    }
    t.after(() => { delete global.wx; delete global.Page })
    function open(path) {
      delete require.cache[require.resolve(path)]
      require(path)
      return page
    }
    const home = open("../dist/pages/index/index")
    await home.refresh()
    assert.equal(home.data.name, "")
    home.login()
    assert.equal(route, "/pages/login/index")
    const login = open("../dist/pages/login/index")
    login.accountInput({ detail: { value: " example " } })
    login.passwordInput({ detail: { value: "fixture" } })
    await login.login()
    assert.equal(route, "/pages/index/index")
    assert.equal(login.data.password, "")
    await home.refresh()
    assert.equal(home.data.role, label)
    assert.equal(home.data.name, account.account)
    await home.logout()
    assert.equal(session, undefined)
    assert.equal(home.data.name, "")
  })
}
test("生成可在重试中复用的 UUID v4", async t => {
  const { idempotencyKey } = require("../dist/utils/uuid")
  global.wx = { getUserCryptoManager: () => ({
    getRandomValues: ({ length, success }) => success({ randomValues: randomFillSync(new Uint8Array(length)).buffer })
  }) }
  t.after(() => { delete global.wx })
  assert.match(await idempotencyKey(), /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/)
})
