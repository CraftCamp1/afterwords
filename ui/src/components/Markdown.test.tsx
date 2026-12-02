import { render, screen } from '@testing-library/react'
import { MarkdownView } from './Markdown'

describe('MarkdownView', () => {
  it('renders headings, lists and tables', () => {
    render(<MarkdownView text={'## Decisions\n\n- Ship it\n\n| A | B |\n| - | - |\n| 1 | 2 |'} />)
    expect(screen.getByRole('heading', { name: 'Decisions' })).toBeInTheDocument()
    expect(screen.getByRole('listitem')).toHaveTextContent('Ship it')
    expect(screen.getByRole('table')).toBeInTheDocument()
  })

  it('never renders raw HTML from the text', () => {
    const { container } = render(
      <MarkdownView text={'Before <script>alert(1)</script> <img src=x onerror=alert(1)> <b>bold</b> after'} />,
    )
    expect(container.querySelector('script')).toBeNull()
    expect(container.querySelector('img')).toBeNull()
    expect(container.querySelector('b')).toBeNull()
    expect(container).toHaveTextContent('Before')
  })

  it('shows links as text that cannot navigate', () => {
    const { container } = render(<MarkdownView text={'See [the plan](https://example.com/x) and javascript:alert(1)'} />)
    expect(container.querySelector('a')).toBeNull()
    expect(container).toHaveTextContent('See the plan (https://example.com/x) and')
  })

  it('does not load Markdown images', () => {
    const { container } = render(<MarkdownView text={'![chart](https://example.com/track.png)'} />)
    expect(container.querySelector('img')).toBeNull()
    expect(container).toHaveTextContent('[image: chart]')
  })
})
