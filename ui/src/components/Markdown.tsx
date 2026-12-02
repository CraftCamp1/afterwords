import Markdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import styles from './Markdown.module.css'

// Summary text is model output from an untrusted transcript. Raw HTML is dropped by default
// (no rehype-raw), images would load from the network so they become text, and links are shown
// with their address as text but never navigate.
const components: Components = {
  a: ({ href, children }) => (
    <>
      <span className={styles.link}>{children}</span>
      {href && href !== textOf(children) && <span className={styles.href}> ({href})</span>}
    </>
  ),
  img: ({ alt }) => <span className={styles.image}>[image{alt ? `: ${alt}` : ''}]</span>,
}

function textOf(children: unknown): string | null {
  return typeof children === 'string' ? children : null
}

export function MarkdownView({ text }: { text: string }) {
  return (
    <div className={styles.prose}>
      <Markdown remarkPlugins={[remarkGfm]} components={components} skipHtml>
        {text}
      </Markdown>
    </div>
  )
}
