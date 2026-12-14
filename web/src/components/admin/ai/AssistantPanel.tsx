'use client';
/**
 * Admin AI assistant panel.
 *
 * Open state comes from the assistant bus (src/lib/assistantBus.ts) — any component
 * can call `useAssistantBus.getState().openAssistant({ prompt?, tutorialId? })`. A
 * request with a prompt starts a new chat and sends it; one with a tutorialId
 * starts an interactive step-by-step walkthrough of that tutorial. The legacy
 * `isOpen` / `onClose` props still work (they are OR-ed with the bus).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'framer-motion';
import {
  BarChart3, BookOpen, History, Maximize2, MessageSquarePlus, Minimize2, Search, Send, Square, Wand2, X,
} from 'lucide-react';
import toast from 'react-hot-toast';
import api from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useAssistantBus } from '@/lib/assistantBus';
import { getTutorial } from '@/lib/tutorials';
import ConversationList from './ConversationList';
import MessageBubble, { AssistantAvatar } from './MessageBubble';
import { AssistantBlock, ConversationDetail, StoredMessage, UiMessage, WelcomeSuggestions } from './types';
import { Skeleton } from '@/components/ui/Loaders';

const API_URL = process.env.NEXT_PUBLIC_API_URL || '';

interface AssistantPanelProps {
  /** Optional: controlled open state (OR-ed with the assistant bus). */
  isOpen?: boolean;
  /** Optional: called on close (the bus is closed too). */
  onClose?: () => void;
}

function parseSseFrame(frame: string): { event: string; data: any } | null {
  let event = 'message';
  let dataLine = '';
  for (const line of frame.split('\n')) {
    if (line.startsWith('event:')) event = line.slice(6).trim();
    else if (line.startsWith('data:')) dataLine += line.slice(5).trim();
  }
  if (!dataLine) return null;
  try {
    return { event, data: JSON.parse(dataLine) };
  } catch {
    return null;
  }
}

/** Rebuilds the {blocks: [...]} shape the live SSE stream builds from a conversation's persisted rows. */
function messagesToUi(stored: StoredMessage[]): UiMessage[] {
  const result: UiMessage[] = [];
  let acc: AssistantBlock[] = [];
  let accId = '';

  function flush() {
    if (acc.length > 0) result.push({ id: accId, role: 'ASSISTANT', blocks: acc, complete: true });
    acc = [];
    accId = '';
  }

  for (const m of stored) {
    if (m.role === 'SYSTEM') continue;
    if (m.role === 'USER') {
      flush();
      result.push({ id: m.id, role: 'USER', content: m.content || '' });
    } else if (m.role === 'ASSISTANT') {
      if (!accId) accId = m.id;
      if (m.content) acc.push({ type: 'text', content: m.content });
    } else if (m.role === 'TOOL') {
      if (m.toolName === 'loadMoreTools') continue; // internal routing step, nothing to show
      if (!accId) accId = m.id;
      const s: any = m.structured || {};
      acc.push({
        type: 'tool_result',
        result: { name: m.toolName || '', summary: s.summary || m.content || '', table: s.table, chart: s.chart, pendingAction: s.pendingAction, guide: s.guide },
      });
    }
  }
  flush();
  return result;
}

const SPRING = { type: 'spring' as const, stiffness: 380, damping: 34 };

const GROUPS: { key: keyof WelcomeSuggestions['groups']; label: string; icon: any }[] = [
  { key: 'ask', label: 'Ask', icon: Search },
  { key: 'report', label: 'Report', icon: BarChart3 },
  { key: 'automate', label: 'Automate', icon: Wand2 },
  { key: 'learn', label: 'Learn', icon: BookOpen },
];

function pageTitle() {
  if (typeof document === 'undefined') return '';
  const h1 = document.querySelector('main h1')?.textContent?.trim();
  return (h1 || document.title || '').replace(/\s*[|·–-]\s*Al Khadim.*$/i, '').slice(0, 120);
}

export default function AssistantPanel({ isOpen: isOpenProp, onClose }: AssistantPanelProps = {}) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const pathname = usePathname();
  const busOpen = useAssistantBus((s) => s.assistantOpen);
  const request = useAssistantBus((s) => s.assistantRequest);
  const isOpen = !!isOpenProp || busOpen;

  const [view, setView] = useState<'list' | 'chat'>('chat');
  const [fullscreen, setFullscreen] = useState(false);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [conversationTitle, setConversationTitle] = useState<string | null>(null);
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [loadingConversation, setLoadingConversation] = useState(false);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);

  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  // Latest conversation id for the send function (requests can arrive before a re-render).
  const convRef = useRef<string | null>(null);
  convRef.current = conversationId;

  const close = useCallback(() => {
    onClose?.();
    useAssistantBus.getState().closeAssistant();
  }, [onClose]);

  const { data: welcome, isLoading: welcomeLoading } = useQuery<WelcomeSuggestions>({
    queryKey: ['ai-assistant-suggestions', user?.id],
    queryFn: async () => (await api.get('/ai-assistant/suggestions')).data,
    enabled: isOpen && !!user,
    staleTime: 5 * 60_000,
  });

  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    if (isOpen) document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [isOpen, close]);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages]);

  useEffect(() => {
    if (!isOpen) setFullscreen(false);
    else if (view === 'chat') setTimeout(() => inputRef.current?.focus(), 250);
  }, [isOpen, view]);

  // Auto-grow the textarea.
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [input]);

  function resetChat() {
    abortRef.current?.abort();
    setConversationId(null);
    convRef.current = null;
    setConversationTitle(null);
    setMessages([]);
    setView('chat');
  }

  async function handleSelectConversation(id: string) {
    setView('chat');
    setConversationId(id);
    setLoadingConversation(true);
    try {
      const { data } = await api.get<ConversationDetail>(`/ai-assistant/conversations/${id}`);
      setConversationTitle(data.title);
      setMessages(messagesToUi(data.messages));
    } catch {
      toast.error('Failed to load conversation');
      setView('list');
    } finally {
      setLoadingConversation(false);
    }
  }

  const handleSend = useCallback(async (override?: string, opts: { tutorialId?: string; fresh?: boolean } = {}) => {
    const text = (override ?? input).trim();
    if (!text || sending) return;
    if (override === undefined) setInput('');
    setSending(true);

    const currentId = opts.fresh ? null : convRef.current;
    const isNewConversation = !currentId;
    const userMsg: UiMessage = { id: `u-${Date.now()}`, role: 'USER', content: text };
    const assistantId = `a-${Date.now()}`;
    const assistantMsg: UiMessage = { id: assistantId, role: 'ASSISTANT', blocks: [], pending: true, activity: [] };
    setMessages((prev) => [...(opts.fresh ? [] : prev), userMsg, assistantMsg]);
    if (isNewConversation) setConversationTitle(text.slice(0, 80));

    function updateAssistant(updater: (m: UiMessage) => UiMessage) {
      setMessages((prev) => prev.map((m) => (m.id === assistantId ? updater(m) : m)));
    }

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const token = typeof window !== 'undefined' ? localStorage.getItem('accessToken') : null;
      const res = await fetch(`${API_URL}/api/ai-assistant/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          conversationId: currentId || undefined,
          message: text,
          context: { pathname: pathname || '', pageTitle: pageTitle() },
          ...(opts.tutorialId && { tutorialId: opts.tutorialId }),
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        let errMsg = 'AI assistant error';
        try {
          const body = await res.json();
          if (body?.error) errMsg = body.error;
        } catch {
          /* non-JSON error body, keep default */
        }
        toast.error(errMsg);
        updateAssistant((m) => ({ ...m, pending: false, error: errMsg, complete: true }));
        return;
      }

      const reader = res.body?.getReader();
      if (!reader) throw new Error('No response stream');
      const decoder = new TextDecoder();
      let buffer = '';

      // Text deltas arrive token by token; batch them into one state update per
      // animation frame so long answers don't re-render (and re-parse Markdown) per token.
      let pendingText = '';
      let raf = 0;
      const flushText = () => {
        if (raf) { cancelAnimationFrame(raf); raf = 0; }
        if (!pendingText) return;
        const chunk = pendingText;
        pendingText = '';
        updateAssistant((m) => {
          const blocks = [...(m.blocks || [])];
          const last = blocks[blocks.length - 1];
          if (last && last.type === 'text') {
            blocks[blocks.length - 1] = { type: 'text', content: last.content + chunk };
          } else {
            blocks.push({ type: 'text', content: chunk });
          }
          return { ...m, blocks, pending: false };
        });
      };
      const cleanup = () => flushText();
      controller.signal.addEventListener('abort', cleanup, { once: true });

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const frames = buffer.split('\n\n');
        buffer = frames.pop() || '';

        for (const frame of frames) {
          const parsed = parseSseFrame(frame);
          if (!parsed) continue;
          const { event, data } = parsed;
          if (event === 'delta') {
            if (data.content) {
              pendingText += data.content;
              if (!raf) raf = requestAnimationFrame(flushText);
            }
            continue;
          }
          flushText(); // keep text and tool blocks in arrival order

          if (event === 'start' && data.conversationId) {
            convRef.current = data.conversationId;
            setConversationId(data.conversationId);
          } else if (event === 'tool_start') {
            updateAssistant((m) => ({ ...m, pending: true, activity: [...(m.activity || []), { id: data.id, name: data.name, label: data.label }] }));
          } else if (event === 'tool_result') {
            updateAssistant((m) => ({
              ...m,
              blocks: [...(m.blocks || []), { type: 'tool_result', result: data }],
              activity: (m.activity || []).map((a) => (a.id === data.id ? { ...a, done: true } : a)),
            }));
          } else if (event === 'done') {
            if (data.conversationId) {
              convRef.current = data.conversationId;
              setConversationId(data.conversationId);
            }
            updateAssistant((m) => ({
              ...m,
              pending: false,
              complete: true,
              activity: (m.activity || []).map((a) => ({ ...a, done: true })),
              quickActions: Array.isArray(data.quickActions) ? data.quickActions : undefined,
            }));
            qc.invalidateQueries({ queryKey: ['ai-assistant-conversations'] });
          } else if (event === 'error') {
            updateAssistant((m) => ({ ...m, pending: false, complete: true, error: data.error || 'AI assistant error' }));
          }
        }
      }
      flushText();
      // Stream ended without `done` (e.g. stopped server-side).
      updateAssistant((m) => (m.complete ? m : { ...m, pending: false, complete: true, activity: (m.activity || []).map((a) => ({ ...a, done: true })) }));
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        updateAssistant((m) => ({
          ...m, pending: false, complete: true,
          activity: (m.activity || []).map((a) => ({ ...a, done: true })),
          blocks: [...(m.blocks || []), { type: 'text', content: '_Stopped._' }],
        }));
        qc.invalidateQueries({ queryKey: ['ai-assistant-conversations'] });
      } else {
        updateAssistant((m) => ({ ...m, pending: false, complete: true, error: 'Connection lost. Please try again.' }));
      }
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setSending(false);
    }
  }, [input, sending, pathname, qc]);

  function stop() {
    abortRef.current?.abort();
  }

  // Requests from the bus: a prompt to send, or a tutorial to walk through — always in a fresh chat.
  useEffect(() => {
    if (!isOpen || !request || sending) return;
    const req = request;
    useAssistantBus.getState().consumeAssistantRequest();
    setView('chat');
    setConversationId(null);
    convRef.current = null;
    if (req.tutorialId) {
      const t = getTutorial(req.tutorialId);
      const text = req.prompt || `Walk me through “${t?.title || req.tutorialId}” step by step.`;
      void handleSend(text, { tutorialId: req.tutorialId, fresh: true });
    } else if (req.prompt) {
      void handleSend(req.prompt, { fresh: true });
    }
  }, [isOpen, request, sending, handleSend]);

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      handleSend();
    }
  }

  const firstName = (user?.name || '').split(' ')[0];
  const groups = welcome?.groups;

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          <motion.div
            key="backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
            className="fixed inset-0 bg-primary-400/25 backdrop-blur-[2px] z-40"
            onClick={close}
          />

          <motion.div
            key="panel"
            role="dialog"
            aria-label="AI assistant"
            initial={{ opacity: 0, x: 60, scale: 0.98 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={{ opacity: 0, x: 60, scale: 0.98 }}
            transition={SPRING}
            style={{ paddingTop: 'env(safe-area-inset-top)' }}
            className={`fixed z-50 flex flex-col overflow-hidden bg-[#FBFAF7]/95 backdrop-blur-2xl border border-white/70 shadow-[0_10px_50px_rgba(16,38,56,0.22)] transition-[inset,border-radius] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] ${
              fullscreen
                ? 'inset-0 sm:inset-6 rounded-none sm:rounded-[28px]'
                : 'inset-0 sm:inset-y-0 sm:right-0 sm:left-auto w-full sm:w-[460px] rounded-none sm:rounded-l-[28px]'
            }`}
          >
            {/* Decorative gold / navy glow — purely visual, clipped by overflow-hidden */}
            <div className="pointer-events-none absolute -top-28 -right-20 w-80 h-80 rounded-full bg-gradient-to-br from-[#C3A16A]/25 via-[#E9DCC3]/20 to-transparent blur-3xl" />
            <div className="pointer-events-none absolute -bottom-32 -left-24 w-80 h-80 rounded-full bg-gradient-to-tr from-primary-400/10 via-[#C3A16A]/10 to-transparent blur-3xl" />

            {/* Header */}
            <div className="relative flex items-center justify-between gap-2 px-4 py-3 border-b border-[#EFE9DD] shrink-0 bg-white/60 backdrop-blur-sm">
              <div className="flex items-center gap-2.5 min-w-0">
                <motion.div className="relative" whileHover={{ scale: 1.06 }}>
                  <motion.div
                    className="absolute -inset-1 rounded-xl bg-[#C3A16A]/35 blur-md"
                    animate={{ opacity: sending ? [0.4, 0.9, 0.4] : 0.45 }}
                    transition={{ duration: 1.6, repeat: sending ? Infinity : 0 }}
                  />
                  <div className="relative"><AssistantAvatar size={30} /></div>
                </motion.div>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-primary-400 truncate leading-tight">
                    {view === 'chat' ? conversationTitle || 'AI Assistant' : 'Conversations'}
                  </h3>
                  <p className="text-[10px] text-[#A88450] font-medium tracking-wide">{sending ? 'Working…' : 'Al Khadim AI · uses your permissions'}</p>
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  onClick={resetChat}
                  className="w-8 h-8 rounded-lg flex items-center justify-center text-gray-500 hover:bg-[#F7F5F0] hover:text-primary-400 transition-colors"
                  title="New chat" aria-label="New chat"
                >
                  <MessageSquarePlus size={15} />
                </button>
                <button
                  onClick={() => setView((v) => (v === 'list' ? 'chat' : 'list'))}
                  className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors ${view === 'list' ? 'bg-primary-400 text-white' : 'text-gray-500 hover:bg-[#F7F5F0] hover:text-primary-400'}`}
                  title="History" aria-label="Conversation history"
                >
                  <History size={15} />
                </button>
                <button
                  onClick={() => setFullscreen((v) => !v)}
                  className="hidden sm:flex w-8 h-8 rounded-lg items-center justify-center text-gray-500 hover:bg-[#F7F5F0] hover:text-primary-400 transition-colors"
                  title={fullscreen ? 'Exit full screen' : 'Full screen'}
                >
                  {fullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
                </button>
                <button
                  onClick={close}
                  className="w-8 h-8 rounded-lg flex items-center justify-center text-gray-500 hover:bg-[#F7F5F0] hover:text-primary-400 transition-colors"
                  title="Close (Esc)" aria-label="Close assistant"
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            <div className="relative flex-1 flex flex-col min-h-0">
              <div className={`flex-1 flex flex-col min-h-0 w-full mx-auto ${fullscreen ? 'max-w-3xl' : ''}`}>
                {view === 'list' ? (
                  <ConversationList onSelect={handleSelectConversation} onNew={resetChat} />
                ) : (
                  <div className="flex-1 flex flex-col min-h-0">
                    <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-4 space-y-4 overscroll-contain">
                      {loadingConversation ? (
                        <div className="space-y-4 pt-1" role="status" aria-label="Loading conversation">
                          {[0, 1, 2].map((i) => (
                            <div key={i} className="space-y-4">
                              <div className="flex justify-end"><Skeleton className="h-9 rounded-2xl rounded-br-md" style={{ width: `${45 + i * 9}%` }} /></div>
                              <div className="flex items-start gap-2">
                                <Skeleton className="w-7 h-7 rounded-full shrink-0" />
                                <div className="flex-1 space-y-2 pt-1">
                                  <Skeleton className="h-3 w-11/12" /><Skeleton className="h-3 w-4/5" /><Skeleton className="h-3 w-1/2" />
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : messages.length === 0 ? (
                        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="flex flex-col gap-4 pt-2">
                          <div className="flex flex-col items-center text-center gap-2 px-4">
                            <div className="relative">
                              <motion.div
                                className="absolute -inset-2 rounded-2xl bg-gradient-to-tr from-[#C3A16A]/40 to-[#E9DCC3]/30 blur-lg"
                                animate={{ opacity: [0.5, 0.9, 0.5] }}
                                transition={{ duration: 3, repeat: Infinity }}
                              />
                              <div className="relative"><AssistantAvatar size={46} /></div>
                            </div>
                            <p className="text-base font-bold text-primary-400 mt-1">{firstName ? `Hi ${firstName}, how can I help?` : 'How can I help?'}</p>
                            <p className="text-xs text-gray-500 max-w-[300px]">
                              Ask about your data, build a report or chart, learn how to do something step by step
                              {welcome?.canAct ? ', or have me prepare an action for you to confirm' : ''}.
                            </p>
                          </div>
                          {!groups && welcomeLoading && (
                            <div className="grid grid-cols-1 gap-3" role="status" aria-label="Loading suggestions">
                              {[0, 1].map((g) => (
                                <div key={g} className="space-y-1.5">
                                  <Skeleton className="h-2.5 w-24 ml-1" />
                                  <div className="flex flex-wrap gap-1.5">
                                    {[0, 1, 2].map((i) => <Skeleton key={i} className="h-7 rounded-xl" style={{ width: 90 + ((g + i) * 37) % 80 }} />)}
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                          {groups && (
                            <div className="grid grid-cols-1 gap-3">
                              {GROUPS.filter((g) => groups[g.key]?.length).map((g) => (
                                <div key={g.key}>
                                  <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#A88450] mb-1.5 px-1">
                                    <g.icon size={11} /> {g.label}
                                  </p>
                                  <div className="flex flex-wrap gap-1.5">
                                    {groups[g.key].map((p) => (
                                      <button
                                        key={p}
                                        onClick={() => (p.endsWith('…') ? (setInput(p.replace(/…$/, '')), inputRef.current?.focus()) : handleSend(p))}
                                        className="text-left text-xs px-3 py-1.5 rounded-xl border border-[#EFE9DD] bg-white text-gray-700 hover:border-[#C3A16A] hover:text-primary-400 hover:shadow-[0_0_0_3px_rgba(195,161,106,0.12)] transition-all"
                                      >
                                        {p}
                                      </button>
                                    ))}
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </motion.div>
                      ) : (
                        messages.map((m, i) => (
                          <motion.div
                            key={m.id}
                            initial={{ opacity: 0, y: 10 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ duration: 0.28, ease: 'easeOut' }}
                          >
                            <MessageBubble
                              message={m}
                              conversationTitle={conversationTitle}
                              onQuickAction={i === messages.length - 1 && !sending ? (q) => handleSend(q) : undefined}
                            />
                          </motion.div>
                        ))
                      )}
                    </div>

                    <div
                      className="border-t border-[#EFE9DD] px-3 pt-3 shrink-0 bg-white/70 backdrop-blur-sm"
                      style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
                    >
                      <div className="flex items-end gap-2 rounded-2xl border border-gray-200 bg-white px-2 py-1.5 focus-within:border-[#C3A16A] focus-within:shadow-[0_0_0_4px_rgba(195,161,106,0.15)] transition-all">
                        <textarea
                          ref={inputRef}
                          value={input}
                          onChange={(e) => setInput(e.target.value)}
                          onKeyDown={handleKeyDown}
                          placeholder={pathname && pathname !== '/admin' ? 'Ask about this page, your data, or how to do something…' : 'Ask anything…'}
                          rows={1}
                          aria-label="Message"
                          className="flex-1 resize-none bg-transparent px-1.5 py-1.5 text-sm focus:outline-none max-h-40"
                        />
                        {sending ? (
                          <motion.button
                            whileTap={{ scale: 0.92 }}
                            onClick={stop}
                            className="w-9 h-9 shrink-0 flex items-center justify-center rounded-xl bg-primary-400 text-white hover:bg-primary-500"
                            title="Stop generating" aria-label="Stop generating"
                          >
                            <Square size={12} fill="currentColor" />
                          </motion.button>
                        ) : (
                          <motion.button
                            whileHover={{ scale: 1.05 }}
                            whileTap={{ scale: 0.92 }}
                            onClick={() => handleSend()}
                            disabled={!input.trim()}
                            className="w-9 h-9 shrink-0 flex items-center justify-center rounded-xl bg-primary-400 text-white hover:bg-primary-500 transition-colors disabled:opacity-35 disabled:cursor-not-allowed shadow-[0_6px_16px_-8px_rgba(195,161,106,0.9)]"
                            aria-label="Send"
                          >
                            <Send size={14} className="text-[#E9DCC3]" />
                          </motion.button>
                        )}
                      </div>
                      <p className="hidden sm:block text-[10px] text-gray-400 mt-1.5 px-1">
                        Enter to send · Shift+Enter for a new line · Esc to close · Actions run only after you confirm
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
