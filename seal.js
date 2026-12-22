// Encrypts and decrypts what Alenjo saves about you. One file for both sides: the app loads it
// before app.js, and the server functions import it (tools/deploy-function.sh copies it in).
//
// Each person has their own key, made on the server from DATA_KEY (a function secret, never in the
// database) and their user id. A row's private fields go into one encrypted value, `sealed`
// (AES-256-GCM, tied to the table and the person), so a database query shows only scrambled text.
//
// Rows can be in two states:
//   readable: the normal columns are filled in. They are what counts, even if `sealed` is there too.
//   sealed:   the normal columns are empty and `sealed` holds everything.
// See README, Encrypted data, for how people move from one to the other and back.
(function(root) {
  'use strict';
  // The private columns of each table
  var FIELDS = {
    synced_transactions: ['amount', 'date', 'name', 'merchant_name', 'category', 'subcategory', 'type', 'authorized_date',
      'authorized_datetime', 'enriched_merchant_name', 'enriched_logo_url', 'enriched_website', 'enriched_category_primary',
      'enriched_category_detailed', 'enriched_payment_channel', 'enriched_location_city', 'enriched_location_region',
      'enriched_location_address', 'enriched_location_postal_code', 'enriched_location_lat', 'enriched_location_lon',
      'enriched_location_store'],
    transaction_actions: ['action_type', 'split_ways', 'split_portion', 'category_override', 'nickname', 'date_override', 'note',
      'amount_override', 'amount_fixed', 'logo_override', 'category_parts'],
    liabilities: ['liability_type', 'apr_purchase', 'apr_cash', 'apr_balance_transfer', 'is_overdue', 'last_payment_amount',
      'last_payment_date', 'last_statement_balance', 'last_statement_issue_date', 'minimum_payment_amount', 'next_payment_due_date',
      'interest_rate', 'loan_name', 'loan_status', 'origination_date', 'origination_principal', 'outstanding_interest',
      'expected_payoff_date', 'ytd_interest_paid', 'ytd_principal_paid', 'repayment_plan', 'servicer', 'loan_term', 'loan_type',
      'maturity_date', 'next_monthly_payment', 'escrow_balance', 'has_pmi', 'property_address', 'past_due_amount'],
    investment_holdings: ['quantity', 'cost_basis', 'institution_value', 'institution_price', 'institution_price_as_of', 'iso_currency_code'],
    investment_securities: ['name', 'ticker_symbol', 'type', 'close_price', 'close_price_as_of', 'iso_currency_code'],
    category_budgets: ['kind', 'amount'],
    user_category_map: ['display']
  };
  // Tables found by something private (a category name, which stock): when sealed, that column holds
  // a scrambled label that is always the same for the same words, so the row can still be found
  var KEYED = { investment_holdings: 'security_id', investment_securities: 'security_id', category_budgets: 'category', user_category_map: 'source' };
  var LABEL = /^x:[A-Za-z0-9_-]{22}$/;

  var enc = new TextEncoder(), dec = new TextDecoder();
  function toB64(bytes) {
    var s = '';
    for (var i = 0; i < bytes.length; i += 8192) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
    return btoa(s);
  }
  function fromB64(s) {
    var bin = atob(s), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function hkdf(info, salt) { return { name: 'HKDF', hash: 'SHA-256', salt: enc.encode(salt || ''), info: enc.encode(info) }; }

  // The server makes a person's key from the master key. Gives back base64.
  async function userKey(masterB64, userId) {
    var raw = fromB64(String(masterB64).trim());
    if (raw.length < 32) throw new Error('DATA_KEY must be at least 32 bytes, base64');
    var base = await crypto.subtle.importKey('raw', raw, 'HKDF', false, ['deriveBits']);
    return toB64(new Uint8Array(await crypto.subtle.deriveBits(hkdf('alenjo user key v1', userId), base, 256)));
  }

  function isLabel(v) { return LABEL.test(String(v)); }
  // True when the normal columns hold the data
  function readable(table, row) {
    var k = KEYED[table];
    if (k) return !isLabel(row[k]);
    return FIELDS[table].some(function(f) { return row[f] !== null && row[f] !== undefined; });
  }
  function withoutSealed(row) { var o = Object.assign({}, row); delete o.sealed; return o; }

  // keyB64 null: encryption is off, rows pass through. only: save sealed rows with no readable copy.
  async function create(userId, keyB64, only) {
    var on = !!keyB64, aes = null, mac = null, kid = null;
    if (on) {
      var base = await crypto.subtle.importKey('raw', fromB64(keyB64), 'HKDF', false, ['deriveKey']);
      aes = await crypto.subtle.deriveKey(hkdf('seal'), base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
      mac = await crypto.subtle.deriveKey(hkdf('label'), base, { name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign']);
      kid = (await sign('key id')).slice(0, 8);   // says which key locked a value, in case the key ever changes
    }
    async function sign(text) {
      var b = new Uint8Array(await crypto.subtle.sign('HMAC', mac, enc.encode(text))).subarray(0, 16);
      return toB64(b).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    }
    function aad(kind) { return enc.encode('alenjo|' + kind + '|' + userId); }

    async function sealValue(kind, value) {
      if (!on) throw new Error('No encryption key');
      var text = JSON.stringify(value), bytes = enc.encode(text);
      // Rounded up to a multiple of 128 so the length says less about what's inside (JSON ignores trailing spaces)
      var padded = new Uint8Array(Math.ceil(bytes.length / 128) * 128).fill(32);
      padded.set(bytes);
      var iv = crypto.getRandomValues(new Uint8Array(12));
      var ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv, additionalData: aad(kind) }, aes, padded));
      var out = new Uint8Array(12 + ct.length);
      out.set(iv); out.set(ct, 12);
      return 'v1.' + kid + '.' + toB64(out);
    }
    async function openValue(kind, sealed) {
      if (!on) throw new Error('No encryption key');
      var p = String(sealed).split('.');
      if (p.length !== 3 || p[0] !== 'v1') throw new Error('Unknown encrypted format');
      if (p[1] !== kid) throw new Error('Locked with a different key');
      var b = fromB64(p[2]);
      return JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.subarray(0, 12), additionalData: aad(kind) }, aes, b.subarray(12))));
    }
    async function label(text) { return 'x:' + await sign('label|' + text); }

    // A whole row, ready to save. Any private column left out is saved as empty.
    async function seal(table, row) {
      if (!on) return row;
      var body = {}, out = Object.assign({}, row), k = KEYED[table];
      FIELDS[table].forEach(function(f) { body[f] = out[f] = row[f] === undefined ? null : row[f]; });
      if (k) body[k] = row[k];
      out.sealed = await sealValue(table, body);
      if (only) {
        FIELDS[table].forEach(function(f) { out[f] = null; });
        if (k) out[k] = await label(row[k]);
      }
      return out;
    }
    // A saved row with its private columns filled in. Fails loudly rather than giving blanks.
    async function open(table, row) {
      if (readable(table, row) || !row.sealed) return withoutSealed(row);
      return Object.assign(withoutSealed(row), await openValue(table, row.sealed));
    }
    async function openAll(table, rows) {
      var k = KEYED[table];
      var out = await Promise.all((rows || []).map(function(r) { return open(table, r); }));
      if (!k) return out;
      // The same budget or category can be saved both ways for a while: the newest one counts
      var best = {};
      out.forEach(function(r) {
        var id = [r.account_id, r.month, r.direction, r[k]].join('|'), b = best[id];
        if (!b || new Date(r.updated_at || 0) >= new Date(b.updated_at || 0)) best[id] = r;
      });
      return out.filter(function(r) { return best[[r.account_id, r.month, r.direction, r[k]].join('|')] === r; });
    }
    // Every way a row found by `text` may be saved, to delete it
    async function keys(text) { return on ? [text, await label(text)] : [text]; }

    return {
      on: on, only: on && !!only, seal: seal, open: open, openAll: openAll, keys: keys, label: label,
      sealAll: function(table, rows) { return Promise.all(rows.map(function(r) { return seal(table, r); })); },
      sealValue: sealValue, openValue: openValue
    };
  }

  root.AlenjoSeal = { FIELDS: FIELDS, KEYED: KEYED, create: create, userKey: userKey, readable: readable, isLabel: isLabel };
})(globalThis);
