#!/usr/bin/env node
// ---------------------------------------------------------------------------
// check-vault-logic.mjs — @browser-os/capability-vault 包内 domain logic 行为门禁
//
// 验证 Vault 领域行为和包内安全 Markdown 渲染器。
// 这是 PACKAGE_VALIDATION 的一部分（不依赖整个 App 即可验证 Domain）。
// ---------------------------------------------------------------------------
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { resolveNote, noteLinks, searchNotes } from "../src/internal/vault.mjs";
import { renderVaultMarkdown } from "../src/internal/markdown.mjs";

registerHooks({
  resolve(specifier, context, next) {
    try {
      return next(specifier, context);
    } catch (e) {
      for (const ext of [".ts", ".mjs", ".js"]) {
        try {
          return next(specifier + ext, context);
        } catch {}
      }
      throw e;
    }
  },
});
globalThis.window = { setTimeout };

const paths = ["Home.md", "notes/One.md", "a/Duplicate.md", "b/Duplicate.md"];

// 1) 当前笔记作为锚点，相对链接可解析
assert.deepStrictEqual(resolveNote("One", "notes/Home.md", paths), ["notes/One.md"]);
// 2) 以 "/" 开头的路径视为 vault 外（文件系统绝对路径），按设计返回 [] 不解析
assert.deepStrictEqual(resolveNote("/notes/One.md", "notes/Home.md", paths), []);
// 3) 重复文件名歧义 → 列出全部候选
assert.deepStrictEqual(resolveNote("Duplicate", "notes/Home.md", paths).sort(), [
  "a/Duplicate.md",
  "b/Duplicate.md",
]);
// 4) 非 md 链接被忽略
assert.deepStrictEqual(resolveNote("mailto:x@y.z", "notes/Home.md", paths), []);
// 5) 含 # 锚点的链接解析到文件
assert.deepStrictEqual(resolveNote("One#section", "notes/Home.md", paths), ["notes/One.md"]);

const text = "# Title\nSee [[One]] and [[Missing Note]].\nAlso [ext](https://e.x/z).";
// 6) wikilink + markdown link 都被提取
assert.deepStrictEqual(noteLinks(text).sort(), ["Missing Note", "One", "https://e.x/z"]);
// 7) 限定规模（防构造型放大）
assert.ok(noteLinks("# ".repeat(300)).length <= 256);
// 8) 代码块与行内代码不产生图谱边
assert.deepStrictEqual(noteLinks("```\n[[Hidden]]\n```\n`[[Inline]]`\n[[Visible]]"), ["Visible"]);

const notes = [
  { path: "a.md", text: "alpha beta" },
  { path: "b.md", text: "gamma" },
  { path: "c.md", text: "alpha again" },
];
// 9) 空查询返回全部
assert.strictEqual(searchNotes(notes, "").length, 3);
// 10) 正文命中
assert.deepStrictEqual(
  searchNotes(notes, "alpha").map((r) => r.path).sort(),
  ["a.md", "c.md"],
);
// 11) 路径命中
assert.deepStrictEqual(searchNotes(notes, "b.md").map((r) => r.path), ["b.md"]);

// 12) 常用 Markdown 与 wiki link 保持可读
const rendered = renderVaultMarkdown("# Title\n- one\n- two\n[[notes/One|Open]]\n[Web](https://example.com)");
assert.ok(rendered.includes("<h1>Title</h1>"));
assert.ok(rendered.includes("<ul><li>one</li><li>two</li></ul>"));
assert.ok(rendered.includes('<a href="notes/One">Open</a>'));
assert.ok(rendered.includes('rel="noopener noreferrer"'));
// 13) 原始 HTML 与危险 wiki scheme 不会形成可执行标签或链接
const hostile = renderVaultMarkdown('<img src=x onerror=alert(1)> [[javascript:alert(2)|bad]]');
assert.ok(hostile.includes("&lt;img"));
assert.ok(!hostile.includes("<img"));
assert.ok(!hostile.includes('href="javascript:'));

console.log("VAULT_LOGIC=PASS (13/13 domain and rendering assertions)");

const {buildVaultProjection,selectGraphSlice}=await import('../src/internal/vault.mjs');
const fixture=buildVaultProjection([
  {path:'Home.md',text:'[[notes/Plan|Plan]] [[Missing]] [[Duplicate]]\n~~~\n[[Hidden]]\n~~~\n[site](https://example.com)'},
  {path:'notes/Plan.md',text:'[Home](../Home.md)'},
  {path:'a/Duplicate.md',text:''},{path:'b/Duplicate.md',text:''},{path:'Orphan.md',text:''}
]);
assert.equal(fixture.edges.length,2);
assert.equal(fixture.incoming.get('Home.md')[0].from,'notes/Plan.md');
assert.deepEqual(fixture.unresolved.get('Home.md').map(x=>x.reason),['missing','ambiguous']);
assert.equal(fixture.hasLinks,true);
assert.deepEqual(resolveNote('../../Home','notes/Plan.md',['Home.md']),[]);
const local=selectGraphSlice(['Home.md','notes/Plan.md','Orphan.md'],fixture,{center:'Home.md',depth:1});
assert.equal(local.nodes.length,2);assert.equal(local.edges.length,2);
assert.equal(selectGraphSlice(['Home.md','notes/Plan.md','Orphan.md'],fixture,{scope:'all',cap:2}).truncated,true);
assert.equal(selectGraphSlice(['Home.md','notes/Plan.md','Orphan.md'],fixture,{scope:'all',includeIsolated:false}).nodes.length,2);

const {noteMetadata,planNoteRename}=await import('../src/internal/vault.mjs');
const meta=noteMetadata('---\ntags: [ai, study]\naliases:\n  - Agent\n---\n# Heading\n#topic ![[picture.png]]\n<!-- [[hidden]] -->');
assert.deepEqual(meta.tags,['ai','study','topic']);assert.deepEqual(meta.aliases,['Agent']);assert.equal(meta.attachments[0].target,'picture.png');
assert.deepEqual(noteLinks('<!-- [[hidden]] -->\n[[visible]]'),['visible']);
assert.equal(buildVaultProjection([{path:'A.md',text:'[[missing]] ![[picture.png]]'}]).hasLinks,false);
const rename=planNoteRename([{path:'A.md',text:'[[B#Title|alias]]\n[read](B.md)\n<!-- [[B]] -->'},{path:'B.md',text:'# Title'}],'B.md','C.md');
assert.equal(rename.changes.length,1);assert.equal(rename.changes[0].count,2);assert.ok(rename.changes[0].after.includes('[[./C.md#Title|alias]]'));assert.ok(rename.changes[0].after.includes('<!-- [[B]] -->'));
assert.throws(()=>planNoteRename([{path:'A.md',text:''}],'A.md','../B.md'));

const {parseVaultCanvas,resolveVaultResource}=await import('../src/internal/resources.mjs');
assert.deepEqual(resolveVaultResource('../image.png','notes/A.md',['image.png']),['image.png']);
assert.deepEqual(resolveVaultResource('../../image.png','notes/A.md',['image.png']),[]);
const canvas=parseVaultCanvas(JSON.stringify({nodes:[{id:'a',type:'text',x:0,y:0,width:100,height:100,text:'<script>not HTML</script>'},{id:'b',type:'file',x:200,y:0,width:100,height:100,file:'A.md'}],edges:[{id:'e',fromNode:'a',toNode:'b'},{id:'bad',fromNode:'a',toNode:'missing'}]}));
assert.equal(canvas.nodes.length,2);assert.equal(canvas.edges.length,1);assert.equal(canvas.truncated,true);
assert.ok(renderVaultMarkdown('[relative](../Home.md)').includes('href="../Home.md"'));
assert.ok(renderVaultMarkdown('![[picture.png]]').includes('data-vault-resource="true"'));
assert.ok(!renderVaultMarkdown('![[picture.png]]').includes('<img'));
assert.ok(!renderVaultMarkdown('[[javascript:alert(1)|bad]]').includes('href='));
assert.ok(!renderVaultMarkdown('~~~\n[[Hidden]]\n~~~').includes('<a '));
