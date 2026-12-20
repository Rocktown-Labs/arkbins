import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";

import type { AdminOrder } from "../lib/admin-store";
import type { FamilyMember } from "../lib/bins";
import {
  MEMBER_PALETTE,
  getPresetForOrderSize,
  makeMemberInitials,
} from "../lib/move-store";
import type { OrderMoveWorkspace } from "../lib/move-store";

interface MoveSetupWizardProps {
  order: Pick<
    AdminOrder,
    "binsRequested" | "packageName" | "includeDonationBin" | "reference"
  >;
  workspace: OrderMoveWorkspace;
  onComplete: (next: OrderMoveWorkspace) => void;
  onSkip: () => void;
  onCopyInvite: () => void;
}

const QUICK_HELPER_SUGGESTIONS: {
  label: string;
  name: string;
  isChild?: boolean;
}[] = [
  { label: "Partner", name: "Partner" },
  { label: "Child (no phone)", name: "Child", isChild: true },
  { label: "Mom", name: "Mom" },
  { label: "Dad", name: "Dad" },
  { label: "Roommate", name: "Roommate" },
];

const makePossessiveRoom = (name: string): string => {
  const clean = name.trim();
  if (!clean) {
    return "";
  }
  const [first] = clean.split(/\s+/u);
  return first.toLowerCase().endsWith("s")
    ? `${first}' Room`
    : `${first}'s Room`;
};

export const MoveSetupWizard = ({
  order,
  workspace,
  onComplete,
  onSkip,
}: MoveSetupWizardProps) => {
  const defaultPack = useMemo(
    () => getPresetForOrderSize(order.binsRequested, order.packageName),
    [order.binsRequested, order.packageName]
  );

  const [step, setStep] = useState<1 | 2>(1);
  const [members, setMembers] = useState<FamilyMember[]>(workspace.members);
  const [helperName, setHelperName] = useState("");
  const [helperContact, setHelperContact] = useState("");
  const [showAddForm, setShowAddForm] = useState(workspace.members.length <= 1);

  const [selectedRooms, setSelectedRooms] = useState<string[]>(() => {
    if (!workspace.onboardingComplete) {
      return [...defaultPack.rooms];
    }
    const existing = workspace.rooms.filter(
      (r) => r.toLowerCase() !== "donations"
    );
    return existing.length > 0 ? existing : [...defaultPack.rooms];
  });
  const [customRoom, setCustomRoom] = useState("");
  const sheetTopRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (step === 2) {
      sheetTopRef.current?.focus();
    }
    window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
    sheetTopRef.current?.scrollIntoView({
      block: "start",
      behavior: "instant" as ScrollBehavior,
    });
  }, [step]);

  // Auto-suggest personal bedrooms for named helpers added in Step 1
  const suggestedHelperRooms = useMemo(() => {
    const generic = new Set(["partner", "mom", "dad", "roommate", "child"]);
    return members
      .slice(1)
      .filter(
        (m) =>
          !generic.has(
            m.name
              .trim()
              .toLowerCase()
              .replace(/\s+\d+$/u, "")
          )
      )
      .map((m) => ({
        memberId: m.id,
        memberName: m.name,
        roomName: makePossessiveRoom(m.name),
      }))
      .filter((item) => Boolean(item.roomName));
  }, [members]);

  const addMemberByName = (
    rawName: string,
    rawContact = "",
    isChild = false
  ) => {
    let clean = rawName.trim().slice(0, 24);
    if (!clean) {
      return;
    }
    if (isChild && clean.toLowerCase() === "child") {
      const existingChildren = members.filter((m) =>
        m.name.toLowerCase().startsWith("child")
      ).length;
      clean =
        existingChildren === 0 ? "Child" : `Child ${existingChildren + 1}`;
    } else if (
      members.some((m) => m.name.toLowerCase() === clean.toLowerCase())
    ) {
      setHelperName("");
      setHelperContact("");
      return;
    }
    const cleanContact = isChild ? "" : rawContact.trim().slice(0, 64);
    const inviteChannel = cleanContact.includes("@") ? "email" : "sms";
    const id = `${clean.toLowerCase().replaceAll(/[^a-z0-9]/gu, "") || "helper"}-${Date.now().toString().slice(-3)}`;
    setMembers((prev) => [
      ...prev,
      {
        id,
        name: clean,
        initials: makeMemberInitials(clean),
        accent: MEMBER_PALETTE[prev.length % MEMBER_PALETTE.length],
        contact: cleanContact || undefined,
        inviteChannel,
        inviteStatus: "local",
      },
    ]);
    setHelperName("");
    setHelperContact("");
    setShowAddForm(false);
  };

  const handleAddHelperSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    addMemberByName(helperName, helperContact);
  };

  const handleRemoveMember = (id: string) => {
    if (members.length <= 1) {
      return;
    }
    setMembers((prev) => prev.filter((m) => m.id !== id));
  };

  const handleRenameRoom = (index: number, nextValue: string) => {
    setSelectedRooms((prev) =>
      prev.map((r, i) => (i === index ? nextValue.slice(0, 28) : r))
    );
  };

  const handleRemoveRoom = (index: number) => {
    setSelectedRooms((prev) => prev.filter((_, i) => i !== index));
  };

  const addRoomByName = (roomName: string) => {
    const clean = roomName.trim().slice(0, 28);
    if (!clean) {
      return;
    }
    if (!selectedRooms.some((r) => r.toLowerCase() === clean.toLowerCase())) {
      setSelectedRooms((prev) => [...prev, clean]);
    }
  };

  const handleAddCustomRoom = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    addRoomByName(customRoom);
    setCustomRoom("");
  };

  const handleFinish = () => {
    const cleaned = selectedRooms.map((r) => r.trim()).filter(Boolean);
    const uniqueRooms = [...new Set(cleaned)];
    const finalRooms =
      uniqueRooms.length > 0 ? uniqueRooms : [...defaultPack.rooms];
    if (
      order.includeDonationBin &&
      !finalRooms.some((r) => r.toLowerCase() === "donations")
    ) {
      finalRooms.push("Donations");
    }

    onComplete({
      ...workspace,
      members,
      rooms: finalRooms,
      onboardingComplete: true,
    });
  };

  const unusedHelperRooms = suggestedHelperRooms.filter(
    (h) =>
      !selectedRooms.some((r) => r.toLowerCase() === h.roomName.toLowerCase())
  );

  return (
    <section
      ref={sheetTopRef}
      className="move-setup-isolated"
      aria-label="Set up your move"
    >
      <header className="move-setup-topbar">
        <div className="move-setup-brand">
          <img
            src="/assets/arkbins-tote-mark.svg"
            alt=""
            width={24}
            height={21}
            aria-hidden="true"
          />
          <span>
            <strong>{order.reference}</strong> · {order.binsRequested} totes
          </span>
        </div>
        <button type="button" className="move-setup-skip-btn" onClick={onSkip}>
          Skip for now
        </button>
      </header>

      <div className="move-setup-thin-progress" aria-hidden="true">
        <div
          className="move-setup-thin-progress-fill"
          style={{ width: step === 1 ? "50%" : "100%" }}
        />
      </div>

      <div className="move-setup-sheet">
        {step === 1 ? (
          <div className="move-setup-stage" key="step-1">
            <div className="move-setup-intro">
              <span className="move-setup-step-kicker">
                1 of 2 · Family &amp; Helpers
              </span>
              <h1>Who&apos;s helping pack?</h1>
              <p>Contact details are optional. No invitations will be sent.</p>
            </div>

            <div className="move-setup-member-stack">
              {members.map((m, idx) => (
                <div key={m.id} className="move-setup-member-row">
                  <span
                    className="member-dot"
                    style={{ background: m.accent }}
                    aria-hidden="true"
                  >
                    {m.initials}
                  </span>
                  <div className="move-setup-member-meta">
                    <strong>{m.name}</strong>
                    <small>
                      {idx === 0 ? "Order owner" : m.contact || "Label only"}
                    </small>
                  </div>
                  {idx === 0 ? (
                    <span className="move-setup-you-tag">You</span>
                  ) : (
                    <button
                      type="button"
                      className="move-setup-remove-btn"
                      aria-label={`Remove ${m.name}`}
                      onClick={() => handleRemoveMember(m.id)}
                    >
                      ×
                    </button>
                  )}
                </div>
              ))}
            </div>

            {showAddForm ? (
              <form
                className="move-setup-add-card"
                onSubmit={handleAddHelperSubmit}
              >
                <div className="move-setup-field">
                  <label htmlFor="setup-helper-name">Name</label>
                  <input
                    id="setup-helper-name"
                    type="text"
                    enterKeyHint="next"
                    autoComplete="off"
                    value={helperName}
                    onChange={(e) => setHelperName(e.target.value)}
                    placeholder="e.g. Jordan, Sam, Alex"
                    aria-label="Helper name"
                  />
                </div>
                <div className="move-setup-field">
                  <label htmlFor="setup-helper-contact">
                    Phone or email{" "}
                    <span className="muted-inline">(optional)</span>
                  </label>
                  <input
                    id="setup-helper-contact"
                    type="text"
                    enterKeyHint="done"
                    autoComplete="off"
                    value={helperContact}
                    onChange={(e) => setHelperContact(e.target.value)}
                    placeholder="(501) 555-0199 or email — blank for kids"
                    aria-label="Helper phone or email"
                  />
                </div>
                <button
                  type="submit"
                  className="btn btn-outline-clean btn-block"
                  disabled={!helperName.trim()}
                >
                  + Add Person
                </button>
              </form>
            ) : (
              <button
                type="button"
                className="btn btn-outline-clean btn-block move-setup-reveal-btn"
                onClick={() => setShowAddForm(true)}
              >
                + Add another person
              </button>
            )}

            <div className="move-setup-quick-row">
              <span className="muted-inline">Quick add:</span>
              {QUICK_HELPER_SUGGESTIONS.filter(
                (s) =>
                  s.isChild ||
                  !members.some(
                    (m) => m.name.toLowerCase() === s.name.toLowerCase()
                  )
              ).map((suggestion) => (
                <button
                  key={suggestion.label}
                  type="button"
                  className="quick-chip-btn"
                  onClick={() =>
                    addMemberByName(
                      suggestion.name,
                      "",
                      Boolean(suggestion.isChild)
                    )
                  }
                >
                  + {suggestion.label}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="move-setup-stage" key="step-2">
            <div className="move-setup-intro">
              <span className="move-setup-step-kicker">
                2 of 2 · Rooms · {defaultPack.label} ({order.binsRequested}{" "}
                totes)
              </span>
              <h1>Your rooms</h1>
              <p>
                Tap any room to rename it, or remove the ones you don&apos;t
                need.
              </p>
            </div>

            {unusedHelperRooms.length > 0 && (
              <div className="move-setup-quick-row">
                <span className="muted-inline">Add bedroom:</span>
                {unusedHelperRooms.map(({ memberId, roomName }) => (
                  <button
                    key={memberId}
                    type="button"
                    className="quick-chip-btn"
                    onClick={() => addRoomByName(roomName)}
                  >
                    + {roomName}
                  </button>
                ))}
              </div>
            )}

            <ul className="move-setup-room-list" aria-label="Selected rooms">
              {selectedRooms.map((room, idx) => (
                <li key={idx} className="move-setup-room-row">
                  <input
                    type="text"
                    className="move-setup-room-input"
                    value={room}
                    aria-label={`Room ${idx + 1} name`}
                    onChange={(e) => handleRenameRoom(idx, e.target.value)}
                  />
                  <button
                    type="button"
                    className="move-setup-remove-btn"
                    aria-label={`Remove ${room || `Room ${idx + 1}`}`}
                    onClick={() => handleRemoveRoom(idx)}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>

            <form
              className="move-setup-inline-form"
              onSubmit={handleAddCustomRoom}
            >
              <input
                type="text"
                enterKeyHint="done"
                value={customRoom}
                onChange={(e) => setCustomRoom(e.target.value)}
                placeholder="Add another room (e.g. Playroom, Nursery, Attic)"
                aria-label="Custom room name"
              />
              <button
                type="submit"
                className="btn btn-outline-clean btn-sm"
                disabled={!customRoom.trim()}
              >
                + Add
              </button>
            </form>

            {order.includeDonationBin && (
              <p className="field-hint">
                Your free red-lid donation bin automatically gets its own{" "}
                <strong>Donations</strong> folder.
              </p>
            )}
          </div>
        )}
      </div>

      <footer className="move-setup-sticky-footer">
        <div className="move-setup-sticky-inner">
          {step === 1 ? (
            <button
              type="button"
              className="btn btn-primary btn-lg btn-block"
              onClick={() => setStep(2)}
            >
              Next: Choose Rooms →
            </button>
          ) : (
            <div className="move-setup-sticky-two">
              <button
                type="button"
                className="btn btn-outline-clean btn-lg"
                onClick={() => setStep(1)}
              >
                ← Back
              </button>
              <button
                type="button"
                className="btn btn-primary btn-lg"
                onClick={handleFinish}
              >
                Finish Setup ({selectedRooms.length} rooms) →
              </button>
            </div>
          )}
        </div>
      </footer>
    </section>
  );
};
