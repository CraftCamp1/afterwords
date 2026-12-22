// The guide on the download page: writes ../site/guide.html from ../GUIDE.md, inside the head, header and
// footer of ../site/index.html. Run it after changing one of the two: npm run site:guide
// With --check it writes nothing, and fails when guide.html is out of date.
import { readFile, writeFile } from 'node:fs/promises'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

const repo = new URL('../../', import.meta.url)
const read = async (path) => (await readFile(new URL(path, repo), 'utf8')).replaceAll('\r\n', '\n')
const DESCRIPTION = 'How to record a meeting with AfterWords, read and share the summary, and follow decisions and action items.'

const text = (node) => node.value ?? (node.children ?? []).map(text).join('')
const slug = (title) => title.toLowerCase().replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-')

/** A picture on its own line becomes a figure in the reader's own theme. */
function picture({ properties: { src, alt } }) {
  const name = /^docs\/images\/([\w-]+)\.png$/.exec(src)?.[1]
  if (!name) throw new Error(`GUIDE.md: no picture for the site from ${src}`)
  const file = (theme) => `images/guide/${name}-${theme}.webp`
  return h(
    'picture',
    null,
    h('source', { media: '(prefers-color-scheme: dark)', srcSet: file('dark') }),
    h('img', { src: file('light'), width: 2560, height: 1600, loading: 'lazy', alt }),
  )
}

const components = {
  h2: ({ node, children }) => h('h2', { id: slug(text(node)) }, children),
  p: ({ node, children }) => (node.children.length === 1 && node.children[0].tagName === 'img' ? picture(node.children[0]) : h('p', null, children)),
  // A link to another file in the repository goes to GitHub.
  a: ({ href, children }) => h('a', { href: /^(https?:|#)/.test(href) ? href : `https://github.com/miapb/afterwords/blob/main/${href}` }, children),
}

function replaceOnce(source, pattern, replacement) {
  const result = source.replace(pattern, () => replacement)
  if (result === source) throw new Error(`index.html has no ${pattern}`)
  return result
}

const guide = await read('GUIDE.md')
// The guide's own title and first paragraph talk about files in the repository.
// The app's three dots button is written ···, which looks like a dash in this font.
const body = guide.slice(guide.indexOf('\n## ') + 1).replaceAll('···', '…')
const titles = [...body.matchAll(/^## (.+)$/gm)].map((match) => match[1])
const contents = titles.map((title) => `            <li><a href="#${slug(title)}">${title}</a></li>`).join('\n')

const main = `<main id="main" class="wrap guide">
      <div class="intro">
        <h1>Guide</h1>
        <p class="lead">
          What AfterWords does and where to find it. The pictures show invented meetings. If you haven’t
          installed it yet, begin with <a href="index.html#start">Get started</a>.
        </p>
      </div>
      <nav class="contents" aria-label="On this page">
        <details>
          <summary>On this page</summary>
          <ul>
${contents}
          </ul>
        </details>
      </nav>
      <article>
${renderToStaticMarkup(h(Markdown, { remarkPlugins: [remarkGfm], components }, body))}
      </article>
    </main>`

let page = await read('site/index.html')
page = replaceOnce(page, /<main id="main">[\s\S]*<\/main>/, main)
page = replaceOnce(page, /<title>.*<\/title>/, '<title>AfterWords guide</title>')
page = replaceOnce(page, /(?<=<meta name="description" content=")[^"]*/, DESCRIPTION)
page = replaceOnce(page, /(?<=<meta property="og:title" content=")[^"]*/, 'AfterWords guide')
page = replaceOnce(page, /(?<=<meta property="og:description" content=")[^"]*/, DESCRIPTION)
page = replaceOnce(page, /(?<=<meta property="og:url" content=")[^"]*/, 'https://miapb.github.io/afterwords/guide.html')
page = replaceOnce(page, / *<script src="speech\.js".*\n/, '')
page = replaceOnce(page, / *<script src="steps\.js".*\n/, '    <script src="contents.js" type="module"></script>\n')
page = replaceOnce(page, '<a href="guide.html">Guide</a>', '<a href="guide.html" aria-current="page">Guide</a>')
page = page.replace(/<header[\s\S]*?<\/header>/, (header) => header.replaceAll('href="#', 'href="index.html#'))
page = page.replace('<!doctype html>\n', '<!doctype html>\n<!-- Written by ui/scripts/site-guide.mjs from GUIDE.md. Change that file, not this one. -->\n')

const target = 'site/guide.html'
if (!process.argv.includes('--check')) await writeFile(new URL(target, repo), page)
else if ((await read(target).catch(() => '')) !== page) {
  console.error(`${target} is out of date. Run "npm run site:guide" in ui/ and commit it.`)
  process.exitCode = 1
}
