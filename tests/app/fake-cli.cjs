// Stands in for Claude Code and Codex in agent.test.cjs: writes down how it was called and
// answers by what the question says. Nothing is ever sent to a model.
const { appendFileSync, existsSync, readdirSync, readFileSync } = require('node:fs')
const { join } = require('node:path')

const [name, ...args] = process.argv.slice(2)
const say = (event) => process.stdout.write(`${JSON.stringify(event)}\n`)
const after = (flag) => args[args.indexOf(flag) + 1]
const note = (call) =>
  appendFileSync(process.env.FAKE_LOG, `${JSON.stringify({ name, args, ...call })}\n`)

if (args[0] === 'auth') {
  say({ loggedIn: true, email: 'reader@example.com', subscriptionType: 'max' })
  process.exit()
}
if (args[0] === 'login') {
  process.stderr.write('Logged in using ChatGPT\n')
  process.exit()
}
if (args[0] === 'delete') {
  note({})
  process.exit()
}

const input = readFileSync(0, 'utf8')
const read = (path) => (existsSync(path) ? readFileSync(path, 'utf8') : null)
const below = args.includes('--add-dir') ? after('--add-dir') : null
note({
  input,
  files: readdirSync('.').sort(),
  document: read('document.txt'),
  system: args.includes('--system-prompt-file') ? read(after('--system-prompt-file')) : null,
  folder:
    below &&
    readdirSync(below, { recursive: true })
      .filter((file) => file.endsWith('.txt'))
      .sort()
      .map((file) => [file, read(join(below, file))])
})
const last = input.slice(Math.max(0, input.lastIndexOf('The user now says:')))
const answers = {
  고쳐줘: `고쳤어요.\n\n<muni-edit>\n<old>\n둘째 줄\n</old>\n<new>\n바뀐 줄\n</new>\n</muni-edit>`
}
const answer = Object.entries(answers).find(([asked]) => last.includes(asked))?.[1] ?? '대답 😀'

if (last.includes('기다려')) {
  say({
    type: 'stream_event',
    event: { type: 'content_block_delta', delta: { type: 'text_delta', text: '음' } }
  })
  setInterval(() => {}, 1000)
} else if (name === 'codex') {
  say({ type: 'thread.started', thread_id: '11111111-2222-4333-8444-555555555555' })
  say({ type: 'item.completed', item: { type: 'agent_message', text: answer } })
} else if (last.includes('로그인')) {
  process.stderr.write('Please run /login\n')
  process.exitCode = 1
} else if (args.includes('--resume') && last.includes('잊었지')) {
  say({ type: 'result', is_error: true, result: 'No conversation found with that session' })
  process.exitCode = 1
} else {
  const model = 'fake-model'
  const stream = (event) => say({ type: 'stream_event', event, parent_tool_use_id: null })
  const text = (part) =>
    stream({ type: 'content_block_delta', delta: { type: 'text_delta', text: part } })
  process.stdout.write('not JSON\n')
  say({
    type: 'rate_limit_event',
    rate_limit_info: { unifiedWindows: { five_hour: { utilization: 0.25, resetsAt: 2000000000 } } }
  })
  stream({ type: 'content_block_start', content_block: { type: 'text' } })
  text('찾아볼게요.')
  const content = [{ type: 'tool_use', name: 'Grep', input: { pattern: '예산' } }]
  say({ type: 'assistant', message: { model, content } })
  stream({ type: 'content_block_start', content_block: { type: 'text' } })
  for (const part of answer) text(part)
  stream({ type: 'message_delta', usage: { input_tokens: 10, output_tokens: 5 } })
  say({ type: 'result', result: answer, modelUsage: { [model]: { contextWindow: 1000 } } })
}
