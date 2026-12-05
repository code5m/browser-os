<script setup lang="ts">
// src/components/workspace/TaskEditDialog.vue
// M4-8 定时任务新增/编辑表单（纯前端态，保存走 store → bridge）。
//
// 契约落点：
//   - 默认「未启用」（A6 裁定 R-A6-1），启用是显式动作；
//   - cron 只接受 5 段；6 段（含秒）在**此处就显式拒绝并说明**，
//     避免用户从 cron 种子工具复制 6 位表达式后到后端才被拒（A6 O-A6-4）；
//   - 敏感参数输入框禁用：secret 参数值不落 tasks.json（A6 §3.3 R-3）；
//   - catch_up_limit 仅 CatchUp 策略下可编辑（A6 §3.2，防「看似可配实则 no-op」）。
import { computed, ref, watch } from "vue";
import { useTaskStore } from "../state/useTaskStore";
import {
  CRON_FIELD_COUNT,
  MAX_ATTEMPTS,
  MAX_CATCH_UP_LIMIT,
  MAX_INTERVAL_SECS,
  MAX_TIMEOUT_SECS,
  MIN_INTERVAL_SECS,
  isCatchUpLimitEditable,
  missedPolicyLabel,
  cronForSchedule,
  parseSchedulePhrase,
  formatTrigger,
  triggerFromDraft,
  type SchedulePreset,
} from "../../../utils/taskUi";

const tasks = useTaskStore();
const phrase = ref("");
const preset = ref<SchedulePreset>("daily");
const scheduleTime = ref("09:00");
const weekday = ref(1);
const scheduleError = ref("");
const advancedOpen = ref(false);
const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "本机时区";
const scheduleSummary = computed(() => formatTrigger(triggerFromDraft(tasks.draft)));
watch(() => [tasks.editorOpen,tasks.draft.id], () => {
  phrase.value = ""; preset.value = "daily"; scheduleTime.value = "09:00"; weekday.value = 1; scheduleError.value = ""; advancedOpen.value = false;
});
function applyPhrase() {
  const trigger = parseSchedulePhrase(phrase.value);
  if (!trigger) { scheduleError.value = "请使用完整时间短句，例如：每天 09:00、每周一 09:00、工作日 09:00、每 30 分钟。"; return; }
  if ("cron" in trigger) { tasks.draft.trigger_kind = "cron"; tasks.draft.cron_expr = trigger.cron.expr; }
  else { tasks.draft.trigger_kind = "interval"; tasks.draft.interval_secs = trigger.interval.every_secs; }
  scheduleError.value = "";
}
function applyPreset() {
  const expr = cronForSchedule(preset.value,scheduleTime.value,weekday.value);
  if (expr === null) { scheduleError.value = "请选择有效的执行时间。"; return; }
  tasks.draft.trigger_kind = "cron"; tasks.draft.cron_expr = expr; scheduleError.value = "";
}

const targetsOfKind = computed(() => tasks.targets.filter((t) => t.kind === tasks.draft.kind));

const selectedTarget = computed(
  () => targetsOfKind.value.find((t) => t.id === tasks.draft.target_id) ?? null,
);

// 6 段（含秒）显式提示：与 cron 种子工具（M2-7）的 6 位模式不兼容。
const cronParts = computed(() => tasks.draft.cron_expr.trim().split(/\s+/).filter(Boolean));
const cronHasWrongFieldCount = computed(
  () => tasks.draft.trigger_kind === "cron" && cronParts.value.length !== CRON_FIELD_COUNT,
);

const catchUpEditable = computed(() => isCatchUpLimitEditable(tasks.draft.missed_run_policy));

function onKindChange() {
  // 换类型后原目标 id 对新类型无意义，必须清空，避免提交一个类型不匹配的目标。
  tasks.draft.target_id = "";
  tasks.draft.params = {};
  if(tasks.draft.kind==="agent")tasks.draft.retry_max_attempts=1;
}

function onTargetChange() {
  tasks.draft.params = {};
}
</script>

<template>
  <section v-if="tasks.editorOpen" class="editor-wrap" aria-label="任务设置">
    <div class="task-editor">
      <div class="editor-head"><div><h3>{{ tasks.draft.id ? "编辑任务" : "创建任务" }}</h3><p class="subtitle">选择要执行的内容，再设置什么时候运行。</p></div><button class="close" type="button" aria-label="关闭任务编辑" :disabled="tasks.loading" @click="tasks.closeEditor()">×</button></div>

      <h4>1. 任务内容</h4>
      <label class="field">
        <span>任务名称</span>
        <input v-model="tasks.draft.name" placeholder="例如：每晚清理日志" />
        <em v-if="tasks.issueFor('name')" class="err">{{ tasks.issueFor("name") }}</em>
      </label>

      <div class="row">
        <label class="field">
          <span>执行类型</span>
          <select v-model="tasks.draft.kind" @change="onKindChange">
            <option value="script">脚本</option>
            <option value="command">命令片段</option>
            <option value="agent">Agent（只读文本）</option>
          </select>
        </label>
        <label class="field grow">
          <span>执行目标</span>
          <select v-model="tasks.draft.target_id" @change="onTargetChange">
            <option value="">— 请选择 —</option>
            <option v-for="t in targetsOfKind" :key="t.id" :value="t.id">
              {{ t.name }}{{ t.dangerous ? "（高风险）" : "" }}
            </option>
          </select>
          <em v-if="tasks.issueFor('target_id')" class="err">{{ tasks.issueFor("target_id") }}</em>
        </label>
      </div>

      <p v-if="tasks.draft.kind==='agent'" class="hint">仅可选择已安装且不具备工具权限的文本 Agent；执行会使用当前已核对的默认模型，可能产生费用。指令保存在本机任务定义中，不填写密码、令牌或隐私资料。Agent 或模型配置变更后需重新选择目标；禁止自动重试。</p>
      <div v-if="selectedTarget && selectedTarget.params.length > 0" class="params">
        <div class="params-title">参数值（敏感参数不接受保存）</div>
        <label v-for="p in selectedTarget.params" :key="p.name" class="field inline">
          <span>{{ p.label || p.name }}{{ p.required ? " *" : "" }}</span>
          <textarea v-if="tasks.draft.kind==='agent' && p.name==='prompt'" v-model="tasks.draft.params[p.name]" rows="4" maxlength="4096" placeholder="输入每次定时发送给 Agent 的指令"/>
          <input
            v-else-if="!p.secret"
            v-model="tasks.draft.params[p.name]"
            :placeholder="p.default ?? ''"
          />
          <input v-else disabled value="（敏感参数，不在任务中保存）" />
        </label>
        <em v-if="tasks.issueFor('params')" class="err">{{ tasks.issueFor("params") }}</em>
      </div>

      <h4>2. 执行时间</h4>
      <p class="subtitle">使用本机时区：{{ localZone }}。固定间隔按经过的时间计算。</p>
      <div class="schedule-box">
        <label class="field"><span>用一句话设置时间</span><input v-model="phrase" placeholder="例如：每天 09:00" maxlength="80" @keydown.enter.prevent="applyPhrase"/></label>
        <button type="button" @click="applyPhrase">应用时间</button>
        <p class="hint">仅识别明确的重复时间短句，不生成脚本、不自动创建或执行任务。</p>
        <div class="row">
          <label class="field grow"><span>重复</span><select v-model="preset"><option value="daily">每天</option><option value="weekdays">工作日</option><option value="weekly">每周</option></select></label>
          <label v-if="preset==='weekly'" class="field"><span>星期</span><select v-model.number="weekday"><option v-for="(day,i) in ['周日','周一','周二','周三','周四','周五','周六']" :key="i" :value="i">{{day}}</option></select></label>
          <label class="field"><span>时间</span><input v-model="scheduleTime" type="time"/></label>
          <button type="button" class="apply-time" @click="applyPreset">应用重复计划</button>
        </div>
        <p v-if="scheduleError" class="err" role="status">{{scheduleError}}</p>
        <div class="schedule-preview"><strong>当前计划</strong><span>{{scheduleSummary}}</span></div>
      </div>
      <button type="button" class="advanced-toggle" :aria-expanded="advancedOpen" @click="advancedOpen=!advancedOpen">{{advancedOpen ? "收起高级设置" : "高级设置 · Cron、重试、超时"}}</button>
      <div v-show="advancedOpen" class="advanced-settings">
      <div class="row">
        <label class="field">
          <span>触发方式</span>
          <select v-model="tasks.draft.trigger_kind">
            <option value="cron">Cron 表达式</option>
            <option value="interval">固定间隔</option>
          </select>
        </label>
        <label v-if="tasks.draft.trigger_kind === 'cron'" class="field grow">
          <span>Cron（{{ CRON_FIELD_COUNT }} 段：分 时 日 月 周）</span>
          <input v-model="tasks.draft.cron_expr" placeholder="*/15 * * * *" />
          <em v-if="cronHasWrongFieldCount" class="warn">
            需要 {{ CRON_FIELD_COUNT }} 段，当前 {{ cronParts.length }} 段；含秒的 6 位表达式不被支持
          </em>
          <em v-if="tasks.issueFor('cron_expr')" class="err">{{ tasks.issueFor("cron_expr") }}</em>
        </label>
        <label v-else class="field grow">
          <span>间隔秒数（{{ MIN_INTERVAL_SECS }} ~ {{ MAX_INTERVAL_SECS }}）</span>
          <input v-model.number="tasks.draft.interval_secs" type="number" :min="MIN_INTERVAL_SECS" :max="MAX_INTERVAL_SECS" />
          <em v-if="tasks.issueFor('interval_secs')" class="err">{{ tasks.issueFor("interval_secs") }}</em>
        </label>
      </div>

      <div class="row">
        <label class="field">
          <span>错过执行策略</span>
          <select v-model="tasks.draft.missed_run_policy">
            <option value="skip">{{ missedPolicyLabel("skip") }}</option>
            <option value="run_once">{{ missedPolicyLabel("run_once") }}</option>
            <option value="catch_up">{{ missedPolicyLabel("catch_up") }}</option>
          </select>
        </label>
        <label class="field">
          <span>补跑上限（1~{{ MAX_CATCH_UP_LIMIT }}）</span>
          <input
            v-model.number="tasks.draft.catch_up_limit"
            type="number"
            :min="1"
            :max="MAX_CATCH_UP_LIMIT"
            :disabled="!catchUpEditable"
          />
          <em v-if="!catchUpEditable" class="hint">仅「按上限补跑」策略生效</em>
        </label>
      </div>

      <div class="row">
        <label class="field">
          <span>重试次数（1~{{ MAX_ATTEMPTS }}，1 = 不重试）</span>
          <input v-model.number="tasks.draft.retry_max_attempts" type="number" :min="1" :max="MAX_ATTEMPTS" />
        </label>
        <label class="field">
          <span>退避</span>
          <select v-model="tasks.draft.retry_backoff">
            <option value="fixed">固定间隔</option>
            <option value="exponential">指数退避</option>
          </select>
        </label>
        <label class="field">
          <span>基准延迟（秒）</span>
          <input v-model.number="tasks.draft.retry_base_delay_secs" type="number" :min="0" />
        </label>
        <label class="field">
          <span>最大延迟（秒）</span>
          <input v-model.number="tasks.draft.retry_max_delay_secs" type="number" :min="0" :max="MAX_TIMEOUT_SECS" />
        </label>
      </div>

      <div class="row">
        <label class="field">
          <span>超时（秒，0 = 后端默认 60，上限 {{ MAX_TIMEOUT_SECS }}）</span>
          <input v-model.number="tasks.draft.timeout_secs" type="number" :min="0" :max="MAX_TIMEOUT_SECS" />
        </label>
        <label class="field">
          <span>迟到宽限（秒）</span>
          <input v-model.number="tasks.draft.misfire_grace_secs" type="number" :min="0" />
        </label>
      </div>

      </div>
      <h4>3. 启用任务</h4>
      <label class="switch">
        <input v-model="tasks.draft.enabled" type="checkbox" />
        <span>启用（默认关闭：启用后才会无人值守自动执行）</span>
      </label>

      <div v-if="tasks.issues.length > 0" class="issues">
        <div v-for="(i, idx) in tasks.issues" :key="idx" class="err">· {{ i.message }}</div>
      </div>
      <div v-if="tasks.error" class="err">{{ tasks.error }}</div>

      <div class="actions">
        <button :disabled="tasks.loading" @click="tasks.closeEditor()">取消</button>
        <button class="primary" :disabled="tasks.loading||!tasks.backendReady" @click="tasks.saveDraft()">{{tasks.loading ? "正在保存…" : "保存任务"}}</button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.editor-wrap{width:100%;display:flex;justify-content:center;padding:4px 0 20px}
.task-editor{width:min(100%,680px);padding:24px;border:1px solid var(--chrome-border);border-radius:20px;background:var(--ui-surface);color:var(--ui-text)}
.editor-head{display:flex;justify-content:space-between;gap:12px;align-items:flex-start;padding-bottom:12px;margin-bottom:10px}
.editor-head h3{margin:0;font-size:22px;font-weight:600}.subtitle{margin:5px 0;color:var(--ui-text-muted);font-size:13px;line-height:1.6}
.close{width:32px;height:32px;padding:0;border:0;background:transparent;border-radius:50%;font-size:22px;color:var(--ui-text-muted)}
.close:hover{background:var(--ui-hover-bg)}
h4{font-size:14px;margin:18px 0 7px;font-weight:650}
.field{display:flex;flex-direction:column;gap:6px;margin:8px 0;min-width:0;font-size:13px}
.field :is(input,select){width:100%;min-width:0;max-width:100%;padding:9px 11px;border:1px solid var(--chrome-border);border-radius:9px;color:var(--ui-text);background:var(--ui-surface)}
.field.inline{flex-direction:row;align-items:center;gap:8px;flex-wrap:wrap}.field.inline span{min-width:100px}.field.inline input{flex:1;min-width:120px}
.row{display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end}.row>.field{flex:1 1 135px}.grow{flex:2 1 180px!important}
.params,.schedule-box{border:1px solid var(--chrome-border);border-radius:12px;padding:12px;margin:8px 0;background:var(--chrome-address)}
.params-title,.hint{font-size:12px;color:var(--ui-text-muted);line-height:1.5}
.schedule-box button,.advanced-toggle,.actions button:not(.primary){background:var(--ui-surface);color:var(--ui-text);border:1px solid var(--chrome-border);border-radius:20px;font-size:13px;padding:8px 12px}
.apply-time{align-self:flex-end;margin:8px 0}
.schedule-preview{display:flex;flex-wrap:wrap;gap:8px;align-items:baseline;padding:10px 0 0;border-top:1px solid var(--chrome-border);margin-top:10px;font-size:13px;overflow-wrap:anywhere}
.advanced-toggle{margin-top:8px;text-align:left}
.advanced-settings{border-top:1px solid var(--chrome-border);margin-top:12px;padding-top:4px}
.err{color:var(--ui-danger);font-size:12px;overflow-wrap:anywhere}.warn{color:var(--ui-text-muted);font-size:12px}
.switch{display:flex;align-items:center;gap:9px;margin:10px 0;font-size:13px}
.issues{margin:8px 0}.actions{display:flex;justify-content:flex-end;gap:8px;margin-top:18px}
.actions .primary{border-radius:20px;padding:9px 20px}
.task-editor button:disabled{opacity:.5;cursor:not-allowed}.task-editor :is(button,input,select):focus-visible{outline:2px solid var(--home-accent);outline-offset:2px}
@media(max-width:600px){.task-editor{padding:16px;border-radius:14px}.row>.field{min-width:100px}.apply-time{width:100%}}
</style>
