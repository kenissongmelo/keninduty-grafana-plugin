import React, { useState } from 'react';
import { Button, Modal } from '@grafana/ui';
import { Draft, isReady, removeDraft, saveDraft } from '../../periods';
import { FullConfig, Shift } from '../../types';
import PeriodForm from './PeriodForm';

/** Changes who is on call in a period, or removes it. */
export default function PeriodEditor({
  config,
  initial,
  save,
  onClose,
}: {
  config: FullConfig;
  initial: Draft;
  save: (shifts: Shift[]) => Promise<boolean>;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [failed, setFailed] = useState(false);
  const isNew = !initial.ids.length;
  const apply = async (shifts: Shift[]) => {
    if (await save(shifts)) {
      onClose();
    } else {
      setFailed(true);
    }
  };

  return (
    <Modal title={isNew ? 'Change who is on call' : 'Edit period'} isOpen onDismiss={onClose}>
      {isNew && draft.kind === 'oncall' && (
        <p>This time follows the team rotation. Saving creates a stand-by period that replaces it.</p>
      )}
      <PeriodForm config={config} draft={draft} onChange={setDraft} />
      {failed && <p role="alert">The change was refused. Check the message at the top of the page.</p>}
      <Modal.ButtonRow>
        {!isNew && (
          <Button variant="destructive" onClick={() => apply(removeDraft(config.shifts, initial))}>
            Delete
          </Button>
        )}
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button onClick={() => apply(saveDraft(config.shifts, draft))} disabled={!isReady(draft)}>
          Save
        </Button>
      </Modal.ButtonRow>
    </Modal>
  );
}
