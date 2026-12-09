import { StoreProvider } from './store';
import AppPreview from './app/AppPreview';
import Admin from './site/Admin';

// This module is imported only by the Vite development server.
export default function DesignPreview({ admin = false }: { admin?: boolean }) {
  return <StoreProvider>{admin ? <Admin /> : <AppPreview />}</StoreProvider>;
}
