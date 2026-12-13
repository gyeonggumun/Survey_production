import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import { AuthProvider } from './auth/AuthContext.jsx';
import AuthGate, { RouteLoadError } from './auth/AuthGate.jsx';
import './index.css';

const router = createBrowserRouter([{ path: '*', element: <AuthGate />, errorElement: <RouteLoadError /> }]);

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <AuthProvider>
      <RouterProvider router={router} />
    </AuthProvider>
  </StrictMode>,
);
