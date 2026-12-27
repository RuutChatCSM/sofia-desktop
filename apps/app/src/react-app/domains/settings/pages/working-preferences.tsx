/** @jsxImportSource react */
import { useEffect, useState } from "react";

import type { DelegationMode, SofiaServerClient } from "@/app/lib/sofia-server";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/components/ui/sonner";
import { useFollowUpPreference, type FollowUpMode } from "@/react-app/domains/session/surface/composer/follow-up-preference";
import {
  LayoutSection,
  LayoutSectionDescription,
  LayoutSectionHeader,
  LayoutSectionItem,
  LayoutSectionItemDescription,
  LayoutSectionItemHeader,
  LayoutSectionItemHeaderActions,
  LayoutSectionItemTitle,
  LayoutSectionTitle,
} from "../settings-layout";

const FOLLOW_UPS: { value: FollowUpMode; label: string }[] = [
  { value: "steer", label: "Send right away" },
  { value: "queue", label: "Wait until it finishes" },
];
const DELEGATION: { value: DelegationMode; label: string }[] = [
  { value: "auto", label: "Automatic" },
  { value: "asked", label: "Only when I ask" },
  { value: "off", label: "Off" },
];

function Choice<T extends string>({ title, description, value, options, disabled, onChange }: {
  title: string;
  description: string;
  value: T | null;
  options: { value: T; label: string }[];
  disabled?: boolean;
  onChange: (value: T) => void;
}) {
  return (
    <LayoutSectionItem>
      <LayoutSectionItemHeader>
        <LayoutSectionItemTitle>{title}</LayoutSectionItemTitle>
        <LayoutSectionItemDescription>{description}</LayoutSectionItemDescription>
        <LayoutSectionItemHeaderActions>
          <div className="w-52 max-w-full">
            <Select value={value} items={options} disabled={disabled} onValueChange={(next) => {
              const option = options.find((entry) => entry.value === next);
              if (option) onChange(option.value);
            }}>
              <SelectTrigger className="w-full" aria-label={title}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectGroup>{options.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectGroup>
              </SelectContent>
            </Select>
          </div>
        </LayoutSectionItemHeaderActions>
      </LayoutSectionItemHeader>
    </LayoutSectionItem>
  );
}

/** How Sofia behaves in the middle of a task. */
export function WorkingPreferences({ client }: { client: SofiaServerClient | null }) {
  const followUp = useFollowUpPreference();
  const [delegation, setDelegation] = useState<DelegationMode | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void client?.getDelegation().then(({ mode }) => { if (!cancelled) setDelegation(mode); }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [client]);

  const changeDelegation = async (mode: DelegationMode) => {
    if (!client) return;
    const previous = delegation;
    setDelegation(mode);
    setSaving(true);
    try {
      setDelegation((await client.setDelegation(mode)).mode);
    } catch (error) {
      setDelegation(previous);
      toast.error("Couldn’t change that", { description: error instanceof Error ? error.message : undefined });
    } finally {
      setSaving(false);
    }
  };

  return (
    <LayoutSection>
      <LayoutSectionHeader>
        <LayoutSectionTitle>While Sofia works</LayoutSectionTitle>
        <LayoutSectionDescription>How it splits up work, and what happens when you write in the middle of a task.</LayoutSectionDescription>
      </LayoutSectionHeader>
      <Choice
        title="Subagents"
        description="Automatic lets Sofia hand separate parts of a task to subagents when that helps. Applies from the next message."
        value={delegation}
        options={DELEGATION}
        disabled={!client || delegation === null || saving}
        onChange={(mode) => void changeDelegation(mode)}
      />
      <Choice
        title="Follow-up messages"
        description="What Enter does while Sofia is working. Cmd/Ctrl+Shift+Enter always does the other one."
        value={followUp.mode}
        options={FOLLOW_UPS}
        onChange={followUp.setMode}
      />
    </LayoutSection>
  );
}
