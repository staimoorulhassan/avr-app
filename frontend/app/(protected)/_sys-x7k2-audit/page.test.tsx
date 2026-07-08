import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import AuditPage from './page';

const replaceMock = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: replaceMock, push: vi.fn() }),
}));

const useAuthMock = vi.fn();
vi.mock('@/lib/auth', () => ({
  useAuth: () => useAuthMock(),
}));

const apiFetchMock = vi.fn();
vi.mock('@/lib/api', () => ({
  apiFetch: (...args: unknown[]) => apiFetchMock(...args),
}));

describe('AuditPage admin guard (FR-006, US2)', () => {
  beforeEach(() => {
    replaceMock.mockClear();
    apiFetchMock.mockReset();
    apiFetchMock.mockResolvedValue({ entries: [], total: 0, sessions: [] });
  });

  it('redirects a non-admin user away and does not fetch audit data', async () => {
    useAuthMock.mockReturnValue({
      user: { id: '1', username: 'viewer1', role: 'viewer' },
      loading: false,
    });

    render(<AuditPage />);

    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith('/overview'));
    expect(apiFetchMock).not.toHaveBeenCalled();
  });

  it('redirects a signed-out visitor away', async () => {
    useAuthMock.mockReturnValue({ user: null, loading: false });

    render(<AuditPage />);

    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith('/overview'));
  });

  it('renders the activity view for an admin user', async () => {
    useAuthMock.mockReturnValue({
      user: { id: '1', username: 'admin1', role: 'admin' },
      loading: false,
    });

    const { findByText } = render(<AuditPage />);

    expect(await findByText('Activity & Audit Log')).toBeTruthy();
    expect(replaceMock).not.toHaveBeenCalled();
  });
});
