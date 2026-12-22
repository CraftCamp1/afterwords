// The guide's list of contents is open beside the text on a wide screen. On a small one it stays
// folded above the text, and closes when you choose something.
const contents = document.querySelector('.contents details')
const wide = matchMedia('(min-width: 1000px)')

const fit = () => (contents.open = wide.matches)
wide.addEventListener('change', fit)
contents.addEventListener('click', (event) => {
  if (!wide.matches && event.target.closest('a')) contents.open = false
})
fit()
