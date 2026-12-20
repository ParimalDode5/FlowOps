import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import App from '../App';
import * as authService from '../services/auth.service';

vi.mock('../services/auth.service', () => ({
  loginApi: vi.fn(),
  registerApi: vi.fn(),
  logoutApi: vi.fn(),
  getMeApi: vi.fn(),
  updateProfileApi: vi.fn()
}));

describe('FlowOps Frontend Routing & Auth Entry', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authService.getMeApi.mockRejectedValue(new Error('Unauthorized'));
  });

  it('renders the sign-in screen when unauthenticated via /api/auth/me', async () => {
    window.history.pushState({}, '', '/login');
    render(<App />);

    expect(await screen.findByText('Sign in to FlowOps')).toBeInTheDocument();
    expect(screen.getByLabelText('Work Email')).toBeInTheDocument();
    expect(screen.getByLabelText('Password')).toBeInTheDocument();
  });

  it('renders the registration page with workspace fields', async () => {
    window.history.pushState({}, '', '/register');
    render(<App />);

    expect(await screen.findByText('Create your FlowOps workspace')).toBeInTheDocument();
    expect(screen.getByText('Company / Organization Name')).toBeInTheDocument();
  });
});
