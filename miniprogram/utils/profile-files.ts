import { api } from "./api"
import { validateFile, type FilePurpose } from "./profile-form"
import { idempotencyKey } from "./uuid"

export interface LocalFile { path: string; name: string; size: number }
const uploadDirectory = () => wx.env.USER_DATA_PATH + "/linke-upload"
export function clearInterruptedUploads() {
  // A cold launch cannot have an upload in flight from the previous process.
  try { wx.getFileSystemManager().rmdirSync(uploadDirectory(), true) } catch { /* No staging directory */ }
}
function checked(purpose: FilePurpose, file: LocalFile) {
  const error = validateFile(purpose, file.name, file.size)
  if (error) throw new Error(error)
  return file
}
export function actions(itemList: string[]) {
  return new Promise<number>((resolve, reject) => wx.showActionSheet({
    itemList, success: r => resolve(r.tapIndex), fail: reject
  }))
}
export function cancelled(err: unknown) {
  return /:fail cancel/i.test(String((err as { errMsg?: string })?.errMsg))
}
export async function selectFile(purpose: FilePurpose, pdf: boolean): Promise<LocalFile> {
  if (pdf) {
    const result = await new Promise<WechatMiniprogram.ChooseMessageFileSuccessCallbackResult>((resolve, reject) =>
      wx.chooseMessageFile({ count: 1, type: "file", extension: ["pdf"], success: resolve, fail: reject }))
    const f = result.tempFiles[0]
    return checked(purpose, { path: f.path, name: f.name, size: f.size })
  }
  const result = await new Promise<WechatMiniprogram.ChooseMediaSuccessCallbackResult>((resolve, reject) =>
    wx.chooseMedia({ count: 1, mediaType: ["image"], sizeType: ["compressed"], success: resolve, fail: reject }))
  const f = result.tempFiles[0]
  const image = async (path: string, size: number) => {
    const info = await new Promise<WechatMiniprogram.GetImageInfoSuccessCallbackResult>((resolve, reject) =>
      wx.getImageInfo({ src: path, success: resolve, fail: reject }))
    return checked(purpose, { path, size, name: "图片." + (info.type === "jpeg" ? "jpg" : info.type) })
  }
  const selected = await image(f.tempFilePath, f.size)
  if (purpose !== "avatar") return selected
  const cropped = await new Promise<WechatMiniprogram.CropImageSuccessCallbackResult>((resolve, reject) =>
    wx.cropImage({ src: selected.path, cropScale: "1:1", success: resolve, fail: reject }))
  const size = (wx.getFileSystemManager().statSync(cropped.tempFilePath) as WechatMiniprogram.Stats).size
  return image(cropped.tempFilePath, size)
}

// uploadFile takes the multipart filename from the path. Keep the actual PDF name and image extension.
export async function uploadFile<T>(endpoint: string, file: LocalFile, formData: Record<string, string>, current: () => boolean) {
  const fs = wx.getFileSystemManager()
  if (!file.name || /[\\/\x00-\x1f]/.test(file.name)) throw new Error("文件名无效，请重新选择")
  if (!current()) throw new Error("当前账号已变化，请重新选择文件")
  const basename = file.path.split("/").pop()
  if (basename === file.name || endpoint !== "/upload/resume" && basename?.toLowerCase().endsWith("." + file.name.split(".").pop()!.toLowerCase()))
    return api.upload<T>(endpoint, { filePath: file.path, name: "file", formData })
  const folder = uploadDirectory() + "/" + await idempotencyKey()
  if (!current()) throw new Error("当前账号已变化，请重新选择文件")
  const filePath = folder + "/" + file.name
  fs.mkdirSync(folder, true)
  try {
    fs.copyFileSync(file.path, filePath)
    return await api.upload<T>(endpoint, { filePath, name: "file", formData })
  } finally {
    try { fs.rmdirSync(folder, true) } catch { /* Cold launch retries cleanup. */ }
  }
}
export async function openFile(path: string, pdf: boolean, current: () => boolean) {
  const file = await api.download(path)
  if (!current()) return
  if (!pdf && !file.contentType) {
    const prefix = wx.getFileSystemManager().readFileSync(file.tempFilePath, "ascii", 0, 5)
    pdf = prefix === "%PDF-"
  }
  if (pdf || file.contentType === "application/pdf") {
    await new Promise<void>((resolve, reject) => wx.openDocument({
      filePath: file.tempFilePath, fileType: "pdf", showMenu: false, success: () => resolve(), fail: reject
    }))
  } else {
    await new Promise<void>((resolve, reject) => wx.previewImage({
      urls: [file.tempFilePath], showmenu: false, success: () => resolve(), fail: reject
    }))
  }
}
