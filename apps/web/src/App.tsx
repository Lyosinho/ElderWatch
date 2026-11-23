/**
 * Rotas do painel (docs/ARQUITETURA.md). Cada tela fica em `src/pages/<Nome>/` e é carregada
 * sob demanda, exceto a visão geral (primeira tela de quem cuida).
 */
import { lazy, Suspense, type ReactNode } from 'react';
import { createBrowserRouter, RouterProvider } from 'react-router';
import { AppShell } from './layout/AppShell';
import { RouteError } from './layout/RouteError';
import { RequireAuth } from './layout/session';
import OverviewPage from './pages/Overview/OverviewPage';

const LoginPage = lazy(() => import('./pages/Login/LoginPage'));
const AlertDetailPage = lazy(() => import('./pages/AlertDetail/AlertDetailPage'));
const PersonPage = lazy(() => import('./pages/Person/PersonPage'));
const PersonReadingsPage = lazy(() => import('./pages/PersonReadings/PersonReadingsPage'));
const HistoryPage = lazy(() => import('./pages/History/HistoryPage'));
const DevicesPage = lazy(() => import('./pages/Devices/DevicesPage'));
const DeviceDetailPage = lazy(() => import('./pages/DeviceDetail/DeviceDetailPage'));
const FirmwarePage = lazy(() => import('./pages/Firmware/FirmwarePage'));
const SettingsPage = lazy(() => import('./pages/Settings/SettingsPage'));
const NotFoundPage = lazy(() => import('./pages/NotFound/NotFoundPage'));
const PrivacyPage = lazy(() => import('./pages/Privacy/PrivacyPage'));
const LandingPage = lazy(() => import('./pages/Landing/LandingPage'));
const PresentationPage = lazy(() => import('./pages/Presentation/PresentationPage'));
const SystemPage = lazy(() => import('./pages/System/SystemPage'));

const page = (node: ReactNode) => <Suspense fallback={null}>{node}</Suspense>;

export const router = createBrowserRouter([
  { path: '/entrar', element: page(<LoginPage />), errorElement: <RouteError /> },
  { path: '/privacidade', element: page(<PrivacyPage />), errorElement: <RouteError /> },
  { path: '/conheca', element: page(<LandingPage />), errorElement: <RouteError /> },
  { path: '/apresentacao', element: page(<PresentationPage />), errorElement: <RouteError /> },
  {
    element: (
      <RequireAuth>
        <AppShell />
      </RequireAuth>
    ),
    children: [
      {
        // erro numa tela fica dentro do painel, com a barra lateral
        errorElement: <RouteError />,
        children: [
          { index: true, element: <OverviewPage /> },
          { path: 'alertas/:id', element: page(<AlertDetailPage />) },
          { path: 'pessoas/:id', element: page(<PersonPage />) },
          { path: 'pessoas/:id/batimentos', element: page(<PersonReadingsPage />) },
          { path: 'historico', element: page(<HistoryPage />) },
          { path: 'pulseiras', element: page(<DevicesPage />) },
          { path: 'pulseiras/firmware', element: page(<FirmwarePage />) },
          { path: 'pulseiras/:id', element: page(<DeviceDetailPage />) },
          { path: 'ajustes', element: page(<SettingsPage />) },
          { path: 'sistema', element: page(<SystemPage />) },
          { path: '*', element: page(<NotFoundPage />) },
        ],
      },
    ],
  },
]);

export function App() {
  return <RouterProvider router={router} />;
}
