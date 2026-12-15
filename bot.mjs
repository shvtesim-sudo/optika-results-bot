// Telegram-бот для приёма результатов самопроверки с сайта «База знаний оптика».
// Запускается по расписанию в GitHub Actions: забирает новые сообщения из Telegram,
// отвечает сотрудникам и пересылает результаты руководителю. Сервер не нужен.
//
// Секреты (GitHub → Settings → Secrets and variables → Actions):
//   BOT_TOKEN      — токен бота из @BotFather
//   ADMIN_CHAT_ID  — ваш ID в Telegram (бот покажет его по команде /id)

const MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август',
  'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];

// Книги и пособия из вкладки «Материалы»: код из ссылки → название в сообщении.
export const BOOKS = { rozenblum: 'Розенблюм «Оптометрия»' };

export function parse(code) {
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

const tgName = (u) => [u.first_name, u.last_name].filter(Boolean).join(' ') || 'без имени';
const tgWho = (u) => u.username ? `@${u.username}` : `id ${u.id}`;
const day = (t) => new Date(t * 1000).toLocaleDateString('ru-RU', { timeZone: 'Europe/Moscow' });

// Обработка одного сообщения. api(method, body) — вызов Telegram Bot API.
export async function handle(m, api, adminChatId) {
  if (!m || typeof m.text !== 'string' || !m.from) return;
  const chat = m.chat.id;
  const text = m.text.trim();

  if (text === '/id') {
    await api('sendMessage', { chat_id: chat, text: `Ваш ID в Telegram: ${chat}` });
  } else if (text.startsWith('/start')) {
    const p = parse(text.slice(6).trim());
    if (!p) {
      await api('sendMessage', { chat_id: chat,
        text: 'Здравствуйте! Чтобы отправить результат теста, пройдите самопроверку на сайте «База знаний оптика» и нажмите там кнопку «Отправить результат в Telegram».' });
      return;
    }
    await api('sendMessage', { chat_id: adminChatId,
      text: `Результат теста\nСотрудник: ${tgName(m.from)} (${tgWho(m.from)})\nМатериал: ${p.label}\nБаллы: ${p.got} из ${p.total} (${p.pct}%)\nДата: ${day(m.date)}` });
    await api('sendMessage', { chat_id: chat,
      text: `Тест: ${p.label}. Результат: ${p.got} из ${p.total} (${p.pct}%).\nСпасибо, результат отправлен руководителю под именем «${tgName(m.from)}».\n\nЕсли это не ваши фамилия и имя, ответьте на это сообщение и напишите их.\n\nКод: ${p.code}`,
      reply_markup: { force_reply: true, input_field_placeholder: 'Фамилия Имя' } });
  } else if (m.reply_to_message && m.reply_to_message.from && m.reply_to_message.from.is_bot) {
    const c = /Код: ((?:vypusk|kniga)_[\w-]+)/.exec(m.reply_to_message.text || '');
    const p = c && parse(c[1]);
    if (!p) return;
    await api('sendMessage', { chat_id: adminChatId,
      text: `Уточнение имени\nСотрудник: ${text.slice(0, 80)}\nВ Telegram: ${tgName(m.from)} (${tgWho(m.from)})\nМатериал: ${p.label}\nБаллы: ${p.got} из ${p.total} (${p.pct}%)` });
    await api('sendMessage', { chat_id: chat, text: 'Спасибо! Имя передано руководителю.' });
  }
}

async function main() {
  const token = (process.env.BOT_TOKEN || '').trim();
  const admin = (process.env.ADMIN_CHAT_ID || '').trim();
  if (!token) { console.log('Секрет BOT_TOKEN не задан — пропускаю запуск.'); return; }

  const api = async (method, body = {}) => {
    const r = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
    const j = await r.json().catch(() => ({}));
    if (!j.ok) console.log(`Telegram ${method}: ошибка ${r.status} ${j.description || ''}`);
    return j;
  };

  // Пока у бота есть вебхук (например, от старого сервера), читать сообщения нельзя — снимаем его.
  const info = await api('getWebhookInfo');
  if (info.result && info.result.url) {
    console.log('Снимаю старый вебхук.');
    await api('deleteWebhook', { drop_pending_updates: false });
  }

  // Неподтверждённые сообщения Telegram хранит до 24 часов; подтверждаем их через offset.
  const res = await api('getUpdates', { timeout: 0, allowed_updates: ['message'] });
  const updates = res.result || [];
  console.log(`Новых сообщений: ${updates.length}`);
  if (!updates.length) return;
  if (!admin) console.log('Секрет ADMIN_CHAT_ID не задан: результаты некуда пересылать (команда /id работает).');

  for (const u of updates) {
    try { await handle(u.message, api, admin || u.message?.chat?.id); }
    catch (e) { console.log(`Ошибка при обработке сообщения ${u.update_id}: ${e.message}`); }
  }
  await api('getUpdates', { offset: updates[updates.length - 1].update_id + 1, timeout: 0 });
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
