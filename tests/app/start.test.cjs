// Starting Muni: a second start, and an update from a server of the test's own.
const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs')
const { createServer } = require('node:http')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { after, test } = require('node:test')
const { EXE, sleep, start } = require('./driver.cjs')

const root = mkdtempSync(join(tmpdir(), 'muni-start-'))
const put = (name, data) => {
  writeFileSync(join(root, name), data)
  return join(root, name)
}
after(async () => {
  for (let i = 0; i < 40; i++)
    try {
      return rmSync(root, { recursive: true, force: true })
    } catch {
      await sleep(100)
    }
})

const rust = !process.env.MUNI_ARGS

test('a second start opens its files in the first one', async () => {
  const [one, two, three] = ['하나', '둘', '셋'].map((name) => put(`${name}.md`, `# ${name} 문서`))
  const app = await start({ files: [one] })
  try {
    await app.doc(`document.body.innerText.includes('하나 문서')`)
    const args = [`--user-data-dir=${app.folder}`]
    if (process.env.MUNI_ARGS) args.push(...process.env.MUNI_ARGS.split('|'))
    // A path is meant from where the second start was made; Electron read it from the first's.
    const again = spawnSync(EXE, [...args, two, rust ? '셋.md' : three], {
      cwd: root,
      timeout: 15000
    })
    assert.equal(again.status, 0)
    const bar = await app.bar()
    await bar.until(`['하나', '둘', '셋'].every((name) => document.body.innerText.includes(name))`)
    await app.doc(`document.body.innerText.includes('셋 문서')`)
    assert.ok(existsSync(three))
  } finally {
    await app.stop()
  }
})

// Only the Rust app takes a test's own releases.
test('an update is downloaded, checked and installed on quit', { skip: !rust }, async () => {
  const installer = Buffer.alloc(300_000, 'muni')
  const sha512 = createHash('sha512').update(installer).digest('base64')
  let served = installer
  const asked = []
  const server = createServer((request, response) => {
    asked.push(request.url)
    if (request.url === '/latest/download/latest.yml')
      response.end(`version: 99.1.0\npath: Muni-Setup-99.1.0.exe\nsha512: ${sha512}\n`)
    else if (request.url === '/download/v99.1.0/Muni-Setup-99.1.0.exe')
      response.writeHead(302, { location: '/elsewhere' }).end()
    else response.end(served)
  })
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  const env = { MUNI_RELEASES: `http://127.0.0.1:${server.address().port}` }
  const data = mkdtempSync(join(root, 'data-'))
  writeFileSync(join(data, 'settings.json'), '{"language":"en"}')
  const note = put('글.md', '# 글 문서')
  const until = async (look) => {
    for (let i = 0; i < 300; i++, await sleep(50)) if (look()) return
    assert.fail(`waited for ${look}`)
  }
  const installed = join(data, 'installer.txt')
  try {
    // One that does not match its checksum is never run.
    served = Buffer.from('something else')
    let app = await start({ data, env, files: [note] })
    await until(() => asked.includes('/elsewhere'))
    await until(() => /checksum/.test(app.output()))
    assert.ok(!existsSync(join(data, 'update', 'Muni-Setup-99.1.0.exe')))
    assert.ok(!/error:/.test(app.dialogs()), 'a check of its own fails in silence')
    writeFileSync(join(data, 'answer.txt'), 'Check for Updates…')
    await (await app.bar()).run('marky.showTabMenu(5, 5)')
    await until(() =>
      /info: Downloading Muni 99.1.0[^]*error: Could not check for updates/.test(app.dialogs())
    )
    await app.stop({ keep: true })
    assert.ok(!existsSync(installed))

    // Later: it is installed silently when Muni closes.
    served = installer
    writeFileSync(join(data, 'answer.txt'), '1')
    app = await start({ data, env })
    const bar = await app.bar()
    await until(() => /ask: Muni 99.1.0 is ready to install/.test(app.dialogs()))
    await bar.run(`void setTimeout(() => marky.tabCommand('close'))`)
    await until(() => existsSync(installed))
    assert.equal(readFileSync(installed, 'utf8'), '--updated /S')
    await app.stop({ keep: true })
    rmSync(installed)

    // At once: Muni closes, and the installer starts it again.
    const downloads = asked.filter((url) => url === '/elsewhere').length
    writeFileSync(join(data, 'answer.txt'), '0')
    app = await start({ data, env })
    await until(() => existsSync(installed))
    assert.equal(readFileSync(installed, 'utf8'), '--updated --force-run')
    assert.equal(asked.filter((url) => url === '/elsewhere').length, downloads)
    await app.stop({ keep: true })
  } finally {
    server.close()
  }
})
