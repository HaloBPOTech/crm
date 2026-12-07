"use client"

import { create } from "zustand"
import type { IntakeDraft } from "@/lib/crm"

type SaveState = "idle" | "saving" | "saved" | "error"

type AccountSnapshot = {
  id: string
  intake: IntakeDraft
  statusId: string | null
  assigneeId: string | null
}

type WorkspaceState = {
  verticalId: string | null
  search: string
  statusFilter: string | null
  accountId: string | null
  draft: IntakeDraft
  statusId: string | null
  assigneeId: string | null
  dirty: boolean
  saveState: SaveState
  setVerticalId: (verticalId: string) => void
  setSearch: (search: string) => void
  setStatusFilter: (statusFilter: string | null) => void
  loadAccount: (account: AccountSnapshot) => void
  setField: (key: string, value: IntakeDraft[string]) => void
  moveAnswer: (fromKey: string, toKey: string, value: IntakeDraft[string]) => void
  setStatusId: (statusId: string | null) => void
  setAssigneeId: (assigneeId: string | null) => void
  markSaving: () => void
  markSaved: (snapshot: {
    draft: IntakeDraft
    statusId: string | null
    assigneeId: string | null
  }) => void
  markError: () => void
}

export const useWorkspace = create<WorkspaceState>((set) => ({
  verticalId: null,
  search: "",
  statusFilter: null,
  accountId: null,
  draft: {},
  statusId: null,
  assigneeId: null,
  dirty: false,
  saveState: "idle",
  setVerticalId: (verticalId) =>
    set({ verticalId, search: "", statusFilter: null }),
  setSearch: (search) => set({ search }),
  setStatusFilter: (statusFilter) => set({ statusFilter }),
  loadAccount: (account) =>
    set({
      accountId: account.id,
      draft: account.intake,
      statusId: account.statusId,
      assigneeId: account.assigneeId,
      dirty: false,
      saveState: "saved",
    }),
  setField: (key, value) =>
    set((state) => ({
      draft: { ...state.draft, [key]: value },
      dirty: true,
      saveState: "idle",
    })),
  moveAnswer: (fromKey, toKey, value) =>
    set((state) => {
      if (fromKey === toKey) return state
      const draft = { ...state.draft, [toKey]: value }
      delete draft[fromKey]
      return { draft, dirty: true, saveState: "idle" }
    }),
  setStatusId: (statusId) => set({ statusId, dirty: true, saveState: "idle" }),
  setAssigneeId: (assigneeId) =>
    set({ assigneeId, dirty: true, saveState: "idle" }),
  markSaving: () => set({ saveState: "saving" }),
  markSaved: (snapshot) =>
    set((state) => {
      const same =
        state.draft === snapshot.draft &&
        state.statusId === snapshot.statusId &&
        state.assigneeId === snapshot.assigneeId
      if (!same) return { saveState: "saving" }
      return { dirty: false, saveState: "saved" }
    }),
  markError: () => set({ saveState: "error" }),
}))
