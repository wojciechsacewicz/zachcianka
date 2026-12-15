import { AlertDialog } from "@base-ui/react/alert-dialog";
import { useContext, useRef, useState } from "react";

import { type Language, translate } from "@/lib/i18n";
import { PortalHost } from "@/lib/overlay";

type Action = {
  title: string;
  label: string;
  run: () => unknown;
  danger?: boolean;
};

export function useConfirmation(language: Language) {
  const [action, ask] = useState<Action>();
  const prompt = action && (
    <Confirmation
      action={action}
      language={language}
      close={() => ask(undefined)}
    />
  );
  return { ask, prompt };
}

function Confirmation({
  action,
  language,
  close,
}: {
  action: Action;
  language: Language;
  close: () => void;
}) {
  const [exiting, setExiting] = useState<Action>();
  const pending = useRef<Action | null>(null);
  const open = exiting !== action;
  function dismiss(confirmed: boolean) {
    if (!open) return;
    pending.current = confirmed ? action : null;
    setExiting(action);
  }
  return (
    <AlertDialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) dismiss(false);
      }}
      onOpenChangeComplete={(next) => {
        if (next || open) return;
        const confirmed = pending.current;
        pending.current = null;
        close();
        if (confirmed === action) confirmed.run();
      }}
    >
      <AlertDialog.Portal container={useContext(PortalHost)}>
        <AlertDialog.Backdrop className="confirm-shade" />
        <AlertDialog.Popup className="confirm-panel">
          <AlertDialog.Title>{action.title}</AlertDialog.Title>
          <div className="dialog-actions">
            <AlertDialog.Close className="secondary">
              {translate(language)("cancel")}
            </AlertDialog.Close>
            <button
              type="button"
              className={action.danger ? "secondary danger" : "primary"}
              onClick={() => dismiss(true)}
            >
              {action.label}
            </button>
          </div>
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
