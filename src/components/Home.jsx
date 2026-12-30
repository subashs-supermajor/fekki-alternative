import { useState } from 'react';
import Profile from './Profile.jsx';
import { PRODUCTS } from '../products/index.js';
import { photo } from '../photo.js';
import { go } from '../useHashRoute.js';

const DESK_GUIDE = 'https://claude.ai/artifact/4VCYhxVft7y8mosBRWwcz3';

export default function Home({ hidden, products = PRODUCTS, user, onLogout, onDeleteImported }) {
  const [profile, setProfile] = useState(false);
  return (
    <section id="home" hidden={hidden}>
      <nav className="home-nav" aria-label="Account and actions">
        <button type="button" className="nav-btn primary" onClick={() => go('import')}>+ Import 3D model</button>
        {user ? (
          <div className="home-user">
            <button type="button" className="nav-btn home-badge" title="Your profile" aria-haspopup="dialog" onClick={() => setProfile(true)}>
              {user.name}
            </button>
            <button type="button" className="nav-btn" onClick={onLogout}>Log out</button>
          </div>
        ) : (
          <div className="home-user">
            <button type="button" className="nav-btn" onClick={() => go('login')}>Log in</button>
            <button type="button" className="nav-btn" onClick={() => go('signup')}>Create account</button>
          </div>
        )}
      </nav>
      {profile && user && (
        <Profile
          user={user}
          models={products.filter((p) => p.imported)}
          onClose={() => setProfile(false)}
        />
      )}
      <header>
        <h1>Take these products apart</h1>
        <p>Each one is a 3D model you can turn, open up and watch at work. The same model can serve the shop page, the build guide and the spare parts list.</p>
      </header>
      <div className="shelf">
        {products.map((p) => (
          <div key={p.id} className="shelf-item">
            <a href={`#${p.id}`}>
              <img src={p.photo || photo(p.id)} alt={p.name} />
              <span><b>{p.name}</b>{p.line}</span>
            </a>
            {p.imported && onDeleteImported && (
              <button
                type="button"
                className="shelf-del"
                aria-label={`Remove ${p.name}`}
                onClick={() => onDeleteImported(p.id)}
              >
                Remove
              </button>
            )}
          </div>
        ))}
        <a className="wide" href={DESK_GUIDE} target="_blank" rel="noopener noreferrer">
          <span><b>Electric corner desk</b>The full example, with a 10 step build guide. Opens in a new tab.</span>
        </a>
      </div>
      <footer>Sample products designed and modelled by Super Major. Part numbers are samples.</footer>
    </section>
  );
}
