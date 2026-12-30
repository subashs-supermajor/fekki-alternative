import { useEffect, useMemo, useState } from 'react';
import { getSession, logoutUser } from './auth.js';
import ArView from './components/ArView.jsx';
import CreateAccount from './components/CreateAccount.jsx';
import Home from './components/Home.jsx';
import ImportModel from './components/ImportModel.jsx';
import Login from './components/Login.jsx';
import Viewer from './components/Viewer.jsx';
import { deleteImportedProduct, loadImportedProducts } from './importedProducts.js';
import { refreshHomePictures } from './homePictures.js';
import { PRODUCTS } from './products/index.js';
import { useHashRoute } from './useHashRoute.js';

export default function App() {
  const { page, productId, partId } = useHashRoute();
  const searchParams = useMemo(() => new URLSearchParams(location.search), []);
  const arId = searchParams.get('ar') || '';
  const arUrl = searchParams.get('arUrl') || '';
  const arName = searchParams.get('name') || '';
  const [imported, setImported] = useState([]);
  const allProducts = useMemo(() => [...PRODUCTS, ...imported], [imported]);
  const arProduct = allProducts.find((p) => p.id === arId) || null;
  const product = arProduct || arUrl ? null : allProducts.find((p) => p.id === productId) || null;
  // "See it work", "Take apart" and dragging all hide the hint for the rest of the visit
  const [moved, setMoved] = useState(false);
  const [user, setUser] = useState(() => getSession());

  useEffect(() => {
    const load = async () => {
      setImported(await loadImportedProducts());
      const fresh = await refreshHomePictures();
      if (!Object.keys(fresh).length) return;
      // The same product objects are kept, so an open 3D view is not restarted
      setImported((prev) => {
        for (const p of prev) if (fresh[p.id]) p.photo = fresh[p.id];
        return [...prev];
      });
    };
    load().catch((err) => console.warn('Could not load imported models:', err));
  }, []);

  useEffect(() => {
    if (arUrl) document.title = `${arName || 'Model'} in AR`;
    else if (arProduct) document.title = `${arProduct.name} in AR`;
    else if (page === 'login') document.title = 'Log in · 3D product demos';
    else if (page === 'signup') document.title = 'Create account · 3D product demos';
    else if (page === 'import') document.title = 'Import 3D model · 3D product demos';
    else document.title = product ? `${product.name} in 3D` : '3D product demos';
  }, [page, product]);

  const handleLogout = () => {
    logoutUser();
    setUser(null);
  };

  const handleSaved = (newProduct) => {
    setImported((prev) => [...prev.filter((p) => p.id !== newProduct.id), newProduct]);
  };

  const handleDeleteImported = async (id) => {
    await deleteImportedProduct(id);
    setImported((prev) => prev.filter((p) => p.id !== id));
  };

  if (arUrl || arProduct) {
    return <ArView product={arProduct} arUrl={arUrl} arName={arName} />;
  }

  return (
    <>
      <Viewer product={product} partId={partId} moved={moved} onMoved={() => setMoved(true)} />
      <Home
        hidden={page !== 'home'}
        products={allProducts}
        user={user}
        onLogout={handleLogout}
        onDeleteImported={handleDeleteImported}
      />
      {page === 'login' && <Login onSuccess={setUser} />}
      {page === 'signup' && <CreateAccount onSuccess={setUser} />}
      {page === 'import' && (
        <ImportModel existingIds={allProducts.map((p) => p.id)} onSaved={handleSaved} />
      )}
    </>
  );
}
