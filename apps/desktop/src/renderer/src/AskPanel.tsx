import type { AskHit, Highlight } from '@game-learning/core';
import { format, isRtl, messages } from '@game-learning/locales';
import { BookOpen, ClipboardCopy, MessageCircleQuestion, Search, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { AskBridge, AskReply } from '../../shared/ask-bridge.ts';
import { MAX_QUESTION_CHARS } from '../../shared/ask-bridge.ts';
import { Companion } from './Companion.tsx';
import { Markdown } from './Markdown.tsx';
import './companion.css';
import './ask.css';

declare global {
  interface Window {
    gameLearningAsk: AskBridge;
  }
}

/** A stable reference (objects through contextBridge may be new on every access). */
const api = () => window.gameLearningAsk;

/**
 * "Ask the companion": the player types a question; the companion answers with the best
 * passage from the pack's own lessons and facts, found offline on this PC, and shows where it
 * comes from. Used in the main window and (with the hotkey) on the overlay.
 */
export function AskPanel(props: {
  language: string;
  /** The hotkey that opens the box on the overlay, shown as a tip ("" = none). */
  hotkey?: string;
  reduceMotion?: boolean;
  autoFocus?: boolean;
  /** Overlay: a close button and Escape. */
  onClose?: () => void;
  className?: string;
}) {
  const text = messages(props.language).ask;
  const rtl = isRtl(props.language);
  const [question, setQuestion] = useState('');
  const [reply, setReply] = useState<AskReply | undefined>();
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<'ok' | 'failed' | undefined>();
  const input = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (props.autoFocus) input.current?.focus();
  }, [props.autoFocus]);

  const ask = async (q: string) => {
    const trimmed = q.trim();
    if (!trimmed || busy) return;
    setQuestion(trimmed);
    setBusy(true);
    setCopied(undefined);
    try {
      setReply(await api().ask(trimmed));
    } finally {
      setBusy(false);
    }
  };

  const copyPrompt = async () => {
    if (!reply) return;
    const ok = await api()
      .copyPrompt(reply.question)
      .catch(() => false);
    setCopied(ok ? 'ok' : 'failed');
  };

  const { onClose } = props;
  return (
    <section
      className={`ask${props.reduceMotion ? ' still' : ''} ${props.className ?? ''}`}
      dir={rtl ? 'rtl' : 'ltr'}
      lang={props.language}
      aria-labelledby="ask-title"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && onClose) onClose();
      }}
    >
      <div className="ask-head">
        <h2 id="ask-title">
          <MessageCircleQuestion size="1em" aria-hidden className="icon" /> {text.title}
        </h2>
        {onClose && (
          <button
            type="button"
            className="ask-close"
            onClick={onClose}
            aria-label={text.close}
            title={text.close}
          >
            <X size="1em" aria-hidden />
          </button>
        )}
      </div>
      <form
        className="ask-form"
        onSubmit={(e) => {
          e.preventDefault();
          void ask(question);
        }}
      >
        <input
          ref={input}
          className="ask-input"
          value={question}
          maxLength={MAX_QUESTION_CHARS}
          placeholder={text.placeholder}
          aria-label={text.title}
          onChange={(e) => setQuestion(e.target.value)}
          dir="auto"
        />
        <button type="submit" className="ask-submit" disabled={busy || !question.trim()}>
          <Search size="1em" aria-hidden className="icon" /> {text.ask}
        </button>
      </form>
      <div className="ask-answer" aria-live="polite">
        {busy && <p className="ask-note">{text.searching}</p>}
        {!busy && reply && (
          <Answer
            reply={reply}
            rtl={rtl}
            onTopic={(topic) => void ask(topic)}
            onCopy={() => void copyPrompt()}
            copied={copied}
          />
        )}
        {!busy && !reply && (
          <p className="ask-note">
            {text.offline}
            {props.hotkey ? ` ${format(text.hotkey, { hotkey: props.hotkey })}` : ''}
          </p>
        )}
      </div>
    </section>
  );
}

function Answer(props: {
  reply: AskReply;
  rtl: boolean;
  onTopic: (topic: string) => void;
  onCopy: () => void;
  copied: 'ok' | 'failed' | undefined;
}) {
  const { reply } = props;
  const text = messages(reply.language).ask;
  return (
    <div className="ask-result">
      <div className="ask-buddy">
        <Companion
          mood={reply.found ? 'talking' : 'thinking'}
          costume="general"
          entrance="none"
          rtl={props.rtl}
        />
      </div>
      <div className="ask-bubble">
        {reply.found ? (
          <>
            <p className="ask-lead">{text.found}</p>
            <Passage hit={reply.best} language={reply.language} main />
            {reply.more.length > 0 && (
              <div className="ask-more">
                <p className="ask-lead small">{text.more}</p>
                {reply.more.map((hit) => (
                  <Passage key={hit.id} hit={hit} language={reply.language} />
                ))}
              </div>
            )}
          </>
        ) : (
          <>
            <p className="ask-lead">{reply.empty ? text.empty : text.notFound}</p>
            {reply.closest.length > 0 && (
              <div className="ask-topics">
                <span>{text.closest}</span>
                {reply.closest.map((topic) => (
                  <button
                    type="button"
                    key={topic.title}
                    className="ask-topic"
                    dir="auto"
                    title={topic.lessonTitle}
                    onClick={() => props.onTopic(topic.title)}
                  >
                    {topic.title}
                  </button>
                ))}
              </div>
            )}
          </>
        )}
        {reply.ownAi && reply.found && (
          <div className="ask-own-ai">
            <button type="button" className="ask-copy" onClick={props.onCopy}>
              <ClipboardCopy size="1em" aria-hidden className="icon" /> {text.ownAi}
            </button>
            <small className={props.copied === 'failed' ? 'bad' : props.copied ? 'ok' : ''}>
              {props.copied === 'ok'
                ? text.copied
                : props.copied === 'failed'
                  ? text.copyFailed
                  : text.ownAiNote}
            </small>
          </div>
        )}
      </div>
    </div>
  );
}

function Passage(props: { hit: AskHit; language: string; main?: boolean }) {
  const { hit } = props;
  const text = messages(props.language).ask;
  const [open, setOpen] = useState(false);
  const where = [hit.source.lessonTitle, hit.source.sectionTitle].filter(Boolean).join(' › ');
  return (
    <div className={`ask-passage${props.main ? ' main' : ''}`}>
      <blockquote dir="auto">
        <Marked parts={hit.snippet} />
      </blockquote>
      <div className="ask-source">
        <BookOpen size="1em" aria-hidden className="icon" /> {text.from}:{' '}
        <span dir="auto">{where}</span>
      </div>
      {hit.section && (
        <>
          <button
            type="button"
            className="ask-read"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            {open ? text.hideSection : text.readSection}
          </button>
          {open && (
            <div className="ask-section" dir="auto">
              <strong>{hit.section.title}</strong>
              <Markdown text={hit.section.body} />
            </div>
          )}
        </>
      )}
    </div>
  );
}

function Marked({ parts }: { parts: Highlight[] }) {
  return (
    <>
      {parts.map((part, i) =>
        part.hit ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: the pieces never move
          <mark key={i}>{part.text}</mark>
        ) : (
          // biome-ignore lint/suspicious/noArrayIndexKey: the pieces never move
          <span key={i}>{part.text}</span>
        ),
      )}
    </>
  );
}
