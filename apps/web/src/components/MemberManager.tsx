import { ArrowRightLeft, ChevronRight, UserMinus, X } from "lucide-react";
import { useState } from "react";

import { api, post } from "@/lib/api";
import { type Language, shareChoices, translate } from "@/lib/i18n";
import type { Detail, Member, ShareAccess, Viewer } from "@/lib/models";

import {
  defaultInvite,
  InviteFields,
  useInvite,
  useSharingAction,
} from "./Sharing";
import { DialogShell } from "./Sheet";
import { useConfirmation } from "./ui/Confirmation";
import { Dropdown } from "./ui/Controls";
import { Reveal } from "./ui/Reveal";

function access(member: Member) {
  return member.role === "viewer" && member.can_complete
    ? "completer"
    : member.role;
}

export function MemberManager({
  viewer,
  detail,
  language,
  onClose,
  onSend,
  onConnections,
  onRemove,
  onRoleChange,
  onTransfer,
  onLeave,
  onInvitesChanged,
}: {
  viewer: Viewer;
  detail: Detail;
  language: Language;
  onClose: () => void;
  onConnections?: () => void;
  onSend: (username: string, role: ShareAccess) => Promise<void>;
  onRemove: (id: string) => Promise<void>;
  onRoleChange: (id: string, role: ShareAccess) => Promise<void>;
  onTransfer: (id: string) => Promise<void>;
  onLeave: () => Promise<void>;
  onInvitesChanged: () => Promise<void>;
}) {
  const { ask, prompt } = useConfirmation(language);
  const t = translate(language);
  const { list, members, pendingInvites } = detail;
  const pl = language === "pl";
  const owner = list.role === "owner" && !list.archived_at;
  const others = members.filter((member) => member.user_id !== viewer.id);
  const { busy, error, run } = useSharingAction(language);
  const [sent, setSent] = useState<string[]>([]);
  const [status, setStatus] = useState("");
  const [transfer, setTransfer] = useState(false);
  const invite = useInvite(list.kind, owner, [
    ...members.map((member) => member.username),
    ...pendingInvites.map((pending) => pending.username),
    ...sent,
  ]);
  const { groupId, username, role } = invite.value;

  async function send() {
    setStatus("");
    if (groupId) {
      const { invited, skipped } = await post<{
        invited: number;
        skipped: number;
      }>("/api/lists/" + list.id + "/invite-group", { id: groupId, role });
      setStatus(
        language === "pl"
          ? `Wysłano zaproszeń: ${invited}. Pominięto: ${skipped}.`
          : `Invitations sent: ${invited}. Skipped: ${skipped}.`,
      );
      setSent((current) => [
        ...current,
        ...invite.recipients.map((person) => person.username),
      ]);
    } else {
      await onSend(username, role);
      setStatus(
        (language === "pl"
          ? "Wysłano zaproszenie do @"
          : "Invitation sent to @") + username,
      );
      setSent((current) => [...current, username]);
    }
    invite.onChange(defaultInvite(list.kind));
    await onInvitesChanged();
  }

  async function cancelInvite(id: string) {
    await api("/api/invitations/" + encodeURIComponent(id), {
      method: "DELETE",
    });
    setSent([]);
    await onInvitesChanged();
  }

  return (
    <DialogShell
      language={language}
      title={t("participants")}
      onClose={onClose}
      dismissible={!busy}
    >
      <div className="sharing sheet-form member-manager" inert={busy}>
        {owner && (
          <form
            className="share-fields"
            onSubmit={(event) => {
              event.preventDefault();
              if (invite.ready) void run(send);
            }}
          >
            <InviteFields
              language={language}
              kind={list.kind}
              {...invite}
              onConnections={onConnections}
            />
            <button
              type="submit"
              className="primary"
              disabled={busy || !invite.ready}
            >
              {t("inviteSend")}
            </button>
            <div role="status" className="share-status">
              {!username && !groupId && status}
            </div>
          </form>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="share-group">
          {members.map((member) => {
            const role = access(member);
            return (
              <div key={member.user_id} className="share-row">
                <span className="share-name">
                  <strong>{member.display_name}</strong>
                  <small>@{member.username}</small>
                </span>
                {owner && member.user_id !== viewer.id && role !== "owner" ? (
                  <div className="share-access">
                    <Dropdown
                      label={t("memberAccess") + " " + member.display_name}
                      value={role}
                      choices={shareChoices(t, list.kind)}
                      disabled={busy}
                      onChange={(next) =>
                        void run(() => onRoleChange(member.user_id, next))
                      }
                    />
                    <button
                      type="button"
                      className="icon-button danger"
                      aria-label={t("delete") + ": " + member.display_name}
                      onClick={() => {
                        ask({
                          title: t("delete") + " @" + member.username + "?",
                          label: t("delete"),
                          danger: true,
                          run: () => run(() => onRemove(member.user_id)),
                        });
                      }}
                    >
                      <UserMinus size={18} />
                    </button>
                  </div>
                ) : (
                  <small>{t(role)}</small>
                )}
              </div>
            );
          })}
          {owner &&
            pendingInvites.map((pending) => (
              <div key={pending.id} className="share-row">
                <span className="share-name">
                  <strong>{pending.display_name}</strong>
                  <small>
                    @{pending.username} ·{" "}
                    {pl ? "czeka na odpowiedź" : "invitation pending"}
                  </small>
                </span>
                <button
                  type="button"
                  className="icon-button"
                  aria-label={
                    (pl ? "Anuluj zaproszenie: " : "Cancel invitation: ") +
                    pending.display_name
                  }
                  disabled={busy}
                  onClick={() => void run(() => cancelInvite(pending.id))}
                >
                  <X size={18} />
                </button>
              </div>
            ))}
        </div>
        {owner && others.length > 0 && (
          <div className="share-group">
            <button
              type="button"
              className="share-row disclosure-toggle"
              aria-expanded={transfer}
              onClick={() => setTransfer(!transfer)}
            >
              {t("transfer")} <ChevronRight size={17} aria-hidden />
            </button>
            <Reveal open={transfer} bringIntoView>
              {others.map((member) => (
                <button
                  key={member.user_id}
                  type="button"
                  className="share-row"
                  onClick={() => {
                    ask({
                      title: t("transfer") + " → @" + member.username + "?",
                      label: t("transfer"),
                      run: () => run(() => onTransfer(member.user_id)),
                    });
                  }}
                >
                  <span className="share-name">
                    <strong>{member.display_name}</strong>
                    <small>@{member.username}</small>
                  </span>
                  <ArrowRightLeft size={17} aria-hidden="true" />
                </button>
              ))}
            </Reveal>
          </div>
        )}
        {list.role !== "owner" && (
          <button
            type="button"
            className="secondary danger"
            onClick={() => {
              ask({
                title: t("confirmLeave"),
                label: t("leave"),
                danger: true,
                run: () => run(onLeave),
              });
            }}
          >
            {t("leave")}
          </button>
        )}
      </div>
      {prompt}
    </DialogShell>
  );
}
