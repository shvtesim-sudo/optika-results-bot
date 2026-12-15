// Telegram-бот для приёма результатов самопроверки с сайта «База знаний оптика».
// Работает как Cloudflare Worker (бесплатный тариф). Секреты задаются в настройках Worker:
//   BOT_TOKEN       — токен бота из @BotFather
//   ADMIN_CHAT_ID   — ваш ID в Telegram (бот покажет его по команде /id)
//   WEBHOOK_SECRET  — любая длинная строка из латинских букв и цифр (необязательно)
//
// Как это работает:
// 1. Сайт открывает ссылку t.me/<бот>?start=vypusk_2025-05_15_iz_19
// 2. Бот показывает результат и просит ответить фамилией и именем.
// 3. Ответ сотрудника бот пересылает руководителю (ADMIN_CHAT_ID).
// Хранилище не нужно: код результата лежит в тексте сообщения, на которое отвечает сотрудник.

const MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август',
  'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];

// Книги и пособия из вкладки «Материалы»: код из ссылки → название в сообщении.
const BOOKS = { rozenblum: 'Розенблюм «Оптометрия»' };

function parse(code) {
  let r = /^vypusk_(\d{4})-(\d{2})_(\d{1,3})_iz_(\d{1,3})$/.exec(code || '');
  let label;
  if (r) {
    const month = +r[2];
    if (month < 1 || month > 12) return null;
    label = `${MONTHS[month - 1]} ${r[1]}`;
  } else {
    r = /^kniga_([a-z0-9]{1,20})_(\d{1,3})_iz_(\d{1,3})$/.exec(code || '');
    if (!r) return null;
    label = BOOKS[r[1]] || `Книга ${r[1]}`;
    r = [r[0], r[1], '', r[2], r[3]];
  }
  const got = +r[3], total = +r[4];
  if (total < 1 || got > total) return null;
  return { code, label, got, total, pct: Math.round(got / total * 100) };
}

export default {
  async fetch(req, env) {
    if (req.method !== 'POST') return new Response('ok');
    // Если WEBHOOK_SECRET не задан, проверка отключена (тогда setWebhook вызывается без secret_token).
    const expected = (env.WEBHOOK_SECRET || '').trim();
    const got = (req.headers.get('X-Telegram-Bot-Api-Secret-Token') || '').trim();
    if (expected && got !== expected) {
      console.log(`Rejected: secret mismatch (Cloudflare: ${expected.length} chars, starts "${expected.slice(0, 3)}"; Telegram: ${got.length} chars, starts "${got.slice(0, 3)}")`);
      return new Response('forbidden', { status: 403 });
    }
    const update = await req.json().catch(() => ({}));
    const m = update.message;
    if (!m || typeof m.text !== 'string') return new Response('ok');

    const api = async (method, body) => {
      const r = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
      });
      if (!r.ok) console.log(`Telegram ${method} error ${r.status}: ${await r.text()}`);
      return r;
    };
    const chat = m.chat.id;
    const text = m.text.trim();

    if (text === '/id') {
      await api('sendMessage', { chat_id: chat, text: `Ваш ID в Telegram: ${chat}` });
    } else if (text.startsWith('/start')) {
      const p = parse(text.slice(6).trim());
      if (!p) {
        await api('sendMessage', { chat_id: chat,
          text: 'Здравствуйте! Чтобы отправить результат теста, пройдите самопроверку на сайте «База знаний оптика» и нажмите там кнопку «Отправить результат в Telegram».' });
      } else {
        await api('sendMessage', { chat_id: chat,
          text: `Тест: ${p.label}. Результат: ${p.got} из ${p.total} (${p.pct}%).\n\nОтветьте на это сообщение: напишите фамилию и имя, и результат уйдёт руководителю.\n\nКод: ${p.code}`,
          reply_markup: { force_reply: true, input_field_placeholder: 'Фамилия Имя' } });
      }
    } else if (m.reply_to_message && m.reply_to_message.from && m.reply_to_message.from.is_bot) {
      const c = /Код: ((?:vypusk|kniga)_[\w-]+)/.exec(m.reply_to_message.text || '');
      const p = c && parse(c[1]);
      if (p) {
        const name = text.slice(0, 80);
        const who = m.from.username ? `@${m.from.username}` : [m.from.first_name, m.from.last_name].filter(Boolean).join(' ');
        const date = new Date(m.date * 1000).toLocaleDateString('ru-RU', { timeZone: 'Europe/Moscow' });
        await api('sendMessage', { chat_id: env.ADMIN_CHAT_ID,
          text: `Результат теста\nСотрудник: ${name}\nМатериал: ${p.label}\nБаллы: ${p.got} из ${p.total} (${p.pct}%)\nДата: ${date}\nTelegram: ${who}` });
        await api('sendMessage', { chat_id: chat, text: 'Спасибо! Результат отправлен руководителю.' });
      }
    }
    return new Response('ok');
  },
};
