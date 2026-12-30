import { useState } from 'react';
import { registerUser } from '../auth.js';
import { go } from '../useHashRoute.js';
import AuthShell from './AuthShell.jsx';

export default function CreateAccount({ onSuccess }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = (e) => {
    e.preventDefault();
    if (password !== confirm) {
      setError('Passwords do not match.');
      return;
    }
    const res = registerUser({ name, email, password });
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
      title="Create account"
      subtitle="Set up your account to manage products and 3D model demos."
      error={error}
      switchText="Already have an account?"
      switchLabel="Log in"
      switchTo="login"
      onSubmit={handleSubmit}
    >
      <label className="field">
        <span>Full name</span>
        <input
          type="text"
          autoComplete="name"
          placeholder="Your Name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
        />
      </label>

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
            autoComplete="new-password"
            placeholder="At least 6 characters"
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

      <label className="field">
        <span>Confirm password</span>
        <input
          type={showPassword ? 'text' : 'password'}
          autoComplete="new-password"
          placeholder="Repeat your password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          required
        />
      </label>

      <button type="submit" className="go auth-submit">
        Create account
      </button>
    </AuthShell>
  );
}
