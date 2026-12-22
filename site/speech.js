// The strip under the headline: a meeting is heard, the bars of the sound wave fly off and become
// the words that were said, and those words become the summary. It plays once when it is in view.
// Every step is a Web Animation on one timeline, so pausing pauses all of it. The page's own styles
// are the last frame: without this script, or with reduced motion, the wave and the summary just show.
const strip = document.querySelector('.strip')
const bars = [...strip.querySelectorAll('.wave rect')]
const said = strip.querySelector('.said')
const summary = strip.querySelector('.summary')
const button = strip.querySelector('button')

const LISTEN = 900 // sound only, before the first word
const EACH = 125 // between two words
const FLIGHT = 950 // a bar on its way to its word
const READ = 1700 // time to read what was said
const OUT = 'cubic-bezier(0.23, 1, 0.32, 1)'
const FLY = 'cubic-bezier(0.5, 0, 0.2, 1)'

let running = []
let paused = false

// Each word gets a bar of its own, which is what flies.
const words = [...said.querySelectorAll('q')].flatMap((line) => {
  const parts = line.textContent.trim().split(/\s+/)
  line.textContent = ''
  return parts.map((part) => {
    const word = document.createElement('span')
    const text = document.createElement('span')
    const bar = document.createElement('i')
    word.className = 'word'
    text.textContent = part
    word.append(bar, text)
    line.append(word, ' ')
    return { bar, text }
  })
})

function animate(element, keyframes, delay, duration, easing = 'linear') {
  running.push(element.animate(keyframes, { delay, duration, easing, fill: 'both' }))
}

function setButton(label) {
  button.textContent = label
  button.hidden = false
}

function stop() {
  for (const animation of running) animation.cancel()
  running = []
  paused = false
  strip.classList.remove('waiting')
  setButton('Play again')
}

function play() {
  stop()
  setButton('Pause')
  const wordsDone = LISTEN + words.length * EACH + FLIGHT
  const swap = wordsDone + READ

  // Measured before anything moves. Bars cut off by the edge of the screen are left out.
  const visible = bars.map((bar) => bar.getBoundingClientRect()).filter((box) => box.left > 0 && box.right < innerWidth)
  const sources = visible.slice(-14)
  const targets = words.map(({ bar }) => bar.getBoundingClientRect())

  bars.forEach((bar, i) => {
    const steps = 22
    const level = (k) => 0.3 + 0.7 * Math.abs(Math.sin(i * 0.55 - k * 1.3) * Math.cos(i * 0.23 + k * 0.9))
    const frames = Array.from({ length: steps }, (_, k) => ({ transform: `scaleY(${k === steps - 1 ? 1 : level(k)})` }))
    animate(bar, frames, 0, wordsDone, 'ease-in-out')
  })

  words.forEach(({ bar, text }, i) => {
    const from = sources[(i * 5) % sources.length]
    const to = targets[i]
    const start = LISTEN + i * EACH
    const away = `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width}, ${from.height / to.height})`
    animate(bar, [{ transform: away }, { transform: 'none' }], start, FLIGHT * 0.8, FLY)
    animate(bar, [{ opacity: 0 }, { opacity: 1, offset: 0.05 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }], start, FLIGHT)
    animate(text, [{ opacity: 0 }, { opacity: 1 }], start + FLIGHT * 0.75, FLIGHT * 0.25)
  })
  let first = 0
  for (const line of said.children) {
    animate(line.querySelector('b'), [{ opacity: 0 }, { opacity: 1 }], LISTEN + first * EACH, 300)
    first += line.querySelectorAll('.word').length
  }

  animate(said, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-14px)' }], swap, 350, 'ease-in')
  // Hidden from the start, so the two texts never show on top of each other.
  ;[...summary.children].forEach((line, i) => {
    animate(line, [{ opacity: 0, clipPath: 'inset(0 100% 0 0)' }, { opacity: 1, offset: 0.01 }, { opacity: 1, clipPath: 'inset(0 0 0 0)' }], swap + 300 + i * 280, 650, OUT)
  })
  running.at(-1).onfinish = stop
}

button.addEventListener('click', () => {
  if (running.length === 0) return play()
  paused = !paused
  for (const animation of running) if (animation.playState !== 'finished') paused ? animation.pause() : animation.play()
  setButton(paused ? 'Play' : 'Pause')
})

// The bars fly to measured places, which a new window width would make wrong.
let width = innerWidth
addEventListener('resize', () => {
  if (innerWidth !== width && running.length > 0) stop()
  width = innerWidth
})

if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
  setButton('Play the animation')
} else {
  strip.classList.add('waiting')
  const seen = new IntersectionObserver(
    async (entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return
      seen.disconnect()
      await document.fonts.ready
      play()
    },
    { threshold: 0.6 },
  )
  seen.observe(strip)
}
