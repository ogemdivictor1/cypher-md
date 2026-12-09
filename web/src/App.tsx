import { Navigate, Route, Routes } from 'react-router-dom';
import { lazy, Suspense } from 'react';
import Download from './site/Download';
import { ReleaseProvider } from './site/release';
const Publisher = lazy(() => import('./site/Publisher'));

export default function App() {
  return (
    <ReleaseProvider><Suspense fallback={<p className="route-loading" role="status">Loading…</p>}><Routes>
      <Route path="/" element={<Download />} />
      <Route path="/admin/*" element={<Publisher />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes></Suspense></ReleaseProvider>
  );
}
