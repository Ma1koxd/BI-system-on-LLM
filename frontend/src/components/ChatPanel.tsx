import { useEffect, useRef, useState } from "react";
import type { Config, Message } from "../types";

const prompts = [
  "Покажи только ночные смены",
  "Выведи топ-3 станка по доле брака",
  "Покажи простои длиннее 30 минут с причиной"
];

const shortPrompts: Record<string, string> = {
  "Покажи только ночные смены": "Ночные смены",
  "Выведи топ-3 станка по доле брака": "Топ-3 по браку",
  "Покажи простои длиннее 30 минут с причиной": "Простои > 30 мин"
};

function thinkingLabel(seconds: number) {
  if (seconds < 4) return "Такт думает над запросом…";
  if (seconds < 15) return "Такт считает по данным…";
  if (seconds < 30) return "Всё ещё считаю, это может занять до минуты…";
  return "Запрос всё ещё выполняется…";
}

interface Props {
  messages: Message[];
  config: Config | null;
  busy: boolean;
  question: string;
  onQuestion: (value: string) => void;
  onAsk: (question: string, followUp?: boolean) => void;
  onReset: () => void;
  waitingForClarification: boolean;
  continueReport: boolean;
  onContinueReport: (value: boolean) => void;
}

export function ChatPanel({
  messages, config, busy, question, onQuestion, onAsk, onReset,
  waitingForClarification, continueReport, onContinueReport
}: Props) {
  const log = useRef<HTMLDivElement>(null);
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight });
  }, [messages, busy]);

  useEffect(() => {
    if (!busy) {
      setElapsed(0);
      return;
    }
    const started = Date.now();
    setElapsed(0);
    const timer = window.setInterval(() => {
      setElapsed(Math.floor((Date.now() - started) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [busy]);

  const available = config?.mode === "llm";
  const canSubmit = available && !busy;
  const mode = busy
    ? `Обрабатываю запрос…${elapsed > 0 ? ` ${elapsed} с` : ""}`
    : config?.mode === "llm" ? `LLM · ${config.model}` : "Чат недоступен";

  return (
    <aside className="panel chat">
      <header className="chat-head">
        <div>
          <h2>BI-ассистент</h2>
          <p className="chat-mode">{mode}</p>
        </div>
        <button type="button" className="button" disabled={busy || messages.length === 0} onClick={onReset}>
          Новый диалог
        </button>
      </header>

      {busy && (
        <div className="chat-progress" role="progressbar" aria-label="Запрос выполняется">
          <span />
        </div>
      )}

      <div className="conversation" ref={log} role="log" aria-live="polite">
        {messages.map((message, index) => (
          <article key={index} className={`message ${message.role}`}>
            <p className="message-meta">{message.role === "user" ? "Вы" : "Такт"}</p>
            <p className="message-text">{message.text}</p>
            {message.tips && message.tips.length > 0 && (
              <div className="tips">
                <strong>{message.tips.length === 1 ? "Рекомендация" : "Рекомендации"}</strong>
                {message.tips.map(tip => <p key={tip}>{tip}</p>)}
              </div>
            )}
          </article>
        ))}
        {busy && (
          <article className="message bot thinking">
            <p className="message-meta">Такт</p>
            <p className="message-text thinking-text">
              <span className="thinking-dots" aria-hidden="true">
                <span /><span /><span />
              </span>
              <span role="status">{thinkingLabel(elapsed)}</span>
              {elapsed > 0 && <span className="thinking-time" aria-hidden="true">{elapsed} с</span>}
            </p>
          </article>
        )}
      </div>

      {available ? <div className="chat-foot">
        <label>
          <input type="checkbox" checked={waitingForClarification || continueReport}
            disabled={busy || waitingForClarification}
            onChange={event => onContinueReport(event.target.checked)} />
          {waitingForClarification ? "Ответ на уточнение" : "Учитывать фильтры текущего отчёта"}
        </label>
        <p className="prompt-title">Уточнить анализ</p>
        <div className="chips">
          {prompts.map(prompt => (
            <button key={prompt} type="button" disabled={!canSubmit || waitingForClarification} onClick={() => onAsk(prompt, true)}>
              {shortPrompts[prompt]}
            </button>
          ))}
        </div>
        <form
          className="ask"
          onSubmit={event => {
            event.preventDefault();
            if (canSubmit) onAsk(question);
          }}
        >
          <textarea
            value={question}
            onChange={event => onQuestion(event.target.value)}
            onKeyDown={event => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                if (canSubmit) onAsk(question);
              }
            }}
            maxLength={1500}
            rows={2}
            placeholder="Спросите о работе цеха…"
            aria-label="Ваш вопрос"
          />
          <button type="submit" className="button primary" disabled={!canSubmit || !question.trim()}>
            Отправить
          </button>
        </form>
      </div> : <p className="note">
        {config?.mode === "demo" ? "Для чата подключите LLM. Отчёты доступны через фильтры." : "Конфигурация чата недоступна."}
      </p>}
    </aside>
  );
}
