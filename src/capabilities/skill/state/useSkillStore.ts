// src/capabilities/skill/state/useSkillStore.ts
// Skill 能力的**语义 owner**（Capability Library Expansion v1，STAGE E）。
//
// 从 useAgentStore 迁出 skill 全部 truth（skills / selectedSkill / skillValidation 等），
// 不再让 Agent store 偷偷持有 Skill 状态（§21）。Agent 仅保留 agent truth。
// 安装/确认走中性协调器 useInstallConfirmStore（installSkill 写入 install_skill 确认项）。
//
// 约束（沿用 M5-6 口径）：
//   - 组件不得直接 invoke，一切经 bridge.ts；
//   - 后端 skill_* 命令未落地前 backendReady=false，所有动作 no-op 且零 invoke；
//   - secret 不进 store、不落盘、不进审计；错误串/解析 def 纵深脱敏。

import { defineStore } from "pinia";
import { computed, ref } from "vue";
import {
  AGENT_SKILL_COMMANDS_AVAILABLE,
  AGENT_SKILL_READONLY_COMMANDS_AVAILABLE,
  bridge,
} from "../../../bridge";
import type { SkillDef, ValidationReport, PermissionPreview } from "../../../types";
import {
  isConfirmExpired,
  makePendingConfirm,
  redactSecretsInText,
  sanitizeErrors,
} from "../../../utils/agentSkillUi";
import { useInstallConfirmStore } from "../../../stores/useInstallConfirmStore";
import { commandWorkbench, runExistingScriptRef, runExistingCommandRef } from "../../script/public";

// 纯函数：secret 纵深脱敏（与 useAgentStore 同口径，避免 prompt-secret 进前端状态）。
function sanitizeSkillDef(d: SkillDef | null): SkillDef | null {
  if (!d) return null;
  return { ...d, description: redactSecretsInText(d.description) };
}
const PREVIEW_CAP = 20;
function boundCaps(caps?: string[]): { shown: string[]; overflow: number; total: number } {
  const c = caps ?? [];
  return { shown: c.slice(0, PREVIEW_CAP), overflow: Math.max(0, c.length - PREVIEW_CAP), total: c.length };
}

export const useSkillStore = defineStore("skill", () => {
  const skills = ref<SkillDef[]>([]);
  const skillInstalls = ref<Record<string, unknown>>({});
  const selectedSkillId = ref<string | null>(null);
  const loading = ref(false);
  // A preview belongs only to the latest validation request. Do not retain input.
  let validationRevision = 0;
  let activeValidation = 0;
  const error = ref<string | null>(null);
  // 后端命令可用性（A5 落地后置 true）。
  const backendReady = ref<boolean>(AGENT_SKILL_COMMANDS_AVAILABLE);

  // W9：只读校验消费态（仅结构化结果，不持有原始输入文本）。
  const skillValidation = ref<ValidationReport | null>(null);
  const skillParseDef = ref<SkillDef | null>(null);
  const skillPreview = ref<PermissionPreview | null>(null);

  const selectedSkill = computed(() =>
    skills.value.find((s) => s.id === selectedSkillId.value) ?? null,
  );
  const skillStatus = computed<"empty" | "loading" | "ok" | "error">(() => {
    if (loading.value) return "loading";
    if (!skillValidation.value) return "empty";
    return skillValidation.value.valid ? "ok" : "error";
  });
  const boundedPreview = computed(() => boundCaps(skillPreview.value?.capabilities));

  function guard(): boolean {
    if (backendReady.value) return true;
    error.value =
      "后端 Skill 命令（skill_list / skill_install 等）尚未就绪（A5 W4 仅落地 domain + policy），面板为只读壳";
    return false;
  }
  function fail(e: unknown): void {
    error.value = redactSecretsInText(e instanceof Error ? e.message : String(e ?? "未知错误"));
  }

  async function loadSkills(): Promise<void> {
    if (!guard()) return;
    loading.value = true;
    error.value = null;
    try {
      skills.value = await bridge.skillList();
    } catch (e) {
      fail(e);
    } finally {
      loading.value = false;
    }
  }

  function selectSkill(id: string): void {
    selectedSkillId.value = selectedSkillId.value === id ? null : id;
  }

  // 安装：发 skill_install -> 若 CONFIRM_REQUIRED 收到 request_id -> 写入中性协调器的 pendingConfirms。
  async function installSkill(id: string): Promise<boolean> {
    if (!guard()) return false;
    loading.value = true;
    error.value = null;
    try {
      const result = (await bridge.skillInstall(id)) as { request_id?: string } | void;
      if (result && result.request_id) {
        useInstallConfirmStore().setPending("install_skill", result.request_id, { id });
      }
      await loadSkills();
      return true;
    } catch (e) {
      fail(e);
      return false;
    } finally {
      loading.value = false;
    }
  }

  // W9：只读校验消费（与 install/run 就绪态解耦；即便 backendReady=false 仍可用）。
  async function validateSkill(text: string): Promise<void> {
    if (!AGENT_SKILL_READONLY_COMMANDS_AVAILABLE) {
      error.value = "只读校验命令未就绪";
      return;
    }
    const revision = ++validationRevision;
    activeValidation = revision;
    skillValidation.value = null;
    skillParseDef.value = null;
    skillPreview.value = null;
    loading.value = true;
    error.value = null;
    try {
      const [report, def, preview] = await Promise.all([
        bridge.skillValidate(text),
        bridge.skillParse(text).catch(() => null),
        bridge.skillPermissionPreview(text).catch(() => null),
      ]);
      if (activeValidation !== revision) return;
      skillValidation.value = { valid: report.valid, errors: sanitizeErrors(report.errors) };
      skillParseDef.value = sanitizeSkillDef(def);
      skillPreview.value = preview;
    } catch (e) {
      if (activeValidation === revision) fail(e);
    } finally {
      if (activeValidation === revision) {
        activeValidation = 0;
        loading.value = false;
      }
    }
  }

  // 最小真实技能执行：仅安全级、单个现有引用、无特权能力和入参的定义。
  // 真实执行复用 run_script/run_command，而非新的 shell/进程路径。
  async function resolveSafeReference(text: string) {
    if (!AGENT_SKILL_READONLY_COMMANDS_AVAILABLE) throw new Error("定义校验不可用");
    if (!text.trim() || text.length > 64 * 1024) throw new Error("技能定义为空或过大");
    const report = await bridge.skillValidate(text);
    if (!report.valid) throw new Error("技能定义校验未通过");
    const def = await bridge.skillParse(text);
    if (def.acl !== "safe" || def.capabilities.length !== 0 || def.inputs.length !== 0)
      throw new Error("目前仅允许无额外权限、无参数的安全技能执行");
    if (def.exec.kind !== "script_ref" && def.exec.kind !== "command_ref")
      throw new Error("多步技能尚未接入，请使用单个脚本或命令引用");
    if (Object.keys(def.exec.params ?? {}).length > 0)
      throw new Error("含参数技能尚未开放");
    return def;
  }
  async function previewCommandReference(text: string) {
    const def = await resolveSafeReference(text);
    if(def.exec.kind !== "command_ref") return null;
    const commandId = def.exec.command_id;
    const snippet = (await commandWorkbench.list()).find(item => item.id === commandId && item.enabled);
    if(!snippet?.revision) throw new Error("SNIPPET_REVIEW_REQUIRED");
    return snippet;
  }
  async function runSafeReference(text: string, expectedRevision?: string): Promise<string> {
    const def = await resolveSafeReference(text);
    if (def.exec.kind === "script_ref") return runExistingScriptRef(def.exec.script_id);
    if(def.exec.kind !== "command_ref" || !expectedRevision) throw new Error("SNIPPET_REVIEW_REQUIRED");
    return runExistingCommandRef(def.exec.command_id, expectedRevision);
  }

  function clearValidation(): void {
    ++validationRevision;
    if (activeValidation !== 0) {
      activeValidation = 0;
      loading.value = false;
    }
    skillValidation.value = null;
    skillParseDef.value = null;
    skillPreview.value = null;
    error.value = null;
  }

  // 二段式确认闸门（委派中性协调器）：按 action 落库后，本 store 自行重载 skill 列表。
  // 不 import 协调器以外的 Capability store（CB-05）；协调器仅负责 bridge 派发 + 删除 pending。
  async function ackConfirm(requestId: string, decision: "approve" | "deny"): Promise<boolean> {
    const ok = await useInstallConfirmStore().ackConfirm(requestId, decision);
    if (ok) await loadSkills();
    return ok;
  }

  return {
    skills,
    skillInstalls,
    selectedSkillId,
    selectedSkill,
    loading,
    error,
    backendReady,
    loadSkills,
    selectSkill,
    installSkill,
    validateSkill,
    runSafeReference,
    previewCommandReference,
    clearValidation,
    ackConfirm,
    skillValidation,
    skillParseDef,
    skillPreview,
    skillStatus,
    boundedPreview,
  };
});
