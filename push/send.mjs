// Отправка push-напоминаний «Финансового цикла» через Web Push.
// Запускается из GitHub Actions (cron каждые 10 минут) или вручную:
//   node push/send.mjs
// Переменные окружения:
//   VAPID_PRIVATE_KEY  — секрет репозитория (обязательно для реальной отправки)
//   VAPID_SUBJECT      — mailto:… или https://… (по умолчанию страница приложения)
//   FORCE_TEST=1       — отправить тестовый пуш всем подписчикам (workflow_dispatch)
//   DRY_RUN=1          — ничего не отправлять и не писать, только показать, что ушло бы
//   FORCE_TODAY=YYYY-MM-DD, FORCE_HOUR=10 — для локальной проверки расписания
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.env.REPO_ROOT || process.cwd();
const DATA = path.join(ROOT, 'data');
const VAPID_PUBLIC_KEY = 'BHyJjXw4_tunoxhmv2hm-uPfNad2pneD-uLTl8Do2rVimCbYMgwzVI2IgeoVqw9Cve0Vxe492IbpwDpI1I4NvXA';
const DEFAULT_SUBJECT = 'https://muzruskuh.github.io/finance-cycle/';
const MONTHS_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const SUMMARY_THRESHOLD = 4;

const pad2 = n => String(n).padStart(2, '0');
const addMonth = ym => { const p = ym.split('-').map(Number); const d = new Date(Date.UTC(p[0], p[1], 1)); return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1); };
const dayNum = s => String(Number(s.split('-')[2]));
const dateShort = s => { const p = s.split('-').map(Number); return dayNum(s) + ' ' + MONTHS_GEN[p[1] - 1]; };
const dateShortY = s => { const p = s.split('-').map(Number); return dayNum(s) + ' ' + MONTHS_GEN[p[1] - 1] + ' ' + p[0]; };
function plural(n, forms) { // forms: [1, 2, 5]
  const a = Math.abs(n) % 100, b = a % 10;
  if (a > 10 && a < 20) return forms[2];
  if (b === 1) return forms[0];
  if (b >= 2 && b <= 4) return forms[1];
  return forms[2];
}
const fmt0 = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 });
const rub0 = n => fmt0.format(Math.round(n)).replace(/\u00A0/g, ' ') + ' ₽';

function moscowNow(date) {
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Moscow', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' });
  const parts = {};
  for (const p of fmt.formatToParts(date)) parts[p.type] = p.value;
  return { today: parts.year + '-' + parts.month + '-' + parts.day, hour: Number(parts.hour) };
}

/* ---------- Месячный цикл: только события с пушами (type !== 'display') ---------- */
function monthEvents(ym) {
  const y = Number(ym.slice(0, 4));
  if (y < 2027) return [];
  const D = d => ym + '-' + pad2(d);
  const L = [];
  const add = o => L.push(Object.assign({ scope: 'month', ym }, o));
  add({ key: 'side1-' + ym, date: D(10), notifyFrom: D(5), type: 'action', kind: 'contribution', amount: 45000, seq: 2, title: 'Подработка → внести 45 000 ₽' });
  add({ key: 'topup1-' + ym, date: D(10), notifyFrom: D(5), type: 'action', kind: 'topup', amount: 24700, seq: 3, title: 'Пополнить Т-Банк на 24 700 ₽' });
  add({ key: 'transfer1-' + ym, date: D(10), notifyFrom: D(5), type: 'action', kind: 'transfer', seq: 4, title: 'Перевести с Т-Банка на Сбер 15 000 ₽' });
  add({ key: 'control10-' + ym, date: D(10), notifyFrom: D(10), type: 'control', threshold: 25000, seq: 5, title: 'Контроль трат: ≥ 25 000 ₽ с начала месяца' });
  add({ key: 'side2-' + ym, date: D(25), notifyFrom: D(20), type: 'action', kind: 'contribution', amount: 45000, seq: 8, title: 'Подработка, 2-я часть → внести 45 000 ₽' });
  add({ key: 'topup2-' + ym, date: D(25), notifyFrom: D(20), type: 'action', kind: 'topup', amount: 24700, seq: 9, title: 'Пополнить Т-Банк на 24 700 ₽' });
  add({ key: 'transfer2-' + ym, date: D(25), notifyFrom: D(20), type: 'action', kind: 'transfer', seq: 10, title: 'Перевести с Т-Банка на Сбер 15 000 ₽' });
  add({ key: 'control25-' + ym, date: D(25), notifyFrom: D(25), type: 'control', threshold: 50000, seq: 11, title: 'Контроль трат: ≥ 50 000 ₽ за месяц' });
  add({ key: 'npd-' + ym, date: D(28), notifyFrom: D(26), type: 'action', kind: 'npd', amount: 3600, seq: 13, title: 'Оплатить НПД 3 600 ₽ в «Мой налог»' });
  return L;
}

/* ---------- Годовой календарь ---------- */
const YEAR_EVENTS = [
  { key: 'vtb-rollover', scope: 'year', date: '2026-12-31', notifyFrom: '2026-12-25', type: 'action', kind: 'vtb', seq: 1, title: 'Вклад ВТБ → накопительный «ВТБ»' },
  { key: 'alpha-rollover', scope: 'year', date: '2027-01-15', notifyFrom: '2027-01-08', type: 'action', kind: 'alpha', seq: 2, title: 'Закрыть вклад Альфы → открыть «ЗП2»' },
  { key: 'zp1-reached', scope: 'year', date: '2027-04-27', notifyFrom: '2027-04-20', type: 'trigger', seq: 3, title: 'Триггер 850: «ЗП1» заполнен' },
  { key: 'sverka-mortgage', scope: 'year', date: '2027-06-27', notifyFrom: '2027-06-20', type: 'reconciliation', target: 2089000, seq: 4, title: 'Сверка: взнос 2 000 000 ₽ собран' },
  { key: 'deal', scope: 'year', date: '2027-07-26', due: '2027-07-31', notifyFrom: '2027-07-20', type: 'deal', seq: 5, title: 'Окно сделки: 26–31 июля' },
  { key: 'chk-2027-04-30', scope: 'year', date: '2027-04-30', notifyFrom: '2027-04-25', type: 'reconciliation', target: 1850000, seq: 6 },
  { key: 'chk-2027-06-30', scope: 'year', date: '2027-06-30', notifyFrom: '2027-06-25', type: 'reconciliation', target: 2089000, seq: 7 },
  { key: 'chk-2027-07-31', scope: 'year', date: '2027-07-31', notifyFrom: '2027-07-26', type: 'reconciliation', target: 2211000, seq: 8 },
  { key: 'chk-2027-09-30', scope: 'year', date: '2027-09-30', notifyFrom: '2027-09-25', type: 'reconciliation', target: 2458000, seq: 9 },
  { key: 'zp3-open', scope: 'year', date: '2027-11-10', notifyFrom: '2027-11-01', type: 'action', kind: 'open-zp3', seq: 10, title: 'Триггер 850: откройте счёт «ЗП3» до 10 ноября' },
  { key: 'chk-2027-12-31', scope: 'year', date: '2027-12-31', notifyFrom: '2027-12-26', type: 'reconciliation', target: 2838000, seq: 11 }
];

function titleOf(e) {
  if (e.title) return e.title;
  if (e.type === 'reconciliation' && e.target) return 'Сверка: сумма всех счетов ≈ ' + rub0(e.target);
  return e.key;
}

function isSuppressed(e, done) {
  const deal = done['deal'] && done['deal'].dealOutcome;
  if (deal !== 'done') return false;
  if (e.key === 'deal') return false;
  if (e.key === 'chk-2027-07-31') return true;
  return e.date > '2027-07-31';
}

function activeEvents(today, done) {
  const out = [];
  const curYM = today.slice(0, 7);
  if (curYM >= '2027-01') {
    let ym = '2027-01';
    let guard = 0;
    while (ym <= curYM && guard++ < 700) {
      for (const e of monthEvents(ym)) {
        if (e.notifyFrom <= today && !done[e.key] && !isSuppressed(e, done)) out.push(e);
      }
      ym = addMonth(ym);
    }
  }
  for (const e of YEAR_EVENTS) {
    if (e.notifyFrom <= today && !done[e.key] && !isSuppressed(e, done)) out.push(e);
  }
  out.sort((a, b) => {
    const da = a.due || a.date, db = b.due || b.date;
    if (da !== db) return da < db ? -1 : 1;
    return a.seq - b.seq;
  });
  return out;
}

function pushPayload(e, today) {
  const due = e.due || e.date;
  const when = due === today ? 'срок — сегодня' : (due < today ? 'срок был ' + dateShort(due) : 'до ' + dateShort(due));
  let action;
  if (e.type === 'control') action = 'Внесите фактические траты в приложении — оно подскажет, сколько докинуть.';
  else if (e.type === 'reconciliation') action = 'Введите сумму всех счетов в приложении.';
  else if (e.type === 'deal') action = 'Снятие со счетов — только после капитализации 26.06 (или 26.07, если сделка в конце июля). Откройте приложение и отметьте исход сделки.';
  else action = 'Отметьте «Выполнено» в приложении — напоминание снимется.';
  return { title: titleOf(e), body: when.charAt(0).toUpperCase() + when.slice(1) + '. ' + action, tag: 'fincycle-' + e.key, url: './' };
}

function summaryPayload(due, today) {
  const names = due.slice(0, 3).map(titleOf);
  const rest = due.length - names.length;
  const tail = rest > 0 ? ' и ещё ' + rest : '';
  return {
    title: 'Финансовый цикл: ' + due.length + ' ' + plural(due.length, ['напоминание ждёт', 'напоминания ждут', 'напоминаний ждут']) + ' отметки',
    body: names.join('; ') + tail + '. Откройте приложение, чтобы отметить выполненное.',
    tag: 'fincycle-summary',
    url: './'
  };
}

/* ---------- Файлы данных ---------- */
function readJson(rel, fallback) {
  try {
    const raw = fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/^\uFEFF/, '');
    const obj = JSON.parse(raw);
    return obj && typeof obj === 'object' ? obj : fallback;
  } catch (e) { return fallback; }
}
function writeJson(rel, obj) {
  fs.mkdirSync(path.dirname(path.join(ROOT, rel)), { recursive: true });
  fs.writeFileSync(path.join(ROOT, rel), JSON.stringify(obj, null, 2) + '\n', 'utf8');
}
function diffDays(a, b) {
  const pa = a.split('-').map(Number), pb = b.split('-').map(Number);
  return Math.round((Date.UTC(pb[0], pb[1] - 1, pb[2]) - Date.UTC(pa[0], pa[1] - 1, pa[2])) / 86400000);
}

/* ---------- Основной сценарий ---------- */
const now = new Date();
const msk = moscowNow(now);
const today = process.env.FORCE_TODAY || msk.today;
const hour = process.env.FORCE_HOUR !== undefined ? Number(process.env.FORCE_HOUR) : msk.hour;
const dry = process.env.DRY_RUN === '1';
const forceTest = process.env.FORCE_TEST === '1' || process.env.FORCE_TEST === 'true';

/* Диагностика (workflow_dispatch → check): приватный ключ VAPID соответствует публичному в приложении,
   а payload шифруется для тестовой подписки. Ничего не отправляет и не пишет. */
if (process.env.VAPID_CHECK === '1') {
  const priv = process.env.VAPID_PRIVATE_KEY;
  if (!priv) { console.error('VAPID_CHECK: VAPID_PRIVATE_KEY не задан'); process.exit(1); }
  const crypto = await import('node:crypto');
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.setPrivateKey(Buffer.from(priv, 'base64url'));
  const derived = ecdh.getPublicKey().toString('base64url');
  const match = derived === VAPID_PUBLIC_KEY;
  console.log('VAPID ключи: приватный задан (длина ' + priv.length + '), публичный из приватного ' + derived.slice(0, 12) + '…, совпадает с ключом в приложении и отправщике: ' + (match ? 'ДА' : 'НЕТ'));
  const webpush = (await import('web-push')).default;
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || DEFAULT_SUBJECT, VAPID_PUBLIC_KEY, priv);
  const e2 = crypto.createECDH('prime256v1');
  e2.generateKeys();
  const fakeSub = { endpoint: 'https://example.invalid/push/test', keys: { p256dh: e2.getPublicKey().toString('base64url'), auth: crypto.randomBytes(16).toString('base64url') } };
  const req = webpush.generateRequestDetails(fakeSub, JSON.stringify({ title: 'Тест', body: 'Проверка шифрования' }), { TTL: 60 });
  console.log('Web Push: payload зашифрован (' + (req.body ? req.body.length : 0) + ' байт), VAPID-заголовок: ' + (req.headers.Authorization ? 'есть' : 'нет') + ', Content-Encoding: ' + (req.headers['Content-Encoding'] || req.headers['content-encoding'] || '—'));
  process.exit(match ? 0 : 1);
}

const stateDoc = readJson('data/state.json', { done: {}, extra: [] });
const done = (stateDoc && stateDoc.done && typeof stateDoc.done === 'object') ? stateDoc.done : {};
const subsDoc = readJson('data/subs.json', { subscriptions: [] });
let subs = Array.isArray(subsDoc.subscriptions) ? subsDoc.subscriptions.slice() : [];
const sentDoc = readJson('data/sent.json', { sent: {} });
let sent = (sentDoc && sentDoc.sent && typeof sentDoc.sent === 'object') ? sentDoc.sent : {};

let webpush = null;
if (!dry) {
  if (subs.length) {
    const priv = process.env.VAPID_PRIVATE_KEY;
    if (!priv) { console.error('VAPID_PRIVATE_KEY не задан (секрет репозитория)'); process.exit(1); }
    webpush = (await import('web-push')).default;
    webpush.setVapidDetails(process.env.VAPID_SUBJECT || DEFAULT_SUBJECT, VAPID_PUBLIC_KEY, priv);
  }
}

function isGone(err) {
  return !!(err && (err.statusCode === 404 || err.statusCode === 410));
}

async function deliver(items) {
  // items: [{ keys: [eventKey...], payload }]
  let ok = 0, failed = 0;
  const dead = new Set();
  const deliveredKeys = new Set();
  for (const item of items) {
    let any = false;
    for (const sub of subs) {
      if (!sub || !sub.endpoint) continue;
      if (dry) {
        console.log('[dry]', item.keys.join(','), '→', String(sub.endpoint).slice(0, 48) + '…', '|', item.payload.title, '|', item.payload.body);
        any = true;
        continue;
      }
      try {
        await webpush.sendNotification(sub, JSON.stringify(item.payload), { TTL: 86400, urgency: 'normal' });
        ok++; any = true;
      } catch (err) {
        if (isGone(err)) { dead.add(sub.endpoint); console.log('подписка устарела:', String(sub.endpoint).slice(0, 48) + '…', err.statusCode); }
        else { failed++; console.log('ошибка отправки', item.keys.join(','), err && err.statusCode, err && err.body ? String(err.body).slice(0, 200) : (err && err.message)); }
      }
    }
    if (any && !dry) for (const k of item.keys) deliveredKeys.add(k);
  }
  return { ok, failed, dead, deliveredKeys };
}

if (forceTest) {
  if (!subs.length) { console.log('Тестовый режим: подписчиков пока нет — нечего отправлять.'); process.exit(0); }
  const res = await deliver([{ keys: ['__test__'], payload: { title: 'Финансовый цикл', body: 'Тестовый пуш: связь работает. Напоминания приходят каждый день в 10:00 МСК, пока не отмечено «Выполнено».', tag: 'fincycle-test', url: './' } }]);
  if (!dry) {
    if (res.dead.size) { subs = subs.filter(s => !res.dead.has(s.endpoint)); writeJson('data/subs.json', { version: 1, subscriptions: subs }); }
    console.log('Тест: доставлено', res.ok, 'ошибок', res.failed, 'удалено подписок', res.dead.size);
    if (res.failed > 0 && res.ok === 0 && res.dead.size === 0) process.exitCode = 1;
  }
  process.exit();
}

if (hour < 10) {
  console.log('МСК ' + today + ' ' + pad2(hour) + ':xx — до 10:00 пуши не отправляем.');
  process.exit(0);
}

const dueAll = activeEvents(today, done);
const due = dueAll.filter(e => sent[e.key] !== today);
console.log('Сегодня ' + today + ': активных напоминаний ' + dueAll.length + ', к отправке ' + due.length + ', подписок ' + subs.length + '.');

if (!due.length) {
  // почистим старый журнал
  const fresh = {};
  for (const k of Object.keys(sent)) if (typeof sent[k] === 'string' && diffDays(sent[k], today) <= 60) fresh[k] = sent[k];
  if (Object.keys(fresh).length !== Object.keys(sent).length && !dry) writeJson('data/sent.json', { version: 1, sent: fresh });
  console.log('Отправлять нечего.');
  process.exit(0);
}
if (!subs.length) {
  if (dry) {
    console.log('[dry] подписок нет — показываю, что ушло бы:');
    subs = [{ endpoint: 'dry-run' }];
  } else {
    console.log('Подписок пока нет — пуши не отправлены. Подпишитесь в приложении на вкладке «Пуши».');
    process.exit(0);
  }
}

const items = due.length > SUMMARY_THRESHOLD
  ? [{ keys: due.map(e => e.key), payload: summaryPayload(due, today) }]
  : due.map(e => ({ keys: [e.key], payload: pushPayload(e, today) }));

const res = await deliver(items);
console.log('Итог: доставлено ' + res.ok + ', ошибок ' + res.failed + ', устаревших подписок ' + res.dead.size + '.');

if (!dry) {
  if (res.dead.size) {
    subs = subs.filter(s => !res.dead.has(s.endpoint));
    writeJson('data/subs.json', { version: 1, subscriptions: subs });
  }
  if (res.deliveredKeys.size) {
    for (const k of res.deliveredKeys) sent[k] = today;
    const fresh = {};
    for (const k of Object.keys(sent)) if (typeof sent[k] === 'string' && diffDays(sent[k], today) <= 60) fresh[k] = sent[k];
    writeJson('data/sent.json', { version: 1, sent: fresh });
  }
  if (res.failed > 0 && res.ok === 0 && res.dead.size === 0) process.exitCode = 1;
}
