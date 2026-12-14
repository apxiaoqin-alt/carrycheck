const options = document.querySelectorAll('button[data-time]');
for (const option of options) {
  option.addEventListener('click', () => {
    document.body.classList.toggle('dusk', option.dataset.time === 'dusk');
    for (const button of options) {
      button.setAttribute('aria-pressed', String(button === option));
    }
  });
}
