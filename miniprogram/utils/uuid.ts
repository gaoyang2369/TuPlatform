// Generate once per logical write and retain the key when retrying that write.
export function idempotencyKey(): Promise<string> {
  return new Promise((resolve, reject) => wx.getUserCryptoManager().getRandomValues({
    length: 16,
    success({ randomValues }) {
      const bytes = new Uint8Array(randomValues)
      bytes[6] = (bytes[6] & 15) | 64
      bytes[8] = (bytes[8] & 63) | 128
      const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("")
      resolve([hex.slice(0,8), hex.slice(8,12), hex.slice(12,16), hex.slice(16,20), hex.slice(20)].join("-"))
    },
    fail: reject
  }))
}
