import React, { useState } from 'react';
import { MultiCombobox } from '@grafana/ui';

const KEY = 'keninduty.teams';

const stored = (): string[] => {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
};

/** The teams the person follows, remembered in this browser. */
export function useTeamFilter() {
  const [selected, setSelected] = useState(stored);
  const select = (teams: string[]) => {
    localStorage.setItem(KEY, JSON.stringify(teams));
    setSelected(teams);
  };
  return [selected, select] as const;
}

export function TeamFilter({
  teams,
  selected,
  onChange,
}: {
  teams: string[];
  selected: string[];
  onChange: (teams: string[]) => void;
}) {
  return (
    <MultiCombobox
      width={48}
      isClearable
      enableAllOption={false}
      placeholder={`All teams (${teams.length}). Type to find yours`}
      options={[...new Set([...selected, ...teams])].map((t) => ({ label: t, value: t }))}
      value={selected}
      onChange={(o) => onChange(o.map((x) => x.value))}
    />
  );
}
