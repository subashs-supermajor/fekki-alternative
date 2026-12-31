import { useEffect, useMemo, useState } from 'react';
import { flushSync } from 'react-dom';
import { firstAccountId, getSession, logoutUser, SESSION_KEY } from './auth.js';
import ArView from './components/ArView.jsx';
import CreateAccount from './components/CreateAccount.jsx';
import Home from './components/Home.jsx';
import ImportModel from './components/ImportModel.jsx';
import Login from './components/Login.jsx';
import Viewer from './components/Viewer.jsx';
import { deleteImportedProduct, loadImportedProducts, renameImportedProduct } from './importedProducts.js';
import { refreshHomePictures } from './homePictures.js';
import { addressName, freeName, isTaken } from './names.js';
import { PRODUCTS } from './products/index.js';
import { go, useHashRoute } from './useHashRoute.js';

export default function App() {
  const { page, productId, partId } = useHashRoute();
  const searchParams = useMemo(() => new URLSearchParams(location.search), []);
  const arId = searchParams.get('ar') || '';
  const [imported, setImported] = useState([]);
  const allProducts = useMemo(() => [...PRODUCTS, ...imported], [imported]);
  const arProduct = allProducts.find((p) => p.id === arId) || null;
  const product = arProduct
    ? null
    : allProducts.find((p) => p.id === productId) || allProducts.find((p) => addressName(p, allProducts) === productId) || null;
  // "See it work", "Take apart" and dragging all hide the hint for the rest of the visit
  const [moved, setMoved] = useState(false);
  const [user, setUser] = useState(() => getSession());
  const [fresh, setFresh] = useState(''); // the model just imported, which is uploaded for phones at once
  const [savedIds, setSavedIds] = useState([]); // of every account, so that none is reused
  const [loaded, setLoaded] = useState(false);

  // Each account sees only the models it imported, next to the built-in ones
  useEffect(() => {
    if (!user) return;
    const load = async () => {
      const { products: own, ids } = await loadImportedProducts(user.id, firstAccountId());
      setSavedIds(ids);
      // Models saved before names had to differ get a number
      const taken = PRODUCTS.map((p) => p.name);
      for (const p of own) {
        const name = freeName(p.name, taken);
        if (name !== p.name) {
          await renameImportedProduct(p.id, name);
          p.name = name;
        }
        taken.push(name);
      }
      setImported(own);
      setLoaded(true);
      const pictures = await refreshHomePictures();
      if (!Object.keys(pictures).length) return;
      // The same product objects are kept, so an open 3D view is not restarted
      setImported((prev) => {
        for (const p of prev) if (pictures[p.id]) p.photo = pictures[p.id];
        return [...prev];
      });
    };
    load().catch((err) => console.warn('Could not load imported models:', err));
  }, [user?.id]);

  // Another tab signed in or out: start over, so that this one does not keep the old account's work
  useEffect(() => {
    const changed = (e) => e.key === SESSION_KEY && location.reload();
    addEventListener('storage', changed);
    return () => removeEventListener('storage', changed);
  }, []);

  // A link to a model this account does not have leads home
  useEffect(() => {
    if (loaded && user && page === 'viewer' && !product && !arProduct) go('');
  }, [loaded, page, product, user]);

  // The 3D page's address shows the model's name. Replacing it adds no step to the Back button
  useEffect(() => {
    if (page !== 'viewer' || !product || !user) return;
    const address = `#${addressName(product, allProducts)}${partId ? `/${partId}` : ''}`;
    if (location.hash !== address) history.replaceState(history.state, '', address);
  });

  useEffect(() => {
    if (arProduct) document.title = `${arProduct.name} in AR`;
    else if (page === 'signup') document.title = 'Create account · 3D product demos';
    else if (page === 'login' || !user) document.title = 'Log in · 3D product demos';
    else if (page === 'import') document.title = 'Import 3D model · 3D product demos';
    else document.title = product ? `${product.name} in 3D` : '3D product demos';
  }, [page, product, product?.name, user]);

  const handleLogout = () => {
    logoutUser();
    // A fresh page: nothing of this account, such as a chosen colour, is left for the next one
    history.replaceState(null, '', location.pathname);
    location.reload();
  };

  const handleSaved = (newProduct) => {
    // The new model is listed before its page is opened. Safari would otherwise see the
    // new address first, take the model for an unknown one and go home
    flushSync(() => {
      setImported((prev) => [...prev.filter((p) => p.id !== newProduct.id), newProduct]);
      setSavedIds((prev) => [...prev, newProduct.id]);
      setFresh(newProduct.id);
    });
  };

  const handleRename = async (id, name) => {
    if (isTaken(name, allProducts.filter((p) => p.id !== id).map((p) => p.name))) {
      return 'Another model already has this name.';
    }
    await renameImportedProduct(id, name);
    // The address still shows the old name: point it at the ID until the new one is in place
    if (product?.id === id) history.replaceState(history.state, '', `#${id}${partId ? `/${partId}` : ''}`);
    // The same product object is kept, so the open 3D view is not restarted
    setImported((prev) => {
      for (const p of prev) if (p.id === id) p.name = name;
      return [...prev];
    });
  };

  const handleDeleteImported = async (id) => {
    await deleteImportedProduct(id);
    setImported((prev) => prev.filter((p) => p.id !== id));
    setSavedIds((prev) => prev.filter((saved) => saved !== id));
  };

  if (arProduct) {
    return <ArView product={arProduct} />;
  }

  // The app is for logged-in users. A phone that scanned a QR code needs no account
  if (!user) {
    return page === 'signup' ? <CreateAccount onSuccess={setUser} /> : <Login onSuccess={setUser} />;
  }

  return (
    <>
      <Viewer product={product} partId={partId} moved={moved} onMoved={() => setMoved(true)} onRename={handleRename} fresh={fresh} onFreshShown={() => setFresh('')} />
      <Home
        hidden={page !== 'home' && page !== 'login' && page !== 'signup'}
        products={allProducts}
        user={user}
        onLogout={handleLogout}
        onDeleteImported={handleDeleteImported}
      />
      {page === 'import' && (
        <ImportModel
          owner={user.id}
          existingIds={[...PRODUCTS.map((p) => p.id), ...savedIds]}
          existingNames={allProducts.map((p) => p.name)}
          onSaved={handleSaved}
        />
      )}
    </>
  );
}
