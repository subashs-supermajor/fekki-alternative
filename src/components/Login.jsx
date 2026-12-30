import { useState } from 'react';
import { loginUser } from '../auth.js';
import { go } from '../useHashRoute.js';
import AuthShell from './AuthShell.jsx';

export default function Login({ onSuccess }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = (e) => {
    e.preventDefault();
    const res = loginUser({ email, password });
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setError('');
    onSuccess(res.user);
    go('');
  };

  return (
    <AuthShell
      title="Log in"
      subtitle="Sign in to access your saved workspace and 3D product demos."
      error={error}
      switchText="New here?"
      switchLabel="Create an account"
      switchTo="signup"
      onSubmit={handleSubmit}
    >
      <label className="field">
        <span>Email</span>
        <input
          type="email"
          autoComplete="email"
          placeholder="you@company.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />
      </label>

      <label className="field">
        <span>Password</span>
        <div className="pw-wrap">
          <input
            type={showPassword ? 'text' : 'password'}
            autoComplete="current-password"
            placeholder="Enter your password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
          <button
            type="button"
            className="pw-toggle"
            onClick={() => setShowPassword((v) => !v)}
            aria-label={showPassword ? 'Hide password' : 'Show password'}
          >
            {showPassword ? 'Hide' : 'Show'}
          </button>
        </div>
      </label>

      <button type="submit" className="go auth-submit">
        Log in
      </button>
    </AuthShell>
  );
}
