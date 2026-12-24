// Бот приёма заказов. Без внешних библиотек, нужен Node.js 18+
const TOKEN = process.env.BOT_TOKEN || process.env.TELEGRAM_BOT_TOKEN || process.env.TELEGRAM_TOKEN;
const ADMIN = process.env.ADMIN_CHAT_ID;

// ПРАЙС: [название на русском, на казахском, цена в тенге]
const PRODUCTS = [
  ['Молоко 1 л', 'Сүт 1 л', 550],
  ['Кефир 1 л', 'Айран (кефир) 1 л', 600],
  ['Сметана 400 г', 'Қаймақ 400 г', 850],
  ['Творог 200 г', 'Сүзбе 200 г', 750],
  ['Масло сливочное 180 г', 'Сары май 180 г', 1200],
  ['Сыр 200 г', 'Ірімшік 200 г', 1500],
  ['Йогурт 250 г', 'Йогурт 250 г', 450],
  ['Ряженка 500 мл', 'Ряженка 500 мл', 500],
  ['Айран 1 л', 'Айран 1 л', 550],
];

const TEXT = {
  ru: {
    menu: 'Выберите товары:', cart: '🛒 Корзина', empty: 'Корзина пуста', total: 'Итого', order: '✅ Оформить',
    clear: '🗑 Очистить', back: '⬅️ Каталог', how: 'Доставка или самовывоз?', delivery: 'Доставка', pickup: 'Самовывоз',
    name: 'Как вас зовут?', phone: 'Ваш номер телефона?', address: 'Адрес доставки?', check: 'Проверьте заказ:',
    ok: '✅ Подтвердить', cancel: '❌ Отмена', done: 'Спасибо! Заказ принят.', fail: 'Заказ не отправлен. Попробуйте позже.', added: 'Добавлено',
  },
  kk: {
    menu: 'Тауарларды таңдаңыз:', cart: '🛒 Себет', empty: 'Себет бос', total: 'Барлығы', order: '✅ Тапсырыс беру',
    clear: '🗑 Тазалау', back: '⬅️ Каталог', how: 'Жеткізу ме, өзіңіз алып кетесіз бе?', delivery: 'Жеткізу', pickup: 'Өзім алып кетемін',
    name: 'Атыңыз кім?', phone: 'Телефон нөміріңіз?', address: 'Жеткізу мекенжайы?', check: 'Тапсырысты тексеріңіз:',
    ok: '✅ Растау', cancel: '❌ Бас тарту', done: 'Рахмет! Тапсырыс қабылданды.', fail: 'Тапсырыс жіберілмеді. Кейінірек көріңіз.', added: 'Қосылды',
  },
};

const users = new Map(); // корзины хранятся в памяти и пропадают после перезапуска
const getUser = id => users.get(id) || users.set(id, { lang: 'ru', cart: {}, step: null, data: {} }).get(id);

async function api(method, body) {
  const res = await fetch(`https://api.telegram.org/bot${TOKEN}/${method}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  return res.json();
}
const btn = (text, data) => ({ text, callback_data: data });
const send = (chat_id, text, rows) => api('sendMessage', { chat_id, text, ...(rows && { reply_markup: { inline_keyboard: rows } }) });
const idx = u => (u.lang === 'ru' ? 0 : 1);

function menu(chat, u) {
  const t = TEXT[u.lang];
  const rows = PRODUCTS.map((p, i) => [btn(`${p[idx(u)]} — ${p[2]} ₸`, 'add:' + i)]);
  rows.push([btn(t.cart, 'cart')]);
  return send(chat, t.menu, rows);
}

function summary(u) {
  let sum = 0;
  const lines = Object.entries(u.cart).map(([i, n]) => {
    const p = PRODUCTS[i];
    sum += p[2] * n;
    return `${p[idx(u)]} × ${n} = ${p[2] * n} ₸`;
  });
  return `${lines.join('\n')}\n\n${TEXT[u.lang].total}: ${sum} ₸`;
}

const hasItems = u => Object.keys(u.cart).length > 0;

async function onButton(q) {
  const chat = q.message.chat.id;
  const u = getUser(chat);
  const [cmd, arg] = q.data.split(':');
  if (cmd === 'lang') u.lang = arg;
  const t = TEXT[u.lang];
  const added = cmd === 'add' && PRODUCTS[arg];
  if (added) u.cart[arg] = (u.cart[arg] || 0) + 1;
  await api('answerCallbackQuery', { callback_query_id: q.id, ...(added && { text: `${t.added}: ${added[idx(u)]}` }) });

  if (cmd === 'add') return;
  if (cmd === 'lang' || cmd === 'menu') { u.step = null; return menu(chat, u); }
  if (cmd === 'clear') { u.cart = {}; u.step = null; return menu(chat, u); }
  if (!hasItems(u)) return send(chat, t.empty, [[btn(t.back, 'menu')]]);
  if (cmd === 'cart') return send(chat, summary(u), [[btn(t.order, 'order')], [btn(t.clear, 'clear'), btn(t.back, 'menu')]]);
  if (cmd === 'order') { u.step = null; u.data = {}; return send(chat, t.how, [[btn(t.delivery, 'how:delivery'), btn(t.pickup, 'how:pickup')]]); }
  if (cmd === 'how') { u.data = { how: arg }; u.step = 'name'; return send(chat, t.name); }
  if (cmd === 'ok' && u.step === 'confirm') {
    u.step = null;
    const d = u.data;
    const from = q.from.username ? '@' + q.from.username : 'без username';
    const text = `🆕 Новый заказ\n\n${summary({ ...u, lang: 'ru' })}\n\n${TEXT.ru[d.how]}\nИмя: ${d.name}\nТелефон: ${d.phone}` +
      (d.address ? `\nАдрес: ${d.address}` : '') + `\nTelegram: ${from}`;
    const r = ADMIN ? await send(ADMIN, text) : { ok: false };
    if (!r.ok) { u.step = 'confirm'; console.log('Заказ не отправлен, проверьте ADMIN_CHAT_ID'); return send(chat, t.fail, [[btn(t.ok, 'ok'), btn(t.cancel, 'menu')]]); }
    u.cart = {};
    return send(chat, t.done, [[btn(t.back, 'menu')]]);
  }
}

async function onMessage(m) {
  const chat = m.chat.id;
  if (m.chat.type !== 'private') return;
  const u = getUser(chat);
  const text = (m.text || (m.contact && m.contact.phone_number) || '').trim();
  if (text === '/id') return send(chat, `ID: ${chat}`);
  if (text === '/start' || !u.step || u.step === 'confirm') {
    u.step = null;
    return send(chat, 'Выберите язык / Тілді таңдаңыз', [[btn('Русский', 'lang:ru'), btn('Қазақша', 'lang:kk')]]);
  }
  const t = TEXT[u.lang];
  if (!text) return send(chat, t[u.step]);
  u.data[u.step] = text.slice(0, 200);
  if (u.step === 'name') { u.step = 'phone'; return send(chat, t.phone); }
  if (u.step === 'phone' && u.data.how === 'delivery') { u.step = 'address'; return send(chat, t.address); }
  u.step = 'confirm';
  const d = u.data;
  return send(chat, `${t.check}\n\n${summary(u)}\n\n${t[d.how]}\n${d.name}\n${d.phone}${d.address ? '\n' + d.address : ''}`,
    [[btn(t.ok, 'ok'), btn(t.cancel, 'menu')]]);
}

async function main() {
  if (!TOKEN) throw new Error('Нет токена: добавьте переменную BOT_TOKEN');
  console.log('[bot] запущен');
  let offset = 0;
  for (;;) {
    try {
      const r = await api('getUpdates', { offset, timeout: 30 });
      if (!r.ok) { console.log('[bot]', r.description); await new Promise(s => setTimeout(s, 10000)); continue; }
      for (const up of r.result) {
        offset = up.update_id + 1;
        try {
          if (up.message) await onMessage(up.message);
          if (up.callback_query) await onButton(up.callback_query);
        } catch (e) { console.log('[bot] ошибка:', e.message); }
      }
    } catch (e) { console.log('[bot] сеть:', e.message); await new Promise(s => setTimeout(s, 5000)); }
  }
}
main();
