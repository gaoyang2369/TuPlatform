<script setup lang="ts">
import PolicyConsent from "./PolicyConsent.vue";
import { computed, onMounted, reactive, ref } from "vue";
import { ShieldCheck, Upload } from "@lucide/vue";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { api, ApiFailure } from "./account-api";
import { verificationTypes, statusLabels, verificationError, type Verification, type VerificationType } from "./verification";

const emit = defineEmits<{ expired: []; updated: [school: boolean, skill: boolean] }>();
const records = ref<Verification[]>([]);
const files = reactive<Partial<Record<VerificationType, File>>>({});
const busy = ref(false), loaded = ref(false), error = ref(""), notice = ref("");
const cards = computed(() => verificationTypes.map(item => ({ ...item, record: records.value.find(r => r.verify_type === item.type) })));
function report(e: unknown) {
  error.value = verificationError(e);
  if (e instanceof ApiFailure && ["LOGIN_REQUIRED", "SESSION_CHANGED"].includes(e.code)) emit("expired");
}
async function refresh() {
  busy.value = true;
  error.value = notice.value = "";
  try {
    records.value = await api.request<Verification[]>("/verifications");
    loaded.value = true;
    for (const record of records.value) if (record.status !== "rejected") delete files[record.verify_type];
    const approved = (type: VerificationType) => records.value.some(r => r.verify_type === type && r.status === "approved");
    emit("updated", approved("student_id"), approved("skill_cert"));
  } catch (e) { report(e); } finally { busy.value = false; }
}
function select(type: VerificationType, event: Event) {
  const input = event.target as HTMLInputElement;
  delete files[type];
  error.value = notice.value = "";
  const file = input.files?.[0];
  if (!file) return;
  if (file.size > 5 * 1024 * 1024 || !["image/jpeg","image/png","image/webp","application/pdf"].includes(file.type)) {
    input.value = "";
    error.value = "请选择不超过 5 MB 的 JPG、PNG、WebP 或 PDF 文件。";
  } else files[type] = file;
}
const policiesAccepted = ref(false);
async function submit(type: VerificationType) {
  const file = files[type];
  if (!file || busy.value) return;
  busy.value = true;
  error.value = notice.value = "";
  const body = new FormData();
  body.append("verify_type", type);
  if (type === "student_id") body.append("policiesAccepted", String(policiesAccepted.value));
  body.append("file", file);
  try {
    const record = await api.request<Verification>("/verifications", "POST", body);
    records.value = [...records.value.filter(r => r.verify_type !== type), record];
    delete files[type];
    if (type === "student_id") policiesAccepted.value=false;
    notice.value = "认证材料已提交，可以在这里查看审核结果。";
  } catch (e) { report(e); } finally { busy.value = false; }
}
const heading = ref<HTMLElement>();
onMounted(async () => {
  await refresh();
  if (new URLSearchParams(location.search).get("section") === "verifications") {
    heading.value?.focus({preventScroll:true});
    heading.value?.scrollIntoView({block:"start"});
  }
});
</script>
<template>
  <section class="space-y-4 rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-6" aria-label="本校学籍与资质认证">
    <header class="flex flex-wrap items-center justify-between gap-2">
      <h2 ref="heading" tabindex="-1" class="flex scroll-mt-32 items-center gap-2 text-xl font-bold"><ShieldCheck class="size-5 text-primary"/>本校学籍与资质认证</h2>
    </header>
    <p class="text-sm leading-6 text-secondary-foreground">材料仅供平台人工核验，不对外展示。请保留姓名、院校及在读或证书信息，遮盖身份证号、住址等无关信息。</p>
    <Skeleton v-if="busy && !loaded" class="h-32 w-full rounded-xl"/>
    <div v-if="loaded" class="grid gap-4 sm:grid-cols-2">
      <article v-for="card in cards" :key="card.type" class="flex min-w-0 flex-col gap-3 rounded-xl bg-slate-50 p-4">
        <header class="flex items-center justify-between gap-2"><h3 class="text-base font-bold">{{ card.label }}</h3>
          <span class="rounded-full bg-white px-2.5 py-1 text-xs font-semibold" :class="card.record?.status==='approved' ? 'text-primary' : 'text-slate-600'">{{ card.record ? statusLabels[card.record.status] : '未提交' }}</span>
        </header>
        <p class="text-sm text-secondary-foreground">{{ card.hint }}</p>
        <p v-if="card.record?.status==='rejected'" class="break-words text-sm text-red-800">驳回原因：{{ card.record.reject_reason }}</p>
        <template v-if="!card.record || card.record.status==='rejected'">
          <div class="flex flex-wrap items-center gap-2">
            <input :id="'proof-' + card.type" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" :disabled="busy"
              :aria-label="'选择' + card.label + '材料'" :aria-describedby="'proof-format-' + card.type" class="peer sr-only" @change="select(card.type, $event)">
            <Button as-child variant="outline" class="min-h-11 cursor-pointer rounded-xl peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-primary peer-disabled:opacity-50">
              <label :for="'proof-' + card.type"><Upload aria-hidden="true"/>{{ files[card.type] ? '重新选择' : '选择材料' }}</label>
            </Button>
            <span role="status" class="min-w-0 break-all text-sm text-secondary-foreground">{{ files[card.type]?.name }}</span>
          </div>
          <p :id="'proof-format-' + card.type" class="text-xs text-muted-foreground">JPG、PNG、WebP 或 PDF，最大 5 MB</p>
          <PolicyConsent v-if="card.type==='student_id'" v-model="policiesAccepted"/>
        </template>
        <a v-if="card.record?.proof_available" class="inline-flex min-h-11 items-center py-2 text-sm font-semibold text-primary underline" :href="'/api/verifications/' + card.record.id + '/proof'">下载本人已提交材料</a>
        <Button v-if="!card.record || card.record.status==='rejected'" type="button" class="mt-auto min-h-11 self-start" :disabled="busy || !files[card.type] || (card.type==='student_id' && !policiesAccepted)" @click="submit(card.type)">提交{{ card.label }}认证</Button>
      </article>
    </div>
    <div v-if="error" class="flex flex-wrap items-center justify-between gap-x-3 rounded-xl bg-red-50 px-4 py-2 text-sm text-red-800">
      <p role="alert">{{ error }}</p><Button type="button" variant="ghost" class="min-h-11" :disabled="busy" @click="refresh">重试</Button>
    </div>
    <p v-if="notice" role="status" class="text-sm text-primary">{{ notice }}</p>
  </section>
</template>
