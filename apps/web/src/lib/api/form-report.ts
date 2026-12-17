export type FormSyncLine = { label: string; value?: string; reason?: string }

export type FormConfirmReport = {
  ready: boolean
  title: string
  summary: string
  syncNote: string
  written: { label: string; value: string }[]
  skipped: { label: string; reason: string }[]
  missing: { key: string; label: string; message: string }[]
}

export function formConfirmReport(input: {
  syncOk: boolean
  syncNote: string
  written: { label: string; value: string }[]
  skipped: { label: string; reason: string }[]
  missing: { key: string; label: string; message: string }[]
}): FormConfirmReport {
  const ready = input.syncOk && input.missing.length === 0
  return {
    ready,
    title: ready ? "Form is complete" : "Form is not complete",
    summary: ready
      ? "The sync finished and every required field is filled."
      : input.syncOk
        ? "Fill the required fields, then confirm again."
        : input.syncNote,
    syncNote: input.syncNote,
    written: input.written,
    skipped: input.skipped,
    missing: input.missing,
  }
}
