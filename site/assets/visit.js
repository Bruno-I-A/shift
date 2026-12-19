// A conversa inteira permanece legível quando o JavaScript está desativado.
(() => {
  const demo = document.querySelector('.wa-demo');
  if (!demo) return;
  const controls = demo.querySelector('.wa-tabs');
  const buttons = [...controls.querySelectorAll('button')];
  const turns = buttons.map(button => document.getElementById(button.getAttribute('aria-controls')));
  if (turns.some(turn => !turn)) return;
  const test = demo.querySelector('.wa-try');

  function show(index) {
    buttons.forEach((button, i) => {
      button.setAttribute('aria-pressed', String(i === index));
      turns[i].hidden = i !== index;
    });
    // O teste no WhatsApp começa pelo mesmo negócio que está na tela.
    if (test) {
      const text = 'Quero testar o atendimento com IA de ' + buttons[index].dataset.negocio + '.';
      test.href = test.href.split('?')[0] + '?text=' + encodeURIComponent(text);
    }
  }

  buttons.forEach((button, index) => button.addEventListener('click', () => show(index)));
  show(0);
  controls.hidden = false;
})();
