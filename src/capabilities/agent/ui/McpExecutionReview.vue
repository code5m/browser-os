<script setup lang="ts">
import { computed } from 'vue';
const props=defineProps<{review:any;approved:boolean;disabled?:boolean}>();
const emit=defineEmits<{(event:'update:approved',value:boolean):void}>();
const hasEnvironment=computed(()=>!!(props.review?.credential_refs?.length||props.review?.environment_names?.length));
</script>
<template><section v-if="review" class="mcp-execution-review" aria-label="MCP 实际执行范围">
  <strong>本次启动与调用范围</strong>
  <dl><dt>程序</dt><dd>{{review.command}}</dd><dt>启动参数</dt><dd><pre>{{JSON.stringify(review.args,null,2)}}</pre></dd>
  <dt>配置来源</dt><dd>{{review.source}}</dd><dt>工作区</dt><dd>{{review.workspace}}</dd>
  <dt>运行目录</dt><dd>{{review.cwd}}</dd><dt>执行平台</dt><dd>{{review.execution_platform || "未声明（旧客户端）"}}</dd><dt>超时</dt><dd>{{review.timeout_seconds}} 秒</dd></dl>
  <p v-if="review.isolation==='appcontainer_no_network'">预定使用无网络 AppContainer，输入文件复制到私有目录；是否启动成功仍以原生回执为准。</p>
  <p v-else-if="review.isolation==='user_process'">以当前用户运行本机进程，不宣称具备 Windows AppContainer 等效隔离，请确认程序及访问范围。</p>
  <p v-else role="alert">原生隔离方式未确认，不应批准执行。</p>
  <p v-if="review.tool">工具：{{review.tool}}</p><pre v-if="review.tool">{{JSON.stringify(review.arguments,null,2)}}</pre>
  <p v-if="review.environment_names?.length">用户配置环境变量：{{review.environment_names.join('、')}}（值不展示）</p>
  <ul v-if="review.credentials?.length"><li v-for="item in review.credentials" :key="item.environment">
    {{item.environment}} 将取得模型配置「{{item.name}}」的凭据（{{item.endpoint}}）。
  </li></ul>
  <label v-if="hasEnvironment"><input type="checkbox" :checked="approved" :disabled="disabled"
    @change="emit('update:approved',($event.target as HTMLInputElement).checked)">我允许本次进程取得以上凭据和配置环境变量</label>
  <p v-else>此配置不请求模型凭据或自定义环境变量。</p>
  <section v-if="review.effect_authority" aria-label="提供方权威终态协议">
    <strong>签名终态对账（已配置）</strong>
    <p>账户：{{review.effect_authority.account}}；命名空间：{{review.effect_authority.namespace}}</p>
    <p>Ed25519 公钥：{{review.effect_authority.public_key}}</p>
    <p>批准后，本次调用将携带唯一幂等键及审批摘要。只有该公钥签名的最终状态可以自动结案。普通 MCP 返回不代表已生效；不会自动重放原调用。</p>
    <p>状态回执目录：{{review.effect_status_inbox}}。需要独立的提供方状态发布程序。</p>
  </section>
  <p>配置、参数或凭据版本变化后，本次批准将失效。</p>
</section></template>
<style scoped>
.mcp-execution-review{border:1px solid #64728b;border-radius:5px;padding:8px;margin:8px 0;font-size:12px;overflow-wrap:anywhere}
dl{margin:6px 0}dt{font-weight:600;margin-top:5px}dd{margin:2px 0}pre{white-space:pre-wrap;max-height:160px;overflow:auto;font-size:11px}ul{padding-left:18px}
</style>
