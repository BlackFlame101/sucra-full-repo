"use client"

import { useState } from "react"
import { SettingsDialog } from "@/components/settings/SettingsDialog"
import { Button } from "@/components/ui/button"

const titles: Record<string, string> = {
  API_KEY_INVALID: "API key rejected",
  API_KEY_ACCESS_DENIED: "Model access denied",
  API_KEY_QUOTA_EXCEEDED: "Provider quota reached",
  API_RATE_LIMITED: "Provider request limit reached",
  MODEL_UNAVAILABLE: "Selected model unavailable",
  PROVIDER_UNAVAILABLE: "AI service interrupted",
  PROVIDER_REQUEST_FAILED: "Model request failed",
  GROQ_STRUCTURED_OUTPUT_FAILED: "Groq returned an incomplete response",
}

export function isProviderIssue(code?: string): boolean {
  return Boolean(code && Object.hasOwn(titles, code))
}

export function ProviderNotice({ message, code, stage }: { message: string; code?: string; stage?: string }) {
  const [open, setOpen] = useState(false)
  const reason = code ?? message.split(":", 1)[0]
  const known = isProviderIssue(reason)
  const detail = known && message.startsWith(reason + ":") ? message.slice(reason.length + 1).trim() : message
  return (
    <div role="alert" className="my-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-foreground">
      {(stage || known) && <p className="font-semibold">{[stage, known && titles[reason]].filter(Boolean).join(" · ")}</p>}
      <p>{detail}</p>
      {known && reason !== "PROVIDER_UNAVAILABLE" && <>
        <Button className="mt-2" size="sm" variant="outline" onClick={() => setOpen(true)}>Open Settings</Button>
        {open && <SettingsDialog open={open} onOpenChange={setOpen} />}
      </>}
    </div>
  )
}
