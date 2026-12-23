// Temporary, for the 0.2 QA round: goes through the app's window as a person would, over the invented
// meetings of seed.py. Works on any Playwright page that shows the app: tour(page, shot, log).
module.exports.tour = async function tour(p, shot, url = '') {
  const results = []
  const T = 4000
  p.setDefaultTimeout(T)
  const go = async (hash) => { await p.evaluate((h) => { location.hash = h }, hash); await p.waitForTimeout(500) }
  const eq = (got, want, what) => { if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`${what}: got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`) }
  const ok = (v, what) => { if (!v) throw new Error(what) }
  const t = async (name, run) => {
    try { await run(); results.push([true, name]); console.log('ok    ' + name) }
    catch (e) {
      results.push([false, name]); console.log('FAIL  ' + name + ': ' + e.message.split('\n').slice(0, 6).join(' | '))
      await shot('fail-' + name.replace(/\W+/g, '-').slice(0, 50)).catch(() => {})
    }
    await p.keyboard.press('Escape').catch(() => {})
  }
  const row = (task) => p.locator('li').filter({ hasText: task }).filter({ has: p.getByRole('combobox') }).first()
  const options = async () => (await p.getByRole('listbox', { name: 'People' }).getByRole('option').allInnerTexts()).map((s) => s.replace(/\s+/g, ' ').trim())
  const names = async (label) => (await p.getByLabel(label, { exact: true }).locator('option').allInnerTexts())

  await t('front page shows the latest meeting', async () => { await go('#/'); await p.getByText('Latest meeting').waitFor(); await shot('home') })

  await t('"me" is shown as the own name, also in a meeting without one', async () => {
    await go('#/action-items')
    eq(await row('Check the contrast').getByRole('combobox').inputValue(), 'Signe Testesen', 'owner')
    eq(await row('Write the notes').getByRole('combobox').inputValue(), 'Signe Testesen', 'owner')
  })
  await t('owner list holds only the people of the meeting', async () => {
    const field = row('Send the new logo').getByRole('combobox')
    await field.click()
    eq(await options(), ['Signe Testesen', 'Ola Hansen'], 'list')
    await p.getByText('Type to find others').waitFor()
    await shot('owner-list')
    await field.press('Escape')
  })
  await t('typing finds someone from another meeting, with the meeting', async () => {
    const field = row('Send the new logo').getByRole('combobox')
    await field.click(); await field.fill('kari')
    const got = await options()
    ok(got.length === 1 && /^Kari Nordmann Bakery opening plan, /.test(got[0]), 'list: ' + JSON.stringify(got))
    await shot('owner-from-another-meeting')
    await p.getByRole('listbox', { name: 'People' }).getByRole('option', { name: /Kari/ }).click()
    await p.waitForTimeout(800)
    eq(await field.inputValue(), 'Kari Nordmann', 'owner after the pick')
  })
  await t('that person is now in the list of this meeting', async () => {
    const field = row('Check the contrast').getByRole('combobox')
    await field.click()
    eq(await options(), ['Signe Testesen', 'Kari Nordmann', 'Ola Hansen'], 'list')
    await field.press('Escape')
  })
  await t('no unnamed voice is offered as an owner', async () => {
    const field = row('Pay the deposit').getByRole('combobox')
    await field.click()
    eq((await options()).filter((o) => /Speaker \d/.test(o)), [], 'unnamed in the open list')
    await field.fill('speaker')
    await p.waitForTimeout(200)
    eq(await p.getByRole('listbox', { name: 'People' }).count(), 0, 'lists for "speaker"')
    await field.press('Escape')
  })
  await t('owner filter: unnamed speakers are one choice', async () => {
    const all = await names('Owner')
    eq(all.filter((n) => /Speaker \d/.test(n)), [], 'unnamed in the filter')
    ok(all.includes('Unnamed speakers') && all.includes('No owner'), JSON.stringify(all))
    await p.getByLabel('Owner', { exact: true }).selectOption({ label: 'Unnamed speakers' })
    await p.getByText('Print the menus').waitFor()
    eq(await p.getByRole('checkbox').count(), 3, 'items of unnamed speakers')
  })
  await t('meeting filter works together with the owner filter', async () => {
    const m = p.getByLabel('Meeting', { exact: true })
    eq((await names('Meeting')).length, 3, 'meetings offered for unnamed speakers')
    await m.selectOption({ index: 1 })
    eq(await p.getByRole('checkbox').count(), 1, 'items in Bakery for unnamed speakers')
    await p.getByLabel('Owner', { exact: true }).selectOption('*')
    eq(await p.getByRole('checkbox').count(), 4, 'items in Bakery')
    await shot('meeting-filter')
    await p.getByRole('checkbox').first().click()
    await p.waitForTimeout(700)
    await p.getByRole('button', { name: 'Done', exact: true }).click()
    eq(await p.getByRole('checkbox').count(), 1, 'done items in Bakery')
    await p.getByRole('checkbox').first().click()
    await p.waitForTimeout(700)
    await p.getByRole('button', { name: 'Open', exact: true }).click()
    await m.selectOption('*')
    eq(await p.getByRole('checkbox').count(), 18, 'open items')
  })

  await t('no Code tab', async () => {
    await go('#/meetings/1'); await p.getByRole('tab', { name: /Summary/ }).waitFor()
    eq(await p.getByRole('tab', { name: /Code/ }).count(), 0, 'Code tabs')
  })
  await t('no link to all action items on a meeting', async () => {
    await p.getByRole('tab', { name: /Action items/ }).click()
    await p.waitForTimeout(300)
    eq(await p.getByRole('main').getByText('All action items').count(), 0, 'links')
    await shot('meeting-actions')
  })

  await t('side menu width: drag, then reset with Enter', async () => {
    const h = p.getByRole('separator', { name: 'Resize meeting list' })
    const before = Number(await h.getAttribute('aria-valuenow'))
    const box = await h.boundingBox()
    await p.mouse.move(box.x + box.width / 2, box.y + 300); await p.mouse.down()
    await p.mouse.move(box.x + 40, box.y + 300, { steps: 4 }); await p.mouse.move(box.x + 84, box.y + 300, { steps: 4 }); await p.mouse.up()
    await p.waitForTimeout(300)
    const after = Number(await h.getAttribute('aria-valuenow'))
    ok(after > before + 60, `width ${before} to ${after}`)
    await h.focus(); await h.press('Enter')
    eq(Number(await h.getAttribute('aria-valuenow')), before, 'width after Enter')
  })
  await t('line over the tags: drag up, fold away, bring back', async () => {
    const h = p.getByRole('separator', { name: 'Resize tags' })
    const drag = async (dy) => {
      const box = await h.boundingBox()
      const x = box.x + box.width / 3, y = box.y + box.height / 2
      await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x, y + dy / 2, { steps: 4 }); await p.mouse.move(x, y + dy, { steps: 4 }); await p.mouse.up()
      await p.waitForTimeout(300)
    }
    const value = async () => Number(await h.getAttribute('aria-valuenow'))
    const first = await value()
    await drag(70)
    const smaller = await value()
    ok(smaller < first - 40, `tags ${first} to ${smaller}`)
    await shot('tags-dragged')
    await drag(400)
    eq(await p.getByRole('button', { name: 'Tags', exact: true }).getAttribute('aria-expanded'), 'false', 'tags open')
    await drag(-120)
    eq(await p.getByRole('button', { name: 'Tags', exact: true }).getAttribute('aria-expanded'), 'true', 'tags open')
    await h.focus(); await h.press('Enter')
    await p.waitForTimeout(300)
    ok(Math.abs((await value()) - first) <= 2, `tags back at ${await value()}, were ${first}`)
  })
  await t('a tag filters the list and shows as pressed', async () => {
    await p.getByRole('button', { name: /^Design \d/ }).click()
    await p.waitForTimeout(500)
    eq(await p.getByRole('button', { name: /^Design \d/ }).getAttribute('aria-pressed'), 'true', 'pressed')
    await p.getByRole('button', { name: /^Design \d/ }).click()
  })
  await t('archive list from the heading menu', async () => {
    await p.getByRole('button', { name: /Meetings shown/ }).click()
    await shot('list-menu')
    await p.getByRole('menuitemradio', { name: 'Archived' }).or(p.getByRole('menuitemcheckbox', { name: 'Archived' })).or(p.getByRole('menuitem', { name: 'Archived' })).first().click()
    await p.waitForTimeout(500)
    await p.getByRole('button', { name: /Meetings shown/ }).click()
    await p.getByRole('menuitemradio', { name: /Recent/ }).or(p.getByRole('menuitemcheckbox', { name: /Recent/ })).or(p.getByRole('menuitem', { name: /Recent/ })).first().click()
  })
  await t('backup reminder goes away with the x', async () => {
    await p.getByText('Back up your meetings').waitFor()
    await p.getByRole('button', { name: /until tomorrow|Remind|Hide/i }).last().click()
    await p.waitForTimeout(300)
    eq(await p.getByText('Back up your meetings').count(), 0, 'reminders')
  })
  await t('search finds a transcript line and opens it', async () => {
    await p.getByPlaceholder('Search all meetings').fill('Voss')
    await p.waitForTimeout(1200); await shot('search')
    ok(await p.getByRole('region', { name: 'Search' }).getByText('Bakery opening plan').count() > 0, 'no hit')
    await p.getByPlaceholder('Search all meetings').fill('')
  })
  await t('Code can be turned on in Settings, and off again', async () => {
    await go('#/settings/code'); await p.waitForTimeout(500); await shot('settings-code')
    const box = p.getByRole('checkbox', { name: /Code tab/i }).or(p.getByRole('switch', { name: /Code tab/i })).first()
    eq(await box.isChecked(), false, 'code tab on')
    await box.click(); await p.waitForTimeout(500); eq(await box.isChecked(), true, 'code tab on')
    await box.click(); await p.waitForTimeout(500); eq(await box.isChecked(), false, 'code tab on')
  })
  return results
}
