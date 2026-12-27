"use client"

import { SquareTerminalIcon } from "lucide-react"
import {
  CollapsibleTool,
  CollapsibleToolContent,
  CollapsibleToolStep,
  CollapsibleToolTrigger,
} from "@/components/tools/collapsible-tool"
import type { BashToolPart } from "@/lib/build-in-tools"
import { stripToolImages } from "@/lib/tool-images"
import { canRunInTerminal, requestTerminal } from "@/react-app/domains/session/terminal/terminal-request"

interface BashToolProps {
  part: BashToolPart
}

export function BashTool({ part }: BashToolProps) {
  return (
    <CollapsibleTool>
      <CollapsibleToolStep className="flex flex-col gap-2">
        <CollapsibleToolTrigger leftIcon={<SquareTerminalIcon className="size-4" />}>
          <span className="flex gap-2">
            <span className="shrink-0">
              {part.input.description}
            </span>
            <span className="opacity-80 truncate grow">
              {part.input.command}
            </span>
          </span>
        </CollapsibleToolTrigger>
        <CollapsibleToolContent className="bg-muted rounded-lg p-2">
          <div className="flex flex-col gap-2 text-xs">
            <div className="flex items-start gap-2">
              <pre className="min-w-0 flex-1">$ {part.input.command}</pre>
              {part.input.command && canRunInTerminal() ? (
                <button
                  type="button"
                  className="shrink-0 rounded px-1.5 font-sans text-studio-muted hover:text-foreground focus-visible:underline"
                  title="Run this again in the project's terminal"
                  onClick={() => requestTerminal({ type: "run", command: part.input.command ?? "" })}
                >
                  Run in terminal
                </button>
              ) : null}
            </div>
            <pre className="opacity-80">{stripToolImages(part.output)}</pre>
          </div>
        </CollapsibleToolContent>
      </CollapsibleToolStep>
    </CollapsibleTool>
  )
}
