'use client';
/**
 * App-wide UI bus for the admin assistant, global search and tutorials.
 * Any component can open the AI panel (optionally with a prompt to send, or a
 * tutorial to walk the user through), open the search palette, or start a tutorial.
 */
import { create } from 'zustand';

export type AssistantOpenRequest = {
  /** Text to send immediately as the user's message. */
  prompt?: string;
  /** Tutorial the user wants step-by-step help with (see src/lib/tutorials). */
  tutorialId?: string;
};

type BusState = {
  assistantOpen: boolean;
  assistantRequest: (AssistantOpenRequest & { nonce: number }) | null;
  searchOpen: boolean;
  helpOpen: boolean;
  /** Tutorial currently being played as an on-page guided tour. */
  activeTour: { tutorialId: string; step: number } | null;
  openAssistant: (req?: AssistantOpenRequest) => void;
  closeAssistant: () => void;
  consumeAssistantRequest: () => void;
  setSearchOpen: (open: boolean) => void;
  setHelpOpen: (open: boolean) => void;
  startTour: (tutorialId: string, step?: number) => void;
  setTourStep: (step: number) => void;
  endTour: () => void;
};

export const useAssistantBus = create<BusState>((set) => ({
  assistantOpen: false,
  assistantRequest: null,
  searchOpen: false,
  helpOpen: false,
  activeTour: null,
  openAssistant: (req) => set({ assistantOpen: true, searchOpen: false, assistantRequest: req && (req.prompt || req.tutorialId) ? { ...req, nonce: Date.now() } : null }),
  closeAssistant: () => set({ assistantOpen: false }),
  consumeAssistantRequest: () => set({ assistantRequest: null }),
  setSearchOpen: (open) => set({ searchOpen: open }),
  setHelpOpen: (open) => set({ helpOpen: open }),
  startTour: (tutorialId, step = 0) => set({ activeTour: { tutorialId, step }, helpOpen: false, searchOpen: false }),
  setTourStep: (step) => set((s) => (s.activeTour ? { activeTour: { ...s.activeTour, step } } : {})),
  endTour: () => set({ activeTour: null }),
}));
