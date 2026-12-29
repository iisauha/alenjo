(function() {
// ============================================
// SUPABASE INIT
// ============================================
var SUPABASE_URL = 'https://itkufrockebnlzcroigc.supabase.co';
var SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Iml0a3Vmcm9ja2Vibmx6Y3JvaWdjIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzU2OTczNjYsImV4cCI6MjA5MTI3MzM2Nn0.mhOwZBwegogIb-yjYzxS4ROQdc4Tc8xLMNlHcDfozzI';

// Passkeys (beta) give a consistent native Face ID prompt on iPhone and Mac
var sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { experimental: { passkey: true } }
});

// ============================================
// SHOW-OFF MODE
// ============================================
// Settings → Show-off mode: the whole app runs on made-up names and numbers so you can show it
// to someone. Nothing touches your account: reads of your money come from fake data made on
// this phone (new every time), and every write to the server is dropped. It lives only in
// memory, so it ends when the app closes, locks or signs out (turning it off restarts the app,
// which asks for Face ID before your real numbers come back).
var demo = null;
function demoOn() { return !!demo; }
// Data copies kept on this phone that would otherwise pick up fake values
var DEMO_SHADOW = { alenjo_set_sums: 1, alenjo_last_name: 1, alenjo_last_avatar: 1, alenjo_tx_view: 1, alenjo_last_tx_sync: 1, alenjo_signed_urls: 1, alenjo_notif_settings: 1, alenjo_card_open: 1 };
var demoStore = {};
(function guardStorage() {
  var P = Storage.prototype, get = P.getItem, set = P.setItem, rem = P.removeItem;
  P.getItem = function(k) { if (demo && this === window.localStorage && DEMO_SHADOW[k]) return demoStore.hasOwnProperty(k) ? demoStore[k] : null; return get.call(this, k); };
  P.setItem = function(k, v) { if (demo && this === window.localStorage && DEMO_SHADOW[k]) { demoStore[k] = String(v); return; } return set.call(this, k, v); };
  // Removing is always safe to do for real (sign-out wipes still happen)
  P.removeItem = function(k) { if (this === window.localStorage) delete demoStore[k]; return rem.call(this, k); };
})();

// Fake tables (reads), keyed by table or function name
var DEMO_FAKED = { profiles: 1, accounts: 1, plaid_items: 1, synced_transactions: 1, transaction_actions: 1, category_budgets: 1 };
function demoRows(table) {
  if (table === 'profiles') return [demo.profile];
  if (table === 'accounts') return demo.accounts;
  if (table === 'synced_transactions') return demo.tx;
  return [];
}
// A stand-in for a Supabase query: remembers the calls, answers from fake data (or, for
// harmless settings tables, from the real ones read-only). Writes never reach the server.
function demoQuery(table, realFrom) {
  var calls = [], write = false;
  var q = new Proxy({}, {
    get: function(_, prop) {
      if (prop === 'then') return function(ok, bad) { return answer().then(ok, bad); };
      if (prop === 'catch') return function(bad) { return answer().catch(bad); };
      return function() {
        if (/^(insert|update|upsert|delete)$/.test(prop)) write = true;
        calls.push([prop, Array.prototype.slice.call(arguments)]);
        return q;
      };
    }
  });
  function answer() {
    if (write) return Promise.resolve({ data: null, error: null });
    if (!DEMO_FAKED[table]) {
      var b = realFrom(table);
      calls.forEach(function(c) { b = b[c[0]].apply(b, c[1]); });
      return Promise.resolve(b);
    }
    var rows = demoRows(table).slice(), one = false, range = null;
    calls.forEach(function(c) {
      var f = c[0], a = c[1];
      if (f === 'gte') rows = rows.filter(function(r) { return !(a[0] in r) || r[a[0]] >= a[1]; });
      else if (f === 'eq' && rows.length && a[0] in rows[0]) rows = rows.filter(function(r) { return String(r[a[0]]) === String(a[1]); });
      else if (f === 'range') range = a;
      else if (f === 'single' || f === 'maybeSingle') one = true;
    });
    if (range) rows = rows.slice(range[0], range[1] + 1);
    return Promise.resolve({ data: one ? (rows[0] || null) : rows, error: null });
  }
  return q;
}
(function guardClient() {
  var realFrom = sb.from.bind(sb), realRpc = sb.rpc.bind(sb);
  sb.from = function(t) { return demo ? demoQuery(t, realFrom) : realFrom(t); };
  sb.rpc = function(name, args) {
    if (!demo) return realRpc(name, args);
    var d = name === 'get_user_accounts' ? demo.accounts : name === 'get_user_holdings' ? demo.holdings
      : name === 'get_user_liabilities' ? demo.liabilities : name === 'get_first_connection_date' ? demo.since : null;
    return Promise.resolve({ data: d, error: null });
  };
  var st = sb.storage, realStorageFrom = st.from.bind(st);
  st.from = function(bucket) {
    var b = realStorageFrom(bucket);
    if (!demo) return b;
    var no = function() { return Promise.resolve({ data: null, error: { message: 'Not saved in Show-off mode' } }); };
    return { createSignedUrl: b.createSignedUrl.bind(b), createSignedUrls: b.createSignedUrls.bind(b), getPublicUrl: b.getPublicUrl.bind(b), upload: no, remove: no, update: no };
  };
  var fnDesc = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(sb), 'functions');
  if (fnDesc && fnDesc.get) Object.defineProperty(sb, 'functions', { get: function() {
    var f = fnDesc.get.call(sb);
    if (!demo) return f;
    return { invoke: function() { return Promise.resolve({ data: {}, error: null }); } };
  } });
  // Alenjo's server functions (sync, bank connections, push...) are skipped; logo search is read-only
  var realFetch = window.fetch.bind(window);
  window.fetch = function(url, opts) {
    var u = typeof url === 'string' ? url : (url && url.url) || '';
    if (demo && u.indexOf(SUPABASE_URL + '/functions/v1/') === 0 && u.indexOf('/functions/v1/logo-search') === -1) {
      return Promise.resolve(new Response(JSON.stringify({ success: true, added: 0, modified: 0, removed: 0, resolved: 0, needs_attention: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    }
    return realFetch(url, opts);
  };
})();

// ---- Made-up data, different every time ----
function buildDemo() {
  var R = function(a, b) { return a + Math.random() * (b - a); };
  var I = function(a, b) { return Math.floor(R(a, b + 1)); };
  var pick = function(arr) { return arr[I(0, arr.length - 1)]; };
  var cents = function(n) { return Math.round(n * 100) / 100; };
  var ymd = function(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  var mask = function() { return String(I(1000, 9999)); };
  var now = new Date(), today = ymd(now);
  var first = pick(['Jordan', 'Avery', 'Maya', 'Sam', 'Riley', 'Elena', 'Marcus', 'Priya', 'Noah', 'Camila']);
  var last = pick(['Rivera', 'Chen', 'Patel', 'Brooks', 'Nguyen', 'Carter', 'Reyes', 'Kim', 'Bennett', 'Okafor']);
  var start = new Date(now.getFullYear(), now.getMonth() - 2, 1);
  var since = new Date(start.getTime() + 86400000 * 3);
  var n = 0, run = now.getTime().toString(36), id = function(p) { return 'demo-' + p + '-' + run + '-' + (++n); };

  function acct(o) {
    var itemId = id('item');
    return Object.assign({
      id: id('acct'), plaid_item_id: itemId, is_hidden: false, is_manual: false, iso_currency_code: 'USD',
      created_at: since.toISOString(), balance_last_updated_at: now.toISOString(), nickname: null, card_design_id: null,
      bonus_target_amount: null, bonus_start_date: null, bonus_months: null, apy: null, exclude_from_totals: false,
      closed_at: null, plaid_last_checked_at: new Date(now.getTime() - I(5, 90) * 60000).toISOString(),
      institution_id: 'demo_' + o.logo, mask: mask(), plaid_account_id: id('pa'), balance_available: null, balance_limit: null,
      official_name: o.name, plaid_item_id_raw: itemId, institution_url: 'https://' + o.logo, institution_logo_domain: o.logo, all_item_ids: [itemId]
    }, o);
  }
  var checking = acct({ name: 'Everyday Checking', type: 'depository', subtype: 'checking', institution: 'Chase', logo: 'chase.com', balance_current: String(cents(R(2400, 8900))), sort_order: 0 });
  checking.balance_available = checking.balance_current;
  var savings = acct({ name: 'High Yield Savings', type: 'depository', subtype: 'savings', institution: 'Ally Bank', logo: 'ally.com', balance_current: String(cents(R(9000, 42000))), apy: 3.8, sort_order: 1 });
  var cardA = acct({ name: 'Sapphire Preferred', type: 'credit', subtype: 'credit card', institution: 'Chase', logo: 'chase.com', balance_current: '0', balance_limit: String(pick([12000, 15000, 18000])), sort_order: 2 });
  var cardB = acct({ name: 'Blue Cash Everyday', type: 'credit', subtype: 'credit card', institution: 'American Express', logo: 'americanexpress.com', balance_current: '0', balance_limit: String(pick([8000, 10000, 12500])), sort_order: 3 });
  var brokerage = acct({ name: 'Individual Brokerage', type: 'investment', subtype: 'brokerage', institution: 'Fidelity', logo: 'fidelity.com', balance_current: '0', sort_order: 4 });
  var loan = acct({ name: 'Student Loan', type: 'loan', subtype: 'student', institution: 'Nelnet', logo: 'nelnet.com', balance_current: String(cents(R(8000, 24000))), sort_order: 5 });
  var accounts = [checking, savings, cardA, cardB, brokerage, loan];

  // Purchases: [name, website, category, detailed, low, high, per-month odds weight]
  var SHOPS = [
    ['Starbucks', 'starbucks.com', 'FOOD_AND_DRINK', 'FOOD_AND_DRINK_COFFEE', 4.5, 9, 10],
    ['Blue Bottle Coffee', 'bluebottlecoffee.com', 'FOOD_AND_DRINK', 'FOOD_AND_DRINK_COFFEE', 5, 11, 4],
    ['Sweetgreen', 'sweetgreen.com', 'FOOD_AND_DRINK', 'FOOD_AND_DRINK_RESTAURANT', 13, 19, 5],
    ['Chipotle', 'chipotle.com', 'FOOD_AND_DRINK', 'FOOD_AND_DRINK_FAST_FOOD', 11, 17, 5],
    ['Shake Shack', 'shakeshack.com', 'FOOD_AND_DRINK', 'FOOD_AND_DRINK_FAST_FOOD', 12, 24, 2],
    ['Trader Joe’s', 'traderjoes.com', 'FOOD_AND_DRINK', 'FOOD_AND_DRINK_GROCERIES', 28, 95, 5],
    ['Whole Foods Market', 'wholefoodsmarket.com', 'FOOD_AND_DRINK', 'FOOD_AND_DRINK_GROCERIES', 35, 140, 3],
    ['Amazon', 'amazon.com', 'GENERAL_MERCHANDISE', 'GENERAL_MERCHANDISE_ONLINE_MARKETPLACES', 12, 120, 7],
    ['Target', 'target.com', 'GENERAL_MERCHANDISE', 'GENERAL_MERCHANDISE_SUPERSTORES', 18, 110, 3],
    ['Uniqlo', 'uniqlo.com', 'GENERAL_MERCHANDISE', 'GENERAL_MERCHANDISE_CLOTHING_AND_ACCESSORIES', 30, 140, 1],
    ['Uber', 'uber.com', 'TRANSPORTATION', 'TRANSPORTATION_TAXIS_AND_RIDE_SHARES', 11, 38, 5],
    ['MTA', 'mta.info', 'TRANSPORTATION', 'TRANSPORTATION_PUBLIC_TRANSIT', 2.9, 2.9, 8],
    ['Shell', 'shell.com', 'TRANSPORTATION', 'TRANSPORTATION_GAS', 35, 62, 2],
    ['AMC Theatres', 'amctheatres.com', 'ENTERTAINMENT', 'ENTERTAINMENT_TV_AND_MOVIES', 16, 38, 1],
    ['CVS', 'cvs.com', 'MEDICAL', 'MEDICAL_PHARMACIES_AND_SUPPLEMENTS', 6, 40, 2],
    ['Equinox', 'equinox.com', 'PERSONAL_CARE', 'PERSONAL_CARE_GYMS_AND_FITNESS_CENTERS', 25, 25, 1]
  ];
  var weighted = [];
  SHOPS.forEach(function(s) { for (var k = 0; k < s[6]; k++) weighted.push(s); });
  var tx = [];
  function add(o) {
    var d = o.date;
    tx.push(Object.assign({
      id: id('tx'), user_id: currentUser ? currentUser.id : null, plaid_item_id: o.acct.plaid_item_id, plaid_account_id: o.acct.plaid_account_id,
      authorized_date: d, authorized_datetime: d + 'T' + String(I(8, 21)).padStart(2, '0') + ':' + String(I(0, 59)).padStart(2, '0') + ':00Z',
      merchant_name: o.name, pending: false, type: o.amount < 0 ? 'income' : 'expense', enriched_logo_url: null,
      enriched_website: o.site || null, enriched_category_detailed: o.detailed, enriched_payment_channel: o.channel || 'in store',
      enriched_location_city: null, enriched_location_region: null, enriched_location_address: null, enriched_location_postal_code: null,
      enriched_location_lat: null, enriched_location_lon: null, enriched_location_store: null
    }, { name: o.name, amount: o.amount, date: d, category: o.category, subcategory: o.detailed }, o.extra || {}));
  }
  var owedA = 0, owedB = 0;
  for (var day = new Date(start); ymd(day) <= today; day.setDate(day.getDate() + 1)) {
    var d = ymd(day), dom = day.getDate(), recent = (now - day) < 2 * 86400000;
    for (var k = I(1, 4); k > 0; k--) {
      var s = pick(weighted), amt = cents(R(s[4], s[5])), card = pick([cardA, cardA, cardB, checking]);
      add({ acct: card, name: s[0], site: s[1], category: s[2], detailed: s[3], amount: amt, date: d, channel: s[1] === 'amazon.com' ? 'online' : 'in store', extra: recent && (k === 1 || Math.random() < 0.4) ? { pending: true } : null });
      if (card === cardA) owedA += amt; else if (card === cardB) owedB += amt;
    }
    if (dom === 1) add({ acct: checking, name: 'Greystar Rent', site: 'greystar.com', category: 'RENT_AND_UTILITIES', detailed: 'RENT_AND_UTILITIES_RENT', amount: 1850, date: d, channel: 'online' });
    if (dom === 5) { add({ acct: cardB, name: 'Netflix', site: 'netflix.com', category: 'ENTERTAINMENT', detailed: 'ENTERTAINMENT_TV_AND_MOVIES', amount: 15.49, date: d, channel: 'online' }); owedB += 15.49; }
    if (dom === 9) { add({ acct: cardA, name: 'Spotify', site: 'spotify.com', category: 'ENTERTAINMENT', detailed: 'ENTERTAINMENT_MUSIC_AND_AUDIO', amount: 11.99, date: d, channel: 'online' }); owedA += 11.99; }
    if (dom === 12) add({ acct: checking, name: 'Con Edison', site: 'coned.com', category: 'RENT_AND_UTILITIES', detailed: 'RENT_AND_UTILITIES_GAS_AND_ELECTRICITY', amount: cents(R(62, 118)), date: d, channel: 'online' });
    if (dom === 15 || dom === 30 || (dom === 28 && day.getMonth() === 1)) add({ acct: checking, name: 'Northwind Labs Payroll', category: 'INCOME', detailed: 'INCOME_WAGES', amount: -cents(R(2650, 2900)), date: d, channel: 'other' });
    if (dom === 16) add({ acct: checking, name: 'To High Yield Savings', category: 'TRANSFER_OUT', detailed: 'TRANSFER_OUT_SAVINGS', amount: 500, date: d, channel: 'other' }),
      add({ acct: savings, name: 'From Everyday Checking', category: 'TRANSFER_IN', detailed: 'TRANSFER_IN_SAVINGS', amount: -500, date: d, channel: 'other' });
    if (dom === 20) add({ acct: checking, name: 'Nelnet Student Loan', site: 'nelnet.com', category: 'LOAN_PAYMENTS', detailed: 'LOAN_PAYMENTS_STUDENT_LOAN_PAYMENT', amount: 285, date: d, channel: 'online' });
    if (dom === 25) {
      var payA = cents(owedA * R(0.7, 0.95)), payB = cents(owedB * R(0.7, 0.95));
      add({ acct: checking, name: 'Chase Card Payment', site: 'chase.com', category: 'LOAN_PAYMENTS', detailed: 'LOAN_PAYMENTS_CREDIT_CARD_PAYMENT', amount: payA, date: d, channel: 'online' });
      add({ acct: cardA, name: 'Payment Thank You', site: 'chase.com', category: 'LOAN_PAYMENTS', detailed: 'LOAN_PAYMENTS_CREDIT_CARD_PAYMENT', amount: -payA, date: d, channel: 'online' });
      add({ acct: checking, name: 'Amex Card Payment', site: 'americanexpress.com', category: 'LOAN_PAYMENTS', detailed: 'LOAN_PAYMENTS_CREDIT_CARD_PAYMENT', amount: payB, date: d, channel: 'online' });
      add({ acct: cardB, name: 'Payment Received', site: 'americanexpress.com', category: 'LOAN_PAYMENTS', detailed: 'LOAN_PAYMENTS_CREDIT_CARD_PAYMENT', amount: -payB, date: d, channel: 'online' });
      owedA -= payA; owedB -= payB;
    }
    if (dom === 28) add({ acct: savings, name: 'Interest Paid', category: 'INCOME', detailed: 'INCOME_INTEREST_EARNED', amount: -cents(+savings.balance_current * 0.038 / 12), date: d, channel: 'other' });
  }
  tx.sort(function(a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; });
  cardA.balance_current = String(cents(Math.max(owedA, R(180, 600))));
  cardB.balance_current = String(cents(Math.max(owedB, R(90, 400))));

  // Investments
  var HOLD = [['Vanguard Total Stock Market ETF', 'VTI', 'etf', R(255, 300)], ['Apple Inc.', 'AAPL', 'equity', R(190, 240)],
    ['Microsoft Corporation', 'MSFT', 'equity', R(400, 480)], ['Vanguard Total International Stock ETF', 'VXUS', 'etf', R(58, 68)],
    ['NVIDIA Corporation', 'NVDA', 'equity', R(120, 170)]];
  var holdings = HOLD.map(function(h) {
    var qty = cents(R(4, 60)), price = cents(h[3]), value = cents(qty * price);
    return { id: id('h'), account_id: brokerage.id, security_id: id('sec'), quantity: qty, cost_basis: cents(value * R(0.7, 1.05)),
      institution_value: value, institution_price: price, institution_price_as_of: today, iso_currency_code: 'USD',
      security_name: h[0], ticker_symbol: h[1], security_type: h[2], close_price: price };
  });
  brokerage.balance_current = String(cents(holdings.reduce(function(s, h) { return s + h.institution_value; }, 0)));
  // Assets minus liabilities comes out to exactly the Available number (checking minus cards):
  // the loan balances out savings plus investments
  loan.balance_current = String(cents(+savings.balance_current + +brokerage.balance_current));

  // Cards and loan details (due dates a week or two out)
  var due = function(days) { return ymd(new Date(now.getTime() + days * 86400000)); };
  function cardLiab(a, days) {
    var stmt = cents(+a.balance_current * R(0.6, 0.9));
    return { id: id('l'), user_id: null, account_id: a.id, liability_type: 'credit', apr_purchase: cents(R(20, 28)), apr_cash: 29.99, apr_balance_transfer: null,
      is_overdue: false, last_payment_amount: cents(R(200, 900)), last_payment_date: due(-20), last_statement_balance: stmt,
      last_statement_issue_date: due(days - 25), minimum_payment_amount: cents(Math.max(35, stmt * 0.02)), next_payment_due_date: due(days),
      account_name: a.name, balance_current: a.balance_current, balance_limit: a.balance_limit, nickname: null,
      account_type: 'credit', account_subtype: 'credit card', institution: a.institution };
  }
  var liabilities = [
    { id: id('l'), user_id: null, account_id: loan.id, liability_type: 'student', interest_rate: 4.99, loan_name: 'Direct Unsubsidized',
      loan_status: 'repayment', origination_date: '2019-08-15', origination_principal: Math.round(+loan.balance_current * 1.2 / 1000) * 1000, outstanding_interest: cents(R(20, 90)),
      expected_payoff_date: '2031-06-01', ytd_interest_paid: cents(R(500, 900)), ytd_principal_paid: cents(R(1800, 2600)),
      repayment_plan: 'Standard', last_payment_amount: 285, last_payment_date: due(-14), minimum_payment_amount: 285,
      next_payment_due_date: due(16), is_overdue: false, account_name: loan.name, balance_current: loan.balance_current,
      balance_limit: null, nickname: null, account_type: 'loan', account_subtype: 'student', institution: loan.institution },
    cardLiab(cardA, I(6, 14)), cardLiab(cardB, I(9, 20))
  ];

  return {
    profile: { id: currentUser ? currentUser.id : null, display_name: first + ' ' + last, avatar_url: null, tab_order: userProfile ? userProfile.tab_order : null },
    email: first.toLowerCase() + '.' + last.toLowerCase() + '@example.com',
    accounts: accounts, tx: tx, holdings: holdings, liabilities: liabilities, since: since.toISOString()
  };
}

// Supabase returns at most 1000 rows per request. Page through so large
// tables (transactions, transaction actions) are never silently cut off.
async function fetchAllRows(buildQuery) {
  var PAGE = 1000;
  var all = [];
  for (var from = 0; ; from += PAGE) {
    var r = await buildQuery().range(from, from + PAGE - 1);
    if (r.error) return { data: all.length ? all : null, error: r.error };
    all = all.concat(r.data || []);
    if (!r.data || r.data.length < PAGE) break;
  }
  return { data: all, error: null };
}

// ============================================
// DOM REFS
// ============================================
var $ = function(sel) { return document.querySelector(sel); };
var authForm = $('#auth-form');
var authEmail = $('#auth-email');
var authPassword = $('#auth-password');
var authSubmit = $('#auth-submit');
var authError = $('#auth-error');
var authFaceId = $('#auth-faceid');
var btnConnectPlaid = $('#btn-connect-plaid');
var btnAddAccount = $('#btn-add-account');
// (removed investing button ref)
var connectCta = $('#connect-cta');
var sectionBanks = $('#section-banks');
var sectionCredit = $('#section-credit');
var listBanks = $('#list-banks');
var listCredit = $('#list-credit');
var banksTotal = $('#banks-total');
var creditTotal = $('#credit-total');
var loading = $('#loading');
var headerAvatar = $('#header-avatar');
var headerName = $('#header-name');

var currentUser = null;
var userProfile = null;
var showAvailable = localStorage.getItem('alenjo_show_available') !== 'false';
// Privacy: long-press the Available number to hide every amount (like Robinhood). Remembered on this device.
var hideMoney = (function() { try { return localStorage.getItem('alenjo_hide_money') === '1'; } catch (e) { return false; } })();
var cachedAccounts = null;

// ============================================
// BETA GATE + SIGNUP
// ============================================
var betaForm = $('#beta-form');
var betaCode = $('#beta-code');
var betaSubmit = $('#beta-submit');
var betaError = $('#beta-error');
var signupForm = $('#signup-form');
var signupName = $('#signup-name');
var signupEmail = $('#signup-email');
var signupPassword = $('#signup-password');
var signupSubmit = $('#signup-submit');
var signupError = $('#signup-error');
var signupSuccess = $('#signup-success');

$('#btn-goto-beta').addEventListener('click', function() { showScreen('beta'); });
$('#btn-back-to-login').addEventListener('click', function() { showScreen('login'); });
$('#btn-back-to-login-from-signup').addEventListener('click', function() { showScreen('login'); });

var validatedBetaCode = '';

betaForm.addEventListener('submit', async function(e) {
  e.preventDefault();
  betaSubmit.disabled = true;
  betaError.hidden = true;
  betaSubmit.textContent = 'Checking...';

  try {
    var res = await fetch(SUPABASE_URL + '/functions/v1/validate-beta-code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: betaCode.value.trim() })
    });
    var data = await res.json();
    if (data.valid) {
      validatedBetaCode = betaCode.value.trim();
      betaCode.value = '';
      showScreen('signup');
    } else {
      betaError.textContent = 'Invalid beta code.';
      betaError.hidden = false;
    }
  } catch (err) {
    betaError.textContent = 'Something went wrong. Try again.';
    betaError.hidden = false;
  }

  betaSubmit.disabled = false;
  betaSubmit.textContent = 'Continue';
});

signupForm.addEventListener('submit', async function(e) {
  e.preventDefault();
  signupSubmit.disabled = true;
  signupError.hidden = true;
  signupSuccess.hidden = true;
  signupSubmit.textContent = 'Creating account...';

  var name = signupName.value.trim();
  var email = signupEmail.value.trim();
  var password = signupPassword.value;

  // Ask the server for a one-time sign-up ticket for this email
  try {
    var ticketRes = await fetch(SUPABASE_URL + '/functions/v1/validate-beta-code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: validatedBetaCode, email: email })
    });
    var ticket = await ticketRes.json();
    if (!ticket.valid) throw new Error('invalid');
  } catch (err) {
    signupError.textContent = 'Your beta code expired. Go back and enter it again.';
    signupError.hidden = false;
    signupSubmit.disabled = false;
    signupSubmit.textContent = 'Create Account';
    return;
  }

  var result = await sb.auth.signUp({
    email: email,
    password: password,
    options: { data: { full_name: name } }
  });

  if (result.error) {
    signupError.textContent = result.error.message;
    signupError.hidden = false;
    signupSubmit.disabled = false;
    signupSubmit.textContent = 'Create Account';
    return;
  }

  signupSuccess.textContent = 'Account created! Check your email to confirm, then sign in.';
  signupSuccess.hidden = false;
  signupForm.reset();
  signupSubmit.disabled = false;
  signupSubmit.textContent = 'Create Account';

  setTimeout(function() { showScreen('login'); }, 3000);
});

// ============================================
// AUTH (sign-in; new accounts go through the beta gate above)
// ============================================
var signingIn = false;
function setSigningIn(on) {
  signingIn = on;
  authSubmit.disabled = on;
  authSubmit.textContent = on ? 'Signing in…' : 'Sign in';
  authForm.classList.toggle('is-busy', on);
}

// ---- Trusted device (two-step sign-in): keep the code-verified session on this device for
// 30 days. Opening or unlocking still needs Face ID or your password, checked on a side
// client so the kept session (which passed the code step) is never replaced.
var TRUST_DAYS = 30;
// Read the session's own sign-in level (the token says whether the code step was done) without
// asking supabase-js, whose checks can fail on iPhone when two things touch the session at once.
function sessionAal(session) {
  try {
    var p = session.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(p + '='.repeat((4 - p.length % 4) % 4))).aal || 'aal1';
  } catch (e) { return 'aal1'; }
}
// Does this session still owe the two-step code? Known from the session when possible; otherwise
// asked (with retries). If it can't be confirmed, the answer is "yes": ask for the code rather than
// open the app with a session the database won't show data to.
async function sessionNeedsCode(session) {
  if (!session || !session.user) return false;
  if (sessionAal(session) === 'aal2') return false;
  var f = session.user.factors;
  if (Array.isArray(f)) return f.some(function(x) { return x.status === 'verified'; });
  for (var i = 0; i < 3; i++) {
    try {
      var lvl = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
      if (lvl.data) return lvl.data.nextLevel === 'aal2' && lvl.data.currentLevel !== 'aal2';
    } catch (e) {}
    await new Promise(function(r) { setTimeout(r, 300 * (i + 1)); });
  }
  return true;
}
async function getSessionSafe() {
  for (var i = 0; i < 3; i++) {
    try { return (await sb.auth.getSession()).data.session; } catch (e) { await new Promise(function(r) { setTimeout(r, 300 * (i + 1)); }); }
  }
  return null;
}
function trustedFor() { try { var t = JSON.parse(localStorage.getItem('alenjo_trusted') || 'null'); return t && t.until > Date.now() ? t : null; } catch (e) { return null; } }
function setTrusted(uid) { try { localStorage.setItem('alenjo_trusted', JSON.stringify({ uid: uid, until: Date.now() + TRUST_DAYS * 86400000 })); } catch (e) {} }
function clearTrusted() { try { localStorage.removeItem('alenjo_trusted'); } catch (e) {} }
// The 30 days are up (the record is still here but past its date)
function trustExpired() { try { var t = JSON.parse(localStorage.getItem('alenjo_trusted') || 'null'); return !!(t && t.until <= Date.now()); } catch (e) { return false; } }
var resumeSession = null;   // a kept session waiting for Face ID or your password
var awaitingUnlock = false;
async function keepOrSignOut() {
  var t = trustedFor();
  if (t) {
    var s = await getSessionSafe();
    if (s && s.user && s.user.id === t.uid && sessionAal(s) === 'aal2') { resumeSession = s; awaitingUnlock = true; return; }
  }
  clearTrusted();
  return sb.auth.signOut({ scope: 'local' });
}
async function verifyOnSide(kind, email, password) {
  var c = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false, storageKey: 'alenjo-side-check' } });
  var r = kind === 'passkey' ? await c.auth.signInWithPasskey() : await c.auth.signInWithPassword({ email: email, password: password });
  var uid = resumeSession ? resumeSession.user.id : (currentUser && currentUser.id);
  var ok = !r.error && r.data && r.data.session && r.data.session.user.id === uid;
  c.auth.signOut({ scope: 'local' }).catch(function() {});
  return { ok: !!ok, error: r.error };
}
async function finishResume() {
  awaitingUnlock = false;
  var s = (await sb.auth.getSession()).data.session || resumeSession;
  resumeSession = null;
  finishSignIn(s);
}
async function dropResume() {
  clearTrusted(); resumeSession = null; awaitingUnlock = false;
  await sb.auth.signOut({ scope: 'local' });
}

authForm.addEventListener('submit', async function(e) {
  e.preventDefault();
  if (signingIn) return;
  setSigningIn(true);
  authError.hidden = true;

  var email = authEmail.value.trim();
  var password = authPassword.value;

  // Trusted device: check the password on the side and open with the kept session
  if (resumeSession) {
    if (email.toLowerCase() !== String(resumeSession.user.email || '').toLowerCase()) {
      await dropResume();
    } else {
      var v = await verifyOnSide('password', email, password);
      if (!v.ok) { authError.textContent = (v.error && v.error.message) || 'That password isn’t right.'; authError.hidden = false; setSigningIn(false); return; }
      try { localStorage.setItem('alenjo_last_email', email); } catch (x) {}
      finishResume();
      return;
    }
  }

  var result = await sb.auth.signInWithPassword({ email: email, password: password });

  if (result.error) {
    authError.textContent = result.error.message;
    authError.hidden = false;
    setSigningIn(false);
    return;
  }

  // Stay in "Signing in…" until your accounts have loaded and Home is
  // showing (showScreen('app') resets it), so it never looks stuck.
  try { localStorage.setItem('alenjo_last_email', email); } catch (e) {}
});

// Remembered email: show it masked with a "Not you?" escape hatch.
// The real email input stays in the form (just out of view) so iOS
// password AutoFill and Face ID keep working.
function maskEmail(e) {
  var at = e.indexOf('@');
  if (at < 1) return e;
  return e.slice(0, Math.min(2, at)) + '•••••' + e.slice(at);
}
function setupRememberedEmail() {
  var saved = '';
  try { saved = localStorage.getItem('alenjo_last_email') || ''; } catch (e) {}
  var row = $('#remembered-row'), emailRow = $('#email-row');
  if (saved) {
    authEmail.value = saved;
    $('#remembered-email').textContent = maskEmail(saved);
    row.hidden = false;
    emailRow.classList.add('visually-hidden');
  } else {
    row.hidden = true;
    emailRow.classList.remove('visually-hidden');
  }
}
$('#btn-not-you').addEventListener('click', function() {
  if (resumeSession) dropResume(); else clearTrusted();
  try { ['alenjo_last_email', 'alenjo_last_name', 'alenjo_last_avatar', SIGNED_KEY].forEach(function(k) { localStorage.removeItem(k); }); } catch (e) {}
  authEmail.value = '';
  setupRememberedEmail();
  $('#login-greeting').textContent = 'Welcome back';
  authEmail.focus();
});
$('#btn-forgot').addEventListener('click', async function() {
  var email = authEmail.value.trim();
  if (!email) { authError.textContent = 'Enter your email first.'; authError.hidden = false; authEmail.focus(); return; }
  this.disabled = true;
  var res = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
  this.disabled = false;
  authError.hidden = false;
  authError.textContent = res.error ? res.error.message : 'Check ' + email + ' for a reset link.';
});
setupRememberedEmail();

// ============================================
// PASSWORD RESET (from the emailed link)
// ============================================
var resettingPassword = false;
function showPasswordReset() {
  resettingPassword = true;
  showScreen('login');
  $('#auth-form').hidden = true;
  $('#reset-form').hidden = false;
  $('#login-greeting').textContent = 'Choose a new password';
  $('#login-subtitle').textContent = 'At least 10 characters';
  try { history.replaceState(null, '', location.pathname); } catch (e) {}
  // With two-step on, Supabase only saves a new password after the code step: ask for it here
  resetNeedsCode().then(function(need) { $('#reset-code-row').hidden = !need; });
}
async function resetNeedsCode() {
  var s = await getSessionSafe();
  if (!s) return false;
  if (sessionAal(s) === 'aal2') return false;
  try { var f = await sb.auth.mfa.listFactors(); return !!(f.data && f.data.totp && f.data.totp.some(function(x) { return x.status === 'verified'; })); }
  catch (e) { return sessionNeedsCode(s); }
}
var resetForm = $('#reset-form');
if (resetForm) resetForm.addEventListener('submit', async function(e) {
  e.preventDefault();
  var pw = $('#reset-password').value, pw2 = $('#reset-password2').value, err = $('#reset-error');
  err.hidden = true;
  if (pw.length < 10) { err.textContent = 'Use at least 10 characters.'; err.hidden = false; return; }
  if (pw !== pw2) { err.textContent = 'The passwords don\u2019t match.'; err.hidden = false; return; }
  var btn = $('#reset-submit');
  var codeRow = $('#reset-code-row');
  if (codeRow && !codeRow.hidden) {
    var raw = $('#reset-code').value.replace(/[^A-Za-z0-9]/g, '');
    if (!/^\d{6}$/.test(raw) && raw.length !== 8) { err.textContent = 'Enter your 6-digit code or a backup code.'; err.hidden = false; return; }
    btn.disabled = true; btn.textContent = 'Checking…';
    try {
      if (/^\d{6}$/.test(raw)) {
        var fl = await sb.auth.mfa.listFactors();
        var factor = fl.data && fl.data.totp && fl.data.totp.find(function(x) { return x.status === 'verified'; });
        var v = factor ? await sb.auth.mfa.challengeAndVerify({ factorId: factor.id, code: raw }) : { error: new Error('none') };
        if (v.error) throw new Error('That code didn’t work. Try the newest one.');
      } else {
        await callMfaRecovery({ action: 'use-code', code: raw });   // turns two-step off; set it up again in Settings
        clearTrusted(); markMfaReset();
      }
    } catch (x) { err.textContent = x.message || 'That code didn’t work.'; err.hidden = false; btn.disabled = false; btn.textContent = 'Save password'; return; }
  }
  btn.disabled = true; btn.textContent = 'Saving…';
  var res = await sb.auth.updateUser({ password: pw });
  if (res.error) { err.textContent = res.error.message; err.hidden = false; btn.disabled = false; btn.textContent = 'Save password'; return; }
  // Done: end this temporary session and sign in normally
  await sb.auth.signOut({ scope: 'local' });
  location.replace(location.pathname);
});

// Auto-submit on FaceID/password autofill
// Wait for both fields, then give iOS a moment to commit the values before submitting
// "Fill password" / Face ID autofill: sign in right away.
// A fill drops the whole password in at once; typing adds one character at
// a time, so typed passwords still wait for the Sign in button.
var lastPwLen = 0;
function submitAfterAutofill() {
  if (signingIn || !authPassword.value || !authEmail.value) return;
  try { document.activeElement.blur(); } catch (e) {}
  // Give iOS a moment to finish writing both fields
  setTimeout(function() {
    if (!signingIn && authEmail.value && authPassword.value) authForm.requestSubmit();
  }, 150);
}
authPassword.addEventListener('input', function(e) {
  var len = authPassword.value.length;
  var jumped = len - lastPwLen >= 2;
  var replaced = e.inputType === 'insertReplacementText' || e.inputType === undefined || e.inputType === '';
  lastPwLen = len;
  if (len && (jumped || replaced)) submitAfterAutofill();
});
// Some browsers only report autofill as a change, or style the field first
authPassword.addEventListener('change', function() {
  if (authPassword.matches(':-webkit-autofill')) submitAfterAutofill();
});
authPassword.addEventListener('animationstart', function(e) {
  if (e.animationName === 'onAutoFill') submitAfterAutofill();
});

// ============================================
// AUTO-UPDATE
// ============================================
// Home-screen apps keep reusing the page they already downloaded. On open
// and whenever the app comes back to the front, compare our version with
// the live one; if it's newer, load the new version.
var pendingVersion = null;
var reloadingForUpdate = false;
// A Face ID prompt is open: reloading now would strand Apple's sheet and the new page would open
// a second one on top. Hold the update until it's done.
function faceIdPromptOpen() { return !!(typeof passkeyInFlight !== 'undefined' && passkeyInFlight) || !!(typeof unlocking !== 'undefined' && unlocking); }
async function checkForUpdate() {
  try {
    var res = await fetch('/version.json?t=' + Date.now(), { cache: 'no-store' });
    if (!res.ok) return;
    var live = (await res.json()).version;
    if (!live || live === window._v) return;
    pendingVersion = live;
    var tried = '';
    try { tried = sessionStorage.getItem('alenjo_update_tried') || ''; } catch (e) {}
    if (faceIdPromptOpen()) return;   // checked again when the app comes back or in 10 minutes
    if (!currentUser && tried !== live) {
      // Only try once per version, so a slow deploy can't cause a reload loop
      try { sessionStorage.setItem('alenjo_update_tried', live); } catch (e) {}
      reloadingForUpdate = true;
      location.replace('/?v=' + encodeURIComponent(live));
    } else {
      // Full screen, no way around it: the app needs the new version to keep working right
      var bar = $('#update-bar');
      if (bar && bar.hidden) {
        try { commitTxPage(); } catch (e) {}
        bar.hidden = false;
        document.body.classList.add('update-required');
        var b = $('#btn-update-now'); if (b) b.focus();
      }
    }
  } catch (e) {}
}
var updateBtn = $('#btn-update-now');
if (updateBtn) updateBtn.addEventListener('click', function() {
  updateBtn.disabled = true;
  updateBtn.textContent = 'Updating…';
  // Your theme, Face ID and other choices live on this device and carry over
  location.replace('/?v=' + encodeURIComponent(pendingVersion || Date.now()));
});
// Keep the update screen from being closed with Escape or tabbed around
document.addEventListener('keydown', function(e) {
  var bar = $('#update-bar');
  if (!bar || bar.hidden) return;
  if (e.key === 'Escape') e.preventDefault();
  if (e.key === 'Tab') { e.preventDefault(); updateBtn.focus(); }
}, true);
// Also check every 10 minutes while the app stays open
setInterval(checkForUpdate, 10 * 60 * 1000);
var updateCheck = null;
function runUpdateCheck() { updateCheck = checkForUpdate(); return updateCheck; }
document.addEventListener('visibilitychange', function() {
  if (!document.hidden) runUpdateCheck();
});
runUpdateCheck();
// Before asking for Face ID: let the update check finish (capped), so a new version loads first
// and you only ever see one Face ID prompt. Returns false when the page is reloading.
async function readyForFaceId() {
  await Promise.race([updateCheck || Promise.resolve(), new Promise(function(r) { setTimeout(r, 1500); })]);
  return !reloadingForUpdate;
}

// ============================================
// FACE ID (passkeys)
// ============================================
// Signed out on purpose (Sign out button): only then does reopening show the email sign-in.
// Any other reopen (iOS closed the app, auto-lock) shows the Face ID lock screen instead.
function markSignedOut() {
  try { localStorage.setItem('alenjo_signed_out', '1'); localStorage.removeItem('alenjo_set_sums'); } catch (e) {}
  wipeDeviceCopies();
}
// Signing out leaves nothing private on this phone: the 7-day private links to your card art and
// photo, the small picture copies, and the last photo pointer are erased.
function wipeDeviceCopies() {
  try { ['alenjo_signed_urls', 'alenjo_last_avatar', 'alenjo_faceid_text'].forEach(function(k) { localStorage.removeItem(k); }); } catch (e) {}
  try { if (typeof signedUrlCache === 'object') Object.keys(signedUrlCache).forEach(function(k) { delete signedUrlCache[k]; }); } catch (e) {}
  try { picStore = {}; picUid = null; if (window.indexedDB) indexedDB.deleteDatabase('alenjo-pics'); } catch (e) {}
}
function signedOutOnPurpose() { try { return localStorage.getItem('alenjo_signed_out') === '1'; } catch (e) { return true; } }
var coldLocked = false;
function showColdLock() {
  coldLocked = true;
  var lock = $('#lock-screen');
  if (lock) lock.hidden = false;
  $('#lock-error').hidden = true;
  document.documentElement.classList.remove('boot-locked');   // the real lock screen takes over
}
function hideColdLock() {
  document.documentElement.classList.remove('boot-locked');
  if (!coldLocked) return;
  coldLocked = false;
  var lock = $('#lock-screen');
  if (lock && !appLocked) lock.hidden = true;
}
function hasPasskeyHere() {
  try { return localStorage.getItem('alenjo_has_passkey') === 'true'; } catch (e) { return false; }
}

var passkeyInFlight = false;
async function signInWithFaceId(fromUserTap) {
  if (passkeyInFlight || signingIn) return;
  // Signed out on purpose (Settings → Sign out): your password is needed once before Face ID works again
  if (signedOutOnPurpose()) {
    if (fromUserTap) { authError.textContent = 'You signed out, so sign in with your password this time. Face ID works again after that.'; authError.hidden = false; }
    return;
  }
  if (!window.PublicKeyCredential) {
    if (fromUserTap) { authError.textContent = 'This browser does not support Face ID sign-in.'; authError.hidden = false; }
    return;
  }
  if (!(await readyForFaceId())) return;   // a new version is loading: one prompt, on the new page
  if (passkeyInFlight || signingIn) return;
  passkeyInFlight = true;
  authError.hidden = true;
  setSigningIn(true);
  if (resumeSession) {
    var v = await verifyOnSide('passkey');
    passkeyInFlight = false;
    if (v.ok) { finishResume(); return; }
    setSigningIn(false);
    var c = v.error && /NotAllowed|abort|cancel/i.test((v.error.name || '') + ' ' + (v.error.message || ''));
    if (!c) { authError.textContent = 'Face ID sign-in failed. Use your password instead.'; authError.hidden = false; }
    return;
  }
  var res = await sb.auth.signInWithPasskey();
  passkeyInFlight = false;
  if (res.error) {
    setSigningIn(false);
    var cancelled = /NotAllowed|abort|cancel/i.test((res.error.name || '') + ' ' + (res.error.message || ''));
    if (!cancelled) {
      authError.textContent = hasPasskeyHere()
        ? 'Face ID sign-in failed. Use your password instead.'
        : 'Face ID isn\u2019t set up yet. Sign in with your password, then go to Settings → Security.';
      authError.hidden = false;
    }
  }
  if (!res.error) { try { localStorage.setItem('alenjo_has_passkey', 'true'); } catch (e) {} }
  // On success the SIGNED_IN handler takes over and opens Home.
}

authFaceId.addEventListener('click', function() { signInWithFaceId(true); });
// The Face ID icon lives in the password box. Fields stay read-only until
// you tap them, so iOS doesn't pop its saved-password sheet at the same
// time as the Face ID (passkey) prompt. Tapping a field unlocks it right
// away, and "Fill password" still works there.
[authEmail, authPassword].forEach(function(inp) {
  var unlock = function() { inp.removeAttribute('readonly'); };
  inp.addEventListener('pointerdown', unlock);
  inp.addEventListener('touchstart', unlock, { passive: true });
  inp.addEventListener('focus', unlock);
  inp.addEventListener('keydown', unlock);
});

// Sign out any existing session on load so user must log in every time
// Then listen for fresh sign-ins only
// Opening a password-reset link: keep that session so you can set a new password
var isRecoveryLink = /type=recovery/.test(location.hash) || /type=recovery/.test(location.search);
// Opening the "lost your code" email link: keep that session so you can confirm with your password
var isEmailLink = /type=magiclink/.test(location.hash) || /type=magiclink/.test(location.search);
// Coming back from a bank's own sign-in page (Plaid OAuth redirect): remember the full
// address Plaid sent you back to, and finish connecting once you're signed in.
(function() {
  if (!/[?&]oauth_state_id=/.test(location.search)) return;
  try { sessionStorage.setItem('alenjo_oauth_return', location.href); } catch (e) {}
  history.replaceState(null, '', location.pathname);
})();

// After the password: ask for the authenticator code if two-step sign-in is on
async function continueSignIn(session) { finishSignIn(session); }
function showMfaStep() {
  signInPhase = 'code';
  hideColdLock();   // the code step is on the sign-in page
  setSigningIn(false);
  $('#auth-form').hidden = true;
  $('#mfa-form').hidden = false;
  $('#mfa-error').hidden = true;
  $('#mfa-code').value = '';
  setMfaMode('code');
}
// ---- Can't get your code? A backup code, or an email link + your password ----
// The code screen has four views: code, backup, email (link sent), confirm (opened the link).
function setMfaMode(mode) {
  ['code', 'backup', 'email', 'confirm'].forEach(function(m) { var el = $('#mfa-mode-' + m); if (el) el.hidden = m !== mode; });
  document.querySelectorAll('#mfa-form .auth-error').forEach(function(el) { el.hidden = true; });
  $('#mfa-cancel').hidden = mode === 'confirm';
  var focus = { code: '#mfa-code', backup: '#mfa-backup-code', confirm: '#mfa-confirm-password' }[mode];
  if (focus) setTimeout(function() { var f = $(focus); if (f) f.focus(); }, 50);
}
async function callMfaRecovery(body) {
  var s = (await sb.auth.getSession()).data.session;
  if (!s) throw new Error('Sign in again first.');
  var res = await fetch(SUPABASE_URL + '/functions/v1/mfa-recovery', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + s.access_token, 'apikey': SUPABASE_ANON_KEY },
    body: JSON.stringify(body)
  });
  var data = await res.json().catch(function() { return {}; });
  if (!res.ok) throw new Error(data.error || 'Something went wrong. Try again.');
  return data;
}
// Two-step is off now: you're in. Set it up again in Settings.
async function finishRecovered() {
  clearTrusted();
  markMfaReset();
  if (isEmailLink) { try { history.replaceState(null, '', location.pathname); } catch (e) {} isEmailLink = false; }
  var s = null;
  try { s = (await sb.auth.refreshSession()).data.session; } catch (e) {}
  if (!s) s = await getSessionSafe();
  if (s && s.user) s.user.factors = [];   // just removed on the server
  showToast('Two-step sign-in is off. Set it up again in Settings → Sign-in and lock.');
  if (s) finishSignIn(s);
}
function showMfaErr(id, msg) { var el = $(id); if (el) { el.textContent = msg; el.hidden = false; } }
async function sendRecoveryEmail() {
  var s = (await sb.auth.getSession()).data.session;
  var email = s && s.user && s.user.email;
  if (!email) { showMfaErr('#mfa-error', 'Sign in with your password first.'); return; }
  var r = await sb.auth.signInWithOtp({ email: email, options: { shouldCreateUser: false } });
  setMfaMode('email');
  var at = email.indexOf('@');
  $('#mfa-email-sub').textContent = 'We sent a sign-in link to ' + (at > 1 ? email.slice(0, 2) + '•••' + email.slice(at) : email) + '. Open it on this phone, then enter your password to turn off two-step. You can set it up again in Settings.';
  if (r.error) showMfaErr('#mfa-email-error', /rate|seconds|too many/i.test(r.error.message) ? 'Wait a minute before sending another link.' : r.error.message);
}
(function wireMfaHelp() {
  var go = $('#mfa-go-backup');
  if (!go) return;
  go.addEventListener('click', function() { $('#mfa-backup-code').value = ''; setMfaMode('backup'); });
  $('#mfa-go-email').addEventListener('click', sendRecoveryEmail);
  $('#mfa-email-again').addEventListener('click', sendRecoveryEmail);
  document.querySelectorAll('[data-mfa-back]').forEach(function(b) { b.addEventListener('click', function() { setMfaMode('code'); }); });
  // Backup code: XXXX-XXXX (letters and digits; dash optional)
  var bc = $('#mfa-backup-code');
  bc.addEventListener('input', function() {
    var v = bc.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
    bc.value = v.length > 4 ? v.slice(0, 4) + '-' + v.slice(4) : v;
  });
  bc.addEventListener('keydown', function(e) { if (e.key === 'Enter') { e.preventDefault(); $('#mfa-backup-submit').click(); } });
  $('#mfa-backup-submit').addEventListener('click', async function() {
    var btn = this, code = bc.value.replace(/[^A-Za-z0-9]/g, '');
    if (code.length !== 8) { showMfaErr('#mfa-backup-error', 'Backup codes have 8 letters and numbers.'); return; }
    btn.disabled = true; btn.textContent = 'Checking…';
    try { await callMfaRecovery({ action: 'use-code', code: code }); await finishRecovered(); }
    catch (e) { showMfaErr('#mfa-backup-error', e.message); }
    finally { btn.disabled = false; btn.textContent = 'Use backup code'; }
  });
  var pw = $('#mfa-confirm-password');
  pw.addEventListener('keydown', function(e) { if (e.key === 'Enter') { e.preventDefault(); $('#mfa-confirm-submit').click(); } });
  $('#mfa-confirm-submit').addEventListener('click', async function() {
    var btn = this;
    if (!pw.value) { showMfaErr('#mfa-confirm-error', 'Enter your password.'); return; }
    btn.disabled = true; btn.textContent = 'Checking…';
    try { await callMfaRecovery({ action: 'use-email', password: pw.value }); pw.value = ''; await finishRecovered(); }
    catch (e) { showMfaErr('#mfa-confirm-error', e.message); }
    finally { btn.disabled = false; btn.textContent = 'Turn off and sign in'; }
  });
})();
function hideMfaStep() {
  $('#mfa-form').hidden = true; $('#auth-form').hidden = false;
  var b = $('#mfa-submit'); if (b) { b.disabled = false; b.textContent = 'Verify'; }
}
$('#mfa-form').addEventListener('submit', async function(e) {
  e.preventDefault();
  var code = $('#mfa-code').value.replace(/\D/g, '');
  if (code.length !== 6) { $('#mfa-error').textContent = 'Enter the 6-digit code'; $('#mfa-error').hidden = false; return; }
  var btn = $('#mfa-submit'); btn.disabled = true; btn.textContent = 'Checking…';
  try {
    var f = await sb.auth.mfa.listFactors();
    var factor = f.data && f.data.totp && f.data.totp[0];
    if (!factor) throw new Error('No authenticator found');
    var v = await sb.auth.mfa.challengeAndVerify({ factorId: factor.id, code: code });
    if (v.error) throw v.error;
    var s = (v.data && v.data.access_token) ? { access_token: v.data.access_token, user: v.data.user || (await getSessionSafe() || {}).user } : await getSessionSafe();
    if (!s || !s.user || sessionAal(s) !== 'aal2') s = await getSessionSafe();
    if (!s || sessionAal(s) !== 'aal2') throw new Error('not verified');
    if ($('#mfa-trust') && $('#mfa-trust').checked) setTrusted(s.user.id); else clearTrusted();
    btn.textContent = 'Signing in…';   // stays on this screen until Home is showing
    finishSignIn(s);
  } catch (x) {
    $('#mfa-error').textContent = 'That code didn’t work. Check your authenticator app and try again.';
    $('#mfa-error').hidden = false;
    btn.disabled = false; btn.textContent = 'Verify';
  }
});
$('#mfa-code').addEventListener('input', function() {
  if (this.value.replace(/\D/g, '').length === 6) $('#mfa-form').requestSubmit();
});
$('#mfa-cancel').addEventListener('click', function() {
  hideMfaStep();
  sb.auth.signOut({ scope: 'local' });
});
// Sign-in runs once, in order: password (or Face ID) → code if two-step is on → load → Home.
// signInPhase: 'out' → 'code' (waiting for your code) → 'loading' → 'in'. supabase-js
// re-announces SIGNED_IN whenever the app comes back on screen; those never restart it.
var signInPhase = 'out';
async function finishSignIn(session) {
  if (!session || !session.user) return;
  // Unlocking a locked app: same person, so keep everything as it was
  if (appLocked && currentUser && session.user.id === currentUser.id) {
    currentUser = session.user;
    unlockApp();
    return;
  }
  if ((signInPhase === 'loading' || signInPhase === 'in') && currentUser && currentUser.id === session.user.id) return;
  if (signInPhase === 'loading') return;
  if (await sessionNeedsCode(session)) {
    showMfaStep();
    if (isEmailLink) setMfaMode('confirm');   // came from the "lost your code" email
    return;
  }
  if (signInPhase === 'loading') return;
  signInPhase = 'loading';
  currentUser = session.user;
  try { localStorage.removeItem('alenjo_signed_out'); } catch (e) {}
  try {
    if (currentUser.created_at) localStorage.setItem('alenjo_since', new Date(currentUser.created_at).toLocaleDateString('en-US', { month: 'long', year: 'numeric' }));
  } catch (e) {}
  firstSync = true;
  lastActivityAt = Date.now();
  loadSignedCache(currentUser.id);
  paintCachedProfile();
  setTimeout(refreshStalePush, 1500);
  loadPicsLocal(currentUser.id).then(function() {
    paintCachedProfile();
    return Promise.all([loadProfile(), loadAccounts(), loadCardDesigns()]);
  }).then(function() {
    if (cachedAccounts && cachedAccounts.length > 0) throttledSync();
    return loadTransactions();
  }).catch(function(e) {
    console.error('Init error:', e);
  }).then(function() {
    showScreen('app');
    hideColdLock();
    signInPhase = 'in';
    // Reset the sign-in page behind Home (not before, so it never flashes)
    hideMfaStep();
    resumePlaidOAuth();
  });
}

// Sign out of THIS device only on load (the default would end your
// sessions on every device, e.g. opening on the Mac would sign out the iPhone)
window._alenjoBoot = true;
if (!isRecoveryLink && !isEmailLink && hasPasskeyHere() && window.PublicKeyCredential && !signedOutOnPurpose()) showColdLock();
else document.documentElement.classList.remove('boot-locked');
var bootReady = (isRecoveryLink || isEmailLink) ? Promise.resolve() : keepOrSignOut();
bootReady.then(function() {
  showScreen('login');

  sb.auth.onAuthStateChange(function(event, session) {
    if (event === 'PASSWORD_RECOVERY') {
      showPasswordReset();
      return;
    }
    if (event === 'SIGNED_IN' && session && session.user && (isRecoveryLink || resettingPassword)) {
      // The reset link signs you in briefly; wait for the new password first
      showPasswordReset();
      return;
    }
    // While locked, a sign-in event never unlocks the app. supabase-js re-announces SIGNED_IN
    // whenever the app comes back on screen with a still-valid session (and on token restores),
    // which used to remove the lock with no Face ID. Only tryUnlock unlocks, after a check you made.
    if (event === 'SIGNED_IN' && session && session.user && (awaitingUnlock || appLocked)) {
      return;   // a kept session refreshing itself: Face ID or your password still opens it
    }
    if (event === 'SIGNED_IN' && session && session.user) {
      // Already waiting for your code, loading, or signed in: this is supabase-js re-announcing
      // the same session (it does on every return to the app), not a new sign-in
      // A different account signed in on this device (another tab): start over cleanly
      if (signInPhase !== 'out' && currentUser && session.user.id !== currentUser.id) { location.reload(); return; }
      if (signInPhase !== 'out') return;
      // Two-step sign-in first if it's on (run outside this callback, per Supabase)
      setTimeout(function() { continueSignIn(session); }, 0);
    } else if (event === 'SIGNED_OUT') {
      signInPhase = 'out';
      var wasSignedIn = currentUser !== null;
      currentUser = null;
      if (wasSignedIn) {
        authPassword.value = '';
        setupRememberedEmail();
        lastPwLen = 0;
      }
      showScreen('login');
    }
  });
});

// ============================================
// RESUME / VISIBILITY
// ============================================
// iOS keeps the PWA's JS state but pauses execution in the background.
// Without an explicit refresh on resume, the user sees stale data until
// they force-quit and reopen the app.
var lastHiddenAt = 0;
var resumeRefreshInFlight = false;

// Pull down on Home to refresh: Home stretches down and the Alenjo logo in the top right grows a
// little as you pull. Let go and Home slides straight back while the logo keeps pulsing until your
// banks have synced (the free sync, so pulling costs nothing), then a short note says what happened.
(function pullToRefresh() {
  var tab = $('#tab-snapshot');
  if (!tab) return;
  var leaf = document.querySelector('.header-logo');
  if (!leaf) return;
  var LINE = 72, start = null, pull = 0, busy = false, lastManual = 0, lastResult = null;
  function place(scale) {
    leaf.style.transform = scale === 1 ? '' : 'scale(' + scale + ')';
  }
  function setPull(p) {
    pull = p;
    tab.style.transform = p ? 'translateY(' + p + 'px)' : '';
    var k = Math.min(1, p / LINE);
    place(1 + 0.18 * k);   // the logo grows a little as you pull
    leaf.classList.toggle('ptr-armed', p >= LINE);
  }
  function settle() {
    tab.style.transition = leaf.style.transition = 'transform 0.32s cubic-bezier(0.2, 0.9, 0.3, 1), opacity 0.25s';
    setPull(0);
    setTimeout(function() { tab.style.transition = leaf.style.transition = ''; }, 340);
  }
  // Let the current pulse finish at full size, so the logo never snaps back
  function stopPulse() {
    return new Promise(function(done) {
      function end() {
        clearTimeout(t);
        leaf.removeEventListener('animationiteration', end);
        leaf.classList.remove('ptr-pulsing');
        done();
      }
      var t = setTimeout(end, 1300);   // no pulse running, such as on a laptop where the logo is hidden
      leaf.addEventListener('animationiteration', end);
    });
  }
  // Say only what the refresh did: Alenjo asks Plaid, it can't make a bank send anything
  function tell(result) {
    if (!result || appLocked || !currentUser || !tab.classList.contains('active')) return;
    if (document.querySelector('.modal-overlay.visible, .action-sheet-overlay.visible')) return;
    if (!result.ok) {
      showNote('Couldn’t refresh', 'Alenjo couldn’t get updates just now, so these are your last saved numbers. Check your connection and try again.');
      return;
    }
    var missed = result.missed.map(institutionForItem).filter(function(n, i, all) { return all.indexOf(n) === i; });
    if (missed.length) {
      showNote('Refreshed', 'Alenjo couldn’t get updates from ' +
        (missed.length === 1 ? (missed[0] === 'A bank' ? 'one bank' : missed[0]) : missed.length + ' banks') + ' this time. You’re welcome to try again anytime.');
      return;
    }
    showNote('Checked your banks’ latest', 'Alenjo updates on its own, but you’re welcome to pull down anytime to check. If something’s missing, your bank just hasn’t sent it yet.');
  }
  tab.addEventListener('touchstart', function(e) {
    if (busy || e.touches.length !== 1 || tab.scrollTop > 0) { start = null; return; }
    start = { y: e.touches[0].clientY, x: e.touches[0].clientX, on: false };
  }, { passive: true });
  tab.addEventListener('touchmove', function(e) {
    if (!start) return;
    var dy = e.touches[0].clientY - start.y, dx = e.touches[0].clientX - start.x;
    if (!start.on) {
      if (dy < 8 || Math.abs(dx) > dy || tab.scrollTop > 0) { if (dy < -4 || Math.abs(dx) > 10) start = null; return; }
      start.on = true;
    }
    e.preventDefault();
    // Resistance like iOS: the leaf reaches the refresh point after about 130px of finger travel
    var p = Math.max(0, dy) * 0.55;
    setPull(p <= LINE ? p : LINE + (p - LINE) * 0.35);
  }, { passive: false });
  tab.addEventListener('touchend', function() {
    if (!start || !start.on) { start = null; return; }
    start = null;
    if (pull < LINE) { settle(); return; }
    busy = true;
    settle();
    leaf.classList.add('ptr-pulsing');
    var work;
    // Pulled again right after a refresh that worked: show what's saved instead of asking Plaid twice
    if (!syncInFlight && lastResult && lastResult.ok && Date.now() - lastManual < 15000) {
      work = loadAccounts().then(function() { return lastResult; });
    } else {
      lastManual = Date.now();
      work = startSync();   // joins the sync that's already running, if there is one
    }
    work = work.catch(function() { return { ok: false, missed: [] }; });
    Promise.all([work, new Promise(function(r) { setTimeout(r, 700); })]).then(function(done) {
      lastResult = done[0];
      return stopPulse();
    }).then(function() {
      busy = false;
      tell(lastResult);
    });
  }, { passive: true });
  // iOS took the touch away mid-pull (a call, the app switcher): slide back, don't stay open
  tab.addEventListener('touchcancel', function() {
    if (start && start.on) settle();
    start = null;
  }, { passive: true });
})();

// Pinch a chart to change its range: fingers apart = shorter range (zoom in), together = longer.
// It steps through the range buttons under the chart, one step each time the pinch grows enough.
(function pinchCharts() {
  [['#home-chart', '#home-ranges'], ['#act-bars', '#act-range']].forEach(function(pair) {
    var area = $(pair[0]), group = $(pair[1]);
    if (!area || !group) return;
    var d0 = 0;
    function dist(t) { return Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY); }
    function step(dir) {
      var btns = Array.prototype.slice.call(group.querySelectorAll('button[data-range]'));
      var i = btns.findIndex(function(b) { return b.classList.contains('on'); });
      var j = Math.max(0, Math.min(btns.length - 1, (i < 0 ? 0 : i) + dir));
      if (j !== i) btns[j].click();
    }
    area.addEventListener('touchstart', function(e) { if (e.touches.length === 2) d0 = dist(e.touches); }, { passive: true });
    area.addEventListener('touchmove', function(e) {
      if (e.touches.length !== 2 || !d0) return;
      e.preventDefault();
      var r = dist(e.touches) / d0;
      if (r > 1.3) { step(-1); d0 = dist(e.touches); }        // apart: shorter range
      else if (r < 0.77) { step(1); d0 = dist(e.touches); }   // together: longer range
    }, { passive: false });
    area.addEventListener('touchend', function(e) { if (e.touches.length < 2) d0 = 0; }, { passive: true });
    // Safari's own page zoom gesture stays out of the chart
    area.addEventListener('gesturestart', function(e) { e.preventDefault(); });
  });
})();

function refreshOnResume() {
  if (!currentUser) return;
  if (resumeRefreshInFlight) return;
  var appScreen = $('#screen-app');
  if (!appScreen || !appScreen.classList.contains('active')) return;

  resumeRefreshInFlight = true;
  loadAccounts().then(function() {
    var activeTab = localStorage.getItem('alenjo_active_tab') || 'snapshot';
    if (activeTab === 'transactions') {
      return loadTransactions();
    }
  }).catch(function(e) {
    console.error('Resume refresh error:', e);
  }).then(function() {
    resumeRefreshInFlight = false;
  });
}

document.addEventListener('visibilitychange', function() {
  if (document.hidden) {
    lastHiddenAt = Date.now();
    if (currentUser && !appLocked) saveTxView(true);
    return;
  }
  // Away longer than the auto-lock time: lock (Face ID) or sign out
  if (lockIfIdle()) return;
  // Short glances at another app don't need a refresh
  if (lastHiddenAt && Date.now() - lastHiddenAt > 5000) {
    refreshOnResume();
  }
});

// bfcache restores on iOS Safari don't always fire visibilitychange
window.addEventListener('pageshow', function(e) {
  if (lockIfIdle()) return;
  if (e.persisted) refreshOnResume();
});

// ============================================
// AUTO LOGOUT
// ============================================
var lastActivityAt = Date.now();
function getLockMs() {
  var m = 5;
  try { m = parseInt(localStorage.getItem('alenjo_lock_minutes') || '5', 10) || 5; } catch (e) {}
  return m * 60 * 1000;
}

// With Face ID (a passkey) on this device, time-outs lock the app instead of
// signing out: your screen stays where it was and one Face ID check opens it.
// Without a passkey, time-outs sign you out like before.
var appLocked = false;
var unlocking = false;
function canLock() {
  return !!(currentUser && window.PublicKeyCredential && hasPasskeyHere());
}
function lockOrSignOut() {
  if (canLock()) lockApp();
  else location.reload();
}
function lockApp() {
  if (demo) { location.reload(); return; }   // Show-off mode ends; reopening asks for Face ID
  appLocked = true;
  txViewExpired = true; // past auto-lock: open on the current month next time
  var lock = $('#lock-screen');
  if (lock) lock.hidden = false;
  $('#screen-app').setAttribute('inert', '');
  $('#lock-error').hidden = true;
  if (document.activeElement) try { document.activeElement.blur(); } catch (e) {}
}
// If this session hasn't passed your two-step code (but you have one), ask for it instead of
// showing an empty app
async function needsCodeStep() {
  var s = await getSessionSafe();
  return s ? sessionNeedsCode(s) : false;
}
function unlockApp() {
  needsCodeStep().then(function(need) {
    if (!need) return;
    // The code screen; once the code is right, the normal sign-in finish reloads everything
    signInPhase = 'out'; currentUser = null;
    showScreen('login');
    showMfaStep();
  });
  appLocked = false;
  unlocking = false;
  var lock = $('#lock-screen');
  if (lock) lock.hidden = true;
  $('#screen-app').removeAttribute('inert');
  markActivity();
  refreshOnResume();
}
async function tryUnlock() {
  if (coldLocked) {
    $('#lock-error').hidden = true;
    // Let the startup session check finish first (capped, so a bad connection can't stall the button)
    await Promise.race([bootReady, new Promise(function(r) { setTimeout(r, 4000); })]);
    if (!(await readyForFaceId())) return;
    await signInWithFaceId(true);
    if (!currentUser && !authError.hidden) { $('#lock-error').textContent = 'Face ID didn\u2019t work. Try again or sign out.'; $('#lock-error').hidden = false; }
    return;
  }
  if (unlocking) return;
  // Trusted for 30 days and they're up (the app was never fully closed): same as opening fresh,
  // your password and code again
  if (trustExpired()) {
    clearTrusted();
    try { await sb.auth.signOut({ scope: 'local' }); } catch (e) {}
    location.reload();
    return;
  }
  unlocking = true;
  // Face ID is checked on a side client, so your current session (which already passed your
  // two-step code) stays in place. Signing in again on the main client replaced it with a
  // session that hadn't done the code step, and the database then showed nothing.
  var v = await verifyOnSide('passkey');
  if (v.ok) { unlockApp(); return; }
  unlocking = false;
  var c = v.error && /NotAllowed|abort|cancel/i.test((v.error.name || '') + ' ' + (v.error.message || ''));
  if (!c) { $('#lock-error').textContent = 'Face ID didn\u2019t work. Try again or sign out.'; $('#lock-error').hidden = false; }
}
var unlockBtn = $('#btn-unlock');
if (unlockBtn) unlockBtn.addEventListener('click', tryUnlock);
var lockSignOut = $('#btn-lock-signout');
if (lockSignOut) lockSignOut.addEventListener('click', function() { markSignedOut(); clearTrusted(); location.reload(); });

function markActivity(e) {
  // Only real taps and keys count. Scroll events also fire when the page
  // re-renders or iOS restores the app, which kept resetting the timer.
  if (document.hidden || (e && e.isTrusted === false)) return;
  lastActivityAt = Date.now();
}

// Plaid Link runs in a cross-origin iframe, so taps inside it never reach this
// page. While it's open, count it as activity so we don't lock mid-connection.
// Tracked with our own flag: Plaid leaves its iframe in the page after closing,
// and checking that iframe kept the app "active" forever.
var plaidOpenSince = 0;
function plaidLinkOpen() {
  if (plaidOpenSince && Date.now() - plaidOpenSince > 30 * 60 * 1000) plaidOpenSince = 0;   // safety cap
  return !!plaidOpenSince;
}
function plaidCreate(cfg) {
  var done = function(fn) { return function() { plaidOpenSince = 0; markActivity(); return fn && fn.apply(this, arguments); }; };
  cfg.onSuccess = done(cfg.onSuccess);
  cfg.onExit = done(cfg.onExit);
  // Plaid: watch Link events for errors (with the session id Plaid support asks for)
  if (!cfg.onEvent) cfg.onEvent = function(name, meta) {
    if (name === 'ERROR' || (meta && meta.error_code)) console.error('Plaid Link', name, meta && meta.error_type, meta && meta.error_code, meta && meta.link_session_id);
  };
  var h = Plaid.create(cfg), open = h.open.bind(h);
  h.open = function() { plaidOpenSince = Date.now(); return open.apply(null, arguments); };
  return h;
}

['pointerdown', 'touchstart', 'keydown', 'wheel'].forEach(function(ev) {
  document.addEventListener(ev, markActivity, { passive: true, capture: true });
});
// Check the moment the app comes back, however iOS brings it back
function lockIfIdle() {
  if (currentUser && !appLocked && !plaidLinkOpen() && Date.now() - lastActivityAt > getLockMs()) { lockOrSignOut(); return true; }
  return false;
}
window.addEventListener('focus', lockIfIdle);

setInterval(function() {
  if (!currentUser) return;
  if (plaidLinkOpen()) { markActivity(); return; }
  lockIfIdle();
}, 5000);

// ============================================
// SCREENS & TABS
// ============================================
function showScreen(name) {
  if (name === 'app' || name === 'login') setSigningIn(false);
  document.querySelectorAll('.screen').forEach(function(s) { s.classList.remove('active'); });
  $('#screen-' + name).classList.add('active');
  if (name === 'app') {
    var savedTab = localStorage.getItem('alenjo_active_tab');
    if (savedTab === 'investments' || savedTab === 'settings' || savedTab === 'budget') savedTab = 'snapshot';
    if (savedTab) switchTab(savedTab);
  }
  if (name === 'login') {
    authEmail.setAttribute('readonly', ''); authPassword.setAttribute('readonly', '');
    // After signing out on purpose, only your password signs you in (Face ID comes back after)
    authFaceId.hidden = signedOutOnPurpose();
    // "Ask for Face ID on open": start the native Face ID prompt right away.
    // If the browser insists on a tap first, the big Face ID button stays up.
    if (autoFaceIdEnabled() && hasPasskeyHere() && !signedOutOnPurpose()) setTimeout(function() { signInWithFaceId(false); }, 300);
  }
}

function autoFaceIdEnabled() {
  try { return localStorage.getItem('alenjo_auto_faceid') === 'true'; } catch (e) { return false; }
}

function switchTab(tabName) {
  if (tabName === 'settings') closeSetPage(true);
  if (tabName === 'settings' && typeof updateFaceIdSetting === 'function') updateFaceIdSetting();
  if (tabName === 'settings' && typeof renderNotifications === 'function') renderNotifications().catch(function(e) { console.error(e); });
  document.querySelectorAll('.tab-content').forEach(function(t) { t.classList.remove('active'); });
  document.querySelectorAll('.nav-item').forEach(function(n) { n.classList.remove('active'); });
  var tab = $('#tab-' + tabName);
  if (tab) tab.classList.add('active');
  var nav = document.querySelector('.nav-item[data-tab="' + tabName + '"]');
  if (nav) nav.classList.add('active');
  if (tabName !== 'settings') localStorage.setItem('alenjo_active_tab', tabName);
  syncSettingsHeader();
}

// ============================================
// SETTINGS PAGES: one short list on top; each row opens its own page.
// The controls inside never move, so everything else keeps working.
// ============================================
var setMainScroll = 0;
function openSetPage(key) {
  var page = document.querySelector('.set-page[data-page="' + key + '"]');
  if (!page) return;
  var tab = $('#tab-settings');
  if (!$('#set-main').hidden) setMainScroll = tab.scrollTop;
  $('#set-main').hidden = true;
  document.querySelectorAll('.set-page').forEach(function(p) { p.hidden = p !== page; });
  tab.scrollTop = 0;
  syncSettingsHeader();
}
// On Settings the profile card already shows your photo and name, so the header
// shows the page title (or the back button inside a section) instead.
function syncSettingsHeader() {
  var head = document.querySelector('.app-header'), tab = $('#tab-settings'), main = $('#set-main');
  if (!head || !tab || !main) return;
  var on = tab.classList.contains('active');
  head.classList.toggle('is-settings', on);
  head.classList.toggle('is-subpage', on && main.hidden);
}
function closeSetPage(toTop) {
  var main = $('#set-main');
  if (!main) return;
  document.querySelectorAll('.set-page').forEach(function(p) { p.hidden = true; });
  main.hidden = false;
  refreshSettingsSummary();
  $('#tab-settings').scrollTop = toTop ? 0 : setMainScroll;
  syncSettingsHeader();
}
// The Settings rows' little summaries. Each is only written once its data has loaded (so a row
// never shows "Off" or "None connected yet" for a moment before the real answer), and the last
// values are kept on this device so they're already right when the app opens.
var SET_SUMS_KEY = 'alenjo_set_sums';
function paintCachedSettingsSummary() {
  try {
    var m = JSON.parse(localStorage.getItem(SET_SUMS_KEY) || '{}');
    Object.keys(m).forEach(function(id) { var el = $('#' + id); if (el && typeof m[id] === 'string') el.textContent = m[id]; });
  } catch (e) {}
}
paintCachedSettingsSummary();
var notifSettingsLoaded = false;
function refreshSettingsSummary() {
  var saved = {};
  try { saved = JSON.parse(localStorage.getItem(SET_SUMS_KEY) || '{}'); } catch (e) {}
  var changed = false;
  var put = function(id, text) {
    var el = $('#' + id);
    if (el && el.textContent !== text) el.textContent = text;
    if (saved[id] !== text) { saved[id] = text; changed = true; }
  };
  var opts = $('#notif-options'), on = opts && !opts.hidden;
  if (!notifSettingsLoaded && !notifSettings) {
    // not loaded yet: keep what's showing
  } else if (on && notifSettings) {
    var all = [notifSettings.purchases, notifSettings.deposits, notifSettings.card_payments !== false, notifSettings.transfers !== false, notifSettings.bills !== false];
    var kinds = [notifSettings.purchases ? 'purchases' : '', notifSettings.deposits ? 'deposits' : '', notifSettings.bills !== false ? 'payments due' : ''].filter(Boolean);
    var said = kinds.length > 1 ? kinds.slice(0, -1).join(', ') + ' and ' + kinds[kinds.length - 1] : kinds[0];
    put('set-sum-notif', all.every(Boolean) ? 'On · everything' : kinds.length ? 'On · ' + said : all.some(Boolean) ? 'On' : 'On · everything paused');
  } else {
    put('set-sum-notif', typeof Notification !== 'undefined' && Notification.permission === 'denied' ? 'Blocked in iPhone Settings' : 'Off');
  }
  if (cachedAccounts !== null) {
    var banks = document.querySelectorAll('#accounts-list .settings-institution').length;
    put('set-sum-banks', banks ? banks + ' connected' : 'None connected yet');
    var fees = plaidFeeList();
    put('set-sum-fees', fees.length ? '$' + plaidFeeTotal(fees).toFixed(2) + '/mo' : '');
  }
  // Built only from this phone's settings (no server check), so it reads the same every time
  put('set-sum-lock', (hasPasskeyHere() ? 'Face ID on' : 'Face ID off') + ' · locks after ' + Math.round(getLockMs() / 60000) + ' min');
  if (changed) try { localStorage.setItem(SET_SUMS_KEY, JSON.stringify(saved)); } catch (e) {}
}
(function wireSettingsPages() {
  var tab = $('#tab-settings');
  if (!tab) return;
  tab.addEventListener('click', function(e) {
    var open = e.target.closest('[data-open-page]');
    if (open) { openSetPage(open.dataset.openPage); return; }
    if (e.target.closest('[data-close-page]')) closeSetPage(false);
  });
  $('#header-set-back').addEventListener('click', function() { closeSetPage(false); });
  $('#set-change-photo').addEventListener('click', function() { $('#avatar-upload').click(); });
  // Keep the row summaries current as the pages' contents load or change
  var watch = new MutationObserver(function() { refreshSettingsSummary(); });
  var el;
  if ((el = $('#accounts-list'))) watch.observe(el, { childList: true });
  if ((el = $('#faceid-status'))) watch.observe(el, { childList: true, characterData: true, subtree: true });
  if ((el = $('#notif-options'))) watch.observe(el, { attributes: true, attributeFilter: ['hidden'] });
  tab.addEventListener('change', function() { setTimeout(refreshSettingsSummary, 0); });
  refreshSettingsSummary();
})();

// Settings via header avatar/name
var prevTab = 'snapshot';
var settingsBtn = $('#btn-open-settings');
if (settingsBtn) settingsBtn.addEventListener('click', function() {
  var current = localStorage.getItem('alenjo_active_tab');
  if (current === 'settings') {
    // Already on settings, go back
    switchTab(prevTab || 'snapshot');
  } else {
    prevTab = current || 'snapshot';
    switchTab('settings');
  }
});

// Bottom nav clicks
document.getElementById('bottom-nav').addEventListener('click', function(e) {
  var btn = e.target.closest('.nav-item');
  if (!btn) return;
  switchTab(btn.dataset.tab);
});

// ============================================
// PRIVATE PHOTOS: profile photos and card images aren't public; the app asks
// for short-lived links (7 days) that only work for the signed-in owner's files.
// ============================================
var signedUrlCache = {};
// The links are kept on this device (for this account only) so the next launch can show
// your photo and card art straight away, and the browser can reuse the image it already downloaded.
var SIGNED_KEY = 'alenjo_signed_urls';
function loadSignedCache(uid) {
  try {
    var o = JSON.parse(localStorage.getItem(SIGNED_KEY) || 'null');
    if (!o || o.uid !== uid) return;
    Object.keys(o.m || {}).forEach(function(k) { if (o.m[k].exp > Date.now()) signedUrlCache[k] = o.m[k]; });
  } catch (e) {}
}
function saveSignedCache() {
  if (!currentUser) return;
  var m = {};
  Object.keys(signedUrlCache).forEach(function(k) { if (signedUrlCache[k].exp > Date.now()) m[k] = signedUrlCache[k]; });
  try { localStorage.setItem(SIGNED_KEY, JSON.stringify({ uid: currentUser.id, m: m })); } catch (e) {}
}
async function signedUrl(bucket, path) {
  if (!path) return null;
  var key = bucket + '/' + path, hit = signedUrlCache[key];
  if (hit && hit.exp > Date.now()) return hit.url;
  var r = await sb.storage.from(bucket).createSignedUrl(path, 7 * 24 * 3600);
  if (r.error || !r.data) return null;
  signedUrlCache[key] = { url: r.data.signedUrl, exp: Date.now() + 6 * 24 * 3600 * 1000 };
  saveSignedCache();
  return r.data.signedUrl;
}
// Many at once; only asks the server for the ones not already known. Returns { path: url }.
async function signedUrls(bucket, paths) {
  var out = {}, need = [];
  paths.forEach(function(p) { var h = signedUrlCache[bucket + '/' + p]; if (h && h.exp > Date.now()) out[p] = h.url; else need.push(p); });
  if (need.length) {
    var r = await sb.storage.from(bucket).createSignedUrls(need, 7 * 24 * 3600);
    (r.data || []).forEach(function(x) {
      if (!x.signedUrl) return;
      out[x.path] = x.signedUrl;
      signedUrlCache[bucket + '/' + x.path] = { url: x.signedUrl, exp: Date.now() + 6 * 24 * 3600 * 1000 };
    });
    saveSignedCache();
  }
  return out;
}
// Shrink an image to what the app actually shows (keeps transparency for PNG/WebP)
function shrinkImage(src, maxDim, type, quality) {
  return new Promise(function(resolve, reject) {
    var img = new Image(), url = typeof src === 'string' ? src : URL.createObjectURL(src);
    if (typeof src === 'string') img.crossOrigin = 'anonymous';
    img.onload = function() {
      var w = img.naturalWidth, h = img.naturalHeight, k = Math.min(1, maxDim / Math.max(w, h));
      var c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k);
      var ctx = c.getContext('2d');
      if (type === 'image/jpeg') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); }
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, c.width, c.height);
      if (typeof src !== 'string') URL.revokeObjectURL(url);
      c.toBlob(function(b) {
        if (!b) return reject(new Error('encode'));
        // Some Safari versions can't write WebP and quietly give PNG; that's fine
        resolve({ blob: b, width: w, height: h, shrunk: k < 1 });
      }, type, quality);
    };
    img.onerror = function() { if (typeof src !== 'string') URL.revokeObjectURL(url); reject(new Error('read')); };
    img.src = url;
  });
}
// ============================================
// PICTURES KEPT WITH THE APP'S DATA (so logos, card art and your photo never pop in)
// ============================================
// Each picture is saved once as a small data URL: in your database (image_cache) and on this
// phone (IndexedDB). The app draws from that copy, so nothing has to download when it opens.
// pic(url) gives the saved copy, or the normal link the first time (and saves it for next time).
// A logo that doesn't exist is saved as 'none': pic() then gives null and the letter shows.
var picStore = {}, picPending = {}, picTimer = null, picBusy = false, picUid = null, picLoaded = false;
function picKey(url) {
  if (!url || typeof url !== 'string' || url.indexOf('data:') === 0) return null;
  var m = url.match(/^https:\/\/[^\/]+\.supabase\.co\/storage\/v1\/object\/(?:sign|public|authenticated)\/([^?#]+)/);
  if (m) return 's:' + decodeURIComponent(m[1]);
  m = url.match(/^https:\/\/img\.logo\.dev\/([^?#]+)/);
  if (m) return 'ld:' + decodeURIComponent(m[1]).toLowerCase().trim();
  m = url.match(/^https:\/\/plaid-merchant-logos\.plaid\.com\/([^?#]+)/);
  if (m) return 'pl:' + m[1];
  return null;
}
function pic(url) {
  var k = picKey(url);
  if (!k) return url;
  var v = picStore[k];
  if (v === 'none') return null;
  if (v) return v;
  if (picUid) { picPending[k] = url; clearTimeout(picTimer); picTimer = setTimeout(flushPics, 800); }
  return url;
}
// This phone's copy: IndexedDB (room for card art; plain local storage is too small)
function picDb() {
  return new Promise(function(res, rej) {
    if (!window.indexedDB) return rej(new Error('no idb'));
    var r = indexedDB.open('alenjo-pics', 1);
    r.onupgradeneeded = function() { r.result.createObjectStore('pics'); };
    r.onsuccess = function() { res(r.result); };
    r.onerror = function() { rej(r.error); };
  });
}
function loadPicsLocal(uid) {
  picUid = uid; picStore = {};
  return picDb().then(function(db) {
    return new Promise(function(res) {
      var t = db.transaction('pics', 'readonly').objectStore('pics').get(uid);
      t.onsuccess = function() { if (t.result && picUid === uid) picStore = t.result; picLoaded = true; res(); };
      t.onerror = function() { res(); };
    });
  }).catch(function() {}).then(function() {
    picLoaded = true;
    // A new phone (or iOS cleared it): get everything from your database once
    if (Object.keys(picStore).length || !sb) return;
    return Promise.race([
      sb.from('image_cache').select('key, data').then(function(r) { (r.data || []).forEach(function(x) { picStore[x.key] = x.data; }); if (r.data && r.data.length) savePicsLocal(); }),
      new Promise(function(r) { setTimeout(r, 2500); })
    ]).catch(function() {});
  });
}
var picSaveTimer = null;
function savePicsLocal() {
  clearTimeout(picSaveTimer);
  picSaveTimer = setTimeout(function() {
    var uid = picUid, data = picStore;
    if (!uid) return;
    picDb().then(function(db) { db.transaction('pics', 'readwrite').objectStore('pics').put(data, uid); }).catch(function() {});
  }, 400);
}
function blobToDataUrl(b) {
  return new Promise(function(res, rej) { var fr = new FileReader(); fr.onload = function() { res(fr.result); }; fr.onerror = rej; fr.readAsDataURL(b); });
}
var PIC_SIZES = { 'avatars': { max: 192, type: 'image/jpeg', q: 0.85 }, 'card-designs': { max: 300, type: 'image/webp', q: 0.85 }, 'logos': { max: 128, type: 'image/webp', q: 0.9 } };
async function flushPics() {
  if (picBusy) { clearTimeout(picTimer); picTimer = setTimeout(flushPics, 1500); return; }
  var batch = picPending; picPending = {};
  var keys = Object.keys(batch).filter(function(k) { return !picStore[k]; });
  if (!keys.length || !currentUser) return;
  picBusy = true;
  var got = false;
  try {
    // 1. Already saved in your database (made on another device)?
    var r = await sb.from('image_cache').select('key, data').in('key', keys.slice(0, 100));
    (r.data || []).forEach(function(x) { picStore[x.key] = x.data; got = true; });
    var missing = keys.filter(function(k) { return !picStore[k]; });
    // 2. Your own uploads (card art, photo, your logos): make a small copy here
    var own = missing.filter(function(k) { return k.indexOf('s:') === 0; });
    for (var i = 0; i < own.length; i++) {
      var k = own[i], bucket = k.slice(2).split('/')[0], lim = PIC_SIZES[bucket];
      if (!lim) continue;
      try {
        var out = await shrinkImage(batch[k], lim.max, lim.type, lim.q);
        var d = await blobToDataUrl(out.blob);
        if (d.length > 400000) continue;
        picStore[k] = d; got = true;
        sb.from('image_cache').upsert({ key: k, data: d, updated_at: new Date().toISOString() }, { onConflict: 'user_id,key' }).then(function() {});
      } catch (e) {}
    }
    // 3. Bank and store logos: fetched once by the server
    var ext = missing.filter(function(k) { return k.indexOf('s:') !== 0; }).slice(0, 40);
    if (ext.length) {
      var res = await sb.functions.invoke('cache-logos', { body: { items: ext.map(function(k) { return { key: k, url: batch[k] }; }) } });
      var imgs = res.data && res.data.images;
      if (imgs) Object.keys(imgs).forEach(function(k) { picStore[k] = imgs[k]; got = true; });
    }
  } catch (e) { console.error('pictures', e); }
  picBusy = false;
  if (got) savePicsLocal();
}
// A picture replaced under the same file name (your photo): forget the old copy everywhere
function forgetPic(url) {
  var k = picKey(url);
  if (!k) return;
  delete picStore[k]; savePicsLocal();
  if (sb) sb.from('image_cache').delete().eq('key', k).then(function() {});
}

var IMG_CACHE = '604800';   // images can be reused by the browser for a week
// One time per image: photos and card art uploaded before images were resized get resized
// in the background (they were often 1-3 MB for a 40px picture).
var IMG_LIMITS = { 'avatars': { max: 512, type: 'image/jpeg', q: 0.86 }, 'card-designs': { max: 900, type: 'image/webp', q: 0.9 } };
async function optimizeStoredImages(items) {
  for (var i = 0; i < items.length; i++) {
    var it = items[i], flag = 'alenjo_opt_' + it.bucket + '/' + it.path, lim = IMG_LIMITS[it.bucket];
    try { if (localStorage.getItem(flag)) continue; } catch (e) { continue; }
    try {
      var r = await shrinkImage(it.url, lim.max, lim.type, lim.q);
      if (r.shrunk) {
        var up = await sb.storage.from(it.bucket).upload(it.path, r.blob, { upsert: true, contentType: r.blob.type, cacheControl: IMG_CACHE });
        if (up.error) { console.warn('optimise upload', up.error); continue; }
      }
      localStorage.setItem(flag, '1');
    } catch (e) { console.warn('optimise skipped', it.path, e); }
  }
}
function whenIdle(fn) { (window.requestIdleCallback || function(f) { setTimeout(f, 1500); })(fn); }
function storagePathFromUrl(url, bucket) {
  var m = String(url || '').match(new RegExp('/' + bucket + '/(.+?)(?:\\?|$)'));
  return m ? decodeURIComponent(m[1]) : null;
}

// ============================================
// PROFILE
// ============================================
async function loadProfile() {
  var result = await sb.from('profiles').select('display_name, avatar_url, tab_order').eq('id', currentUser.id).single();
  if (result.error) {
    console.error('Profile load error:', result.error);
    return;
  }
  userProfile = result.data;
  if (userProfile && userProfile.avatar_url) {
    var avPath = storagePathFromUrl(userProfile.avatar_url, 'avatars');
    userProfile.avatar_url = await signedUrl('avatars', avPath) || null;
    try { localStorage.setItem('alenjo_last_avatar', JSON.stringify({ uid: currentUser.id, path: avPath })); } catch (e) {}
    if (userProfile.avatar_url) { var avUrl = userProfile.avatar_url; whenIdle(function() { optimizeStoredImages([{ bucket: 'avatars', path: avPath, url: avUrl }]); }); }
  }
  try { if (userProfile && userProfile.display_name) localStorage.setItem('alenjo_last_name', userProfile.display_name); } catch (e) {}
  updateHeaderProfile();
  updateSettingsProfile();
}

// Right after sign-in, before the server answers: last known name and photo on this device
// Only touch a background picture when it actually changes (re-setting it can make it blink)
function setBg(el, url) {
  if (!el || !url || el._bg === url) return;
  el._bg = url;
  el.style.backgroundImage = 'url("' + url + '")';
}
function paintCachedProfile() {
  try {
    var name = localStorage.getItem('alenjo_last_name');
    if (name && headerName && !headerName.textContent) headerName.textContent = name;
    var av = JSON.parse(localStorage.getItem('alenjo_last_avatar') || 'null');
    var hit = av && currentUser && av.uid === currentUser.id && signedUrlCache['avatars/' + av.path];
    var av0 = picLoaded && hit && hit.exp > Date.now() ? pic(hit.url) : null;
    if (av0 && headerAvatar) setBg(headerAvatar, av0);
  } catch (e) {}
}
function updateHeaderProfile() {
  if (!userProfile) return;
  headerName.textContent = userProfile.display_name || '';
  if (userProfile.avatar_url) setBg(headerAvatar, pic(userProfile.avatar_url) || userProfile.avatar_url);
}

function updateSettingsProfile() {
  if (!userProfile) return;
  var nameInput = $('#settings-name');
  if (nameInput && document.activeElement !== nameInput) nameInput.value = userProfile.display_name || '';
  var emailEl = $('#settings-email');
  if (emailEl && currentUser) emailEl.textContent = demo ? demo.email : (currentUser.email || '');
  var who = $('#set-profile-name');
  if (who) who.textContent = userProfile.display_name || 'Your profile';
  var since = $('#set-profile-since');
  if (since && currentUser && currentUser.created_at) since.textContent = 'Using Alenjo since ' + new Date(currentUser.created_at).toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
  if (userProfile.avatar_url) [$('#settings-avatar'), $('#profile-avatar')].forEach(function(el) { if (el) setBg(el, pic(userProfile.avatar_url) || userProfile.avatar_url); });
}

// Show-off mode on/off (see SHOW-OFF MODE at the top)
function startShowOff() {
  if (!currentUser || demo) return;
  demoStore = {};
  demo = buildDemo();
  // Your photo never shows; your name, email and money come from the fake data
  [headerAvatar, $('#settings-avatar'), $('#profile-avatar')].forEach(function(el) { if (el) { el._bg = null; el.style.backgroundImage = ''; } });
  cachedHoldings = null; cachedLiabilities = null; budgets = {};
  loadProfile();
  loadAccounts().then(function() { return loadTransactions(); }).catch(function(e) { console.error('Show-off load', e); });
  showToast('Made-up numbers. Turn them off in Settings.');
}
(function wireShowOff() {
  var sw = $('#show-off-toggle');
  if (!sw) return;
  $('#btn-first-demo').addEventListener('click', function() { sw.checked = true; startShowOff(); });
  sw.checked = false;
  sw.addEventListener('change', function() {
    if (this.checked) startShowOff();
    // Off: start fresh, so nothing made-up is left anywhere (Face ID before your real numbers)
    else location.reload();
  });
})();

// The name saves itself when you leave the field or press Done. Left empty, the old name comes back.
$('#settings-name').addEventListener('keydown', function(e) { if (e.key === 'Enter' && !e.isComposing) this.blur(); });
$('#settings-name').addEventListener('change', async function() {
  var name = this.value.trim(), old = userProfile && userProfile.display_name || '';
  if (!userProfile || !name || name === old) { this.value = old; return; }
  var result = await sb.from('profiles').update({ display_name: name }).eq('id', currentUser.id);
  if (result.error) {
    console.error('Name save error:', result.error);
    this.value = old;
    showToast("Couldn't save your name. Try again.");
    return;
  }
  userProfile.display_name = name;
  try { localStorage.setItem('alenjo_last_name', name); } catch (e) {}
  updateHeaderProfile();
  updateSettingsProfile();
  showToast('Name saved');
});

// Avatar upload
$('#btn-change-avatar').addEventListener('click', function() {
  $('#avatar-upload').click();
});

$('#avatar-upload').addEventListener('change', async function(e) {
  var file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  if (file.size > 25 * 1024 * 1024) {
    showToast('Photo is too large. Use one under 25 MB.');
    return;
  }
  showLoading(true);

  // Shown as a small circle: 512px is plenty and loads instantly
  var shrunk;
  try { shrunk = (await shrinkImage(file, 512, 'image/jpeg', 0.86)).blob; } catch (err) { showLoading(false); showToast("Couldn't read that photo."); return; }
  var path = currentUser.id + '/avatar.jpg';
  var oldPath = userProfile && userProfile.avatar_url ? storagePathFromUrl(userProfile.avatar_url, 'avatars') : null;
  var uploadResult = await sb.storage.from('avatars').upload(path, shrunk, { upsert: true, contentType: 'image/jpeg', cacheControl: IMG_CACHE });

  if (uploadResult.error) {
    console.error('Upload error:', uploadResult.error);
    showLoading(false);
    showToast("Couldn't upload photo. Use a PNG, JPG or WebP image.");
    return;
  }

  // Save where the photo lives; show it with a fresh private link
  var urlResult = sb.storage.from('avatars').getPublicUrl(path);
  await sb.from('profiles').update({ avatar_url: urlResult.data.publicUrl }).eq('id', currentUser.id);
  delete signedUrlCache['avatars/' + path];
  forgetPic(SUPABASE_URL + '/storage/v1/object/sign/avatars/' + path);
  if (oldPath && oldPath !== path) sb.storage.from('avatars').remove([oldPath]);   // the old photo under another name
  try { localStorage.setItem('alenjo_opt_avatars/' + path, '1'); localStorage.setItem('alenjo_last_avatar', JSON.stringify({ uid: currentUser.id, path: path })); } catch (e) {}
  userProfile.avatar_url = (await signedUrl('avatars', path)) + '&v=' + Date.now();
  updateHeaderProfile();
  updateSettingsProfile();
  showLoading(false);
});

// ============================================
// CARD DESIGNS
// ============================================
var cachedCardDesigns = [];

async function loadCardDesigns() {
  if (!currentUser) return;
  var result = await sb.from('card_designs').select('id, storage_path, url, name, created_at').order('created_at', { ascending: false });
  if (result.error) { console.error('card designs load error', result.error); return; }
  cachedCardDesigns = result.data || [];
  var paths = cachedCardDesigns.map(function(d) { return d.storage_path; }).filter(Boolean);
  if (paths.length) {
    var byPath = await signedUrls('card-designs', paths);
    cachedCardDesigns.forEach(function(d) {
      if (!byPath[d.storage_path]) return;
      d.url = byPath[d.storage_path];
      new Image().src = d.url;   // start downloading now, before the cards render
    });
    whenIdle(function() {
      optimizeStoredImages(cachedCardDesigns.filter(function(d) { return d.url; }).map(function(d) { return { bucket: 'card-designs', path: d.storage_path, url: d.url }; }));
    });
  }
  renderCardDesignsSettings();
  // Re-render accounts in case they loaded first and a design was referenced
  if (cachedAccounts && cachedAccounts.some(function(a) { return a.card_design_id; })) {
    renderAccounts(cachedAccounts);
  }
}

function getCardDesignById(id) {
  if (!id) return null;
  for (var i = 0; i < cachedCardDesigns.length; i++) {
    if (cachedCardDesigns[i].id === id) return cachedCardDesigns[i];
  }
  return null;
}

function renderCardDesignsSettings() {
  var list = $('#card-designs-list');
  if (!list) return;
  var countEl = $('#card-designs-count'), det = $('#card-designs-details');
  if (countEl) countEl.textContent = String(cachedCardDesigns.length);
  if (det) det.hidden = !cachedCardDesigns.length;
  if (!cachedCardDesigns.length) { list.innerHTML = ''; return; }
  list.innerHTML = cachedCardDesigns.map(function(d) {
    return '<div class="card-design-tile">' +
      '<div class="card-design-tile-img" style="background-image:url(' + esc(pic(d.url) || '') + ')"></div>' +
      '<button class="card-design-delete" data-delete-design="' + d.id + '" aria-label="Delete">&times;</button>' +
    '</div>';
  }).join('');
}

function loadScript(src, integrity) {
  return new Promise(function(resolve, reject) {
    var s = document.createElement('script');
    s.src = src;
    if (integrity) s.integrity = integrity;   // a changed copy is refused
    s.crossOrigin = 'anonymous';
    s.onload = function() { resolve(); };
    s.onerror = function() { reject(new Error('Failed to load ' + src)); };
    document.head.appendChild(s);
  });
}

function setDesignStatus(msg, err) {
  var el = $('#card-designs-status');
  if (!el) return;
  if (!msg) { el.hidden = true; el.textContent = ''; el.classList.remove('error'); return; }
  el.hidden = false;
  el.textContent = msg;
  el.classList.toggle('error', !!err);
  if (err && editingAccountId) showToast(msg);   // started from an account's sheet, where that line isn't visible
}

var cropperAssetsPromise = null;
function loadCropper() {
  if (cropperAssetsPromise) return cropperAssetsPromise;
  var cssLoad = new Promise(function(resolve) {
    var link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = '/vendor/cropper-1.6.2.min.css';
    link.integrity = 'sha384-6LFfkTKLRlzFtgx8xsWyBdKGpcMMQTkv+dB7rAbugeJAu1Ym2q1Aji1cjHBG12Xh';
    link.crossOrigin = 'anonymous';
    link.onload = resolve;
    link.onerror = resolve;
    document.head.appendChild(link);
  });
  cropperAssetsPromise = Promise.all([
    cssLoad,
    loadScript('/vendor/cropper-1.6.2.min.js', 'sha384-jrOgQzBlDeUNdmQn3rUt/PZD+pdcRBdWd/HWRqRo+n2OR2QtGyjSaJC0GiCeH+ir')
  ]);
  return cropperAssetsPromise;
}

// Card cutout, done here on the phone (no downloads, no outside code). The crop box is locked to
// a standard card's proportions; this makes the corners transparent with a standard card's
// corner radius, so every card comes out the same shape.
async function cutCardCorners(blob) {
  var img = await blobToImage(blob);
  var w = img.naturalWidth, h = img.naturalHeight;
  var c = document.createElement('canvas');
  c.width = w; c.height = h;
  var ctx = c.getContext('2d');
  var r = Math.min(w, h) * ISO_CARD_RADIUS_RATIO;
  ctx.beginPath();
  ctx.moveTo(r, 0); ctx.lineTo(w - r, 0); ctx.quadraticCurveTo(w, 0, w, r);
  ctx.lineTo(w, h - r); ctx.quadraticCurveTo(w, h, w - r, h);
  ctx.lineTo(r, h); ctx.quadraticCurveTo(0, h, 0, h - r);
  ctx.lineTo(0, r); ctx.quadraticCurveTo(0, 0, r, 0);
  ctx.closePath();
  ctx.clip();
  ctx.drawImage(img, 0, 0);
  return new Promise(function(resolve, reject) { c.toBlob(function(b) { b ? resolve(b) : reject(new Error('cutout failed')); }, 'image/png'); });
}

async function trimTransparentEdges(blob) {
  var objUrl = URL.createObjectURL(blob);
  var img = new Image();
  try {
    await new Promise(function(resolve, reject) {
      img.onload = resolve;
      img.onerror = function() { reject(new Error('load failed')); };
      img.src = objUrl;
    });
  } catch (e) {
    URL.revokeObjectURL(objUrl);
    return blob;
  }

  var w = img.naturalWidth, h = img.naturalHeight;
  var canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  var ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0);
  URL.revokeObjectURL(objUrl);

  var data = ctx.getImageData(0, 0, w, h).data;
  var top = h, left = w, right = -1, bottom = -1;
  var alphaThreshold = 16;
  for (var y = 0; y < h; y++) {
    for (var x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] > alphaThreshold) {
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        if (y > bottom) bottom = y;
      }
    }
  }
  if (right < left || bottom < top) return blob;

  var cw = right - left + 1;
  var ch = bottom - top + 1;
  var out = document.createElement('canvas');
  out.width = cw;
  out.height = ch;
  out.getContext('2d').drawImage(canvas, left, top, cw, ch, 0, 0, cw, ch);
  return new Promise(function(resolve) {
    out.toBlob(function(b) { resolve(b || blob); }, 'image/png');
  });
}

var activeCropper = null;
var cropModalObjUrl = null;

function closeCropModal() {
  var modal = $('#card-crop-modal');
  if (modal) modal.classList.remove('visible');
  if (activeCropper) { try { activeCropper.destroy(); } catch (e) {} activeCropper = null; }
  if (cropModalObjUrl) { URL.revokeObjectURL(cropModalObjUrl); cropModalObjUrl = null; }
  var img = $('#card-crop-image');
  if (img) img.src = '';
  var applyBtn = $('#card-crop-apply');
  if (applyBtn) applyBtn.disabled = false;
}

function openCropModal(file) {
  var modal = $('#card-crop-modal');
  var img = $('#card-crop-image');
  if (!modal || !img) return;
  if (activeCropper) { try { activeCropper.destroy(); } catch (e) {} activeCropper = null; }
  if (cropModalObjUrl) { URL.revokeObjectURL(cropModalObjUrl); cropModalObjUrl = null; }
  cropModalObjUrl = URL.createObjectURL(file);
  img.onload = function() {
    activeCropper = new window.Cropper(img, {
      viewMode: 1,
      aspectRatio: ISO_CARD_ASPECT,   // a card's shape; line its edges up with the card
      autoCropArea: 0.9,
      background: false,
      movable: false,
      zoomable: true,
      rotatable: false,
      toggleDragModeOnDblclick: false
    });
  };
  img.src = cropModalObjUrl;
  modal.classList.add('visible');
}

$('#btn-add-card-design').addEventListener('click', function() {
  $('#card-design-upload').click();
});

$('#card-design-upload').addEventListener('change', async function(e) {
  var file = e.target.files[0];
  e.target.value = '';
  if (!file) return;

  setDesignStatus('');

  if (!/^image\/(png|webp|jpeg)$/.test(file.type)) {
    setDesignStatus('Image must be PNG, JPEG, or WebP.', true);
    return;
  }
  if (file.size > 10 * 1024 * 1024) {
    setDesignStatus('Image must be under 10MB.', true);
    return;
  }

  setDesignStatus('Loading editor...');
  try {
    await loadCropper();
  } catch (err) {
    console.error('cropper load error', err);
    setDesignStatus('Could not load image editor.', true);
    return;
  }
  setDesignStatus('');
  openCropModal(file);
});

$('#card-crop-cancel').addEventListener('click', closeCropModal);

$('#card-crop-apply').addEventListener('click', async function() {
  if (!activeCropper) return;
  var applyBtn = this;
  applyBtn.disabled = true;

  var croppedBlob;
  try {
    var canvas = activeCropper.getCroppedCanvas({
      maxWidth: 1600,
      maxHeight: 1600,
      imageSmoothingQuality: 'high'
    });
    croppedBlob = await new Promise(function(resolve, reject) {
      canvas.toBlob(function(b) { b ? resolve(b) : reject(new Error('Crop failed')); }, 'image/png');
    });
  } catch (err) {
    console.error('crop error', err);
    setDesignStatus('Could not crop image.', true);
    applyBtn.disabled = false;
    return;
  }

  closeCropModal();

  var extractedBlob;
  try {
    extractedBlob = await cutCardCorners(croppedBlob);
  } catch (err) {
    console.error('card cutout error', err);
    setDesignStatus('Could not cut out the card. Try another image.', true);
    return;
  }

  setDesignStatus('');
  try {
    await openRefineModal(croppedBlob, extractedBlob);
  } catch (err) {
    console.error('refine modal error', err);
    setDesignStatus('Could not open editor.', true);
  }
});

var ISO_CARD_ASPECT = 85.60 / 53.98;
var ISO_CARD_RADIUS_RATIO = 3.18 / 53.98;

var refineState = {
  origCanvas: null,
  editedCanvas: null,
  displayCanvas: null,
  extractedBlob: null,
  origBlob: null,
  tool: 'keep',
  mode: 'brush',
  brushPx: 40,
  drawing: false,
  lastPt: null,
  canvasRect: null,
  ringPt: null,
  ringScale: 1,
  cardShape: null,
  cardDrag: null
};

function blobToImage(blob) {
  return new Promise(function(resolve, reject) {
    var url = URL.createObjectURL(blob);
    var img = new Image();
    img.onload = function() { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = function() { URL.revokeObjectURL(url); reject(new Error('image load failed')); };
    img.src = url;
  });
}

async function openRefineModal(origBlob, extractedBlob) {
  var origImg = await blobToImage(origBlob);
  var extImg = await blobToImage(extractedBlob);
  var w = origImg.naturalWidth, h = origImg.naturalHeight;

  var origCanvas = document.createElement('canvas');
  origCanvas.width = w; origCanvas.height = h;
  origCanvas.getContext('2d').drawImage(origImg, 0, 0);

  var editedCanvas = document.createElement('canvas');
  editedCanvas.width = w; editedCanvas.height = h;
  editedCanvas.getContext('2d').drawImage(extImg, 0, 0);

  refineState.origCanvas = origCanvas;
  refineState.editedCanvas = editedCanvas;
  refineState.origBlob = origBlob;
  refineState.extractedBlob = extractedBlob;
  refineState.tool = 'keep';
  refineState.mode = 'brush';
  refineState.cardShape = null;
  refineState.cardDrag = null;
  refineState.lastPt = null;
  refineState.drawing = false;

  var display = $('#card-refine-canvas');
  display.width = w;
  display.height = h;
  refineState.displayCanvas = display;
  redrawRefine();

  document.querySelectorAll('.card-refine-tool').forEach(function(b) {
    b.classList.toggle('active', b.dataset.tool === 'keep');
  });
  var sizeInput = $('#card-refine-size-input');
  sizeInput.value = 40;
  refineState.brushPx = 40;

  updateRefineModeUI();
  $('#card-refine-modal').classList.add('visible');
  requestAnimationFrame(cacheRefineCanvasRect);
}

function cacheRefineCanvasRect() {
  var c = refineState.displayCanvas;
  if (c) refineState.canvasRect = c.getBoundingClientRect();
}

function closeRefineModal() {
  $('#card-refine-modal').classList.remove('visible');
  refineState.origCanvas = null;
  refineState.editedCanvas = null;
  refineState.displayCanvas = null;
  refineState.extractedBlob = null;
  refineState.origBlob = null;
  refineState.lastPt = null;
  refineState.drawing = false;
  refineState.canvasRect = null;
  refineState.ringPt = null;
  refineState.mode = 'brush';
  refineState.cardShape = null;
  refineState.cardDrag = null;
}

function initCardShape() {
  var w = refineState.editedCanvas.width;
  var h = refineState.editedCanvas.height;
  var maxW = w * 0.9;
  var maxH = h * 0.9;
  var sw = maxW;
  var sh = sw / ISO_CARD_ASPECT;
  if (sh > maxH) { sh = maxH; sw = sh * ISO_CARD_ASPECT; }
  refineState.cardShape = { cx: w / 2, cy: h / 2, w: sw, h: sh };
}

function cardShapePath(ctx, s) {
  var r = s.h * ISO_CARD_RADIUS_RATIO;
  var x = s.cx - s.w / 2, y = s.cy - s.h / 2;
  ctx.beginPath();
  if (ctx.roundRect) {
    ctx.roundRect(x, y, s.w, s.h, r);
  } else {
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + s.w, y, x + s.w, y + r, r);
    ctx.arcTo(x + s.w, y + s.h, x + s.w - r, y + s.h, r);
    ctx.arcTo(x, y + s.h, x, y + s.h - r, r);
    ctx.arcTo(x, y, x + r, y, r);
    ctx.closePath();
  }
}

function refineCardHitTest(ix, iy, scale) {
  var s = refineState.cardShape;
  if (!s) return null;
  var hr = 32 * scale;
  var corners = [
    { type: 'nw', x: s.cx - s.w / 2, y: s.cy - s.h / 2 },
    { type: 'ne', x: s.cx + s.w / 2, y: s.cy - s.h / 2 },
    { type: 'sw', x: s.cx - s.w / 2, y: s.cy + s.h / 2 },
    { type: 'se', x: s.cx + s.w / 2, y: s.cy + s.h / 2 }
  ];
  for (var i = 0; i < corners.length; i++) {
    var dx = ix - corners[i].x, dy = iy - corners[i].y;
    if (dx * dx + dy * dy <= hr * hr) return corners[i].type;
  }
  if (ix >= s.cx - s.w / 2 && ix <= s.cx + s.w / 2 &&
      iy >= s.cy - s.h / 2 && iy <= s.cy + s.h / 2) {
    return 'move';
  }
  return null;
}

function updateCardDrag(p) {
  var d = refineState.cardDrag;
  if (!d) return;
  var s = refineState.cardShape;
  var start = d.startShape;
  var dx = p.x - d.startPt.x;
  var dy = p.y - d.startPt.y;
  if (d.type === 'move') {
    s.cx = start.cx + dx;
    s.cy = start.cy + dy;
    return;
  }
  var sgnX = (d.type === 'ne' || d.type === 'se') ? 1 : -1;
  var sgnY = (d.type === 'sw' || d.type === 'se') ? 1 : -1;
  var anchorX = start.cx - sgnX * start.w / 2;
  var anchorY = start.cy - sgnY * start.h / 2;
  var newCornerX = start.cx + sgnX * start.w / 2 + dx;
  var newCornerY = start.cy + sgnY * start.h / 2 + dy;
  var newW = Math.abs(newCornerX - anchorX);
  var newH = Math.abs(newCornerY - anchorY);
  if (newW / ISO_CARD_ASPECT >= newH) {
    newH = newW / ISO_CARD_ASPECT;
  } else {
    newW = newH * ISO_CARD_ASPECT;
  }
  var minW = Math.min(refineState.editedCanvas.width, refineState.editedCanvas.height) * 0.1;
  if (newW < minW) { newW = minW; newH = newW / ISO_CARD_ASPECT; }
  s.w = newW;
  s.h = newH;
  s.cx = anchorX + sgnX * newW / 2;
  s.cy = anchorY + sgnY * newH / 2;
}

function updateRefineModeUI() {
  var inCard = refineState.mode === 'card';
  var btn = $('#card-refine-mode-btn');
  if (btn) btn.classList.toggle('active', inCard);
  document.querySelectorAll('.card-refine-tool').forEach(function(b) {
    b.hidden = inCard;
  });
  var sizeWrap = document.querySelector('.card-refine-size');
  if (sizeWrap) sizeWrap.hidden = inCard;
  var applyBtn = $('#card-refine-shape-apply');
  if (applyBtn) applyBtn.hidden = !inCard;
  var help = document.querySelector('.card-refine-help');
  if (help) {
    help.innerHTML = inCard
      ? 'Drag to move the card outline, drag a corner to resize, then tap <strong>Apply</strong> to mask everything outside.'
      : 'Paint <strong>Keep</strong> or <strong>Erase</strong> to touch up edges, or tap <strong>Shapes</strong> to mask with a card outline.';
  }
  var hint = document.querySelector('.card-refine-hint');
  if (hint) hint.hidden = inCard;
  if (inCard) refineState.ringPt = null;
}

function redrawRefine() {
  var c = refineState.displayCanvas;
  if (!c) return;
  var ctx = c.getContext('2d');
  ctx.clearRect(0, 0, c.width, c.height);
  ctx.drawImage(refineState.editedCanvas, 0, 0);
  var scale = refineState.ringScale || 1;

  if (refineState.mode === 'card' && refineState.cardShape) {
    var s = refineState.cardShape;
    ctx.lineWidth = Math.max(1.5, 1.5 * scale);
    ctx.strokeStyle = '#F45030';
    cardShapePath(ctx, s);
    ctx.stroke();
    return;
  }

  var rp = refineState.ringPt;
  if (rp) {
    var radius = (refineState.brushPx / 2) * scale;
    ctx.lineWidth = Math.max(1, scale);
    ctx.strokeStyle = '#F45030';
    ctx.beginPath();
    ctx.arc(rp.x, rp.y, radius, 0, Math.PI * 2);
    ctx.stroke();
  }
}

function refinePointToImage(evt) {
  var c = refineState.displayCanvas;
  var rect = refineState.canvasRect || (refineState.canvasRect = c.getBoundingClientRect());
  var scale = c.width / rect.width;
  return {
    x: (evt.clientX - rect.left) * scale,
    y: (evt.clientY - rect.top) * scale,
    scale: scale
  };
}

function refineDot(cx, cy, r) {
  var ctx = refineState.editedCanvas.getContext('2d');
  ctx.save();
  if (refineState.tool === 'erase') {
    ctx.globalCompositeOperation = 'destination-out';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = '#000';
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(refineState.origCanvas, 0, 0);
  }
  ctx.restore();
}

function refineStroke(x0, y0, x1, y1, r) {
  var dx = x1 - x0, dy = y1 - y0;
  var dist = Math.sqrt(dx * dx + dy * dy);
  var steps = Math.max(1, Math.ceil(dist / Math.max(1, r / 2)));
  for (var i = 0; i <= steps; i++) {
    var t = i / steps;
    refineDot(x0 + dx * t, y0 + dy * t, r);
  }
}

function refinePointerDown(e) {
  if (!refineState.editedCanvas) return;
  e.preventDefault();
  var p = refinePointToImage(e);
  refineState.ringScale = p.scale;

  if (refineState.mode === 'card') {
    var hit = refineCardHitTest(p.x, p.y, p.scale);
    if (hit) {
      refineState.cardDrag = {
        type: hit,
        startPt: { x: p.x, y: p.y },
        startShape: { cx: refineState.cardShape.cx, cy: refineState.cardShape.cy, w: refineState.cardShape.w, h: refineState.cardShape.h }
      };
    }
    return;
  }

  refineState.drawing = true;
  refineState.ringPt = { x: p.x, y: p.y };
  var r = (refineState.brushPx / 2) * p.scale;
  refineDot(p.x, p.y, r);
  refineState.lastPt = { x: p.x, y: p.y };
  redrawRefine();
}

function refinePointerMove(e) {
  if (!refineState.editedCanvas) return;
  var p = refinePointToImage(e);
  refineState.ringScale = p.scale;

  if (refineState.mode === 'card') {
    if (refineState.cardDrag) {
      e.preventDefault();
      updateCardDrag(p);
      redrawRefine();
    }
    return;
  }

  refineState.ringPt = { x: p.x, y: p.y };
  if (refineState.drawing) {
    e.preventDefault();
    var r = (refineState.brushPx / 2) * p.scale;
    if (refineState.lastPt) {
      refineStroke(refineState.lastPt.x, refineState.lastPt.y, p.x, p.y, r);
    } else {
      refineDot(p.x, p.y, r);
    }
    refineState.lastPt = { x: p.x, y: p.y };
  }
  redrawRefine();
}

function refinePointerUp() {
  refineState.drawing = false;
  refineState.lastPt = null;
  refineState.cardDrag = null;
}

function refinePointerLeave() {
  refineState.ringPt = null;
  redrawRefine();
}

(function wireRefineEvents() {
  var c = $('#card-refine-canvas');
  if (!c) return;
  c.addEventListener('pointerdown', refinePointerDown);
  c.addEventListener('pointermove', refinePointerMove);
  c.addEventListener('pointerleave', refinePointerLeave);
  window.addEventListener('pointerup', refinePointerUp);
  window.addEventListener('pointercancel', refinePointerUp);
  window.addEventListener('resize', function() { refineState.canvasRect = null; });
})();

document.addEventListener('click', function(e) {
  var toolBtn = e.target.closest('.card-refine-tool');
  if (!toolBtn) return;
  refineState.tool = toolBtn.dataset.tool;
  document.querySelectorAll('.card-refine-tool').forEach(function(b) {
    b.classList.toggle('active', b === toolBtn);
  });
});

$('#card-refine-size-input').addEventListener('input', function(e) {
  refineState.brushPx = parseInt(e.target.value, 10) || 40;
  redrawRefine();
});

$('#card-refine-mode-btn').addEventListener('click', function() {
  if (!refineState.editedCanvas) return;
  if (refineState.mode === 'card') {
    refineState.mode = 'brush';
    refineState.cardDrag = null;
  } else {
    refineState.mode = 'card';
    if (!refineState.cardShape) initCardShape();
  }
  updateRefineModeUI();
  redrawRefine();
});

$('#card-refine-shape-apply').addEventListener('click', function() {
  if (!refineState.cardShape || !refineState.editedCanvas) return;
  var ec = refineState.editedCanvas;
  var ctx = ec.getContext('2d');
  ctx.save();
  ctx.globalCompositeOperation = 'copy';
  ctx.clearRect(0, 0, ec.width, ec.height);
  ctx.restore();
  ctx.save();
  cardShapePath(ctx, refineState.cardShape);
  ctx.clip();
  ctx.drawImage(refineState.origCanvas, 0, 0);
  ctx.restore();
  refineState.mode = 'brush';
  refineState.cardDrag = null;
  updateRefineModeUI();
  redrawRefine();
});

$('#card-refine-reset').addEventListener('click', async function() {
  if (!refineState.extractedBlob) return;
  var img = await blobToImage(refineState.extractedBlob);
  var ctx = refineState.editedCanvas.getContext('2d');
  ctx.save();
  ctx.globalCompositeOperation = 'copy';
  ctx.drawImage(img, 0, 0);
  ctx.restore();
  redrawRefine();
});

$('#card-refine-fill').addEventListener('click', function() {
  if (!refineState.editedCanvas || !refineState.origCanvas) return;
  var ctx = refineState.editedCanvas.getContext('2d');
  ctx.save();
  ctx.globalCompositeOperation = 'copy';
  ctx.drawImage(refineState.origCanvas, 0, 0);
  ctx.restore();
  redrawRefine();
});

$('#card-refine-cancel').addEventListener('click', function() {
  closeRefineModal();
  setDesignStatus('');
});

$('#card-refine-apply').addEventListener('click', async function() {
  var btn = this;
  btn.disabled = true;
  try {
    var finalBlob = await new Promise(function(resolve, reject) {
      refineState.editedCanvas.toBlob(function(b) { b ? resolve(b) : reject(new Error('blob failed')); }, 'image/png');
    });
    closeRefineModal();
    setDesignStatus('Trimming edges...');
    finalBlob = await trimTransparentEdges(finalBlob);
    await finalizeDesignUpload(finalBlob);
  } catch (err) {
    console.error('refine save error', err);
    setDesignStatus('Could not save.', true);
  } finally {
    btn.disabled = false;
  }
});

async function finalizeDesignUpload(processedBlob) {
  var objUrl = URL.createObjectURL(processedBlob);
  var img = new Image();
  try {
    await new Promise(function(resolve, reject) {
      img.onload = resolve;
      img.onerror = function() { reject(new Error('Could not read processed image')); };
      img.src = objUrl;
    });
  } catch (err) {
    URL.revokeObjectURL(objUrl);
    setDesignStatus('Could not read processed image.', true);
    return;
  }

  URL.revokeObjectURL(objUrl);

  setDesignStatus('Uploading...');
  // Card art shows at most ~300px wide: 900px covers sharp screens without megabytes
  try { processedBlob = (await shrinkImage(processedBlob, 900, 'image/webp', 0.9)).blob; } catch (err) {}
  var fname = Date.now() + '-' + Math.random().toString(36).slice(2, 8) + (processedBlob.type === 'image/webp' ? '.webp' : '.png');
  var path = currentUser.id + '/' + fname;
  try { localStorage.setItem('alenjo_opt_card-designs/' + path, '1'); } catch (e) {}

  var up = await sb.storage.from('card-designs').upload(path, processedBlob, { contentType: processedBlob.type || 'image/png', cacheControl: IMG_CACHE });
  if (up.error) {
    console.error('card design upload error', up.error);
    setDesignStatus('Upload failed.', true);
    return;
  }

  var pub = sb.storage.from('card-designs').getPublicUrl(path);
  var publicUrl = pub.data.publicUrl;

  var ins = await sb.from('card_designs').insert({
    user_id: currentUser.id,
    storage_path: path,
    url: publicUrl,
    name: null
  }).select('id, storage_path, url, name, created_at').single();

  if (!ins.error && ins.data) ins.data.url = (await signedUrl('card-designs', path)) || ins.data.url;
  if (ins.error) {
    console.error('card design insert error', ins.error);
    await sb.storage.from('card-designs').remove([path]);
    setDesignStatus('Save failed.', true);
    return;
  }

  cachedCardDesigns.unshift(ins.data);
  renderCardDesignsSettings();
  setDesignStatus('');
  // Added from an account's sheet: pick it right away (Done still saves it)
  if (editingAccountId && accountEditModal.classList.contains('visible')) {
    renderCardDesignPicker(ins.data.id);
    renderManageCardFace(cachedAccounts && cachedAccounts.find(function(a) { return a.id === editingAccountId; }));
  }
  showToast('Design added');
}

document.addEventListener('click', async function(e) {
  var btn = e.target.closest('[data-delete-design]');
  if (!btn) return;
  var id = btn.dataset.deleteDesign;
  confirmSheet({ title: 'Delete this card design?', text: 'Cards using it go back to the bank’s look.', confirm: 'Delete design', onConfirm: function() { deleteCardDesign(id); } });
});
async function deleteCardDesign(id) {
  var design = getCardDesignById(id);
  if (!design) return;

  var del = await sb.from('card_designs').delete().eq('id', id);
  if (del.error) {
    console.error('card design delete error', del.error);
    showToast('Delete failed');
    return;
  }
  sb.storage.from('card-designs').remove([design.storage_path]).then(function(res) {
    if (res && res.error) console.warn('Storage cleanup failed:', res.error);
  });

  cachedCardDesigns = cachedCardDesigns.filter(function(d) { return d.id !== id; });
  if (cachedAccounts) {
    cachedAccounts.forEach(function(a) { if (a.card_design_id === id) a.card_design_id = null; });
  }
  renderCardDesignsSettings();
  if (cachedAccounts) renderAccounts(cachedAccounts);
  showToast('Design deleted');
}

function renderCardDesignPicker(selectedId) {
  var el = $('#card-design-picker');
  if (!el) return;
  var usedBy = {};
  if (cachedAccounts) {
    cachedAccounts.forEach(function(a) {
      if (a.card_design_id && a.id !== editingAccountId) {
        usedBy[a.card_design_id] = a.nickname || a.name || 'another account';
      }
    });
  }
  var html = '<button type="button" class="card-design-option none' + (!selectedId ? ' selected' : '') + '" data-design-id="">None</button>';
    cachedCardDesigns.forEach(function(d) {
      var takenBy = usedBy[d.id];
      var classes = 'card-design-option';
      if (selectedId === d.id) classes += ' selected';
      if (takenBy) classes += ' in-use';
      var dataTaken = takenBy ? ' data-used-by="' + esc(takenBy) + '"' : '';
      html += '<button type="button" class="' + classes + '" data-design-id="' + d.id + '"' + dataTaken + '>' +
        '<div class="card-design-option-img" style="background-image:url(' + esc(d.url) + ')"></div>' +
      '</button>';
    });
  html += '<button type="button" class="card-design-add" data-add-design aria-label="Add a card design"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></button>';
  el.innerHTML = html;
}

document.addEventListener('click', function(e) {
  var btn = e.target.closest('#card-design-picker .card-design-option');
  if (!btn) return;
  if (btn.classList.contains('in-use')) {
    var usedBy = btn.getAttribute('data-used-by') || 'another account';
    showToast('Already used on ' + usedBy + '. Remove it there first.');
    return;
  }
  var picker = document.getElementById('card-design-picker');
  picker.querySelectorAll('.card-design-option').forEach(function(b) { b.classList.remove('selected'); });
  btn.classList.add('selected');
});

// Settings collapsible sections
document.addEventListener('click', function(e) {
  var header = e.target.closest('.settings-card-header[data-toggle]');
  if (!header) return;
  var body = document.getElementById(header.dataset.toggle);
  if (body) body.classList.toggle('collapsed');
  header.classList.toggle('open');
});

// ============================================
// BALANCE TOGGLE
// ============================================
// Long-press Available: hide or show every amount. A short tap shows how it adds up.
var heroLongPressed = false;
// Account numbers hide along with amounts
function shownMask(m) { return hideMoney ? '####' : m; }
function setHideMoney(v) {
  hideMoney = !!v;
  try { localStorage.setItem('alenjo_hide_money', hideMoney ? '1' : '0'); } catch (e) {}
  syncMoneyEye();
  if (cachedAccounts) { renderAccounts(cachedAccounts); renderHomeInsights(); }
  if (txData && txData.length) renderTransactionMonth();
  if (actionTx && actionSheet && actionSheet.classList.contains('visible')) renderTxSheet();
  if (navigator.vibrate) navigator.vibrate(10);
}
function syncMoneyEye() {
  document.body.classList.toggle('money-hidden', hideMoney);
  var eye = $('#money-eye'); if (eye) eye.hidden = !hideMoney;
  alignMoneyEye();
}
// The eye's position is set in CSS (measured against the real Newsreader asterisks)
function alignMoneyEye() {}
syncMoneyEye();
(function wireHeroLongPress() {
  var hero = $('#hero-available'), eye = $('#money-eye'), timer = null, start = null;
  if (!hero) return;
  function cancel() { clearTimeout(timer); timer = null; hero.classList.remove('pressing'); }
  hero.addEventListener('pointerdown', function(e) {
    if (e.target.closest('#money-eye')) return;
    heroLongPressed = false; start = { x: e.clientX, y: e.clientY };
    hero.classList.add('pressing');
    timer = setTimeout(function() { timer = null; heroLongPressed = true; hero.classList.remove('pressing'); setHideMoney(!hideMoney); }, 550);
  });
  hero.addEventListener('pointermove', function(e) { if (timer && start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10) cancel(); });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(function(ev) { hero.addEventListener(ev, cancel); });
  hero.addEventListener('contextmenu', function(e) { e.preventDefault(); });
  if (eye) {
    var reveal = function(e) { e.preventDefault(); e.stopPropagation(); setHideMoney(false); };
    eye.addEventListener('click', reveal);
    eye.addEventListener('keydown', function(e) { if (e.key === 'Enter' || e.key === ' ') reveal(e); });
  }
})();

document.querySelectorAll('.hero-stat').forEach(function(btn) {
  btn.addEventListener('click', function() {
    if (heroLongPressed) { heroLongPressed = false; return; }
    openAddsUp();
  });
});

// Face ID setup in Settings → Security
async function updateFaceIdSetting() {
  var status = $('#faceid-status'), btn = $('#btn-setup-faceid');
  if (!status || !btn) return;
  var count = null;
  if (currentUser && sb.auth.passkey && sb.auth.passkey.list) {
    try {
      var res = await sb.auth.passkey.list();
      if (!res.error && res.data) count = res.data.length;
    } catch (e) {}
  }
  if (count) { try { localStorage.setItem('alenjo_has_passkey', 'true'); } catch (e) {} }
  var on = count ? true : hasPasskeyHere();
  // Couldn't check (offline or slow): keep the last known line instead of switching wording
  var known = null; try { known = localStorage.getItem('alenjo_faceid_text'); } catch (e) {}
  var text = count ? count + ' passkey' + (count !== 1 ? 's' : '') + ' saved'
    : count === 0 ? (on ? 'On for this device' : 'Not set up yet')
    : (known || (on ? 'On for this device' : 'Not set up yet'));
  try { localStorage.setItem('alenjo_faceid_text', text); } catch (e) {}
  if (status.textContent !== text) status.textContent = text;
  btn.textContent = on ? 'Add device' : 'Set up';
  refreshSettingsSummary();
}
// Show the last known Face ID line right away instead of the page's placeholder
(function() {
  try { var t = localStorage.getItem('alenjo_faceid_text'); if (t && $('#faceid-status')) $('#faceid-status').textContent = t; } catch (e) {}
})();
var setupFaceIdBtn = $('#btn-setup-faceid');
if (setupFaceIdBtn) setupFaceIdBtn.addEventListener('click', async function() {
  if (!window.PublicKeyCredential) { showToast('This browser does not support Face ID sign-in'); return; }
  this.disabled = true;
  var res = await sb.auth.registerPasskey();
  this.disabled = false;
  if (res.error) {
    var msg = res.error.message || 'Could not set up Face ID';
    if (/not enabled|disabled|passkey/i.test(msg) && !/cancel|NotAllowed/i.test(msg)) msg = 'Face ID needs passkeys turned on in Supabase first';
    showToast(msg);
    return;
  }
  try { localStorage.setItem('alenjo_has_passkey', 'true'); } catch (e) {}
  updateFaceIdSetting();
  showToast('Face ID is set up on this device');
});
updateFaceIdSetting();

var lockSelect = $('#pref-lock-minutes');
if (lockSelect) {
  lockSelect.value = String(getLockMs() / 60000);
  lockSelect.addEventListener('change', function() {
    try { localStorage.setItem('alenjo_lock_minutes', this.value); } catch (e) {}
    markActivity();
  });
}

// ============================================
// SETTINGS → ACCOUNTS (order, show on Home, count in totals)
// ============================================
function accountKind(a) {
  if (a.type === 'credit') return 'Credit cards';
  if (a.type === 'investment') return 'Investments';
  if (a.type === 'loan') return 'Loans';
  if (a.subtype === 'savings') return 'Savings';
  return 'Banks';
}
var EYE_ON = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
var EYE_OFF = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3l18 18M10.6 5.1A10.7 10.7 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4M6.6 6.6C3.8 8.4 2 12 2 12s3.5 7 10 7c1.9 0 3.5-.6 4.9-1.4M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>';
// The small green icon tile at the start of a Settings row (same look as .set-nav-icon in index.html)
function setIcon(paths) { return '<span class="set-nav-icon" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">' + paths + '</svg></span>'; }
var ACCT_KIND_ICONS = {
  'Banks': '<path d="M3 10l9-6 9 6"/><path d="M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18"/>',
  'Credit cards': '<rect x="2.5" y="5" width="19" height="14" rx="2.5"/><path d="M2.5 10h19"/>',
  'Savings': '<ellipse cx="12" cy="6.5" rx="7.5" ry="3"/><path d="M4.5 6.5v5.5c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3V6.5"/><path d="M4.5 12v5.5c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3V12"/>',
  'Investments': '<path d="M3.5 17.5l5.5-6 4 3.5 7.5-9"/><path d="M15.5 6h5v5"/>',
  'Loans': '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>'
};
var DEVICE_ICON = '<rect x="6.5" y="2.5" width="11" height="19" rx="2.8"/><path d="M10.8 18.5h2.4"/>';
function renderAccountOrderList() {
  var list = $('#account-order-list');
  if (!list) return;
  if (!cachedAccounts || !cachedAccounts.length) { list.innerHTML = '<p class="set-empty">No accounts yet</p>'; return; }
  var groups = {};
  cachedAccounts.forEach(function(a) { if (!a.closed_at) (groups[accountKind(a)] = groups[accountKind(a)] || []).push(a); });
  var html = '';
  ['Banks', 'Credit cards', 'Savings', 'Investments', 'Loans'].forEach(function(kind) {
    var items = (groups[kind] || []).slice().sort(function(x, y) {
      var ox = x.sort_order == null ? 1e9 : x.sort_order, oy = y.sort_order == null ? 1e9 : y.sort_order;
      return ox - oy || Math.abs(getDisplayBalance(y, 'bank').amount) - Math.abs(getDisplayBalance(x, 'bank').amount);
    });
    if (!items.length) return;
    var hiddenCount = items.filter(function(a) { return a.is_hidden; }).length;
    html += '<details class="acct-order-sec" data-kind="' + kind + '"' + (acctOrderOpen[kind] ? ' open' : '') + '><summary>' + setIcon(ACCT_KIND_ICONS[kind]) + '<span class="set-row-text">' + kind + '</span><span class="acct-order-count">' + items.length + (hiddenCount ? ' · ' + hiddenCount + ' hidden' : '') + '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></span></summary><div class="acct-order-group" data-kind="' + kind + '">';
    items.forEach(function(a) {
      var name = (a.nickname || a.name || 'Account').replace(/\s*[*•]+\s*\d{2,4}\s*$/, '');
      html += '<div class="acct-order-row' + (a.is_hidden ? ' is-hidden' : '') + '" data-id="' + esc(a.id) + '">' +
        '<span class="acct-row-badge">' + accountBadge(a) + '</span>' +
        '<span class="acct-order-name"><span>' + esc(name) + '</span><span class="set-hint">' + esc([a.institution, a.mask ? shownMask(a.mask) : ''].filter(Boolean).join(' · ')) + (a.is_hidden ? ' · hidden' : a.exclude_from_totals ? ' · not in totals' : '') + '</span></span>' +
        '<button type="button" class="acct-eye" data-toggle-hide aria-pressed="' + !a.is_hidden + '" aria-label="' + (a.is_hidden ? 'Show ' : 'Hide ') + esc(name) + '">' + (a.is_hidden ? EYE_OFF : EYE_ON) + '</button>' +
        (items.length > 1 ? '<span class="acct-handle" role="button" tabindex="0" aria-label="Reorder ' + esc(name) + '. Use arrow keys to move."><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 8h16M4 12h16M4 16h16"/></svg></span>' : '') +
      '</div>';
    });
    html += '</div>';
    if (items.length > 1) {
      var custom = items.some(function(a) { return a.sort_order != null; });
      html += '<div class="acct-order-foot"><span>' + (custom ? 'Your order' : 'Largest balance first. Drag to change.') + '</span>' +
        (custom ? '<button type="button" class="acct-order-reset" data-reset-order="' + kind + '">Sort by balance</button>' : '') + '</div>';
    }
    html += '</details>';
  });
  list.innerHTML = html;
}
var acctOrderOpen = {};
document.addEventListener('toggle', function(e) {
  var d = e.target;
  if (d.classList && d.classList.contains('acct-order-sec')) acctOrderOpen[d.dataset.kind] = d.open;
}, true);
function saveGroupOrder(group) {
  Array.prototype.forEach.call(group.querySelectorAll('.acct-order-row'), function(r, i) {
    var a = cachedAccounts.find(function(x) { return x.id === r.dataset.id; });
    if (a && a.sort_order !== i) {
      a.sort_order = i;
      rememberAcctEdit(a.id, { sort_order: i });
      sb.from('accounts').update({ sort_order: i }).eq('id', a.id).then(function(res) { if (res.error) showToast('Could not save order'); });
    }
  });
  renderAccounts(cachedAccounts);
}
var accountOrderList = $('#account-order-list');
if (accountOrderList) {
  accountOrderList.addEventListener('click', function(e) {
    var reset = e.target.closest('[data-reset-order]');
    if (reset) {
      // Back to automatic: clear the saved order so the group sorts by balance again
      cachedAccounts.forEach(function(a) {
        if (accountKind(a) !== reset.dataset.resetOrder || a.sort_order == null) return;
        a.sort_order = null;
        rememberAcctEdit(a.id, { sort_order: null });
        sb.from('accounts').update({ sort_order: null }).eq('id', a.id).then(function(res) { if (res.error) showToast('Could not save order'); });
      });
      renderAccountOrderList();
      renderAccounts(cachedAccounts);
      return;
    }
    var btn = e.target.closest('[data-toggle-hide]');
    if (!btn) return;
    var acct = cachedAccounts.find(function(a) { return a.id === btn.closest('.acct-order-row').dataset.id; });
    if (!acct) return;
    acct.is_hidden = !acct.is_hidden;
    rememberAcctEdit(acct.id, { is_hidden: acct.is_hidden });
    sb.from('accounts').update({ is_hidden: acct.is_hidden }).eq('id', acct.id).then(function(r) { if (r.error) showToast('Could not save'); });
    renderAccountOrderList();
    renderAccounts(cachedAccounts);
  });
  // Drag the handle to reorder within its group (iOS-style)
  var drag = null;
  accountOrderList.addEventListener('pointerdown', function(e) {
    var handle = e.target.closest('.acct-handle');
    if (!handle) return;
    e.preventDefault();
    var row = handle.closest('.acct-order-row'), group = row.parentNode;
    var r = row.getBoundingClientRect();
    drag = { row: row, group: group, startY: e.clientY, offset: 0, h: r.height, moved: false };
    row.classList.add('dragging');
    handle.setPointerCapture(e.pointerId);
  });
  accountOrderList.addEventListener('pointermove', function(e) {
    if (!drag) return;
    var dy = e.clientY - drag.startY;
    var row = drag.row;
    // Swap with a neighbour once we pass half its height
    var prev = row.previousElementSibling, next = row.nextElementSibling;
    if (dy > drag.h / 2 && next) { drag.group.insertBefore(next, row); drag.startY += drag.h; dy -= drag.h; drag.moved = true; }
    else if (dy < -drag.h / 2 && prev) { drag.group.insertBefore(row, prev); drag.startY -= drag.h; dy += drag.h; drag.moved = true; }
    row.style.transform = 'translateY(' + dy + 'px)';
  });
  var endDrag = function() {
    if (!drag) return;
    drag.row.classList.remove('dragging');
    drag.row.style.transform = '';
    if (drag.moved) saveGroupOrder(drag.group);
    drag = null;
  };
  accountOrderList.addEventListener('pointerup', endDrag);
  accountOrderList.addEventListener('pointercancel', endDrag);
  // Keyboard: arrow keys on the handle
  accountOrderList.addEventListener('keydown', function(e) {
    var handle = e.target.closest('.acct-handle');
    if (!handle || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    e.preventDefault();
    var row = handle.closest('.acct-order-row'), group = row.parentNode;
    if (e.key === 'ArrowUp' && row.previousElementSibling) group.insertBefore(row, row.previousElementSibling);
    else if (e.key === 'ArrowDown' && row.nextElementSibling) group.insertBefore(row.nextElementSibling, row);
    else return;
    handle.focus();
    saveGroupOrder(group);
  });
}

var prefAutoFaceId = $('#pref-auto-faceid');
if (prefAutoFaceId) {
  prefAutoFaceId.checked = autoFaceIdEnabled();
  prefAutoFaceId.addEventListener('change', function() {
    try { localStorage.setItem('alenjo_auto_faceid', this.checked ? 'true' : 'false'); } catch (e) {}
  });
}

// Delete account (like GitHub): your password plus typing the exact sentence
(function wireDeleteAccount() {
  var open = $('#btn-delete-account'), sheet = $('#delete-sheet');
  if (!open || !sheet) return;
  var pw = $('#delete-password'), conf = $('#delete-confirm'), submit = $('#delete-submit'), err = $('#delete-error');
  var PHRASE = 'i want to delete my account';
  function typed() { return conf.value.trim().replace(/\s+/g, ' ').toLowerCase(); }
  function ready() { submit.disabled = !(pw.value && typed() === PHRASE); }
  function close() { $('#budget-copy').dataset.confirm = ''; sheet.classList.remove('visible'); sheet.setAttribute('aria-hidden', 'true'); pw.value = ''; conf.value = ''; err.hidden = true; ready(); }
  open.addEventListener('click', function() { sheet.classList.add('visible'); sheet.setAttribute('aria-hidden', 'false'); setTimeout(function() { pw.focus(); }, 200); });
  $('#delete-cancel').addEventListener('click', close);
  sheet.addEventListener('click', function(e) { if (e.target === sheet) close(); });
  pw.addEventListener('input', ready); conf.addEventListener('input', ready);
  $('#delete-form').addEventListener('submit', async function(e) {
    e.preventDefault();
    if (submit.disabled || !currentUser) return;
    err.hidden = true; submit.disabled = true; submit.textContent = 'Deleting…';
    try {
      // Make sure it's really you before deleting anything
      // (checked on a separate client so your signed-in, two-step session isn't replaced)
      var checker = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false, storageKey: 'alenjo-pw-check' } });
      var check = await checker.auth.signInWithPassword({ email: currentUser.email, password: pw.value });
      if (check.error) throw new Error('That password isn’t right.');
      checker.auth.signOut({ scope: 'local' }).catch(function() {});
      var session = (await sb.auth.getSession()).data.session;
      var res = await fetch(SUPABASE_URL + '/functions/v1/delete-account', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + session.access_token, 'apikey': SUPABASE_ANON_KEY },
        body: JSON.stringify({ confirm: conf.value })
      });
      var data = await res.json().catch(function() { return {}; });
      if (!res.ok || !data.deleted) throw new Error('Something went wrong and nothing was deleted. Try again.');
      // Forget this device's saved email, name and settings too
      try { Object.keys(localStorage).forEach(function(k) { if (k.indexOf('alenjo_') === 0) localStorage.removeItem(k); }); } catch (x) {}
      await sb.auth.signOut({ scope: 'local' });
      location.replace('/?deleted=1');
    } catch (x) {
      err.textContent = x.message; err.hidden = false;
      submit.textContent = 'Delete this account'; ready();
    }
  });
})();

var signOutBtn = $('#btn-sign-out');
if (signOutBtn) signOutBtn.addEventListener('click', function() {
  markSignedOut();
  clearTrusted();
  sb.auth.signOut({ scope: 'local' });
});

// Pending charges in or out of every balance: one setting, with a switch here and in "How it adds up"
var pendingSwitches = [$('#pref-after-pending'), $('#adds-pending')];
pendingSwitches.forEach(function(sw) {
  sw.checked = !showAvailable;
  sw.addEventListener('change', function() {
    showAvailable = !sw.checked;
    localStorage.setItem('alenjo_show_available', showAvailable ? 'true' : 'false');
    pendingSwitches.forEach(function(o) { o.checked = sw.checked; });
    if (cachedAccounts) { renderAccounts(cachedAccounts); renderHomeInsights(); }
  });
});

// ============================================
// APPEARANCE (light / dark / adaptive)
// Adaptive: dark from sunset until 6am. Helpers live in index.html (AlenjoTime).
// ============================================
var AT = window.AlenjoTime;
function getThemePref() { return AT.pref(); }
function fmtClock(d) { return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }); }
function applyTheme() {
  var pref = getThemePref(), dark = AT.isDark(pref);
  if (document.documentElement.getAttribute('data-theme') !== (dark ? 'dark' : 'light')) document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', dark ? '#1C1B17' : '#E6E2D8');
  document.querySelectorAll('[data-theme-choice]').forEach(function(b) {
    b.setAttribute('aria-pressed', b.dataset.themeChoice === pref ? 'true' : 'false');
  });
  var note = $('#theme-note');
  if (note) {
    if (pref !== 'adaptive') { note.hidden = true; }
    else {
      var p = AT.place(), set = AT.sunset(new Date(), p.lat, p.lon);
      var noteHtml = 'Dark from sunset (' + esc(fmtClock(set)) + ' today) until 6:00 AM.' +
        (p.guessed ? ' <button type="button" class="theme-loc" id="theme-loc">Use my location for exact sunset</button>' : '');
      if (note._html !== noteHtml) { note.innerHTML = noteHtml; note._html = noteHtml; }
      if (note.hidden) note.hidden = false;
    }
  }
}
// One rough location (about 10 km), only if you ask for exact sunset. Never sent anywhere.
document.addEventListener('click', function(e) {
  if (!e.target.closest('#theme-loc') || !navigator.geolocation) return;
  navigator.geolocation.getCurrentPosition(function(pos) {
    try { localStorage.setItem('alenjo_place', JSON.stringify({ lat: Math.round(pos.coords.latitude * 10) / 10, lon: Math.round(pos.coords.longitude * 10) / 10 })); } catch (err) {}
    applyTheme();
  }, function() {}, { maximumAge: 86400000, timeout: 15000 });
});
document.querySelectorAll('[data-theme-choice]').forEach(function(b) {
  b.addEventListener('click', function() {
    try { localStorage.setItem('alenjo_theme', b.dataset.themeChoice); } catch (e) {}
    applyTheme();
  });
});
applyTheme();

// ============================================
// NOTIFICATIONS (Web Push)
// New purchases and deposits, sent by the server when Plaid finds them.
// Works from the Home Screen app on iPhone (iOS 16.4+) and in desktop browsers.
// ============================================
var PUSH_PUBLIC_KEY = 'BLmR6kVCiyDOlbY0NjFOO5iXtSGNnZbtZkPTVQv3NZbYKscwfxtHSSnTFPvUw5HqHZj9H7mmaKuiuAYivbHqDv0';
var pushSupported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
var isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
var isStandalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
var swReady = pushSupported ? navigator.serviceWorker.register('/sw.js').then(function() { return navigator.serviceWorker.ready; }).catch(function(e) { console.error('SW register failed', e); return null; }) : Promise.resolve(null);

// Tapping a notification: open the tab it points to
function tabFromUrl(u) { try { return new URL(u, location.origin).searchParams.get('tab'); } catch (e) { return null; } }
(function() {
  var t = tabFromUrl(location.href);
  if (t === 'transactions' || t === 'snapshot') { try { localStorage.setItem('alenjo_active_tab', t); } catch (e) {} }
  if (t) history.replaceState(null, '', location.pathname);
})();
if (pushSupported) navigator.serviceWorker.addEventListener('message', function(e) {
  if (!e.data || e.data.type !== 'alenjo-open') return;
  var t = tabFromUrl(e.data.url);
  if (!t) return;
  if (t === 'transactions' || t === 'snapshot') { try { localStorage.setItem('alenjo_active_tab', t); } catch (x) {} }
  if (currentUser && !appLocked && $('#screen-app').classList.contains('active')) {
    if (t === 'transactions') { switchTab('transactions'); loadTransactions(); } else switchTab(t);
    if (t === 'snapshot') loadItemHealth();   // a bank notification: show what it's about
  }
});

function b64uToBytes(s) {
  var b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  return Uint8Array.from(b, function(c) { return c.charCodeAt(0); });
}
function deviceLabel() {
  var ua = navigator.userAgent;
  var d = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : 'Browser';
  var b = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) && !/Edg\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : 'Safari';
  return (d === 'iPhone' || d === 'iPad') && isStandalone ? d : d + ' · ' + b;
}
async function currentSubscription() {
  var reg = await swReady;
  return reg ? reg.pushManager.getSubscription() : null;
}
// A subscription made with an older server key can't receive pushes anymore
function subUsesCurrentKey(sub) {
  var k = sub && sub.options && sub.options.applicationServerKey;
  if (!k) return true;
  var a = new Uint8Array(k), b = b64uToBytes(PUSH_PUBLIC_KEY);
  if (a.length !== b.length) return false;
  for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
async function dropStaleSubscription(sub) {
  try { await sb.from('push_devices').delete().eq('endpoint', sub.endpoint); } catch (e) {}
  try { await sub.unsubscribe(); } catch (e) {}
}
async function subscribeAndRegister(reg) {
  var sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uToBytes(PUSH_PUBLIC_KEY) });
  var j = sub.toJSON();
  var r = await sb.rpc('register_push_device', { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth, p_label: deviceLabel() });
  if (r.error) throw r.error;
  return j;
}
// Remembers that you turned notifications on here, so a subscription the phone drops can be restored
function pushOnKey() { return 'alenjo_push_on_' + (currentUser ? currentUser.id : ''); }
function rememberPush(on) { try { if (on) localStorage.setItem(pushOnKey(), '1'); else localStorage.removeItem(pushOnKey()); } catch (e) {} }
// On open: move this device to a new server key, or bring back a subscription the phone dropped.
// If the browser wants a tap first, Settings shows "Turn on for this device" again.
async function refreshStalePush() {
  try {
    if (!currentUser || !pushSupported || Notification.permission !== 'granted') return;
    var reg = await swReady;
    if (!reg) return;
    var sub = await reg.pushManager.getSubscription();
    if (sub && subUsesCurrentKey(sub)) {
      var r = await sb.from('push_devices').select('id').eq('endpoint', sub.endpoint).maybeSingle();
      if (!r.error && r.data) rememberPush(true);
      return;
    }
    if (!sub && localStorage.getItem(pushOnKey()) !== '1') return;   // never turned on here, or you removed it
    if (sub) await dropStaleSubscription(sub);
    await subscribeAndRegister(reg);
    rememberPush(true);
  } catch (e) { console.warn('Push refresh needs a tap in Settings', e); }
}

var notifSettings = null;
var NOTIF_CACHE = 'alenjo_notif_settings';
function cachedNotifSettings() {
  if (notifSettings) return notifSettings;
  try { return JSON.parse(localStorage.getItem(NOTIF_CACHE) || 'null'); } catch (e) { return null; }
}
// Minimum amount hugs what's typed so the "$" sits right next to it ("Any" when empty)
function fitNotifMin() {
  var el = $('#notif-min');
  if (el) el.style.width = Math.max(1, (el.value || el.placeholder || '').length) + 0.2 + 'ch';
}
// Set the switches without their slide animation, so opening Settings never shows them flip
function paintNotifSettings(s) {
  var opts = $('#notif-options');
  opts.classList.add('no-anim');
  $('#notif-purchases').checked = !!s.purchases;
  $('#notif-deposits').checked = !!s.deposits;
  $('#notif-card-payments').checked = s.card_payments !== false;
  $('#notif-transfers').checked = s.transfers !== false;
  $('#notif-bills').checked = s.bills !== false;
  $('#notif-banks').checked = s.banks !== false;
  $('#notif-quiet').checked = !!s.quiet;
  if (document.activeElement !== $('#notif-min')) $('#notif-min').value = Number(s.min_amount) ? String(+s.min_amount) : '';
  fitNotifMin();
  void opts.offsetWidth;
  requestAnimationFrame(function() { requestAnimationFrame(function() { opts.classList.remove('no-anim'); }); });
}
// Settings paints the notifications card from the last known state right away,
// then checks the server (all at once) and only touches what actually changed.
var notifRenderSeq = 0, notifDevicesHtml = null;
function notifViewKey() { return 'alenjo_notif_view_' + (currentUser ? currentUser.id : ''); }
function applyNotifView(v) {
  var status = $('#notif-status'), enable = $('#notif-enable'), opts = $('#notif-options'), list = $('#notif-devices');
  if (status.textContent !== v.status) status.textContent = v.status;
  if (enable.hidden !== v.enableHidden) enable.hidden = v.enableHidden;
  if (opts.hidden !== v.optsHidden) opts.hidden = v.optsHidden;
  if (notifDevicesHtml !== v.devicesHtml) { list.innerHTML = v.devicesHtml; notifDevicesHtml = v.devicesHtml; }
}
async function renderNotifications() {
  if (!currentUser) return;
  var status = $('#notif-status'), enable = $('#notif-enable'), opts = $('#notif-options');
  if (!status) return;
  if (!pushSupported) {
    enable.hidden = true; opts.hidden = true;
    status.textContent = isIOS && !isStandalone
      ? 'To turn these on, add Alenjo to your Home Screen (Share → Add to Home Screen) and open it from there.'
      : 'This browser can’t show notifications.';
    return;
  }
  var seq = ++notifRenderSeq;
  var cached = cachedNotifSettings();
  if (cached) paintNotifSettings(cached);
  try { var savedView = JSON.parse(localStorage.getItem(notifViewKey()) || 'null'); if (savedView) applyNotifView(savedView); } catch (e) {}

  var results = await Promise.all([
    currentSubscription().catch(function() { return null; }),
    sb.from('push_devices').select('id, endpoint, label, created_at, last_success_at').order('created_at'),
    sb.from('notification_settings').select('*').maybeSingle(),
  ]);
  if (seq !== notifRenderSeq) return;            // a newer refresh is already running
  var sub = results[0], res = results[1], st = results[2];
  if (res.error || st.error) return;             // offline or hiccup: keep what's on screen
  var devices = res.data || [];
  if (sub && !subUsesCurrentKey(sub)) sub = null;
  var here = !!(sub && devices.some(function(d) { return d.endpoint === sub.endpoint; }));
  var view = { optsHidden: devices.length === 0 };
  if (Notification.permission === 'denied') {
    view.status = isIOS ? 'Notifications are blocked for Alenjo. Turn them on in iPhone Settings → Notifications → Alenjo, then come back here.' : 'Notifications are blocked for this site in your browser settings.';
    view.enableHidden = true;
  } else {
    view.status = here ? 'On for this ' + (deviceLabel().split(' ·')[0].replace('Browser', 'device')) + '. Works even when Alenjo is closed.' : 'Get a heads-up when something new shows up in Activity.';
    view.enableHidden = here;
  }
  view.devicesHtml = devices.map(function(d) {
    var mine = sub && d.endpoint === sub.endpoint;
    var when = new Date(d.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    return '<div class="notif-device">' + setIcon(DEVICE_ICON) + '<span class="set-row-text"><span>' + esc(d.label || 'Device') + '</span><span class="set-hint">' + (mine ? 'This device' : 'Added ' + esc(when)) + '</span></span>' +
      '<span class="notif-device-actions">' + (mine ? '<button type="button" class="notif-test" data-test-device="1">Test</button>' : '') +
      '<button type="button" class="notif-remove" data-remove-device="' + esc(d.id) + '"' + (mine ? ' data-mine="1"' : '') + '>Remove</button></span></div>';
  }).join('');
  notifSettingsLoaded = true;
  notifSettings = st.data || { purchases: true, deposits: true, card_payments: true, transfers: true, bills: true, banks: true, min_amount: 0, quiet: true };
  try {
    localStorage.setItem(NOTIF_CACHE, JSON.stringify(notifSettings));
    localStorage.setItem(notifViewKey(), JSON.stringify(view));
  } catch (e) {}
  paintNotifSettings(notifSettings);
  applyNotifView(view);
}

async function saveNotifSettings(patch) {
  if (!currentUser) return;
  notifSettings = Object.assign({}, notifSettings || {}, patch);
  try { localStorage.setItem(NOTIF_CACHE, JSON.stringify(notifSettings)); } catch (e) {}
  var tz = 'America/New_York';
  try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || tz; } catch (e) {}
  var row = Object.assign({ user_id: currentUser.id, tz: tz, updated_at: new Date().toISOString() }, patch);
  var r = await sb.from('notification_settings').upsert(row, { onConflict: 'user_id' });
  if (r.error) { showToast('Couldn’t save that. Try again.'); renderNotifications(); }
}

async function sendTestPush(endpoint) {
  var session = (await sb.auth.getSession()).data.session;
  var r = await fetch(SUPABASE_URL + '/functions/v1/push', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + session.access_token, 'apikey': SUPABASE_ANON_KEY },
    body: JSON.stringify({ action: 'test', endpoint: endpoint })
  });
  return r.json().catch(function() { return {}; });
}

(function wireNotifications() {
  var enable = $('#notif-enable');
  if (!enable) return;
  enable.addEventListener('click', async function() {
    var btn = this;
    // iOS only shows the permission prompt straight from a tap, so ask first
    var perm = await Notification.requestPermission();
    if (perm !== 'granted') { renderNotifications(); return; }
    btn.disabled = true; btn.textContent = 'Turning on…';
    try {
      var reg = await swReady;
      if (!reg) throw new Error('no service worker');
      var existing = await reg.pushManager.getSubscription();
      // This button only shows when the server doesn't have this device, often because the push
      // service said its old subscription is dead. Always start with a fresh one.
      if (existing) await dropStaleSubscription(existing);
      var j = await subscribeAndRegister(reg);
      rememberPush(true);
      await saveNotifSettings({});
      sendTestPush(j.endpoint);
      showToast('Notifications are on');
    } catch (e) {
      console.error('Enable notifications failed', e);
      showToast('Couldn’t turn on notifications. Try again.');
    } finally {
      btn.disabled = false; btn.textContent = 'Turn on for this device';
      renderNotifications();
    }
  });
  $('#notif-purchases').addEventListener('change', function() { saveNotifSettings({ purchases: this.checked }); });
  $('#notif-deposits').addEventListener('change', function() { saveNotifSettings({ deposits: this.checked }); });
  $('#notif-card-payments').addEventListener('change', function() { saveNotifSettings({ card_payments: this.checked }); });
  $('#notif-transfers').addEventListener('change', function() { saveNotifSettings({ transfers: this.checked }); });
  $('#notif-bills').addEventListener('change', function() { saveNotifSettings({ bills: this.checked }); });
  $('#notif-banks').addEventListener('change', function() { saveNotifSettings({ banks: this.checked }); });
  $('#notif-quiet').addEventListener('change', function() { saveNotifSettings({ quiet: this.checked }); });
  $('#notif-min').addEventListener('change', function() {
    var v = parseFloat(String(this.value).replace(/[^0-9.]/g, ''));
    if (!isFinite(v) || v < 0) v = 0;
    v = Math.round(v * 100) / 100;
    this.value = v ? String(v) : '';
    fitNotifMin();
    saveNotifSettings({ min_amount: v });
  });
  $('#notif-min').addEventListener('input', fitNotifMin);
  async function testThisDevice(btn) {
    btn.disabled = true;
    var sub = await currentSubscription();
    var r = await sendTestPush(sub ? sub.endpoint : undefined);
    btn.disabled = false;
    showToast(r.sent ? 'Sent. Check your notifications.' : 'Couldn’t send. Try removing this device and turning it on again.');
  }
  $('#notif-devices').addEventListener('click', async function(e) {
    var t = e.target.closest('[data-test-device]');
    if (t) { testThisDevice(t); return; }
    var b = e.target.closest('[data-remove-device]');
    if (!b) return;
    b.disabled = true;
    await sb.from('push_devices').delete().eq('id', b.dataset.removeDevice);
    if (b.dataset.mine) { rememberPush(false); try { var s = await currentSubscription(); if (s) await s.unsubscribe(); } catch (x) {} }
    renderNotifications();
  });
})();

// Personal greeting on the sign-in screen
function renderLoginGreeting() {
  if (resettingPassword) return;   // keep "Choose a new password"
  var name = '';
  try { name = localStorage.getItem('alenjo_last_name') || ''; } catch (e) {}
  var g = document.getElementById('login-greeting');
  if (g) g.textContent = name ? AT.greeting() + ', ' + name.split(' ')[0] : 'Welcome back';
  var sub = document.getElementById('login-subtitle');
  var since = '';
  try { since = localStorage.getItem('alenjo_since') || ''; } catch (e) {}
  if (sub && name && since) sub.textContent = 'Using Alenjo since ' + since;
}
renderLoginGreeting();
// The app can sit open in the background for hours: refresh the greeting and the
// Adaptive theme whenever it comes back, and once a minute while it's open.
function refreshTimeOfDay() { applyTheme(); renderLoginGreeting(); }
document.addEventListener('visibilitychange', function() { if (!document.hidden) refreshTimeOfDay(); });
window.addEventListener('pageshow', refreshTimeOfDay);
setInterval(function() { if (!document.hidden) applyTheme(); }, 60000);

// ============================================
// PLAID LINK
// ============================================
// Plaid's duplicate check compares the accounts you picked (name and last 4) with ones you already have
function dupeAccounts(metadata) {
  return ((metadata && metadata.accounts) || []).map(function(x) { return { name: x.name || null, mask: x.mask || null }; });
}
// After you finish Plaid's sign-in for a new bank (also used when returning from a bank's own site)
async function finishNewConnection(headers, publicToken, metadata) {
  showLoading(true);

  // Check for duplicate institution before exchanging token (per Plaid docs)
  var dupeCheck = await fetch(SUPABASE_URL + '/functions/v1/plaid-link', {
    method: 'POST',
    headers: headers,
    body: JSON.stringify({
      action: 'check_duplicate',
      institution: metadata.institution,
      accounts: dupeAccounts(metadata)
    })
  });
  var dupeData = await dupeCheck.json();
  if (dupeData.duplicate) {
    showError(dupeData.message || 'This institution is already connected.');
    showLoading(false);
    return;
  }

  var exchangeRes = await fetch(SUPABASE_URL + '/functions/v1/plaid-link', {
    method: 'POST',
    headers: headers,
    body: JSON.stringify({
      action: 'exchange_token',
      public_token: publicToken,
      institution: metadata.institution,
      accounts: dupeAccounts(metadata)
    })
  });
  var exchangeData = await exchangeRes.json();
  if (exchangeData.error === 'duplicate' || exchangeData.error === 'limit') {
    showError(exchangeData.message || 'This institution is already connected.');
    showLoading(false);
    return;
  }
  if (!exchangeRes.ok) {
    showError('Couldn’t finish connecting. Try again.');
    showLoading(false);
    return;
  }
  await loadAccounts();
  showLoading(false);
}

// Plaid docs: reopen Link with the same Link token (kept on the server for you) and the
// full address Plaid sent you back to, then finish whatever you were doing.
async function resumePlaidOAuth() {
  var received = null;
  try { received = sessionStorage.getItem('alenjo_oauth_return'); sessionStorage.removeItem('alenjo_oauth_return'); } catch (e) {}
  if (!received || typeof Plaid === 'undefined') return;
  try {
    var session = (await sb.auth.getSession()).data.session;
    var headers = { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + session.access_token, 'apikey': SUPABASE_ANON_KEY };
    var res = await fetch(SUPABASE_URL + '/functions/v1/plaid-link', { method: 'POST', headers: headers, body: JSON.stringify({ action: 'resume_link' }) });
    var data = await res.json();
    if (!res.ok || !data.link_token) { showError('Your bank sign-in timed out. Try connecting again.'); return; }
    var handler = plaidCreate({
      token: data.link_token,
      receivedRedirectUri: received,
      onSuccess: function(publicToken, metadata) {
        if (data.kind === 'reconnect' || data.kind === 'consent') return finishReconnect(data.item_id, headers);
        if (data.kind === 'add_accounts') return finishAddAccounts(data.item_id, headers);
        return finishNewConnection(headers, publicToken, metadata);
      },
      onExit: function(err) { showLoading(false); if (err) showError('Connection didn’t finish: ' + (err.display_message || err.error_message || 'try again.')); }
    });
    handler.open();
  } catch (e) {
    showError('Couldn’t finish connecting your bank. Try again.');
  }
}

async function openPlaidLink(products) {
  showLoading(true);
  products = products || ['transactions'];

  try {
    var sessionResult = await sb.auth.getSession();
    var session = sessionResult.data.session;
    var headers = {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer ' + session.access_token,
      'apikey': SUPABASE_ANON_KEY
    };
    var res = await fetch(SUPABASE_URL + '/functions/v1/plaid-link', {
      method: 'POST',
      headers: headers,
      body: JSON.stringify({ action: 'create_link_token', products: products })
    });

    var data = await res.json();

    if (!res.ok || !data.link_token) {
      showError('Could not connect to your bank. ' + (data.detail || data.error || 'Check your connection and try again.'));
      showLoading(false);
      return;
    }

    showLoading(false);

    var handler = plaidCreate({
      token: data.link_token,
      onSuccess: function(publicToken, metadata) { return finishNewConnection(headers, publicToken, metadata); },
      onExit: function(err, meta) {
        showLoading(false);
        if (err) console.error('Plaid Link exit', err.error_type, err.error_code, meta && meta.link_session_id);
        if (err) {
          showError('Connection failed: ' + (err.display_message || err.error_message || 'Check your connection and try again.'));
        }
      }
    });

    handler.open();
  } catch (err) {
    showError('Could not reach your bank. ' + err.message);
    showLoading(false);
  }
}

btnConnectPlaid.addEventListener('click', function() { openPlaidLink(['transactions']); });
btnAddAccount.addEventListener('click', function() { openPlaidLink(['transactions']); });
// ============================================
// LOAD ACCOUNTS
// ============================================
var loadingAccounts = false;
// Account settings you just saved (exclude, hide, rate, name, card design) win over a list of
// accounts that was already on its way from the server before the save landed. Kept 30 seconds,
// or until the server agrees.
var acctLocalEdits = {};
function rememberAcctEdit(id, changes) {
  var e = acctLocalEdits[id] || (acctLocalEdits[id] = { fields: {} });
  Object.assign(e.fields, changes);
  e.at = Date.now();
}
function forgetAcctEdit(id, keys) {
  var e = acctLocalEdits[id];
  if (!e) return;
  keys.forEach(function(k) { delete e.fields[k]; });
  if (!Object.keys(e.fields).length) delete acctLocalEdits[id];
}
function applyAcctEdits(list) {
  var now = Date.now();
  list.forEach(function(a) {
    var e = acctLocalEdits[a.id];
    if (!e) return;
    if (now - e.at > 30000) { delete acctLocalEdits[a.id]; return; }
    var same = Object.keys(e.fields).every(function(k) { return (a[k] == null ? null : a[k]) === (e.fields[k] == null ? null : e.fields[k]); });
    if (same) delete acctLocalEdits[a.id];
    else Object.assign(a, e.fields);
  });
  return list;
}

async function loadAccounts() {
  if (loadingAccounts) return;
  loadingAccounts = true;
  var result;
  try { result = await sb.rpc('get_user_accounts'); }
  finally { loadingAccounts = false; }   // a failed load must not block every later one

  if (result.error) {
    console.error('Error loading accounts:', result.error);
    return;
  }

  cachedAccounts = applyAcctEdits(result.data || []);
  var hidChanged = applyCountFrom();
  renderAccounts(cachedAccounts);
  if (hidChanged && txData && txData.length) renderTransactionMonth();
  resolveLogos();
  askCountHistory();
  loadItemHealth();
}

// ============================================
// BANK CONNECTION HEALTH (needs sign-in again, access expiring)
// ============================================
var itemHealth = {};   // plaid_item_id -> { error_code, consent_expires_at, notice_code, plaid_last_checked_at }
async function loadItemHealth() {
  var r = await sb.from('plaid_items').select('id, error_code, consent_expires_at, notice_code, plaid_last_checked_at, tx_last_synced_at').eq('status', 'active');
  itemHealth = {};
  if (r.data) r.data.forEach(function(i) { itemHealth[i.id] = i; });
  renderBankAlerts();
  if (typeof renderAccountsSettings === 'function' && cachedAccounts) renderAccountsSettings();
}
function institutionForItem(itemId) {
  var a = (cachedAccounts || []).find(function(x) { return x.plaid_item_id === itemId; });
  return (a && a.institution) || 'A bank';
}
// What (if anything) a connection needs from you
function itemAttention(itemId) {
  var h = itemHealth[itemId];
  if (!h) return null;
  if (h.error_code) {
    var why = h.error_code === 'ITEM_LOGIN_REQUIRED' || h.error_code === 'INVALID_CREDENTIALS' ? 'needs you to sign in again'
      : h.error_code === 'PENDING_EXPIRATION' || h.error_code === 'ACCESS_NOT_GRANTED' || h.error_code === 'CONSENT_EXPIRED' ? 'needs your permission again'
      : h.error_code === 'INSTITUTION_DOWN' || h.error_code === 'INSTITUTION_NOT_RESPONDING' ? 'isn’t responding right now'
      : 'stopped syncing';
    return { level: 'error', text: why, canReconnect: !/^INSTITUTION_/.test(h.error_code) };
  }
  // Alerts Plaid sent about this bank
  if (h.notice_code === 'USER_PERMISSION_REVOKED' || h.notice_code === 'USER_ACCOUNT_REVOKED') return { level: 'error', text: 'lost permission to share your data', canReconnect: true };
  if (h.notice_code === 'PENDING_DISCONNECT' || h.notice_code === 'PENDING_EXPIRATION') return { level: 'warn', text: 'will disconnect within 7 days unless you reconnect', canReconnect: true };
  if (h.notice_code === 'NEW_ACCOUNTS_AVAILABLE') return { level: 'warn', text: 'has new accounts you can add', canAdd: true };
  if (h.consent_expires_at) {
    var days = Math.ceil((new Date(h.consent_expires_at) - new Date()) / 86400000);
    if (days <= 14) return { level: 'warn', text: days <= 0 ? 'access expired' : 'access expires in ' + days + ' day' + (days === 1 ? '' : 's'), canReconnect: true };
  }
  // No error, but Plaid hasn't got through to the bank in two days (it normally checks at least
  // daily). The server refreshes this time every hour once it's 48 hours old; the extra 2 hours
  // keep an old saved time from showing this by mistake.
  if (h.plaid_last_checked_at && new Date() - new Date(h.plaid_last_checked_at) > 50 * 3600000) {
    var last = new Date(h.plaid_last_checked_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    return { level: 'warn', text: 'hasn’t updated since ' + last + '. This usually clears up on its own' };
  }
  return null;
}
function clearItemNotice(itemId, headers) {
  if (!itemHealth[itemId] || !itemHealth[itemId].notice_code) return;
  itemHealth[itemId].notice_code = null;
  fetch(SUPABASE_URL + '/functions/v1/plaid-link', { method: 'POST', headers: headers, body: JSON.stringify({ action: 'clear_notice', item_id: itemId }) }).catch(function() {});
}
function renderBankAlerts() {
  var box = $('#bank-alerts');
  if (!box) return;
  var html = '';
  Object.keys(itemHealth).forEach(function(id) {
    var att = itemAttention(id);
    if (!att) return;
    html += '<div class="bank-alert ' + att.level + '" role="status"><span class="bank-alert-dot" aria-hidden="true"></span>' +
      '<span class="bank-alert-text"><b>' + esc(institutionForItem(id)) + '</b> ' + esc(att.text) + (att.level === 'error' ? '. Balances and transactions from it aren’t updating.' : '.') + '</span>' +
      (att.canReconnect ? '<button type="button" class="bank-alert-btn" data-reconnect="' + esc(id) + '">Reconnect</button>' : '') +
      (att.canAdd ? '<button type="button" class="bank-alert-btn btn-add-card-inst" data-item="' + esc(id) + '">Add</button>' : '') + '</div>';
  });
  (cachedAccounts || []).forEach(function(a) {
    var since = stoppedSince(a);
    if (!since) return;
    var bank = a.institution || 'this bank', others = bankSiblings(a).length;
    html += '<div class="bank-alert warn" role="status"><span class="bank-alert-dot" aria-hidden="true"></span>' +
      '<span class="bank-alert-text"><b>' + esc(accountLabel(a)) + '</b> hasn’t updated since ' + stoppedDay(since) +
      (others ? ', but your other ' + esc(bank) + ' account' + (others === 1 ? ' has' : 's have') : '') +
      '. Was the ' + (a.type === 'credit' ? 'card' : 'account') + ' replaced?</span>' +
      '<button type="button" class="bank-alert-btn" data-fix-account="' + esc(a.id) + '" aria-label="Fix ' + esc(accountLabel(a)) + '">Fix</button></div>';
    // Its card on Home may have been drawn before this was known
    var note = document.querySelector('.acct-card[data-id="' + a.id + '"] .acct-card-synced');
    if (note) note.outerHTML = syncedNote(a);
  });
  box.innerHTML = html;
  box.hidden = !html;
}
// ---- One account stopped updating while its bank keeps going. Plaid doesn't say when a bank
// replaces or closes a card, it just leaves that account out from then on. Every sync saves the
// balance (and the time) of each account Plaid does send, used or not, so an account a week behind
// is one Plaid no longer sends. Same rule as stopped_accounts() in the database (notifications).
var STOPPED_MS = 7 * 86400000;
function bankSiblings(a) {
  return (cachedAccounts || []).filter(function(b) { return b.id !== a.id && b.plaid_item_id === a.plaid_item_id && !b.is_manual && !b.closed_at; });
}
// The time it last updated, or null when all is well
function stoppedSince(a) {
  var h = itemHealth[a.plaid_item_id], last = a.balance_last_updated_at;
  if (!h || h.error_code || !last || a.is_manual || a.is_hidden || a.closed_at) return null;
  var sibs = bankSiblings(a), ref = 0;
  // A bank's only account is compared with the bank's last sync instead
  if (sibs.length) sibs.forEach(function(b) { ref = Math.max(ref, b.balance_last_updated_at ? +new Date(b.balance_last_updated_at) : 0); });
  else ref = h.tx_last_synced_at ? +new Date(h.tx_last_synced_at) : 0;
  return ref - new Date(last) >= STOPPED_MS ? last : null;
}
function stoppedDay(ts) { return new Date(ts).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); }

// The old card waiting to be hidden once its replacement arrives. Kept on the phone because some
// banks' sign-in leaves the app and comes back.
function setReplacing(id) {
  try { if (id) localStorage.setItem('alenjo_replacing', JSON.stringify({ id: id, at: Date.now() })); else localStorage.removeItem('alenjo_replacing'); } catch (e) {}
}
function takeReplacing(itemId) {
  var r = null;
  try { r = JSON.parse(localStorage.getItem('alenjo_replacing') || 'null'); } catch (e) {}
  setReplacing(null);
  if (!r || Date.now() - r.at > 3600000) return null;
  return (cachedAccounts || []).find(function(a) { return a.id === r.id && a.plaid_item_id === itemId; }) || null;
}
// Off Home and out of totals; its transactions stay in Activity
async function hideStoppedAccount(a) {
  var r = await sb.from('accounts').update({ is_hidden: true }).eq('id', a.id);
  if (r.error) { showToast('Couldn’t hide ' + accountLabel(a) + '. Try again.'); return false; }
  var now = cachedAccounts.find(function(x) { return x.id === a.id; }) || a;
  now.is_hidden = true;
  rememberAcctEdit(a.id, { is_hidden: true });
  renderAccounts(cachedAccounts);
  renderBankAlerts();
  return true;
}
(function wireStopped() {
  var sheet = $('#stopped-sheet'), addBtn = $('#stopped-add'), hideBtn = $('#stopped-hide'), acct = null;
  function close() { sheet.classList.remove('visible'); sheet.setAttribute('aria-hidden', 'true'); acct = null; hideBtn.disabled = false; }
  document.addEventListener('click', function(e) {
    var b = e.target.closest('[data-fix-account]');
    if (!b) return;
    acct = (cachedAccounts || []).find(function(a) { return a.id === b.dataset.fixAccount; });
    var since = acct && stoppedSince(acct);
    if (!since) { acct = null; return; }
    var bank = acct.institution || 'Your bank', word = acct.type === 'credit' ? 'card' : 'account';
    $('#stopped-title').textContent = 'Was this ' + word + ' replaced?';
    $('#stopped-lead').textContent = bank + ' stopped sending ' + accountLabel(acct) + (acct.mask ? ' ' + shownMask(acct.mask) : '') + ' on ' + stoppedDay(since) + '. ' +
      (word === 'card' ? 'New purchases on it may be missing.' : 'New activity on it may be missing.');
    $('#stopped-add-title').textContent = 'Yes, add the new ' + word;
    $('#stopped-add-sub').textContent = 'Opens ' + bank + ' so you can pick the new ' + word + '. The old one leaves Home, and its transactions stay in Activity.';
    $('#stopped-hide-sub').textContent = 'Hides the ' + word + ' from Home. Its transactions stay in Activity.';
    sheet.classList.add('visible'); sheet.setAttribute('aria-hidden', 'false');
  });
  $('#stopped-cancel').addEventListener('click', close);
  addBtn.addEventListener('click', function() {
    if (!acct) return;
    var a = acct;
    close();
    openAddAccounts(a.plaid_item_id, null, a.id);
  });
  hideBtn.addEventListener('click', async function() {
    if (!acct) return;
    var a = acct;
    hideBtn.disabled = true;
    if (await hideStoppedAccount(a)) { close(); showToast('Hidden from Home'); }
    else hideBtn.disabled = false;
  });
})();
async function finishReconnect(itemId, headers) {
  showToast('Reconnected. Catching up…');
  if (itemHealth[itemId]) { itemHealth[itemId].error_code = null; itemHealth[itemId].consent_expires_at = null; itemHealth[itemId].notice_code = null;
    itemHealth[itemId].tx_last_synced_at = null; }   // balances are still from before; the sync below brings them up to date
  clearItemNotice(itemId, headers);
  renderBankAlerts();
  localStorage.setItem('alenjo_last_tx_sync', String(Date.now()));
  await backgroundSync();
  await loadItemHealth();
  if ($('#tx-month-filter') && typeof loadTransactions === 'function') { try { await loadTransactions(); } catch (e) {} }
}
// ---- Two-step sign-in (authenticator app codes, enforced by the server once on) ----
var mfaFactor = null, mfaPending = null;
async function refreshMfaStatus() {
  var btn = $('#btn-mfa-toggle'), st = $('#mfa-status');
  if (!btn) return;
  try {
    var f = await sb.auth.mfa.listFactors();
    mfaFactor = (f.data && f.data.totp && f.data.totp.find(function(x) { return x.status === 'verified'; })) || null;
  } catch (e) { mfaFactor = null; }
  st.textContent = mfaFactor ? 'On · a code after your password' : 'Off · a code after your password';
  btn.textContent = mfaFactor ? 'Turn off' : 'Turn on';
  $('#mfa-backup').hidden = !mfaFactor;
  if (mfaFactor) clearMfaReset();
  $('#mfa-reset-warn').hidden = !!mfaFactor || !mfaResetPending();
  if (mfaFactor) {
    if (backupMakeNew) setBackupOpen(true);   // just set up: show the new codes
    loadBackupCodes(backupMakeNew); backupMakeNew = false;
  }
}
// Backup codes in Settings: always shown while two-step is on (kept encrypted on the server).
// The first time (or after using one to get in), a set of 10 is made for you.
var backupCodes = [], backupMakeNew = false;
// After a backup code or the email link turned two-step off: a red reminder in Settings until
// it's set up again (old authenticator entry and old backup codes no longer work)
function markMfaReset() { try { localStorage.setItem('alenjo_mfa_reset', '1'); } catch (e) {} }
function clearMfaReset() { try { localStorage.removeItem('alenjo_mfa_reset'); } catch (e) {} }
function mfaResetPending() { try { return localStorage.getItem('alenjo_mfa_reset') === '1'; } catch (e) { return false; } }
async function loadBackupCodes(makeNew) {
  var grid = $('#mfa-backup-grid'), err = $('#mfa-codes-error');
  if (!grid) return;
  err.hidden = true;
  if (!backupCodes.length) grid.innerHTML = '<p class="mfa-backup-loading">Loading your codes…</p>';
  try {
    var r = await callMfaRecovery({ action: makeNew ? 'generate' : 'list' });
    if (!makeNew && !(r.codes || []).length) r = await callMfaRecovery({ action: 'generate' });
    backupCodes = r.codes || [];
    renderBackupCodes();
  } catch (e) { grid.innerHTML = ''; err.textContent = e.message; err.hidden = false; }
}
function renderBackupCodes() {
  $('#mfa-backup-grid').innerHTML = backupCodes.map(function(c) {
    return '<span class="mfa-bcode' + (c.used ? ' used' : '') + '"' + (c.used ? ' title="Already used"' : '') + '>' + esc(c.code) + '</span>';
  }).join('');
}
// Backup codes start folded; tap the heading (chevron) to show or hide them
function setBackupOpen(open) {
  var t = $('#mfa-backup-toggle'), body = $('#mfa-backup-body');
  if (!t || !body) return;
  body.hidden = !open;
  t.setAttribute('aria-expanded', open ? 'true' : 'false');
}
(function wireBackupCodes() {
  var copy = $('#mfa-codes-copy');
  if (!copy) return;
  $('#mfa-backup-toggle').addEventListener('click', function() { setBackupOpen($('#mfa-backup-body').hidden); });
  function unusedCodes() { return backupCodes.filter(function(c) { return !c.used; }).map(function(c) { return c.code; }); }
  function copyText(btn, label, text) {
    var done = function() { btn.textContent = 'Copied'; setTimeout(function() { btn.textContent = label; }, 1800); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, function() { showToast('Couldn’t copy. Press and hold a code to copy it.'); });
  }
  // Copy with instructions: a short how-to, then "Code 1: …", "Code 2: …"
  copy.addEventListener('click', function() {
    var unused = unusedCodes();
    if (!unused.length) return;
    var saved = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    var text = [
      'Alenjo backup codes (saved ' + saved + ')',
      '',
      'How to use:',
      '1. Can’t get a code from your authenticator app? On the Alenjo code screen, tap “Use a backup code” and enter any one code below.',
      '2. That turns two-step sign-in off so you can get back in.',
      '3. Go to Settings → Sign-in and lock and set two-step up again. Delete the old Alenjo entry in your authenticator app and add the new one.',
      '4. You’ll get 10 new backup codes. Delete these and save the new ones.',
      '',
      'Keep these private. Anyone with one of these and your password can turn off two-step.',
      ''
    ].concat(unused.map(function(c, i) { return 'Code ' + (i + 1) + ': ' + c; })).join('\n');
    copyText(copy, 'Copy with instructions', text);
  });
  // Copy codes only: one per line
  var plain = $('#mfa-codes-copy-plain');
  plain.addEventListener('click', function() {
    var unused = unusedCodes();
    if (unused.length) copyText(plain, 'Copy codes only', unused.join('\n'));
  });
  var nw = $('#mfa-codes-new');
  nw.addEventListener('click', function() {
    confirmSheet({
      title: 'Get new backup codes?',
      text: 'Your old codes stop working right away. Save the new ones somewhere safe.',
      confirm: 'Get new codes',
      onConfirm: function() { loadBackupCodes(true).then(function() { showToast('New backup codes · save them'); }); }
    });
  });
})();
// Tap the key to copy it (paste it into any authenticator app)
(function() {
  var btn = $('#mfa-key-copy');
  if (!btn) return;
  btn.addEventListener('click', function() {
    var key = btn.dataset.key || '';
    if (!key) return;
    var done = function() {
      var lbl = btn.querySelector('.mfa-key-copy span');
      btn.classList.add('copied'); if (lbl) lbl.textContent = 'Copied';
      clearTimeout(btn._t); btn._t = setTimeout(function() { btn.classList.remove('copied'); if (lbl) lbl.textContent = 'Copy'; }, 1800);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(key).then(done, function() { selectKey(); });
    else selectKey();
    function selectKey() { var r = document.createRange(); r.selectNodeContents($('#mfa-secret')); var sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); showToast('Key selected · tap Copy'); }
  });
})();
function closeMfaEnroll() { $('#mfa-enroll').hidden = true; $('#mfa-enroll-code').value = ''; $('#mfa-enroll-error').hidden = true; }
$('#btn-mfa-toggle').addEventListener('click', async function() {
  var btn = this;
  if (mfaFactor) {
    var factorId = mfaFactor.id;
    confirmSheet({
      title: 'Turn off two-step sign-in?',
      text: 'Signing in will only need your password. Your backup codes stop working.',
      confirm: 'Turn off',
      onConfirm: async function() {
        var r = await sb.auth.mfa.unenroll({ factorId: factorId });
        if (r.error) showToast('Couldn’t turn it off. Try again.'); else { clearTrusted(); showToast('Two-step sign-in is off'); }
        refreshMfaStatus();
      }
    });
    return;
  }
  btn.disabled = true;
  try {
    // Clear any half-finished setup first
    var f = await sb.auth.mfa.listFactors();
    var all = (f.data && f.data.all) || [];
    for (var i = 0; i < all.length; i++) if (all[i].status !== 'verified') await sb.auth.mfa.unenroll({ factorId: all[i].id });
    var r = await sb.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Authenticator ' + Date.now(), issuer: 'Alenjo' });
    if (r.error) throw r.error;
    mfaPending = r.data;
    $('#mfa-qr').src = r.data.totp.qr_code;
    // Shown in groups of four so it's easy to read; Copy gives the plain key
    var secret = String(r.data.totp.secret || '');
    $('#mfa-secret').textContent = secret.replace(/(.{4})/g, '$1 ').trim();
    $('#mfa-key-copy').dataset.key = secret;
    $('#mfa-otpauth').href = r.data.totp.uri;
    $('#mfa-enroll').hidden = false;
  } catch (e) {
    showToast('Couldn’t start setup. Try again.');
  } finally { btn.disabled = false; }
});
$('#mfa-enroll-verify').addEventListener('click', async function() {
  var code = $('#mfa-enroll-code').value.replace(/\D/g, ''), err = $('#mfa-enroll-error');
  if (!mfaPending || code.length !== 6) { err.textContent = 'Enter the 6-digit code'; err.hidden = false; return; }
  var btn = this; btn.disabled = true;
  var v = await sb.auth.mfa.challengeAndVerify({ factorId: mfaPending.id, code: code });
  btn.disabled = false;
  if (v.error) { err.textContent = 'That code didn’t work. Try the newest one.'; err.hidden = false; return; }
  mfaPending = null;
  closeMfaEnroll();
  backupCodes = []; backupMakeNew = true;   // a fresh set of backup codes for the new setup
  showToast('Two-step sign-in is on · save your backup codes below');
  refreshMfaStatus();
});
$('#mfa-enroll-cancel').addEventListener('click', async function() {
  if (mfaPending) { try { await sb.auth.mfa.unenroll({ factorId: mfaPending.id }); } catch (e) {} mfaPending = null; }
  closeMfaEnroll();
});
document.addEventListener('click', function(e) { var b = e.target.closest('[data-open-page="security"]'); if (b) refreshMfaStatus(); });
// Billing page: your monthly Plaid total and what each bank costs. Mirrors sync-transactions:
// every bank pays for Transactions, plus Liabilities with a card or loan, plus Investments with
// an investment account. Fees are per bank (not per account) and stay while the bank is connected.
var PLAID_FEES = { base: 0.30, liab: 0.20, inv: 0.18 };
function plaidFeeTotal(list) { return list.reduce(function(s, b) { return s + b.cost; }, 0); }
function plaidFeeList() {
  var banks = {};
  (cachedAccounts || []).forEach(function(a) {
    if (!a.plaid_item_id) return;
    var b = banks[a.plaid_item_id] = banks[a.plaid_item_id] || { name: a.institution || 'Bank', logo: getLogoUrl(a), liab: false, inv: false };
    if (a.type === 'credit' || a.type === 'loan') b.liab = true;
    if (a.type === 'investment') b.inv = true;
  });
  return Object.keys(banks).map(function(k) {
    var b = banks[k];
    b.cost = PLAID_FEES.base + (b.liab ? PLAID_FEES.liab : 0) + (b.inv ? PLAID_FEES.inv : 0);
    var parts = ['Transactions'];
    if (b.liab) parts.push('cards or loans');
    if (b.inv) parts.push('investments');
    b.what = parts.join(', ');
    return b;
  }).sort(function(x, y) { return y.cost - x.cost || x.name.localeCompare(y.name); });
}
function renderBillingYours() {
  var box = $('#billing-yours'), list = plaidFeeList();
  if (!list.length) { box.hidden = true; return; }
  var money = function(n) { return '$' + n.toFixed(2); };
  box.innerHTML = '<div class="fee-hero"><b>' + money(plaidFeeTotal(list)) + '</b><span>a month for ' + list.length + (list.length === 1 ? ' bank' : ' banks') + '</span></div>' +
    '<div class="fee-list">' + list.map(function(b) {
      return '<div class="fee-row">' + (b.logo ? '<span class="fee-logo has-logo" style="background-image:url(' + esc(pic(b.logo)) + ')"></span>' : '<span class="fee-logo">' + esc(b.name.charAt(0).toUpperCase()) + '</span>') +
        '<span class="fee-text"><span>' + esc(b.name) + '</span><small>' + esc(b.what) + '</small></span><b>' + money(b.cost) + '</b></div>';
    }).join('') + '</div>';
  box.hidden = false;
}
document.addEventListener('click', function(e) { if (e.target.closest('[data-open-page="billing"]')) renderBillingYours(); });


// Plaid's own sign-in window for that bank. Same connection: history, splits, notes all stay.
async function reconnectItem(itemId, btn) {
  if (btn) { btn.disabled = true; btn.textContent = 'Opening…'; }
  try {
    var session = (await sb.auth.getSession()).data.session;
    var headers = { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + session.access_token, 'apikey': SUPABASE_ANON_KEY };
    var res = await fetch(SUPABASE_URL + '/functions/v1/plaid-link', { method: 'POST', headers: headers, body: JSON.stringify({ action: 'create_reconnect_token', item_id: itemId }) });
    var data = await res.json();
    if (!res.ok || !data.link_token) { showError('Couldn’t start reconnecting. Try again in a minute.'); return; }
    var handler = plaidCreate({
      token: data.link_token,
      onSuccess: function() { return finishReconnect(itemId, headers); },
      onExit: function(err) { if (err) showError('Reconnect didn’t finish: ' + (err.display_message || err.error_message || 'try again.')); }
    });
    handler.open();
  } catch (e) {
    showError('Couldn’t start reconnecting. ' + e.message);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Reconnect'; }
  }
}
document.addEventListener('click', function(e) {
  var b = e.target.closest('[data-reconnect]');
  if (b) { e.preventDefault(); reconnectItem(b.dataset.reconnect, b); }
});

// Dynamic sync cooldown based on connected Plaid items
// Plaid allows 30 req/min/item. Each sync = 3 calls/item.
// We stay conservative: 1 item = 5min, scale up slightly with more items.
var syncInFlight = null;   // the running sync's promise

function getSyncCooldown() {
  if (!cachedAccounts) return 5 * 60 * 1000;
  // Count distinct bank connections (institutions)
  var institutions = {};
  cachedAccounts.forEach(function(a) {
    if (a.institution) institutions[a.institution] = true;
  });
  var itemCount = Object.keys(institutions).length || 1;
  // 1-2 banks: 2 min, 3-5 banks: 3 min, 6+: 5 min
  // Plaid allows 30 req/min/item. Well under limit at these intervals.
  if (itemCount <= 2) return 2 * 60 * 1000;
  if (itemCount <= 5) return 3 * 60 * 1000;
  return 5 * 60 * 1000;
}

var firstSync = true;
function throttledSync() {
  if (syncInFlight) return;
  if (!firstSync) {
    var cooldown = getSyncCooldown();
    var lastSync = parseInt(localStorage.getItem('alenjo_last_tx_sync') || '0');
    if (Date.now() - lastSync < cooldown) return;
  }
  firstSync = false;
  startSync();
}

// One sync at a time: asking while one runs gets that one's result
function startSync() {
  if (syncInFlight) return syncInFlight;
  try { localStorage.setItem('alenjo_last_tx_sync', String(Date.now())); } catch (e) {}
  syncInFlight = backgroundSync().finally(function() { syncInFlight = null; });
  return syncInFlight;
}

// Returns { ok, missed }: whether Plaid was asked and the new numbers loaded, and the connections
// Plaid had an error for. null when there was nothing to ask about (signed out, no banks yet).
async function backgroundSync() {
  try {
    var sessionResult = await sb.auth.getSession();
    var session = sessionResult.data.session;
    if (!session) return null;

    var res = await fetch(SUPABASE_URL + '/functions/v1/sync-transactions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + session.access_token,
        'apikey': SUPABASE_ANON_KEY
      }
    });
    var reply = await res.json().catch(function() { return {}; });

    // Reload accounts with fresh balances (and fresh card/investment details)
    var result = await sb.rpc('get_user_accounts');
    if (!result.error) {
      cachedAccounts = result.data || [];
      cachedHoldings = null;
      cachedLiabilities = null;
      renderAccounts(cachedAccounts);
    }

    // Refresh txData so sign-up bonus progress reflects newly-synced transactions
    var hasBonus = cachedAccounts && cachedAccounts.some(function(a) { return a.type === 'credit' && a.bonus_target_amount; });
    if (hasBonus) {
      var dataStartStr = ymdLocal(await txWindowStart());
      var txResult = await fetchAllRows(function() { return sb.from('synced_transactions').select('*').gte('date', dataStartStr).order('date', { ascending: false }).order('id'); });
      if (!txResult.error && txResult.data) {
        txData = txResult.data; txHidden = {}; applyCountFrom();
        renderAccounts(cachedAccounts);
      }
    }

    loadItemHealth();
    if (reply.error === 'No connected accounts') return null;
    return { ok: res.ok && !!reply.success && !result.error, missed: reply.needs_attention || [] };
  } catch (e) {
    console.error('Background sync error:', e);
    return { ok: false, missed: [] };
  }
}


// ============================================
// LOGO.DEV
// ============================================
var LOGO_KEY = 'pk_H4uo3XF8R0iZtbgE3TDSgQ';
async function resolveLogos() {
  if (!cachedAccounts) return;
  var needsResolve = cachedAccounts.some(function(a) { return a.institution && !a.institution_logo_domain; });
  if (!needsResolve) return;

  try {
    var sessionResult = await sb.auth.getSession();
    var session = sessionResult.data.session;
    if (!session) return;

    var res = await fetch(SUPABASE_URL + '/functions/v1/resolve-logos', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + session.access_token,
        'apikey': SUPABASE_ANON_KEY
      }
    });
    var data = await res.json();
    if (data.resolved > 0) {
      var result = await sb.rpc('get_user_accounts');
      if (!result.error) {
        cachedAccounts = result.data || [];
        renderAccounts(cachedAccounts);
      }
    }
  } catch (e) {
    console.error('Logo resolve error:', e);
  }
}

// Store logo for a transaction: Plaid's logo first, then logo.dev by the store's
// website, then logo.dev by the store's name (your rename or Plaid's merchant name).
// Transfers and deposits with no store behind them keep the letter.
// A logo you picked lives on that one transaction (transaction_actions.logo_override), like its name
function txLogoPick(tx) { var a = tx && txActions[tx.id]; return (a && a.logo_override) || null; }

// ---- Your own logos: uploaded images with a name, found by the logo search ----
var customLogos = [];   // { id, name, storage_path, url }
function customLogoById(id) { for (var i = 0; i < customLogos.length; i++) if (customLogos[i].id === id) return customLogos[i]; return null; }
async function loadCustomLogos() {
  var r = await sb.from('custom_logos').select('id, name, storage_path, created_at').order('name');
  if (r.error) { console.error('custom logos load error', r.error); return; }
  customLogos = r.data || [];
  var paths = customLogos.map(function(l) { return l.storage_path; });
  if (paths.length) {
    var byPath = await signedUrls('logos', paths);
    customLogos.forEach(function(l) { l.url = byPath[l.storage_path] || null; });
  }
  renderCustomLogosSettings();
}
// Square 256px PNG, transparency kept, whole image visible
function logoImageToBlob(file) {
  return new Promise(function(resolve, reject) {
    var img = new Image(), url = URL.createObjectURL(file);
    img.onload = function() {
      var S = 256, c = document.createElement('canvas'); c.width = S; c.height = S;
      var k = Math.min(S / img.naturalWidth, S / img.naturalHeight), w = img.naturalWidth * k, h = img.naturalHeight * k;
      c.getContext('2d').drawImage(img, (S - w) / 2, (S - h) / 2, w, h);
      URL.revokeObjectURL(url);
      c.toBlob(function(b) { b ? resolve(b) : reject(new Error('convert')); }, 'image/png');
    };
    img.onerror = function() { URL.revokeObjectURL(url); reject(new Error('read')); };
    img.src = url;
  });
}
async function uploadCustomLogo(file, name) {
  name = String(name || '').trim().slice(0, 60);
  if (!name) throw new Error('name');
  var blob = file instanceof Blob && file.type === 'image/png' && file.__framed ? file : await logoImageToBlob(file);
  var path = currentUser.id + '/' + (crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random().toString(36).slice(2)) + '.png';
  var up = await sb.storage.from('logos').upload(path, blob, { contentType: 'image/png', cacheControl: IMG_CACHE });
  if (up.error) throw up.error;
  var ins = await sb.from('custom_logos').insert({ name: name, storage_path: path }).select('id, name, storage_path').single();
  if (ins.error) { sb.storage.from('logos').remove([path]); throw ins.error; }
  var logo = ins.data; logo.url = await signedUrl('logos', path);
  customLogos.push(logo);
  customLogos.sort(function(a, b) { return a.name.localeCompare(b.name); });
  renderCustomLogosSettings();
  return logo;
}
async function deleteCustomLogo(id) {
  var logo = customLogoById(id); if (!logo) return;
  customLogos = customLogos.filter(function(l) { return l.id !== id; });
  // Transactions that used it go back to the automatic logo
  Object.keys(txActions).forEach(function(k) { if (txActions[k] && txActions[k].logo_override === 'custom:' + id) txActions[k].logo_override = null; });
  await sb.from('transaction_actions').update({ logo_override: null }).eq('user_id', currentUser.id).eq('logo_override', 'custom:' + id);
  await sb.from('custom_logos').delete().eq('id', id);
  sb.storage.from('logos').remove([logo.storage_path]);
  renderCustomLogosSettings();
  if (typeof renderTransactionMonth === 'function' && txData && txData.length) renderTransactionMonth();
}
function renderCustomLogosSettings() {
  var list = $('#custom-logos-list'), count = $('#custom-logos-count'), det = $('#custom-logos-details');
  if (!list) return;
  if (count) count.textContent = customLogos.length ? String(customLogos.length) : '';
  if (det) det.hidden = !customLogos.length;
  list.innerHTML = customLogos.map(function(l) {
    return '<div class="mylogo" data-id="' + esc(l.id) + '">' +
      '<span class="logo-img mine" data-i="' + esc(l.name.charAt(0).toUpperCase()) + '">' + (l.url ? '<img src="' + esc(l.url) + '" alt="">' : '') + '</span>' +
      '<input class="mylogo-name" value="' + esc(l.name) + '" maxlength="60" aria-label="Logo name" enterkeyhint="done">' +
      '<button type="button" class="mylogo-del" aria-label="Delete ' + esc(l.name) + '">Delete</button></div>';
  }).join('');
}
function logoByDomain(domain, size) { return 'https://img.logo.dev/' + encodeURIComponent(domain) + '?token=' + LOGO_KEY + '&size=' + (size || 64) + '&retina=true&format=png&fallback=404'; }
function txLogoUrl(tx, eff) {
  var q = '?token=' + LOGO_KEY + '&size=64&retina=true&format=png&fallback=404';
  // 1. A logo you picked for this transaction
  var picked = txLogoPick(tx);
  if (picked === 'none') return null;   // you chose no logo: show the letter instead
  if (picked && picked.indexOf('custom:') === 0) { var mine = customLogoById(picked.slice(7)); return mine ? mine.url : null; }
  if (picked) return logoByDomain(picked);
  // 2. If you renamed it, look up the new name (so "Claude" gets Claude's logo)
  if (eff.nickname) return 'https://img.logo.dev/name/' + encodeURIComponent(eff.nickname.trim()) + q;
  // 3. Plaid's logo, 4. the store's website
  if (tx.enriched_logo_url) return tx.enriched_logo_url;
  var site = (tx.enriched_website || '').replace(/^https?:\/\//, '').replace(/^www\./, '').split(/[\/?#]/)[0];
  if (/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(site)) return logoByDomain(site);
  // 5. The store's name ("To DISCOVER" → "DISCOVER"); skip things that aren't a store
  var name = (tx.merchant_name || (tx.name || '').replace(/^(to|from)\s+/i, '')).trim();
  if (!name || /^\d/.test(name) || /\b(personal|joint|savings|checking|brokerage|interest|payment|deposit|transfer|cash back)\b/i.test(name)) return null;
  return 'https://img.logo.dev/name/' + encodeURIComponent(name) + q;
}

function getLogoUrl(account) {
  var d = account.institution_logo_domain;
  // Only plain hostnames: this URL ends up inside a style attribute.
  if (!d || !/^[a-z0-9.-]+$/i.test(d)) return null;
  return 'https://img.logo.dev/' + encodeURIComponent(d) +
    '?token=' + LOGO_KEY + '&size=200&format=png&retina=true';
}

// Cards in the bank's own colors: an account without card art gets a card in its bank's brand
// color (read once from the logo, kept on this phone so it never flashes), with the logo on it.
var BANK_COLORS_KEY = 'alenjo_bank_colors';
var bankColors = (function() { try { return JSON.parse(localStorage.getItem(BANK_COLORS_KEY) || '{}') || {}; } catch (e) { return {}; } })();
var bankColorBusy = {};
function bankColor(account) {
  var d = account && account.institution_logo_domain;
  if (!d) return null;
  if (bankColors.hasOwnProperty(d)) return bankColors[d] || null;
  var url = getLogoUrl(account), src = url ? pic(url) : null;
  // Only read pictures already saved on this phone (data URLs); the rest wait for the next render
  if (!src || src.indexOf('data:') !== 0 || bankColorBusy[d]) return null;
  bankColorBusy[d] = true;
  var img = new Image();
  img.onload = function() {
    var c = null;
    try { c = brandColorOf(img); } catch (e) {}
    bankColors[d] = c || '';
    try { localStorage.setItem(BANK_COLORS_KEY, JSON.stringify(bankColors)); } catch (e) {}
    if (c && cachedAccounts) renderAccounts(cachedAccounts);
  };
  img.src = src;
  return null;
}
// The logo's strongest brand color: the most common clearly colored pixels, skipping white,
// near-white, see-through and grays. Black-and-white logos get a deep charcoal card.
function brandColorOf(img) {
  var N = 48, cv = document.createElement('canvas');
  cv.width = N; cv.height = N;
  var ctx = cv.getContext('2d');
  ctx.drawImage(img, 0, 0, N, N);
  var px = ctx.getImageData(0, 0, N, N).data, buckets = {}, dark = 0, seen = 0;
  for (var i = 0; i < px.length; i += 4) {
    var r = px[i], g = px[i + 1], b = px[i + 2], a = px[i + 3];
    if (a < 200) continue;
    var mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    if (mn > 225) continue;   // white background
    seen++;
    var sat = mx === 0 ? 0 : (mx - mn) / mx;
    if (sat < 0.25) { if (mx < 90) dark++; continue; }
    var k = (r >> 4) + ',' + (g >> 4) + ',' + (b >> 4);
    var e = buckets[k] || (buckets[k] = { n: 0, r: 0, g: 0, b: 0 });
    e.n++; e.r += r; e.g += g; e.b += b;
  }
  var best = null;
  Object.keys(buckets).forEach(function(k) { if (!best || buckets[k].n > best.n) best = buckets[k]; });
  if (!best || best.n < seen * 0.08) return dark > seen * 0.2 ? '#1F1F1D' : null;
  var R = Math.round(best.r / best.n), G = Math.round(best.g / best.n), B = Math.round(best.b / best.n);
  // Too light to carry a white logo tile and text: deepen it a little
  var lum = 0.2126 * R + 0.7152 * G + 0.0722 * B;
  if (lum > 170) { var f = 170 / lum; R = Math.round(R * f); G = Math.round(G * f); B = Math.round(B * f); }
  return '#' + [R, G, B].map(function(v) { return v.toString(16).padStart(2, '0'); }).join('');
}
// Only spending accounts come with a card: credit cards and checking. Savings, money market, CDs,
// HSAs, investments and loans never show a card (card art or bank color), just the bank's logo.
function accountHasCard(acct) {
  if (!acct) return false;
  if (acct.type === 'credit') return true;
  return acct.type === 'depository' && !/savings|money market|cd|hsa|cash management/i.test(acct.subtype || '');
}
function bankCardHtml(color, logo, mask) {
  return '<div class="acct-badge acct-badge-bank" style="background-color:' + color + '"><span class="acct-bank-logo" style="background-image:url(' + esc(logo) + ')"></span>' +
    (mask ? '<span class="acct-bank-mask">•• ' + esc(mask) + '</span>' : '') + '</div>';
}

// ============================================
// BALANCE HELPERS
// ============================================
function getDisplayBalance(account, type) {
  var current = parseFloat(account.balance_current || 0);
  var available = account.balance_available != null ? parseFloat(account.balance_available) : null;
  var limit = account.balance_limit != null ? parseFloat(account.balance_limit) : null;
  // A loan's balance is what you owe; Plaid's "available" for loans is meaningless (often 0)
  if (type === 'loan' || account.type === 'loan') return { amount: current, label: 'Owed' };

  if (type === 'credit') {
    if (showAvailable) {
      return { amount: current, label: 'Posted' };
    } else {
      if (limit != null && available != null) {
        return { amount: limit - available, label: 'After Pending' };
      }
      return { amount: current, label: 'Posted' };
    }
  } else {
    if (showAvailable) {
      return { amount: current, label: 'Current' };
    } else {
      if (available != null) {
        return { amount: available, label: 'After Pending' };
      }
      return { amount: current, label: 'Current' };
    }
  }
}

// ============================================
// RENDER ACCOUNTS
// ============================================
// Accounts you've hidden stay out of the cards; "Not in totals" ones still
// show, but don't count toward Available / Net worth.
function inTotals(a) { return !a.exclude_from_totals; }

// How Available adds up: each bank account, minus each card, down to the total. Same accounts
// and balances as the number on Home (renderAccounts keeps an open sheet current).
function renderAddsUp(banks, credits) {
  var group = function(title, list, type) {
    if (!list.length) return '';
    // Biggest first, three in view; the rest scroll inside the box
    var amount = function(a) { return getDisplayBalance(a, type).amount; }, more = list.length > ADDS_ROWS;
    list = list.slice().sort(function(a, b) { return Math.abs(amount(b)) - Math.abs(amount(a)); });
    return '<div class="adds-label"><span>' + title + '</span>' + (more ? '<span class="adds-count"></span>' : '') + '</div>' +
      '<div class="adds-group"><div class="adds-scroll" data-type="' + type + '"' + (more ? ' tabindex="0" role="group" aria-label="' + title + ', ' + list.length + ' accounts"' : '') + '>' + list.map(function(a) {
      var n = amount(a), sign = type === 'credit' ? (n < 0 ? '+' : n > 0 ? '−' : '') : n < 0 ? '−' : '';
      return '<div class="acct-row adds-row"><span class="acct-row-badge">' + accountBadge(a) + '</span><span class="acct-row-main"><span class="account-name">' + esc(accountLabel(a)) + '</span>' +
        '<span class="account-sub">' + esc([a.institution, a.mask ? shownMask(a.mask) : ''].filter(Boolean).join(' · ')) + '</span></span><b>' + (sign ? '<i>' + sign + '</i>' : '') + formatMoney(n) + '</b></div>';
    }).join('') + '</div></div>';
  };
  var at = {};
  document.querySelectorAll('.adds-scroll').forEach(function(el) { at[el.dataset.type] = el.scrollTop; });
  $('#adds-rows').innerHTML = group('In your banks', banks, 'bank') + group('Minus your cards', credits, 'credit') ||
    '<p class="adds-label">None of your accounts count toward Available.</p>';
  document.querySelectorAll('.adds-scroll').forEach(function(el) { el.scrollTop = at[el.dataset.type] || 0; showAddsCount(el); });
  $('#adds-total').textContent = formatSigned(lastAvailableCash);
  $('#adds-total').className = hideMoney ? '' : lastAvailableCash < 0 ? 'is-down' : 'is-up';
}
var ADDS_ROWS = 3;   // the same number is in .adds-scroll's height
// "1–3 of 11" by the heading, and a fade at the bottom while there's more below
function showAddsCount(el) {
  var n = el.children.length, count = el.parentNode.previousElementSibling.querySelector('.adds-count');
  if (!count) return;
  var first = Math.min(n - ADDS_ROWS, Math.round(el.scrollTop / (el.children[0].offsetHeight || 1))) + 1;
  count.textContent = first + '–' + (first + ADDS_ROWS - 1) + ' of ' + n;
  el.classList.toggle('has-more', first + ADDS_ROWS - 1 < n);
}
// Scroll events don't bubble, so listen on the way down
$('#adds-rows').addEventListener('scroll', function(e) { if (e.target.classList.contains('adds-scroll')) showAddsCount(e.target); }, true);
function openAddsUp() {
  var ov = $('#adds-sheet');
  ov.querySelector('.action-sheet').scrollTop = 0;
  ov.querySelectorAll('.adds-scroll').forEach(function(el) { el.scrollTop = 0; showAddsCount(el); });
  ov.classList.add('visible'); ov.setAttribute('aria-hidden', 'false');
  $('#adds-close').focus({ preventScroll: true });
}
function closeAddsUp() {
  var ov = $('#adds-sheet');
  ov.classList.remove('visible'); ov.setAttribute('aria-hidden', 'true');
  $('#hero-available').focus({ preventScroll: true });
}
$('#adds-close').addEventListener('click', closeAddsUp);
$('#adds-sheet').addEventListener('click', function(e) { if (e.target === this) closeAddsUp(); });
document.addEventListener('keydown', function(e) { if (e.key === 'Escape' && $('#adds-sheet').classList.contains('visible')) closeAddsUp(); });

function renderAccounts(accounts) {
  accounts = accounts.filter(function(a) { return !a.is_hidden && !a.closed_at; });
  var banks = accounts.filter(function(a) { return a.type === 'depository' && a.subtype !== 'savings'; });
  var savings = accounts.filter(function(a) { return a.type === 'depository' && a.subtype === 'savings'; });
  var credits = accounts.filter(function(a) { return a.type === 'credit'; });
  var investments = accounts.filter(function(a) { return a.type === 'investment'; });
  var loans = accounts.filter(function(a) { return a.type === 'loan'; });

  // Snapshot tab: all account types
  var hasAnyAccounts = banks.length > 0 || credits.length > 0 || savings.length > 0 || investments.length > 0 || loans.length > 0;
  connectCta.hidden = hasAnyAccounts;
  sectionBanks.hidden = banks.length === 0;
  sectionCredit.hidden = credits.length === 0;
  $('#section-inv-savings').hidden = savings.length === 0;
  $('#section-inv-investments').hidden = investments.length === 0;
  $('#section-loans').hidden = loans.length === 0;

  renderUpcoming(accounts);

  renderSection(listBanks, banks, 'bank');
  var bankSum = banks.reduce(function(s, a) { return s + getDisplayBalance(a, 'bank').amount; }, 0);
  banksTotal.textContent = formatSigned(bankSum);
  banksTotal.className = 'section-total ' + (bankSum >= 0 ? 'balance-positive' : 'balance-negative');

  renderSection(listCredit, credits, 'credit');
  var creditSum = credits.reduce(function(s, a) { return s + getDisplayBalance(a, 'credit').amount; }, 0);
  creditTotal.textContent = (creditSum < 0 ? '-' : '') + formatMoney(Math.abs(creditSum));
  creditTotal.className = 'section-total balance-positive';   // owing is normal, not an alarm: white

  if (credits.length > 0 && cachedLiabilities === null) {
    loadLiabilities().then(function() {
      renderSection(listCredit, credits, 'credit');
      renderUpcoming(accounts);
    });
  }

  // Loans: what you owe. Details (rate, next payment, payoff) come from the same liabilities sync as cards.
  renderSection($('#list-loans'), loans, 'loan');
  var loanSum = loans.reduce(function(s, a) { return s + Math.abs(getDisplayBalance(a, 'loan').amount); }, 0);
  $('#loans-total').textContent = formatMoney(loanSum);
  $('#loans-total').className = 'section-total balance-positive';
  if (loans.length > 0 && cachedLiabilities === null) {
    loadLiabilities().then(function() { renderSection($('#list-loans'), loans, 'loan'); renderUpcoming(accounts); });
  }

  renderSection($('#list-inv-savings'), savings, 'bank');
  renderSection($('#list-inv-investments'), investments, 'bank');
  updateInvestmentTotals(savings, investments);

  if (investments.length > 0 && cachedHoldings === null) {
    loadHoldings().then(function() {
      renderSection($('#list-inv-investments'), investments, 'bank');
      updateInvestmentTotals(savings, investments);
    });
  }

  // Available Cash (banks - credit)
  var netCashEl = $('#net-cash');
  if (hasAnyAccounts) {
    var heroBank = banks.filter(inTotals).reduce(function(s, a) { return s + getDisplayBalance(a, 'bank').amount; }, 0);
    var heroCredit = credits.filter(inTotals).reduce(function(s, a) { return s + getDisplayBalance(a, 'credit').amount; }, 0);
    var bankSum = heroBank, creditSum = heroCredit;
    var availableCash = bankSum - creditSum;
    lastAvailableCash = availableCash;
    netCashEl.hidden = false;
    renderAddsUp(banks.filter(inTotals), credits.filter(inTotals));

    var availEl = $('#available-value');
    if (availEl) {
      availEl.textContent = heroMoney(availableCash);
      if (hideMoney) requestAnimationFrame(alignMoneyEye);
      availEl.className = 'hero-stat-value ' + (availableCash >= 0 ? 'balance-positive' : 'balance-negative');
    }
  } else {
    netCashEl.hidden = true;
  }

  renderAccountsSettings();
  renderAccountOrderList();
  renderHomeInsights();
  if (hideMoney) requestAnimationFrame(alignMoneyEye);
}

// ============================================
// HOME CHART (Available over time, under the totals)
// ============================================
var lastAvailableCash = null;
// Available, Assets and Liabilities rebuilt day by day by walking back through
// transactions from today's balances. Drag across the line and the totals
// above show that day. Ranges: 7, 30, 90, 365 days, "ytd" or "all".
var HOME_RANGES = ['7', '30', '90', 'ytd', '365', 'all'];
var homeRange = (function() {
  var r = localStorage.getItem('alenjo_home_range') || '7';
  return HOME_RANGES.indexOf(r) >= 0 ? r : '7';
})();
var homeSeries = null, homeSpanClamped = false;
function heroMoney(v) { return (v < 0 && !hideMoney ? '-' : '') + formatMoney(Math.abs(v)); }
function homeRangeDays(today) {
  if (homeRange === 'all') return Infinity;
  if (homeRange === 'ytd') return Math.max(1, Math.round((today - new Date(today.getFullYear(), 0, 1)) / 86400000));
  return parseInt(homeRange, 10);
}
function renderHomeInsights() {
  var label = $('#home-trend-label'), chart = $('#home-chart'), ranges = $('#home-ranges');
  if (!label || !chart) return;
  renderBalanceSplit();
  if (!txData || !txData.length || lastAvailableCash === null || !cachedAccounts) {
    label.hidden = true; chart.hidden = true; ranges.hidden = true; homeSeries = null;
    return;
  }
  var kind = {}, assets = 0, liabs = 0;
  cachedAccounts.forEach(function(a) {
    if (a.is_hidden || a.exclude_from_totals || a.closed_at) return;
    if (a.type === 'credit') { liabs += Math.max(0, getDisplayBalance(a, 'credit').amount); if (a.plaid_account_id) kind[a.plaid_account_id] = 'credit'; }
    else if (a.type === 'loan') liabs += Math.abs(getDisplayBalance(a, 'loan').amount);
    else if (a.type === 'investment') assets += getInvestmentValue(a);
    else if (a.type === 'depository') { assets += Math.max(0, getDisplayBalance(a, 'bank').amount); if (a.plaid_account_id) kind[a.plaid_account_id] = a.subtype === 'savings' ? 'savings' : 'bank'; }
  });
  var dayKey = function(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  // With "after pending" on, today's balances already include pending charges and
  // payments, so walk back through them too. Otherwise a pending card payment shows
  // as money leaving checking without reaching the card: a drop that never happened.
  var usePending = !showAvailable;
  var byDay = {}, earliest = null;
  txData.forEach(function(tx) {
    var k = kind[tx.plaid_account_id];
    if (!k || (tx.pending && !usePending)) return;
    var o = byDay[tx.date] || (byDay[tx.date] = { bank: 0, savings: 0, credit: 0 });
    o[k] += parseFloat(tx.amount || 0);
    if (!earliest || tx.date < earliest) earliest = tx.date;
  });
  var today = new Date(); today.setHours(0, 0, 0, 0);
  // Never draw further back than the transactions we have
  var want = homeRangeDays(today), span = want === Infinity ? 365 : want;
  if (earliest) {
    var p = earliest.split('-'), first = new Date(+p[0], +p[1] - 1, +p[2]);
    span = Math.max(1, Math.min(want, Math.round((today - first) / 86400000) + 1));
  }
  homeSpanClamped = span < want && want !== Infinity;
  var pts = [], av = lastAvailableCash, as = assets, li = liabs;
  for (var i = 0; i <= span; i++) {
    var d = new Date(today); d.setDate(d.getDate() - i);
    pts.unshift({ date: d, available: av, assets: as, liabs: li });
    var o = byDay[dayKey(d)];
    if (!o) continue;
    // Before a charge, cash was higher / the card owed less (Plaid: charges are positive)
    av += o.bank + o.credit;
    as += o.bank + o.savings;
    li -= o.credit;
  }
  homeSeries = pts;
  var vals = pts.map(function(x) { return x.available; });
  var min = Math.min.apply(null, vals), max = Math.max.apply(null, vals), range = (max - min) || 1;
  var n = pts.length - 1 || 1;
  // viewBox 300 x 120, with room above and below for the glowing end dot
  pts.forEach(function(x, idx) { x.x = idx / n * 300; x.y = 108 - ((x.available - min) / range) * 96; });
  // Stepped line: each day holds flat, then jumps to the next day's balance
  var line = 'M' + pts[0].x.toFixed(1) + ',' + pts[0].y.toFixed(1);
  for (var j = 1; j < pts.length; j++) line += ' H' + pts[j].x.toFixed(1) + ' V' + pts[j].y.toFixed(1);
  $('#home-trend-path').setAttribute('d', line);
  ranges.querySelectorAll('button').forEach(function(b) { b.classList.toggle('on', b.dataset.range === homeRange); });
  chart.hidden = false; ranges.hidden = false; label.hidden = false;
  showHomePoint(null);
}
function shortDate(d) {
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: d.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined });
}
function homePeriodLabel(sinceDate) {
  if (homeRange === 'all' || homeSpanClamped) return 'since ' + shortDate(sinceDate);
  return { '7': 'past week', '30': 'past month', '90': 'past 3 months', 'ytd': 'this year', '365': 'past year' }[homeRange];
}
// "▼ $126.89 past week" (dollars only: a percent of a balance below zero reads backwards)
function homeChangeLabel(from, to, sinceDate) {
  var change = to - from;
  if (Math.abs(change) < 0.005) return 'No change ' + homePeriodLabel(sinceDate);
  return (change < 0 ? '▼ ' : '▲ ') + formatMoney(Math.abs(change)) + ' ' + homePeriodLabel(sinceDate);
}
function showHomePoint(idx) {
  var s = homeSeries; if (!s || !s.length) return;
  var last = s.length - 1, i = idx === null ? last : idx, pt = s[i];
  var availEl = $('#available-value');
  availEl.textContent = heroMoney(pt.available);
  availEl.className = 'hero-stat-value ' + (pt.available >= 0 ? 'balance-positive' : 'balance-negative');
  $('#hero-assets').textContent = formatMoney(pt.assets);
  $('#hero-liabs').textContent = formatMoney(pt.liabs);
  if (hideMoney) requestAnimationFrame(alignMoneyEye);
  var dot = $('#home-trend-dot'), glow = $('#home-trend-glow');
  dot.style.left = glow.style.left = (pt.x / 3) + '%';
  dot.style.top = glow.style.top = (pt.y / 120 * 100) + '%';
  // The glow marks today; while dragging only the small dot moves
  glow.hidden = i !== last;
  $('#home-trend-label').textContent = idx === null
    ? homeChangeLabel(s[0].available, pt.available, s[0].date)
    : shortDate(pt.date) + (i === last ? ' · today' : '');
}
(function wireHomeChart() {
  var chart = $('#home-chart'), ranges = $('#home-ranges');
  if (!chart) return;
  var scrubbing = false;
  var pick = function(e) {
    if (!homeSeries) return;
    var r = chart.getBoundingClientRect();
    var f = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    showHomePoint(Math.round(f * (homeSeries.length - 1)));
  };
  chart.addEventListener('pointerdown', function(e) { scrubbing = true; pick(e); });
  chart.addEventListener('pointermove', function(e) { if (scrubbing || e.pointerType === 'mouse') pick(e); });
  var end = function() { scrubbing = false; showHomePoint(null); };
  chart.addEventListener('pointerup', end);
  chart.addEventListener('pointercancel', end);
  chart.addEventListener('pointerleave', end);
  ranges.addEventListener('click', function(e) {
    var b = e.target.closest('button[data-range]'); if (!b) return;
    homeRange = b.dataset.range;
    try { localStorage.setItem('alenjo_home_range', homeRange); } catch (err) {}
    renderHomeInsights();
  });
})();

// Assets and Liabilities beside the big Available number
function renderBalanceSplit() {
  var aEl = $('#hero-assets'), lEl = $('#hero-liabs');
  if (!aEl || !lEl || !cachedAccounts) return;
  var assets = 0, liabs = 0;
  cachedAccounts.forEach(function(a) {
    if (a.is_hidden || a.exclude_from_totals || a.closed_at) return;
    if (a.type === 'credit') liabs += Math.max(0, getDisplayBalance(a, 'credit').amount);
    else if (a.type === 'loan') liabs += Math.abs(getDisplayBalance(a, 'loan').amount);
    else if (a.type === 'investment') assets += getInvestmentValue(a);
    else if (a.type === 'depository') assets += Math.max(0, getDisplayBalance(a, 'bank').amount);
  });
  aEl.textContent = formatMoney(assets);
  lEl.textContent = formatMoney(liabs);
}

// Interest estimate for the current calendar month. Banks accrue interest daily on each
// day's posted balance and pay it monthly, so a short-lived deposit should barely count.
// Days already passed use that day's real end-of-day balance (rebuilt backwards from
// today's posted balance using posted transactions); today and the rest of the month
// assume today's balance stays put.
function monthInterestEstimate(a) {
  var apy = parseFloat(a.apy);
  if (!(apy > 0)) return 0;
  var bal = parseFloat(a.balance_current);
  if (isNaN(bal)) bal = getDisplayBalance(a, 'bank').amount;
  var dayKey = function(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  var byDay = {};
  (txData || []).forEach(function(tx) {
    if (tx.pending || !a.plaid_account_id || tx.plaid_account_id !== a.plaid_account_id) return;
    byDay[tx.date] = (byDay[tx.date] || 0) + parseFloat(tx.amount || 0);
  });
  var today = new Date(); today.setHours(0, 0, 0, 0);
  var daysInMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
  var dayOfMonth = today.getDate();
  var sum = bal * (daysInMonth - dayOfMonth + 1); // today through month end
  var b = bal;
  for (var i = 1; i < dayOfMonth; i++) {
    var after = new Date(today); after.setDate(after.getDate() - i + 1);
    // End of the earlier day = end of the later day plus what posted on the later day
    // (Plaid amounts: money out is positive)
    b += byDay[dayKey(after)] || 0;
    sum += Math.max(0, b);
  }
  var avg = sum / daysInMonth;
  var daily = Math.pow(1 + apy / 100, 1 / 365) - 1;
  return Math.max(0, avg * daily * daysInMonth);
}

function formatApy(a) {
  var apy = parseFloat(a.apy);
  var est = monthInterestEstimate(a);
  var amt = hideMoney ? (est >= 0.01 ? '****' : '') : est >= 1 ? '$' + Math.round(est).toLocaleString('en-US') : est >= 0.01 ? formatMoney(est) : '';
  return '<span>' + apy.toFixed(2).replace(/\.?0+$/, '') + '% APY</span>' + (amt ? '<span class="apy-est">~' + amt + '/mo</span>' : '');
}

function getInvestmentValue(a) {
  if (cachedHoldings) {
    var holdingsVal = 0;
    cachedHoldings.forEach(function(h) {
      if (h.account_id === a.id) holdingsVal += h.institution_value || (h.quantity * (h.institution_price || h.close_price || 0));
    });
    if (holdingsVal > 0) return holdingsVal;
  }
  return getDisplayBalance(a, 'bank').amount;
}

function updateInvestmentTotals(savings, investments) {
  var savingsSum = savings.reduce(function(s, a) { return s + getDisplayBalance(a, 'bank').amount; }, 0);
  $('#inv-savings-total').textContent = formatSigned(savingsSum);
  $('#inv-savings-total').className = 'section-total ' + (savingsSum >= 0 ? 'balance-positive' : 'balance-negative');

  var investSum = 0;
  investments.forEach(function(a) {
    if (cachedHoldings) {
      var holdingsVal = 0;
      cachedHoldings.forEach(function(h) {
        if (h.account_id === a.id) holdingsVal += h.institution_value || (h.quantity * (h.institution_price || h.close_price || 0));
      });
      investSum += holdingsVal > 0 ? holdingsVal : getDisplayBalance(a, 'bank').amount;
    } else {
      investSum += getDisplayBalance(a, 'bank').amount;
    }
  });
  $('#inv-investments-total').textContent = formatSigned(investSum);
  $('#inv-investments-total').className = 'section-total ' + (investSum >= 0 ? 'balance-positive' : 'balance-negative');
}


function renderClosedAccounts() {
  var sec = $('#closed-section'), list = $('#closed-list');
  if (!sec || !list) return;
  var closed = (cachedAccounts || []).filter(function(a) { return a.closed_at; });
  sec.hidden = !closed.length;
  var byItem = {};
  closed.forEach(function(a) { (byItem[a.plaid_item_id] = byItem[a.plaid_item_id] || []).push(a); });
  list.innerHTML = Object.keys(byItem).map(function(itemId) {
    var g = byItem[itemId], inst = g[0].institution || 'Closed';
    var names = g.map(function(a) { return (a.nickname || a.name || 'Account').replace(/\s*[*•]+\s*\d{2,4}\s*$/, ''); }).join(', ');
    var when = new Date(g[0].closed_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    return '<div class="closed-row"><span class="set-row-text"><span>' + esc(inst) + '</span><span class="set-hint">' + esc(names) + ' · closed ' + esc(when) + '</span></span>' +
      '<button type="button" class="closed-del" data-purge="' + esc(itemId) + '">Delete history</button></div>';
  }).join('');
}

async function renderAccountsSettings() {
  var list = $('#accounts-list');
  renderClosedAccounts();
  var open = (cachedAccounts || []).filter(function(a) { return !a.closed_at; });
  if (open.length === 0) {
    list.innerHTML = '<p style="color:var(--text-dim);font-size:var(--text-sm)">No institutions connected</p>';
    return;
  }

  // Group active accounts by plaid_item_id for disconnect buttons
  var byItem = {};
  open.forEach(function(a) {
    var key = a.plaid_item_id || 'unknown';
    if (!byItem[key]) byItem[key] = { institution: a.institution || 'Unknown', accounts: [] };
    byItem[key].accounts.push(a);
  });

  var html = '';
  Object.keys(byItem).forEach(function(itemId) {
    var group = byItem[itemId];
    var instLogoUrl = getLogoUrl(group.accounts[0]);
    html += '<div class="settings-institution">';
    html += '<div class="settings-inst-top">';
    html += (instLogoUrl ? '<div class="settings-inst-logo" style="background-image:url(' + instLogoUrl + ')"></div>' : '');
    html += '<div class="settings-inst-info">';
    html += '<span class="settings-inst-name">' + esc(group.institution) + '</span>';
    var n = group.accounts.length;
    var att = itemAttention(itemId);
    html += '<span class="settings-inst-detail">' + n + ' account' + (n !== 1 ? 's' : '') + '</span>';
    if (att) html += '<span class="settings-inst-alert ' + att.level + '">' + (att.level === 'error' ? 'Needs attention: ' : '') + esc(att.text) + '</span>';
    html += '</div>';
    html += '</div>';
    html += '<div class="settings-inst-actions">';
    if (att && att.canReconnect) html += '<button class="btn-reconnect-inst" data-reconnect="' + esc(itemId) + '">Reconnect</button>';
    else html += '<button class="btn-add-card-inst" data-item="' + esc(itemId) + '">Manage</button>';
    html += '<button class="btn-disconnect-inst" data-item="' + esc(itemId) + '">Disconnect</button>';
    html += '</div>';
    html += '</div>';
  });


  list.innerHTML = html;

  // Horizontal scroll dots for institution carousel
  var wrap = list.parentElement;
  var existingDots = wrap.querySelector('.scroll-dots');
  if (existingDots) existingDots.remove();
  var cardCount = Object.keys(byItem).length;
  if (cardCount > 1) {
    var dots = document.createElement('div');
    dots.className = 'scroll-dots';
    for (var i = 0; i < cardCount; i++) {
      var dot = document.createElement('div');
      dot.className = 'scroll-dot' + (i === 0 ? ' active' : '');
      dots.appendChild(dot);
    }
    wrap.appendChild(dots);
    var ticking = false;
    if (list._dotsScroll) list.removeEventListener('scroll', list._dotsScroll);
    list._dotsScroll = function() {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(function() {
        var cardWidth = list.firstElementChild ? list.firstElementChild.offsetWidth : 1;
        var idx = Math.round(list.scrollLeft / cardWidth);
        dots.querySelectorAll('.scroll-dot').forEach(function(d, j) {
          d.classList.toggle('active', j === idx);
        });
        ticking = false;
      });
    };
    list.addEventListener('scroll', list._dotsScroll, { passive: true });
  }
}

// Disconnect: keep the history (default) or delete everything. Plaid is disconnected either way.
(function wireDisconnect() {
  var sheet = $('#disconnect-sheet'), keepBtn = $('#disconnect-keep'), delBtn = $('#disconnect-delete'), err = $('#disconnect-error');
  var itemId = null;
  function close() { sheet.classList.remove('visible'); sheet.setAttribute('aria-hidden', 'true'); itemId = null; keepBtn.disabled = delBtn.disabled = false; err.hidden = true; }
  document.addEventListener('click', function(e) {
    var btn = e.target.closest('.btn-disconnect-inst');
    if (!btn) return;
    itemId = btn.dataset.item;
    var group = cachedAccounts.filter(function(a) { return a.plaid_item_id === itemId; });
    var instName = group.length ? (group[0].institution || 'this institution') : 'this institution';
    $('#disconnect-title').textContent = 'Disconnect ' + instName + '?';
    $('#disconnect-lead').textContent = group.length === 1 ? '1 account: ' + (group[0].nickname || group[0].name || 'Account') : group.length + ' accounts';
    err.hidden = true;
    sheet.classList.add('visible'); sheet.setAttribute('aria-hidden', 'false');
  });
  $('#disconnect-cancel').addEventListener('click', close);
  async function go(keep) {
    if (!itemId) return;
    var id = itemId;
    keepBtn.disabled = delBtn.disabled = true;
    try {
      var session = (await sb.auth.getSession()).data.session;
      var res = await fetch(SUPABASE_URL + '/functions/v1/cleanup-items', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + session.access_token, 'apikey': SUPABASE_ANON_KEY },
        body: JSON.stringify({ item_id: id, keep_history: keep })
      });
      var data = await res.json();
      if (!data.removed) throw new Error(data.error || 'failed');
      if (keep) {
        var now = new Date().toISOString();
        cachedAccounts.forEach(function(a) { if (a.plaid_item_id === id) a.closed_at = now; });
        refreshAccountNames();
      } else {
        dropItemLocally(id);
      }
      cachedHoldings = null; cachedLiabilities = null;
      renderAccounts(cachedAccounts);
      if (txData && txData.length) renderTransactionMonth();
      close();
      showToast(keep ? 'Disconnected · history kept' : 'Disconnected and deleted');
    } catch (e2) {
      keepBtn.disabled = delBtn.disabled = false;
      err.textContent = 'Couldn’t disconnect. Check your connection and try again.'; err.hidden = false;
    }
  }
  keepBtn.addEventListener('click', function() { go(true); });
  delBtn.addEventListener('click', function() { go(false); });
})();

// ---- Budget sheet: set, change or remove one category's budget

// Average monthly amount for a category, over the months you actually have transactions for:
// up to the last 3 full months; the current month only if it's all there is. Grows with your data.
function budgetSuggestion(cat, side) {
  var cur = new Date(), curKey = cur.getFullYear() + '-' + String(cur.getMonth() + 1).padStart(2, '0');
  var byMonth = {}, hasData = {};
  (txData || []).forEach(function(tx) {
    var eff = getEffectiveTx(tx), k = (eff.date || tx.date || '').substring(0, 7);
    if (k) hasData[k] = true;
    if (eff.excluded || tx.pending) return;
    if ((side === 'in') !== (eff.amount < 0)) return;
    effSlices(eff).forEach(function(sl) {
      if (isTransferCategory(baseCategory(sl.category))) return;
      // The Income pill is all money in, so its average is too
      if (!(side === 'in' && cat === 'Income') && normalizeCategory(sl.category) !== cat) return;
      byMonth[k] = (byMonth[k] || 0) + Math.abs(sl.amount);
    });
  });
  var months = Object.keys(hasData).filter(function(k) { return k < curKey; }).sort().reverse().slice(0, 3);
  if (!months.length && hasData[curKey]) months = [curKey];
  if (!months.length) return null;
  var sum = months.reduce(function(t, k) { return t + (byMonth[k] || 0); }, 0);
  if (!(sum > 0)) return null;
  return { avg: Math.round(sum / months.length * 100) / 100, months: months };
}
// Every category you have, each with its monthly amount (blank = no budget)
function budgetCategories(side) {
  if (side === 'out') return allCategories().filter(function(c) { return !isTransferCategory(c) && c !== 'Income'; });
  var seen = {};
  (txData || []).forEach(function(tx) {
    var eff = getEffectiveTx(tx);
    if (eff.excluded || eff.amount >= 0) return;
    effSlices(eff).forEach(function(sl) { if (!isTransferCategory(baseCategory(sl.category))) seen[normalizeCategory(sl.category)] = true; });
  });
  Object.keys(budgets).forEach(function(m) { Object.keys(budgets[m].in).forEach(function(c) { seen[c] = true; }); });
  return Object.keys(seen).filter(function(c) { return c && c !== 'Uncategorized'; }).sort(function(x, y) { return x.localeCompare(y); });
}
// Budget sheet: a table like a notes-app bills list. Net pay on top (monthly, and biweekly as
// half of it: two paychecks a month), one row per budgeted category, what's left at the bottom.
// Every amount can be edited in place; add more categories from the row underneath.
var budgetSheet = { month: '', order: [] };
function curMonthKey() { var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); }
function budgetMonthName(m) { var p = m.split('-'); return MONTH_LONG[+p[1] - 1]; }
// 1475 -> "1475", 4.15 -> "4.15", 1556.3 -> "1556.30"
function budgetAmtText(v) { var n = Math.round(v * 100) / 100; return n.toLocaleString('en-US', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 }); }
// What you typed, as an amount; null for empty, NaN for nonsense
function budgetParse(raw) {
  raw = String(raw || '').replace(/[$,\s−-]/g, '');
  if (raw === '') return null;
  var v = Math.round(parseFloat(raw) * 100) / 100;
  return v > 0 && v < 1e7 ? v : NaN;
}
function openBudgetSheet(side, focusCat, forMonth) {
  var month = forMonth || $('#tx-month-filter').value;
  var BO = monthBudgets(month, 'out');
  // Biggest first, like a bills list; stays put while the sheet is open, new rows go at the end
  budgetSheet = { month: month, order: Object.keys(BO).sort(function(a, b) { return BO[b].amount - BO[a].amount || a.localeCompare(b); }) };
  $('#budget-add-amt').value = ''; $('#budget-add-name').value = '';
  var pre = side === 'out' && focusCat && !BO[focusCat] ? focusCat : null;
  showBudgetPage(null);
  renderBudgetSheet(pre);
  var sheet = $('#budget-sheet');
  sheet.querySelector('.budget-sheet').classList.toggle('adding', !!pre);
  sheet.querySelector('.action-sheet').scrollTop = 0;
  sheet.classList.add('visible'); sheet.setAttribute('aria-hidden', 'false');
  if (!focusCat) return;
  setTimeout(function() {
    var el = side === 'in' && focusCat === 'Income' ? $('#bt-pay-m')
      : side === 'out' && BO[focusCat] ? document.querySelector('#budget-table input[data-side="out"][data-cat="' + CSS.escape(focusCat) + '"]')
      : side === 'out' ? $('#budget-add-amt') : null;
    if (el) { el.focus(); if (el.select) el.select(); }
  }, 250);
}
function budgetRow(cls, label, input) {
  return '<div class="bt-row ' + cls + '"><span class="bt-name"><span>' + label + '</span></span>' + input + '</div>';
}
function budgetInput(side, cat, v, aria, extra) {
  return '<label class="bt-chip"><span aria-hidden="true">$</span>' +
    '<input inputmode="decimal" autocomplete="off" enterkeyhint="done" data-side="' + side + '" data-cat="' + esc(cat) + '"' + (extra || '') +
    ' value="' + (v ? budgetAmtText(v) : '') + '" placeholder="0" aria-label="' + esc(aria) + '"></label>';
}
function renderBudgetSheet(preselect) {
  var bs = budgetSheet, mName = budgetMonthName(bs.month);
  var BO = monthBudgets(bs.month, 'out'), BIn = monthBudgets(bs.month, 'in');
  $('#budget-title').textContent = 'Budgets · ' + mName.slice(0, 3);
  renderBudgetCopy();

  Object.keys(BO).forEach(function(c) { if (bs.order.indexOf(c) < 0) bs.order.push(c); });
  bs.order = bs.order.filter(function(c) { return BO[c]; });
  var pay = BIn.Income ? BIn.Income.amount : 0;
  // One big number: what's left each month. Your pay sits in the line under it, tap to edit.
  var html = '<div class="bt-hero"><small>Left each month</small><b id="bt-left-m"></b>' +
    '<label class="bt-pay-line">from <span class="bt-pay-in"><span aria-hidden="true">$</span><input inputmode="decimal" autocomplete="off" enterkeyhint="done" data-side="in" data-cat="Income" id="bt-pay-m" value="' + (pay ? budgetAmtText(pay) : '') + '" placeholder="0" aria-label="Take-home pay each month"></span> take-home pay</label></div>';

  html += '<div class="bt-group">';
  // Any other money you expect in, besides pay
  Object.keys(BIn).filter(function(c) { return c !== 'Income'; }).sort().forEach(function(c) {
    html += budgetRow('bt-pay', esc(c), budgetInput('in', c, BIn[c].amount, c + ', monthly'));
  });
  // Under each name: what's in it, or the way to divvy it up
  bs.order.forEach(function(c) {
    var names = (BO[c].items || []).map(function(it) { return it.name; }).join(', ');
    html += '<div class="bt-row bt-out"><button type="button" class="bt-open" data-open="' + esc(c) + '"><span>' + esc(c) + '</span><small><span>' + esc(names || 'Divvy it up') + '</span>' + GO_SVG + '</small></button>' +
      budgetInput('out', c, BO[c].amount, c + ', monthly') + '</div>';
  });
  html += '<button type="button" class="bt-row bt-add-open" id="bt-add-open">+ Add budget</button></div>';
  if (bs.order.length) html += '<p class="bt-foot">Clear an amount to remove it.</p>';
  else if (Object.keys((budgets[prevMonthKey(bs.month)] || { out: {} }).out).some(function(c) { return (budgets[prevMonthKey(bs.month)].out[c].items || []).length; }) && !Object.keys(BIn).length) {
    var pn = budgetMonthName(prevMonthKey(bs.month));
    html += '<p class="txs-hint">Use ' + pn + '’s brings back every budget, what’s in it and the dates.</p>';
  }
  $('#budget-table').innerHTML = html;
  refreshBudgetTotals();

  // Add row: every category that doesn't have a budget yet, or a new one
  var sel = $('#budget-add-cat'), keep = preselect || sel.value;
  var free = budgetCategories('out').filter(function(c) { return !BO[c]; });
  if (preselect && free.indexOf(preselect) < 0) free.unshift(preselect);
  sel.innerHTML = '<option value="">Category</option>' + free.map(function(c) { return '<option value="' + esc(c) + '">' + esc(c) + '</option>'; }).join('') +
    '<option value="__new">New category…</option>';
  sel.value = keep && (keep === '__new' || free.indexOf(keep) >= 0) ? keep : '';
  budgetAddPicked();
}
// "Use October's": always offered when last month had budgets; says so when they already match
function renderBudgetCopy() {
  var bs = budgetSheet, mName = budgetMonthName(bs.month);
  var BO = monthBudgets(bs.month, 'out'), BIn = monthBudgets(bs.month, 'in');
  var prev = prevMonthKey(bs.month), PO = (budgets[prev] || {}).out || {}, PI = (budgets[prev] || {}).in || {};
  var nPrev = Object.keys(PO).length + Object.keys(PI).length, pName = budgetMonthName(prev);
  var copy = $('#budget-copy');
  var same = function(A, B) { var k = Object.keys(A); return k.length === Object.keys(B).length && k.every(function(c) { return B[c] && Math.abs(B[c].amount - A[c].amount) < 0.005; }); };
  var matches = nPrev && same(PO, BO) && same(PI, BIn);
  // Only offered while this month is still empty, so it never sits there competing with your list
  copy.hidden = !nPrev || Object.keys(BO).length + Object.keys(BIn).length > 0;
  copy.disabled = !!matches;
  copy.classList.toggle('confirm', !matches && copy.dataset.confirm === bs.month);
  if (!nPrev || matches) copy.dataset.confirm = '';
  copy.textContent = matches ? 'Same as ' + pName : copy.dataset.confirm === bs.month ? 'Replace? Tap again' : 'Use ' + pName + '\u2019s';
  copy.setAttribute('aria-label', matches ? mName + '\u2019s budgets match ' + pName + '\u2019s' : 'Use ' + pName + '\u2019s budgets for ' + mName);
}
// Left = pay coming in minus every budget going out
function refreshBudgetTotals() {
  var bs = budgetSheet, BO = monthBudgets(bs.month, 'out'), BIn = monthBudgets(bs.month, 'in');
  var inTot = Object.keys(BIn).reduce(function(t, c) { return t + BIn[c].amount; }, 0);
  var outTot = Object.keys(BO).reduce(function(t, c) { return t + BO[c].amount; }, 0);
  var left = Math.round((inTot - outTot) * 100) / 100;
  var el = $('#bt-left-m'); if (!el) return;
  el.textContent = inTot ? (left < 0 ? '−' : '') + wholeMoney(left) : '—';
  el.classList.toggle('bad', !!inTot && left < 0);
  renderBudgetCopy();
}
function budgetAddPicked() {
  var cat = $('#budget-add-cat').value, isNew = cat === '__new';
  $('#budget-add-name').hidden = !isNew;
  var sug = cat && !isNew ? budgetSuggestion(cat, 'out') : null;
  $('#budget-add-avg').textContent = !sug ? '' : sug.months.length === 1
    ? budgetMonthName(sug.months[0]) + (sug.months[0] === curMonthKey() ? ' so far ' : ' ') + wholeMoney(sug.avg)
    : 'Last ' + sug.months.length + ' months averaged ' + wholeMoney(sug.avg);
}
function saveMonthBudget(month, side, cat, amount, items) {
  var B = monthBudgets(month, side);
  if (amount == null) {
    delete B[cat];
    return queueBudget(sb.from('category_budgets').delete().eq('month', month).eq('direction', side).eq('category', cat));
  }
  var row = { month: month, category: cat, direction: side, kind: 'limit', amount: amount, updated_at: new Date().toISOString() };
  // A budget that's new this month starts with what was in it the last time it had one. Otherwise
  // what's in it is left alone.
  if (!B[cat] && side === 'out') {
    var from = itemsMonth(cat, month);
    row.items = items || (from && budgets[from].out[cat].items || []).filter(function(it) { return !it.stopped; });
  }
  B[cat] = { kind: 'limit', amount: amount, items: row.items || (B[cat] && B[cat].items) || [] };
  return queueBudget(sb.from('category_budgets').upsert(row, { onConflict: 'user_id,month,direction,category' }));
}
(function wireBudgetSheet() {
  var sheet = $('#budget-sheet');
  if (!sheet) return;
  function close() {
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    commitBudgetItem(true);
    budgetPage = null;
    sheet.classList.remove('visible'); sheet.setAttribute('aria-hidden', 'true');
    renderTransactionMonth(); renderUpcoming(cachedAccounts || []);
  }
  $('#budget-cancel').addEventListener('click', close);
  var table = $('#budget-table');
  function saved(r) { if (r && r.error) showToast('Couldn’t save'); }
  // An amount in the table: saved when you leave the box or press Enter
  table.addEventListener('change', function(e) {
    var inp = e.target.closest('input[data-cat]'); if (!inp) return;
    var bs = budgetSheet, side = inp.dataset.side, cat = inp.dataset.cat, B = monthBudgets(bs.month, side);
    var v = budgetParse(inp.value);
    if (v !== v) {   // NaN
      showToast('Enter an amount, or clear it to remove the budget');
      inp.value = B[cat] ? budgetAmtText(inp.dataset.biweekly ? B[cat].amount / 2 : B[cat].amount) : '';
      return;
    }
    if (v !== null && inp.dataset.biweekly) v = Math.round(v * 2 * 100) / 100;   // biweekly pay sets monthly
    if (v === null && side === 'out') { clearBudget(bs.month, cat); renderBudgetSheet(); return; }   // a cleared row leaves the table
    saveMonthBudget(bs.month, side, cat, v).then(saved);
    if (side === 'in' && cat === 'Income') {
      $('#bt-pay-m').value = v ? budgetAmtText(v) : '';
    } else if (v === null) {
      renderBudgetSheet();   // a cleared row leaves the table
      return;
    } else inp.value = budgetAmtText(v);
    refreshBudgetTotals();
  });
  table.addEventListener('keydown', function(e) { if (e.key === 'Enter' && e.target.matches('input')) { e.preventDefault(); e.target.blur(); } });
  table.addEventListener('click', function(e) {
    if (e.target.closest('#bt-add-open')) {
      sheet.querySelector('.budget-sheet').classList.add('adding');
      setTimeout(function() { $('#budget-add-amt').scrollIntoView({ block: 'nearest', behavior: 'smooth' }); var h = sheet.querySelector('.budget-add .picker-hit'); if (h) h.click(); }, 60);
      return;
    }
    var open = e.target.closest('[data-open]');
    if (open) showBudgetPage({ cat: open.dataset.open });
  });
  $('#budget-add-cat').addEventListener('change', function() {
    budgetAddPicked();
    if (this.value === '__new') $('#budget-add-name').focus();
    else if (this.value) $('#budget-add-amt').focus();
  });
  function addIt() {
    var bs = budgetSheet, sel = $('#budget-add-cat'), cat = sel.value;
    if (!cat) { sel.focus(); showToast('Choose a category'); return; }
    if (cat === '__new') {
      var nameInp = $('#budget-add-name'), name = nameInp.value.trim().slice(0, 40);
      if (!name) { nameInp.focus(); return; }
      var existing = allCategories().find(function(c) { return c.toLowerCase() === name.toLowerCase(); });
      cat = existing || name.charAt(0).toUpperCase() + name.slice(1);
      if (!existing) saveCatMap([{ source: cat, display: cat }]);
    }
    var v = budgetParse($('#budget-add-amt').value);
    if (v === null || v !== v) { $('#budget-add-amt').focus(); showToast('Enter a monthly amount'); return; }
    saveMonthBudget(bs.month, 'out', cat, v).then(saved);
    if (bs.order.indexOf(cat) < 0) bs.order.push(cat);
    $('#budget-add-amt').value = ''; $('#budget-add-name').value = ''; sel.value = '';
    sheet.querySelector('.budget-sheet').classList.remove('adding');
    renderBudgetSheet();
  }
  $('#budget-add-btn').addEventListener('click', addIt);
  $('#budget-add-amt').addEventListener('keydown', function(e) { if (e.key === 'Enter') { e.preventDefault(); addIt(); } });
  $('#budget-add-name').addEventListener('keydown', function(e) { if (e.key === 'Enter') { e.preventDefault(); $('#budget-add-amt').focus(); } });
  $('#budget-copy').addEventListener('click', function() {
    var bs = budgetSheet, prev = budgets[prevMonthKey(bs.month)] || {}, rows = [], btn = this;
    var cur = (monthBudgets(bs.month, 'out'), monthBudgets(bs.month, 'in'), budgets[bs.month]);
    var nCur = Object.keys(cur.out).length + Object.keys(cur.in).length;
    // This month already has budgets: ask once before replacing them
    if (nCur && btn.dataset.confirm !== bs.month) { btn.dataset.confirm = bs.month; renderBudgetSheet(); return; }
    btn.dataset.confirm = '';
    ['out', 'in'].forEach(function(side) {
      var P = prev[side] || {}, C = cur[side];
      // Make this month match last month exactly: drop the ones last month didn't have
      Object.keys(C).forEach(function(c) { if (!P[c]) saveMonthBudget(bs.month, side, c, null).then(function(r) { if (r.error) showToast('Couldn’t copy budgets'); }); });
      Object.keys(P).forEach(function(c) {
        var items = carriedItems(P[c].items);
        monthBudgets(bs.month, side)[c] = { kind: 'limit', amount: P[c].amount, items: items };
        rows.push({ month: bs.month, category: c, direction: side, kind: 'limit', amount: P[c].amount, items: items, updated_at: new Date().toISOString() });
      });
    });
    if (rows.length) queueBudget(sb.from('category_budgets').upsert(rows, { onConflict: 'user_id,month,direction,category' })).then(function(r) { if (r.error) showToast('Couldn’t copy budgets'); });
    var BO = monthBudgets(bs.month, 'out');
    bs.order = Object.keys(BO).sort(function(a, b) { return BO[b].amount - BO[a].amount || a.localeCompare(b); });
    renderBudgetSheet(); showToast('Copied ' + rows.length + ' budget' + (rows.length === 1 ? '' : 's'));
  });
})();

// ---- Divvy it up: what makes up a budget, each with an amount and when it's due
// Saved in category_budgets.items on that month's row:
//   { id, name, amount, every: 'month' | days between, start: 'YYYY-MM-DD' | null, show, added, paid: [dates], stopped? }
// It's a plan: never matched to transactions, and never counted in spending or Available.
var DAY_MS = 86400000;
function ymdDay(s) { var p = s.split('-'); return Date.UTC(+p[0], +p[1] - 1, +p[2]) / DAY_MS; }   // whole days, so clock changes can't shift a date
function dayYmd(n) { return new Date(n * DAY_MS).toISOString().slice(0, 10); }
function todayYmd() { return new Date().toLocaleDateString('en-CA'); }
function monthLastDay(m) { var p = m.split('-'); return new Date(Date.UTC(+p[0], +p[1], 0)).getUTCDate(); }
function nextMonthKey(m) { var p = m.split('-'); return new Date(Date.UTC(+p[0], +p[1], 1)).toISOString().slice(0, 7); }
// Every date an item falls on between two dates, both included. The 31st falls on a short month's last day.
function itemDates(it, from, to) {
  var out = [];
  if (!it.start || to < it.start) return out;
  if (from < it.start) from = it.start;
  if (it.every === 'month') {
    for (var m = from.slice(0, 7); m <= to.slice(0, 7); m = nextMonthKey(m)) {
      var d = m + '-' + String(Math.min(+it.start.slice(8), monthLastDay(m))).padStart(2, '0');
      if (d >= from && d <= to) out.push(d);
    }
    return out;
  }
  var s = ymdDay(it.start), end = ymdDay(to);
  for (var n = s + Math.ceil((ymdDay(from) - s) / it.every) * it.every; n <= end; n += it.every) out.push(dayYmd(n));
  return out;
}
function itemDatesIn(it, month) { return itemDates(it, month + '-01', month + '-' + monthLastDay(month)); }
// How many times it's due in a month. No date means once a month.
function itemTimes(it, month) { return it.start ? itemDatesIn(it, month).length : 1; }
function itemTotal(it, month) { return Math.round(it.amount * itemTimes(it, month) * 100) / 100; }
function itemsTotal(items, month) { return Math.round(items.reduce(function(t, it) { return t + itemTotal(it, month); }, 0) * 100) / 100; }
function itemNext(it) { return itemDates(it, todayYmd(), dayYmd(ymdDay(todayYmd()) + 400))[0] || null; }
// The items a category goes by in a month: that month's, or the last month that has a budget for it,
// so rent on the 1st still shows before the new month's budget is set up.
function itemsMonth(cat, month) {
  return Object.keys(budgets).filter(function(m) { return m <= month && budgets[m].out[cat]; }).sort().pop() || null;
}
function carriedItems(items) {
  return (items || []).map(function(it) { var c = Object.assign({}, it); delete c.stopped; return c; });
}
// Writes go out one at a time, so an item never reaches the server before the budget it's in
var budgetQueue = Promise.resolve();
function queueBudget(query) {
  var r = budgetQueue.then(function() { return query; }).catch(function(e) { return { error: e }; });
  budgetQueue = r;
  return r;
}
// What's saved is checked on the way in, so an odd value can't break a page or a date
function cleanItems(items) {
  var date = function(d) { return /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(d); };
  return (Array.isArray(items) ? items : []).filter(function(it) { return it && it.id && it.name && +it.amount > 0; }).map(function(it) {
    return Object.assign({}, it, { id: String(it.id), name: String(it.name), amount: +it.amount, every: it.every === 'month' ? 'month' : Math.max(1, Math.min(365, Math.round(+it.every) || 30)),
      start: date(it.start) ? it.start : null, added: date(it.added) ? it.added : '', paid: (Array.isArray(it.paid) ? it.paid : []).filter(date) });
  });
}
function saveItems(month, cat, items) {
  var b = monthBudgets(month, 'out')[cat];
  if (!b) return Promise.resolve({ error: new Error('No budget') });
  b.items = items;
  return queueBudget(sb.from('category_budgets').update({ items: items, updated_at: new Date().toISOString() }).eq('month', month).eq('direction', 'out').eq('category', cat));
}
function itemsSaved(r) { if (r && r.error) showToast('Couldn’t save that. Try again.'); }
// A cleared budget takes its bills out of Coming up too: without this, last month's would take over again
function stopEarlierItems(cat, month, stop) {
  var m = itemsMonth(cat, prevMonthKey(month)), items = m && monthBudgets(m, 'out')[cat].items;
  if (!items || !items.length) return;
  saveItems(m, cat, items.map(function(it) { var c = Object.assign({}, it); if (stop) c.stopped = true; else delete c.stopped; return c; })).then(itemsSaved);
}
// Clearing the amount removes the budget. If things were in it, they can be brought back.
function clearBudget(month, cat) {
  var had = monthBudgets(month, 'out')[cat], n = had && had.items ? had.items.length : 0;
  saveMonthBudget(month, 'out', cat, null).then(itemsSaved);
  stopEarlierItems(cat, month, true);
  if (n) showToast('Removed ' + cat + ' and what’s in it', { label: 'Undo', run: function() {
    saveMonthBudget(month, 'out', cat, had.amount, had.items).then(itemsSaved);
    stopEarlierItems(cat, month, false);
    if (budgetSheet.month === month && $('#budget-sheet').classList.contains('visible')) renderBudgetSheet();
    renderUpcoming(cachedAccounts || []);
  } });
}

// ---- Planned bills in Coming up
var PLANNED_DAYS = 7;   // shown a week ahead; card and loan payments wait until UPCOMING_DAYS
var PLANNED_KEEP = 3;   // days a planned bill stays after its date. Alenjo can't know if it was paid, so it never says overdue
function plannedBills() {
  var today = todayYmd(), t = ymdDay(today), from = dayYmd(t - PLANNED_KEEP), to = dayYmd(t + PLANNED_DAYS), cats = {}, out = [];
  Object.keys(budgets).forEach(function(m) { Object.keys(budgets[m].out).forEach(function(c) { cats[c] = true; }); });
  Object.keys(cats).forEach(function(cat) {
    var found = {};   // one line per item: the first date still to pay
    for (var m = from.slice(0, 7); m <= to.slice(0, 7); m = nextMonthKey(m)) {
      var src = itemsMonth(cat, m), last = m + '-' + monthLastDay(m);
      (src ? budgets[src].out[cat].items || [] : []).forEach(function(it) {
        if (!it.show || !it.start || it.stopped || found[it.id]) return;
        // Dates from before you added it don't count, and one that's due every few days moves on to the next
        var first = it.every !== 'month' && it.every <= PLANNED_KEEP ? today : from;
        if (it.added > first) first = it.added;
        if (m + '-01' > first) first = m + '-01';
        var due = itemDates(it, first, last < to ? last : to).filter(function(d) { return (it.paid || []).indexOf(d) < 0; })[0];
        if (due) found[it.id] = { planned: true, item: it, cat: cat, month: src, due: due, days: ymdDay(due) - t, amount: it.amount };
      });
    }
    Object.keys(found).forEach(function(id) { out.push(found[id]); });
  });
  return out;
}
function plannedWhen(days) { return days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : days > 0 ? 'In ' + days + ' days' : days === -1 ? 'Due yesterday' : 'Due ' + -days + ' days ago'; }
function markPlanned(month, cat, id, due, paid) {
  var b = monthBudgets(month, 'out')[cat], old = dayYmd(ymdDay(todayYmd()) - 60);
  if (!b) return;
  saveItems(month, cat, (b.items || []).map(function(it) {
    if (it.id !== id) return it;
    var dates = (it.paid || []).filter(function(d) { return d !== due && d > old; });
    return Object.assign({}, it, { paid: paid ? dates.concat(due) : dates });
  })).then(itemsSaved);
  renderUpcoming(cachedAccounts || []);
}
$('#list-upcoming').addEventListener('click', function(e) {
  var row = e.target.closest('.up-planned'), b = e.target.closest('button');
  if (!row || !b) return;
  var d = Object.assign({}, row.dataset);   // a copy: once it's paid, the row on screen is reused for the next bill
  if (!b.classList.contains('up-pay')) { openBudgetItem(d.month, d.cat, d.item); return; }
  var name = row.querySelector('.account-name').textContent;
  markPlanned(d.month, d.cat, d.item, d.due, true);
  showToast(name + ' marked paid', { label: 'Undo', run: function() { markPlanned(d.month, d.cat, d.item, d.due, false); } });
});

// ---- The two pages inside the Budgets sheet: what's in one budget, and one thing in it
var budgetPage = null;   // { cat, item: the draft being edited or null, isNew, custom, view: month on the calendar, direct: opened from Coming up }
var GO_SVG = '<svg class="txs-go" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';
function shortYmd(s) { return MONTH_SHORT[+s.slice(5, 7) - 1] + ' ' + +s.slice(8) + (s.slice(0, 4) !== todayYmd().slice(0, 4) && Math.abs(ymdDay(s) - ymdDay(todayYmd())) > 200 ? ', ' + +s.slice(0, 4) : ''); }
function ordinal(n) { var t = n % 100; return n + (t > 10 && t < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'); }
function itemWhen(it) {
  if (!it.start) return 'No date';
  var next = itemNext(it);
  if (it.every === 'month') return it.start > todayYmd() ? 'Monthly, starts ' + shortYmd(it.start) : 'Monthly on the ' + ordinal(+it.start.slice(8));
  return (it.every === 1 ? 'Every day' : it.every === 7 ? 'Weekly' : it.every === 14 ? 'Every 2 weeks' : 'Every ' + it.every + ' days') + (next ? ', next ' + shortYmd(next) : '');
}
function showBudgetPage(page) {
  budgetPage = page;
  $('#budget-main').hidden = !!page; $('#budget-page').hidden = !page;
  $('#budget-sheet .budget-sheet').classList.toggle('paged', !!page);
  if (page) { renderBudgetPage(); $('#budget-sheet .budget-sheet').scrollTop = 0; $(page.item ? '#budget-item-cancel' : '#budget-back').focus({ preventScroll: true }); }
}
function openBudgetItem(month, cat, id) {
  var b = monthBudgets(month, 'out')[cat], it = b && (b.items || []).find(function(x) { return x.id === id; });
  if (!it) return;
  openBudgetSheet('out', null, month);
  showBudgetPage(itemPage(cat, it, true));
}
function itemPage(cat, it, direct) {
  return { cat: cat, item: Object.assign({}, it), isNew: false, custom: it.every !== 'month' && it.every !== 7 && it.every !== 14, view: budgetSheet.month, direct: direct };
}
function renderBudgetPage() {
  var p = budgetPage;
  $('#budget-page-title').textContent = p.item ? (p.isNew ? 'Add to ' + p.cat : p.item.name) : p.cat;
  $('#budget-remove').hidden = !p.item || p.isNew;
  // An item has a Cancel instead of the back arrow, so it's clear that leaving that way saves nothing
  $('#budget-back').hidden = !!p.item; $('#budget-item-cancel').hidden = !p.item; $('#budget-left').hidden = !p.item;
  $('#budget-page-done').textContent = p.isNew ? 'Add' : 'Done';
  if (p.item) renderBudgetItem(); else renderBudgetCat();
}
function renderBudgetCat() {
  var cat = budgetPage.cat, month = budgetSheet.month, b = monthBudgets(month, 'out')[cat], items = b.items || [];
  var rest = Math.round((b.amount - itemsTotal(items, month)) * 100) / 100;
  var varies = items.some(function(it) { return it.start && it.every !== 'month'; });
  var html = '<div class="bp-hero"><label class="part-amt">$<span class="part-amt-box"><span class="bp-size" aria-hidden="true">' + budgetAmtText(b.amount) + '</span>' +
    '<input id="bp-amount" inputmode="decimal" autocomplete="off" enterkeyhint="done" aria-label="' + esc(cat) + ' budget" value="' + budgetAmtText(b.amount) + '"></span></label>' +
    '<small>' + (varies ? 'in ' + budgetMonthName(month) : 'a month') + '</small></div><div class="txs-group">';
  items.forEach(function(it) {
    var n = itemTimes(it, month);
    html += '<button type="button" class="txs-row" data-item="' + esc(it.id) + '"><span class="txs-choice-text">' + esc(it.name) + '<small>' + itemWhen(it) + '</small></span>' +
      '<span class="bp-amt">$' + budgetAmtText(itemTotal(it, month)) + (it.start && (it.every !== 'month' || !n) ? '<small>' + (n ? n + ' × $' + budgetAmtText(it.amount) : 'none in ' + budgetMonthName(month).slice(0, 3)) + '</small>' : '') + '</span>' + GO_SVG + '</button>';
  });
  if (items.length && rest > 0) html += '<div class="txs-row bp-rest"><span class="txs-choice-text">Everything else</span><span class="bp-amt">$' + budgetAmtText(rest) + '</span></div>';
  html += '<button type="button" class="txs-row bp-add" id="bp-add">' + (items.length ? '+ Add another' : '+ Add what’s in this') + '</button></div>';
  if (rest < 0) html += '<div class="bp-over"><span>This adds up to <b>$' + budgetAmtText(-rest) + ' more</b> than your budget.</span><button type="button" class="act-pill" id="bp-raise">Make it $' + budgetAmtText(b.amount - rest) + '</button></div>';
  else if (!items.length) html += '<p class="txs-hint">Only if it helps. Add the things that make up this budget, each with its own date. Anything you don’t add still counts.</p>';
  $('#budget-page-body').innerHTML = html;
}
function renderBudgetItem() {
  var it = budgetPage.item, seg = it.every === 'month' ? 'month' : budgetPage.custom ? 'x' : String(it.every);
  $('#budget-page-body').innerHTML =
    '<div class="txs-group"><label class="txs-row txs-field"><span class="txs-label">Name</span><input class="bp-input" id="bp-name" maxlength="40" autocomplete="off" enterkeyhint="next" placeholder="Netflix, rent…" value="' + esc(it.name) + '"></label>' +
    '<label class="txs-row txs-field"><span class="txs-label">Amount<small>Just your part. A guess is fine</small></span><span class="bp-money">$<input class="bp-input" id="bp-each" inputmode="decimal" autocomplete="off" enterkeyhint="done" placeholder="0" value="' + (it.amount ? budgetAmtText(it.amount) : '') + '"></span></label></div>' +
    '<div class="txs-seg" role="group" aria-label="How often">' + [['month', 'Monthly'], ['7', 'Weekly'], ['14', 'Biweekly'], ['x', 'X days']].map(function(s) {
      return '<button type="button" data-every="' + s[0] + '" aria-pressed="' + (s[0] === seg) + '">' + s[1] + '</button>'; }).join('') + '</div>' +
    (seg === 'x' ? '<div class="txs-group"><div class="txs-row"><span class="txs-choice-text">Every</span><span class="bp-step"><button type="button" data-step="-1" aria-label="Fewer days">−</button>' +
      '<input id="bp-days" inputmode="numeric" maxlength="3" autocomplete="off" enterkeyhint="done" aria-label="Days between" value="' + it.every + '"><button type="button" data-step="1" aria-label="More days">+</button></span><span id="bp-days-word"></span></div></div>' : '') +
    '<div class="bp-cal" id="bp-cal"></div>' +
    '<div class="txs-group"><label class="txs-row txs-field"><span class="txs-choice-text">Show in Coming up<small id="bp-show-sub"></small></span><input type="checkbox" class="set-switch" role="switch" id="bp-show"></label></div>';
  renderBudgetCal();
}
// Under the title, above the keyboard: what's left of the budget once this item is counted
function renderBudgetLeft() {
  var p = budgetPage, b = monthBudgets(budgetSheet.month, 'out')[p.cat], el = $('#budget-left');
  if (!b) return;
  var others = itemsTotal((b.items || []).filter(function(x) { return x.id !== p.item.id; }), budgetSheet.month);
  var left = Math.round((b.amount - others - (p.item.amount ? itemTotal(p.item, budgetSheet.month) : 0)) * 100) / 100;
  el.classList.toggle('is-over', left < 0);
  el.innerHTML = '<b>$' + budgetAmtText(Math.abs(left)) + '</b> ' + (left < 0 ? 'over your' : 'left of') + ' $' + budgetAmtText(b.amount);
}
// The calendar picks the first date, and shows every date after it
function renderBudgetCal() {
  renderBudgetLeft();
  var it = budgetPage.item, view = budgetPage.view, last = monthLastDay(view), on = {}, p = view.split('-'), mName = MONTH_LONG[+p[1] - 1];
  var dates = itemDatesIn(it, view);
  dates.forEach(function(d) { on[d] = true; });
  var arrow = function(step, label, path) { return '<button type="button" data-cal="' + step + '" aria-label="' + label + '"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + path + '"/></svg></button>'; };
  var html = '<div class="bp-cal-head">' + arrow(-1, 'Earlier month', 'M15 18l-6-6 6-6') + '<span>' + mName + ' ' + +p[0] + '</span>' + arrow(1, 'Later month', 'M9 6l6 6-6 6') + '</div><div class="bp-cal-grid">' +
    'SMTWTFS'.split('').map(function(d) { return '<small aria-hidden="true">' + d + '</small>'; }).join('');
  for (var i = new Date(Date.UTC(+p[0], +p[1] - 1, 1)).getUTCDay(); i > 0; i--) html += '<span></span>';
  for (var d = 1; d <= last; d++) {
    var ymd = view + '-' + String(d).padStart(2, '0'), first = ymd === it.start;
    html += '<button type="button" data-day="' + esc(ymd) + '" class="' + (first ? 'is-first' : on[ymd] ? 'is-repeat' : '') + '" aria-pressed="' + first + '" aria-label="' + mName + ' ' + d + (on[ymd] && !first ? ', repeats' : '') + '"><i>' + d + '</i></button>';
  }
  var note = 'Tap the first day it’s due, or leave it blank';
  if (it.start) {
    var day = +it.start.slice(8), wd = new Date(ymdDay(it.start) * DAY_MS).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
    note = 'Starting <b>' + shortYmd(it.start) + '</b>, then ' + (it.every === 'month' ? 'the ' + ordinal(day) + ' of every month' + (day > 28 ? ', or its last day' : '')
      : it.every === 1 ? 'every day' : it.every === 7 ? 'every ' + wd : it.every === 14 ? 'every other ' + wd : 'every ' + it.every + ' days');
    if (it.every !== 'month' && dates.length) note += '<br>' + dates.length + (dates.length === 1 ? ' time' : ' times') + ' in ' + mName + (it.amount ? ', <b>$' + budgetAmtText(it.amount * dates.length) + '</b>' : '');
  }
  $('#bp-cal').innerHTML = html + '</div><p aria-live="polite">' + note + '</p>';
  var sw = $('#bp-show');
  sw.disabled = !it.start; sw.checked = !!it.start && it.show;
  $('#bp-show-sub').textContent = it.start ? 'From ' + PLANNED_DAYS + ' days before' : 'Pick a day first';
  var word = $('#bp-days-word'); if (word) word.textContent = it.every === 1 ? 'day' : 'days';
}
// Takes in what's typed on the item page
function readBudgetItem() {
  var it = budgetPage.item, days = $('#bp-days');
  it.name = $('#bp-name').value.trim().slice(0, 40);
  it.amount = budgetParse($('#bp-each').value);
  if (days && budgetPage.custom) it.every = Math.max(1, Math.min(365, parseInt(days.value, 10) || 1));
}
// Saves the item being edited. False if it needs fixing first.
function commitBudgetItem(quiet) {
  var p = budgetPage;
  if (!p || !p.item) return true;
  readBudgetItem();
  var it = p.item, items = (monthBudgets(budgetSheet.month, 'out')[p.cat] || {}).items || [];
  if (p.isNew && !it.name && it.amount === null) return true;   // nothing typed: nothing to add
  if (quiet && (!it.name || !it.amount)) return true;   // tapped outside with it half filled in: same as Cancel
  if (!it.name) { showToast('Give it a name'); $('#bp-name').focus(); return false; }
  if (it.amount === null || it.amount !== it.amount) { showToast('Enter an amount'); $('#bp-each').focus(); return false; }
  var old = items.find(function(x) { return x.id === it.id; });
  if (old && JSON.stringify(old) === JSON.stringify(it)) return true;
  // New dates start from today: what was due before isn't suddenly waiting to be paid
  if (!old || old.start !== it.start || old.every !== it.every) it.added = todayYmd();
  saveItems(budgetSheet.month, p.cat, old ? items.map(function(x) { return x.id === it.id ? it : x; }) : items.concat(it)).then(itemsSaved);
  return true;
}
// Back one step: from an item to its budget, from a budget to the list. Opened from Coming up, it closes.
function leaveBudgetPage() {
  var p = budgetPage;
  if (!commitBudgetItem()) return;
  if (p.direct) { budgetPage = null; $('#budget-cancel').click(); return; }
  if (p.item) showBudgetPage({ cat: p.cat }); else { showBudgetPage(null); renderBudgetSheet(); }
}
(function wireBudgetPage() {
  var body = $('#budget-page-body');
  $('#budget-back').addEventListener('click', leaveBudgetPage);
  $('#budget-page-done').addEventListener('click', leaveBudgetPage);
  $('#budget-item-cancel').addEventListener('click', function() {
    var p = budgetPage;
    if (p.direct) { budgetPage = null; $('#budget-cancel').click(); } else showBudgetPage({ cat: p.cat });
  });
  $('#budget-remove').addEventListener('click', function() {
    var p = budgetPage, cat = p.cat, month = budgetSheet.month, before = monthBudgets(month, 'out')[cat].items || [], name = p.item.name || 'Item';
    saveItems(month, cat, before.filter(function(x) { return x.id !== p.item.id; })).then(itemsSaved);
    if (p.direct) { budgetPage = null; $('#budget-cancel').click(); } else showBudgetPage({ cat: cat });
    showToast(name + ' removed', { label: 'Undo', run: function() {
      saveItems(month, cat, before).then(itemsSaved);
      if (budgetPage && !budgetPage.item && budgetPage.cat === cat && budgetSheet.month === month) renderBudgetPage();
      else if (!budgetPage && $('#budget-sheet').classList.contains('visible')) renderBudgetSheet();
      renderUpcoming(cachedAccounts || []);
    } });
  });
  body.addEventListener('click', function(e) {
    var b = e.target.closest('button'), p = budgetPage;
    if (!b || !p) return;
    if (!p.item) {
      var month = budgetSheet.month, items = monthBudgets(month, 'out')[p.cat].items || [];
      if (b.id === 'bp-add') {
        showBudgetPage({ cat: p.cat, isNew: true, view: month, item: { id: crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random().toString(36).slice(2), name: '', amount: null, every: 'month', start: null, show: true, added: todayYmd(), paid: [] } });
        $('#bp-name').focus();
      } else if (b.id === 'bp-raise') { saveMonthBudget(month, 'out', p.cat, itemsTotal(items, month)).then(itemsSaved); renderBudgetPage(); }
      else if (b.dataset.item) showBudgetPage(itemPage(p.cat, items.find(function(x) { return x.id === b.dataset.item; })));
      return;
    }
    readBudgetItem();
    if (b.dataset.every) {
      p.custom = b.dataset.every === 'x';
      p.item.every = b.dataset.every === 'month' ? 'month' : p.custom ? (p.item.every === 'month' ? 30 : p.item.every) : +b.dataset.every;
      if (p.item.amount !== p.item.amount) p.item.amount = null;
      renderBudgetItem();
      body.querySelector('[data-every="' + b.dataset.every + '"]').focus({ preventScroll: true });
      return;
    }
    if (b.dataset.step) { p.item.every = Math.max(1, Math.min(365, p.item.every + +b.dataset.step)); $('#bp-days').value = p.item.every; }
    if (b.dataset.cal) { p.view = +b.dataset.cal > 0 ? nextMonthKey(p.view) : prevMonthKey(p.view); }
    if (b.dataset.day) p.item.start = p.item.start === b.dataset.day ? null : b.dataset.day;   // a second tap clears it
    renderBudgetCal();
    var again = b.dataset.cal ? '[data-cal="' + b.dataset.cal + '"]' : b.dataset.day ? '[data-day="' + b.dataset.day + '"]' : '';
    if (again) body.querySelector(again).focus({ preventScroll: true });
  });
  body.addEventListener('input', function(e) {
    if (e.target.id === 'bp-amount') body.querySelector('.bp-size').textContent = e.target.value || '0';
    if (e.target.id === 'bp-each' || e.target.id === 'bp-days') { readBudgetItem(); renderBudgetCal(); }
  });
  body.addEventListener('change', function(e) {
    var p = budgetPage;
    if (!p) return;
    if (e.target.id === 'bp-show') p.item.show = e.target.checked;
    if (e.target.id === 'bp-days') e.target.value = p.item.every;
    if (e.target.id !== 'bp-amount') return;
    var v = budgetParse(e.target.value);
    if (v === null || v !== v) showToast('Enter a monthly amount');
    else saveMonthBudget(budgetSheet.month, 'out', p.cat, v).then(itemsSaved);
    renderBudgetPage();
  });
  body.addEventListener('keydown', function(e) {
    if (e.key !== 'Enter' || !e.target.matches('input:not([type="checkbox"])')) return;
    e.preventDefault();
    if (e.target.id === 'bp-name') $('#bp-each').focus(); else e.target.blur();
  });
})();

// Remove a connection's accounts and transactions from what's on screen
function dropItemLocally(itemId) {
  var gone = {};
  cachedAccounts.forEach(function(a) { if (a.plaid_item_id === itemId && a.plaid_account_id) gone[a.plaid_account_id] = true; });
  cachedAccounts = cachedAccounts.filter(function(a) { return a.plaid_item_id !== itemId; });
  if (txData && txData.length) {
    txData = txData.filter(function(t) { return t.plaid_item_id !== itemId && !gone[t.plaid_account_id]; });
    var cf = $('#tx-card-filter');
    if (cf) Array.prototype.slice.call(cf.options).forEach(function(o) { if (gone[o.value]) o.remove(); });
  }
}

// Just added an account after your first connection: ask where it should start counting.
// In your first 30 days (still setting up) All history is recommended; after that, From today,
// with a warning on All history. Until you answer, the recommended choice applies, and the
// question comes back next time you open the app.
var historyAsk = null;
function askCountHistory() {
  if (!cachedAccounts || historyAsk || demoOn()) return;
  var fresh = cachedAccounts.filter(function(a) { return a.count_choice_pending && a.added_later && !a.closed_at; });
  if (!fresh.length) return;
  historyAsk = fresh;
  var a0 = fresh[0], added = accountAddedDay(a0), setup = !a0.count_from;
  var names = fresh.map(function(a) { return (a.nickname || a.name || 'Account') + (a.mask ? ' ' + shownMask(a.mask) : ''); });
  var insts = fresh.map(function(a) { return a.institution || 'your bank'; }).filter(function(v, i, arr) { return arr.indexOf(v) === i; });
  $('#history-title').textContent = 'Where should ' + (fresh.length === 1 ? names[0] : 'these accounts') + ' start?';
  $('#history-lead').textContent = (fresh.length > 1 ? names.join(', ') + '. ' : '') + insts.join(' and ') + ' sent past transactions. Pick the day ' +
    (fresh.length === 1 ? 'it starts' : 'they start') + ' counting in your totals.';
  var from = allHistoryFrom(added), lastPast = new Date(added.slice(0, 8) + '01T12:00:00'); lastPast.setDate(0);
  $('#history-day-sub').textContent = 'Counts from ' + longDay(added) + '. Nothing before it.';
  var monthBtn = $('#history-sheet [data-count="month"]');
  monthBtn.hidden = added.slice(8) === '01';
  $('#history-month-sub').textContent = 'Counts from ' + longDay(added.slice(0, 8) + '01') + ', so this month is complete. Earlier months stay the same.';
  $('#history-all-sub').textContent = from.slice(0, 7) < added.slice(0, 7)
    ? 'Adds its purchases to ' + monthYear(from) + (monthYear(from) !== monthYear(nyDay(lastPast)) ? ' – ' + monthYear(nyDay(lastPast)) : '') + ' too.'
    : 'Counts everything it sent.';
  $('#history-all-warn').hidden = setup;
  var rec = setup ? 'all' : 'day';
  document.querySelectorAll('#history-sheet [data-count]').forEach(function(b) {
    b.classList.toggle('is-rec', b.dataset.count === rec);
    b.querySelector('.history-rec').hidden = b.dataset.count !== rec;
  });
  var s = $('#history-sheet'); s.classList.add('visible'); s.setAttribute('aria-hidden', 'false');
}
(function wireHistoryAsk() {
  var s = $('#history-sheet');
  document.querySelectorAll('#history-sheet [data-count]').forEach(function(b) {
    b.addEventListener('click', function() {
      var list = historyAsk || [];
      s.classList.remove('visible'); s.setAttribute('aria-hidden', 'true'); historyAsk = null;
      list.forEach(function(a) { saveCountFrom(a, countFromFor(a, b.dataset.count)); });
      if (applyCountFrom()) refreshAfterCount();
      showToast(b.dataset.count === 'all' ? 'Counting all history' : 'Counting from ' + longDay(countFromFor(list[0], b.dataset.count)));
    });
  });
})();

// Closed accounts: delete their saved history later
(function wirePurge() {
  var sheet = $('#purge-sheet'), btn = $('#purge-confirm'), itemId = null;
  function close() { sheet.classList.remove('visible'); sheet.setAttribute('aria-hidden', 'true'); itemId = null; btn.disabled = false; btn.textContent = 'Delete history'; }
  document.addEventListener('click', function(e) {
    var b = e.target.closest('[data-purge]');
    if (!b) return;
    itemId = b.dataset.purge;
    var g = cachedAccounts.filter(function(a) { return a.plaid_item_id === itemId; });
    var accIds = {}; g.forEach(function(a) { if (a.plaid_account_id) accIds[a.plaid_account_id] = true; });
    var n = txData ? txData.filter(function(t) { return t.plaid_item_id === itemId || accIds[t.plaid_account_id]; }).length : 0;
    $('#purge-title').textContent = 'Delete ' + ((g[0] && g[0].institution) || 'this') + ' history?';
    $('#purge-lead').textContent = 'Deletes ' + (g.length === 1 ? 'this closed account' : 'these ' + g.length + ' closed accounts') + (n ? ', ' + n + ' transaction' + (n === 1 ? '' : 's') : '') + ' and your notes and splits on them. Can’t be undone.';
    sheet.classList.add('visible'); sheet.setAttribute('aria-hidden', 'false');
  });
  $('#purge-cancel').addEventListener('click', close);
  btn.addEventListener('click', async function() {
    if (!itemId) return;
    var id = itemId; btn.disabled = true; btn.textContent = 'Deleting…';
    try {
      var session = (await sb.auth.getSession()).data.session;
      var res = await fetch(SUPABASE_URL + '/functions/v1/cleanup-items', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + session.access_token, 'apikey': SUPABASE_ANON_KEY },
        body: JSON.stringify({ purge_item_id: id })
      });
      var data = await res.json();
      if (!data.purged) throw new Error('failed');
      dropItemLocally(id);
      renderAccounts(cachedAccounts);
      if (txData && txData.length) renderTransactionMonth();
      close(); showToast('History deleted');
    } catch (e2) { btn.disabled = false; btn.textContent = 'Delete history'; showToast('Couldn’t delete. Try again.'); }
  });
})();

async function finishAddAccounts(itemId, headers) {
  showLoading(true);
  var old = takeReplacing(itemId);
  try {
    var res = await fetch(SUPABASE_URL + '/functions/v1/plaid-link', {
      method: 'POST',
      headers: headers,
      body: JSON.stringify({ action: 'sync_added_accounts', item_id: itemId })
    });
    var added = res.ok ? (await res.json()).added : null;
    if (added == null) throw new Error('status ' + res.status);
    clearItemNotice(itemId, headers);
    await loadAccounts();
    await loadItemHealth();
    // Replacing one that stopped updating: the old one leaves Home only once a new one is really here
    if (old) {
      if (!added) showToast('No new ' + (old.type === 'credit' ? 'card' : 'account') + ' was added');
      else if (await hideStoppedAccount(old)) showToast('Added. The old one is off Home.');
    } else showToast('Card added');
  } catch (err) {
    console.error('sync_added_accounts failed:', err);
    showError('Card linked but we couldn\'t finish syncing. Pull to refresh.');
  }
  showLoading(false);
}
// + Add card to an existing institution (Plaid update mode with account selection)
document.addEventListener('click', function(e) {
  var btn = e.target.closest('.btn-add-card-inst');
  if (btn) openAddAccounts(btn.dataset.item, btn, null);
});
// replacing: the account that stopped updating, when this is for its replacement
async function openAddAccounts(itemId, btn, replacing) {
  setReplacing(replacing);
  var originalText = btn ? btn.textContent : '';
  var busy = function(on) {
    if (!btn) { showLoading(on); return; }
    btn.disabled = on;
    btn.textContent = on ? 'Opening...' : originalText;
  };
  busy(true);

  try {
    var sessionResult = await sb.auth.getSession();
    var session = sessionResult.data.session;
    var headers = {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer ' + session.access_token,
      'apikey': SUPABASE_ANON_KEY
    };

    var res = await fetch(SUPABASE_URL + '/functions/v1/plaid-link', {
      method: 'POST',
      headers: headers,
      body: JSON.stringify({ action: 'create_add_accounts_token', item_id: itemId })
    });
    var data = await res.json();

    if (!res.ok || !data.link_token) {
      showError('Could not start add-card flow. ' + (data.detail || data.error || 'Check your connection and try again.'));
      busy(false);
      setReplacing(null);
      return;
    }

    busy(false);

    var handler = plaidCreate({
      token: data.link_token,
      onSuccess: function() { return finishAddAccounts(itemId, headers); },
      onExit: function(err) {
        setReplacing(null);
        if (err) showError('Add card failed: ' + (err.display_message || err.error_message || 'Try again.'));
      }
    });

    handler.open();
  } catch (err) {
    showError('Could not start add-card flow. ' + err.message);
    busy(false);
    setReplacing(null);
  }
}

// ============================================
// INVESTMENT HOLDINGS
// ============================================
var cachedHoldings = null;
var cachedLiabilities = null;

async function loadHoldings() {
  var result = await sb.rpc('get_user_holdings');
  if (result.error) {
    console.error('Holdings load error:', result.error);
    return;
  }
  cachedHoldings = result.data || [];
}

async function loadLiabilities() {
  var result = await sb.rpc('get_user_liabilities');
  if (result.error) {
    console.error('Liabilities load error:', result.error);
    return;
  }
  cachedLiabilities = result.data || [];
}


// Update a list in place instead of rebuilding it: cards that didn't change keep the same
// elements, so their card art and logos don't blink when balances refresh (on open, after a
// sync, on returning to the app). Only the parts whose text or attributes changed are touched.
// Logos that fail to load are removed (so the letter shows). One listener for the whole page
// instead of inline onerror="" attributes, which the Content-Security-Policy blocks.
document.addEventListener('error', function(e) {
  var t = e.target;
  if (t && t.tagName === 'IMG' && t.hasAttribute('data-hide-broken')) t.remove();
}, true);

function morphInto(parent, html) {
  var t = document.createElement('template');
  t.innerHTML = html;
  morphChildren(parent, t.content);
}
function morphChildren(oldP, newP) {
  var oldKids = Array.prototype.slice.call(oldP.childNodes), newKids = Array.prototype.slice.call(newP.childNodes);
  newKids.forEach(function(n, i) {
    var o = oldKids[i];
    if (!o) { oldP.appendChild(n); return; }
    var sameKind = o.nodeType === n.nodeType && o.nodeName === n.nodeName &&
      (o.nodeType !== 1 || o.getAttribute('data-id') === n.getAttribute('data-id'));
    if (!sameKind) { oldP.replaceChild(n, o); return; }
    if (o.nodeType !== 1) { if (o.nodeValue !== n.nodeValue) o.nodeValue = n.nodeValue; return; }
    morphEl(o, n);
  });
  for (var j = oldKids.length - 1; j >= newKids.length; j--) oldP.removeChild(oldKids[j]);
}
function morphEl(o, n) {
  if (o.isEqualNode(n)) return;
  if (o._anim) { morphChildren(o, n); return; } // Details opening or closing: leave open/class alone until it lands
  Array.prototype.forEach.call(n.attributes, function(a) { if (o.getAttribute(a.name) !== a.value) o.setAttribute(a.name, a.value); });
  Array.prototype.slice.call(o.attributes).forEach(function(a) { if (!n.hasAttribute(a.name)) o.removeAttribute(a.name); });
  if (o.tagName === 'INPUT') { o.checked = n.checked; if (document.activeElement !== o) o.value = n.value; }
  morphChildren(o, n);
}

// Accounts sit side by side in a swipe row, one card at a time, with page dots under it.
// A card's Details open on the card itself; a tap anywhere else opens the account sheet.
function renderSection(listEl, items, type) {
  // Your own order first (Settings → Accounts), then largest balance first
  var sorted = items.slice().sort(function(a, b) {
    var oa = a.sort_order == null ? 1e9 : a.sort_order, ob = b.sort_order == null ? 1e9 : b.sort_order;
    if (oa !== ob) return oa - ob;
    return Math.abs(getDisplayBalance(b, type).amount) - Math.abs(getDisplayBalance(a, type).amount);
  });
  morphInto(listEl, sorted.map(function(a) { return accountCard(a, type); }).join(''));
  syncCardDots(listEl);
  if (!listEl._dotsWired) {
    listEl._dotsWired = true;
    var ticking = false;
    listEl.addEventListener('scroll', function() {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(function() { syncCardDots(listEl); ticking = false; });
    }, { passive: true });
  }
  wireCarouselHeight(listEl);
}
// Page dots under a row of cards, on the card you're looking at
function syncCardDots(listEl) {
  var n = listEl.children.length, clip = listEl.parentElement, dots = clip.nextElementSibling;
  if (!dots) {
    dots = document.createElement('div');
    dots.className = 'card-dots'; dots.setAttribute('aria-hidden', 'true');
    clip.after(dots);
  }
  dots.hidden = n < 2;
  if (dots.children.length !== n) dots.innerHTML = new Array(n + 1).join('<i></i>');
  var at = Math.round(listEl.scrollLeft / (listEl.clientWidth || 1));
  for (var i = 0; i < n; i++) dots.children[i].classList.toggle('on', i === at);
}

// From Coming up to the card it's about: the page glides to that section while its row swipes
// to the card, then the card lights up for a moment. Touching the screen stops it.
function goToCard(id, fromKeys) {
  var card = document.querySelector('#tab-snapshot .acct-card[data-id="' + CSS.escape(id) + '"]');
  if (!card) return;
  var tab = card.closest('.tab-content'), list = card.closest('.card-row'), section = card.closest('.account-section');
  var scroller = tab.scrollHeight > tab.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(tab).overflowY) ? tab : document.scrollingElement;
  var viewTop = scroller === tab ? tab.getBoundingClientRect().top : 0;
  var fromY = scroller.scrollTop, fromX = list.scrollLeft;
  var toX = carouselWide.matches ? fromX : Array.prototype.indexOf.call(list.children, card) * list.clientWidth;
  // On a laptop the cards are all on screen side by side, so aim for the card itself
  var aim = carouselWide.matches ? card : section;
  var toY = Math.max(0, Math.min(scroller.scrollHeight - scroller.clientHeight, fromY + aim.getBoundingClientRect().top - viewTop - 72));
  var show = function() {
    card.classList.remove('is-found'); void card.offsetWidth; card.classList.add('is-found');
    var btn = card.querySelector('.acct-card-top'); if (btn && fromKeys) btn.focus({ preventScroll: true });
  };
  if (goToCard.stop) goToCard.stop();
  if (reduceMotion.matches) { scroller.scrollTop = toY; list.scrollLeft = toX; show(); return; }
  var ms = Math.min(1300, 750 + Math.abs(toY - fromY) * 0.5), start = null, frame = 0, events = ['touchstart', 'wheel', 'keydown'];
  // Snapping fights a scroll that moves a little at a time, so it's off until the card lands
  list.style.scrollSnapType = 'none';
  var end = goToCard.stop = function() {
    cancelAnimationFrame(frame);
    events.forEach(function(n) { window.removeEventListener(n, end); });
    list.style.scrollSnapType = '';
    goToCard.stop = null;
  };
  events.forEach(function(n) { window.addEventListener(n, end, { passive: true }); });
  frame = requestAnimationFrame(function step(now) {
    if (start === null) start = now;
    var t = Math.min(1, (now - start) / ms), ease = function(p) { return p < 0.5 ? 4 * p * p * p : 1 - Math.pow(2 - 2 * p, 3) / 2; };
    scroller.scrollTop = fromY + (toY - fromY) * ease(t);
    // The swipe starts once the section is coming into view
    list.scrollLeft = fromX + (toX - fromX) * ease(Math.max(0, Math.min(1, (t - 0.4) / 0.6)));
    if (t < 1) { frame = requestAnimationFrame(step); return; }
    end(); show();
  });
}

// The swipe row is as tall as the card you're on, not the tallest card in it.
// The row itself (.card-row) is never resized: changing a scroll-snap container's size
// mid-swipe makes iOS drop the snap and leave you stuck between two cards. Instead the row
// sits in a clip (.account-clip) whose height we set, so only what's under it moves.
// While you swipe, the clip blends between the two cards in view (eased, so it starts and
// lands softly) and a short fade hides the edge of a taller card that's still coming in.
var carouselWide = window.matchMedia('(min-width: 900px)');
var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
var CARD_EASE = 'cubic-bezier(0.33, 0, 0.2, 1)', CARD_MS = 520;
function carouselClip(listEl) {
  var c = listEl.parentElement;
  return c && c.classList.contains('account-clip') ? c : null;
}
function resetCarouselClip(clip) {
  clip.classList.remove('h-anim');
  clip.style.height = '';
  clip.style.removeProperty('--clip-fade');
  clip._fitted = false;
}
function fitCarouselHeight(listEl, ease) {
  var clip = carouselClip(listEl);
  if (!clip) return;
  var cards = listEl.children, w = listEl.clientWidth;
  if (carouselWide.matches || cards.length < 2 || !w) { resetCarouselClip(clip); return; }
  var pos = Math.max(0, Math.min(cards.length - 1, listEl.scrollLeft / w));
  var i = Math.floor(pos), f = pos - i;
  if (f < 0.004) f = 0; else if (f > 0.996) { i++; f = 0; }
  i = Math.min(i, cards.length - 1);
  var a = cards[i].offsetHeight, b = cards[Math.min(i + 1, cards.length - 1)].offsetHeight || a;
  // Hidden tab: nothing to measure yet; the observer runs again once it shows
  if (!a) { resetCarouselClip(clip); return; }
  if (listEl._padY == null) { var cs = getComputedStyle(listEl); listEl._padY = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom); }
  var e = f * f * (3 - 2 * f);
  var inner = a + (b - a) * e;
  var h = Math.round(inner + listEl._padY);
  // Fade only what's being cut off, and never far enough up to touch the shorter card
  var fade = f ? Math.max(0, Math.min(22, Math.max(a, b) - inner, inner - Math.min(a, b))) : 0;
  var doEase = !!ease && clip._fitted && !reduceMotion.matches;
  clip.classList.toggle('h-anim', doEase);
  if (!doEase) holdTabBottom(clip, h);
  if (clip.style.height !== h + 'px') clip.style.height = h + 'px';
  clip.style.setProperty('--clip-fade', fade.toFixed(1) + 'px');
  clip._fitted = true;
}

// Shrinking a row near the bottom of Home would make the page jump (it can't stay scrolled past
// its new end). While you swipe, a spacer at the bottom takes up the difference; once the row
// settles the spacer eases away, so the page glides down instead of jumping.
function holdTabBottom(clip, newH) {
  var tab = clip.closest('.tab-content');
  if (!tab) return;
  var sp = tab._spacer, spH = sp ? sp.offsetHeight : 0;
  var over = tab.scrollTop + tab.clientHeight - (tab.scrollHeight + newH - clip.offsetHeight);
  if (over <= 0.5) return;
  if (!sp) {
    sp = tab._spacer = document.createElement('div');
    sp.className = 'tab-spacer';
    sp.setAttribute('aria-hidden', 'true');
    tab.appendChild(sp);
  }
  sp.classList.remove('h-anim');
  sp.style.height = (spH + Math.ceil(over)) + 'px';
}
function releaseTabBottom(listEl) {
  var tab = listEl.closest('.tab-content'), sp = tab && tab._spacer;
  if (!sp || !sp.offsetHeight) return;
  if (reduceMotion.matches) { sp.style.height = '0px'; return; }
  sp.classList.add('h-anim');
  sp.style.height = '0px';
}

function wireCarouselHeight(listEl) {
  if (!carouselClip(listEl)) return;
  if (!listEl._heightWired) {
    listEl._heightWired = true;
    var ticking = false, settleTimer = null;
    var settle = function() {
      clearTimeout(settleTimer); settleTimer = null;
      listEl._scrolling = false;
      fitCarouselHeight(listEl, false);
      releaseTabBottom(listEl);
    };
    listEl.addEventListener('scroll', function() {
      listEl._scrolling = true;
      clearTimeout(settleTimer);
      settleTimer = setTimeout(settle, 160);
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(function() { ticking = false; fitCarouselHeight(listEl, false); });
    }, { passive: true });
    listEl.addEventListener('scrollend', settle, { passive: true });
    if (window.ResizeObserver) {
      listEl._heightObs = new ResizeObserver(function(entries) {
        var widthChanged = listEl.clientWidth !== listEl._lastW;
        if (widthChanged) { listEl._lastW = listEl.clientWidth; listEl._padY = null; }
        var cardChanged = entries.some(function(en) { return en.target !== listEl; });
        if (!widthChanged && !cardChanged) return;
        // A card's Details animating, or a swipe, already moves smoothly: follow it exactly.
        // Anything else (new data, a font loading) eases to the new height.
        fitCarouselHeight(listEl, cardChanged && !widthChanged && !listEl._scrolling && !listEl._animating);
      });
    }
    if (carouselWide.addEventListener) carouselWide.addEventListener('change', function() { fitCarouselHeight(listEl, false); });
  }
  // Watch the row (rotation, resize) and each card (Details, a sync changing a card)
  if (listEl._heightObs) {
    listEl._heightObs.disconnect();
    listEl._heightObs.observe(listEl);
    Array.prototype.forEach.call(listEl.children, function(c) { listEl._heightObs.observe(c); });
  }
  fitCarouselHeight(listEl, false);
}

// Details on a card opens and closes with the same soft curve, and the row grows with it
function cardMoreSave(key, open) {
  if (!!openCardSections[key] === open) return;
  if (open) openCardSections[key] = true; else delete openCardSections[key];
  try { localStorage.setItem(CARD_OPEN_KEY, JSON.stringify(openCardSections)); } catch (x) {}
}
function toggleCardMore(d, open) {
  cardMoreSave(d.dataset.key, open);
  var list = d.closest('.card-row');
  if (reduceMotion.matches || !d.animate) {
    if (d._anim) finishCardMore(d, true);
    d.open = open;
    return;
  }
  var from = d.getBoundingClientRect().height;
  var body = d.querySelector('.card-more-body');
  // A tap mid-animation turns it around from wherever it is
  var startOp = d._fade && body ? parseFloat(getComputedStyle(body).opacity) : (open ? 0 : 1);
  var wasAnimating = !!d._anim;
  if (d._anim) { d._anim.onfinish = null; d._anim.cancel(); }
  if (d._fade) { d._fade.cancel(); d._fade = null; }
  // Measure where it ends: the open height, or the closed one (summary only)
  d.open = open;
  var to = d.getBoundingClientRect().height;
  if (!open) d.open = true; // stays open while it closes, so the content is there to fold away
  if (Math.abs(to - from) < 1) { d._opening = open; finishCardMore(d, false); return; }
  d._opening = open;
  d.classList.toggle('closing', !open);
  d.classList.add('animating');
  if (!wasAnimating && list) list._animating = (list._animating || 0) + 1;
  d._list = list;
  var dist = Math.abs(to - from);
  var ms = Math.round(Math.min(CARD_MS + 60, Math.max(320, CARD_MS * Math.sqrt(dist / 160))));
  d._anim = d.animate([{ height: from + 'px' }, { height: to + 'px' }], { duration: ms, easing: CARD_EASE });
  if (body) d._fade = body.animate(open ? [{ opacity: startOp, transform: wasAnimating ? 'none' : 'translateY(-4px)' }, { opacity: 1, transform: 'none' }] : [{ opacity: startOp }, { opacity: 0 }],
    { duration: open ? ms * 0.8 : ms * 0.55, delay: open && !wasAnimating ? ms * 0.12 : 0, easing: open ? 'ease-out' : 'ease-in', fill: 'both' });
  d._anim.onfinish = function() { finishCardMore(d, false); };
}
function finishCardMore(d, quiet) {
  if (d._anim) { d._anim.onfinish = null; d._anim.cancel(); d._anim = null; if (d._list) d._list._animating = Math.max(0, (d._list._animating || 1) - 1); }
  if (d._fade) { d._fade.cancel(); d._fade = null; }
  if (!d._opening) d.open = false;
  d.classList.remove('closing', 'animating');
  var list = d._list || d.closest('.card-row');
  d._list = null;
  if (list && !quiet) { fitCarouselHeight(list, false); releaseTabBottom(list); }
}
document.addEventListener('click', function(e) {
  var sum = e.target.closest && e.target.closest('summary');
  var d = sum && sum.parentElement;
  if (!d || !d.classList.contains('card-more')) return;
  e.preventDefault();
  toggleCardMore(d, d._anim ? !d._opening : !d.open);
});

// Collapsible "more info" block on account cards; open state survives re-renders
// Remembered on this phone, so a card you left open is still open next time
var CARD_OPEN_KEY = 'alenjo_card_open';
var openCardSections = (function() { try { return JSON.parse(localStorage.getItem(CARD_OPEN_KEY) || '{}') || {}; } catch (e) { return {}; } })();
function moreSection(key, summary, body) {
  return '<details class="card-more" data-key="' + esc(key) + '"' + (openCardSections[key] ? ' open' : '') + '>' +
    '<summary><span class="card-more-sum">' + summary + '</span><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></summary>' +
    '<div class="card-more-body">' + body + '</div></details>';
}
document.addEventListener('toggle', function(e) {
  var d = e.target;
  if (!(d.classList && d.classList.contains('card-more')) || d._anim) return;
  cardMoreSave(d.dataset.key, d.open);
}, true);

function liabilityFor(account) {
  return (cachedLiabilities || []).find(function(l) { return l.account_id === account.id; }) || null;
}
function accountLabel(account) {
  return account.nickname || (account.name || 'Account').replace(/\s*[*•]+\s*\d{2,4}\s*$/, '');
}
// One badge per account: your card design if you added one, else the bank's color and logo, else an initial
function accountBadge(account) {
  var design = account.card_design_id && accountHasCard(account) ? getCardDesignById(account.card_design_id) : null;
  var art = design && design.url ? pic(design.url) : null;
  var logo = getLogoUrl(account);
  logo = logo ? pic(logo) : null;
  var color = !art && logo && accountHasCard(account) ? bankColor(account) : null;
  return art ? '<span class="acct-badge acct-badge-art" style="background-image:url(' + esc(art) + ')"></span>'
    : logo && color ? bankCardHtml(color, logo, account.mask ? shownMask(account.mask) : '')
    : logo ? '<span class="acct-badge acct-badge-logo" style="background-image:url(' + esc(logo) + ')"></span>'
    : '<span class="acct-badge acct-badge-initial">' + esc((account.institution || accountLabel(account)).charAt(0).toUpperCase()) + '</span>';
}
function wholeDollars(v) { return formatMoney(v).replace(/\.00$/, ''); }
function daysUntil(ymd) {
  var p = ymd.split('-'), today = new Date(); today.setHours(0, 0, 0, 0);
  return Math.round((new Date(+p[0], +p[1] - 1, +p[2]) - today) / 86400000);
}
function holdingValue(h) { return h.institution_value || (h.quantity * (h.institution_price || h.close_price || 0)); }
function holdingsOf(account) {
  return (cachedHoldings || []).filter(function(h) { return h.account_id === account.id; })
    .sort(function(a, b) { return holdingValue(b) - holdingValue(a); });
}
// All-time gain in percent, only when every holding came with what it cost
function holdingsGain(list) {
  var value = 0, cost = 0, complete = true;
  list.forEach(function(h) {
    if (h.ticker_symbol === 'CUR:USD') return;
    value += holdingValue(h);
    if (h.cost_basis) cost += +h.cost_basis; else complete = false;
  });
  return complete && cost > 0 ? (value - cost) / cost * 100 : null;
}
function gainHtml(pct) {
  return '<span class="hold-change ' + (pct >= 0 ? 'holding-up' : 'holding-down') + '">' + (pct >= 0 ? '+' : '−') + Math.abs(pct).toFixed(2) + '%</span>';
}
function bonusState(account) {
  var b = computeBonusProgress(account);
  if (!b) return null;
  b.reached = b.earned >= b.target;
  b.expired = b.daysLeft < 0 && !b.reached;
  b.text = b.reached ? 'Bonus earned' : b.expired ? 'Bonus ended ' + formatLiabDate(b.endDate)
    : 'Bonus ' + wholeDollars(b.earned) + ' of ' + wholeDollars(b.target) + ' by ' + formatLiabDate(b.endDate);
  return b;
}

// One account's card: badge, name and balance on top, then what matters for its kind, with the
// rest behind Details (payment details, holdings)
function accountCard(account, type) {
  var amount = account.type === 'investment' ? getInvestmentValue(account) : getDisplayBalance(account, type).amount;
  var sub = esc([account.institution, account.mask ? shownMask(account.mask) : ''].filter(Boolean).join(' · '));
  var below = '';
  if (type === 'credit') {
    var limit = parseFloat(account.balance_limit) || 0;
    if (limit > 0) {
      var used = Math.min(100, Math.max(0, amount / limit * 100)), bonus = bonusInBar(account);
      // One bar for both: what you owe on top, what you've spent toward the bonus behind it in a
      // lighter green, and a tick at the bonus target
      below += '<div class="card-track"><div class="card-meter' + (used > 75 ? ' is-high' : used > 30 ? ' is-mid' : '') + '">' +
          (bonus ? '<span class="card-meter-bonus" style="width:' + Math.min(100, Math.max(0, bonus.earned / limit * 100)).toFixed(1) + '%"></span>' : '') +
          '<i style="width:' + used.toFixed(1) + '%"></i></div>' +
          (bonus ? '<span class="card-tick" style="left:' + (bonus.target / limit * 100).toFixed(1) + '%"></span>' : '') + '</div>' +
        '<div class="card-line"><span>' + formatSigned(amount) + ' of ' + wholeDollars(limit) + '</span><span>' + (amount < 0 ? 'credit' : used.toFixed(0) + '% used') + '</span></div>';
    }
    below += bonusLine(account);
  }
  if (type === 'credit' || type === 'loan') below += paymentSection(account, type);
  else if (account.type === 'investment') below += holdingsSection(account);
  return '<div class="acct-card" data-id="' + account.id + '">' +
    '<button type="button" class="acct-card-top"><span class="acct-row-badge">' + accountBadge(account) + '</span>' +
    '<span class="acct-row-main"><span class="account-name">' + esc(accountLabel(account)) + '</span>' +
      '<span class="account-sub">' + sub + '</span>' + (account.apy ? '<span class="account-apy">' + formatApy(account) + '</span>' : '') +
      (account.exclude_from_totals ? '<span class="account-flag">Not in totals</span>' : '') + '</span>' +
    '<span class="acct-card-amt">' + formatSigned(amount) + syncedNote(account) + '</span></button>' + below + '</div>';
}
// When the bank was last checked, small under the balance. Kept current by the minute tick below.
function syncedNote(account) {
  var stopped = stoppedSince(account);
  if (stopped) return '<small class="acct-card-synced is-stopped">Synced ' + stoppedDay(stopped) + '</small>';
  var t = account.is_manual ? null : account.plaid_last_checked_at || account.balance_last_updated_at;
  return t ? '<small class="acct-card-synced" data-ts="' + esc(t) + '" data-ts-prefix="Synced " data-ts-short>Synced ' + shortAgo(t) + '</small>' : '';
}
// "3h ago", and only the day once it's older than that
function shortAgo(ts) {
  var old = Date.now() - new Date(ts) >= 86400000;
  return old ? new Date(ts).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : formatTimestamp(ts).replace('Just', 'just');
}
function detailTile(label, value, cls) {
  return '<div class="liab-tile' + (cls ? ' ' + cls : '') + '"><span>' + label + '</span><b>' + value + '</b></div>';
}
// The bonus, when it can share the balance bar: still running, and its target fits under the limit
function bonusInBar(account) {
  var b = bonusState(account);
  return b && !b.reached && !b.expired && b.target <= (parseFloat(account.balance_limit) || 0) ? b : null;
}
// "Bonus $1,623 of $4,000 · by Feb 10", right under the balance: the second line of the bar's
// caption. How much is left and a day's share are on the bonus's own page, from the account sheet.
function bonusLine(account) {
  var b = bonusState(account);
  if (!b) return '';
  var running = !b.reached && !b.expired, inBar = !!bonusInBar(account);
  // Its own bar only when the target doesn't fit in the balance bar; the dot ties the line to that bar's lighter green
  return (running && !inBar ? '<div class="card-meter card-meter-own"><i style="width:' + b.pct.toFixed(1) + '%"></i></div>' : '') +
    '<div class="card-line"><span class="card-bonus' + (b.expired ? ' is-over' : '') + '">' + (inBar ? '<i class="card-bonus-dot"></i>' : '') +
      esc(running ? 'Bonus ' + wholeDollars(b.earned) + ' of ' + wholeDollars(b.target) : b.text) + '</span>' +
      (running ? '<span class="card-line-end">by ' + formatLiabDate(b.endDate) + '</span>' : '') + '</div>';
}
// "Due Dec 30 · in 9 days", opening to what the bank sends about the card or loan
function paymentSection(account, type) {
  var liab = liabilityFor(account), num = function(v) { return v == null || v === '' ? null : parseFloat(v); };
  if (!liab) return '';
  var isLoan = type === 'loan', tiles = [], tile = function(l, v, c) { tiles.push(detailTile(l, v, c)); };
  var money = function(l, v) { if (num(v)) tile(l, formatMoney(num(v))); };
  var withYear = function(d) { return formatLiabDate(d) + ', ' + d.slice(0, 4); };
  var min = num(liab.minimum_payment_amount), owes = isLoan || min > 0;
  if (isLoan) {
    var pay = min !== null ? min : num(liab.next_monthly_payment);
    if (pay !== null) tile('Next payment', formatMoney(pay));
    if (num(liab.interest_rate) !== null) tile('Interest rate', num(liab.interest_rate).toFixed(2) + '%');
    money('Unpaid interest', liab.outstanding_interest);
    money('Interest paid this year', liab.ytd_interest_paid);
    money('Principal paid this year', liab.ytd_principal_paid);
    if (liab.origination_principal) tile('Original amount', formatMoney(num(liab.origination_principal)) + (liab.origination_date ? '<small>' + withYear(liab.origination_date) + '</small>' : ''));
    if (liab.expected_payoff_date || liab.maturity_date) tile('Paid off by', withYear(liab.expected_payoff_date || liab.maturity_date));
  } else {
    if (min !== null) tile('Minimum', formatMoney(min));
    money('Statement', liab.last_statement_balance);
    if (liab.apr_purchase) tile('Purchase APR', num(liab.apr_purchase).toFixed(2) + '%');
  }
  if (liab.last_payment_amount) tile('Last paid', formatMoney(num(liab.last_payment_amount)) + (liab.last_payment_date ? '<small>' + formatLiabDate(liab.last_payment_date) + '</small>' : ''));
  if (isLoan) {
    if (liab.repayment_plan) tile('Plan', esc(liab.repayment_plan));
    if (liab.loan_status && liab.loan_status !== 'repayment') tile('Status', esc(liab.loan_status.replace(/_/g, ' ').replace(/^./, function(c) { return c.toUpperCase(); })));
    money('Escrow', liab.escrow_balance);
  }
  if (liab.is_overdue && owes) tile('Status', 'Overdue', 'liab-urgent');
  var paused = isLoan ? loanPaused(liab) : '', due = liab.next_payment_due_date, text = '';
  if (paused) text = esc(paused) + ' · no payment due';
  else if (due) {
    var n = daysUntil(due);
    // A due date that's gone by without a late flag is an old one the bank hasn't replaced yet
    if (n >= 0 || (owes && liab.is_overdue)) text = '<b class="' + (!owes ? '' : n <= 3 ? 'is-late' : n <= 7 ? 'is-soon' : '') + '">Due ' + formatLiabDate(due) + '</b> · ' + (n < 0 ? 'overdue' : n === 0 ? 'today' : n === 1 ? 'tomorrow' : 'in ' + n + ' days');
  }
  if (!tiles.length) return text ? '<div class="card-due">' + text + '</div>' : '';
  return moreSection(account.id + ':d', '<span class="card-due">' + (text || (isLoan ? 'Loan details' : 'Card details')) + '</span>' + (text ? '<span class="more-word">Details</span>' : ''),
    '<div class="liab-tiles">' + tiles.join('') + '</div>');
}
// "4 holdings, +9.01% all time", opening to the list
function holdingsSection(account) {
  var holdings = holdingsOf(account);
  if (!holdings.length) return '';
  var total = holdings.reduce(function(s, h) { return s + holdingValue(h); }, 0), gain = holdingsGain(holdings);
  return moreSection(account.id + ':h', '<span>' + holdings.length + (holdings.length === 1 ? ' holding' : ' holdings') + '</span>' +
    (gain !== null ? '<span>' + gainHtml(gain) + ' all time</span>' : ''), '<div class="hold-list">' +
    holdings.map(function(h) {
      var value = holdingValue(h), isCash = h.ticker_symbol === 'CUR:USD', price = h.institution_price || h.close_price || 0;
      var ticker = isCash ? 'USD' : (h.ticker_symbol || h.security_name || 'Unknown');
      var name = isCash ? 'Cash' : (h.security_name || ticker), share = total > 0 ? (value / total * 100).toFixed(0) + '%' : '';
      return '<div class="hold-row"><span class="hold-ticker">' + esc(ticker.slice(0, 5)) + '</span>' +
        '<span class="hold-main"><span class="hold-name">' + esc(name) + '</span><span class="hold-meta">' +
          [isCash ? '' : (+parseFloat(h.quantity).toFixed(4)) + ' shares', !isCash && price ? '$' + parseFloat(price).toFixed(2) : '', share].filter(Boolean).join(' · ') + '</span></span>' +
        '<span class="hold-right"><span class="hold-value">' + formatMoney(value) + '</span>' +
          (h.cost_basis > 0 ? gainHtml((value - h.cost_basis) / h.cost_basis * 100) : '') + '</span></div>';
    }).join('') + '</div>');
}

// Student loan statuses with no payment to make, in words ("In school"), or '' when payments are due
function loanPaused(liab) {
  var s = String((liab && liab.loan_status) || '').replace(/_/g, ' ').toLowerCase();
  return NO_LOAN_PAYMENT.indexOf(s) >= 0 ? s.charAt(0).toUpperCase() + s.slice(1) : '';
}
var NO_LOAN_PAYMENT = ['deferment', 'forbearance', 'in grace', 'in school', 'in military', 'paid in full',
  'cancelled', 'discharged', 'consolidated', 'transferred', 'refunded', 'charged off', 'claim', 'not fully disbursed'];

// ============================================
// COMING UP (card and loan payments, bills planned in Budgets, and card bonuses about to end, soonest first)
// ============================================
// What's still to pay on one card or loan. Same rules as the payment reminders in
// supabase/functions/_shared/bills.js (keep the two in step): a payment counts once it's after
// the statement (cards) or in the four weeks before the due date (loans).
// Returns null when there's nothing to pay, { paid: true } once it's covered.
function billFor(account, liab) {
  var due = liab.next_payment_due_date, isCard = account.type === 'credit';
  if (!due) return null;
  var back = function(n) { var p = due.split('-'), d = new Date(+p[0], +p[1] - 1, +p[2] - n); return d.toLocaleDateString('en-CA'); };
  var since = isCard ? (liab.last_statement_issue_date || back(21)) : back(28);
  var fromTx = 0;
  (txData || []).forEach(function(tx) {
    var cat = tx.enriched_category_primary || tx.category;
    if (tx.plaid_account_id === account.plaid_account_id && tx.date > since && +tx.amount < 0 && (cat === 'LOAN_PAYMENTS' || cat === 'TRANSFER_IN')) fromTx -= +tx.amount;
  });
  var fromBank = liab.last_payment_date && liab.last_payment_date > since ? (+liab.last_payment_amount || 0) : 0;
  var paid = Math.max(fromTx, fromBank), days = daysUntil(due), bill = { account: account, due: due, days: days };
  if (isCard) {
    var stmt = +liab.last_statement_balance || 0, min = +liab.minimum_payment_amount || 0, left = Math.max(stmt, min) - paid;
    if (stmt <= 0 && min <= 0) return null;
    if (left <= 0.005) return { paid: true };
    bill.amount = left;
    bill.kind = paid > 0 ? 'left of ' + formatMoney(stmt) : 'statement';
    bill.note = min <= 0 ? '' : paid >= min - 0.005 ? 'minimum paid' : 'minimum ' + formatMoney(min - paid);
  } else {
    if (loanPaused(liab)) return null;
    var raw = liab.minimum_payment_amount != null ? liab.minimum_payment_amount : liab.next_monthly_payment;
    var amt = raw == null || raw === '' ? null : +raw;
    if (amt === 0) return null;
    if (amt && paid >= amt - 0.005) return { paid: true };
    bill.amount = amt ? amt - paid : null;
    bill.kind = amt ? 'payment' : 'amount not sent';
    bill.note = '';
  }
  // A due date that's gone by without a late flag is an old one the bank hasn't replaced yet
  if (days < 0 && !liab.is_overdue) return null;
  bill.late = days < 0;
  return bill;
}
// The due date as a small calendar page, as wide a spot as the card pictures below it
function calendarIcon(ymd) {
  var month = MONTH_SHORT[+ymd.slice(5, 7) - 1], day = +ymd.slice(8);
  return '<svg class="up-cal" width="44" height="44" viewBox="0 0 44 44" role="img" aria-label="' + month + ' ' + day + '">' +
    '<path class="up-cal-top" d="M3 17V11.5A6 6 0 0 1 9 5.5H35A6 6 0 0 1 41 11.5V17Z"/>' +
    '<rect class="up-cal-line" x="3" y="5.5" width="38" height="36" rx="6"/>' +
    '<path class="up-cal-line" d="M11 2.5v5M33 2.5v5"/>' +
    '<text class="up-cal-month" x="22" y="14.6">' + month + '</text><text class="up-cal-day" x="22" y="35.6">' + day + '</text></svg>';
}
var UPCOMING_DAYS = 5;   // Coming up is a reminder: a card or loan payment is only there this close, or overdue (planned bills: PLANNED_DAYS)
var BONUS_DAYS = 14;     // A sign-up bonus you haven't reached yet gets two weeks, time to still spend it
// A card's bonus that ends soon and still needs spending. Waits for your transactions to load, so
// it never says you've spent less than you have.
function bonusDue(account) {
  var b = account.type === 'credit' && txData && txData.length ? bonusState(account) : null;
  if (!b || b.reached) return null;
  var days = daysUntil(b.endDate);
  if (days < 0 || days > BONUS_DAYS) return null;
  return { account: account, due: b.endDate, days: days, amount: b.target - b.earned, kind: 'left to spend', note: 'card bonus ends', bonus: true };
}
var upcomingAll = false;
$('#upcoming-more').addEventListener('click', function() { upcomingAll = !upcomingAll; renderUpcoming(cachedAccounts || []); });
function renderUpcoming(accounts) {
  var sec = $('#section-upcoming');
  var shown = accounts.filter(function(a) { return !a.is_hidden && !a.closed_at; });
  var all = shown.map(function(a) {
    var l = (a.type === 'credit' || a.type === 'loan') && liabilityFor(a);
    return l ? billFor(a, l) : null;
  }).filter(Boolean);
  var bills = all.filter(function(b) { return !b.paid && b.days <= UPCOMING_DAYS; }).concat(shown.map(bonusDue).filter(Boolean), plannedBills()).sort(function(a, b) { return a.due < b.due ? -1 : a.due > b.due ? 1 : 0; });
  sec.hidden = !bills.length;
  if (!bills.length) return;
  var nBonus = bills.filter(function(b) { return b.bonus; }).length, nPay = bills.length - nBonus;
  // What the payments add up to, "Show more" ones included. Bonuses aren't payments, and when a
  // lender sends no amount the total is only a minimum.
  var sums = bills.filter(function(b) { return !b.bonus && b.amount != null; });
  var total = sums.length ? (sums.length < nPay ? 'at least ' : '') + formatMoney(sums.reduce(function(t, b) { return t + +b.amount; }, 0)) : '';
  $('#upcoming-count').textContent = [nPay && nPay + (nPay === 1 ? ' payment' : ' payments'), total, nBonus && nBonus + (nBonus === 1 ? ' bonus' : ' bonuses')].filter(Boolean).join(' · ');
  // The three soonest; the rest are one tap away
  var more = $('#upcoming-more');
  more.hidden = bills.length <= 3;
  more.textContent = upcomingAll ? 'Show less' : 'Show ' + (bills.length - 3) + ' more';
  morphInto($('#list-upcoming'), (upcomingAll ? bills : bills.slice(0, 3)).map(function(b) {
    // One you planned in Budgets: tap the name to change it, the amount to mark it paid
    if (b.planned) return '<div class="acct-row up-planned" data-item="' + esc(b.item.id) + '" data-cat="' + esc(b.cat) + '" data-month="' + esc(b.month) + '" data-due="' + esc(b.due) + '">' +
      '<button type="button" class="up-open">' + calendarIcon(b.due) + '<span class="acct-row-main"><span class="account-name">' + esc(b.item.name) + '</span>' +
        '<span class="account-sub"><span class="up-when' + (b.days <= 3 ? ' is-urgent' : '') + '">' + plannedWhen(b.days) + '</span> · planned</span></span></button>' +
      '<button type="button" class="up-pay acct-row-amt" aria-label="Mark ' + esc(b.item.name) + ' paid">' + formatMoney(b.amount) + '<small>Mark paid</small></button></div>';
    var when = b.late ? 'Overdue' : b.days === 0 ? 'Today' : b.days === 1 ? 'Tomorrow' : 'In ' + b.days + ' days';
    return '<button type="button" class="acct-row" data-id="' + b.account.id + '">' +
      calendarIcon(b.due) +
      '<span class="acct-row-main"><span class="account-name">' + esc(accountLabel(b.account)) + '</span>' +
        '<span class="account-sub"><span class="up-when' + (b.days <= 3 ? ' is-urgent' : '') + '">' + when + '</span>' + (b.note ? ' · ' + b.note : '') + '</span></span>' +
      '<span class="acct-row-amt">' + (b.amount == null ? '' : formatMoney(b.amount)) + '<small>' + b.kind + '</small></span></button>';
  }).join(''));
}

function formatLiabDate(dateStr) {
  if (!dateStr) return '';
  var parts = dateStr.split('-');
  var monthNames = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  return monthNames[parseInt(parts[1]) - 1] + ' ' + parseInt(parts[2]);
}

// ---- Counts from: accounts added after your first connection ----
// Each one counts from a day you pick (day added, start of that month, or all history). Anything
// before that day is kept but hidden, so months you've already budgeted never change. All history
// never goes back further than the month before you joined (or Plaid's two years).
function nyDay(d) { return (d || new Date()).toLocaleDateString('en-CA', { timeZone: 'America/New_York' }); }
function accountAddedDay(acct) { return nyDay(acct.created_at ? new Date(acct.created_at) : new Date()); }
function longDay(ymd) { return formatLiabDate(ymd) + ', ' + ymd.slice(0, 4); }
function monthYear(ymd) { return MONTH_LONG[parseInt(ymd.slice(5, 7), 10) - 1].slice(0, 3) + ' ' + ymd.slice(0, 4); }
// The month before your first connection: the furthest back Alenjo ever keeps
function historyStartDay() {
  var first = null;
  (cachedAccounts || []).forEach(function(a) { if (!a.added_later && !a.is_manual && a.created_at && (!first || a.created_at < first)) first = a.created_at; });
  var d = first ? new Date(first) : new Date();
  var ny = nyDay(d), y = parseInt(ny.slice(0, 4), 10), m = parseInt(ny.slice(5, 7), 10) - 1;
  if (m === 0) { y -= 1; m = 12; }
  return y + '-' + String(m).padStart(2, '0') + '-01';
}
// Earliest day "All history" can bring in for an account added on `added`
function allHistoryFrom(added) {
  var two = new Date(added + 'T12:00:00'); two.setDate(two.getDate() - 730);
  var cap = historyStartDay(), plaid = nyDay(two);
  return plaid > cap ? plaid : cap;
}
function countFromFor(acct, choice) {
  var added = accountAddedDay(acct);
  return choice === 'all' ? null : choice === 'month' ? added.slice(0, 8) + '01' : added;
}
// Purchases before an account's count-from day are hidden: moved out of txData (kept here)
var txHidden = {};
function applyCountFrom() {
  if (!cachedAccounts) return false;
  countFromCache.src = null;
  var changed = false, back = [];
  Object.keys(txHidden).forEach(function(id) {
    var t = txHidden[id], cf = accountCountFrom(t.plaid_account_id);
    if (!(cf && swipeDate(t) < cf)) { delete txHidden[id]; back.push(t); changed = true; }
  });
  var kept = txData.filter(function(t) {
    var cf = accountCountFrom(t.plaid_account_id);
    if (cf && swipeDate(t) < cf) { txHidden[t.id] = t; changed = true; return false; }
    return true;
  });
  if (changed) {
    txData = kept.concat(back);
    if (back.length) txData.sort(function(a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : (a.id < b.id ? -1 : 1); });
  }
  return changed;
}
function saveCountFrom(acct, value) {
  var before = acct.count_from || null, wasPending = acct.count_choice_pending;
  var changes = { count_from: value, count_choice_pending: false };
  Object.assign(acct, changes);
  rememberAcctEdit(acct.id, changes);
  sb.from('accounts').update(changes).eq('id', acct.id).then(function(r) {
    if (!r.error) return;
    acct.count_from = before; acct.count_choice_pending = wasPending;
    forgetAcctEdit(acct.id, Object.keys(changes));
    showToast('Couldn’t save. Try again.');
    if (applyCountFrom()) refreshAfterCount();
  });
}
function refreshAfterCount() {
  if (cachedAccounts) renderAccounts(cachedAccounts);
  if (txData && txData.length) renderTransactionMonth();
}

// Does this count toward a sign-up bonus? Purchases add; refunds and dispute credits (negative
// amounts) take away. Card payments, cash back, perks, fees and interest do neither. Plaid files
// disputes, perks and even some payments under the same "transfer in", so the bank's wording decides.
var BONUS_DISPUTE = /\b(disputed?|fraud(ulent)?|charge ?backs?|provisional|(temporary|temp|conditional) credit)\b/i;
var BONUS_REFUND = /\b(refund(ed)?|returns?|returned|reversal|adjustment)\b/i;
var BONUS_PERK = /\b(rewards?|cash ?back|(statement|offers?|paze) credits?)\b/i;
var BONUS_FEE = /\b(fees?|interest|finance charges?)\b/i;
function countsTowardBonus(tx) {
  var cat = tx.enriched_category_primary || tx.category, name = tx.name || '';
  if (cat === 'LOAN_PAYMENTS') return false;
  // A bank's own fee or interest. A shop Plaid files under bank fees by mistake is still a purchase
  if (cat === 'BANK_FEES' && (BONUS_FEE.test(name) || (tx.enriched_category_detailed || 'BANK_FEES_OTHER_BANK_FEES') !== 'BANK_FEES_OTHER_BANK_FEES')) return false;
  var transfer = cat === 'TRANSFER_IN' || cat === 'TRANSFER_OUT';
  // Either way: a credit for a disputed charge, or the bank taking that credit back
  if (BONUS_DISPUTE.test(name) && (transfer || +tx.amount < 0)) return true;
  if (+tx.amount >= 0) return !transfer;
  if (BONUS_PERK.test(name) || /\bpayment\b/i.test(name)) return false;
  return BONUS_REFUND.test(name) || !(transfer || cat === 'INCOME');
}

function computeBonusProgress(account) {
  if (!account || !account.bonus_target_amount || !account.bonus_start_date || !account.bonus_months) return null;
  var target = parseFloat(account.bonus_target_amount);
  var months = parseInt(account.bonus_months);
  if (!(target > 0) || !(months > 0)) return null;

  var startStr = account.bonus_start_date;
  var startDate = new Date(startStr + 'T00:00:00');
  var endDate = new Date(startDate);
  endDate.setMonth(endDate.getMonth() + months);
  var endStr = endDate.getFullYear() + '-' +
    String(endDate.getMonth() + 1).padStart(2, '0') + '-' +
    String(endDate.getDate()).padStart(2, '0');

  var earned = 0;
  if (txData && account.plaid_account_id) {
    txData.forEach(function(tx) {
      if (tx.pending) return;
      if (tx.plaid_account_id !== account.plaid_account_id) return;
      if (tx.date < startStr || tx.date > endStr) return;
      if (countsTowardBonus(tx)) earned += parseFloat(tx.amount || 0);
    });
  }
  if (earned < 0) earned = 0;

  var now = new Date();
  var daysLeft = Math.ceil((endDate - now) / 86400000);

  return {
    earned: earned,
    target: target,
    endDate: endStr,
    daysLeft: daysLeft,
    pct: Math.min(100, Math.max(0, (earned / target) * 100))
  };
}

// Account edit modal (nickname + card design)
var accountEditModal = $('#account-edit-modal');
var nicknameInput = $('#nickname-input');
// The big card in the account popup: your card art, or a plain card with the bank and name
function renderManageCardFace(acct) {
  var face = $('#manage-cardface');
  if (!face || !acct) return;
  var sel = $('#card-design-picker') && $('#card-design-picker').querySelector('.card-design-option.selected');
  var designId = sel ? (sel.dataset.designId || null) : acct.card_design_id;
  var design = designId ? getCardDesignById(designId) : null;
  // No card art: the bank's own color with its logo, like the small card on Home
  var bankCol = !design && accountHasCard(acct) ? bankColor(acct) : null, logo = bankCol ? getLogoUrl(acct) : null;
  face.className = 'manage-cardface' + (design ? ' has-art' : bankCol ? ' is-bank' : '');
  face.style.backgroundImage = '';
  face.style.backgroundColor = bankCol || '';
  var name = nicknameInput.value.trim() || acct.name || 'Account';
  // The other side: the same color (or a soft blur of your card art) with a stripe
  var back = $('#manage-flip-back');
  back.className = 'manage-cardback' + (design ? ' has-art' : bankCol ? ' is-bank' : '');
  back.style.backgroundColor = bankCol || '';
  back.innerHTML = (design ? '<img src="' + esc(design.url) + '" alt="">' : '') + '<span class="mcb-stripe"></span>' +
    '<span class="mcb-foot"><span>' + esc([acct.institution, acct.mask ? shownMask(acct.mask) : ''].filter(Boolean).join(' · ')) + '</span><small>Tap to flip back</small></span>';
  face.innerHTML = design ? '<img src="' + esc(design.url) + '" alt="' + esc(name) + ' card">' :
    '<span class="mcf-bank">' + (bankCol ? '<span class="mcf-logo" style="background-image:url(' + esc(pic(logo)) + ')"></span>' : '') + esc(acct.institution || '') + '</span>' +
    '<span class="mcf-name">' + esc(name) + '</span>' +
    '<span class="mcf-mask">' + (acct.mask ? '•••• ' + esc(shownMask(acct.mask)) : '') + '</span>';
}
(function wireManageCard() {
  var btn = $('#manage-name-btn'), input = $('#nickname-input');
  if (!btn) return;
  btn.addEventListener('click', function() { btn.hidden = true; input.hidden = false; input.focus(); input.select(); });
  var done = function() {
    var acct = cachedAccounts && cachedAccounts.find(function(a) { return a.id === editingAccountId; });
    $('#manage-name').textContent = input.value.trim() || (acct && acct.name) || 'Account';
    input.hidden = true; btn.hidden = false;
    renderManageCardFace(acct);
  };
  input.addEventListener('blur', done);
  input.addEventListener('keydown', function(e) { if (e.key === 'Enter') { e.preventDefault(); input.blur(); } });
  // Tap the card (or the line under it) to flip it over to its settings; tap the top of the settings to flip back
  var flip = function(toBack) {
    var face = $('#manage-cardface'), back = $('#manage-details'), hint = $('#manage-hint');
    var out = toBack ? face : back, inn = toBack ? back : face;
    var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    var swap = function() {
      out.hidden = true; inn.hidden = false;
      out.classList.remove('flip-out'); inn.classList.add('flip-in');
      setTimeout(function() { inn.classList.remove('flip-in'); }, 260);
      face.setAttribute('aria-expanded', String(toBack));
      if (hint) hint.hidden = toBack;
    };
    if (reduce) return swap();
    out.classList.add('flip-out');
    setTimeout(swap, 170);
  };
  $('#manage-cardface').addEventListener('click', function() { flip(true); });
  $('#manage-hint').addEventListener('click', function() { flip(true); });
  $('#manage-flip-back').addEventListener('click', function() { flip(false); });
  // The sign-up bonus has its own page, opened from the back of the card
  accountEditModal.addEventListener('click', function(e) { if (e.target.closest('[data-open-bonus]')) showBonusPage(true); });
  $('#bonus-back').addEventListener('click', function() { showBonusPage(false); });
  $('#card-design-picker').addEventListener('click', function(e) { if (e.target.closest('[data-add-design]')) $('#card-design-upload').click(); });
  // Picking a card design updates the big card right away
  $('#card-design-picker').addEventListener('click', function() {
    setTimeout(function() { renderManageCardFace(cachedAccounts && cachedAccounts.find(function(a) { return a.id === editingAccountId; })); }, 0);
  });
})();
var editingAccountId = null;

document.addEventListener('click', function(e) {
  var payment = e.target.closest('.acct-row[data-id]');
  if (payment) { goToCard(payment.dataset.id, e.detail === 0); return; }
  var card = e.target.closest('.acct-card[data-id]');
  if (!card || e.target.closest('.card-more')) return;
  var nameEl = card.querySelector('.account-name');
  editingAccountId = card.dataset.id;
  nicknameInput.value = nameEl ? nameEl.textContent : '';

  var acct = cachedAccounts ? cachedAccounts.find(function(a) { return a.id === editingAccountId; }) : null;
  renderCardDesignPicker(acct && acct.card_design_id ? acct.card_design_id : null);
  var isDeposit = acct && acct.type === 'depository';
  $('#apy-field').hidden = !isDeposit;
  $('#apy-hint').hidden = !isDeposit;
  $('#apy-input').value = acct && acct.apy != null ? acct.apy : '';
  fillBonusFields(acct);
  $('#edit-count').checked = !(acct && acct.exclude_from_totals);
  $('#edit-show').checked = !(acct && acct.is_hidden);
  $('#edit-count-label').textContent = acct && (acct.type === 'credit' || (acct.type === 'depository' && acct.subtype !== 'savings')) ? 'Count in Available' : 'Count in totals';
  accountEditModal.classList.remove('on-bonus');
  $('#manage-title').textContent = 'Manage ' + ((acct && acct.institution) || '') + ' account';
  $('#manage-subtitle').textContent = acct ? [acct.institution, acct.mask ? shownMask(acct.mask) : ''].filter(Boolean).join(' · ') : '';
  $('#manage-name').textContent = nicknameInput.value || (acct && acct.name) || 'Account';
  $('#manage-name-btn').hidden = false; nicknameInput.hidden = true;
  // Only credit cards and checking accounts come with a card. Savings, investments and loans
  // just show their details: no card, no flip, no card design.
  var hasCard = accountHasCard(acct);
  accountEditModal.classList.toggle('no-card', !hasCard);
  $('#manage-flip-back').hidden = !hasCard;
  $('#card-design-picker-section').hidden = !hasCard;
  $('#manage-details').hidden = hasCard; $('#manage-cardface').hidden = !hasCard;
  $('#manage-cardface').setAttribute('aria-expanded', 'false'); $('#manage-hint').hidden = !hasCard;
  // Say what's on the back, so it isn't mistaken for the payment details on Home
  $('#manage-hint-what').textContent = acct && acct.type === 'credit' ? 'Sign-up bonus, card design, what counts' : 'Interest rate, card design, what counts';
  // A small tilt on open hints that the card can be tapped
  var cf = $('#manage-cardface'); cf.classList.remove('hint-tilt'); void cf.offsetWidth; cf.classList.add('hint-tilt');
  renderManageCardFace(acct);
  accountEditModal.classList.add('visible');
  var mc = accountEditModal.querySelector('.modal-card'); if (mc) mc.scrollTop = 0;
});

$('#account-edit-save').addEventListener('click', function() {
  if (!editingAccountId) return;
  // A half-filled bonus can't be tracked: say what's missing instead of dropping it
  var bonusAcct = cachedAccounts && cachedAccounts.find(function(a) { return a.id === editingAccountId; });
  var bonusChanges = bonusEdits(bonusAcct);
  if (bonusChanges === false) return showBonusProblem();

  // Save nickname -- update local state and re-render immediately
  var newName = nicknameInput.value.trim() || null;
  var prevAcct = cachedAccounts && cachedAccounts.find(function(a) { return a.id === editingAccountId; });
  if (prevAcct && (prevAcct.nickname || null) !== newName) {
    prevAcct.nickname = newName;
    refreshAccountNames();
    // Save to DB in background (must call .then() to execute the request)
    var saveId = editingAccountId;
    rememberAcctEdit(saveId, { nickname: newName });
    sb.from('accounts').update({ nickname: newName }).eq('id', saveId).then(function(result) {
      if (result.error) { console.error('Nickname save error:', result.error); forgetAcctEdit(saveId, ['nickname']); }
    });
  }

  // Save card design selection
  var pickerEl = $('#card-design-picker');
  if (pickerEl) {
    var selectedBtn = pickerEl.querySelector('.card-design-option.selected');
    var newDesignId = (selectedBtn && selectedBtn.dataset.designId) ? selectedBtn.dataset.designId : null;
    var prevDesignId = null;
    if (cachedAccounts) {
      cachedAccounts.forEach(function(a) {
        if (a.id === editingAccountId) {
          prevDesignId = a.card_design_id || null;
          a.card_design_id = newDesignId;
        }
      });
    }
    if (newDesignId !== prevDesignId) {
      var saveDesignId = editingAccountId;
      rememberAcctEdit(saveDesignId, { card_design_id: newDesignId });
      sb.from('accounts').update({ card_design_id: newDesignId }).eq('id', saveDesignId).then(function(result) {
        if (result.error) { console.error('Card design save error:', result.error); forgetAcctEdit(saveDesignId, ['card_design_id']); }
      });
    }
  }

  // Interest rate, totals and visibility
  var acctNow = cachedAccounts ? cachedAccounts.find(function(a) { return a.id === editingAccountId; }) : null;
  if (acctNow) {
    var apyRaw = $('#apy-input').value.trim();
    var apyVal = apyRaw === '' ? null : Math.max(0, Math.min(25, parseFloat(apyRaw)));
    if (apyVal !== null && isNaN(apyVal)) apyVal = null;
    var changes = {
      apy: acctNow.type === 'depository' ? apyVal : acctNow.apy || null,
      exclude_from_totals: !$('#edit-count').checked,
      is_hidden: !$('#edit-show').checked
    };
    Object.assign(acctNow, changes);
    var settingsId = acctNow.id;
    rememberAcctEdit(settingsId, changes);
    sb.from('accounts').update(changes).eq('id', settingsId).then(function(result) {
      if (result.error) { console.error('Account settings save error:', result.error); forgetAcctEdit(settingsId, Object.keys(changes)); showToast('Could not save account settings'); }
    });
  }

  if (bonusChanges) saveBonus(bonusAcct, bonusChanges);

  if (cachedAccounts) renderAccounts(cachedAccounts);
  renderAccountOrderList();
  accountEditModal.classList.remove('visible');
  editingAccountId = null;
  showToast('Saved');
});

$('#account-edit-cancel').addEventListener('click', function() {
  accountEditModal.classList.remove('visible');
  editingAccountId = null;
});

nicknameInput.addEventListener('keydown', function(e) {
  if (e.key === 'Enter') { e.preventDefault(); $('#account-edit-save').click(); }
  if (e.key === 'Escape') { $('#account-edit-cancel').click(); }
});

// Sign-up bonus: its own page in a credit card's sheet, saved with Done
var bonusTargetIn = $('#bonus-target'), bonusStartIn = $('#bonus-start'), bonusMonthsIn = $('#bonus-months');

function bonusValues() {
  var t = parseFloat(bonusTargetIn.value), s = bonusStartIn.value || '', m = parseInt(bonusMonthsIn.value, 10);
  return {
    target: t, start: s, months: m,
    ok: t > 0 && !!s && m > 0 && m <= 60,
    empty: !bonusTargetIn.value && !s && !bonusMonthsIn.value
  };
}
function sizeBonusTarget() {
  var len = (bonusTargetIn.value || bonusTargetIn.placeholder || '').length;
  bonusTargetIn.style.width = (Math.max(2, len) + 1) + 'ch';
}
// The line under the fields says what it'll track once all three are filled in
function updateBonusFields() {
  var v = bonusValues();
  sizeBonusTarget();
  $('#bonus-start-row').classList.toggle('is-empty', !v.start);
  $('#bonus-edit-clear').hidden = v.empty;
  var note = 'Purchases from the start date count toward it, minus refunds and disputed charges you got back. Card payments, cash back, fees and interest don’t count.';
  $('#bonus-note').textContent = note;
  $('#bonus-note').classList.remove('is-problem');
  renderBonusHero();
}
// The top of the bonus page and its row on the back, from what's typed in right now
function renderBonusHero() {
  var acct = cachedAccounts && cachedAccounts.find(function(a) { return a.id === editingAccountId; });
  var v = bonusValues(), b = acct && v.ok ? bonusState(Object.assign({}, acct, { bonus_target_amount: v.target, bonus_start_date: v.start, bonus_months: v.months })) : null;
  $('#bonus-row-sub').textContent = b ? (b.reached ? 'Earned' : b.expired ? 'Ended ' + formatLiabDate(b.endDate) : formatMoney(b.earned) + ' of ' + wholeDollars(b.target)) : 'Track the spending it takes';
  if (!b) {
    $('#bonus-hero').innerHTML = '<div class="bonus-hero"><small>Sign-up bonus</small><p>Add the offer’s spend target and dates, and Alenjo keeps count of what’s left.</p></div>';
    return;
  }
  var left = b.target - b.earned, days = Math.max(1, b.daysLeft), year = ', ' + b.endDate.slice(0, 4);
  var html = '<div class="bonus-hero"><small>Sign-up bonus</small><b>' + (b.reached ? 'Earned' : formatMoney(left)) + '</b><p>' +
    (b.reached ? 'You reached the spend target' : b.expired ? 'short when it ended ' + formatLiabDate(b.endDate) + year : 'left to spend by ' + formatLiabDate(b.endDate) + year) + '</p></div>' +
    '<div class="bonus-prog"><span class="bonus-bar"><i style="width:' + b.pct.toFixed(1) + '%"></i></span><span class="bonus-ends"><span>' + formatMoney(b.earned) + ' spent</span><span>' + wholeDollars(b.target) + '</span></span></div>';
  if (!b.reached && !b.expired) html += '<div class="bonus-tiles"><div><small>Days left</small><b>' + b.daysLeft + '</b></div><div><small>To spend a day</small><b>' + formatMoney(left / days) + '</b></div></div>';
  $('#bonus-hero').innerHTML = html;
}
function showBonusPage(on) {
  accountEditModal.classList.toggle('on-bonus', on);
  if (on) $('#bonus-back-name').textContent = $('#manage-name').textContent;
  var mc = accountEditModal.querySelector('.modal-card'); if (mc) mc.scrollTop = 0;
  if (on) $('#bonus-back').focus({ preventScroll: true });
}
function fillBonusFields(acct) {
  var isCredit = !!(acct && acct.type === 'credit');
  $('#bonus-row').hidden = !isCredit;
  bonusTargetIn.value = isCredit && acct.bonus_target_amount ? acct.bonus_target_amount : '';
  bonusStartIn.value = isCredit && acct.bonus_start_date ? acct.bonus_start_date : '';
  bonusMonthsIn.value = isCredit && acct.bonus_months ? acct.bonus_months : '';
  updateBonusFields();
}
// What Done should save: the changes, null if nothing changed, false if it's only partly filled in
function bonusEdits(acct) {
  if (!acct || acct.type !== 'credit') return null;
  var v = bonusValues();
  var same = (v.target || 0) === (parseFloat(acct.bonus_target_amount) || 0) &&
    v.start === (acct.bonus_start_date || '') && (v.months || 0) === (parseInt(acct.bonus_months, 10) || 0);
  if (same) return null;
  if (v.empty) return { bonus_target_amount: null, bonus_start_date: null, bonus_months: null };
  return v.ok ? { bonus_target_amount: v.target, bonus_start_date: v.start, bonus_months: v.months } : false;
}
function showBonusProblem() {
  var v = bonusValues(), note = $('#bonus-note');
  showBonusPage(true);
  note.textContent = !(v.target > 0) ? 'Add a spend target, or remove the bonus.'
    : !v.start ? 'Choose a start date, or remove the bonus.'
    : 'Time to complete should be 1 to 60 months.';
  note.classList.add('is-problem');
  note.scrollIntoView({ block: 'center' });
}
// Shows the change right away; if the save fails, puts it back and says so
function saveBonus(acct, data) {
  var prev = { bonus_target_amount: acct.bonus_target_amount, bonus_start_date: acct.bonus_start_date, bonus_months: acct.bonus_months };
  var id = acct.id;
  Object.assign(acct, data);
  rememberAcctEdit(id, data);
  sb.from('accounts').update(data).eq('id', id).then(function(result) {
    if (!result.error) return;
    console.error('Bonus save error:', result.error);
    forgetAcctEdit(id, Object.keys(data));
    var now = cachedAccounts && cachedAccounts.find(function(a) { return a.id === id; });
    if (now) { Object.assign(now, prev); renderAccounts(cachedAccounts); }
    showToast("Couldn't save the bonus. Check your connection and try again.");
  });
}

[bonusTargetIn, bonusStartIn, bonusMonthsIn].forEach(function(inp) {
  inp.addEventListener('input', updateBonusFields);
  inp.addEventListener('change', updateBonusFields);
  inp.addEventListener('keydown', function(e) { if (e.key === 'Enter') { e.preventDefault(); inp.blur(); } });
});
// Tapping anywhere on the date row opens the date picker (iOS does this by itself)
$('#bonus-start-row').addEventListener('click', function(e) {
  if (e.target === bonusStartIn || !bonusStartIn.showPicker) return;
  e.preventDefault();
  try { bonusStartIn.showPicker(); } catch (x) { bonusStartIn.focus(); }
});
// Empties the fields; like everything else here it's saved with Done and undone with Cancel
$('#bonus-edit-clear').addEventListener('click', function() {
  bonusTargetIn.value = bonusStartIn.value = bonusMonthsIn.value = '';
  updateBonusFields();
  var acct = cachedAccounts && cachedAccounts.find(function(a) { return a.id === editingAccountId; });
  if (acct && acct.bonus_target_amount) $('#bonus-note').textContent = 'Tap Done to remove the bonus.';
});

// ============================================
// TRANSACTIONS
// ============================================
var txData = [];
var txMonths = [];
var txActions = {};

// Remember which month and account you were looking at (and how far down you
// were) so leaving for another app doesn't drop you back on this month.
// Kept only while you're within your auto-lock time; after that, a fresh open
// starts on the current month again.
var TX_VIEW_KEY = 'alenjo_tx_view';
var txViewExpired = false;
function saveTxView(withScroll) {
  var m = $('#tx-month-filter'), c = $('#tx-card-filter');
  if (!m || !m.value) return;
  var v = { month: m.value, card: c ? c.value : 'all', at: Date.now() };
  var tabEl = document.getElementById('tab-transactions');
  if (withScroll && tabEl) v.scroll = tabEl.scrollTop;
  else { var old = readTxView(true); if (old && old.month === v.month && old.card === v.card) v.scroll = old.scroll; }
  try { localStorage.setItem(TX_VIEW_KEY, JSON.stringify(v)); } catch (e) {}
}
function readTxView(ignoreAge) {
  try {
    var v = JSON.parse(localStorage.getItem(TX_VIEW_KEY) || 'null');
    if (!v || !v.month) return null;
    if (!ignoreAge && Date.now() - (v.at || 0) > getLockMs()) return null;
    return v;
  } catch (e) { return null; }
}
function selectIfPresent(sel, value) {
  if (!sel || value == null) return false;
  for (var i = 0; i < sel.options.length; i++) {
    if (sel.options[i].value === value) { sel.selectedIndex = i; return true; }
  }
  return false;
}
var txListenersReady = false;
// Transactions window: the month before your first connection onward (two months of
// history by design), capped at 24 months.
function ymdLocal(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
async function txWindowStart() {
  var now = new Date();
  var floor = new Date(now.getFullYear(), now.getMonth() - 24, 1);
  var start = floor;
  var fc = await sb.rpc('get_first_connection_date');
  if (fc.data) { var f = new Date(fc.data); start = new Date(f.getFullYear(), f.getMonth() - 1, 1); }
  var from = start < floor ? floor : start;
  txWindowFrom = ymdLocal(from);
  return from;
}
var txWindowFrom = null;

async function loadTransactions() {
  var txEmpty = $('#tx-empty');
  var txContent = $('#tx-content');
  var txLoadingEl = $('#tx-loading');

  if (!cachedAccounts || cachedAccounts.length === 0) {
    txEmpty.hidden = false;
    txContent.hidden = true;
    txLoadingEl.classList.remove('visible');
    return;
  }

  txEmpty.hidden = true;
  txLoadingEl.classList.remove('visible');

  var now = new Date();
  var dataStartDate = await txWindowStart();
  var dataStartStr = ymdLocal(dataStartDate);

  // Fetch transactions within data window
  var result = await fetchAllRows(function() {
    return sb.from('synced_transactions').select('*').gte('date', dataStartStr).order('date', { ascending: false }).order('id');
  });

  if (result.error || !result.data || result.data.length === 0) {
    // No cached data — need to sync first
    var lastTxSync = parseInt(localStorage.getItem('alenjo_last_tx_sync') || '0');
    if (Date.now() - lastTxSync > getSyncCooldown()) {
      localStorage.setItem('alenjo_last_tx_sync', String(Date.now()));
      txLoadingEl.classList.add('visible');
      txEmpty.hidden = true;
      try {
        var sessionResult = await sb.auth.getSession();
        var session = sessionResult.data.session;
        if (session) {
          await fetch(SUPABASE_URL + '/functions/v1/sync-transactions', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': 'Bearer ' + session.access_token,
              'apikey': SUPABASE_ANON_KEY
            }
          });
        }
        txLoadingEl.classList.remove('visible');
        // Retry loading after sync
        return loadTransactions();
      } catch (e) {
        console.error('Initial sync error:', e);
      }
      txLoadingEl.classList.remove('visible');
    }
    txEmpty.hidden = false;
    txContent.hidden = true;
    txEmpty.querySelector('p').textContent = 'No transactions yet. Your bank may take a few minutes to send data after connecting.';
    return;
  }

  txData = result.data; txHidden = {}; applyCountFrom();
  txEmpty.hidden = true;
  txContent.hidden = false;

  // Re-render snapshot: bonus trackers and interest estimates use tx data
  if (cachedAccounts && cachedAccounts.some(function(a) { return (a.type === 'credit' && a.bonus_target_amount) || a.apy; })) {
    renderAccounts(cachedAccounts);
  }

  // Load user actions and ignore rules
  var actionsResult = await fetchAllRows(function() { return sb.from('transaction_actions').select('transaction_id, action_type, split_ways, split_portion, amount_override, amount_fixed, category_override, nickname, note, date_override, logo_override, category_parts, venmo_request').order('transaction_id'); });
  txActions = {};
  if (actionsResult.data) {
    actionsResult.data.forEach(function(a) { txActions[a.transaction_id] = a; });
  }
  await loadCustomLogos();
  var mapResult = await sb.from('user_category_map').select('source, display');
  catMap = {};
  if (mapResult.data) mapResult.data.forEach(function(r) { catMap[r.source] = r.display; });
  await loadBudgets();

  // Build month range from data start date to current month
  var currentMonth = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0');
  var startMonth = dataStartDate.getFullYear() + '-' + String(dataStartDate.getMonth() + 1).padStart(2, '0');

  txMonths = [];
  var cursor = currentMonth;
  while (cursor >= startMonth) {
    txMonths.push(cursor);
    var cp = cursor.split('-');
    var cy = parseInt(cp[0]);
    var cm = parseInt(cp[1]) - 1;
    if (cm === 0) { cy--; cm = 12; }
    cursor = cy + '-' + String(cm).padStart(2, '0');
  }

  // Rebuilding the pickers resets them to this month, so note what was picked first.
  // Already on screen (a refresh on resume): keep it, unless you were away past
  // auto-lock. Fresh page load: use the saved view if it's still recent.
  var prevMonthSel = $('#tx-month-filter').value;
  var prevCardSel = $('#tx-card-filter').value;
  var restoredView = null;
  if (txViewExpired) { prevMonthSel = ''; prevCardSel = ''; }
  else if (!prevMonthSel) {
    restoredView = readTxView();
    if (restoredView) { prevMonthSel = restoredView.month; prevCardSel = restoredView.card; }
  }
  txViewExpired = false;

  // Populate month filter — parse YYYY-MM directly to avoid timezone issues
  var filter = $('#tx-month-filter');
  var monthNames = ['January','February','March','April','May','June','July','August','September','October','November','December'];
  filter.innerHTML = txMonths.map(function(m) {
    var parts = m.split('-');
    var full = monthNames[parseInt(parts[1]) - 1] + ' ' + parts[0];
    // The button shows just the month (year only when it isn't this year); the picker shows both
    var short = +parts[0] === now.getFullYear() ? monthNames[parseInt(parts[1]) - 1] : monthNames[parseInt(parts[1]) - 1].slice(0, 3) + ' ' + parts[0];
    return '<option value="' + m + '" data-full="' + full + '">' + short + '</option>';
  }).join('');

  // Show Plaid's real freshness time (when bank data was last updated)
  var updated = $('#tx-updated');
  var freshResult = await sb.from('plaid_items').select('plaid_last_checked_at, tx_last_synced_at').order('plaid_last_checked_at', { ascending: false, nullsFirst: false }).limit(1);
  if (freshResult.data && freshResult.data[0]) {
    var plaidTime = freshResult.data[0].plaid_last_checked_at;
    var syncTime = freshResult.data[0].tx_last_synced_at;
    // Up top: the exact day and time your bank data was last pulled
    var top = $('#act-updated'), when = plaidTime || syncTime;
    if (top && when) { top.textContent = 'Updated ' + whenExact(when); top.title = new Date(when).toLocaleString(); top.dataset.when = when; }
    if (plaidTime) {
      updated.textContent = 'Bank data from ' + formatTimestamp(plaidTime);
      updated.setAttribute('data-ts', plaidTime);
      updated.setAttribute('data-ts-prefix', 'Bank data from ');
    } else if (syncTime) {
      updated.textContent = 'Synced ' + formatTimestamp(syncTime);
      updated.setAttribute('data-ts', syncTime);
      updated.setAttribute('data-ts-prefix', 'Synced ');
    }
  }

  // Populate card filter using plaid_account_id for matching
  var cardFilter = $('#tx-card-filter');
  cardFilter.innerHTML = '<option value="all">All accounts</option>';
  if (cachedAccounts) {
    var usedAcct = {};
    txData.forEach(function(t) { if (t.plaid_account_id) usedAcct[t.plaid_account_id] = true; });
    cachedAccounts.forEach(function(a) {
      if (a.plaid_account_id && usedAcct[a.plaid_account_id]) {
        cardFilter.innerHTML += '<option value="' + esc(a.plaid_account_id) + '">' + esc((a.nickname || a.name || 'Account') + (a.closed_at ? ' (closed)' : '')) + '</option>';
      }
    });
  }

  selectIfPresent(filter, prevMonthSel);
  selectIfPresent(cardFilter, prevCardSel);

  renderTransactionMonth();
  renderHomeInsights();
  if (restoredView && restoredView.scroll) {
    var txTab = document.getElementById('tab-transactions');
    if (txTab) requestAnimationFrame(function() { txTab.scrollTop = restoredView.scroll; });
  }

  // Set initial button state every load, but only bind listeners once
  var btnIgnored = $('#btn-toggle-ignored');
  btnIgnored.textContent = showIgnoredTx ? 'Hide ignored' : 'Show ignored';
  
  if (!txListenersReady) {
    txListenersReady = true;

    filter.addEventListener('change', renderTransactionMonth);
    cardFilter.addEventListener('change', renderTransactionMonth);

    var searchInput = $('#tx-search');
    var searchTimer = null;
    searchInput.addEventListener('input', function() {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(renderTransactionMonth, 200);
    });

    btnIgnored.addEventListener('click', function() {
      showIgnoredTx = !showIgnoredTx;
      localStorage.setItem('alenjo_show_ignored', showIgnoredTx ? 'true' : 'false');
      this.textContent = showIgnoredTx ? 'Hide ignored' : 'Show ignored';
      renderTransactionMonth();
    });
  }

}

// The day the card was used (Plaid's authorized_date); falls back to the posted date
function swipeDate(tx) { return tx.authorized_date || tx.date; }
// An account added after your first connection counts only from the day Alenjo first saw it
var countFromCache = { src: null, map: {} };
function accountCountFrom(plaidAccountId) {
  if (!plaidAccountId || !cachedAccounts) return null;
  if (countFromCache.src !== cachedAccounts) {
    var m = {};
    cachedAccounts.forEach(function(a) { if (a.plaid_account_id && a.count_from) m[a.plaid_account_id] = a.count_from; });
    countFromCache = { src: cachedAccounts, map: m };
  }
  return countFromCache.map[plaidAccountId] || null;
}
// The full amount, in dollars: what the bank sent, or yours if you corrected it (amount_fixed).
// Splits, what came back and breakdowns all work from this. The bank's own number stays in tx.amount.
function txIsFixed(tx) { var a = txActions[tx.id]; return !!a && a.amount_fixed != null && a.amount_fixed !== ''; }
function txTotal(tx) { return txIsFixed(tx) ? Math.abs(parseFloat(txActions[tx.id].amount_fixed)) : Math.abs(+tx.amount || 0); }
function getEffectiveTx(tx) {
  var action = txActions[tx.id], full = txTotal(tx);
  var result = {
    excluded: false, amount: tx.amount < 0 ? -full : full, category: tx.enriched_category_primary || tx.category,
    actionType: action ? action.action_type : null,
    splitWays: action ? action.split_ways : null,
    splitPortion: action ? action.split_portion : null,
    reimbursement: 0,
    nickname: null, note: null, date: swipeDate(tx),
    isFixed: txIsFixed(tx), isSplit: false, isAdjusted: false, isRecategorized: false
  };
  // From before you added this account (its "count from" day): shown, not counted
  var cf = accountCountFrom(tx.plaid_account_id);
  if (cf && swipeDate(tx) < cf) { result.excluded = true; result.amount = 0; result.beforeTracking = true; }
  if (!action) return result;
  if (action.nickname) result.nickname = action.nickname;
  if (action.note) result.note = action.note;
  if (action.date_override) result.date = action.date_override;
  if (action.action_type === 'ignored' || action.action_type === 'reimbursed') {
    result.excluded = true;
    result.amount = 0;
  }
  if (action.amount_override != null && action.amount_override !== '') {
    result.isAdjusted = true;
    result.adjustedAmount = parseFloat(action.amount_override);
    if (!result.excluded) result.amount = tx.amount > 0 ? result.adjustedAmount : -result.adjustedAmount;
  } else if (action.split_portion && action.split_portion > 0) {
    result.isSplit = true;
    result.splitPortion = parseFloat(action.split_portion);
    result.reimbursement = full - result.splitPortion;
    if (!result.excluded) result.amount = tx.amount > 0 ? result.splitPortion : -result.splitPortion;
  } else if (action.split_ways && action.split_ways > 1) {
    result.isSplit = true;
    result.splitWays = action.split_ways;
    // Round up to nearest cent so user always gets the higher portion when amount doesn't divide evenly
    var userPortion = Math.ceil(full * 100 / action.split_ways) / 100;
    result.reimbursement = full - userPortion;
    if (!result.excluded) result.amount = tx.amount > 0 ? userPortion : -userPortion;
  }
  if (action.category_override) {
    result.isRecategorized = true;
    result.category = action.category_override;
  }
  // Broken up by category: the parts are what was on the receipt (out of the full amount); the
  // rest stays in the main category. Split or adjusted, every part shrinks by the same share
  // ($70 split 2 ways with $10 Gifts: $5 Gifts), and the rest takes any rounding cent.
  var cp = categoryParts(action);
  // Each part split on its own ($25: $5 Loans just you, $20 Personal care split 2 ways = $15 counts).
  // Only when the whole purchase isn't split or adjusted; you count your share of each part.
  if (cp.length && hasPartSplits(action) && !result.isSplit && !result.isAdjusted) {
    var sg = tx.amount < 0 ? -1 : 1, fullC = Math.round(full * 100), usedC = 0, mineC = 0, pl = [];
    cp.forEach(function(p) {
      var rc = Math.min(fullC - usedC, Math.round(p.amount * 100));
      if (rc <= 0) return;
      usedC += rc;
      var w = p.ways > 1 ? p.ways : 1, m = Math.ceil(rc / w);
      mineC += m;
      pl.push({ category: p.category, amount: sg * m / 100, receipt: rc / 100, ways: w });
    });
    var restC = fullC - usedC, rw = restWays(action);
    if (restC > 0) {
      var rm = Math.ceil(restC / (rw > 1 ? rw : 1));
      mineC += rm;
      pl.unshift({ category: result.category, amount: sg * rm / 100, rest: true, receipt: restC / 100, ways: rw > 1 ? rw : 1 });
    }
    result.isSplit = true; result.partSplit = true;
    result.reimbursement = (fullC - mineC) / 100;
    if (!result.excluded && pl.length) {
      result.amount = sg * mineC / 100;
      result.partsShare = fullC > 0 ? mineC / fullC : 1;
      result.isBrokenUp = true;
      result.parts = pl;
    }
  } else if (cp.length && !result.excluded) {
    var sign = result.amount < 0 ? -1 : 1, left = Math.round(Math.abs(result.amount) * 100), list = [];
    var share = full > 0 ? Math.min(1, Math.abs(result.amount) / full) : 1;
    result.partsShare = share;
    cp.forEach(function(p) {
      var c = Math.min(left, Math.round(p.amount * share * 100));
      if (c > 0) { list.push({ category: p.category, amount: sign * c / 100, receipt: p.amount }); left -= c; }
    });
    if (list.length) {
      result.isBrokenUp = true;
      result.parts = (left > 0 ? [{ category: result.category, amount: sign * left / 100, rest: true }] : []).concat(list);
    }
  }
  return result;
}
// The parts saved on a transaction: [{ category, amount }] (amounts positive, in dollars)
function categoryParts(action) {
  var p = action && action.category_parts;
  if (typeof p === 'string') { try { p = JSON.parse(p); } catch (e) { p = null; } }
  if (!Array.isArray(p)) return [];
  return p.filter(function(x) { return x && x.category && +x.amount > 0; }).map(function(x) {
    var o = { category: String(x.category), amount: Math.round(+x.amount * 100) / 100 };
    if (+x.ways > 1) o.ways = Math.min(50, Math.floor(+x.ways));
    return o;
  });
}
// How many ways "the rest" of a broken-up purchase is split, saved as { rest: true, ways } in the
// same list (it has no category or amount, so older versions of the app skip it)
function restWays(action) {
  var p = action && action.category_parts;
  if (typeof p === 'string') { try { p = JSON.parse(p); } catch (e) { p = null; } }
  var r = Array.isArray(p) ? p.filter(function(x) { return x && x.rest && +x.ways > 1; })[0] : null;
  return r ? Math.min(50, Math.floor(+r.ways)) : 1;
}
function hasPartSplits(action) {
  return restWays(action) > 1 || categoryParts(action).some(function(p) { return p.ways > 1; });
}
// The breakdown with every part's split dropped (for when the whole purchase gets one split)
function partsWithoutSplits(action) {
  var cp = categoryParts(action).map(function(p) { return { category: p.category, amount: p.amount }; });
  return cp.length ? cp : null;
}
function partsKey(action) { return JSON.stringify([categoryParts(action), restWays(action)]); }
// Where a transaction's counted money goes, category by category (one slice unless broken up)
function effSlices(eff) { return eff.parts || [{ category: eff.category, amount: eff.amount }]; }

var activeCategoryFilter = null;
var showIgnoredTx = localStorage.getItem('alenjo_show_ignored') === 'true';

// ---- Budgets: per category, per month. Money out is a spending limit (judged against an even
// pace through the month) or a fixed bill (paid vs expected). Money in is what you expect to receive.
var budgets = {};   // 'YYYY-MM' -> { out: {category: {amount}}, in: {...} }; each month has its own
function monthBudgets(month, side) {
  budgets[month] = budgets[month] || { out: {}, in: {} };
  return budgets[month][side];
}
async function loadBudgets() {
  var r = await sb.from('category_budgets').select('month, category, kind, amount, direction, items');
  budgets = {};
  (r.data || []).forEach(function(b) { monthBudgets(b.month, b.direction)[b.category] = { kind: b.kind, amount: parseFloat(b.amount), items: cleanItems(b.items) }; });
  if (cachedAccounts) renderUpcoming(cachedAccounts);   // the bills in them
}
function prevMonthKey(month) {
  var p = month.split('-'), d = new Date(+p[0], +p[1] - 2, 1);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
}
function wholeMoney(v) { return formatMoney(v); }   // keeps the cents
// Spending categories: Alenjo's original chart colors, without its browns and with no greens
// (green means income). These are for categories you made, picked by name.
var CATEGORY_COLORS = [
  '#4F6BD8', '#D98A2B', '#8A5CC2', '#C2524A', '#3E8CC7', '#B0679A',
  '#B8913A', '#6D6AC9', '#D46A5A', '#5E7FA3', '#7D4E8F', '#C04F86'
];
// Income sources: greens and teals (green means money in)
var INCOME_COLORS = ['var(--success)', '#4E9A73', '#3F7F86', '#7FB08F', '#5C8A5A', '#2F5F6E'];
// Each category keeps one color in every month, on every chart. A category you made gets one
// picked from its name (or listed here), so it stays put too.
var CATEGORY_COLOR = {
  'Food & drink': '#D98A2B', 'Shopping': '#C2524A', 'Personal care': '#B0679A', 'Home': '#B8913A',
  'Gifts': '#4F6BD8', 'Roth IRA': '#8A5CC2', 'Subscription': '#3E8CC7', 'Subscriptions': '#3E8CC7',
  'Rent & utilities': '#5E7FA3', 'Transportation': '#6D6AC9', 'Medical': '#7D4E8F', 'Entertainment': '#C04F86',
  'Travel': '#D46A5A', 'Bank fees': '#5E7FA3', 'Services': '#3E8CC7', 'Government & charity': '#8A5CC2',
  'Income': '#C04F86', 'Other': '#5E7FA3', 'Uncategorized': '#6D6AC9'
};
function nameHash(name) {
  var h = 0;
  for (var i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return h;
}
function categoryColor(name, income) {
  if (income) return name === 'Income' ? INCOME_COLORS[0] : INCOME_COLORS[1 + nameHash(name) % (INCOME_COLORS.length - 1)];
  // Renamed: keep the color it had under its first name
  var first = CATEGORY_COLOR[name] ? name : Object.keys(catMap).find(function(k) { return catMap[k] === name && CATEGORY_COLOR[k]; });
  return CATEGORY_COLOR[first] || CATEGORY_COLORS[nameHash(name) % CATEGORY_COLORS.length];
}

// After renaming an account: Activity (rows, filter, add-transaction picker, open sheet) uses the new name right away
function refreshAccountNames() {
  if (!cachedAccounts) return;
  var byPlaid = {};
  cachedAccounts.forEach(function(a) { if (a.plaid_account_id) byPlaid[a.plaid_account_id] = (a.nickname || a.name || 'Account') + (a.closed_at ? ' (closed)' : ''); });
  ['#tx-card-filter', '#add-tx-account'].forEach(function(sel) {
    var el = $(sel); if (!el) return;
    Array.prototype.forEach.call(el.options, function(o) { if (byPlaid[o.value]) o.textContent = byPlaid[o.value]; });
  });
  if (txData && txData.length) renderTransactionMonth();
  if (typeof actionTx !== 'undefined' && actionTx && actionSheet && actionSheet.classList.contains('visible')) renderTxSheet();
  syncPickerLabels();
}
function buildAccountMap() {
  var map = {};
  if (cachedAccounts) {
    cachedAccounts.forEach(function(a) {
      if (a.plaid_account_id) map[a.plaid_account_id] = a.nickname || (a.name || 'Account').replace(/\s*[*•]+\s*\d{2,4}\s*$/, '');
    });
  }
  return map;
}

var lastActKey = '';
function renderTransactionMonth() {
  sizeAcctFilter();
  var month = $('#tx-month-filter').value;
  var cardId = $('#tx-card-filter').value;
  saveTxView(false);
  if (month + '|' + cardId !== lastActKey) { activeDay = null; lastActKey = month + '|' + cardId; }
  var searchVal = ($('#tx-search').value || '').toLowerCase().trim();
  var breakdown = $('#tx-breakdown');
  var legend = $('#tx-category-legend');
  var accountMap = buildAccountMap();
  var showCardName = cardId === 'all';
  $('#tx-content').classList.toggle('is-searching', !!searchVal);
  if (searchVal) return renderTxSearch(searchVal, cardId, accountMap);

  // Filter by month using effective date (date_override if set)
  var filtered = txData.filter(function(tx) {
    var eff = getEffectiveTx(tx);
    return eff.date.substring(0, 7) === month;
  });

  // Filter by card using plaid_account_id
  if (cardId !== 'all') {
    filtered = filtered.filter(function(tx) { return tx.plaid_account_id === cardId; });
  }

  // Hide ignored/reimbursed unless toggled on
  var displayTx = filtered;
  if (!showIgnoredTx) {
    displayTx = displayTx.filter(function(tx) {
      var eff = getEffectiveTx(tx);
      return !eff.excluded;
    });
  }

  // On the earliest month you can open, "Show ignored" also lists anything you
  // moved to a month before it, so it can still be found and moved back.
  // These don't count toward this month's totals.
  var movedEarlier = {};
  if (showIgnoredTx && txMonths.length && month === txMonths[txMonths.length - 1]) {
    txData.forEach(function(tx) {
      var eff = getEffectiveTx(tx);
      if (eff.date.substring(0, 7) >= month) return;
      if (cardId !== 'all' && tx.plaid_account_id !== cardId) return;
      movedEarlier[tx.id] = eff.date.substring(0, 7);
      displayTx = displayTx.concat([tx]);
    });
  }

  // Filter by active category if pie slice clicked
  if (activeCategoryFilter) {
    displayTx = displayTx.filter(function(tx) {
      // A transaction broken up by category shows under each of its categories
      return effSlices(getEffectiveTx(tx)).some(function(sl) { return normalizeCategory(sl.category) === activeCategoryFilter; });
    });
  }

  if (activeDay) {
    displayTx = displayTx.filter(function(tx) { return parseInt(getEffectiveTx(tx).date.substring(8, 10), 10) === activeDay; });
  }

  // Money in view: only incoming money (no transfers between your accounts)
  if (incomeMode) {
    displayTx = displayTx.filter(function(tx) {
      var eff = getEffectiveTx(tx);
      return !eff.excluded && eff.amount < 0 && effSlices(eff).some(function(sl) { return !isTransferCategory(baseCategory(sl.category)); });
    });
  }

  // ---- Summary: spent / money in / transfers (effective amounts, skip excluded)
  var byCategory = {}, spent = 0, moneyIn = 0, byDay = {};
  var outByCat = {};
  filtered.forEach(function(tx) {
    var eff = getEffectiveTx(tx);
    if (eff.excluded) return;
    // Broken up by category: each part counts toward its own category
    effSlices(eff).forEach(function(sl) {
      var cat = normalizeCategory(sl.category);
      // Transfers stay out of spending even if you renamed or deleted that category
      if (isTransferCategory(baseCategory(sl.category))) return;
      // The chart, chips and big number follow whichever side you're looking at
      var amt = Math.abs(sl.amount), isOut = eff.amount > 0;
      if (isOut) { spent += amt; outByCat[cat] = (outByCat[cat] || 0) + amt; } else moneyIn += amt;
      if (isOut === !incomeMode) {
        byCategory[cat] = (byCategory[cat] || 0) + amt;
        var day = parseInt(eff.date.substring(8, 10), 10);
        byDay[day] = byDay[day] || {};
        byDay[day][cat] = (byDay[day][cat] || 0) + amt;
      }
    });
  });
  if (activeCategoryFilter && !byCategory[activeCategoryFilter]) activeCategoryFilter = null;
  var shownSpent = activeCategoryFilter ? byCategory[activeCategoryFilter] : (incomeMode ? moneyIn : spent);
  $('#act-spent-label').textContent = activeCategoryFilter ? activeCategoryFilter : (incomeMode ? 'Income' : 'Spent');
  $('#act-spent').textContent = (incomeMode && shownSpent > 0 && !hideMoney ? '+' : '') + formatMoney(shownSpent);
  $('#act-spent').classList.toggle('is-in', incomeMode);
  // One sentence: spent vs what came in this month (all accounts; transfers between your accounts left out)
  // Nothing picked: spent vs made. A category picked: its share of your income.
  // Income picked: how much of it you kept (your savings rate).
  var net = $('#act-net'), gap = Math.round((moneyIn - spent) * 100) / 100;
  var pctOf = function(x) { var v = x / moneyIn * 100; return (v > 0 && v < 0.1 ? '<0.1' : (Math.round(v * 10) / 10).toLocaleString('en-US')) + '%'; };
  if (cardId !== 'all' || (!moneyIn && !spent)) net.innerHTML = '';
  else if (incomeMode) {
    if (!moneyIn) net.innerHTML = 'Nothing has come in yet';
    else if (gap >= 0) net.innerHTML = 'You kept <b class="good">' + pctOf(gap) + '</b> of it';
    else net.innerHTML = 'You spent <b class="bad">' + pctOf(-gap) + ' more</b> than this';
  } else if (activeCategoryFilter) {
    // A category picked: its share of your income, then whether it's within its budget
    var catAmt = outByCat[activeCategoryFilter] || 0, cb = monthBudgets(month, 'out')[activeCategoryFilter];
    var parts = [];
    if (moneyIn) parts.push('<b>' + pctOf(catAmt) + '</b> of income');
    if (cb) parts.push(catAmt > cb.amount + 0.005 ? '<b class="bad">' + wholeMoney(catAmt - cb.amount) + ' over budget</b>' : '<b class="good">On budget</b>');
    net.innerHTML = parts.join(' · ') || 'No budget set';
  }
  else if (!moneyIn) net.innerHTML = 'Nothing has come in yet';
  // The whole line opens your income. "So far" only this month: more can still go out or come in.
  else {
    var soFar = month === nyDay().slice(0, 7) ? '<span class="act-sofar"> so far</span>' : '';
    net.innerHTML = '<button type="button" class="act-vs" data-show-income="1"><span>' +
      (gap ? '<b class="' + (gap > 0 ? 'good' : 'bad') + '">' + wholeMoney(Math.abs(gap)) + (gap > 0 ? ' under' : ' over') + '</b> your income' : 'Exactly your income') + soFar + '</span>' +
      '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg></button>';
  }
  $('#act-bars').setAttribute('aria-label', (incomeMode ? 'Money in' : 'Spending') + ' by day. Tap a day to see its transactions.');

  // ---- One chart: spending by day, each bar stacked by category.
  // The names under it are the legend and the filter.
  var catEntries = Object.keys(byCategory).map(function(k) { return [k, byCategory[k]]; }).sort(function(a, b) { return b[1] - a[1]; });
  var categoryColorMap = {};
  // Money in is always green (income sources in greens); spending never is
  catEntries.forEach(function(e) { categoryColorMap[e[0]] = categoryColor(e[0], incomeMode); });
  var parts = month.split('-'), y = parseInt(parts[0], 10), m = parseInt(parts[1], 10);
  var daysInMonth = new Date(y, m, 0).getDate();
  var now = new Date();
  var isThisMonth = now.getFullYear() === y && now.getMonth() + 1 === m;
  var lastDay = isThisMonth ? now.getDate() : daysInMonth;
  if (activeDay && activeDay > lastDay) activeDay = null;
  // Picked a day that doesn't have the filtered category: drop the category filter
  if (activeDay && activeCategoryFilter && !(byDay[activeDay] || {})[activeCategoryFilter]) { activeCategoryFilter = null; return renderTransactionMonth(); }
  var dayTotal = function(d) {
    var o = byDay[d] || {};
    if (activeCategoryFilter) return o[activeCategoryFilter] || 0;
    return Object.keys(o).reduce(function(s, k) { return s + o[k]; }, 0);
  };
  var maxDay = 0;
  for (var dd = 1; dd <= lastDay; dd++) maxDay = Math.max(maxDay, dayTotal(dd));
  // Scrollable bars: Week / 2 weeks fill the width with that many days, Month fits them all
  var vis = Math.min(actRange, daysInMonth);
  var barsEl = $('#act-bars');
  barsEl.style.setProperty('--vis', vis);
  barsEl.classList.toggle('dense', vis > 14);
  var bars = '';
  for (var d = 1; d <= daysInMonth; d++) {
    var future = d > lastDay;
    var total = future ? 0 : dayTotal(d);
    var date = new Date(y, m - 1, d);
    // In direct proportion to dollars: twice the money is twice as tall, for a day and for each color
    // in it. (A day too small to see still gets a sliver, in style.css.)
    var h = total && maxDay ? total / maxDay * 100 : 0;
    var segs = '';
    // The day's biggest category at the bottom
    var inDay = byDay[d] || {};
    if (total) Object.keys(inDay).sort(function(a, b) { return inDay[b] - inDay[a]; }).forEach(function(c) {
      if (!inDay[c] || (activeCategoryFilter && activeCategoryFilter !== c)) return;
      segs += '<i style="flex-grow:' + Math.round(inDay[c] * 100) + ';background:' + categoryColorMap[c] + '"></i>';
    });
    // Month view: every 7th day, plus the last day only when it isn't crowding the last weekly
    // mark (30 or 31 next to 29 would run together as "2930")
    var lastWeekly = daysInMonth - ((daysInMonth - 1) % 7);
    var showLabel = vis <= 14 || d === 1 || d % 7 === 1 || (d === daysInMonth && daysInMonth - lastWeekly >= 4);
    bars += '<button type="button" class="act-bar' + (activeDay === d ? ' on' : '') + (activeDay && activeDay !== d ? ' dim' : '') + (isThisMonth && d === now.getDate() ? ' today' : '') + '" data-day="' + d + '"' + (future ? ' disabled' : '') +
      ' aria-pressed="' + (activeDay === d) + '" aria-label="' + MONTH_SHORT[m - 1] + ' ' + d + ': ' + formatMoney(total) + '">' +
      '<span class="act-bar-col">' + (h ? '<span class="act-bar-fill" style="height:' + h.toFixed(2) + '%">' + segs + '</span>' : '<span class="act-bar-zero"></span>') + '</span>' +
      '<span class="act-bar-label">' + (showLabel ? (vis <= 14 ? '<small>' + 'SMTWTFS'.charAt(date.getDay()) + '</small>' : '') + d : '') + '</span>' +
    '</button>';
  }
  var keepScroll = barsEl.dataset.month === month && barsEl.dataset.vis === String(vis);
  var prevScroll = barsEl.scrollLeft;
  barsEl.innerHTML = bars;
  // Start at the most recent days (or the picked day); keep position on re-render
  if (keepScroll) barsEl.scrollLeft = prevScroll;
  else { barsEl._focusDay = activeDay || lastDay; scrollBarsToFocus(); }
  barsEl.dataset.month = month; barsEl.dataset.vis = String(vis);
  $('#act-range').querySelectorAll('button').forEach(function(b) { b.classList.toggle('on', Math.min(+b.dataset.range, daysInMonth) === vis); });
  if (activeDay) net.innerHTML = '';

  if (activeDay) {
    var dayAmt = dayTotal(activeDay);
    $('#act-spent-label').textContent = new Date(y, m - 1, activeDay).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) + (activeCategoryFilter ? ' · ' + activeCategoryFilter : '');
    $('#act-spent').textContent = formatMoney(dayAmt);
    $('#act-daily-note').innerHTML = '<button type="button" class="act-pill" id="act-clear-day">All of ' + MONTH_LONG[m - 1] + '</button>';
  } else if (incomeMode) {
    // The pill always leads back out of what you opened: a day, or your income (on any account)
    $('#act-daily-note').innerHTML = '<button type="button" class="act-pill" id="act-show-spending" aria-label="Back to spending"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>Spending</button>';
  } else if (cardId === 'all') {
    $('#act-daily-note').innerHTML = '<button type="button" class="act-pill" id="act-set-budget">Budgets</button>';
  } else {
    $('#act-daily-note').textContent = '';
  }

  // Legend under the bars: names only, two rows to a page, swipe for more (dots show the page).
  // Tap one to filter, again to clear. With a day picked, only that day's categories.
  var legEntries = catEntries;
  if (activeDay) {
    var od = byDay[activeDay] || {};
    legEntries = Object.keys(od).map(function(k) { return [k, od[k]]; }).sort(function(a, b) { return b[1] - a[1]; });
  }
  // Stay on the legend page you were on (read before rebuilding: measuring the pages resets it)
  var legKey = month + '|' + cardId + '|' + (activeDay || '') + '|' + incomeMode;
  var keepPage = legend.dataset.key === legKey ? Math.round(legend.scrollLeft / Math.max(1, legend.clientWidth)) : 0;
  legItems = legEntries.map(function(e) {
    var on = activeCategoryFilter === e[0];
    return '<button type="button" class="act-leg' + (on ? ' on' : activeCategoryFilter ? ' dim' : '') + '" data-cat="' + esc(e[0]) + '" aria-pressed="' + on + '"><i style="background:' + categoryColorMap[e[0]] + '"></i><span>' + esc(e[0]) + '</span></button>';
  });
  legend.dataset.key = legKey;
  drawLegend(keepPage);

  // ---- Transactions grouped by day
  displayTx.sort(function(a, b) {
    var da = getEffectiveTx(a).date || a.date, db = getEffectiveTx(b).date || b.date;
    if (da !== db) return da > db ? -1 : 1;
    return (b.authorized_datetime || '') > (a.authorized_datetime || '') ? 1 : -1;
  });
  var html = '';
  if (!displayTx.length) {
    html += '<p class="act-empty-note">' + 'No transactions here yet.' + '</p>';
  }
  var groups = [], groupMap = {};
  displayTx.forEach(function(tx) {
    var key = getEffectiveTx(tx).date || tx.date;
    if (!groupMap[key]) { groupMap[key] = []; groups.push(key); }
    groupMap[key].push(tx);
  });
  groups.forEach(function(key) {
    var dayNet = 0;
    groupMap[key].forEach(function(tx) { var e = getEffectiveTx(tx); if (!e.excluded && !movedEarlier[tx.id]) dayNet -= e.amount; });
    html += '<div class="act-day"><div class="act-day-head"><span>' + friendlyDay(key) + '</span><span>' + (dayNet > 0 ? '+' : dayNet < 0 ? '−' : '') + formatMoney(dayNet) + '</span></div>';
    html += '<div class="act-day-rows">' + groupMap[key].map(function(tx) {
      return txRowHtml(tx, { account: showCardName ? accountMap : null, category: activeCategoryFilter, movedTo: movedEarlier[tx.id] });
    }).join('') + '</div>';
    html += '</div>';
  });
  breakdown.innerHTML = html;
  updateMonthButtons();
}

// One transaction in a list. opts: account (names by id, or null to leave it out), category (the
// one being filtered on), movedTo (a month it was moved to), date (show the day on the row)
function txRowHtml(tx, opts) {
  var eff = getEffectiveTx(tx);
  var name = eff.nickname || tx.enriched_merchant_name || tx.merchant_name || tx.name || 'Unknown';
  var cat = normalizeCategory(eff.category);
  // Broken up: "Shopping +2". Filtered to one of its categories: that part and its amount
  var partShown = null;
  if (eff.parts) {
    if (opts.category) partShown = eff.parts.find(function(sl) { return normalizeCategory(sl.category) === opts.category; }) || null;
    cat = partShown ? normalizeCategory(partShown.category) + ' · part of ' + formatMoney(Math.abs(eff.amount)) : normalizeCategory(eff.parts[0].category) + ' +' + (eff.parts.length - 1);
  }
  var acctName = opts.account ? opts.account[tx.plaid_account_id] || (tx.plaid_account_id ? 'Account' : 'Cash') : '';
  var income = tx.amount < 0;
  var tags = '';
  if (tx.pending) tags += '<span class="act-tag act-tag-pending">Pending</span>';
  if (eff.beforeTracking) tags += '<span class="act-tag">Before tracking</span>';
  if (opts.movedTo) tags += '<span class="act-tag act-tag-pending">Moved to ' + MONTH_LONG[parseInt(opts.movedTo.substring(5, 7), 10) - 1] + '</span>';
  else if (eff.date !== swipeDate(tx)) tags += '<span class="act-tag">Moved</span>';
  if (eff.actionType === 'reimbursed') tags += '<span class="act-tag">Reimbursed</span>';
  if (eff.actionType === 'ignored') tags += '<span class="act-tag">Ignored</span>';
  // Anything set on the Split page says Split, money given back too. Adjusted is an amount corrected by hand.
  if (!eff.excluded && eff.isFixed && !eff.isSplit && !eff.isAdjusted) tags += '<span class="act-tag act-tag-adjusted">Adjusted</span>';
  else if (!eff.excluded && (eff.isSplit || eff.isAdjusted)) tags += '<span class="act-tag act-tag-split">' + (eff.splitWays ? 'Split ' + eff.splitWays + ' ways' : 'Split') + '</span>';
  if (eff.nickname) tags += '<span class="act-tag">Renamed</span>';
  // Store logo (see txLogoUrl); the first letter shows underneath as a fallback
  var logoSrc = pic(txLogoUrl(tx, eff));
  var avatar = '<span class="act-avatar" data-i="' + esc(name.charAt(0).toUpperCase()) + '">' +
    (logoSrc ? '<img src="' + esc(logoSrc) + '" alt="" loading="lazy" data-hide-broken>' : '') + '</span>';
  var amountMain = (income ? '+' : '−') + formatMoney(partShown ? partShown.amount : (eff.isSplit || eff.isAdjusted) && !eff.excluded ? eff.amount : txTotal(tx));
  return '<div class="tx-row act-row' + (eff.excluded || opts.movedTo ? ' is-excluded' : '') + '" role="button" tabindex="0" data-txid="' + esc(tx.id) + '">' +
    avatar +
    '<span class="act-row-main"><span class="act-row-name">' + esc(name) + '</span>' +
    '<span class="act-row-meta">' + [opts.date ? formatLiabDate(eff.date) : '', esc(acctName), opts.date ? '' : esc(cat)].filter(Boolean).join(' · ') + '</span>' +
    (eff.note ? '<span class="act-row-note">' + esc(eff.note) + '</span>' : '') + '</span>' +
    '<span class="act-row-right"><span class="act-row-amt ' + (tx.pending ? 'is-pending' : income ? 'is-in' : 'is-out') + '">' + amountMain + '</span>' +
    (tags ? '<span class="act-row-tags">' + tags + '</span>' : '') + '</span>' +
  '</div>';
}

// Search looks through every month at once: names (yours and the bank's), notes and amounts
function txMatches(tx, q) {
  var eff = getEffectiveTx(tx);
  if ([eff.nickname, eff.note, tx.enriched_merchant_name, tx.merchant_name, tx.name].join('\n').toLowerCase().indexOf(q) >= 0) return true;
  var num = q.replace(/[$,]/g, '');
  return /^\d+(\.\d*)?$/.test(num) && [tx.amount, txTotal(tx), eff.amount].some(function(v) { return Math.abs(+v || 0).toFixed(2).indexOf(num) === 0; });
}
function renderTxSearch(q, cardId, accountMap) {
  activeDay = null; activeCategoryFilter = null;
  var hits = txData.filter(function(tx) {
    return (cardId === 'all' || tx.plaid_account_id === cardId) && (showIgnoredTx || !getEffectiveTx(tx).excluded) && txMatches(tx, q);
  }).sort(function(a, b) {
    var da = getEffectiveTx(a).date, db = getEffectiveTx(b).date;
    return da !== db ? (da > db ? -1 : 1) : (b.authorized_datetime || '') > (a.authorized_datetime || '') ? 1 : -1;
  });
  var total = 0, months = [], byMonth = {};
  hits.forEach(function(tx) {
    var eff = getEffectiveTx(tx), k = eff.date.slice(0, 7);
    if (!byMonth[k]) { byMonth[k] = { net: 0, list: [] }; months.push(k); }
    byMonth[k].list.push(tx);
    if (!eff.excluded) { byMonth[k].net -= eff.amount; total -= eff.amount; }
  });
  var signed = function(v) { return (v > 0.005 ? '+' : v < -0.005 ? '−' : '') + formatMoney(v); };
  $('#act-spent-label').textContent = hits.length + (hits.length === 1 ? ' match' : ' matches') + ', all months';
  $('#act-spent').textContent = signed(total);
  $('#act-spent').classList.toggle('is-in', total > 0.005);
  var thisYear = String(new Date().getFullYear());
  $('#tx-breakdown').innerHTML = months.map(function(k) {
    return '<div class="act-day"><div class="act-day-head"><span>' + MONTH_LONG[+k.slice(5) - 1] + (k.slice(0, 4) !== thisYear ? ' ' + parseInt(k, 10) : '') + '</span><span>' + signed(byMonth[k].net) + '</span></div>' +
      '<div class="act-day-rows">' + byMonth[k].list.map(function(tx) { return txRowHtml(tx, { account: cardId === 'all' ? accountMap : null, date: true }); }).join('') + '</div></div>';
  }).join('');
  if (!hits.length) {
    var none = document.createElement('p');
    none.className = 'act-empty-note';
    none.textContent = 'Nothing matches “' + q + '” in any month' + (cardId !== 'all' ? ' for this account' : '') + '.';
    $('#tx-breakdown').appendChild(none);
  }
}


// In-app picker sheet instead of the native select popup (keeps the app's look)
var pickerSelect = null;
var PICKED_SVG = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>';
function openPicker(sel) {
  pickerSelect = sel;
  var label = sel.getAttribute('aria-label') || (sel.id && document.querySelector('label[for="' + sel.id + '"]') ? document.querySelector('label[for="' + sel.id + '"]').textContent : 'Choose');
  $('#picker-title').textContent = label;
  var byAccount = sel.id === 'tx-card-filter' && cachedAccounts;
  $('#picker-sheet').classList.toggle('by-account', !!byAccount);
  $('#picker-list').innerHTML = byAccount ? accountPickerHtml(sel) : Array.prototype.map.call(sel.options, function(o, i) {
    var on = i === sel.selectedIndex;
    return '<button type="button" class="picker-row' + (on ? ' on' : '') + '" role="option" aria-selected="' + on + '" data-i="' + i + '"><span>' + esc(o.dataset.full || o.textContent) + '</span>' +
      (on ? PICKED_SVG : '') + '</button>';
  }).join('');
  var ov = $('#picker-sheet');
  ov.classList.add('visible'); ov.setAttribute('aria-hidden', 'false');
  var cur = ov.querySelector('[data-i].on');
  if (cur) { cur.scrollIntoView({ block: byAccount ? 'nearest' : 'center' }); cur.focus({ preventScroll: true }); }
  ov.querySelectorAll('.adds-scroll').forEach(showAddsCount);
}
// Activity's account filter: the rows of "How it adds up" (card art, name, bank and digits), one box per
// kind of account, three at a time. Every option shows up, whatever its type.
function accountPickerHtml(sel) {
  var byId = {}, groups = [
    { title: 'Checking', rows: [] }, { title: 'Savings', rows: [] }, { title: 'Credit cards', rows: [] }, { title: 'Other accounts', rows: [] }
  ], all = '';
  cachedAccounts.forEach(function(a) { if (a.plaid_account_id) byId[a.plaid_account_id] = a; });
  Array.prototype.forEach.call(sel.options, function(o, i) {
    var a = byId[o.value], on = i === sel.selectedIndex;
    var row = '<button type="button" class="acct-row adds-row' + (on ? ' on' : '') + '" role="option" aria-selected="' + on + '" data-i="' + i + '">' +
      (a ? '<span class="acct-row-badge">' + accountBadge(a) + '</span>' : '') +
      '<span class="acct-row-main"><span class="account-name">' + esc(a ? accountLabel(a) : o.textContent) + '</span>' +
      (a ? '<span class="account-sub">' + esc([a.institution, a.mask ? shownMask(a.mask) : '', a.closed_at ? 'Closed' : ''].filter(Boolean).join(' · ')) + '</span>' : '') +
      '</span>' + (on ? PICKED_SVG : '') + '</button>';
    if (o.value === 'all') { all = '<div class="adds-group">' + row + '</div>'; return; }
    var type = a && a.type;
    groups[type === 'credit' ? 2 : type !== 'depository' ? 3 : a.subtype === 'savings' ? 1 : 0].rows.push(row);
  });
  return all + groups.map(function(g) {
    if (!g.rows.length) return '';
    var more = g.rows.length > ADDS_ROWS;
    return '<div role="group" aria-label="' + g.title + '"><div class="adds-label"><span>' + g.title + '</span>' + (more ? '<span class="adds-count"></span>' : '') + '</div>' +
      '<div class="adds-group"><div class="adds-scroll">' + g.rows.join('') + '</div></div></div>';
  }).join('');
}
function closePicker() {
  var ov = $('#picker-sheet');
  ov.classList.remove('visible'); ov.setAttribute('aria-hidden', 'true');
  if (pickerSelect && pickerSelect.parentNode.querySelector('.picker-hit')) pickerSelect.parentNode.querySelector('.picker-hit').focus({ preventScroll: true });
  pickerSelect = null;
}
(function wirePicker() {
  var ov = $('#picker-sheet');
  if (!ov) return;
  ov.addEventListener('click', function(e) {
    var row = e.target.closest('[data-i]');
    if (row && pickerSelect) {
      var sel = pickerSelect, i = +row.dataset.i;
      closePicker();
      if (sel.selectedIndex !== i) { sel.selectedIndex = i; sel.dispatchEvent(new Event('change', { bubbles: true })); }
      return;
    }
    if (e.target === ov) closePicker();
  });
  ov.addEventListener('scroll', function(e) { if (e.target.classList.contains('adds-scroll')) showAddsCount(e.target); }, true);
  document.addEventListener('keydown', function(e) { if (e.key === 'Escape' && ov.classList.contains('visible')) closePicker(); });
  // A transparent button over each select opens the picker
  document.querySelectorAll('select:not(.visually-hidden)').forEach(function(sel) {
    var wrap = document.createElement('span');
    wrap.className = 'picker-wrap';
    sel.parentNode.insertBefore(wrap, sel);
    wrap.appendChild(sel);
    sel.tabIndex = -1;
    var hit = document.createElement('button');
    hit.type = 'button'; hit.className = 'picker-hit';
    hit.setAttribute('aria-label', (sel.getAttribute('aria-label') || 'Choose') + ': ' + (sel.options[sel.selectedIndex] ? sel.options[sel.selectedIndex].textContent : ''));
    hit.addEventListener('click', function(e) { e.preventDefault(); e.stopPropagation(); openPicker(sel); });
    wrap.appendChild(hit);
  });
})();

// Legend pages: two rows and at most 6 names each. The rows are real rows that can't wrap, so a third
// one is impossible; what doesn't fit goes to the next page. Pages depend on how wide the names are
// drawn, so they're worked out again when that changes: the tab is shown (it has no width before),
// the screen turns, or the font arrives. Until then a name too long for its row ends in "…".
var legItems = [], legWidth = 0;
function drawLegend(keepPage) {
  var legend = $('#tx-category-legend'), pages = paginateLegend(legend, legItems);
  // A picked category always stays in view: go to its page if it's on another one
  if (activeCategoryFilter) {
    var picked = 'data-cat="' + esc(activeCategoryFilter) + '"';
    pages.forEach(function(pg, i) { if (pg.indexOf(picked) !== -1) keepPage = i; });
  }
  keepPage = Math.min(keepPage, Math.max(0, pages.length - 1));
  legend.innerHTML = pages.join('');
  legWidth = legend.clientWidth;
  legend.scrollLeft = keepPage * legWidth;
  $('#act-leg-dots').innerHTML = pages.length > 1 ? pages.map(function(_, i) { return '<button type="button" data-page="' + i + '" aria-label="Page ' + (i + 1) + ' of ' + pages.length + '"></button>'; }).join('') : '';
  updateLegendDots();
}
// Same names, new widths: stay on the page that holds the name you were looking at
function redrawLegend() {
  var legend = $('#tx-category-legend');
  if (!legItems.length || !legend.clientWidth) return;
  var page = legend.children[Math.round(legend.scrollLeft / legend.clientWidth)], first = page && page.querySelector('.act-leg'), cat = first && first.dataset.cat;
  drawLegend(0);
  if (!cat || activeCategoryFilter) return;
  Array.prototype.forEach.call(legend.children, function(pg, i) {
    if (Array.prototype.some.call(pg.querySelectorAll('.act-leg'), function(b) { return b.dataset.cat === cat; })) legend.scrollLeft = i * legend.clientWidth;
  });
  updateLegendDots();
}
function paginateLegend(legend, items) {
  var pages = [], avail = legend.clientWidth - 8, GAP = 4, widths = [];
  if (avail > 0) {
    legend.innerHTML = '<div class="act-leg-page is-measuring">' + items.join('') + '</div>';
    widths = Array.prototype.map.call(legend.firstChild.children, function(el) { return Math.ceil(el.getBoundingClientRect().width); });
  }
  var rows = null, rowW = 0, count = 0;
  items.forEach(function(it, k) {
    // Not on screen yet: three to a row for now
    var w = avail > 0 ? Math.min(widths[k], avail) : 1, full = avail > 0 ? rowW + GAP + w > avail : rowW === 3;
    if (!rows || count === 6 || (full && rows.length === 2)) { rows = [[]]; pages.push(rows); rowW = count = 0; }
    else if (full) { rows.push([]); rowW = 0; }
    rowW += avail > 0 ? (rowW ? GAP : 0) + w : 1;
    rows[rows.length - 1].push(it);
    count++;
  });
  return pages.map(function(p) { return '<div class="act-leg-page">' + p.map(function(row) { return '<div class="act-leg-row">' + row.join('') + '</div>'; }).join('') + '</div>'; });
}
// Which legend page you're on
function updateLegendDots() {
  var leg = $('#tx-category-legend'), dots = $('#act-leg-dots');
  if (!leg || !dots || !dots.children.length) return;
  var at = Math.round(leg.scrollLeft / Math.max(1, leg.clientWidth));
  Array.prototype.forEach.call(dots.children, function(d, i) { d.classList.toggle('on', i === at); d.setAttribute('aria-current', i === at ? 'true' : 'false'); });
}
var activeDay = null;
var incomeMode = false;   // Activity: false = spending, true = money in
// Scroll the day bars so the focus day (today, or the picked day) is at the right edge.
// If the tab is hidden (width 0) this waits until it's shown.
function scrollBarsToFocus() {
  var el = $('#act-bars');
  if (!el || !el._focusDay || !el.clientWidth) return;
  var col = el.scrollWidth / el.children.length;
  el.scrollLeft = Math.max(0, el._focusDay * col - el.clientWidth);
  el._focusDay = null;
}
if (window.ResizeObserver) {
  new ResizeObserver(function() { requestAnimationFrame(function() {
    scrollBarsToFocus();
    if ($('#tx-category-legend').clientWidth !== legWidth) redrawLegend(); else updateLegendDots();
  }); }).observe(document.getElementById('tx-content'));
}
if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', function() { redrawLegend(); });
var actRange = parseInt(localStorage.getItem('alenjo_act_range') || '7', 10) || 7;
(function wireActBars() {
  var bars = $('#act-bars'), range = $('#act-range'), note = $('#act-daily-note');
  if (!bars) return;
  bars.addEventListener('click', function(e) {
    var b = e.target.closest('.act-bar');
    if (!b || b.disabled) return;
    var d = +b.dataset.day;
    activeDay = activeDay === d ? null : d;
    renderTransactionMonth();
  });
  range.addEventListener('click', function(e) {
    var b = e.target.closest('button[data-range]');
    if (!b) return;
    actRange = +b.dataset.range;
    try { localStorage.setItem('alenjo_act_range', String(actRange)); } catch (err) {}
    renderTransactionMonth();
  });
  note.addEventListener('click', function(e) {
    if (e.target.closest('#act-show-spending')) { incomeMode = false; activeCategoryFilter = null; renderTransactionMonth(); }
    if (e.target.id === 'act-clear-day') { activeDay = null; renderTransactionMonth(); }
    if (e.target.id === 'act-set-budget') openBudgetSheet('out');
  });
  // The income line under the big number
  $('#act-net').addEventListener('click', function(e) {
    var b = e.target.closest('[data-show-income]'); if (!b) return;
    incomeMode = b.dataset.showIncome === '1'; activeCategoryFilter = null;
    renderTransactionMonth();
  });
  // Legend: tap a name to filter (again to clear)
  var legend = $('#tx-category-legend');
  legend.addEventListener('click', function(e) {
    var el = e.target.closest('.act-leg'); if (!el) return;
    activeCategoryFilter = activeCategoryFilter === el.dataset.cat ? null : el.dataset.cat;
    renderTransactionMonth();
  });
  legend.addEventListener('scroll', function() { requestAnimationFrame(updateLegendDots); }, { passive: true });
  $('#act-leg-dots').addEventListener('click', function(e) {
    var d = e.target.closest('[data-page]'); if (!d) return;
    legend.scrollTo({ left: +d.dataset.page * legend.clientWidth, behavior: 'smooth' });
  });
})();

// Privacy / Security / FAQ open inside the app (no new browser window, no white flash,
// and you stay signed in)
(function wireInfoPanel() {
  // Privacy, Security and FAQ aren't on the public site: they're stored in the database,
  // readable only when signed in, and shown here inside the app.
  var panel = $('#info-panel'), frame = $('#info-frame');
  if (!panel) return;
  var lastFocus = null, pages = {};
  async function pageHtml(slug) {
    if (pages[slug]) return pages[slug];
    var res = await sb.from('info_pages').select('gz_b64').eq('slug', slug).maybeSingle();
    if (res.error || !res.data) throw new Error('not available');
    var bin = atob(res.data.gz_b64), bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    var stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    pages[slug] = await new Response(stream).text();
    return pages[slug];
  }
  // Each page shows only itself in the app (no Privacy / Security / FAQ switcher), in the same soft
  // cards as Settings: no outlines and no divider lines
  var INFO_LOOK = '.embed .layout { padding-top: 0; }' +
    '.embed h1 { margin: 8px 0 6px; font-size: 2rem; letter-spacing: 0; }' +
    '.tile, .sec, .tbl, .tbl tr, .tbl th, .tbl td, pre, .rows, .rows > div, details.tech, .faq-search, .faq-list, .faq-list details + details { border: none !important; }' +
    '.rows > div { padding: 8px 0; }' +
    '.doc h2 { margin-top: 28px; padding-top: 0; border-top: none; }' +
    '.faq-search { min-height: 48px; padding: 0 16px; border-radius: 16px; margin-bottom: 24px; }' +
    '.faq-search:focus-within { box-shadow: 0 0 0 1.5px var(--accent) inset; }' +
    '.faq-group { margin-bottom: 24px; }' +
    '.faq-group[hidden], .faq-list details[hidden] { display: none; }' +
    '.faq-group h2 { letter-spacing: 0; text-transform: none; }' +
    '.faq-list details[open] summary { font-weight: 600; }';
  // FAQ search. The page can't run scripts, and Safari doesn't pass typing in such a frame on to the
  // app, so while the page is open the app looks at the box a few times a second instead.
  var searchTimer = null;
  function watchSearch(doc) {
    clearInterval(searchTimer);
    var box = doc.getElementById('faq-q'), empty = doc.getElementById('faq-empty'), last = '';
    if (!box) return;
    searchTimer = setInterval(function() {
      var q = box.value.trim().toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"');
      if (q === last) return;
      last = q;
      var any = false;
      doc.querySelectorAll('.faq-group').forEach(function(g) {
        var shown = 0;
        g.querySelectorAll('details').forEach(function(d) {
          var text = d.textContent.toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"');
          var hit = !q || text.indexOf(q) !== -1;
          d.hidden = !hit;
          d.open = !!q && hit;
          if (hit) shown++;
        });
        g.hidden = !shown;
        if (shown) any = true;
      });
      if (empty) empty.style.display = any ? 'none' : 'block';
    }, 150);
  }
  async function show(slug, hash) {
    if (!currentUser) return;
    clearInterval(searchTimer);
    frame.classList.remove('loaded');
    if (panel.hidden) {
      panel.hidden = false;
      requestAnimationFrame(function() { panel.classList.add('open'); });
    }
    try {
      var html = await pageHtml(slug);
      var dark = (document.documentElement.getAttribute('data-theme') || 'light') === 'dark';
      // The frame can't run scripts (sandboxed, and the page's own scripts are removed), so the
      // app does their jobs: the look (theme + in-app layout) goes on the page before it shows,
      // and taps on links to other info pages are handled below.
      var page = new DOMParser().parseFromString(html, 'text/html'), root = page.documentElement;
      page.querySelectorAll('script').forEach(function(s) { s.remove(); });
      page.querySelectorAll('link[media="print"]').forEach(function(l) { l.removeAttribute('media'); });   // font stylesheet: load it normally
      page.querySelectorAll('*').forEach(function(el) {
        el.getAttributeNames().forEach(function(a) { if (/^on/i.test(a)) el.removeAttribute(a); });
      });
      root.setAttribute('data-theme', dark ? 'dark' : 'light');
      root.classList.add('embed');
      root.style.background = dark ? '#1C1B17' : '#E6E2D8';
      page.querySelectorAll('nav.tabs').forEach(function(n) { n.remove(); });
      var look = page.createElement('style');
      look.textContent = ':root { --card: ' + getComputedStyle(document.documentElement).getPropertyValue('--group-bg').trim() + ' !important; } ' + INFO_LOOK;
      page.head.appendChild(look);
      frame.srcdoc = '<!DOCTYPE html>' + root.outerHTML;
      frame.onload = function() {
        frame.classList.add('loaded');
        var doc = null;
        try { doc = frame.contentDocument; } catch (e) {}
        if (!doc) return;
        doc.addEventListener('click', function(ev) {
          var link = ev.target.closest && ev.target.closest('a[href^="/privacy"], a[href^="/security"], a[href^="/faq"]');
          if (!link) return;
          ev.preventDefault();
          var href = link.getAttribute('href');
          var slug = href.split('#')[0].replace(/^[/]/, '').replace(/\.html$/, '').replace(/\/$/, '');
          if (['privacy', 'security', 'faq'].indexOf(slug) >= 0) show(slug, href.split('#')[1] || '');
        });
        watchSearch(doc);
        if (hash) { var el = doc.getElementById(hash); if (el) el.scrollIntoView(); }
      };
    } catch (err) {
      close();
      showToast("Couldn't open that page. Check your connection and try again.");
    }
  }
  document.addEventListener('click', function(e) {
    var a = e.target.closest('a[data-info]');
    if (!a) return;
    e.preventDefault();
    lastFocus = a;
    var href = a.getAttribute('href');
    show(href.split('#')[0].replace(/^[/]/, '').replace(/[.]html$/, ''), href.split('#')[1] || '');
    // Only move focus for keyboard users; on touch it drew a focus box around Back
    if (e.detail === 0) $('#info-close').focus();
  });
  // Links between the three pages come from inside the page
  window.addEventListener('message', function(e) {
    if (e.source !== frame.contentWindow || !e.data || !e.data.alenjoInfo) return;
    if (['privacy', 'security', 'faq'].indexOf(e.data.alenjoInfo) < 0) return;
    show(e.data.alenjoInfo, e.data.hash || '');
  });
  var close = function() {
    clearInterval(searchTimer);
    panel.classList.remove('open');
    setTimeout(function() { panel.hidden = true; frame.removeAttribute('srcdoc'); frame.src = 'about:blank'; }, 250);
    if (lastFocus) lastFocus.focus({ preventScroll: true });
  };
  $('#info-close').addEventListener('click', close);
  panel.addEventListener('click', function(e) { if (e.target === panel) close(); });
  document.addEventListener('keydown', function(e) { if (e.key === 'Escape' && !panel.hidden) close(); });
})();

var MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function friendlyDay(dateStr) {
  var p = dateStr.split('-'), d = new Date(+p[0], +p[1] - 1, +p[2]);
  var today = new Date(); today.setHours(0, 0, 0, 0);
  var diff = Math.round((today - d) / 86400000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  return d.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
}

// Account filter hugs whatever is selected (capped by CSS max-width, long names still get "…")
var _measureCtx = null;
function sizeAcctFilter() {
  var sel = $('#tx-card-filter'), box = sel && sel.closest('.act-acct');
  if (!box || !sel.options.length) return;
  var text = sel.options[sel.selectedIndex] ? sel.options[sel.selectedIndex].textContent : '';
  _measureCtx = _measureCtx || document.createElement('canvas').getContext('2d');
  var cs = getComputedStyle(sel);
  _measureCtx.font = cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
  var pad = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight) + parseFloat(cs.borderLeftWidth) + parseFloat(cs.borderRightWidth);
  box.style.width = Math.ceil(_measureCtx.measureText(text).width + pad + 2) + 'px';
}
if (document.fonts && document.fonts.ready) document.fonts.ready.then(function() { sizeAcctFilter(); });
function syncPickerLabels() {
  sizeAcctFilter();
  document.querySelectorAll('.picker-wrap').forEach(function(w) {
    var sel = w.querySelector('select'), hit = w.querySelector('.picker-hit');
    if (sel && hit) hit.setAttribute('aria-label', (sel.getAttribute('aria-label') || 'Choose') + ': ' + (sel.options[sel.selectedIndex] ? sel.options[sel.selectedIndex].textContent : ''));
  });
}
function updateMonthButtons() {
  syncPickerLabels();
  var sel = $('#tx-month-filter');
  if (!sel) return;
  $('#act-month-prev').disabled = sel.selectedIndex >= sel.options.length - 1;
  $('#act-month-next').disabled = sel.selectedIndex <= 0;
}
(function wireActivityControls() {
  var searchBtn = $('#btn-act-search'), searchRow = $('#act-search'), searchIn = $('#tx-search');
  var closeSearch = function() {
    searchRow.hidden = true; searchBtn.setAttribute('aria-expanded', 'false');
    if (searchIn.value) { searchIn.value = ''; renderTransactionMonth(); }
  };
  if (searchBtn) searchBtn.addEventListener('click', function() {
    if (!searchRow.hidden) { closeSearch(); return; }
    searchRow.hidden = false; searchBtn.setAttribute('aria-expanded', 'true'); searchIn.focus();
  });
  var cancel = $('#act-search-cancel');
  if (cancel) cancel.addEventListener('click', function(e) { e.preventDefault(); closeSearch(); });
  var step = function(dir) {
    var sel = $('#tx-month-filter');
    var i = sel.selectedIndex + dir;
    if (i < 0 || i >= sel.options.length) return;
    sel.selectedIndex = i;
    activeCategoryFilter = null;
    renderTransactionMonth();
  };
  var prev = $('#act-month-prev'), next = $('#act-month-next');
  if (prev) prev.addEventListener('click', function() { step(1); });
  if (next) next.addEventListener('click', function() { step(-1); });
  var list = $('#tx-breakdown');
  if (list) list.addEventListener('keydown', function(e) {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.classList.contains('tx-row')) { e.preventDefault(); e.target.click(); }
  });
})();

// Excel export: a formatted workbook (table with category and status chips,
// a Summary tab with live monthly totals, and charts). The builder loads only
// when you tap Export. Covers every month; follows the account filter.
var xlsxLoading = null;
function loadXlsxBuilder() {
  if (window.AlenjoXlsx) return Promise.resolve();
  if (!xlsxLoading) xlsxLoading = new Promise(function(res, rej) {
    var sc = document.createElement('script');
    sc.src = '/xlsx-export.js?v=' + (typeof _v !== 'undefined' ? _v : '');
    sc.onload = res; sc.onerror = function() { xlsxLoading = null; rej(new Error('load')); };
    document.head.appendChild(sc);
  });
  return xlsxLoading;
}
// Rows for the workbook: one month or everything, following the account filter, skipping ignored
function exportRows(month) {
  var cardId = $('#tx-card-filter').value, acct = buildAccountMap(), rows = [];
  txData.forEach(function(tx) {
    if (cardId !== 'all' && tx.plaid_account_id !== cardId) return;
    var eff = getEffectiveTx(tx);
    // Only what counts, same as Activity's totals: nothing ignored or reimbursed
    if (eff.excluded) return;
    if (month && eff.date.slice(0, 7) !== month) return;
    var status = tx.pending ? 'Pending'
      : eff.isFixed && !eff.isSplit && !eff.isAdjusted ? 'Adjusted'
      : eff.isSplit || eff.isAdjusted ? (eff.splitWays ? 'Split ' + eff.splitWays + ' ways' : 'Split')
      : !tx.plaid_account_id ? 'Manual' : '';
    // Broken up by category: one row per part, so each category's total is right
    effSlices(eff).forEach(function(sl) {
      rows.push({
        date: eff.date, name: eff.nickname || tx.merchant_name || tx.name || 'Unknown',
        category: normalizeCategory(sl.category),
        account: tx.plaid_account_id ? acct[tx.plaid_account_id] || 'Account' : 'Cash',
        amount: -sl.amount, full: tx.amount < 0 ? txTotal(tx) : -txTotal(tx), status: status || (eff.parts ? 'Broken up' : ''), note: eff.note || ''
      });
    });
  });
  return rows;
}
function monthLabel(m) { return MONTH_LONG[parseInt(m.slice(5, 7), 10) - 1] + ' ' + m.slice(0, 4); }

(function wireExport() {
  var sheet = $('#export-sheet');
  function close() { sheet.classList.remove('visible'); sheet.setAttribute('aria-hidden', 'true'); }
  $('#btn-export-xlsx').addEventListener('click', function() {
    var month = $('#tx-month-filter').value;
    var nMonth = exportRows(month).length, nAll = exportRows(null).length;
    $('#export-month-label').textContent = monthLabel(month) + ' only';
    $('#export-month-sub').textContent = nMonth + ' transaction' + (nMonth === 1 ? '' : 's');
    $('#export-all-sub').textContent = nAll + ' transactions, every month, with a month-by-month summary';
    $('#export-month').disabled = !nMonth; $('#export-all').disabled = !nAll;
    sheet.classList.add('visible'); sheet.setAttribute('aria-hidden', 'false');
    loadXlsxBuilder().catch(function() {});   // ready by the time you pick
  });
  $('#export-cancel').addEventListener('click', close);
  $('#export-month').addEventListener('click', function() { doExport($('#tx-month-filter').value, this); });
  $('#export-all').addEventListener('click', function() { doExport(null, this); });

  async function doExport(month, btn) {
    var rows = exportRows(month);
    if (!rows.length) return;
    var cardId = $('#tx-card-filter').value, acct = buildAccountMap();
    // Same colors as the app
    var totals = {};
    rows.forEach(function(r) { if (r.amount < 0 && !isTransferCategory(r.category)) totals[r.category] = (totals[r.category] || 0) - r.amount; });
    var colors = {};
    Object.keys(totals).forEach(function(c) { colors[c] = categoryColor(c); });
    var bud = {};
    Object.keys(budgets).forEach(function(m) {
      var out = (budgets[m] && budgets[m].out) || {};
      bud[m] = {};
      Object.keys(out).forEach(function(c) { bud[m][c] = +out[c].amount; });
    });
    var label = btn.querySelector('b').textContent;
    btn.disabled = true;
    try {
      if (!window.AlenjoXlsx) { btn.querySelector('b').textContent = 'Preparing…'; await loadXlsxBuilder(); }
      var today = new Date();
      var scope = (month ? monthLabel(month) : 'Spending summary') + (cardId === 'all' ? '' : ' · ' + (acct[cardId] || 'Account'));
      var blob = window.AlenjoXlsx.build({
        rows: rows, categories: allCategories(), colors: colors, budgets: bud, title: scope,
        exported: today.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
      });
      // "November 21 2026 Alenjo Transaction Data.xlsx"
      var name = MONTH_LONG[today.getMonth()] + ' ' + today.getDate() + ' ' + today.getFullYear() + ' Alenjo Transaction Data.xlsx';
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url; a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function() { URL.revokeObjectURL(url); }, 10000);
      close();
    } catch (e) {
      console.error('Export failed:', e);
      showToast('Couldn’t make the Excel file. Try again.');
    } finally {
      btn.disabled = false; btn.querySelector('b').textContent = label;
    }
  }
})();

// ============================================
// ADD MANUAL TRANSACTION
// ============================================
var addTxSheet = $('#add-tx-sheet');

// Money out (a purchase) or money in (a deposit, paycheck, refund)
var addTxDir = 'out';
function setAddTxDir(dir) {
  addTxDir = dir;
  document.querySelectorAll('.add-tx-dir button').forEach(function(b) { b.setAttribute('aria-pressed', String(b.dataset.dir === dir)); });
  $('#add-tx-sign').textContent = dir === 'in' ? '+$' : '−$';
  $('#add-tx-amt').classList.toggle('is-in', dir === 'in');
  var was = $('#add-tx-category').value || 'OTHER';
  if (dir === 'in' && was === 'OTHER') was = 'INCOME';
  if (dir === 'out' && was === 'INCOME') was = 'OTHER';
  fillAddTxCategories(was);
  showAddTxLines();
}
// Your categories under the names you gave them, the ones you pick most first. Plaid's own are saved by
// code, like the ones your bank sends; ones you made are saved by name.
function fillAddTxCategories(value) {
  var opts = [], seen = {};
  Object.keys(CATEGORY_NAMES).forEach(function(code) {
    var name = normalizeCategory(code), must = code === value || code === 'OTHER' || code === 'INCOME';
    if (seen[name] || (name === 'Uncategorized' && !must)) return;
    seen[name] = true;
    opts.push({ value: code, name: name });
  });
  allCategories().forEach(function(c) { if (!seen[c]) { seen[c] = true; opts.push({ value: c, name: c }); } });
  var order = topCategories({ amount: addTxDir === 'in' ? -1 : 1 }, '', Infinity);
  var rank = function(o) { var i = order.indexOf(o.name); return i < 0 ? order.length : i; };
  opts.sort(function(a, b) { return rank(a) - rank(b); });
  var sel = $('#add-tx-category');
  sel.innerHTML = opts.map(function(o) { return '<option value="' + esc(o.value) + '">' + esc(o.name) + '</option>'; }).join('');
  // Two of Plaid's categories can share one name after a rename: pick that name
  var pick = opts.find(function(o) { return o.value === value; }) || opts.find(function(o) { return o.name === normalizeCategory(value); });
  if (pick) sel.value = pick.value;
}
// The values shown on the lines; the real controls sit invisibly on top of them
function showAddTxLines() {
  var cat = $('#add-tx-category'), acct = $('#add-tx-account'), date = $('#add-tx-date').value;
  var text = function(sel) { return sel.options[sel.selectedIndex] ? sel.options[sel.selectedIndex].textContent : ''; };
  $('#add-tx-cat-text').textContent = text(cat);
  $('#add-tx-cat-dot').style.background = categoryColor(text(cat));
  $('#add-tx-acct-text').textContent = text(acct);
  $('#add-tx-date-text').textContent = !date ? 'Choose' : date === ymdLocal(new Date()) ? 'Today' : txDayText(date);
  syncPickerLabels();
}
// Digits and one decimal point. A comma counts as the decimal point only where it can be one ("12,50").
function cleanMoneyText(v) {
  v = v.replace(/[^\d.,]/g, '');
  if (v.indexOf('.') < 0 && /^\d*,\d{0,2}$/.test(v)) v = v.replace(',', '.');
  v = v.replace(/,/g, '');
  var dot = v.indexOf('.');
  if (dot < 0) return v.slice(0, 7);
  return v.slice(0, dot).slice(0, 7) + '.' + v.slice(dot + 1).replace(/\./g, '').slice(0, 2);
}
function showAddTxAmount() {
  var el = $('#add-tx-amount'), v = cleanMoneyText(el.value);
  if (v !== el.value) el.value = v;
  $('#add-tx-amt-size').textContent = v || '0.00';   // keeps the box as wide as the number, so it stays centered
}
(function wireAddTx() {
  document.querySelectorAll('.add-tx-dir button').forEach(function(b) {
    b.addEventListener('click', function() { setAddTxDir(b.dataset.dir); });
  });
  $('#add-tx-amount').addEventListener('input', showAddTxAmount);
  ['#add-tx-category', '#add-tx-date', '#add-tx-account'].forEach(function(s) { $(s).addEventListener('change', showAddTxLines); });
  ['#add-tx-amount', '#add-tx-name'].forEach(function(s) {
    $(s).addEventListener('keydown', function(e) { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } });
  });
  // Tapping anywhere on the date line opens the date picker (iOS does this by itself)
  $('#add-tx-date').addEventListener('click', function() { try { this.showPicker(); } catch (x) {} });
})();

$('#btn-add-tx').addEventListener('click', function() {
  // Reset form
  $('#add-tx-name').value = '';
  $('#add-tx-amount').value = '';
  showAddTxAmount();
  $('#add-tx-date').value = ymdLocal(new Date());
  // Only dates Activity shows: from the start of your history through today
  $('#add-tx-date').max = ymdLocal(new Date());
  if (txWindowFrom) $('#add-tx-date').min = txWindowFrom;

  // Populate account dropdown with Cash first, then linked accounts
  var acctSelect = $('#add-tx-account');
  acctSelect.innerHTML = '<option value="cash" data-account-id="" data-plaid-item-id="">Cash</option>';
  if (cachedAccounts) {
    var usedAcct = {};
    txData.forEach(function(t) { if (t.plaid_account_id) usedAcct[t.plaid_account_id] = true; });
    cachedAccounts.forEach(function(a) {
      if (a.plaid_account_id && usedAcct[a.plaid_account_id] && !a.closed_at) {
        var opt = document.createElement('option');
        opt.value = a.plaid_account_id;
        opt.textContent = a.nickname || a.name || 'Account';
        opt.dataset.accountId = a.id;
        opt.dataset.plaidItemId = a.plaid_item_id || '';
        acctSelect.appendChild(opt);
      }
    });
  }

  $('#add-tx-category').value = 'OTHER';
  setAddTxDir('out');

  addTxSheet.classList.add('visible');
  addTxSheet.querySelector('.action-sheet').scrollTop = 0;
  // With a mouse and keyboard you can type right away; a phone waits for your tap
  if (window.matchMedia('(hover: hover)').matches) setTimeout(function() { $('#add-tx-amount').focus(); }, 100);
});

// Cancel
$('#add-tx-cancel').addEventListener('click', function() {
  addTxSheet.classList.remove('visible');
});
addTxSheet.addEventListener('click', function(e) {
  if (e.target === addTxSheet) addTxSheet.classList.remove('visible');
});

// Save
$('#add-tx-save').addEventListener('click', async function() {
  var name = $('#add-tx-name').value.trim();
  var amountVal = parseFloat($('#add-tx-amount').value);
  var date = $('#add-tx-date').value;
  var acctSelect = $('#add-tx-account');
  var category = $('#add-tx-category').value;

  if (!amountVal || amountVal <= 0) { showToast('Enter an amount'); $('#add-tx-amount').focus(); return; }
  if (!name) { showToast('Enter a name'); $('#add-tx-name').focus(); return; }
  if (!date) { showToast('Pick a date'); return; }
  if (date > ymdLocal(new Date())) { showToast("Pick a date that isn't in the future"); return; }
  if (txWindowFrom && date < txWindowFrom) { showToast('Pick a date in the months Activity shows'); return; }

  // Plaid convention: positive = money out, negative = money in
  var amount = addTxDir === 'in' ? -amountVal : amountVal;

  var selectedOpt = acctSelect.options[acctSelect.selectedIndex];
  var isCash = acctSelect.value === 'cash';
  var plaidAccountId = isCash ? null : (acctSelect.value || null);
  var accountId = isCash ? null : (selectedOpt ? selectedOpt.dataset.accountId || null : null);
  var plaidItemId = isCash ? null : (selectedOpt ? selectedOpt.dataset.plaidItemId || null : null);

  var txId = 'manual_' + crypto.randomUUID();

  var row = {
    id: txId,
    user_id: currentUser.id,
    account_id: accountId,
    plaid_item_id: plaidItemId,
    plaid_account_id: plaidAccountId,
    amount: amount,
    date: date,
    name: name,
    merchant_name: name,
    category: category,
    pending: false,
    type: 'place',
    enriched_category_primary: category
  };

  // Update local state and render immediately
  txData.push(row);
  renderTransactionMonth();
  addTxSheet.classList.remove('visible');
  showToast('Transaction added');

  // Save to DB in background
  sb.from('synced_transactions').insert(row).then(function(result) {
    if (result.error) {
      console.error('Insert manual tx error:', result.error);
      txData = txData.filter(function(t) { return t.id !== txId; });
      renderTransactionMonth();
      showToast("Couldn't save that transaction. Try again.");
    }
  });
});


// Plaid's category codes in plain words (also maps older saved overrides
// like "FOOD AND DRINK"). Your own custom category names pass through.
var CATEGORY_NAMES = {
  INCOME: 'Income', TRANSFER_IN: 'Transfers in', TRANSFER_OUT: 'Transfers out',
  LOAN_PAYMENTS: 'Loan & card payments', BANK_FEES: 'Bank fees', ENTERTAINMENT: 'Entertainment',
  FOOD_AND_DRINK: 'Food & drink', GENERAL_MERCHANDISE: 'Shopping', HOME_IMPROVEMENT: 'Home',
  MEDICAL: 'Medical', PERSONAL_CARE: 'Personal care', GENERAL_SERVICES: 'Services',
  GOVERNMENT_AND_NON_PROFIT: 'Government & charity', TRANSPORTATION: 'Transportation',
  TRAVEL: 'Travel', RENT_AND_UTILITIES: 'Rent & utilities', OTHER: 'Other'
};
// Your category edits: catMap[original] = new name, or null when you deleted it
var catMap = {};
function normalizeCategory(cat) {
  var name = baseCategory(cat);
  for (var i = 0; i < 4 && Object.prototype.hasOwnProperty.call(catMap, name); i++) {
    if (catMap[name] === null) return 'Uncategorized';
    if (catMap[name] === name) break;
    name = catMap[name];
  }
  return name;
}
function baseCategory(cat) {
  if (!cat) return 'Other';
  var key = String(cat).trim().toUpperCase().replace(/\s*&\s*/g, '_AND_').replace(/[\s-]+/g, '_');
  if (CATEGORY_NAMES[key]) return CATEGORY_NAMES[key];
  if (cat === cat.toUpperCase()) return cat.charAt(0) + cat.slice(1).toLowerCase().replace(/_/g, ' ');
  return cat;
}
// Money moved between your own accounts or to pay a card isn't spending
// Split a purchase, then ask for the rest on Venmo: opens Venmo (the app on a phone) with a request
// for the amount and the store as the note; you pick who in Venmo. Even split: each person's
// share. Custom split: what you didn't keep.
function venmoAsk(tx) {
  var action = txActions[tx.id] || {}, eff = getEffectiveTx(tx), total = txTotal(tx), ask = 0, each = false;
  if (tx.amount < 0 || eff.excluded || eff.isAdjusted) return null;
  if (action.split_portion > 0) {
    ask = Math.round((total - +action.split_portion) * 100) / 100;
  } else if (action.split_ways > 1) {
    ask = Math.round((total - evenShare(total, action.split_ways)) / (action.split_ways - 1) * 100) / 100;
    each = action.split_ways > 2;
  } else if (eff.partSplit) {
    ask = Math.round(eff.reimbursement * 100) / 100;
  }
  return venmoLink(tx, ask, each);
}
var VENMO_APP = /iPhone|iPad|iPod|Android/.test(navigator.userAgent);
function venmoLink(tx, ask, each) {
  var action = txActions[tx.id] || {};
  if (!(ask >= 0.01)) return null;
  var note = String(action.nickname || tx.merchant_name || tx.name || 'Split').slice(0, 80);
  var q = 'txn=charge&amount=' + ask.toFixed(2) + '&note=' + encodeURIComponent(note), web = 'https://venmo.com/?' + q;
  // On a phone, straight to the app: from a Home Screen app, venmo.com opens as a web page first
  return { url: VENMO_APP ? 'venmo://paycharge?recipients=&' + q : web, web: web, amount: ask, each: !!each, text: 'Request ' + formatMoney(ask) + (each ? ' each' : '') + ' on Venmo' };
}
function isTransferCategory(name) {
  return name === 'Transfers in' || name === 'Transfers out' || name === 'Loan & card payments';
}

// ============================================
// TRANSACTION ACTION SHEET
// ============================================
var actionSheet = $('#tx-action-sheet');
var actionTxId = null;
var actionTx = null;

// Open action sheet on tx row tap
document.addEventListener('click', function(e) {
  var row = e.target.closest('.tx-row[data-txid]');
  if (!row) return;
  var txId = row.dataset.txid;
  var tx = txData.find(function(t) { return t.id === txId; });
  if (!tx) return;
  openActionSheet(tx);
});

// Swipe a transaction row: left = Ignore, right = Reimbursed (again to undo), like Mail.
// The action shows behind the row as you drag; past the line it locks in and the icon pops.
(function swipeRows() {
  var ICON_IGNORE = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="8"/><path d="M6.5 6.5l11 11"/></svg>';
  var ICON_REIMB = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14l-5-5 5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/></svg>';
  var s = null, swallowClick = false;
  function labelFor(type, txId) {
    var on = txActions[txId] && txActions[txId].action_type === type;
    return type === 'ignored' ? (on ? 'Count again' : 'Ignore') : (on ? 'Not reimbursed' : 'Reimbursed');
  }
  function begin() {
    var row = s.row, parent = row.parentElement;
    if (getComputedStyle(parent).position === 'static') parent.style.position = 'relative';
    var back = document.createElement('div');
    back.className = 'swipe-back';
    back.style.top = row.offsetTop + 'px';
    back.style.height = row.offsetHeight + 'px';
    back.innerHTML = '<span class="swipe-act swipe-reimb">' + ICON_REIMB + '<span>' + labelFor('reimbursed', s.id) + '</span></span>' +
      '<span class="swipe-act swipe-ignore"><span>' + labelFor('ignored', s.id) + '</span>' + ICON_IGNORE + '</span>';
    parent.insertBefore(back, row);
    row.classList.add('is-swiping');
    s.back = back; s.width = row.offsetWidth; s.on = true;
  }
  function paint(dx) {
    var row = s.row, back = s.back, w = s.width, line = Math.min(120, w * 0.3);
    // Past the line it gets harder to drag, like iOS
    var shown = Math.abs(dx) > line ? Math.sign(dx) * (line + (Math.abs(dx) - line) * 0.45) : dx;
    row.style.transform = 'translateX(' + shown + 'px)';
    var side = dx > 0 ? 'reimb' : 'ignore';
    back.dataset.side = dx === 0 ? '' : side;
    var armed = Math.abs(dx) >= line;
    back.classList.toggle('is-armed', armed);
    var act = back.querySelector(dx > 0 ? '.swipe-reimb' : '.swipe-ignore');
    if (act) act.style.opacity = Math.min(1, Math.abs(dx) / (line * 0.6)).toFixed(2);
    s.armed = armed; s.side = side;
  }
  function finish(commit) {
    var row = s.row, back = s.back, cur = s;
    s = null;
    row.style.transition = 'transform 0.28s cubic-bezier(0.2, 0.9, 0.3, 1)';
    row.style.transform = 'translateX(0)';
    setTimeout(function() {
      row.classList.remove('is-swiping'); row.style.transition = ''; row.style.transform = '';
      if (back.parentNode) back.parentNode.removeChild(back);
      if (commit) {
        var type = cur.side === 'reimb' ? 'reimbursed' : 'ignored';
        var on = txActions[cur.id] && txActions[cur.id].action_type === type;
        var before = (txActions[cur.id] && txActions[cur.id].action_type) || null;
        saveMultiAction(cur.id, { action_type: on ? null : type }, { quiet: true });
        showToast(on ? 'Counted again' : type === 'ignored' ? 'Ignored, out of totals' : 'Reimbursed, out of totals', {
          label: 'Undo', run: function() { saveMultiAction(cur.id, { action_type: before }, { quiet: true }); }
        });
      }
    }, 280);
  }
  document.addEventListener('touchstart', function(e) {
    if (s || e.touches.length !== 1) return;
    var row = e.target.closest('.act-row[data-txid]');
    if (!row || row.classList.contains('is-swiping')) return;
    var t = e.touches[0];
    s = { row: row, id: row.dataset.txid, x: t.clientX, y: t.clientY, on: false, dead: false };
  }, { passive: true });
  document.addEventListener('touchmove', function(e) {
    if (!s || s.dead) return;
    var t = e.touches[0], dx = t.clientX - s.x, dy = t.clientY - s.y;
    if (!s.on) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { s.dead = true; return; }   // scrolling
      if (Math.abs(dx) < 12 || Math.abs(dx) < Math.abs(dy) * 1.4) return;
      begin();
    }
    e.preventDefault();
    paint(dx);
  }, { passive: false });
  function end() {
    if (!s) return;
    if (!s.on) { s = null; return; }
    swallowClick = true; setTimeout(function() { swallowClick = false; }, 400);
    finish(!!s.armed);
  }
  document.addEventListener('touchend', end, { passive: true });
  document.addEventListener('touchcancel', function() { if (s && s.on) finish(false); else s = null; }, { passive: true });
  // The tap that ends a swipe shouldn't also open the transaction
  document.addEventListener('click', function(e) {
    if (swallowClick && e.target.closest('.act-row')) { e.stopPropagation(); e.preventDefault(); swallowClick = false; }
  }, true);
})();

// The transaction popup, in three groups: what it is (name and logo, date, category, note), the
// money (amount, split, breakdown), and whether it counts (ignore, reimbursed). Date, note, amount
// and the switches are changed right on it; the rest open one of three pages.
// Tapping a choice saves it right away, with Undo. What you type saves when you're done typing.
var txPage = null;   // null: the list. Otherwise 'cat', 'split', 'parts' or 'name'
var TX_TITLES = { cat: 'Category', split: 'Split', parts: 'Breakdown', name: 'Name and logo' };
var TX_GO = '<svg class="txs-go" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';
var TX_CHECK = '<svg class="txs-check" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>';

function openActionSheet(tx) {
  actionTxId = tx.id;
  actionTx = tx;
  txPage = null; dateDraft = null; amtDirty = false; noteDirty = false; txClosing = false;
  dropTxUndo();
  renderTxSheet();
  actionSheet.querySelector('.action-sheet').scrollTop = 0;
  actionSheet.classList.add('visible');
}
function txAct() { return txActions[actionTxId] || {}; }
function txBankName(tx) { return tx.enriched_merchant_name || tx.merchant_name || tx.name || 'Unknown'; }
function txBankCategory(tx) { return normalizeCategory(tx.enriched_category_primary || tx.category); }
function txDayText(d) {
  var p = d.split('-'), day = new Date(+p[0], +p[1] - 1, +p[2]);
  return day.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: day.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined });
}
// Your share of the full amount, whether or not the transaction counts right now
function txShare(tx) {
  var a = txActions[tx.id] || {}, total = txTotal(tx);
  if (a.amount_override != null && a.amount_override !== '') return parseFloat(a.amount_override);
  if (a.split_portion > 0) return parseFloat(a.split_portion);
  if (a.split_ways > 1) return evenShare(total, a.split_ways);
  if (hasPartSplits(a)) return Math.round((total - getEffectiveTx(tx).reimbursement) * 100) / 100;
  return total;
}
function evenShare(total, ways) { return Math.ceil(total * 100 / ways) / 100; }

// Fill the popup (on open and after every change)
function renderTxSheet() {
  var tx = actionTx;
  if (!tx) return;
  var a = txAct(), eff = getEffectiveTx(tx), income = tx.amount < 0, total = txTotal(tx), share = txShare(tx), fixed = eff.isFixed;
  var name = eff.nickname || txBankName(tx), logo = pic(txLogoUrl(tx, eff)), part = share < total - 0.004;
  $('#txs-avatar').setAttribute('data-i', name.charAt(0).toUpperCase());
  $('#txs-avatar').innerHTML = logo ? '<img src="' + esc(logo) + '" alt="" data-hide-broken>' : '';
  $('#txs-name').textContent = name;
  $('#txs-amt').className = 'txs-amt' + (tx.pending ? ' is-pending' : income ? ' is-in' : '');
  $('#txs-amt-sign').textContent = income ? '+$' : '−$';
  var amtIn = $('#txs-amt-input');
  // What counts, until you tap it: then it's the full amount you're typing
  if (document.activeElement !== amtIn && !amtDirty) amtIn.value = formatMoney(eff.excluded ? total : share).replace('$', '');
  sizeTxAmount();
  var bank = 'Your bank sent ' + formatMoney(Math.abs(tx.amount));
  var ch = tx.enriched_payment_channel, acct = tx.plaid_account_id ? buildAccountMap()[tx.plaid_account_id] : 'Added by you';
  $('#txs-line').textContent = [
    tx.pending ? 'Pending' : '',
    eff.excluded ? 'Not counted' : part ? 'Your part of ' + formatMoney(total) : fixed && tx.plaid_account_id ? bank : '',
    ch === 'in store' ? 'In store' : ch === 'online' ? 'Online' : '',
    acct
  ].filter(Boolean).join(' · ');

  var line = function(go, label, val, sub, dot) {
    return '<button type="button" class="txs-row" data-go="' + go + '"><span class="txs-label">' + label + (sub ? '<small>' + esc(sub) + '</small>' : '') + '</span><span class="txs-val">' +
      (dot ? '<i class="txs-dot" style="background:' + dot + '"></i>' : '') + '<span>' + esc(val) + '</span></span>' + TX_GO + '</button>';
  };
  var cat = normalizeCategory(eff.category), cp = categoryParts(a);
  var used = cp.reduce(function(s, p) { return s + p.amount; }, 0), names = (used < total - 0.004 || !cp.length ? [cat] : []).concat(cp.map(function(p) { return normalizeCategory(p.category); }));
  $('#txs-line-name').innerHTML = line('name', 'Name and logo', name);
  $('#txs-line-cat').innerHTML = line(cp.length ? 'parts' : 'cat', 'Category', names[0] + (names.length > 1 ? ' +' + (names.length - 1) : ''), '', names.length > 1 ? '' : categoryColor(names[0]));
  renderTxDate();
  var note = $('#txs-note');
  if (document.activeElement !== note && !noteDirty) note.value = a.note || '';
  sizeTxNote();
  $('#txs-amount-sub').textContent = !tx.plaid_account_id ? 'What you entered' : fixed ? bank : 'What your bank sent';
  $('#txs-amount-val').textContent = formatMoney(total);
  $('#txs-amount-reset').hidden = !fixed;
  $('#txs-amount-go').style.display = fixed ? 'none' : '';
  var owed = Math.round((total - share) * 100) / 100, back = a.amount_override != null && a.amount_override !== '';
  $('#txs-lines-2').innerHTML =
    line('split', 'Split', !part ? (income ? 'All of it' : 'Just you') : formatMoney(share) + (income ? ' counts' : ' is yours'),
      eff.partSplit ? 'Set in Breakdown' : !part ? (income ? 'Count only part of it' : 'Share it, or say what came back') : income ? 'Out of ' + formatMoney(total) : back ? formatMoney(owed) + ' given back' : 'You’re owed ' + formatMoney(owed)) +
    line('parts', 'Breakdown', names.length > 1 ? names.length + ' categories' : 'Just one', 'Different categories in one ' + (income ? 'deposit' : 'purchase'));
  $('#txs-counts').hidden = !!eff.beforeTracking;
  $('#txs-early').hidden = !eff.beforeTracking;
  $('#txs-ignore').checked = a.action_type === 'ignored';
  $('#txs-reimb').checked = a.action_type === 'reimbursed';
  $('#txs-ignore-sub').textContent = txIsTransfer(tx) ? 'Transfers are already out of every total' : 'Stays in the list, out of every total';
  $('#txs-reimb-sub').textContent = income ? 'This is someone paying you back' : 'Someone paid you back for all of it';
  var changed = ['action_type', 'split_ways', 'split_portion', 'amount_override', 'amount_fixed', 'category_override', 'nickname', 'date_override', 'note', 'logo_override', 'venmo_request'].some(function(k) { return a[k] != null && a[k] !== ''; }) || cp.length > 0;
  $('#txs-undo-all').hidden = !changed;
  $('#btn-delete-tx').hidden = tx.id.indexOf('manual_') !== 0;

  $('#txs-main').hidden = !!txPage;
  $('#txs-page').hidden = !txPage;
  $('#action-sheet-cancel').textContent = txPage ? 'Done' : 'Close';
  if (txPage) refreshTxPage();
}
// Transfers and card payments never count, and neither does anything from before you added the account
function txIsTransfer(tx) { var eff = getEffectiveTx(tx); return !eff.excluded && effSlices(eff).every(function(sl) { return isTransferCategory(baseCategory(sl.category)); }); }

// ---- Saving ----
function sameTxVal(k, a, b) {
  if (k === 'category_parts') return partsKey({ category_parts: a }) === partsKey({ category_parts: b });
  if (k === 'venmo_request') return JSON.stringify(a || null) === JSON.stringify(b || null);
  if (a == null || a === '') a = null;
  if (b == null || b === '') b = null;
  if (a === null || b === null) return a === b;
  if (k === 'split_ways' || k === 'split_portion' || k === 'amount_override' || k === 'amount_fixed') return Math.abs(parseFloat(a) - parseFloat(b)) < 0.005;
  return String(a) === String(b);
}
// Save now and show Undo, which puts back only what this change touched. stay: keep the page open.
function saveTx(updates, msg, stay) {
  var id = actionTxId, saved = txAct(), before = {}, now = {};
  Object.keys(updates).forEach(function(k) {
    if (sameTxVal(k, updates[k], saved[k])) return;
    now[k] = updates[k];
    before[k] = saved[k] != null ? saved[k] : null;
  });
  if (!stay) closeTxPage();
  if (!Object.keys(now).length) { renderTxSheet(); return; }
  saveMultiAction(id, now, { quiet: true });
  offerTxUndo(msg, function() { saveMultiAction(id, before, { quiet: true }); });
}
// Undo sits next to Done while the popup is open, so nothing covers it. Once it closes, at the top.
var txUndo = null, txClosing = false;
function offerTxUndo(msg, run) {
  if (txClosing) { showToast(msg, { label: 'Undo', run: run }); return; }
  txUndo = run;
  $('#txs-undo-last').hidden = false;
  $('#txs-undo-last').setAttribute('aria-label', 'Undo: ' + msg);
  $('#txs-said').textContent = msg;
}
function dropTxUndo() { txUndo = null; $('#txs-undo-last').hidden = true; $('#txs-said').textContent = ''; }

// ---- Changed right on the popup: amount, note and date ----
var amtDirty = false, noteDirty = false;
var dateDraft = null;   // picked in the calendar, saved once it closes (iPhones report every tap in it)
function sizeTxAmount() { var el = $('#txs-amt-input'); $('#txs-amt-size').textContent = el.value || el.placeholder || '0.00'; }
function sizeTxNote() { var el = $('#txs-note'); el.style.height = 'auto'; if (el.scrollHeight) el.style.height = el.scrollHeight + 'px'; }
// Splits set by hand follow a corrected amount: what someone gave back stays the same, and your
// part stays as you set it unless it's now more than the whole
function saveTxAmount(v) {
  var tx = actionTx, a = txAct(), old = txTotal(tx), bank = Math.abs(tx.amount), upd = { amount_fixed: Math.abs(v - bank) < 0.005 ? null : v };
  if (a.amount_override != null && a.amount_override !== '') {
    var mine = Math.round((v - (old - parseFloat(a.amount_override))) * 100) / 100;
    upd.amount_override = parseFloat(a.amount_override) > old - 0.005 ? null : Math.max(0, mine);
  } else if (a.split_portion > 0 && parseFloat(a.split_portion) >= v - 0.004) upd.split_portion = null;
  saveTx(upd, upd.amount_fixed == null ? 'Back to ' + formatMoney(bank) : 'Amount is ' + formatMoney(v), true);
}
function commitInline() {
  if (!actionTx) return;
  if (amtDirty) {
    var v = Math.round(parseFloat($('#txs-amt-input').value) * 100) / 100;
    amtDirty = false;
    if (!isNaN(v)) saveTxAmount(v);
  }
  if (noteDirty) {
    var note = $('#txs-note').value.trim();
    noteDirty = false;
    saveTx({ note: note || null }, note ? 'Note saved' : 'Note removed', true);
  }
  if (dateDraft) saveTxDate(dateDraft);
}
function renderTxDate() {
  var tx = actionTx, base = swipeDate(tx), now = dateDraft || getEffectiveTx(tx).date;
  $('#txs-date-val').textContent = txDayText(now);
  $('#txs-date-input').value = now;
  $('#txs-date-sub').textContent = now !== base ? 'Moved from ' + txDayText(base) : tx.authorized_date && !tx.pending && tx.date !== base ? 'Posted ' + txDayText(tx.date) : '';
}
function saveTxDate(day) {
  dateDraft = null;
  saveTx({ date_override: day === swipeDate(actionTx) ? null : day }, 'Counts on ' + txDayText(day), true);
}

// ---- Pages ----
function openTxPage(page) {
  var sheet = actionSheet.querySelector('.action-sheet');
  commitInline();
  // Pages are at least as tall as the list, so the popup doesn't jump as you go in and out
  if (!txPage) sheet.style.minHeight = sheet.offsetHeight + 'px';
  txPage = page;
  catShowAll = false; catEditMode = false;
  $('#txs-page-title').textContent = TX_TITLES[page];
  $('#logo-picker').hidden = page !== 'name';
  if (page === 'split') openSplit();
  if (page === 'parts') openParts();
  if (page === 'name') {
    $('#txs-body').innerHTML = '<input type="text" class="app-input txs-text" id="txs-name-input" maxlength="80" aria-label="Name" enterkeyhint="done" autocomplete="off" placeholder="' + esc(txBankName(actionTx)) + '" value="' + esc(txAct().nickname || txBankName(actionTx)) + '">' +
      '<p class="txs-hint" id="txs-bank-name"></p>';
    openLogoPicker();
  }
  renderTxSheet();
  sheet.scrollTop = 0;
  $('#txs-back').focus({ preventScroll: true });
}
// Back to the list, without saving anything
function closeTxPage() {
  var from = txPage;
  txPage = null;
  actionSheet.querySelector('.action-sheet').style.minHeight = '';
  if (!from) return;
  $('#txs-main').hidden = false; $('#txs-page').hidden = true;
  // Keyboard users land back on the line they came from (once the list is drawn again)
  setTimeout(function() {
    var row = document.querySelector(from === 'cat' ? '#txs-line-cat .txs-row' : from === 'parts' ? '#txs-lines-2 [data-go="parts"]' : '#txs-main [data-go="' + from + '"]');
    if (row && !txPage && actionTx) row.focus({ preventScroll: true });
  }, 0);
}
// After a save or an Undo while a page is open. Text you're typing is left alone.
function refreshTxPage() {
  $('#txs-page-edit').hidden = txPage !== 'cat';
  if (txPage === 'cat') renderCatPage();
  else if (txPage === 'split') renderPartPage();
  else if (txPage === 'parts') renderParts();
  else if (txPage === 'name') {
    var bank = txBankName(actionTx);
    $('#txs-bank-name').textContent = txAct().nickname ? 'Your bank calls it ' + bank + '. Clear the name to go back to that.' : 'Only this transaction changes.';
    refreshLogoPicker();
  }
}
// Save what was typed on the open page. False if it needs fixing first.
function commitTxPage() {
  if (!txPage || !actionTx) return true;
  if (txPage === 'name') {
    var bank = txBankName(actionTx), v = $('#txs-name-input').value.trim().slice(0, 80);
    if (v === bank) v = '';
    saveTx({ nickname: v || null }, v ? 'Renamed' : 'Back to your bank’s name', true);
  } else if (txPage === 'split') return commitPart();
  else if (txPage === 'parts') return commitParts();
  else if (txPage === 'cat') addTypedCategory(true);
  return true;
}
function leaveTxPage() {
  if (!commitTxPage()) return;
  closeTxPage();
  renderTxSheet();
}
function closeActionSheet(force) {
  txClosing = true;
  if (force !== true && !commitTxPage()) { txClosing = false; return; }
  if (force !== true) commitInline();
  dropTxUndo();
  closeTxPage();
  if (document.activeElement && actionSheet.contains(document.activeElement)) document.activeElement.blur();
  actionSheet.classList.remove('visible');
  actionTxId = null;
  actionTx = null;
}
// One line to choose from: title, a small explanation, a check on the current one
function txChoice(attrs, title, sub, on, dot) {
  return '<button type="button" class="txs-row txs-choice" ' + attrs + ' aria-pressed="' + !!on + '">' + (dot ? '<i class="txs-dot" style="background:' + dot + '"></i>' : '') +
    '<span class="txs-choice-text">' + esc(title) + (sub ? '<small>' + esc(sub) + '</small>' : '') + '</span>' + (on ? TX_CHECK : '') + '</button>';
}

// Your part: one amount, typed or picked as an even share. "Your part" means the rest is still owed
// to you (a split, with a Venmo request); "Given back to you" means it's settled (an adjusted amount). Both offer the Venmo request.
var partBack = false;    // which of the two the amount is
var partWays = 0;        // your part as an even share, kept while you switch between the two
var partPick = 0;        // the share picked last, to mark it when it's 5 ways or more
var partDirty = false;   // something typed that isn't saved yet
function partTotal() { return txTotal(actionTx); }
// What's typed, as shown in the box, or null
function partRaw() {
  var el = $('#txs-part-amt');
  return !partDirty || !el || el.value === '' ? null : Math.round(parseFloat(el.value) * 100) / 100;
}
// Your part right now: typed, or saved
function partShare() {
  var v = partRaw();
  return v == null ? txShare(actionTx) : partBack ? Math.round((partTotal() - v) * 100) / 100 : v;
}
function partError() {
  var v = partRaw();
  return v == null ? '' : isNaN(v) ? 'Enter an amount' : v > partTotal() + 0.004 ? 'Can’t be more than ' + formatMoney(partTotal()) : '';
}
function openSplit() {
  partBack = actionTx.amount > 0 && txAct().amount_override != null; partWays = partPick = 0; partDirty = false; venmoMissed = false; clearTimeout(venmoTimer);
  $('#txs-body').innerHTML = '';
}
// The link, and a switch for whether you've asked. Alenjo can't see what happens in Venmo, so
// opening it counts as asking, and the switch is there to take that back. It remembers the amount
// and day you asked, even if the split changes later.
var venmoMissed = false, venmoTimer = null;   // the app didn't open (not installed): offer the website
function venmoRow(ask) {
  if (!ask) return '';
  var was = txAct().venmo_request;
  return '<div class="txs-group txs-ask"><a class="txs-venmo" data-venmo' + (VENMO_APP ? '' : ' target="_blank" rel="noopener"') + ' href="' + esc(ask.url) + '"><span class="txs-venmo-mark" aria-hidden="true">V</span><span>' + esc(ask.text) + '</span><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17L17 7"/><path d="M8 7h9v9"/></svg></a>' +
    '<label class="txs-row txs-field"><span class="txs-choice-text">Requested<small>' +
      (was ? formatMoney(+was.amount) + (was.each ? ' each' : '') + ' on ' + formatLiabDate(was.on) : 'Turns on when you open Venmo') +
    '</small></span><input type="checkbox" class="set-switch" role="switch" id="txs-asked" data-amount="' + ask.amount + '"' + (ask.each ? ' data-each' : '') + (was ? ' checked' : '') + '></label>' +
    (venmoMissed ? '<a class="txs-row" data-venmo target="_blank" rel="noopener" href="' + esc(ask.web) + '"><span class="txs-choice-text is-link">Venmo didn’t open? Use the website</span></a>' : '') + '</div>';
}
// Lines in the breakdown have their own splits: say what that adds up to, and where to change it
function renderSplitFromParts() {
  var total = partTotal(), share = txShare(actionTx), rest = Math.round((total - share) * 100) / 100;
  $('#txs-body').innerHTML = '<div class="txs-group part-card is-set"><p class="part-amt">' + formatMoney(share) + '</p><p class="part-math">of ' + formatMoney(total) + ' · ' + (actionTx.amount < 0 ? 'the rest is ' : 'you’re owed ') + '<b>' + formatMoney(rest) + '</b></p></div>' +
    '<div class="txs-group part-set"><button type="button" class="txs-row" data-open-parts><span class="txs-label">Set in Breakdown<small>Some lines there have their own split</small></span><span class="txs-val"></span>' + TX_GO + '</button></div>' + venmoRow(venmoAsk(actionTx));
}
function renderPartPage() {
  if (hasPartSplits(txAct()) && getEffectiveTx(actionTx).partSplit) { renderSplitFromParts(); return; }
  // Text you're typing is left alone
  if ($('#txs-part-amt') && (partDirty || document.activeElement === $('#txs-part-amt'))) { renderPart(); return; }
  var a = txAct(), total = partTotal(), share = txShare(actionTx), all = share >= total - 0.004, byPart = hasPartSplits(a) && !all, income = actionTx.amount < 0;
  if (!all && !byPart && share > 0) partBack = !income && a.amount_override != null;
  if (a.split_ways > 1) partWays = +a.split_ways;
  else if (all || byPart) partWays = 0;
  else if (!partWays || Math.abs(evenShare(total, partWays) - share) > 0.004) partWays = [2, 3, 4].filter(function(w) { return Math.abs(evenShare(total, w) - share) < 0.005; })[0] || 0;
  if (!$('#txs-part-amt')) {
    var more = [];
    for (var n = 5; n <= 20; n++) more.push(n);
    if (partWays > 20) more.push(partWays);
    $('#txs-body').innerHTML = (income ? '' : '<div class="txs-seg" role="group" aria-label="What the amount is"><button type="button" data-back="">Your part</button><button type="button" data-back="1">Given back to you</button></div>') +
      '<div class="txs-group part-card"><label class="part-amt"><span>$</span><span class="part-amt-box"><span id="txs-part-size" aria-hidden="true"></span><input type="text" id="txs-part-amt" inputmode="decimal" enterkeyhint="done" autocomplete="off"></span></label><p class="part-math" id="txs-math" aria-live="polite"></p></div>' +
      '<div class="txs-seg part-ways" role="group" aria-label="Even shares">' + [[1, 'All'], [2, 'Half'], [3, 'Third'], [4, 'Quarter']].map(function(o) {
        return '<button type="button" data-ways="' + o[0] + '">' + o[1] + '<small>' + formatMoney(evenShare(total, o[0])) + '</small></button>';
      }).join('') + '<label class="part-more"><span id="txs-more-text"></span><small id="txs-more-amt"></small><select id="txs-more" aria-label="Split between more people"><option value="" disabled>Choose</option>' +
        more.map(function(n) { return '<option value="' + n + '">Split ' + n + ' ways</option>'; }).join('') + '</select></label></div><div id="txs-owed"></div>';
  }
  $('#txs-part-amt').value = (partBack ? total - share : share).toFixed(2);
  renderPart();
}
// Everything around the box: the sum, which share is picked, the Venmo request
function renderPart() {
  var tx = actionTx, a = txAct(), total = partTotal(), err = partError(), share = partShare(), typed = partRaw() != null, el = $('#txs-part-amt'), byPart = !typed && hasPartSplits(a);
  var all = !err && share >= total - 0.004, shown = partBack ? Math.round((total - share) * 100) / 100 : share;
  // The row always sets the number above it, so it marks the share that number is
  var ways = err || byPart ? 0 : [1, 2, 3, 4, typed || partBack ? partPick : partWays].filter(function(w) { return w && Math.abs(evenShare(total, w) - shown) < 0.005; })[0] || 0;
  $('#txs-part-size').textContent = el.value || el.placeholder || '0.00';   // keeps the box as wide as the number, so it stays centered
  el.setAttribute('aria-label', partBack ? 'Given back to you, in dollars' : 'Your part, in dollars');
  document.querySelectorAll('#txs-body [data-back]').forEach(function(x) { x.setAttribute('aria-pressed', String(!!x.dataset.back === partBack)); });
  document.querySelectorAll('#txs-body [data-ways]').forEach(function(x) { x.setAttribute('aria-pressed', String(+x.dataset.ways === ways)); });
  document.querySelector('#txs-body .part-more').classList.toggle('is-on', ways > 4);
  $('#txs-more-text').textContent = ways > 4 ? ways + ' ways' : 'More';
  $('#txs-more-amt').textContent = ways > 4 ? formatMoney(evenShare(total, ways)) : '5 or more';
  $('#txs-more').value = ways > 4 ? String(ways) : '';
  var math = $('#txs-math'), other = partBack ? share : Math.round((total - share) * 100) / 100;
  math.classList.toggle('is-error', !!err);
  if (err) math.textContent = err;
  else if (all) math.textContent = partBack ? 'Nothing given back yet' : 'All of it counts';
  else math.innerHTML = 'of ' + formatMoney(total) + ' · ' + (tx.amount < 0 ? 'the rest is ' : partBack ? 'your part is ' : 'you’re owed ') + '<b>' + formatMoney(other) + '</b>';
  // Either way you can ask for it: the rest of a split, or the amount given back if it hasn't come yet
  var ask = err || all || tx.amount < 0 ? null : partBack ? (getEffectiveTx(tx).excluded ? null : venmoLink(tx, shown, false)) : typed ? venmoLink(tx, other, false) : venmoAsk(tx);
  // Only when it changes: putting the keyboard away redraws, and that would swallow the tap that did it
  var row = venmoRow(ask), owed = $('#txs-owed');
  if (owed._html !== row) { owed._html = row; owed.innerHTML = row; }
}
function savePart(share, ways, more) {
  var a = txAct(), all = share >= partTotal() - 0.004, upd = { split_ways: null, split_portion: null, amount_override: null };
  partDirty = false; partWays = all ? 0 : ways || 0;
  if (!all) {
    // Money in is never owed to you: only an even share of it is a split
    if (partBack || !(share > 0) || (actionTx.amount < 0 && !ways)) upd.amount_override = share;
    else if (ways) upd.split_ways = ways;
    else upd.split_portion = share;
  }
  // Nothing is owed any more, so there's no request to remember
  if (all) upd.venmo_request = null;
  Object.assign(upd, more);
  // One answer for the whole purchase replaces splits on each part of a breakdown
  if (hasPartSplits(a)) upd.category_parts = partsWithoutSplits(a);
  saveTx(upd, all ? 'All of it counts' : upd.split_ways ? 'Split ' + ways + ' ways' : 'Your part is ' + formatMoney(share), true);
}
function commitPart() {
  var err = partError();
  if (err) { showToast(err); return false; }
  if (partRaw() != null) savePart(partShare(), null);
  partDirty = false;
  return true;
}
// Asked for on Venmo, or not. An amount typed but not saved yet is saved with it.
function setAsked(on) {
  var d = $('#txs-asked').dataset;
  var asked = { venmo_request: on ? { on: new Date().toLocaleDateString('en-CA'), amount: +d.amount, each: 'each' in d } : null };
  if ($('#txs-part-amt') && partRaw() != null && !partError()) savePart(partShare(), null, asked);
  else saveTx(asked, on ? 'Marked as requested' : 'Not requested', true);
}
// An even share, of whichever the switch says: puts the keyboard away and saves
function pickWays(n) {
  var v = evenShare(partTotal(), n);
  partDirty = false; partPick = n;
  $('#txs-part-amt').blur();
  if (partBack) savePart(Math.round((partTotal() - v) * 100) / 100, null);
  else savePart(v, n > 1 ? n : null);
}

(function wireTxInline() {
  var amt = $('#txs-amt-input'), note = $('#txs-note'), day = $('#txs-date-input');
  // Tapping the amount empties it for a new one, with the full amount in gray. Nothing typed: it comes back.
  amt.addEventListener('focus', function() {
    amt.placeholder = actionTx ? formatMoney(txTotal(actionTx)).replace('$', '') : '0.00'; amt.value = '';
    sizeTxAmount();
    actionSheet.querySelector('.action-sheet').scrollTop = 0;
  });
  amt.addEventListener('input', function() {
    var v = cleanMoneyText(amt.value);
    if (v !== amt.value) amt.value = v;
    amtDirty = v !== '' && v !== '.';
    sizeTxAmount();
  });
  amt.addEventListener('blur', function() { amt.placeholder = ''; if (amtDirty) commitInline(); else if (actionTx) setTimeout(renderTxSheet, 0); });
  amt.addEventListener('keydown', function(e) { if (e.key === 'Enter') { e.preventDefault(); amt.blur(); } });
  $('#txs-amount-reset').addEventListener('click', function(e) { e.preventDefault(); if (actionTx) saveTxAmount(Math.abs(actionTx.amount)); });
  note.addEventListener('input', function() { noteDirty = true; sizeTxNote(); });
  note.addEventListener('blur', commitInline);
  note.addEventListener('keydown', function(e) { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); note.blur(); } });
  // Clearing the calendar goes back to the day you paid
  day.addEventListener('change', function() { if (!actionTx) return; dateDraft = day.value || swipeDate(actionTx); renderTxDate(); });
  day.addEventListener('blur', commitInline);
  day.addEventListener('click', function() { try { day.showPicker(); } catch (err) {} });
  $('#txs-counts').addEventListener('change', function(e) {
    var type = e.target.id === 'txs-ignore' ? 'ignored' : 'reimbursed', on = e.target.checked;
    saveTx({ action_type: on ? type : null }, !on ? 'Counts again' : type === 'ignored' ? 'Ignored' : 'Marked as reimbursed', true);
  });
})();
(function wireTxSheet() {
  var sheet = actionSheet, body = $('#txs-body');
  sheet.addEventListener('click', function(e) {
    if (e.target === sheet) { closeActionSheet(); return; }
    var go = e.target.closest('#txs-main [data-go]');
    if (go && actionTx) openTxPage(go.dataset.go);
  });
  $('#txs-back').addEventListener('click', function() {
    // Framing a logo is one step further in: back goes to the logos
    if ($('#logo-picker').classList.contains('framing')) { $('#logo-new-cancel').click(); return; }
    leaveTxPage();
  });
  $('#action-sheet-cancel').addEventListener('click', function() { if (txPage) leaveTxPage(); else closeActionSheet(); });
  document.addEventListener('keydown', function(e) {
    if (e.key !== 'Escape' || e.defaultPrevented || !sheet.classList.contains('visible') || $('#confirm-sheet').classList.contains('visible') || e.target.closest('[data-own-esc]')) return;
    if (txPage) $('#txs-back').click(); else closeActionSheet();
  });
  $('#txs-undo-all').addEventListener('click', function() {
    var id = actionTxId, before = Object.assign({}, txAct());
    clearTxAction(id);
    offerTxUndo('Back to your bank’s version', function() { saveMultiAction(id, before, { quiet: true }); });
  });
  $('#txs-undo-last').addEventListener('click', function() { var run = txUndo; dropTxUndo(); if (run) run(); });
  body.addEventListener('click', function(e) {
    var b = e.target.closest('button');
    if (!b || !actionTx) return;
    var d = b.dataset;
    if ('back' in d) {
      if (partBack === !!d.back) return;
      partBack = !!d.back;
      // Something typed stays as typed and changes meaning. A saved part stays the same: only
      // whether the rest is still owed changes.
      var share = txShare(actionTx);
      if (partRaw() != null) renderPart();
      else {
        $('#txs-part-amt').blur();
        if (share > 0 && share < partTotal() - 0.004 && !hasPartSplits(txAct())) savePart(share, partWays);
        else renderPartPage();
      }
    }
    else if ('ways' in d) pickWays(+d.ways);
  });
  body.addEventListener('input', function(e) {
    if (e.target.id !== 'txs-part-amt') return;
    var v = cleanMoneyText(e.target.value);
    if (v !== e.target.value) e.target.value = v;
    partDirty = v !== '';
    renderPart();
  });
  // Tapping the amount empties it for a new one, with the old one in gray. Nothing typed: it comes back.
  body.addEventListener('focusin', function(e) {
    if (e.target.id !== 'txs-part-amt' || partDirty) return;
    e.target.placeholder = e.target.value; e.target.value = '';
  });
  body.addEventListener('focusout', function(e) {
    if (e.target.id !== 'txs-part-amt') return;
    if (!partDirty) e.target.value = e.target.placeholder;
    e.target.placeholder = '';
    if (actionTx) renderPart();
  });
  // iPhones slide the page up for the keyboard. The amount is already above it, so stay put.
  if (window.visualViewport) ['resize', 'scroll'].forEach(function(t) {
    visualViewport.addEventListener(t, function() {
      sheet.style.top = (txPage === 'split' ? document.activeElement === $('#txs-part-amt') : !txPage && document.activeElement === $('#txs-amt-input')) && visualViewport.scale === 1 && visualViewport.offsetTop > 0 ? visualViewport.offsetTop + 'px' : '';
      sheet.style.bottom = sheet.style.top ? -visualViewport.offsetTop + 'px' : '';
    });
  });
  // The request leaves the app, so it's marked (and what you typed saved) right away
  body.addEventListener('click', function(e) {
    var link = e.target.closest('[data-venmo]');
    if (!link) return;
    var toApp = link.protocol === 'venmo:';
    clearTimeout(venmoTimer);
    setTimeout(function() { if (actionTx && txPage === 'split' && $('#txs-asked')) setAsked(true); }, 0);
    if (toApp) venmoTimer = setTimeout(function() { venmoMissed = true; if (actionTx && txPage === 'split') renderTxSheet(); }, 2500);
  });
  // Alenjo went behind something: Venmo opened
  window.addEventListener('blur', function() { clearTimeout(venmoTimer); });
  document.addEventListener('visibilitychange', function() { if (document.hidden) clearTimeout(venmoTimer); });
  body.addEventListener('change', function(e) {
    if (e.target.id === 'txs-more') pickWays(+e.target.value);
    if (e.target.id === 'txs-asked' && actionTx) setAsked(e.target.checked);
  });
  // Return is the same as Done
  body.addEventListener('keydown', function(e) {
    if (e.key === 'Enter' && (e.target.id === 'txs-name-input' || e.target.id === 'txs-part-amt')) { e.preventDefault(); leaveTxPage(); }
  });
})();

// Logo picker, on the Name and logo page: type, pick. Applies to this transaction only.
var openLogoPicker, refreshLogoPicker;
(function wireLogoPicker() {
  var q = $('#logo-q'), out = $('#logo-results');
  var timer = null, seq = 0, lastResults = [];
  function tiles(results) {
    var current = txLogoPick(actionTx);
    var eff = getEffectiveTx(actionTx);
    var letter = ((eff.nickname || actionTx.merchant_name || actionTx.name || '?').replace(/^(to|from)\s+/i, '').trim().charAt(0) || '?').toUpperCase();
    var none = '<button type="button" class="logo-tile' + (current === 'none' ? ' on' : '') + '" data-domain="none">' +
      '<span class="logo-img" data-i="' + esc(letter) + '"></span><span class="logo-name">None</span><span class="logo-domain">Just the letter</span></button>';
    var term = q.value.trim().toLowerCase();
    var mine = customLogos.filter(function(l) { return !term || l.name.toLowerCase().indexOf(term) !== -1 || term.indexOf(l.name.toLowerCase()) !== -1; });
    var mineHtml = mine.map(function(l) {
      return '<div class="logo-tile-wrap"><button type="button" class="logo-tile' + (current === 'custom:' + l.id ? ' on' : '') + '" data-domain="custom:' + esc(l.id) + '">' +
        '<span class="logo-img mine" data-i="' + esc(l.name.charAt(0).toUpperCase()) + '">' + (l.url ? '<img src="' + esc(l.url) + '" alt="" data-hide-broken>' : '') + '</span>' +
        '<span class="logo-name">' + esc(l.name) + '</span><span class="logo-domain">Your logo</span></button>' +
        '<button type="button" class="logo-del" data-del-logo="' + esc(l.id) + '" aria-label="Delete ' + esc(l.name) + '"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>';
    }).join('');
    lastResults = results;
    var upload = '<button type="button" class="logo-tile logo-upload" data-upload>' +
      '<span class="logo-img"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></span>' +
      '<span class="logo-name">Upload</span><span class="logo-domain">Your own image</span></button>';
    var found = results;
    out.innerHTML = none + mineHtml + upload + (found.length ? found.map(function(r) {
      return '<button type="button" class="logo-tile' + (r.domain === current ? ' on' : '') + '" data-domain="' + esc(r.domain) + '">' +
        '<span class="logo-img" data-i="' + esc((r.name || r.domain).charAt(0).toUpperCase()) + '"><img src="' + esc(logoByDomain(r.domain, 96)) + '" alt="" loading="lazy" data-hide-broken></span>' +
        '<span class="logo-name">' + esc(r.name) + '</span><span class="logo-domain">' + esc(r.domain) + '</span></button>';
    }).join('') : (mine.length ? '' : '<p class="logo-empty">' + (q.value.trim().length < 2 ? 'Type a store name to see logos.' : 'No logos found. Upload your own, or try a shorter name or the website, like “claude.ai”.') + '</p>'));
  }
  async function search(term) {
    var my = ++seq;
    term = term.trim();
    // Typed a website? Offer it directly.
    var direct = /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/i.test(term) ? [{ name: term, domain: term.toLowerCase() }] : [];
    if (term.length < 2) { tiles([]); return; }
    out.classList.add('loading');
    try {
      var session = (await sb.auth.getSession()).data.session;
      var res = await fetch(SUPABASE_URL + '/functions/v1/logo-search?q=' + encodeURIComponent(term), { headers: { 'Authorization': 'Bearer ' + session.access_token, 'apikey': SUPABASE_ANON_KEY } });
      var data = res.ok ? await res.json() : { results: [] };
      if (my !== seq) return;   // a newer search already started
      var seen = {}, list = direct.concat(data.results || []).filter(function(r) { if (seen[r.domain]) return false; seen[r.domain] = true; return true; });
      tiles(list);
    } catch (e) { if (my === seq) tiles(direct); }
    finally { if (my === seq) out.classList.remove('loading'); }
  }
  openLogoPicker = function() {
    closeForm();
    q.value = getEffectiveTx(actionTx).nickname || actionTx.merchant_name || (actionTx.name || '').replace(/^(to|from)\s+/i, '');
    tiles([]);
    search(q.value);
  };
  refreshLogoPicker = function() {
    tiles(lastResults);
    $('#logo-reset').hidden = !form.hidden || !txLogoPick(actionTx);
  };
  q.addEventListener('input', function() { clearTimeout(timer); timer = setTimeout(function() { search(q.value); }, 250); });
  q.addEventListener('keydown', function(e) { if (e.key === 'Enter') { e.preventDefault(); clearTimeout(timer); search(q.value); } });
  function pick(logo) { saveTx({ logo_override: logo }, logo ? 'Logo changed' : 'Back to the automatic logo', true); }
  var file = $('#logo-file'), form = $('#logo-new'), nameIn = $('#logo-new-name'), prev = $('#logo-new-img'), pending = null;
  var frame = $('#logo-frame'), zoomIn = $('#logo-zoom');
  // Framing: the circle is exactly what shows next to transactions. Zoom 1 = whole image fits.
  var fr = { w: 1, h: 1, z: 1, x: 0, y: 0, bg: '' };
  function S() { return frame.clientWidth || 180; }
  function drawFrame() {
    var base = Math.min(S() / fr.w, S() / fr.h), W = fr.w * base * fr.z, H = fr.h * base * fr.z;
    prev.style.width = W + 'px'; prev.style.height = H + 'px';
    prev.style.transform = 'translate(' + (fr.x - W / 2) + 'px,' + (fr.y - H / 2) + 'px)';
    frame.style.background = fr.bg || '';
    zoomIn.value = fr.z;
  }
  function setZoom(z, cx, cy) {
    z = Math.max(0.4, Math.min(4, z));
    // keep the point under the fingers/centre still while zooming
    cx = cx || 0; cy = cy || 0;
    fr.x = cx - (cx - fr.x) * (z / fr.z); fr.y = cy - (cy - fr.y) * (z / fr.z); fr.z = z;
    drawFrame();
  }
  function resetFrame() { fr.z = 1; fr.x = 0; fr.y = 0; drawFrame(); }
  function setBg(bg) {
    fr.bg = bg;
    Array.prototype.forEach.call(form.querySelectorAll('[data-bg]'), function(b) { b.setAttribute('aria-checked', String(b.dataset.bg === bg)); });
    drawFrame();
  }
  form.querySelector('.logo-bg').addEventListener('click', function(e) {
    var b = e.target.closest('button'); if (!b) return;
    if (b.hasAttribute('data-fit')) resetFrame(); else setBg(b.dataset.bg);
  });
  zoomIn.addEventListener('input', function() { setZoom(parseFloat(zoomIn.value)); });
  var pts = {}, last = null;
  function rel(e) { var r = frame.getBoundingClientRect(); return { x: e.clientX - r.left - r.width / 2, y: e.clientY - r.top - r.height / 2 }; }
  function gesture() {
    var ids = Object.keys(pts);
    if (ids.length >= 2) { var a = pts[ids[0]], b = pts[ids[1]]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) }; }
    var p = pts[ids[0]]; return p ? { x: p.x, y: p.y, d: 0 } : null;
  }
  frame.addEventListener('pointerdown', function(e) { e.preventDefault(); frame.setPointerCapture(e.pointerId); pts[e.pointerId] = rel(e); last = gesture(); });
  frame.addEventListener('pointermove', function(e) {
    if (!pts[e.pointerId]) return;
    pts[e.pointerId] = rel(e);
    var g = gesture(); if (!g || !last) { last = g; return; }
    fr.x += g.x - last.x; fr.y += g.y - last.y;
    if (g.d && last.d) setZoom(fr.z * g.d / last.d, g.x, g.y); else drawFrame();
    last = g;
  });
  function lift(e) { delete pts[e.pointerId]; last = gesture(); }
  frame.addEventListener('pointerup', lift); frame.addEventListener('pointercancel', lift);
  frame.addEventListener('wheel', function(e) { e.preventDefault(); var p = rel(e); setZoom(fr.z * (e.deltaY < 0 ? 1.08 : 1 / 1.08), p.x, p.y); }, { passive: false });
  function exportFramed() {
    return new Promise(function(resolve, reject) {
      var OUT = 256, k = OUT / S(), c = document.createElement('canvas'); c.width = OUT; c.height = OUT;
      var ctx = c.getContext('2d');
      if (fr.bg) { ctx.fillStyle = fr.bg; ctx.fillRect(0, 0, OUT, OUT); }
      var base = Math.min(S() / fr.w, S() / fr.h), W = fr.w * base * fr.z, H = fr.h * base * fr.z;
      ctx.drawImage(prev, (S() / 2 + fr.x - W / 2) * k, (S() / 2 + fr.y - H / 2) * k, W * k, H * k);
      c.toBlob(function(b) { if (!b) return reject(new Error('convert')); b.__framed = true; resolve(b); }, 'image/png');
    });
  }
  function closeForm() { form.hidden = true; out.hidden = false; q.closest('.logo-search').hidden = false; $('#logo-picker').classList.remove('framing'); $('#txs-body').hidden = false; pending = null; pts = {}; if (prev.src) { URL.revokeObjectURL(prev.src); prev.removeAttribute('src'); } }
  file.addEventListener('change', function() {
    var f = file.files && file.files[0]; file.value = '';
    if (!f) return;
    if (!/^image\//.test(f.type) || f.size > 15 * 1024 * 1024) { showToast('Pick an image under 15 MB'); return; }
    pending = f;
    prev.onload = function() { fr.w = prev.naturalWidth || 1; fr.h = prev.naturalHeight || 1; setBg(''); resetFrame(); };
    prev.onerror = function() { showToast('Couldn’t open that image'); closeForm(); };
    prev.src = URL.createObjectURL(f);
    var eff = getEffectiveTx(actionTx);
    nameIn.value = eff.nickname || actionTx.merchant_name || q.value.trim() || (actionTx.name || '').replace(/^(to|from)\s+/i, '');
    out.hidden = true; q.closest('.logo-search').hidden = true; $('#logo-reset').hidden = true; $('#logo-picker').classList.add('framing'); $('#txs-body').hidden = true; form.hidden = false;
    setTimeout(function() { nameIn.focus(); nameIn.select(); }, 50);
  });
  $('#logo-new-cancel').addEventListener('click', closeForm);
  $('#logo-new-save').addEventListener('click', async function() {
    if (!pending || !actionTx) return;
    var name = nameIn.value.trim();
    if (!name) { nameIn.focus(); return; }
    var btn = this; btn.disabled = true; btn.textContent = 'Saving…';
    try {
      var logo = await uploadCustomLogo(await exportFramed(), name);
      closeForm(); pick('custom:' + logo.id);
    } catch (err) {
      console.error('logo upload', err); showToast('Couldn’t upload that image');
    } finally { btn.disabled = false; btn.textContent = 'Save'; }
  });
  out.addEventListener('click', function(e) {
    if (e.target.closest('[data-upload]')) { file.click(); return; }
    var del = e.target.closest('[data-del-logo]');
    if (del) {
      var logoId = del.dataset.delLogo;
      confirmSheet({ title: 'Delete this logo?', text: 'Purchases using it go back to the automatic logo.', confirm: 'Delete logo',
        onConfirm: function() { deleteCustomLogo(logoId).then(function() { showToast('Logo deleted'); tiles(lastResults); if (actionTx) renderTxSheet(); }); } });
      return;
    }
    var t = e.target.closest('.logo-tile');
    if (!t || !actionTx) return;
    pick(t.dataset.domain);
  });
  $('#logo-reset').addEventListener('click', function() {
    if (actionTx) pick(null);
  });
})();

var MONTH_LONG = ['January','February','March','April','May','June','July','August','September','October','November','December'];

// Delete manual transaction
$('#btn-delete-tx').addEventListener('click', function() {
  if (!actionTxId) return;
  var delTx = txData.find(function(t) { return t.id === actionTxId; });
  if (!delTx || actionTxId.indexOf('manual_') !== 0) return;
  confirmSheet({
    title: 'Delete this transaction?',
    text: 'You added it by hand, so deleting it removes it for good.',
    confirm: 'Delete transaction',
    onConfirm: function() { deleteManualTx(delTx); }
  });
});
function deleteManualTx(delTx) {
  var deleteId = delTx.id;
  var savedAction = txActions[deleteId];
  if (txActions[deleteId]) sb.from('transaction_actions').delete().eq('user_id', currentUser.id).eq('transaction_id', deleteId).then(function() {});
  txData = txData.filter(function(tx) { return tx.id !== deleteId; });
  delete txActions[deleteId];
  showToast('Transaction deleted');
  renderTransactionMonth();
  closeActionSheet(true);
  // Delete from DB in background
  sb.from('synced_transactions').delete().eq('id', deleteId).eq('user_id', currentUser.id).then(function(result) {
    if (result.error) {
      console.error('Delete tx error:', result.error);
      txData.push(delTx);
      if (savedAction) txActions[deleteId] = savedAction;
      renderTransactionMonth();
      showToast("Couldn't delete it. Try again.");
    }
  });
}

// ---- Breakdown: one purchase across categories ($70 at Amazon: $10
// Gifts, $20 Home, the rest Shopping). Each part counts toward its own category, and each can be
// split on its own; whatever you don't assign stays in the first one, so it always adds up.
// Every change saves once it adds up.
var partsError = null, partsUpd = {}, partsRows = [], partsMain = '', partsTotalAmt = 0, partsRestWays = 1, partsCanSplit = true;
var partsWhole = 0;   // the even split set in Split, while every line still follows it
var moneySaved = '';   // what the lines were drawn from, to tell your own saves from other changes
function moneyKey() { var a = txAct(); return JSON.stringify([partsKey(a), a.category_override, a.split_ways, a.split_portion, a.amount_override, a.amount_fixed].map(function(v) { return v == null ? '' : String(v); })); }
function openParts() {
  partsRows = []; moneySaved = '';
  $('#txs-body').innerHTML = '<p class="txs-hint parts-note" id="parts-note"></p><div class="txs-group parts-box"><div id="parts-list"></div><div id="parts-add"></div></div><p id="parts-preview" class="txs-hint is-error" aria-live="polite" hidden></p>';
}
function renderParts() {
  if (moneyKey() !== moneySaved) loadParts();
  // How the split and the lines fit together, so the two pages never seem to disagree
  var a = txAct(), total = formatMoney(txTotal(actionTx)), share = txShare(actionTx), back = a.amount_override != null && a.amount_override !== '';
  $('#parts-note').textContent = !categoryParts(a).length ? 'Give each part of this ' + total + ' its own category.' + (!partsCanSplit ? '' : actionTx.amount < 0 ? ' You can split a part too.' : ' You can split a part too, if someone owes you for it.') :
    hasPartSplits(a) && partsCanSplit && !partsWhole ? 'Your part of these lines is ' + formatMoney(share) + ' of ' + total + '.' :
    partsWhole ? 'Split ' + partsWhole + ' ways, from Split. Change a line to split it differently.' :
    !partsCanSplit ? (back ? 'What was given back comes off every line.' : 'Your ' + formatMoney(share) + ' from Split covers every line.') :
    'The lines always add up to ' + total + '.';
}
function loadParts() {
  var a = txAct(), typing = partsRows.filter(function(r) { return r.category && !parseFloat(r.amount); });
  moneySaved = moneyKey();
  // Parts are out of the full receipt; a split then shrinks each one by the same share
  partsTotalAmt = txTotal(actionTx);
  partsMain = normalizeCategory(a.category_override || actionTx.enriched_category_primary || actionTx.category);
  // Each part can be split on its own. A purchase split evenly in Split stays that way for every part
  // until you change one;
  // a custom split or adjusted amount keeps one share for all of it, so parts can't be split then.
  partsCanSplit = !(a.amount_override != null && a.amount_override !== '') && !(a.split_portion > 0);
  var whole = a.split_ways > 1 ? Math.floor(a.split_ways) : 1;
  partsRows = categoryParts(a).map(function(p) { return { category: normalizeCategory(p.category), amount: p.amount.toFixed(2), ways: whole > 1 ? whole : p.ways || 1 }; });
  partsWhole = partsCanSplit && whole > 1 ? whole : 0;
  partsRestWays = hasPartSplits(a) && whole === 1 ? restWays(a) : whole;
  partsStart = partsNow();
  partsRows = partsRows.concat(typing);   // a line you've added but not filled in yet stays
  renderPartsList();
}
// Add a line: the categories you pick most as buttons, then all of them. Once there are lines, one link.
function renderPartsAdd() {
  var used = [partsMain].concat(partsRows.map(function(r) { return r.category; }));
  var cats = allCategories().filter(function(c) { return !isTransferCategory(c) && used.indexOf(c) < 0; });
  var all = function(text) {
    return '<label class="parts-all"><span>' + text + '</span><select id="parts-new" aria-label="Add a category"><option value="" selected disabled>Add a category</option>' + cats.map(function(c) { return '<option>' + esc(c) + '</option>'; }).join('') + '</select></label>';
  };
  $('#parts-add').className = partsRows.length ? '' : 'parts-quick';
  $('#parts-add').innerHTML = partsRows.length ? all('Add a category') : '<p>Tap one to add it</p>' +
    topCategories(actionTx, partsMain, 40).filter(function(c) { return cats.indexOf(c) >= 0; }).slice(0, 8).map(function(c) {
      return '<button type="button" data-add-cat="' + esc(c) + '"><i class="txs-dot" style="background:' + categoryColor(c) + '"></i>' + esc(c) + '</button>'; }).join('') + all('All categories');
}
function addPart(cat) {
  partsRows.push({ category: cat, amount: '', ways: partsCanSplit && partsRestWays > 1 && !hasPartSplits(txAct()) ? partsRestWays : 1 });
  renderPartsList();
  var list = $('#parts-list'); list.scrollTop = list.scrollHeight;
  // The keyboard waits for a tap on phones
  if (window.matchMedia('(hover: hover)').matches) list.querySelector('[data-amt-i="' + (partsRows.length - 1) + '"]').focus();
}
// Save the lines if they add up. Undo and splits draw them again; your own save doesn't.
function saveParts() {
  holdParts();
  if (partsError || partsNow() === partsStart) return;
  partsStart = partsNow();
  var a = Object.assign({}, txAct()); Object.assign(a, partsUpd);
  var old = txActions[actionTxId]; txActions[actionTxId] = a; moneySaved = moneyKey();
  if (old) txActions[actionTxId] = old; else delete txActions[actionTxId];
  saveTx(partsUpd, partsUpd.category_parts ? 'Breakdown saved' : 'Back to one category', true);
}
var partsStart = '';
function partsNow() { return JSON.stringify([partsRows.filter(function(r) { return parseFloat(r.amount); }), partsMain, partsRestWays]); }
function partsCatSelect(value, i) {
  var cats = allCategories().filter(function(c) { return !isTransferCategory(c); });
  if (value && cats.indexOf(value) < 0) cats.unshift(value);
  return '<label class="parts-cat">' + '<i class="txs-dot" style="background:' + categoryColor(value) + '"></i><span>' + esc(value) + '</span>' +
    WAYS_SVG +
    '<select data-cat-i="' + i + '" aria-label="Category">' + 
    cats.map(function(c) { return '<option' + (c === value ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') + '</select></label>';
}
var WAYS_SVG = '<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
// "Just me" or "Split 2 ways": a quiet chip under the category, a native picker when tapped
function partsWaysSelect(ways, i) {
  if (!partsCanSplit) return '';
  var opts = '<option value="1"' + (ways > 1 ? '' : ' selected') + '>Just me</option>';
  for (var n = 2; n <= 10; n++) opts += '<option value="' + n + '"' + (n === ways ? ' selected' : '') + '>Split ' + n + ' ways</option>';
  if (ways > 10) opts += '<option value="' + ways + '" selected>Split ' + ways + ' ways</option>';
  return '<label class="parts-ways' + (ways > 1 ? ' is-on' : '') + '"><span>' + (ways > 1 ? 'Split ' + ways + ' ways' : 'Just me') + '</span>' + WAYS_SVG +
    '<select data-ways-i="' + i + '" aria-label="Split this part">' + opts + '</select></label>';
}
function renderPartsList() {
  // The main category first: it holds the rest, and its amount follows as you fill in the others
  var html = '<div class="parts-row is-rest"><div class="parts-line">' + partsCatSelect(partsMain, 'main') +
    (partsRows.length ? '<span class="parts-rest-label">The rest</span>' : '') + '<b class="parts-rest" id="parts-rest-amt"></b></div>' +
    '<div class="parts-sub">' + (partsRows.length ? partsWaysSelect(partsRestWays, 'rest') : '') + '<span class="parts-mine" data-mine-i="rest"></span></div></div>';
  html += partsRows.map(function(r, i) {
    return '<div class="parts-row"><div class="parts-line">' + partsCatSelect(r.category, i) +
      '<span class="parts-amt">$<input type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00" data-amt-i="' + i + '" value="' + esc(r.amount) + '" aria-label="Amount for ' + esc(r.category || 'this part') + '"></span>' +
      '<button type="button" class="parts-del" data-del-i="' + i + '" aria-label="Remove this part"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>' +
      (partsCanSplit ? '<div class="parts-sub">' + partsWaysSelect(r.ways || 1, i) + '<span class="parts-mine" data-mine-i="' + i + '"></span></div>' : '') + '</div>';
  }).join('');
  $('#parts-list').innerHTML = html;
  renderPartsAdd();
  holdParts();
}
// Work out what would be saved, and say if something needs fixing
function holdParts() {
  if (!actionTx || !$('#parts-list')) return;
  var cents = Math.round(partsTotalAmt * 100), used = 0, list = [], anyWays = false, list_ = $('#parts-list');
  partsError = null;
  var showMine = function(i, c, w) {
    var el = list_.querySelector('[data-mine-i="' + i + '"]');
    if (el) el.textContent = w > 1 && c > 0 ? 'You count ' + formatMoney(Math.ceil(c / w) / 100) : '';
  };
  partsRows.forEach(function(r, i) {
    var v = parseFloat(r.amount);
    showMine(i, 0, 1);
    if (r.amount === '' || isNaN(v)) return;
    if (v < 0) { partsError = partsError || 'Enter an amount of $0 or more'; return; }
    var c = Math.round(v * 100);
    if (c > 0) {
      var p = { category: r.category, amount: c / 100 };
      if (partsCanSplit && r.ways > 1) { p.ways = r.ways; anyWays = true; }
      list.push(p); used += c;
      showMine(i, c, partsCanSplit ? r.ways : 1);
    }
  });
  var left = cents - used;
  if (left < 0) partsError = partsError || 'That’s ' + formatMoney(-left / 100) + ' too much';
  showMine('rest', Math.max(0, left), partsCanSplit ? partsRestWays : 1);
  // Nothing left over: the rest has nothing to split, so its line stays out of the way
  list_.querySelector('.is-rest .parts-sub').hidden = left <= 0 || !partsRows.length || !partsCanSplit;
  var restEl = $('#parts-rest-amt');
  restEl.textContent = formatMoney(Math.max(0, left) / 100);
  partsUpd = { category_override: partsMain === txBankCategory(actionTx) ? null : partsMain, category_parts: list.length ? list : null };
  if (partsCanSplit) {
    var restSplit = partsRestWays > 1 && left > 0;
    partsUpd.split_portion = null;
    // Splits live on the parts once there are any; with no parts, one split for the whole purchase (or none)
    partsUpd.split_ways = !list.length && partsRestWays > 1 ? partsRestWays : null;
    if (list.length && partsWhole && list.every(function(p) { return p.ways === partsWhole; }) && (left <= 0 || partsRestWays === partsWhole)) {
      partsUpd.split_ways = partsWhole;
      partsUpd.category_parts = list.map(function(p) { return { category: p.category, amount: p.amount }; });
    } else if (list.length && restSplit) partsUpd.category_parts = list.concat([{ rest: true, ways: partsRestWays }]);
  }
  $('#parts-preview').hidden = !partsError;
  $('#parts-preview').textContent = partsError || '';
}
function commitParts() {
  holdParts();
  if (partsError) { showToast(partsError); return false; }
  saveParts();
  return true;
}
(function wireParts() {
  var body = $('#txs-body');
  body.addEventListener('change', function(e) {
    var ws = e.target.closest('select[data-ways-i]'), sel = e.target.closest('select[data-cat-i]');
    if (ws) {
      var wi = ws.getAttribute('data-ways-i'), w = Math.max(1, parseInt(ws.value, 10) || 1);
      if (wi === 'rest') partsRestWays = w; else partsRows[+wi].ways = w;
      renderPartsList();
      saveParts();
    } else if (sel) {
      var i = sel.getAttribute('data-cat-i');
      if (i === 'main') partsMain = sel.value; else partsRows[+i].category = sel.value;
      renderPartsList();
      saveParts();
    } else if (e.target.id === 'parts-new') addPart(e.target.value);
    else if (e.target.matches('input[data-amt-i]')) saveParts();
  });
  body.addEventListener('input', function(e) {
    var inp = e.target.closest('input[data-amt-i]');
    if (!inp) return;
    partsRows[+inp.getAttribute('data-amt-i')].amount = inp.value;
    holdParts();
  });
  body.addEventListener('keydown', function(e) { if (e.key === 'Enter' && e.target.matches('input[data-amt-i]')) { e.preventDefault(); e.target.blur(); } });
  body.addEventListener('click', function(e) {
    var add = e.target.closest('[data-add-cat]'), del = e.target.closest('[data-del-i]');
    if (add) addPart(add.dataset.addCat);
    if (e.target.closest('[data-open-parts]')) openTxPage('parts');
    if (del) { partsRows.splice(+del.getAttribute('data-del-i'), 1); renderPartsList(); saveParts(); }
  });
})();

// Every category you can pick: Plaid's, ones in your data, ones you made; renamed/deleted applied
function allCategories() {
  var src = {};
  Object.keys(CATEGORY_NAMES).forEach(function(k) { src[CATEGORY_NAMES[k]] = true; });
  txData.forEach(function(tx) { src[baseCategory(tx.enriched_category_primary || tx.category)] = true; });
  Object.keys(txActions).forEach(function(id) { var c = txActions[id] && txActions[id].category_override; if (c) src[baseCategory(c)] = true; categoryParts(txActions[id]).forEach(function(p) { src[baseCategory(p.category)] = true; }); });
  Object.keys(catMap).forEach(function(k) { src[k] = true; });
  var out = {};
  Object.keys(src).forEach(function(s) { var d = normalizeCategory(s); if (d && d !== 'Uncategorized') out[d] = true; });
  return Object.keys(out).sort(function(x, y) { return x.localeCompare(y); });
}
function saveCatMap(rows) {
  rows.forEach(function(r) { catMap[r.source] = r.display; });
  return sb.from('user_category_map').upsert(rows.map(function(r) { return { source: r.source, display: r.display, updated_at: new Date().toISOString() }; }), { onConflict: 'user_id,source' })
    .then(function(res) { if (res.error) showToast('Couldn’t save that category change'); });
}
// Rename: every original name that currently shows as oldName now shows as newName
function renameCategory(oldName, newName) {
  newName = newName.trim().slice(0, 40);
  if (!newName || newName === oldName) return;
  var rows = [{ source: oldName, display: newName }];
  Object.keys(catMap).forEach(function(s) { if (s !== oldName && catMap[s] !== null && normalizeCategory(s) === oldName) rows.push({ source: s, display: newName }); });
  if (!catMap.hasOwnProperty(newName) || catMap[newName] === null) rows.push({ source: newName, display: newName });
  saveCatMap(rows);
  Object.keys(budgets).forEach(function(m) {
    ['out', 'in'].forEach(function(d) {
      var bm = monthBudgets(m, d), b = bm[oldName];
      if (!b || bm[newName]) return;
      bm[newName] = b; delete bm[oldName];
      sb.from('category_budgets').upsert({ month: m, category: newName, direction: d, kind: b.kind, amount: b.amount, items: b.items || [], updated_at: new Date().toISOString() }, { onConflict: 'user_id,month,direction,category' })
        .then(function() { return sb.from('category_budgets').delete().eq('month', m).eq('direction', d).eq('category', oldName); });
    });
  });
}
// Delete: anything in that category shows as Uncategorized
function deleteCategory(name) {
  var sources = [name];
  var probe = {};
  Object.keys(CATEGORY_NAMES).forEach(function(k) { probe[CATEGORY_NAMES[k]] = true; });
  txData.forEach(function(tx) { probe[baseCategory(tx.enriched_category_primary || tx.category)] = true; });
  Object.keys(txActions).forEach(function(id) { var c = txActions[id] && txActions[id].category_override; if (c) probe[baseCategory(c)] = true; categoryParts(txActions[id]).forEach(function(p) { probe[baseCategory(p.category)] = true; }); });
  Object.keys(catMap).forEach(function(k) { probe[k] = true; });
  Object.keys(probe).forEach(function(s) { if (s !== name && normalizeCategory(s) === name) sources.push(s); });
  saveCatMap(sources.map(function(s) { return { source: s, display: null }; }));
  var hadBudget = false;
  Object.keys(budgets).forEach(function(m) { ['out', 'in'].forEach(function(d) { if (budgets[m][d][name]) { hadBudget = true; delete budgets[m][d][name]; } }); });
  if (hadBudget) sb.from('category_budgets').delete().eq('category', name).then(function() {});
}
// ---- Category page: the ones you pick most first, then all of them ----
var catEditMode = false, catShowAll = false;
// Ones you picked yourself, most used first: a category you changed, a line in a breakdown, or a
// transaction you added. Then, to fill the list, the ones your bank uses most. Only counts money going
// the same way as this transaction.
function topCategories(tx, current, max) {
  var mine = {}, n = {}, income = tx.amount < 0;
  var ok = function(c) { return c && c !== 'Uncategorized' && !isTransferCategory(c); };
  var pick = function(c) { c = normalizeCategory(c); if (ok(c)) mine[c] = (mine[c] || 0) + 1; };
  txData.forEach(function(t) {
    if ((t.amount < 0) !== income) return;
    var c = normalizeCategory(getEffectiveTx(t).category);
    if (ok(c)) n[c] = (n[c] || 0) + 1;
    var a = txActions[t.id] || {};
    if (a.category_override) pick(a.category_override);
    else if (t.id.indexOf('manual_') === 0) pick(txBankCategory(t));
    categoryParts(a).forEach(function(p) { pick(p.category); });
  });
  var top = Object.keys(Object.assign({}, n, mine)).sort(function(a, b) { return (mine[b] || 0) - (mine[a] || 0) || (n[b] || 0) - (n[a] || 0) || a.localeCompare(b); });
  allCategories().forEach(function(c) { if (top.indexOf(c) < 0 && !isTransferCategory(c)) top.push(c); });
  allCategories().forEach(function(c) { if (top.indexOf(c) < 0) top.push(c); });
  return [current].concat(top.filter(function(c) { return c !== current; })).slice(0, max);
}
function renderCatPage() {
  var typed = $('#txs-new-cat') ? $('#txs-new-cat').value : '';
  var a = txAct(), bank = txBankCategory(actionTx), several = categoryParts(a).length > 0, now = normalizeCategory(a.category_override || bank);
  var cats = catEditMode ? allCategories() : topCategories(actionTx, now, catShowAll ? Infinity : 7);
  if (!catEditMode && cats.indexOf(bank) < 0) cats.push(bank);
  $('#txs-page-edit').textContent = catEditMode ? 'Done' : 'Edit';
  $('#txs-body').innerHTML = (catEditMode ? '<p class="txs-hint">Tap a name to rename it everywhere. Deleting a category moves its transactions to Uncategorized.</p>' : '') +
    '<div class="txs-group">' + cats.map(function(c) {
      if (catEditMode) return '<div class="txs-row txs-cat-edit"><i class="txs-dot" style="background:' + categoryColor(c) + '"></i><button type="button" class="txs-choice-text" data-rename="' + esc(c) + '" aria-label="Rename ' + esc(c) + '">' + esc(c) + '</button>' +
        '<button type="button" class="parts-del" data-del="' + esc(c) + '" aria-label="Delete ' + esc(c) + '"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>';
      return txChoice('data-cat="' + esc(c) + '"', c, a.category_override && c === bank && c !== now ? 'What your bank sent' : '', !several && c === now, categoryColor(c));
    }).join('') +
    (catEditMode || catShowAll ? '' : '<button type="button" class="txs-row txs-choice" data-all-cats><span class="txs-choice-text is-link">All categories</span></button>') + '</div>' +
    '<div class="txs-new"><input type="text" class="app-input" id="txs-new-cat" maxlength="40" placeholder="New category" aria-label="New category" enterkeyhint="done" autocomplete="off" value="' + esc(typed) + '"><button type="button" class="btn-primary" id="txs-new-cat-add">Add</button></div>' +
    (catEditMode ? '' : '<button type="button" class="txs-link" data-break>More than one category? Break it down</button>');
}
function setTxCategory(cat, stay) {
  var a = txAct(), upd = { category_override: cat === txBankCategory(actionTx) ? null : cat };
  if (categoryParts(a).length) {
    upd.category_parts = null;
    // Parts split on their own: the whole purchase goes back to the rest's split (or none)
    if (hasPartSplits(a)) upd.split_ways = restWays(a) > 1 ? restWays(a) : null;
  }
  saveTx(upd, 'Moved to ' + cat, stay);
}
// The new category box: Add, Return or leaving the page with something typed
function addTypedCategory(stay) {
  var el = $('#txs-new-cat'), name = el ? el.value.trim().slice(0, 40) : '';
  if (!name) return;
  var existing = allCategories().find(function(c) { return c.toLowerCase() === name.toLowerCase(); });
  var cat = existing || name.charAt(0).toUpperCase() + name.slice(1);
  if (!existing) saveCatMap([{ source: cat, display: cat }]);   // remember it even before it's used
  el.value = '';
  if (catEditMode) { renderCatPage(); showToast('Added ' + cat); return; }
  setTxCategory(cat, stay);
}
(function wireCatPage() {
  var body = $('#txs-body');
  $('#txs-page-edit').addEventListener('click', function() { catEditMode = !catEditMode; renderCatPage(); });
  body.addEventListener('keydown', function(e) { if (e.key === 'Enter' && e.target.id === 'txs-new-cat') { e.preventDefault(); addTypedCategory(); } });
  body.addEventListener('click', function(e) {
    if (!actionTx || txPage !== 'cat') return;
    var t = e.target.closest('button');
    if (!t) return;
    if (t.id === 'txs-new-cat-add') { if ($('#txs-new-cat').value.trim()) addTypedCategory(); else $('#txs-new-cat').focus(); return; }
    if (t.hasAttribute('data-all-cats')) { catShowAll = true; renderCatPage(); return; }
    if (t.hasAttribute('data-break')) { addTypedCategory(true); openTxPage('parts'); return; }
    if (t.dataset.cat) { $('#txs-new-cat').value = ''; setTxCategory(t.dataset.cat); return; }
    if (t.dataset.del) {
      var name = t.dataset.del;
      confirmSheet({
        title: 'Delete ' + name + '?',
        text: 'Its purchases move to Uncategorized, and any budget for it is removed.',
        confirm: 'Delete category',
        onConfirm: function() { deleteCategory(name); showToast('Deleted ' + name); renderTransactionMonth(); renderTxSheet(); }
      });
      return;
    }
    if (!t.dataset.rename) return;
    var old = t.dataset.rename, inp = document.createElement('input'), done = false;
    inp.className = 'txs-cat-input'; inp.maxLength = 40; inp.value = old;
    inp.setAttribute('aria-label', 'New name for ' + old); inp.setAttribute('data-own-esc', '');
    t.replaceWith(inp);
    inp.focus(); inp.select();
    var commit = function() {
      if (done) return; done = true;
      var v = inp.value.trim();
      if (v && v !== old) { renameCategory(old, v); showToast('Renamed to ' + v); renderTransactionMonth(); }
      if (txPage === 'cat') renderTxSheet();
    };
    inp.addEventListener('blur', commit);
    inp.addEventListener('keydown', function(ev) { if (ev.key === 'Enter') { ev.preventDefault(); inp.blur(); } if (ev.key === 'Escape') { done = true; renderCatPage(); } });
  });
})();

// Unified save that merges updates with existing action state
async function saveMultiAction(txId, updates, opts) {
  opts = opts || {};
  var existing = txActions[txId] || {};
  var row = {
    user_id: currentUser.id,
    transaction_id: txId,
    action_type: updates.hasOwnProperty('action_type') ? updates.action_type : (existing.action_type || null),
    split_ways: updates.hasOwnProperty('split_ways') ? updates.split_ways : (existing.split_ways != null ? existing.split_ways : null),
    split_portion: updates.hasOwnProperty('split_portion') ? updates.split_portion : (existing.split_portion != null ? existing.split_portion : null),
    amount_override: updates.hasOwnProperty('amount_override') ? updates.amount_override : (existing.amount_override != null ? existing.amount_override : null),
    amount_fixed: updates.hasOwnProperty('amount_fixed') ? updates.amount_fixed : (existing.amount_fixed != null ? existing.amount_fixed : null),
    category_override: updates.hasOwnProperty('category_override') ? updates.category_override : (existing.category_override != null ? existing.category_override : null),
    nickname: updates.hasOwnProperty('nickname') ? updates.nickname : (existing.nickname != null ? existing.nickname : null),
    note: updates.hasOwnProperty('note') ? updates.note : (existing.note != null ? existing.note : null),
    date_override: updates.hasOwnProperty('date_override') ? updates.date_override : (existing.date_override != null ? existing.date_override : null),
    logo_override: updates.hasOwnProperty('logo_override') ? updates.logo_override : (existing.logo_override != null ? existing.logo_override : null),
    category_parts: updates.hasOwnProperty('category_parts') ? updates.category_parts : (existing.category_parts != null ? existing.category_parts : null),
    venmo_request: updates.hasOwnProperty('venmo_request') ? updates.venmo_request : (existing.venmo_request != null ? existing.venmo_request : null)
  };
  if (row.category_parts && !categoryParts(row).length) row.category_parts = null;
  // Nothing left to remember: remove the record instead of saving an empty one
  var hasAny = ['action_type','split_ways','split_portion','amount_override','amount_fixed','category_override','nickname','note','date_override','logo_override','category_parts','venmo_request'].some(function(k) { return row[k] != null && row[k] !== ''; });
  if (!hasAny) {
    if (!opts.quiet) showToast('Saved');
    clearTxAction(txId);
    return;
  }
  // Update local state and render immediately
  txActions[txId] = row;
  if (!opts.quiet) showToast('Saved');
  renderTransactionMonth();
  if (actionTx && actionTx.id === txId && actionSheet.classList.contains('visible')) renderTxSheet();

  // Save to DB in background
  var previous = txActions.hasOwnProperty(txId) && existing !== row ? existing : null;
  sb.from('transaction_actions').upsert(row, { onConflict: 'user_id,transaction_id' }).then(function(result) {
    if (result.error) {
      console.error('Failed to save action:', result.error);
      if (previous && Object.keys(previous).length) txActions[txId] = previous; else delete txActions[txId];
      renderTransactionMonth();
      if (actionTx && actionTx.id === txId) renderTxSheet();
      showToast("Couldn't save. Check your connection and try again.");
    }
  });
  // After re-render the list may be shorter — clamp scroll so content stays visible
  var tabEl = document.getElementById('tab-transactions');
  if (tabEl) {
    // Force layout recalc (contain: layout style can delay it)
    void tabEl.scrollHeight;
    var maxScroll = tabEl.scrollHeight - tabEl.clientHeight;
    if (tabEl.scrollTop > maxScroll) tabEl.scrollTop = maxScroll;
  }
}

function clearTxAction(txId) {
  delete txActions[txId];
  renderTransactionMonth();
  if (actionTx && actionTx.id === txId) renderTxSheet();
  // Delete from DB in background
  sb.from('transaction_actions').delete().eq('user_id', currentUser.id).eq('transaction_id', txId).then(function(result) {
    if (result.error) console.error('Clear action error:', result.error);
  });
}

// Load transactions when switching to that tab
document.getElementById('bottom-nav').addEventListener('click', function(e) {
  var btn = e.target.closest('.nav-item');
  if (btn && btn.dataset.tab === 'transactions' && txData.length === 0) {
    loadTransactions();
  }
});

// ============================================
// UTILS
// ============================================
// "today, 6:42 AM" / "yesterday, 9:10 PM" / "Nov 18, 9:10 PM"
function whenExact(ts) {
  var d = new Date(ts), t = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  var day = new Date(d); day.setHours(0, 0, 0, 0);
  var today = new Date(); today.setHours(0, 0, 0, 0);
  var diff = Math.round((today - day) / 86400000);
  return (diff === 0 ? 'today' : diff === 1 ? 'yesterday' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })) + ', ' + t;
}
function formatTimestamp(ts) {
  if (!ts) return '';
  var d = new Date(ts);
  var diff = Date.now() - d;
  if (diff < 60000) return 'Just now';
  if (diff < 3600000) return Math.floor(diff / 60000) + 'm ago';
  if (diff < 86400000) return Math.floor(diff / 3600000) + 'h ago';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) + ' ' +
    d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

function formatSigned(amount) {
  return (amount < 0 ? '−' : '') + formatMoney(amount);
}

function formatMoney(amount) {
  if (hideMoney) return '****';
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD'
  }).format(Math.abs(amount));
}


// Tick all visible relative timestamps every 60s (no API calls)
setInterval(function() {
  var au = document.getElementById('act-updated');
  if (au && au.dataset.when) au.textContent = 'Updated ' + whenExact(au.dataset.when);   // "today" becomes "yesterday" overnight
  document.querySelectorAll('[data-ts]').forEach(function(el) {
    var ts = el.getAttribute('data-ts');
    var prefix = el.getAttribute('data-ts-prefix') || '';
    var formatted = el.hasAttribute('data-ts-short') ? shortAgo(ts) : formatTimestamp(ts);
    if (formatted) el.textContent = prefix + formatted;
  });
}, 60000);

// Escapes text for HTML, including inside attribute values ("..." and '...')
function esc(str) {
  if (str === null || str === undefined || str === '') return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showLoading(show) {
  loading.classList.toggle('visible', show);
}

function showError(msg) {
  var el = document.getElementById('snapshot-error');
  if (el) {
    el.textContent = msg;
    el.hidden = false;
    setTimeout(function() { el.hidden = true; }, 5000);
  }
  console.error(msg);
}

// Toast notification
// action: { label, run } adds a button (Undo) and keeps the message up longer
var toastTimer = null;
function showToast(msg, action) {
  var existing = document.querySelector('.toast');
  if (existing) existing.remove();
  clearTimeout(toastTimer);
  var toast = document.createElement('div');
  toast.className = 'toast' + (action ? ' has-action' : '') + (action && (actionSheet.classList.contains('visible') || $('#budget-sheet').classList.contains('visible')) ? ' is-top' : '');   // an open sheet's buttons stay reachable
  toast.setAttribute('role', 'status');
  var text = document.createElement('span');
  text.textContent = msg;
  toast.appendChild(text);
  var hide = function() { toast.classList.remove('visible'); setTimeout(function() { toast.remove(); }, 300); };
  if (action) {
    var btn = document.createElement('button');
    btn.type = 'button'; btn.textContent = action.label;
    btn.addEventListener('click', function() { clearTimeout(toastTimer); hide(); action.run(); });
    toast.appendChild(btn);
  }
  document.body.appendChild(toast);
  requestAnimationFrame(function() { toast.classList.add('visible'); });
  toastTimer = setTimeout(hide, action ? 6000 : 1500);
}

// A toast with a title and a sentence or two, for when one line can't explain it. Tap to close.
function showNote(title, text) {
  showToast(title);
  var note = document.querySelector('.toast');
  note.classList.add('is-note');
  note.firstChild.className = 'toast-title';
  var p = document.createElement('p');
  p.textContent = text;
  note.appendChild(p);
  var hide = function() { note.classList.remove('visible'); setTimeout(function() { note.remove(); }, 300); };
  note.addEventListener('click', function() { clearTimeout(toastTimer); hide(); });
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hide, Math.max(6000, text.split(' ').length * 330));   // long enough to read
}

// The one way to ask "are you sure?": a bottom sheet over everything, the action spelled out on
// its button (red, or green with safe), an optional second choice (alt), and Cancel
function confirmSheet(o) {
  var s = $('#confirm-sheet');
  if (!s) return;
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  $('#confirm-title').textContent = o.title;
  $('#confirm-text').textContent = o.text || '';
  $('#confirm-text').hidden = !o.text;
  var ok = $('#confirm-ok'), alt = $('#confirm-alt'), cancel = $('#confirm-cancel');
  ok.textContent = o.confirm || 'Delete';
  ok.classList.toggle('is-safe', !!o.safe);
  alt.hidden = !o.alt; alt.textContent = o.alt ? o.alt.label : '';
  cancel.textContent = o.cancel || 'Cancel';
  function close() { s.classList.remove('visible'); s.setAttribute('aria-hidden', 'true'); }
  ok.onclick = function() { close(); o.onConfirm(); };
  alt.onclick = function() { close(); if (o.alt) o.alt.fn(); };
  cancel.onclick = close;
  s.onclick = function(e) { if (e.target === s) close(); };
  s.classList.add('visible'); s.setAttribute('aria-hidden', 'false');
  setTimeout(function() { cancel.focus({ preventScroll: true }); }, 50);
}

// Tap outside a popup to close it, same as Cancel. Only counts when the tap also started
// outside: a drag that begins inside (selecting text, moving a crop) and ends on the
// backdrop must not close it.
(function wireBackdropClose() {
  var downOn = null;
  document.addEventListener('pointerdown', function(e) { downOn = e.target; }, true);
  document.addEventListener('click', function(e) {
    var t = e.target;
    if (!t.classList || !(t.classList.contains('modal-overlay') || t.classList.contains('action-sheet-overlay'))) return;
    if (downOn !== t) { e.stopImmediatePropagation(); return; }
    if (t.classList.contains('modal-overlay') || t.id === 'disconnect-sheet' || t.id === 'stopped-sheet' || t.id === 'purge-sheet' || t.id === 'budget-sheet' || t.id === 'export-sheet') {
      var cancel = t.querySelector('[id$="-cancel"]');
      if (cancel) cancel.click();
    }
  }, true);
})();

// Settings > Your logos: rename in place, delete with a second tap
(function wireCustomLogosSettings() {
  var list = $('#custom-logos-list');
  if (!list) return;
  function save(input) {
    var row = input.closest('.mylogo'), logo = row && customLogoById(row.dataset.id);
    if (!logo) return;
    var name = input.value.trim().slice(0, 60);
    if (!name) { input.value = logo.name; return; }
    if (name === logo.name) return;
    logo.name = name;
    sb.from('custom_logos').update({ name: name }).eq('id', logo.id).then(function(r) { showToast(r.error ? 'Couldn’t rename' : 'Renamed'); });
  }
  list.addEventListener('focusout', function(e) { if (e.target.classList.contains('mylogo-name')) save(e.target); });
  list.addEventListener('keydown', function(e) { if (e.key === 'Enter' && e.target.classList.contains('mylogo-name')) { e.preventDefault(); e.target.blur(); } });
  list.addEventListener('click', function(e) {
    var del = e.target.closest('.mylogo-del');
    if (!del) return;
    var logoId = del.closest('.mylogo').dataset.id;
    confirmSheet({ title: 'Delete this logo?', text: 'Purchases using it go back to the automatic logo.', confirm: 'Delete logo',
      onConfirm: function() { deleteCustomLogo(logoId).then(function() { showToast('Logo deleted'); }); } });
  });
})();

})();
