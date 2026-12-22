// Starts the big logo under the headline and gives it a Pause button. The movement itself is in
// style.css. With reduced motion it waits for Play.
const logo = document.querySelector('.logo')
const button = logo.querySelector('button')

function setPlaying(playing) {
  if (playing) logo.classList.add('playing')
  logo.classList.toggle('paused', !playing)
  button.textContent = playing ? 'Pause' : 'Play'
}

button.addEventListener('click', () => setPlaying(button.textContent === 'Play'))
button.hidden = false
setPlaying(!matchMedia('(prefers-reduced-motion: reduce)').matches)
