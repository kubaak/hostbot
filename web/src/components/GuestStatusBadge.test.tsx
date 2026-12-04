import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { GuestStatusBadge } from './GuestStatusBadge';

describe('GuestStatusBadge', () => {
  it.each([
    ['pending', 'Pending'],
    ['submitted', 'Submitted'],
  ] as const)('labels a %s slot', (status, label) => {
    render(<GuestStatusBadge status={status} />);

    expect(screen.getByText(label)).toBeInTheDocument();
  });

  it('styles a submitted slot differently from a pending one', () => {
    const { rerender } = render(<GuestStatusBadge status="pending" />);
    const pending = screen.getByText('Pending').className;

    rerender(<GuestStatusBadge status="submitted" />);

    expect(screen.getByText('Submitted').className).not.toBe(pending);
  });
});
