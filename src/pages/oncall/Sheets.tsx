import React, { useState } from 'react';
import { Alert, Button, FileUpload, Stack, Switch } from '@grafana/ui';
import { api, errorText } from '../../api';
import { Panel } from '../../components/ui';
import { exportPeople, exportSchedule, importPeople, importSchedule } from '../../sheet';
import { Config, full, FullConfig } from '../../types';

function download(name: string, csv: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  link.download = name;
  link.click();
  URL.revokeObjectURL(link.href);
}

interface Pending {
  what: 'people' | 'schedule';
  text: string;
}

export default function Sheets({ config, save }: { config: FullConfig; save: (next: FullConfig) => Promise<boolean> }) {
  const [pending, setPending] = useState<Pending>();
  const [replace, setReplace] = useState(false);
  const [error, setError] = useState('');

  // Full phones come only from the export endpoint, which is audited.
  const people = async () => {
    try {
      download('keninduty-people.csv', exportPeople(full(await api.get<Config>('/export'))));
    } catch (e) {
      setError(errorText(e));
    }
  };

  let summary = '';
  let problems: string[] = [];
  let next: FullConfig | undefined;
  if (pending?.what === 'people') {
    const result = importPeople(pending.text, config);
    problems = result.errors;
    next = result.config;
    summary = `${next.people.length - config.people.length} new people, ${next.teams.length - config.teams.length} new teams`;
  } else if (pending) {
    const result = importSchedule(pending.text, config);
    problems = result.errors;
    next = { ...config, shifts: replace ? result.shifts : [...config.shifts, ...result.shifts] };
    summary = `${result.shifts.length} periods ${replace ? 'replace' : 'are added to'} the current ${config.shifts.length}`;
  }

  const upload = (what: Pending['what']) => (
    <FileUpload
      accept=".csv,text/csv"
      onFileUpload={async (e) => {
        const file = e.currentTarget.files?.[0];
        e.currentTarget.value = '';
        if (file) {
          setError(file.size > 500_000 ? 'The file is larger than 500 KB' : '');
          setPending(file.size > 500_000 ? undefined : { what, text: await file.text() });
        }
      }}
    >
      Import spreadsheet
    </FileUpload>
  );

  return (
    <>
      {error && <Alert title={error} severity="error" />}
      {pending && next && (
        <Panel title="Review before applying">
          <p>{summary}</p>
          {problems.length > 0 && (
            <Alert title="Fix these lines and import again" severity="error">
              {problems.slice(0, 15).map((p) => (
                <div key={p}>{p}</div>
              ))}
              {problems.length > 15 && <div>and {problems.length - 15} more</div>}
            </Alert>
          )}
          <Stack direction="row" alignItems="center">
            {pending.what === 'schedule' && (
              <>
                <Switch value={replace} onChange={() => setReplace(!replace)} />
                <span>Replace the current schedule</span>
              </>
            )}
            <Button
              icon="check"
              disabled={problems.length > 0}
              onClick={async () => {
                if (next && (await save(next))) {
                  setPending(undefined);
                }
              }}
            >
              Apply
            </Button>
            <Button variant="secondary" onClick={() => setPending(undefined)}>
              Cancel
            </Button>
          </Stack>
        </Panel>
      )}
      <Panel title="People and teams">
        <p>
          Columns: team, order, name, phone, language. Import adds and updates by name and removes nobody. The exported
          file has full phone numbers: keep it private.
        </p>
        <Stack direction="row" alignItems="center">
          <Button variant="secondary" icon="download-alt" onClick={people}>
            Export
          </Button>
          {upload('people')}
        </Stack>
      </Panel>
      <Panel title="Schedule">
        <p>
          Columns: type, team, person, start, end, order, note. Type is oncall, absence or nocoverage. Dates like
          24/12/2026 18:00.
        </p>
        <Stack direction="row" alignItems="center">
          <Button
            variant="secondary"
            icon="download-alt"
            onClick={() => download('keninduty-schedule.csv', exportSchedule(config))}
          >
            Export
          </Button>
          {upload('schedule')}
        </Stack>
      </Panel>
    </>
  );
}
