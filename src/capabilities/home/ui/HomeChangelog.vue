<script setup lang="ts">
import { computed, ref, shallowRef, watch } from "vue";

const open = ref(false);
type Commit = { hash: string; date: string; author: string; subject: string; message: string };
// History is immutable for this build. Do not create deep reactive proxies.
const entries = shallowRef<Commit[]>([]);
const loaded = ref(false);
const expanded = ref<ReadonlySet<string>>(new Set());
function setExpanded(hash: string, event: Event) {
  const detail = event.currentTarget as HTMLDetailsElement;
  if (detail.open === expanded.value.has(hash)) return;
  const next = new Set(expanded.value);
  if (detail.open) next.add(hash);
  else next.delete(hash);
  expanded.value = next;
}
const loading = ref(false);
const error = ref('');
const shallow = ref(false);
const query = ref('');
const page = ref(1);
watch([page, query, open], () => { expanded.value = new Set(); });
const filtered = computed(() => {
  const term = query.value.trim().toLocaleLowerCase();
  if (!term) return entries.value;
  return entries.value.filter(c => `${c.hash} ${c.author} ${c.message}`.toLocaleLowerCase().includes(term));
});
const pages = computed(() => Math.max(1, Math.ceil(filtered.value.length / 30)));
const visible = computed(() => filtered.value.slice((page.value - 1) * 30, page.value * 30));
async function toggle() {
  open.value = !open.value;
  if (!open.value || loaded.value || loading.value) return;
  loading.value = true;
  error.value = '';
  try {
    const { default: source } = await import('virtual:browseros-git-history');
    const history = typeof source === 'function' ? await source() : source;
    entries.value = 'rows' in history ? history.rows.map(([hash, date, author, message]) => ({
      hash, date, author, message, subject: message.split('\n', 1)[0],
    })) : history.entries;
    shallow.value = history.shallow;
    loaded.value = true;
  } catch { error.value = '历史加载失败，请收起后重试。'; }
  finally { loading.value = false; }
}
</script>

<template>
  <section class="changelog" aria-labelledby="home-changelog-title">
    <div class="changelog-head">
      <div><h2 id="home-changelog-title">提交版本</h2><p>此构建提交及其全部历史，每次 commit 对应一个源码版本。</p></div>
      <button type="button" :aria-expanded="open" @click="toggle">{{ open ? "收起历史" : '查看提交历史' }}</button>
    </div>
    <div v-if="open" class="release-history">
      <p v-if="loading" role="status">正在加载…</p>
      <p v-else-if="error" role="status">{{ error }}</p>
      <template v-else>
        <p v-if="entries[0]">当前构建：<code>{{ entries[0].hash.slice(0, 12) }}</code> · {{ entries[0].subject }}</p>
        <p v-if="shallow">构建使用浅克隆，更早历史可能缺失。</p>
        <div class="history-tools"><input v-model="query" type="search" aria-label="搜索提交" placeholder="搜索说明、作者、commit ID" @input="page = 1"><span>{{ filtered.length }} / {{ entries.length }} 条</span></div>
        <div class="commit-list">
          <details v-for="commit in visible" :key="commit.hash" class="release" :open="expanded.has(commit.hash)" @toggle="setExpanded(commit.hash, $event)">
            <summary><code>{{ commit.hash.slice(0, 12) }}</code> · {{ commit.subject }} <time :datetime="commit.date">{{ commit.date.slice(0, 10) }}</time></summary>
            <template v-if="expanded.has(commit.hash)">
              <p>{{ commit.author }} · {{ commit.date }}</p><code>{{ commit.hash }}</code><pre>{{ commit.message }}</pre>
            </template>
          </details>
          <p v-if="!filtered.length">没有匹配的提交。</p>
        </div>
        <nav class="pagination" aria-label="提交历史分页"><button :disabled="page <= 1" @click="page--">上一页</button><span role="status">第 {{ page }} / {{ pages }} 页</span><button :disabled="page >= pages" @click="page++">下一页</button></nav>
      </template>
    </div>
  </section>
</template>

<style scoped>
.changelog{margin:20px 0 8px;padding:16px 18px;border:1px solid #dce6f0;border-radius:12px;background:linear-gradient(120deg,#f8fbff,#fff)}.changelog-head{display:flex;justify-content:space-between;align-items:center;gap:12px}.changelog h2{margin:0;color:#243b53;font-size:15px}.changelog-head p{margin:4px 0 0;color:#77899d;font-size:12px}.changelog button{border:1px solid #b8cde3;background:#fff;color:#2b6cb0;border-radius:6px;padding:6px 10px;cursor:pointer}.release{margin-top:12px;padding:12px;border:1px solid #e2eaf2;border-radius:9px;background:#fff}.release.latest{border-left:3px solid #2b6cb0}.release-meta{display:flex;align-items:center;gap:10px;color:#6d8093;font-size:11px}.release-meta strong{font-size:13px;color:#2b6cb0}.release-meta span{padding:2px 6px;border-radius:10px;background:#eaf3ff;color:#2b6cb0}.release h3{margin:7px 0 4px;font-size:13px;color:#334e68}.release ul{margin:0;padding-left:18px;color:#62778c;font-size:12px;line-height:1.7}.empty-history{color:#8798a9;font-size:12px}
</style>

<style scoped>
.release-history{font-size:12px;overflow-wrap:anywhere}.history-tools,.pagination{display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin:12px 0}.history-tools input{flex:1;min-width:180px;padding:9px;border:1px solid #b8cde3;border-radius:6px;background:white;color:#243b53}.commit-list{max-height:560px;overflow:auto}.release summary{cursor:pointer;line-height:1.7}.release time{color:#62778c;margin-left:10px}.release pre{white-space:pre-wrap;font:inherit;line-height:1.7}.pagination{justify-content:flex-end}.pagination button:disabled{opacity:.45;cursor:default}
</style>
