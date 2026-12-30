import { go } from '../useHashRoute.js';
import { Back } from './Icons.jsx';

/** Shared centered card layout for Login and Create Account pages. */
export default function AuthShell({ title, subtitle, error, switchText, switchLabel, switchTo, onSubmit, children }) {
  return (
    <section className="auth-page" aria-label={title}>
      <div className="auth-wrap">
        <button type="button" className="back auth-back" onClick={() => go('')}>
          <Back />
          <span>Back to products</span>
        </button>

        <form className="auth-card glass" onSubmit={onSubmit} noValidate>
          <div className="auth-head">
            <h1>{title}</h1>
            <p className="sub">{subtitle}</p>
          </div>

          {error && (
            <p className="auth-error" role="alert">
              {error}
            </p>
          )}

          <div className="auth-fields">{children}</div>

          <p className="auth-switch small sub">
            {switchText}{' '}
            <a href={`#${switchTo}`}>{switchLabel}</a>
          </p>
        </form>
      </div>
    </section>
  );
}
