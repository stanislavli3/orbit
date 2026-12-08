import { createBrowserRouter, useSearchParams } from 'react-router';
import Root from './Root';
import { AssistantPage } from './components/AssistantPage';
import { VaultPage } from './components/VaultPage';
import { HistoryPage } from './components/HistoryPage';
import { ProjectDetailPage } from './components/ProjectDetailPage';
import { SettingsPage } from './components/SettingsPage';
import { LibraryPage } from './components/LibraryPage';
import { ExtractionRunsPage } from './components/ExtractionRunsPage';
import { BomAgentPage } from './components/BomAgentPage';
import { BomRunPage } from './components/BomRunPage';
import { BomReviewPage } from './components/BomReviewPage';
import { BomComparePage } from './components/BomComparePage';
import { EstimatePage } from './components/EstimatePage';
import { BomAnalyticsPage } from './components/BomAnalyticsPage';
import { ProjectAnalyticsPage } from './components/ProjectAnalyticsPage';
import { FileResultPage } from './components/FileResultPage';
import { SearchPage } from './components/SearchPage';
import { DesignReviewPage } from './components/DesignReviewPage';
import { BuyerHandoffPage } from './components/BuyerHandoffPage';
import { SignInPage } from './components/SignInPage';
import { SsoCallbackPage } from './components/SsoCallbackPage';
import { HomePage } from './components/HomePage';
import { PartMemoryPage } from './components/PartMemoryPage';
import { QuoteCheckPage } from './components/QuoteCheckPage';
import { BomListPage } from './components/BomListPage';
import { RfqsPage } from './components/RfqsPage';

function AssistantWrapper() {
  const [searchParams] = useSearchParams();
  const session = searchParams.get('session');
  const t = searchParams.get('t');
  // session param loads an existing chat; t param (timestamp) forces a fresh mount
  const mountKey = session ?? t ?? 'new';
  return <AssistantPage key={mountKey} initialSessionId={session} />;
}

export const router = createBrowserRouter([
  {
    path: '/signin',
    Component: SignInPage,
  },
  {
    path: '/sso-callback',
    Component: SsoCallbackPage,
  },
  {
    path: '/',
    Component: Root,
    children: [
      { index: true, Component: HomePage },
      { path: 'assistant', Component: AssistantWrapper },
      { path: 'vault', Component: VaultPage },
      { path: 'project/:id', Component: ProjectDetailPage },
      { path: 'project/:id/analytics', Component: ProjectAnalyticsPage },
      { path: 'project/:id/compare', Component: BomComparePage },
      { path: 'project/:id/file/:fileId/result', Component: FileResultPage },
      { path: 'project/:id/review', Component: DesignReviewPage },
      { path: 'extraction-runs', Component: ExtractionRunsPage },
      { path: 'bom', Component: BomAgentPage },
      { path: 'bom/:id', Component: BomRunPage },
      { path: 'bom/:id/analytics', Component: BomAnalyticsPage },
      { path: 'boms', element: <BomListPage mode="engineering" /> },
      { path: 'purchasing', element: <BomListPage mode="purchasing" /> },
      { path: 'rfqs', Component: RfqsPage },
      { path: 'boms/:id', Component: BomReviewPage },
      { path: 'boms/:id/quote-check', Component: QuoteCheckPage },
      { path: 'parts', Component: PartMemoryPage },
      { path: 'handoff/:bomId', Component: BuyerHandoffPage },
      { path: 'estimate', Component: EstimatePage },
      { path: 'search', Component: SearchPage },
      { path: 'history', Component: HistoryPage },
      { path: 'library', Component: LibraryPage },
      { path: 'settings', Component: SettingsPage },
    ],
  },
]);
