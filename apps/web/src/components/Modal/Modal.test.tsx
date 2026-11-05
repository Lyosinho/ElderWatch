import { useState } from 'react';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Modal } from './Modal';

/** Pai que se redesenha sozinho (como a visão geral a cada atualização do SSE) e passa um onClose novo a cada vez. */
function Parent({ onRerender }: { onRerender: (fn: () => void) => void }) {
  const [tick, setTick] = useState(0);
  const [open, setOpen] = useState(true);
  onRerender(() => setTick((t) => t + 1));
  return (
    <div>
      <button type="button">Abrir</button>
      <span data-testid="tick">{tick}</span>
      <Modal open={open} onClose={() => setOpen(false)} title="Editar contato">
        <input aria-label="Primeiro" />
        <input aria-label="Nome" />
      </Modal>
    </div>
  );
}

describe('Modal', () => {
  it('mantém o foco no campo quando o pai se redesenha com um onClose novo', async () => {
    let rerender: () => void = () => undefined;
    render(<Parent onRerender={(fn) => (rerender = fn)} />);
    const name = screen.getByLabelText('Nome');
    await userEvent.click(name);
    await userEvent.type(name, 'Ana');
    expect(document.activeElement).toBe(name);
    act(() => rerender());
    expect(screen.getByTestId('tick').textContent).toBe('1');
    expect(document.activeElement).toBe(name);
    await userEvent.type(name, ' Souza');
    expect((name as HTMLInputElement).value).toBe('Ana Souza');
  });

  it('Esc usa o onClose mais recente e devolve o foco a quem abriu', async () => {
    function Opener() {
      const [open, setOpen] = useState(false);
      const [closedBy, setClosedBy] = useState('');
      const [n, setN] = useState(0);
      return (
        <div>
          <button type="button" onClick={() => setOpen(true)}>
            Abrir
          </button>
          <button type="button" onClick={() => setN((x) => x + 1)}>
            Atualizar
          </button>
          <span data-testid="closed">{closedBy}</span>
          <Modal open={open} onClose={() => (setOpen(false), setClosedBy(`v${n}`))} title="Diálogo">
            <button type="button" onClick={() => setN((x) => x + 1)}>
              Dentro
            </button>
          </Modal>
        </div>
      );
    }
    render(<Opener />);
    const opener = screen.getByRole('button', { name: 'Abrir' });
    await userEvent.click(opener);
    await userEvent.click(screen.getByRole('button', { name: 'Dentro' }));
    await userEvent.keyboard('{Escape}');
    expect(screen.getByTestId('closed').textContent).toBe('v1');
    expect(document.activeElement).toBe(opener);
  });
});
