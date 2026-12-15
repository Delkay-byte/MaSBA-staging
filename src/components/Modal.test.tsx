import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Modal } from './ui';

function ModalHarness({ onClose = () => {} }: { onClose?: () => void }) {
  const [name, setName] = useState('');
  return (
    <Modal
      open
      title="Add learner"
      onClose={onClose}
      footer={
        <button type="button" onClick={() => {}}>
          Add
        </button>
      }
    >
      <label htmlFor="learner-name">Full name</label>
      <input id="learner-name" value={name} onChange={(event) => setName(event.target.value)} />
    </Modal>
  );
}

describe('Modal', () => {
  it('keeps focus in the field while the teacher types', async () => {
    const user = userEvent.setup();
    render(<ModalHarness />);
    const input = screen.getByLabelText('Full name');
    await user.click(input);
    await user.keyboard('Ama Mensah');
    expect(input).toHaveValue('Ama Mensah');
    expect(input).toHaveFocus();
  });

  it('focuses the first body field, not the header close button, when it opens', () => {
    render(<ModalHarness />);
    expect(screen.getByLabelText('Full name')).toHaveFocus();
  });

  it('uses the latest onClose for Escape without re-running focus', async () => {
    const user = userEvent.setup();
    const first = vi.fn();
    const second = vi.fn();
    const { rerender } = render(<ModalHarness onClose={first} />);
    rerender(<ModalHarness onClose={second} />);
    await user.keyboard('{Escape}');
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });
});
