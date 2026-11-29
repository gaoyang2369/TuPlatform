import { api } from "./api"
import { storage } from "./storage"
import { idempotencyKey } from "./uuid"
import { unknownOutcome } from "./match-composer"
import { API_BASE_URL } from "./config"

export function confirmAction(title: string, content: string) {
  return new Promise<boolean>((resolve, reject) =>
    wx.showModal({
      title,
      content,
      confirmText: "确认",
      confirmColor: "#2563EB",
      success: (result) => resolve(result.confirm),
      fail: reject
    })
  )
}

export interface Write {
  path: string
  method: "POST" | "PUT" | "DELETE"
  body: Record<string, unknown>
}
// One page owns one receipt. Retry sends the original body, including its version.
export class WriteAttempt {
  private pending?: Write & { key: string; token: string }
  get unresolved() {
    return !!this.pending
  }
  async send<T>(write?: Write) {
    if (!this.pending) {
      if (!write) throw new Error("请重新确认操作")
      const token = storage.read()?.sessionToken
      if (!token) throw new Error("请重新登录")
      this.pending = { ...write, token, key: await idempotencyKey() }
    }
    const { path, method, body, key, token } = this.pending
    try {
      if (storage.read()?.sessionToken !== token) throw new Error("登录账号已变更")
      const result = await api.request<T>(path, method, body, key)
      this.pending = undefined
      return result
    } catch (err) {
      if (!unknownOutcome(err) || storage.read()?.sessionToken !== token) this.pending = undefined
      throw err
    }
  }
}

// Private avatar URLs need authentication. Restrict the credential to our own avatar endpoint.
export async function matchAvatar(path: string) {
  const session = storage.read()
  if (!session || !/^\/api\/v1\/avatars\/[\da-f-]+\.jpg$/i.test(path)) return ""
  return new Promise<string>((resolve) =>
    wx.request({
      url: API_BASE_URL + path.slice("/api/v1".length),
      responseType: "arraybuffer",
      header: { Authorization: "Bearer " + session.sessionToken, "X-Account-Id": session.account.id },
      success: (r) =>
        resolve(
          r.statusCode === 200 && session.sessionToken === storage.read()?.sessionToken
            ? "data:image/jpeg;base64," + wx.arrayBufferToBase64(r.data as ArrayBuffer)
            : ""
        ),
      fail: () => resolve("")
    })
  )
}
