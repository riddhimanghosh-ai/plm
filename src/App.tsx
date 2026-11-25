import { HashRouter, Routes, Route, Navigate, useSearchParams } from 'react-router-dom';

/* The per-type lists (MTM concepts, option requests, RTW requirements) folded
   into Design requirements. Their links live on in alerts, threads and saved
   views, so each old path lands on the merged screen with the same record
   open and the kind pre-selected. */
function ToDesign({ kind, form }: { kind: 'MTM' | 'Options' | 'RTW'; form: 'mtm' | 'options' | 'rtw' }) {
  const [p] = useSearchParams();
  const q = new URLSearchParams(p); q.set('kind', kind);
  if (q.get('new') === '1') q.set('new', form);
  return <Navigate to={`/design?${q.toString()}`} replace />;
}
import { Shell, homeFor } from './layout/Shell';
import { useApp } from './store';
import { Sourcing } from './screens/Sourcing';
import { Tracker } from './screens/Tracker';
import { Factory } from './screens/Factory';
import { Mtm } from './screens/Mtm';
import { VendorsPage } from './screens/Vendors';
import { OutboundPage } from './screens/Outbound';
import { Swatches } from './screens/Swatches';
import { DesignHome } from './screens/DesignHome';
import { Otif } from './screens/Otif';
import { Stores } from './screens/Stores';
import { Launches } from './screens/Launches';
import { Insights } from './screens/Insights';
import { Health } from './screens/Health';
import { Planning } from './screens/Planning';
import { Analyse } from './screens/Analyse';
import { Sheet } from './screens/Sheet';
import { Fabrics, FabricPage } from './screens/Fabrics';
import { PrepDesk } from './screens/Preprod';
import { Qc } from './screens/Qc';
import { Approvals } from './screens/Approvals';
import { PlanningSizes } from './screens/PlanningSizes';
import { Transfers } from './screens/Transfers';
import { Marketing } from './screens/Marketing';
import { PoDraft } from './screens/PoDraft';
import { Payments } from './screens/Payments';
import { FinanceInvoices, FinanceLedger } from './screens/Finance';
import { GoodsIn } from './screens/GoodsIn';
import { RtwDashboard } from './screens/RtwDashboard';
import { RtwSourcing } from './screens/RtwSourcing';
import { VendorDb } from './screens/VendorDb';
import { CogsDashboard } from './screens/CogsDashboard';
import { MTM_ONLY, RTW_ONLY, OPTIONS_OFF } from './domain/edition';

/* No Today screen: each role lands on the first screen it works in. */
function Landing() {
  const { role } = useApp();
  return <Navigate to={homeFor(role)} replace />;
}

export default function App() {
  return (
    <HashRouter>
      <Routes>
        <Route element={<Shell />}>
          <Route index element={<Landing />} />
          <Route path="/requests" element={OPTIONS_OFF ? <Navigate to="/design" replace /> : <ToDesign kind="Options" form="options" />} />
          <Route path="/requirements" element={MTM_ONLY ? <Navigate to="/design" replace /> : <ToDesign kind="RTW" form="rtw" />} />
          <Route path="/sourcing" element={RTW_ONLY ? <RtwSourcing /> : <Sourcing />} />
          <Route path="/rtw-sourcing" element={MTM_ONLY ? <Navigate to="/" replace /> : <RtwSourcing />} />
          <Route path="/po-draft" element={MTM_ONLY ? <Navigate to="/" replace /> : <PoDraft />} />
          <Route path="/sizes" element={MTM_ONLY ? <Navigate to="/" replace /> : <PlanningSizes />} />
          <Route path="/transfers" element={MTM_ONLY ? <Navigate to="/" replace /> : <Transfers />} />
          <Route path="/marketing" element={MTM_ONLY ? <Navigate to="/" replace /> : <Marketing />} />
          <Route path="/cogs" element={MTM_ONLY || RTW_ONLY ? <Navigate to="/" replace /> : <CogsDashboard />} />
          <Route path="/enigma-marketing" element={MTM_ONLY ? <Navigate to="/" replace /> : <CogsDashboard only="enigma" />} />
          <Route path="/factory-db" element={MTM_ONLY ? <Navigate to="/" replace /> : <VendorDb kind="factory" />} />
          <Route path="/cloth-vendors" element={MTM_ONLY ? <Navigate to="/" replace /> : <VendorDb kind="cloth" />} />
          <Route path="/tracker" element={MTM_ONLY ? <Navigate to="/" replace /> : <Tracker />} />
          <Route path="/factory" element={<Factory />} />
          <Route path="/qc" element={MTM_ONLY ? <Navigate to="/" replace /> : <Qc />} />
          <Route path="/approvals-hod" element={MTM_ONLY ? <Navigate to="/" replace /> : <Approvals as="hod" />} />
          <Route path="/approvals" element={MTM_ONLY ? <Navigate to="/" replace /> : <Approvals as="finance" />} />
          <Route path="/finance-cogs" element={MTM_ONLY ? <Navigate to="/" replace /> : <CogsDashboard />} />
          <Route path="/inward" element={MTM_ONLY ? <Navigate to="/" replace /> : <GoodsIn />} />
          <Route path="/payments" element={MTM_ONLY ? <Navigate to="/" replace /> : <Payments />} />
          <Route path="/invoices" element={MTM_ONLY ? <Navigate to="/" replace /> : <FinanceInvoices />} />
          <Route path="/ledger" element={MTM_ONLY ? <Navigate to="/" replace /> : <FinanceLedger />} />
          <Route path="/dashboard" element={MTM_ONLY ? <Navigate to="/" replace /> : <RtwDashboard />} />
          <Route path="/mtm" element={RTW_ONLY ? <Navigate to="/" replace /> : <Mtm />} />
          <Route path="/cad" element={RTW_ONLY ? <Navigate to="/" replace /> : <PrepDesk key="cad" step="cad" />} />
          <Route path="/cutting" element={RTW_ONLY ? <Navigate to="/" replace /> : <PrepDesk key="cutting" step="cutting" />} />
          <Route path="/fusing" element={RTW_ONLY ? <Navigate to="/" replace /> : <PrepDesk key="fusing" step="fusing" />} />
          <Route path="/compiling" element={RTW_ONLY ? <Navigate to="/" replace /> : <PrepDesk key="compiling" step="compiling" />} />
          <Route path="/outbound" element={RTW_ONLY ? <Navigate to="/" replace /> : <OutboundPage />} />
          <Route path="/otif" element={MTM_ONLY ? <Navigate to="/" replace /> : <Otif />} />
          <Route path="/warehouse" element={<Navigate to="/" replace />} />{/* the warehouse lives on Enigma */}
          <Route path="/stores" element={RTW_ONLY ? <Navigate to="/" replace /> : <Stores />} />
          <Route path="/health" element={MTM_ONLY ? <Navigate to="/" replace /> : <Health />} />
          <Route path="/planning" element={MTM_ONLY ? <Navigate to="/" replace /> : <Planning />} />
          <Route path="/analyse" element={MTM_ONLY ? <Navigate to="/" replace /> : <Analyse />} />
          <Route path="/sheet" element={MTM_ONLY ? <Navigate to="/" replace /> : <Sheet />} />
          <Route path="/launches" element={MTM_ONLY ? <Navigate to="/" replace /> : <Launches />} />
          <Route path="/insights" element={MTM_ONLY ? <Navigate to="/" replace /> : RTW_ONLY ? <Navigate to="/dashboard" replace /> : <Insights />} />
          <Route path="/grn" element={<Navigate to="/" replace />} />
          <Route path="/concepts" element={RTW_ONLY ? <Navigate to="/design" replace /> : <ToDesign kind="MTM" form="mtm" />} />
          <Route path="/swatches" element={RTW_ONLY ? <Navigate to="/" replace /> : <Swatches />} />
          <Route path="/design" element={<DesignHome />} />
          <Route path="/fabrics" element={RTW_ONLY ? <Navigate to="/" replace /> : <Fabrics />} />
          <Route path="/fabric/:id" element={<FabricPage />} />
          <Route path="/designs" element={<Navigate to={RTW_ONLY ? "/design" : "/fabrics?tab=designs"} replace />} />
          <Route path="/vendors" element={RTW_ONLY ? <Navigate to="/factory-db" replace /> : <VendorsPage only="factories" />} />
          <Route path="/mills" element={RTW_ONLY ? <Navigate to="/cloth-vendors" replace /> : <VendorsPage only="mills" />} />
        </Route>
          <Route path="*" element={<Navigate to="/" replace />} />   {/* a link to a screen that no longer exists lands on your home */}
      </Routes>
    </HashRouter>
  );
}
