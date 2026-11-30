import { API_BASE_URL } from "./config"
import { storage } from "./storage"
import { safeRedirect } from "./auth-flow"

type Method = "GET" | "POST" | "PUT" | "DELETE"
type Body = string | Record<string, unknown> | ArrayBuffer
interface Options {
  url: string
  method: Method
  header: Record<string, string>
  data?: Body
  file?: { filePath: string; name: string; formData?: Record<string, string> }
  download?: boolean
}
type Transport = (options: Options) => Promise<{statusCode: number; data: unknown}>
export interface DownloadedFile { tempFilePath: string; contentType: string }

const wxTransport: Transport = ({ url, method, header, data, file, download }) =>
  new Promise((resolve, reject) => {
    if (download) {
      let contentType = ""
      const task = wx.downloadFile({ url, header, fail: reject, success: ({ statusCode, tempFilePath }) => {
        if (statusCode === 200) return resolve({ statusCode, data: { tempFilePath, contentType } })
        let body = ""
        try { body = String(wx.getFileSystemManager().readFileSync(tempFilePath, "utf8")) } catch { /* No error body */ }
        resolve({ statusCode, data: body })
      } })
      task.onHeadersReceived(({ header: headers }) => {
        const key = Object.keys(headers).find(k => k.toLowerCase() === "content-type")
        if (key) contentType = String(headers[key]).split(";")[0].toLowerCase()
      })
    } else if (file) wx.uploadFile({ url, header, ...file, success: resolve, fail: reject })
    else wx.request({ url, method, header, data, success: resolve, fail: reject })
  })

export class ApiFailure extends Error {
  constructor(readonly status: number, readonly code: string, message: string,
    readonly fieldErrors: Record<string, string> = {}) { super(message) }
}

export class ApiClient {
  constructor(private transport: Transport = wxTransport, private sessions = storage,
    private expired: () => void = () => {}, private baseUrl = API_BASE_URL) {}

  request<T>(path: string, method: Method = "GET", data?: Body, key?: string) {
    return this.send<T>(path, method, data, key)
  }

  upload<T>(path: string, file: NonNullable<Options["file"]>, key?: string) {
    return this.send<T>(path, "POST", undefined, key, file)
  }

  async download(path: string) {
    if (!/^\/(?:resumes\/[\w-]+\.pdf|verifications\/[\w-]+\/proof)$/.test(path)) throw new Error("文件地址无效")
    const token = this.sessions.read()?.sessionToken
    if (!token) throw new Error("请先登录后查看文件")
    const file = await this.send<DownloadedFile>(path, "GET", undefined, undefined, undefined, true)
    if (this.sessions.read()?.sessionToken !== token) throw new Error("当前账号已变化，请重新打开文件")
    return file
  }

  private async send<T>(path: string, method: Method, data?: Body, key?: string, file?: Options["file"], download = false): Promise<T> {
    const session = this.sessions.read()
    const header: Record<string, string> = { "X-Client-Type": "miniprogram" }
    if (session) {
      header.Authorization = "Bearer " + session.sessionToken
      header["X-Account-Id"] = session.account.id
    }
    if (key && method !== "GET") header["Idempotency-Key"] = key
    if (data !== undefined) header["Content-Type"] = "application/json"
    let response
    try { response = await this.transport({ url: this.baseUrl + path, method, header, data, file, download }) }
    catch { throw new ApiFailure(0, "NETWORK_ERROR", "连接失败，请检查网络后重试") }
    const status = response.statusCode
    if (status === 204) return undefined as T
    let payload = response.data
    if (typeof payload === "string") {
      try { payload = JSON.parse(payload) }
      catch { payload = undefined }
    }
    if (status < 200 || status >= 300) {
      const error = payload as Partial<ApiFailure> | undefined
      if ((status === 401 || error?.code === "SESSION_CHANGED") &&
          session && this.sessions.read()?.sessionToken === session.sessionToken) {
        this.sessions.clear()
        this.expired()
      }
      throw new ApiFailure(status, error?.code ?? "REQUEST_FAILED", error?.message ?? "操作未完成，请重试", error?.fieldErrors)
    }
    if (payload === undefined) throw new ApiFailure(status, "INVALID_RESPONSE", "服务返回的数据无法读取")
    return payload as T
  }
}

export const api = new ApiClient(wxTransport, storage, () => {
  const stack = getCurrentPages()
  const current = stack[stack.length - 1]
  let target = current ? "/" + current.route : ""
  const query = current?.options || {}
  const id = current?.route === "pages/request-editor/index" ? current.data?.id || query.id : query.id
  if (query.preview === "1" && current?.route === "pages/teacher-detail/index") target = "/pages/profile/index"
  else if (id) {
    target += "?id=" + encodeURIComponent(id)
    if (query.shared === "1") target += "&shared=1"
    else if (query.roundId) target += "&roundId=" + encodeURIComponent(query.roundId)
  } else if (query.matchId) target += "?matchId=" + encodeURIComponent(query.matchId)
  else if (query.requestId) target += "?requestId=" + encodeURIComponent(query.requestId)
  else if (query.create === "1") target += "?create=1"
  else if (query.tab === "contacts" || query.section === "contacts") target += "?tab=contacts"
  else if (query.section === "verifications") target += "?section=verifications"
  const redirect = safeRedirect(target)
  wx.reLaunch({ url: "/pages/login/index?expired=1" + (redirect ? "&redirect=" + encodeURIComponent(redirect) : "") })
})
