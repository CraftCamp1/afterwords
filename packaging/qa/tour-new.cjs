// Temporary: the version after 0.2.0, feature by feature, as a person would click. Needs seed.py's
// meetings, the stand-in service as engine, and a processed recording `rec` with a kept sound file.
// long: a sound file of a few minutes. Works on any Playwright page that shows the app.
module.exports.tourNew = async function (p, shot, api, { rec, long, only }) {
  const results = []; p.setDefaultTimeout(6000)
  const sleep = (ms) => p.waitForTimeout(ms)
  const go = async (hash) => { await p.evaluate((h) => { location.hash = h }, hash); await sleep(700) }
  const ok = (v, what) => { if (!v) throw new Error(what) }
  const eq = (g, w, what) => ok(JSON.stringify(g) === JSON.stringify(w), `${what}: got ${JSON.stringify(g)}, wanted ${JSON.stringify(w)}`)
  const until = async (what, s, f) => { const end = Date.now() + s * 1000; let last; while (Date.now() < end) { try { const v = await f(); if (v) return v; last = v } catch (e) { last = e.message } await sleep(400) } throw new Error(`waited ${s} s for ${what} (${last})`) }
  const t = async (name, run) => {
    if (only && !only.test(name)) return
    try { const v = await run(); results.push([true, name]); console.log(`ok    ${name}${v ? ': ' + v : ''}`) }
    catch (e) { results.push([false, name]); console.log('FAIL  ' + name + ': ' + String(e.message).split('\n').slice(0, 6).join(' | ')); await shot('fail-' + name.replace(/\W+/g, '-').slice(0, 50)).catch(() => {}) }
    await p.keyboard.press('Escape').catch(() => {})
  }
  const idle = () => until('work to end', 400, async () => (await api('GET', '/events/state')).jobs.length === 0)

  await t('Reset filters shows only while filtered, and resets all three', async () => {
    await go('#/'); await go('#/action-items')
    const reset = p.getByRole('button', { name: 'Reset filters' }), owner = p.getByLabel('Owner', { exact: true }), meeting = p.getByLabel('Meeting', { exact: true })
    eq(await reset.count(), 0, 'reset button at first'); const all = await p.getByRole('checkbox').count()
    await p.getByRole('button', { name: 'Done', exact: true }).click(); await reset.waitFor()
    await p.getByRole('button', { name: 'Open', exact: true }).click(); eq(await reset.count(), 0, 'reset button with Open again')
    await owner.selectOption({ index: 2 }); await meeting.selectOption({ index: 1 }); await shot('filters'); await reset.click(); await sleep(300)
    eq([await owner.inputValue(), await meeting.inputValue(), await reset.count(), await p.getByRole('checkbox').count()], ['*', '*', 0, all], 'after the reset')
  })
  await t('Select starts from the menu of a row, with that item picked', async () => {
    eq(await p.getByRole('button', { name: 'Select several' }).count(), 0, 'Select several')
    const row = p.locator('li').filter({ hasText: 'Print the menus' }).first(); await row.hover()
    await row.getByRole('button', { name: /action|more|menu/i }).last().click(); await shot('row-menu')
    await p.getByRole('menuitem', { name: 'Select', exact: true }).click(); await sleep(300)
    eq(await p.getByRole('checkbox', { name: /^Select: /, checked: true }).count(), 1, 'picked'); await shot('selecting')
    await p.getByRole('button', { name: /Cancel|Done/ }).last().click()
  })
  await t('the transcript panel slides out, then is gone; quick clicks leave it open', async () => {
    await go('#/meetings/1'); const b = p.getByRole('button', { name: 'Transcript', exact: true })
    const there = () => p.locator('aside[aria-label=Transcript]:not([inert])').count(); if (!(await there())) { await b.click(); await sleep(500) }
    eq(await there(), 1, 'open')
    const seen = await b.evaluate(async (el) => { el.click(); const out = []; const t0 = performance.now(); while (performance.now() - t0 < 600) { await new Promise(requestAnimationFrame); const h = [...document.querySelectorAll('h2,h3')].find((x) => x.textContent === 'Transcript'); out.push(h ? Math.round(h.getBoundingClientRect().left) : null) } return out })
    const gone = seen.indexOf(null); ok(gone > 1, 'gone at once or never: ' + seen.slice(0, 8)); ok(new Set(seen.slice(0, gone)).size > 2, 'it did not move')
    const c = () => b.evaluate((el) => el.click()); await c(); await sleep(50); await c(); await sleep(50); await c(); await sleep(700); eq(await there(), 1, 'after three quick clicks')
    return `${gone} frames`
  })
  const panel = async () => { if (!(await p.locator('aside[aria-label=Transcript]:not([inert])').count())) { await p.getByRole('button', { name: 'Transcript', exact: true }).click(); await sleep(600) } }
  const names = async (id) => Object.fromEntries((await api('GET', `/meetings/${id}/transcript`)).speakers.map((s) => [s.label, s.display_name]))
  await t('renaming under Participants: Enter, leaving the field, Esc, and emptied', async () => {
    await go('#/meetings/3'); await p.getByRole('button', { name: /need(s)? (a )?name/ }).first().click()
    const pop = p.getByRole('dialog').last(); const f = (l) => pop.getByRole('textbox', { name: `Name of ${l}` })
    await f('Speaker 1').fill('Nils Testmann'); await f('Speaker 1').press('Enter'); await sleep(700)
    await f('Speaker 2').fill('Eva Prøve'); await f('Speaker 3').click(); await sleep(700); await shot('participants')
    await f('Speaker 3').fill('Not kept'); await f('Speaker 3').press('Escape'); await sleep(400)
    let n = await names(3); eq([n['Speaker 1'], n['Speaker 2'], n['Speaker 3']], ['Nils Testmann', 'Eva Prøve', null], 'names')
    ok(await pop.isVisible(), 'the list closed'); await f('Speaker 1').fill(''); await f('Speaker 1').press('Enter'); await sleep(700)
    eq((await names(3))['Speaker 1'], null, 'emptied'); eq(await f('Speaker 1').inputValue(), 'Speaker 1', 'field')
  })
  await t('a rename typed just before clicking outside is kept', async () => {
    await go('#/meetings/4'); const b = p.getByRole('button', { name: /Participants|Åse|need|2 /i }).first()
    await p.locator('main').getByText('Participants', { exact: true }).first().locator('xpath=following::button[1]').click()
    const f = p.getByRole('dialog').last().getByRole('textbox', { name: 'Name of Speaker 1' }); await f.fill('Åse Endret'); await p.mouse.click(700, 600); await sleep(900)
    eq((await names(4))['Speaker 1'], 'Åse Endret', 'name')
  })
  await t('redoing the summary gives the recording a title and a cost', async () => {
    await api('POST', `/meetings/${rec}/summaries`, {}); await sleep(800); await idle()
    const m = await api('GET', `/meetings/${rec}`); await go(`#/meetings/${rec}`); await sleep(800); await shot('titled')
    eq(m.meeting.title, 'Bakery opening in Bergen', 'title')
    await p.getByRole('button', { name: /cost of this summary/ }).click(); await sleep(300); await shot('cost')
    const text = await p.getByRole('dialog', { name: 'Cost' }).innerText(); ok(/Tokens written\s+(1,900|950)/.test(text), text)
    await p.getByRole('button', { name: 'See all usage' }).click(); await sleep(800); ok(/usage/.test(p.url()), p.url())
    await p.getByText('By model').waitFor(); await shot('usage'); await p.getByLabel('Period').selectOption({ index: 1 }); await p.getByText('Nothing was used in this period.').waitFor()
    return text.replace(/\s+/g, ' ').slice(0, 160)
  })
  await t('This is me trades the lines, and back', async () => {
    await go(`#/meetings/${rec}`); await panel(); const b = p.getByRole('button', { name: /^Speaker \d is me$/ }).first()
    const mine = async () => { const s = (await api('GET', `/meetings/${rec}/transcript`)).segments; return s.filter((x) => (x.speaker ?? x.speaker_label) === 'me').map((x) => x.start_ms) }
    const before = await mine(); await b.click(); await until('the trade', 10, async () => JSON.stringify(await mine()) !== JSON.stringify(before)); await shot('this-is-me')
    await sleep(500); await p.getByRole('button', { name: /^Speaker \d is me$/ }).first().click(); await until('the trade back', 10, async () => JSON.stringify(await mine()) === JSON.stringify(before))
  })
  await t('labelling again with 0 people in the room leaves the microphone as only me', async () => {
    const again = async (n) => {
      await go(`#/meetings/${rec}`); await panel(); await p.getByRole('button', { name: 'Label speakers again' }).click(); const d = p.getByRole('dialog').last()
      await d.getByLabel('People in the room besides you').fill(n); await shot('label-again-' + n); await d.getByRole('checkbox').click(); await d.getByRole('button', { name: 'Label again' }).click()
      await sleep(1000); await idle(); return [...new Set((await api('GET', `/meetings/${rec}/transcript`)).segments.filter((s) => s.track === 'mic').map((s) => s.speaker ?? s.speaker_label))].length
    }
    eq(await again('0'), 1, 'voices on the microphone with 0'); eq(await again('1'), 2, 'voices on the microphone with 1')
  })
  await t('the model is picked from what the service offers', async () => {
    await go('#/settings/engines'); const f = p.getByLabel('Model', { exact: true }).first(); await f.click(); await sleep(700); await shot('models')
    await p.getByRole('option', { name: /invented-large/ }).click(); await until('the model to be saved', 8, async () => (await api('GET', '/engines')).find((e) => e.name === 'openai').model === 'invented-large')
  })
  await t('more tagged meetings than fit: the lists scroll, the window never does', async () => {
    const tag = (await api('GET', '/tags'))[0].id, plus = (i) => new Date(Date.now() - i * 864e5).toISOString()
    const old = (await api('GET', '/meetings')).at(-1).id; await api('PUT', `/meetings/${old}/tags/${tag}`).catch(() => {})
    const long = () => p.evaluate(() => { const e = [...document.querySelectorAll('#sidebar *')].filter((e) => /auto|scroll/.test(getComputedStyle(e).overflowY)).sort((a, b) => b.scrollHeight - a.scrollHeight)[0]; const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, list: Math.round(e.scrollTop), more: e.scrollHeight - e.clientHeight } })
    const at = async () => ({ ...await p.evaluate(() => { const d = document.documentElement; return { top: Math.max(d.scrollTop, document.body.scrollTop, document.getElementById('root').scrollTop), extra: d.scrollHeight - innerHeight, bar: innerWidth - d.clientWidth } }), ...await long() })
    for (const hash of ['#/', '#/action-items', '#/settings', '#/meetings/1']) {
      await go(hash); const b = await long(); await p.mouse.move(b.x, b.y); for (let i = 0; i < 40; i++) await p.mouse.wheel(0, 400); await sleep(500)
      const v = await at(); if (hash === '#/') await shot('list-end'); ok(v.more > 0, 'the list fits, so this proves nothing: ' + JSON.stringify(v)); ok(v.list >= v.more - 2, 'the list is not at its end ' + JSON.stringify(v)); eq([v.top, v.extra, v.bar], [0, 0, 0], hash)
      for (let i = 0; i < 40; i++) await p.mouse.wheel(0, -400); await sleep(200)
    }
    return JSON.stringify(await at())
  })
  await t('a changed meeting date moves its decisions and standup updates', async () => {
    const list = await api('GET', '/meetings'), pick = list.filter((m) => m.title === 'Weekly sync' && m.id >= 5).slice(0, 2).map((m) => m.id)
    const s = await api('POST', '/series', { name: 'Shop standup', kind: 'standup' }); const [a, b] = pick
    for (const id of pick) await api('PUT', `/meetings/${id}/series`, { series_id: s.id })
    await api('POST', `/meetings/${a}/decisions`, { kind: 'agreed', text: 'Buy the oven in Voss' }); const [d] = await api('GET', `/series/${s.id}/decisions`)
    await api('POST', `/meetings/${b}/decisions`, { kind: 'dropped', text: 'Not from Voss after all', decision_id: d.id })
    await api('PUT', `/meetings/${a}/standup`, { updates: [{ person: 'Eva Prøve', part: 'done', text: 'Painted the counter' }] })
    const set = async (id, day) => { await api('PATCH', `/meetings/${id}`, { started_at: `${day}T10:00:00+01:00` }) }
    const look = async () => { const v = (await api('GET', `/series/${s.id}/decisions`))[0], l = (await api('GET', '/standups')).find((x) => x.series_id === s.id); return [v.versions.map((x) => `${x.kind} ${x.decided_on}`).join(', '), l.entries[0].said_on] }
    await set(a, '2026-11-02'); await set(b, '2026-11-09'); eq(await look(), ['dropped 2026-11-09, agreed 2026-11-02', '2026-11-02'], 'in order')
    await set(a, '2026-11-16'); eq(await look(), ['agreed 2026-11-16, dropped 2026-11-09', '2026-11-16'], 'after the change')
    await go('#/decisions'); await sleep(800); await shot('decision-log')
  })
  await t('the Ask panel slides out, then is gone', async () => {
    await go('#/meetings/1'); const tr = p.getByRole('button', { name: 'Transcript', exact: true }); if (await p.locator('aside[aria-label=Transcript]:not([inert])').count()) { await tr.click(); await sleep(500) } const x = p.getByRole('button', { name: 'Ask', exact: true }).first(); await x.click(); const head = p.locator('aside h2', { hasText: /^Ask$/ }); await head.waitFor(); await sleep(600); await shot('ask')
    const seen = await x.evaluate(async (el) => { el.click(); const out = []; const t0 = performance.now(); while (performance.now() - t0 < 700) { await new Promise(requestAnimationFrame); const h = [...document.querySelectorAll('h2')].find((h) => h.textContent.trim() === 'Ask'); out.push(h ? Math.round(h.getBoundingClientRect().left) : null) } return out })
    const gone = seen.indexOf(null); ok(gone > 1, 'gone at once or never: ' + seen.slice(0, 8)); ok(new Set(seen.slice(0, gone)).size > 2, 'it did not move'); return `${gone} frames`
  })
  await t('a summary Ollama cut off is an error, and the old summary stays', async () => {
    const before = (await api('GET', `/meetings/${rec}`)).summary.body_markdown, seen = []
    const srv = require('node:http').createServer((q, r) => { let b = ''; q.on('data', (x) => { b += x }).on('end', () => { seen.push(q.url); r.setHeader('Content-Type', 'application/json'); r.end(JSON.stringify(q.url === '/api/tags' ? { models: [{ name: 'invented:latest', model: 'invented:latest', size: 1e9, details: {} }] } : { model: 'invented', done: true, done_reason: 'length', prompt_eval_count: 900, eval_count: 2048, message: { role: 'assistant', content: '## Summary\nThis stops in the mid' } })) }) })
    await new Promise((y, n) => srv.once('error', n).listen(11434, '127.0.0.1', y))
    try {
      await api('PATCH', '/engines/ollama', { model: 'invented' }); await api('POST', `/meetings/${rec}/summaries`, { engine: 'ollama' }); await sleep(1000); await until('the job to end', 90, async () => !(await api('GET', '/events/state')).jobs.some((j) => ['queued', 'running'].includes(j.status ?? 'running')))
      const m = await api('GET', `/meetings/${rec}`); await go(`#/meetings/${rec}`); await sleep(1000); await shot('ollama-cut'); const text = await p.getByRole('main').innerText()
      ok(seen.includes('/api/chat'), 'Ollama was not asked'); ok(!/stops in the mid/.test(m.summary.body_markdown), 'the cut answer was saved'); eq(m.summary.body_markdown, before, 'summary'); ok(/cut off/i.test(text + JSON.stringify(m)), 'nothing says so'); ok(!/AnswerCutOff|EngineError/.test(text), 'a code word is shown');
      const lines = () => p.locator('main').getByRole('heading', { name: 'Summary', exact: true }).last().evaluate((h) => [h.getBoundingClientRect().height / parseFloat(getComputedStyle(h).lineHeight), !!document.querySelector('main')]); const tall = (await lines())[0]; ok(tall < 1.5, `the heading takes ${tall.toFixed(1)} lines`); return text.match(/[^\n]*cut off[^\n]*/i)?.[0] ?? 'only in the API: ' + JSON.stringify(m).match(/.{80}cut off.{40}/i)?.[0]
    } finally { srv.close() }
  })
  let stopped
  await t('Stop transcribing keeps the recording, Transcribe now starts again', async () => {
    const m = await api('POST', '/meetings/import', { path: long, label_speakers: false }); stopped = m.id; await go(`#/meetings/${m.id}`)
    const seen = new Set(); const b = p.getByRole('button', { name: 'Stop transcribing' }); await b.waitFor({ timeout: 20000 })
    for (let i = 0; i < 20; i++) { const s = (await p.locator('main').innerText()).match(/Getting ready[^\n]*|Transcribing[^\n]*|About[^\n]*left[^\n]*/g); s?.forEach((x) => seen.add(x)); await sleep(500) }
    await shot('transcribing'); console.log('    ' + [...seen].slice(0, 6).join(' ; ')); const t0 = Date.now(); await b.click(); const d = p.getByRole('dialog'); if (await d.count()) { await shot('stop-dialog'); await d.last().getByRole('button', { name: /Stop/ }).click() }
    await p.getByRole('button', { name: 'Transcribe now' }).waitFor({ timeout: 40000 }); const took = Date.now() - t0; await shot('stopped')
    const text = await p.locator('main').innerText(); ok(!/No speech was found/.test(text), 'says no speech was found'); ok((await api('GET', `/meetings/${m.id}`)).meeting.has_audio, 'the audio is gone')
    await p.getByRole('button', { name: 'Transcribe now' }).click(); await until('it to run', 60, async () => ['queued', 'processing'].includes((await api('GET', `/meetings/${m.id}`)).meeting.status))
    await until('it to finish', 420, async () => (await api('GET', `/meetings/${m.id}`)).meeting.status === 'done')
    const n = (await api('GET', `/meetings/${m.id}/transcript`)).segments.length; await sleep(1000); await shot('transcribed'); ok(n > 5, n + ' lines'); return `stopped after ${took} ms, ${n} lines`
  })
  return results
}
