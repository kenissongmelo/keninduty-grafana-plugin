import React from 'react';
import { Route, Routes } from 'react-router-dom';
import { AppRootProps } from '@grafana/data';

import Incidents from '../../pages/Incidents';
import OnCall from '../../pages/OnCall';
import Teams from '../../pages/Teams';
import Sources from '../../pages/Sources';
import Audit from '../../pages/Audit';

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
