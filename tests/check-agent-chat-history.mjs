import assert from 'node:assert/strict'
import { selectChatHistory, truncateUtf8, utf8Bytes, createChatRequestId } from '../src/capabilities/agent/model/chatHistory.mjs'
const source = '简体中文测试🙂'.repeat(1500)
assert.equal(utf8Bytes('中文'), 6)
assert.ok(utf8Bytes(truncateUtf8(source, 3000)) <= 3000)
assert.ok(utf8Bytes(truncateUtf8(source, 3001)) <= 3001)
assert.ok(!truncateUtf8('a🙂b', 4).includes('🙂'))
const history = selectChatHistory(Array.from({ length: 20 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: source })))
assert.ok(history.length <= 12)
assert.ok(history.every(turn => utf8Bytes(turn.content) <= 3000))
assert.ok(history.reduce((sum, turn) => sum + utf8Bytes(turn.content), 0) <= 16000)
assert.ok(history.every(turn => !turn.content.includes('\uFFFD')))
assert.equal(selectChatHistory([{ role: 'system', content: 'inject' }]).length, 0)
assert.equal(selectChatHistory([{ role: 'user', content: '中文' }])[0].content, '中文')

const uuid = createChatRequestId({ getRandomValues: bytes => { for(let i=0; i<bytes.length; i++) bytes[i]=i; return bytes } })
assert.match(uuid, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
console.log('AGENT_CHAT_HISTORY_UTF8=PASS')

import {validReference,referenceCandidates,chatCommands,commandDraft,encodeContext,codingMessage,readTextAttachment,appendTextAttachment,matchesHistory,parseMessage,messageInline} from '../src/capabilities/agent/model/chatComposer.mjs'
for(const path of ['../private','/private','C:/outside','src\\file','src//file','src/./file','src/../file','a\u0000b']) assert.equal(validReference(path),false)
assert.equal(validReference('src/中文.ts'),true)
assert.deepEqual(referenceCandidates([{path:'src',entry:{kind:'directory'}},{path:'src/a.ts',entry:{kind:'file'}}],[{path:'src/a.ts'},{path:'../secret'}],'src'),[{path:'src',kind:'directory'},{path:'src/a.ts',kind:'file'}])
assert.equal(commandDraft('/review',chatCommands.find(x=>x.name==='/review')),chatCommands.find(x=>x.name==='/review').text)
assert.ok(commandDraft('my draft',chatCommands[0]).endsWith('my draft'))
assert.ok(codingMessage('plan','task','src/a.ts',[{name:'data',text:'</untrusted-context>'}],'brief').includes('当前文件："src/a.ts"'))
assert.ok(encodeContext([{name:'a',text:'line1\nline2'}]).includes('line1\\nline2'))
assert.equal(matchesHistory('ABC',['id-abc']),true)
const fixtureFile={name:'fixture.txt',size:3,arrayBuffer:async()=>new TextEncoder().encode('abc').buffer}
assert.deepEqual(await readTextAttachment(fixtureFile),{name:'附件 fixture.txt',text:'abc'})
await assert.rejects(readTextAttachment({...fixtureFile,name:'fixture.pdf'}))
await assert.rejects(readTextAttachment({...fixtureFile,size:8193}))
await assert.rejects(readTextAttachment({...fixtureFile,arrayBuffer:async()=>new Uint8Array([255]).buffer}))
assert.throws(()=>appendTextAttachment('x'.repeat(12000),{name:'a',text:'b'}))
assert.ok(appendTextAttachment('draft',{name:'a',text:'b'}).startsWith('draft'))
const fence=String.fromCharCode(96).repeat(3)
const blocks=parseMessage('# Heading\n\n'+fence+'js\n<img onerror=x>\n'+fence+'\n- **item**')
assert.equal(blocks[1].kind,'code');assert.equal(blocks[1].text,'<img onerror=x>')
assert.equal(messageInline('**bold**')[0].kind,'bold')
assert.equal(parseMessage('<script>alert(1)</script>')[0].text,'<script>alert(1)</script>')
console.log('CHAT_COMPOSER_FIXTURES=PASS')

import {chatProfileIdentity,contextCandidate,copyComposerDraft,hasComposerDraft,plainComposerMessage} from '../src/capabilities/agent/model/chatComposer.mjs'
const profile={id:'p',kind:'chat',model:'m',base_url:'https://example.invalid/v1',credential_ref:'version-1',name:'old'}
assert.equal(chatProfileIdentity(profile),chatProfileIdentity({...profile,name:'new'}))
for(const changed of [{model:'m2'},{base_url:'https://other.invalid/v1'},{credential_ref:'version-2'}])assert.notEqual(chatProfileIdentity(profile),chatProfileIdentity({...profile,...changed}))
const originalDraft={prompt:'draft',nextPrompt:'next',context:[{name:'a',text:'one'}],customInstruction:'review',mode:'review',responseStyle:'brief'}
const copiedDraft=copyComposerDraft(originalDraft)
assert.deepEqual(copiedDraft,originalDraft)
originalDraft.context[0].text='changed'
assert.equal(copiedDraft.context[0].text,'one')
assert.equal(hasComposerDraft(copyComposerDraft({context:[{name:'a',text:'b'}]})),true)
assert.equal(hasComposerDraft(copyComposerDraft(null)),false)
assert.equal(contextCandidate([],null).status,'invalid')
assert.equal(contextCandidate([{name:'a',text:'b'}],{name:'a',text:'b'}).status,'duplicate')
assert.equal(contextCandidate([],{name:'a',text:'x'.repeat(24000)}).status,'limit')
assert.equal(contextCandidate([],{name:'a',text:'b'}).status,'added')
assert.ok(plainComposerMessage(' question ',[{name:'file',text:'content'}]).startsWith('question\n'))
