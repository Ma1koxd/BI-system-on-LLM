# Такт BI

Сервис производственной аналитики: вопрос на русском языке, таблица показателей, график и краткий вывод с рекомендациями. Полное задание — в [THEME.md](THEME.md).

## Структура

```
backend/    FastAPI, SQLite, расчёты в pandas и вызовы LLM
frontend/   React + TypeScript + Vite, сборка и раздача через nginx
compose.yaml
.env.example
```

В контейнере `frontend` nginx отдаёт статику и проксирует `/api`, `/docs` и `/openapi.json` в `backend`. Порт `8080` по умолчанию доступен лишь на локальном интерфейсе. При публикации для других пользователей разместите сервис за шлюзом с аутентификацией. nginx ограничивает частоту запросов к чату на IP.

## Запуск

Нужен Docker с Docker Compose v2.

```bash
docker compose up --build
```

Откройте [http://localhost:8080/](http://localhost:8080/). Первый запуск создаёт учебную базу SQLite в томе `workshop-data`. Без ключа работает только просмотр отчётов через `/api/report`; для чата нужен ключ OpenRouter/OpenAI.

### Подключение модели

```bash
cp .env.example .env
```

Заполните `.env`:

| Переменная | Значение |
| --- | --- |
| `LLM_BASE_URL` | `https://openrouter.ai/api/v1` или `https://api.openai.com/v1` |
| `LLM_MODEL` | `openai/gpt-4o-mini` или `gpt-4o-mini` |
| `LLM_API_KEY` | ключ провайдера |
| `LLM_DEBUG` | `1` включает журналирование этапов LLM-вызова, по умолчанию `0` |

После изменения `.env` пересоздайте контейнеры:

```bash
docker compose up -d --force-recreate
```

Поддерживаются также `OPENAI_API_KEY`, `OPENAI_BASE_URL` и `OPENROUTER_API_KEY`. Провайдер должен поддерживать Chat Completions, `tools` и строгий `response_format.type=json_schema`.

### Обновление

Образы собираются из исходников и не монтируют код внутрь контейнера. Чтобы изменить приложение, пересоберите и разверните новую версию:

```bash
docker compose up --build -d
```

Остановка: `docker compose down`. Удаление базы: `docker compose down -v`.

## API

- `GET /api/config` — режим (`llm` или `demo`) и имя модели.
- `GET /api/health` — готовность витрины SQLite. Доступность LLM проверяется при обращении к чату.
- `POST /api/chat` — `{"question": "...", "context": {}}`; передайте предыдущие `filters` в `context`, если они нужны для вопроса. Если ответ HTTP 422 содержит поле `clarification`, отправьте исходный вопрос и тот же контекст с добавленным ответом в `clarifications`, например `[{"topic":"period","answer":"Последние 5 смен"}]`.
- `POST /api/report` — `{"tool": "plan_shortfalls", "arguments": {"count": 5}, "context": {}}`.

Swagger UI доступен по адресу `http://localhost:8080/docs`.

Ответ содержит `tool`, `mode`, `model`, `filters`, `metric_label`, `unit`, `kpis`, `table`, `series`, `facts`, `summary`, `recommendations`. Таблица — это `columns` с ключами, подписями и единицами плюс `rows`; ключи строк совпадают с ключами столбцов. `series` содержит точки для графика (факт, план, неделя назад, простои).

## Локальная разработка

Backend (Python 3.12):

```bash
python3 -m venv .venv
.venv/bin/pip install -r backend/requirements.txt
cd backend && ../.venv/bin/python -m uvicorn app:app --reload --port 8000
```

Frontend (Node 22):

```bash
cd frontend
npm ci
npm run dev
```

Vite проксирует `/api` на `http://127.0.0.1:8000`. Сборка: `npm run build`.

Тесты:

```bash
.venv/bin/python -m unittest discover -s tests -v
npm --prefix frontend test
```

## Данные и расчёты

SQLite хранит 2016 записей: 42 смены по 12 часов на четырёх станках с 29 октября 2026 года 08:00 до 19 ноября 08:00. Линия А — S-101 и S-102, линия Б — S-201 и S-202. Одна запись описывает час одного станка.

- Отклонение от плана: `100 × (выпуск − план) / план`.
- Доля брака: `100 × выбранный брак / (годные детали + весь брак)`.
- В журнале простоев порог применяется к длительности каждого события за оба периода. Загрузка использует все простои.
- Загрузка: `100 × (доступные машино-минуты − простои) / доступные машино-минуты`.
- Сравнение с прошлой неделей: те же станки и часы ровно на семь суток раньше.
- Рейтинг станков по браку: `machine_ranking` по умолчанию сортирует по числу брака (`metric=defects`) по убыванию; для доли брака используется `metric=quality`.

График строится на фронте по `series`; сервер рисунков не генерирует. Почасовой график выделяет область под планом и оставляет разрывы там, где отсутствуют данные. SQLite отбирает строки по фильтрам, pandas агрегирует выбранные данные.

Рейтинговые таблицы сортируются по выбранной метрике по убыванию, а под заголовком показано, по какому столбцу выполнена сортировка. Кнопка «Новый диалог» очищает чат и возвращает сводный отчёт по последним сменам. Если запрос завершился ошибкой, на экране остаётся последний успешный расчёт с соответствующей пометкой.

Функции для function calling: `shift_summary`, `plan_shortfalls`, `hourly_output`, `machine_ranking`, `compare_week`, `downtime_events`, `defect_breakdown`, `equipment_load`.
