import { useCallback, useEffect, useRef, useState } from "react";
import { ask, buildReport, ClarificationRequired, getConfig } from "./api";
import { ChartPanel } from "./components/ChartPanel";
import { ChatPanel } from "./components/ChatPanel";
import { FiltersBar } from "./components/FiltersBar";
import { KpiGrid } from "./components/KpiGrid";
import { TablePanel } from "./components/TablePanel";
import type { ChatRequest, ClarificationTopic, Config, Message, Report } from "./types";

const START_TOOL = "shift_summary";

const sections = [
  { id: "shift", label: "Сводка" },
  { id: "machine", label: "Оборудование" },
  { id: "events", label: "Простои" }
] as const;

type Section = (typeof sections)[number]["id"];

const titles: Record<Section, string> = {
  shift: "Производственная сводка",
  machine: "Анализ оборудования",
  events: "Анализ простоев"
};

export default function App() {
  const [report, setReport] = useState<Report | null>(null);
  const [config, setConfig] = useState<Config | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [question, setQuestion] = useState("");
  const [continueReport, setContinueReport] = useState(false);
  const [pending, setPending] = useState<{ request: ChatRequest; topic: ClarificationTopic } | null>(null);
  const controller = useRef<AbortController | null>(null);

  const run = useCallback(async (load: (signal: AbortSignal) => Promise<Report>, onResult?: {
    success: (report: Report) => void;
    failure: (error: unknown) => void;
  }) => {
    controller.current?.abort();
    const current = new AbortController();
    controller.current = current;
    setBusy(true);
    setError("");

    try {
      const result = await load(current.signal);
      if (controller.current !== current) return;
      setReport(result);
      onResult?.success(result);
    } catch (caught) {
      if (current.signal.aborted || controller.current !== current) return;
      if (onResult) onResult.failure(caught);
      else setError(caught instanceof Error ? caught.message : "Неизвестная ошибка.");
    } finally {
      if (controller.current === current) {
        controller.current = null;
        setBusy(false);
      }
    }
  }, []);

  const request = useCallback((
    tool: string,
    args: object,
    context = report?.filters ?? {}
  ) => {
    run(signal => buildReport(tool, args, context, signal));
  }, [report, run]);

  const submit = useCallback((text: string, followUp = continueReport) => {
    const value = text.trim();
    if (!value || controller.current || config?.mode !== "llm") return;

    const chatRequest: ChatRequest = pending ? {
      ...pending.request,
      clarifications: [...(pending.request.clarifications ?? []), { topic: pending.topic, answer: value }]
    } : { question: value, context: followUp ? report?.filters ?? {} : {} };
    setQuestion("");
    setMessages(previous => [...previous, { role: "user", text: value }]);
    run(signal => ask(chatRequest, signal), {
      success: result => {
        setPending(null);
        setContinueReport(false);
        setMessages(previous => [...previous, { role: "bot", text: result.summary, tips: result.recommendations }]);
      },
      failure: caught => {
        let reply = caught instanceof Error ? caught.message : "Неизвестная ошибка.";
        if (caught instanceof ClarificationRequired) {
          if ((chatRequest.clarifications?.length ?? 0) < 4) {
            setPending({ request: chatRequest, topic: caught.topic });
          } else {
            setPending(null);
            reply += " Сформулируйте исходный вопрос целиком в одном сообщении.";
          }
        }
        setMessages(previous => [...previous, { role: "bot", text: reply }]);
      }
    });
  }, [config, continueReport, pending, report, run]);

  const resetChat = useCallback(() => {
    setQuestion("");
    setMessages([]);
    setPending(null);
    setContinueReport(false);
  }, []);

  const reset = useCallback(() => {
    resetChat();
    run(signal => buildReport(START_TOOL, {}, {}, signal));
  }, [resetChat, run]);

  useEffect(() => {
    const configRequest = new AbortController();
    getConfig(configRequest.signal).then(setConfig).catch(() => {
      if (!configRequest.signal.aborted) setConfig(null);
    });
    run(signal => buildReport(START_TOOL, {}, {}, signal));
    return () => {
      configRequest.abort();
      controller.current?.abort();
      controller.current = null;
    };
  }, [run]);

  const section: Section = report?.tool === "downtime_events" || report?.filters.view === "events"
    ? "events"
    : report?.filters.view === "machine" || report?.tool === "machine_ranking"
      ? "machine"
      : "shift";

  function openSection(next: Section) {
    if (next === "events") {
      request("downtime_events", { view: "events", metric: "down", min: 0, lag: false, top: 0 });
    } else {
      request("shift_summary", { view: next, metric: "output", lag: false, top: 0, min: 0 });
    }
  }

  function selectMetric(key: string) {
    const view = ["shift", "line", "machine"].includes(report?.filters.view ?? "")
      ? report!.filters.view
      : "shift";
    if (key === "down") {
      request("downtime_events", { metric: "down", min: 0 });
    } else if (key === "load") {
      request("equipment_load", { metric: "load", view: "machine" });
    } else {
      request("shift_summary", { metric: key, view, lag: false, top: 0, min: 0 });
    }
  }

  function changeLine(line: string) {
    request(report?.filters.tool ?? START_TOOL, { line, machine: "Все" });
  }

  function changeCount(count: number) {
    request(report?.filters.tool ?? START_TOOL, { count, since: "", until: "", offset: 0 });
  }

  return (
    <div className="page">
      <header className="topbar">
        <button type="button" className="brand" onClick={reset}>
          Такт <span>BI</span>
        </button>
        <nav aria-label="Разделы">
          {sections.map(item => (
            <button
              key={item.id}
              type="button"
              aria-pressed={section === item.id}
              disabled={busy}
              onClick={() => openSection(item.id)}
            >
              {item.label}
            </button>
          ))}
        </nav>
        <span className={`mode ${config?.mode ?? ""}`}>
          {config ? (config.mode === "llm" ? "LLM" : "Демо") : "…"}
        </span>
      </header>

      <main>
        <section className="heading">
          <div>
            <h1>{titles[section]}</h1>
            <FiltersBar
              report={report}
              busy={busy}
              onLine={changeLine}
              onCount={changeCount}
              onReset={() => request(START_TOOL, {}, {})}
            />
          </div>
        </section>

        {error && <p className="error" role="alert">{error}</p>}

        {report ? (
          <>
            <KpiGrid kpis={report.kpis} busy={busy} onSelect={selectMetric}
              downtimeThreshold={report.filters.basis === "downtime_events" ? report.filters.min : 0} />
            <div className="workspace">
              <div className="analysis">
                <ChartPanel
                  report={report}
                  busy={busy}
                  onGrain={grain => request(
                    report.filters.tool,
                    { grain }
                  )}
                />
                <TablePanel report={report} />
                {report.mode === "direct" && (
                  <section className="panel report-summary">
                    <h2>Вывод по отчёту</h2>
                    <p>{report.summary}</p>
                    {report.recommendations.map(tip => <p key={tip}><strong>Рекомендация. </strong>{tip}</p>)}
                  </section>
                )}
              </div>
              <ChatPanel
                messages={messages}
                config={config}
                busy={busy}
                question={question}
                onQuestion={setQuestion}
                onAsk={submit}
                onReset={resetChat}
                waitingForClarification={pending !== null}
                continueReport={continueReport}
                onContinueReport={setContinueReport}
              />
            </div>
          </>
        ) : (
          <p className="loading">{busy ? "Загружаю отчёт…" : "Нет данных."}</p>
        )}

        <details className="about">
          <summary>Данные и методика</summary>
          <p>
            Учебная витрина: 42 смены по 12 часов, с 29 октября 08:00 по 19 ноября 08:00 2026 года.
            Время местное. Линия А — станки S-101 и S-102, линия Б — S-201 и S-202.
          </p>
          <dl>
            <dt>Выпуск и план</dt>
            <dd>Отклонение = (факт − план) / план × 100 %. Существенное отставание начинается с 10 %.</dd>
            <dt>Доля брака</dt>
            <dd>Брак / (годные детали + весь брак) × 100 %.</dd>
            <dt>Загрузка и простои</dt>
            <dd>
              Загрузка = рабочие машино-минуты / доступные машино-минуты × 100 %.
              Порог применяется к отдельным событиям журнала в обоих периодах.
              Для загрузки учитываются все простои.
            </dd>
            <dt>Сравнение периодов</dt>
            <dd>Берутся те же станки и часы ровно на семь суток раньше. Пропуски отмечены прочерком.</dd>
            <dt>Как считается ответ</dt>
            <dd>
              Сервер выполняет SQL-запросы к SQLite и отдаёт ряды данных.
              График строится в браузере по этим рядам.
              При подключённой модели она выбирает расчётную функцию, а текст собирается из проверенных фактов.
            </dd>
          </dl>
        </details>

        <footer>
          <span>Такт / Производственная аналитика</span>
          <span>Отчёт рассчитывается при каждом запросе</span>
        </footer>
      </main>
    </div>
  );
}
