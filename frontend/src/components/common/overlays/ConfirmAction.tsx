import { useId, useState } from 'react';
import { Modal } from './Modal';
import { ActionButton } from '../feedback/ActionFeedback';

interface Confirmation {
  title: string;
  description: string;
  label: string;
  danger?: boolean;
  run: () => unknown;
}

export function useConfirmation() {
  const [confirmation, requestConfirmation] = useState<Confirmation | null>(null);
  return { requestConfirmation, dialog: { confirmation, onClose: () => requestConfirmation(null) } };
}

export function ConfirmAction({ confirmation, onClose }: {
  confirmation: Confirmation | null;
  onClose: () => void;
}) {
  const descriptionId = useId();
  if (!confirmation) return null;

  return (
    <Modal isOpen onClose={onClose} title={confirmation.title} describedBy={descriptionId}>
      <p id={descriptionId} className="whitespace-pre-line leading-relaxed">{confirmation.description}</p>
      <div className="sf-footer">
        <button type="button" className="sf-button" data-dialog-autofocus onClick={onClose}>Hủy</button>
        <ActionButton className={`sf-button ${confirmation.danger ? 'danger' : 'primary'}`} onClick={async () => {
          await confirmation.run();
          onClose();
        }}>
          {confirmation.label}
        </ActionButton>
      </div>
    </Modal>
  );
}
