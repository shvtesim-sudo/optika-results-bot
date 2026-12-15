# optika-results-bot

Telegram-бот, который принимает результаты самопроверки с сайта «База знаний оптика»
и пересылает их руководителю.

Работает как Cloudflare Worker `optika-results`. Код подключён к Cloudflare через GitHub:
после каждого изменения в ветке `main` Cloudflare сам собирает и обновляет бота.

## Секреты

В репозитории их нет. Они хранятся только в Cloudflare (Worker → Settings → Variables and Secrets):

- `BOT_TOKEN` — токен бота из @BotFather;
- `ADMIN_CHAT_ID` — ID в Telegram, куда приходят результаты (бот покажет его по команде `/id`);
- `WEBHOOK_SECRET` — длинная строка для проверки, что запросы идут от Telegram.

## Какие ссылки понимает бот

- выпуск журнала: `vypusk_2025-05_15_iz_19` (15 верных из 19);
- книга из вкладки «Материалы»: `kniga_rozenblum_40_iz_61`.

Новую книгу добавляют в объект `BOOKS` в `worker.js`: код из ссылки → название.
