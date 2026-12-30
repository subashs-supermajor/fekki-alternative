import { useEffect, useRef, useState } from 'react';
import { changePassword, getPassword } from '../auth.js';

/** The signed-in person's details, opened from their name on the home page. */
export default function Profile({ user, models, onClose }) {
  const close = useRef(null);
  const [password, setPassword] = useState(() => getPassword(user.id));
  const [shown, setShown] = useState(false);
  const [editing, setEditing] = useState(false);
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [message, setMessage] = useState(null); // { ok, text }
  const [tab, setTab] = useState('account');
  const [search, setSearch] = useState('');
  const found = models
    .filter((m) => m.name.toLowerCase().includes(search.trim().toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name));

  const stopEditing = () => {
    setEditing(false);
    setNext('');
    setAgain('');
  };
  const save = (e) => {
    e.preventDefault();
    const res = next === again ? changePassword(user.id, next) : { ok: false, error: 'Passwords do not match.' };
    if (!res.ok) return setMessage({ ok: false, text: res.error });
    setPassword(next);
    stopEditing();
    setMessage({ ok: true, text: 'Password changed.' });
  };
  useEffect(() => {
    const before = document.activeElement;
    close.current.focus();
    const key = (e) => e.key === 'Escape' && onClose();
    addEventListener('keydown', key);
    return () => {
      removeEventListener('keydown', key);
      before?.focus?.();
    };
  }, []);

  // An account's ID is the moment it was created, written in base 36
  const created = new Date(parseInt(user.id, 36));
  const joined = created.getFullYear() >= 2020 && created <= new Date();
  const details = [
    ['Name', user.name],
    ['Email', user.email],
    joined && ['Member since', created.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })],
    ['Account ID', user.id],
  ].filter(Boolean);

  return (
    <div className="profile-shade" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`profile glass${tab === 'models' ? ' wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby="profile-title">
        <div className="profile-head">
          <span className="profile-face" aria-hidden="true">{user.name.trim().charAt(0).toUpperCase()}</span>
          <h2 id="profile-title">{user.name}</h2>
          <button type="button" className="nav-btn" ref={close} onClick={onClose}>Close</button>
        </div>
        <div className="profile-tabs" role="group" aria-label="Show">
          {[
            ['account', 'Account'],
            ['models', `My models (${models.length})`],
          ].map(([id, label]) => (
            <button key={id} type="button" aria-pressed={tab === id} onClick={() => setTab(id)}>
              {label}
            </button>
          ))}
        </div>
        {tab === 'account' && (
        <div className="profile-body">
        <dl>
          {details.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
          <div>
            <dt>Password</dt>
            <dd className="profile-pw">
              <span>{shown ? password : '•'.repeat(Math.min(password.length, 12))}</span>
              <button type="button" className="nav-btn" aria-label={shown ? 'Hide password' : 'Show password'} onClick={() => setShown((v) => !v)}>
                {shown ? 'Hide' : 'Show'}
              </button>
            </dd>
          </div>
        </dl>
        {message && (
          <p className={message.ok ? 'small sub' : 'auth-error'} role="status">
            {message.text}
          </p>
        )}
        {editing ? (
          <form onSubmit={save}>
            {[
              ['New password', next, setNext],
              ['Confirm new password', again, setAgain],
            ].map(([label, value, set], i) => (
              <label className="field" key={label}>
                <span>{label}</span>
                <input
                  type={shown ? 'text' : 'password'}
                  autoComplete="new-password"
                  autoFocus={i === 0}
                  value={value}
                  onChange={(e) => {
                    set(e.target.value);
                    setMessage(null);
                  }}
                  required
                />
              </label>
            ))}
            <div className="profile-actions">
              <button type="button" className="alt" onClick={() => { stopEditing(); setMessage(null); }}>
                Cancel
              </button>
              <button type="submit" className="go">Save password</button>
            </div>
          </form>
        ) : (
          <button type="button" className="alt" onClick={() => { setEditing(true); setMessage(null); }}>
            Change password
          </button>
        )}
        <p className="small sub">Your account and models are saved in this browser only.</p>
        </div>
        )}
        {tab === 'models' && (
          <>
            {models.length > 6 && (
              <input
                type="search"
                className="profile-search"
                aria-label="Search models"
                placeholder="Search models"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            )}
            <div className="profile-body">
              {found.length > 0 ? (
                <ul aria-label="Imported models">
                  {found.map((m) => (
                    <li key={m.id}>
                      <a href={`#${m.id}`} onClick={onClose}>
                        {m.photo ? <img src={m.photo} alt="" loading="lazy" /> : <i />}
                        <span>{m.name}</span>
                      </a>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="sub">{models.length ? 'No model has that name.' : 'You have not imported a model yet.'}</p>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
