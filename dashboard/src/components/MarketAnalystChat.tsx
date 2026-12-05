"use client";

import { useEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import { X, Send, Trash2, MessageSquareText } from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

const EASE_EDITORIAL: [number, number, number, number] = [0.22, 1, 0.36, 1];

const SUGGESTED_PROMPTS = [
  "Ringkas kondisi IHSG, Rupiah, dan risiko gejolak saat ini",
  "Apa isu ekonomi utama yang memicu tekanan sentimen hari ini?",
  "Mengapa skor anomali Isolation Forest berada di level saat ini?",
  "Bagaimana proyeksi rentang IHSG 1 jam ke depan?",
];

interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
}

function renderFormattedMessage(content: string) {
  if (!content) return null;
  return (
    <div className="space-y-2.5 text-sm leading-relaxed text-slate-700 tabular-nums overflow-x-auto">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          p: ({ children }) => (
            <p className="leading-relaxed text-slate-700">{children}</p>
          ),
          ul: ({ children }) => (
            <ul className="pl-4 list-disc space-y-1.5 text-slate-700">
              {children}
            </ul>
          ),
          ol: ({ children }) => (
            <ol className="pl-4 list-decimal space-y-1.5 text-slate-700">
              {children}
            </ol>
          ),
          li: ({ children }) => <li className="leading-relaxed">{children}</li>,
          strong: ({ children }) => (
            <strong className="font-semibold text-[#0F172A]">{children}</strong>
          ),
          em: ({ children }) => (
            <em className="italic text-slate-800">{children}</em>
          ),
          code: ({ children }) => (
            <span className="font-semibold text-[#0F172A]">{children}</span>
          ),
          h1: ({ children }) => (
            <h3 className="font-display text-sm font-bold text-[#0F172A] pt-1">
              {children}
            </h3>
          ),
          h2: ({ children }) => (
            <h3 className="font-display text-sm font-bold text-[#0F172A] pt-1">
              {children}
            </h3>
          ),
          h3: ({ children }) => (
            <h3 className="font-display text-sm font-bold text-[#0F172A] pt-1">
              {children}
            </h3>
          ),
          hr: () => <div className="border-t border-[#E2E8F0] my-2" />,
          table: ({ children }) => (
            <div className="my-2.5 w-full overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full text-xs tabular-nums text-left border-collapse">
                {children}
              </table>
            </div>
          ),
          thead: ({ children }) => (
            <thead className="bg-[#F8FAFC] border-b border-slate-200">
              {children}
            </thead>
          ),
          tr: ({ children }) => (
            <tr className="border-t border-slate-100 first:border-t-0">
              {children}
            </tr>
          ),
          th: ({ children }) => (
            <th className="px-2.5 py-1.5 text-left font-semibold text-[#0F172A]">
              {children}
            </th>
          ),
          td: ({ children }) => (
            <td className="border-t border-slate-100 px-2.5 py-1.5 text-slate-700">
              {children}
            </td>
          ),
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}

export function MarketAnalystChat({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scrollEndRef = useRef<HTMLDivElement>(null);
  const msgSeqRef = useRef(0);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, streaming]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  const sendMessage = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || streaming) return;

    setError(null);
    msgSeqRef.current += 1;
    const seq = msgSeqRef.current;
    const userMsg: Message = {
      id: `u-${seq}`,
      role: "user",
      content: trimmed,
    };
    const assistantId = `a-${seq}`;
    const assistantPlaceholder: Message = {
      id: assistantId,
      role: "assistant",
      content: "",
    };

    const nextMessages = [...messages, userMsg];
    setMessages([...nextMessages, assistantPlaceholder]);
    setInput("");
    setStreaming(true);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: nextMessages.map((m) => ({
            role: m.role,
            content: m.content,
          })),
        }),
      });

      if (!res.ok || !res.body) {
        const errData = await res.json().catch(() => null);
        throw new Error(
          errData?.error || `Gagal menghubungi Analis AI (HTTP ${res.status})`
        );
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = decoder.decode(value, { stream: true });
        if (chunk) {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId ? { ...m, content: m.content + chunk } : m
            )
          );
        }
      }
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Terjadi kendala saat memproses permintaan.";
      setError(msg);
      setMessages((prev) => prev.filter((m) => m.id !== assistantId));
    } finally {
      setStreaming(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex justify-end">
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
            onClick={onClose}
            className="fixed inset-0 bg-[#090D16]/25"
          />

          {/* Slide-Over Drawer */}
          <motion.aside
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ duration: 0.38, ease: EASE_EDITORIAL }}
            className="relative z-10 w-full max-w-lg h-full bg-white border-l border-[#E2E8F0] flex flex-col"
            aria-label="Asisten Riset Pasar & Ekonomi Indonesia"
          >
            {/* Header */}
            <div className="px-6 py-4 border-b border-[#E2E8F0] flex items-start justify-between gap-4 bg-white">
              <div>
                <div className="flex items-center gap-2 text-[11px] font-medium text-emerald-700">
                  <span className="h-2 w-2 rounded-full bg-emerald-600" />
                  <span>Terhubung ke Live Telemetry Neon</span>
                </div>
                <h2 className="mt-1 font-display text-lg font-bold text-[#090D16]">
                  Asisten Riset Pasar &amp; Ekonomi Indonesia
                </h2>
              </div>

              <div className="flex items-center gap-1.5">
                {messages.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setMessages([]);
                      setError(null);
                    }}
                    disabled={streaming}
                    title="Bersihkan Percakapan"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-[#090D16] border border-[#E2E8F0] bg-[#F8FAFC] hover:bg-slate-100 transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Bersihkan Percakapan</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Tutup panel"
                  className="p-1.5 text-slate-500 hover:text-[#090D16] border border-[#E2E8F0] hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Scrollable Messages Area */}
            <div
              data-lenis-prevent
              className="flex-1 overflow-y-auto px-6 py-5 space-y-5 bg-[#F8FAFC]"
            >
              {messages.length === 0 ? (
                <div className="space-y-5 pt-2">
                  <div className="border border-[#E2E8F0] bg-white p-4 space-y-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-[#090D16]">
                      <MessageSquareText className="w-4 h-4 text-slate-600" />
                      <span>Konteks Analitik Aktif</span>
                    </div>
                    <p className="text-xs leading-relaxed text-slate-600">
                      Ajukan pertanyaan mengenai pergerakan IHSG, kurs USD/IDR,
                      klaster isu ekonomi, skor anomali Isolation Forest, atau
                      proyeksi kuantil 1 jam ke depan. Seluruh jawaban merujuk
                      pada telemetri aktual di Neon PostgreSQL.
                    </p>
                  </div>

                  <div className="space-y-2">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      PERTANYAAN CEPAT (SUGGESTED PROMPTS)
                    </p>
                    <div className="grid grid-cols-1 gap-2">
                      {SUGGESTED_PROMPTS.map((prompt) => (
                        <button
                          key={prompt}
                          type="button"
                          onClick={() => sendMessage(prompt)}
                          className="text-left px-3.5 py-2.5 text-xs font-medium text-[#090D16] bg-white border border-[#E2E8F0] hover:border-[#090D16] hover:bg-slate-50 transition-colors cursor-pointer"
                        >
                          {prompt}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${
                      msg.role === "user" ? "items-end" : "items-start"
                    }`}
                  >
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
                      {msg.role === "user" ? "Anda" : "GarudaPulse Analyst"}
                    </span>
                    <div
                      className={`max-w-[92%] px-4 py-3 border ${
                        msg.role === "user"
                          ? "bg-[#090D16] text-white border-[#090D16] text-sm"
                          : "bg-white text-[#090D16] border-[#E2E8F0]"
                      }`}
                    >
                      {msg.role === "user" ? (
                        <p className="leading-relaxed">{msg.content}</p>
                      ) : msg.content ? (
                        renderFormattedMessage(msg.content)
                      ) : (
                        <span className="text-xs text-slate-400">
                          Menganalisis telemetri Neon...
                        </span>
                      )}
                    </div>
                  </div>
                ))
              )}

              {error && (
                <div className="border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
                  {error}
                </div>
              )}

              <div ref={scrollEndRef} />
            </div>

            {/* Input Form */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendMessage(input);
              }}
              className="p-4 border-t border-[#E2E8F0] bg-white flex items-center gap-2.5"
            >
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Tanyakan analisis pasar & ekonomi terkini..."
                disabled={streaming}
                className="flex-1 border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5 text-sm text-[#090D16] placeholder:text-slate-400 focus:outline-none focus:border-[#090D16] disabled:opacity-60"
              />
              <button
                type="submit"
                disabled={streaming || !input.trim()}
                className="inline-flex items-center justify-center gap-1.5 bg-[#090D16] hover:bg-slate-800 text-white px-4 py-2.5 text-xs font-semibold transition-colors disabled:opacity-40 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Kirim</span>
              </button>
            </form>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}
