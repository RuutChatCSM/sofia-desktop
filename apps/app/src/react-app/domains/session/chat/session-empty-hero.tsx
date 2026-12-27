/** @jsxImportSource react */
import { useEffect, useState } from "react";
import { ArrowRight, X, Zap } from "lucide-react";

import { DEFAULT_MODEL } from "@/app/constants";
import type { ComposerAttachment } from "@/app/types";
import { useCheckDesktopRestriction } from "@/react-app/domains/cloud/desktop-config-provider";
import { useDenAuth } from "@/react-app/domains/cloud/den-auth-provider";
import {
  getSofiaModelsActionUrl,
  hideSofiaModelsPromo,
  isSofiaModelsPromoHidden,
  sofiaModelsPromoChangedEvent,
  useSofiaModelsPromoEligibility,
} from "@/react-app/domains/cloud/sofia-models-promo";
import { usePlatform } from "@/react-app/kernel/platform";
import { StartHeading } from "./start-heading";
import { StartSuggestions } from "./start-suggestions";
import { NewTaskComposer, type NewTaskComposerContext } from "./new-task-composer";

export type SessionEmptyHeroProps = {
  providerCount: number;
  /** Disable submission while a default workspace is being prepared. */
  busy?: boolean;
  /** Called with the task prompt and attachments; the caller creates the session (and workspace if needed). */
  onRunTask: (prompt: string, attachments: ComposerAttachment[]) => void;
  onOpenProviderAuth?: () => void;
  /** Workspace-scoped wiring for the full composer (skills, agents, models). */
  composer?: NewTaskComposerContext | null;
};

/**
 * Paper "first chat" empty state: the real session composer front and
 * center, with what this project is waiting for below it.
 */
export function SessionEmptyHero(props: SessionEmptyHeroProps) {
  const [localPrompt, setLocalPrompt] = useState("");
  const prompt = props.composer?.draft ?? localPrompt;
  const setPrompt = props.composer?.onDraftChange ?? setLocalPrompt;
  const checkDesktopRestriction = useCheckDesktopRestriction();
  const canAddProviders = !checkDesktopRestriction({ restriction: "allowCustomProviders" });
  const platform = usePlatform();
  const denAuth = useDenAuth();
  const sofiaModelsPromoEligible = useSofiaModelsPromoEligibility();
  const [modelsPromoHidden, setModelsPromoHidden] = useState(isSofiaModelsPromoHidden);

  useEffect(() => {
    const handlePromoChanged = () => setModelsPromoHidden(isSofiaModelsPromoHidden());
    window.addEventListener(sofiaModelsPromoChangedEvent, handlePromoChanged);
    return () => window.removeEventListener(sofiaModelsPromoChangedEvent, handlePromoChanged);
  }, []);

  // Quiet inline lead to Hosted models: replaces the old startup dialog
  // interrupt. Shown only while the session runs on the free starter model
  // (the built-in `engine` provider) and the hosted offering applies.
  const onFreeStarterModel = props.composer?.selectedModel.providerID === DEFAULT_MODEL.providerID;
  const showModelsHint =
    sofiaModelsPromoEligible &&
    !modelsPromoHidden &&
    !props.composer?.sofiaModelsEntitled &&
    onFreeStarterModel;

  const submit = (resolvedPrompt: string, attachments: ComposerAttachment[]) => {
    const trimmedPrompt = resolvedPrompt.trim();
    if (!trimmedPrompt || props.busy) return;
    props.onRunTask(trimmedPrompt, attachments);
  };

  const fillPrompt = (value: string) => {
    setPrompt(value);
    window.dispatchEvent(new Event("sofia:focusPrompt"));
  };

  return (
    <div data-computer-preview-obstacle className="mx-auto w-full max-w-[672px] space-y-4 px-4 sm:px-6">
      <StartHeading />

      <NewTaskComposer
        draft={prompt}
        onDraftChange={setPrompt}
        onRunTask={submit}
        busy={props.busy ?? false}
        context={props.composer ?? null}
      />

      {showModelsHint ? (
        <div
          className="flex items-center justify-center gap-2 text-[12px] text-muted-foreground"
          data-testid="sofia-models-hint"
        >
          <span>Using the free starter model.</span>
          <button
            type="button"
            className="flex items-center gap-1 font-medium text-blue-10 transition-colors hover:text-blue-11"
            onClick={() => platform.openLink(getSofiaModelsActionUrl(denAuth.isSignedIn, "sign-up"))}
          >
            Get frontier models with no API keys
            <ArrowRight className="size-3" />
          </button>
          <button
            type="button"
            className="flex size-5 items-center justify-center rounded text-muted-foreground/70 transition-colors hover:text-foreground"
            onClick={hideSofiaModelsPromo}
            aria-label="Hide Hosted models hint"
          >
            <X className="size-3" />
          </button>
        </div>
      ) : null}

      {!showModelsHint && canAddProviders && props.providerCount === 0 && props.onOpenProviderAuth ? (
        <button
          type="button"
          className="flex w-full items-start gap-3 rounded-xl border border-blue-7/50 bg-blue-2/40 p-3.5 text-left transition-colors hover:bg-blue-3/50"
          onClick={props.onOpenProviderAuth}
        >
          <Zap className="mt-0.5 size-4 shrink-0 text-blue-10" />
          <div>
            <div className="text-[13px] font-medium text-foreground">Connect a model provider</div>
            <div className="mt-0.5 text-[12px] text-muted-foreground">
              Add an API key for Anthropic, OpenAI, Google, or other providers so tasks can run.
            </div>
          </div>
        </button>
      ) : null}

      <StartSuggestions
        client={props.composer?.client ?? null}
        workspaceId={props.composer?.workspaceId ?? null}
        onPrompt={fillPrompt}
        onOpenTask={props.composer?.onOpenTask}
        onOpenExtensions={props.composer?.onOpenSettingsSection ? () => props.composer?.onOpenSettingsSection?.("mcps") : undefined}
        className="pt-2"
      />
    </div>
  );
}
