// On a wide screen the features stay in place while you scroll through them, and the picture follows
// the text you have reached. On a small screen, with reduced motion or without this script they are
// ordinary sections below each other. The styles are under .pinned in style.css.
const section = document.querySelector('.steps')
const track = section.querySelector('.track')
const steps = [...section.querySelectorAll('.feature')]
const roomy = matchMedia('(min-width: 1000px) and (min-height: 640px) and (prefers-reduced-motion: no-preference)')

/** How far the page scrolls while the features stand still. */
const distance = () => track.offsetHeight - innerHeight

function follow() {
  if (!roomy.matches) return
  const progress = -track.getBoundingClientRect().top / distance()
  const now = Math.min(steps.length - 1, Math.max(0, Math.floor(progress * steps.length)))
  steps.forEach((step, index) => step.classList.toggle('now', index === now))
}

function setUp() {
  section.classList.toggle('pinned', roomy.matches)
  follow()
}

steps.forEach((step, index) => {
  // All the text can be reached by scrolling, so the click is only a shortcut.
  step.firstElementChild.addEventListener('click', () => {
    if (!roomy.matches || step.classList.contains('now')) return
    const top = track.getBoundingClientRect().top + scrollY
    scrollTo({ top: top + (distance() * (index + 0.5)) / steps.length })
  })
  // The pictures are on top of each other, so the next one must be there before it is needed.
  if (roomy.matches) step.querySelector('img').loading = 'eager'
})
roomy.addEventListener('change', setUp)
addEventListener('scroll', follow, { passive: true })
addEventListener('resize', follow)
setUp()
