import React from 'react';
import { Route, Routes } from 'react-router-dom';
import { AppRootProps } from '@grafana/data';

const Incidents = React.lazy(() => import('../../pages/Incidents'));
const OnCall = React.lazy(() => import('../../pages/OnCall'));
const Teams = React.lazy(() => import('../../pages/Teams'));
const Sources = React.lazy(() => import('../../pages/Sources'));
const Audit = React.lazy(() => import('../../pages/Audit'));

function App(_: AppRootProps) {
  return (
    <Routes>
      <Route path="oncall" element={<OnCall />} />
      <Route path="teams" element={<Teams />} />
      <Route path="sources" element={<Sources />} />
      <Route path="audit" element={<Audit />} />
      <Route path="*" element={<Incidents />} />
    </Routes>
  );
}

export default App;
