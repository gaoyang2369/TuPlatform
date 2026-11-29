import { api } from "./api"
import { message } from "./session-flow"
export interface Recommended {
  id: string
  displayName: string
  reasons: string[]
}
export async function recommendations(id: string) {
  try {
    const { items } = await api.request<{ items: Recommended[] }>(
      "/requests/" + encodeURIComponent(id) + "/recommended-teachers"
    )
    return { teachers: items, error: "" }
  } catch (e) {
    return { teachers: [] as Recommended[], error: message(e) }
  }
}
