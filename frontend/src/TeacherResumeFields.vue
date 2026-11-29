<script setup lang="ts">
import { Button } from "@/components/ui/button";
import { Plus, Trash2 } from "@lucide/vue";
import { emptyCase, styles, type ResumeDraft } from "./teacher-resume";
defineProps<{ section: "education" | "subjects" | "cases" }>();
const draft = defineModel<ResumeDraft>({ required: true });
</script>

<template>
  <div v-if="section === 'education'" class="grid gap-4 sm:grid-cols-2">
    <label>所在院校<input id="field-schoolName" v-model="draft.schoolName" maxlength="100"></label>
    <label>学院与专业<input id="field-collegeMajor" v-model="draft.collegeMajor" placeholder="大数据与互联网学院 · 计算机" maxlength="100"></label>
    <label>在读年级<input id="field-gradeLevel" v-model="draft.gradeLevel" placeholder="例如 大三" maxlength="30"></label>
    <label>辅导经验<input id="field-yearsExp" v-model="draft.yearsExp" placeholder="例如 2 年家教经验" maxlength="80"></label>
  </div>
  <div v-else-if="section === 'subjects'" class="grid gap-4 sm:grid-cols-2">
    <label>可授年级（必填）<input id="field-teachGrades" v-model="draft.gradesText" required placeholder="例如 初一、初二（用顿号分隔）"></label>
    <label>教授科目（必填）<input id="field-teachSubjects" v-model="draft.subjectsText" required placeholder="例如 数学、物理或绘画"></label>
  </div>
  <section v-else class="resume-section">
    <h2>教学风格与辅导案例</h2>
    <fieldset id="field-teachingStyleTags"><legend>教学风格 · 最多三项</legend>
      <div class="flex flex-wrap gap-2"><label v-for="style in styles" :key="style" class="choice">
        <input v-model="draft.teachingStyleTags" type="checkbox" :value="style" :disabled="draft.teachingStyleTags.length >= 3 && !draft.teachingStyleTags.includes(style)">{{ style }}
      </label></div>
    </fieldset>
    <div id="field-casesJson" class="space-y-3">
      <fieldset v-for="(item, index) in draft.casesJson" :key="index" class="grid gap-3 rounded-xl bg-slate-50 p-4">
        <div class="flex items-center justify-between"><h3 class="font-semibold">辅导案例 {{ index + 1 }}</h3>
          <Button v-if="draft.casesJson.length > 1" type="button" variant="ghost" class="min-h-11" :aria-label="'删除案例 ' + (index + 1)" @click="draft.casesJson.splice(index, 1)"><Trash2/>删除</Button></div>
        <label>学生年级<input v-model="item.student_grade" required maxlength="40" placeholder="例如 初二"></label>
        <label>辅导内容<input v-model="item.focus" required maxlength="300" placeholder="例如 用画图法理解一次函数"></label>
        <label>阶段变化<textarea v-model="item.outcome" required rows="2" maxlength="300" placeholder="描述学生现在能独立完成的任务，请隐去身份信息。"/></label>
      </fieldset>
    </div>
    <Button v-if="draft.casesJson.length < 3" type="button" variant="outline" class="min-h-11" @click="draft.casesJson.push(emptyCase())"><Plus/>添加辅导案例</Button>
  </section>
</template>
