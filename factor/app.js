(function () {
  'use strict';

  var LS_KEY = 'factorsaz.v1';

  /* ------------------------------------------------------------------ */
  /* helpers                                                             */
  /* ------------------------------------------------------------------ */

  function faDigits(s) {
    return String(s).replace(/[0-9]/g, function (d) { return '۰۱۲۳۴۵۶۷۸۹'[+d]; });
  }

  function enDigits(s) {
    return String(s)
      .replace(/[۰-۹]/g, function (d) { return String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)); })
      .replace(/[٠-٩]/g, function (d) { return String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)); });
  }

  function parseNum(v) {
    var s = enDigits(v == null ? '' : v).replace(/[^0-9.\-]/g, '');
    var n = parseFloat(s);
    return isFinite(n) ? n : 0;
  }

  function fmt(n) {
    n = Math.round(n);
    return faDigits(n.toLocaleString('en-US'));
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /* Gregorian -> Jalali (standard jalali algorithm) */
  function g2j(gy, gm, gd) {
    var gdm = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
    var jy = gy <= 1600 ? 0 : 979;
    gy -= gy <= 1600 ? 621 : 1600;
    var gy2 = gm > 2 ? gy + 1 : gy;
    var days = 365 * gy + Math.floor((gy2 + 3) / 4) - Math.floor((gy2 + 99) / 100) +
      Math.floor((gy2 + 399) / 400) - 80 + gd + gdm[gm - 1];
    jy += 33 * Math.floor(days / 12053);
    days %= 12053;
    jy += 4 * Math.floor(days / 1461);
    days %= 1461;
    if (days > 365) {
      jy += Math.floor((days - 1) / 365);
      days = (days - 1) % 365;
    }
    var jm = days < 186 ? 1 + Math.floor(days / 31) : 7 + Math.floor((days - 186) / 30);
    var jd = 1 + (days < 186 ? days % 31 : (days - 186) % 30);
    return [jy, jm, jd];
  }

  function pad2(n) { return n < 10 ? '0' + n : '' + n; }

  function todayJalali() {
    var d = new Date();
    var j = g2j(d.getFullYear(), d.getMonth() + 1, d.getDate());
    return faDigits(j[0] + '/' + pad2(j[1]) + '/' + pad2(j[2]));
  }

  /* number to Persian words (toman) */
  function numToWords(num) {
    var n = Math.floor(Math.abs(num));
    if (n === 0) return 'صفر';
    var ones = ['', 'یک', 'دو', 'سه', 'چهار', 'پنج', 'شش', 'هفت', 'هشت', 'نه'];
    var teens = ['ده', 'یازده', 'دوازده', 'سیزده', 'چهارده', 'پانزده', 'شانزده', 'هفده', 'هجده', 'نوزده'];
    var tens = ['', '', 'بیست', 'سی', 'چهل', 'پنجاه', 'شصت', 'هفتاد', 'هشتاد', 'نود'];
    var hundreds = ['', 'صد', 'دویست', 'سیصد', 'چهارصد', 'پانصد', 'ششصد', 'هفتصد', 'هشتصد', 'نهصد'];
    var scales = ['', 'هزار', 'میلیون', 'میلیارد', 'تریلیون'];

    function three(x) {
      var parts = [];
      var h = Math.floor(x / 100);
      var r = x % 100;
      if (h) parts.push(hundreds[h]);
      if (r >= 10 && r < 20) {
        parts.push(teens[r - 10]);
      } else {
        var t = Math.floor(r / 10);
        var o = r % 10;
        if (t) parts.push(tens[t]);
        if (o) parts.push(ones[o]);
      }
      return parts.join(' و ');
    }

    var groups = [];
    var i = 0;
    while (n > 0 && i < scales.length) {
      var g = n % 1000;
      if (g) groups.push(three(g) + (scales[i] ? ' ' + scales[i] : ''));
      n = Math.floor(n / 1000);
      i++;
    }
    if (n > 0) return 'مبلغ بسیار بزرگ';
    return groups.reverse().join(' و ');
  }

  /* ------------------------------------------------------------------ */
  /* state                                                               */
  /* ------------------------------------------------------------------ */

  function defaultState() {
    return {
      seller: { name: '', phone: '', address: '', code: '' },
      buyer: { name: '', phone: '', address: '', code: '' },
      number: '1001',
      date: todayJalali(),
      status: 'unpaid',
      items: [{ desc: '', qty: 1, price: 0, disc: 0 }],
      vat: '10',
      shipping: '0',
      notes: '',
      logo: ''
    };
  }

  var saved = null;
  try {
    saved = JSON.parse(localStorage.getItem(LS_KEY) || 'null');
  } catch (e) { saved = null; }

  var state = defaultState();
  if (saved && typeof saved === 'object') {
    Object.keys(state).forEach(function (k) {
      if (k === 'seller' || k === 'buyer') {
        if (saved[k] && typeof saved[k] === 'object') {
          Object.keys(state[k]).forEach(function (f) {
            if (typeof saved[k][f] === 'string') state[k][f] = saved[k][f];
          });
        }
      } else if (k === 'items') {
        if (Array.isArray(saved.items) && saved.items.length) {
          state.items = saved.items.slice(0, 200).map(function (it) {
            return {
              desc: String(it && it.desc != null ? it.desc : ''),
              qty: it && it.qty != null ? it.qty : 1,
              price: it && it.price != null ? it.price : 0,
              disc: it && it.disc != null ? it.disc : 0
            };
          });
        }
      } else if (saved[k] != null && (typeof saved[k] === 'string' || typeof saved[k] === 'number')) {
        state[k] = String(saved[k]);
      }
    });
  }

  var saveTimer = null;
  function save() {
    clearTimeout(saveTimer);
    saveTimer = null;
    try { localStorage.setItem(LS_KEY, JSON.stringify(state)); } catch (e) { /* quota or private mode */ }
  }
  function saveSoon() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 400);
  }

  // flush pending writes before leaving
  window.addEventListener('beforeunload', save);

  /* ------------------------------------------------------------------ */
  /* bindings                                                            */
  /* ------------------------------------------------------------------ */

  function getVal(path) {
    var p = path.split('.');
    return p.length === 2 ? state[p[0]][p[1]] : state[p[0]];
  }
  function setVal(path, value) {
    var p = path.split('.');
    if (p.length === 2) state[p[0]][p[1]] = value;
    else state[p[0]] = value;
  }

  var bound = Array.prototype.slice.call(document.querySelectorAll('[data-bind]'));

  function fillForm() {
    bound.forEach(function (el) {
      var v = getVal(el.getAttribute('data-bind'));
      el.value = v == null ? '' : v;
    });
    updateSellerName();
    updateLogoBox();
  }

  document.addEventListener('input', function (e) {
    var el = e.target;
    if (!el || !el.getAttribute) return;
    var key = el.getAttribute('data-bind');
    if (!key) return;
    setVal(key, el.value);
    if (key === 'seller.name') updateSellerName();
    if (key === 'vat' || key === 'shipping' || key === 'number' || key === 'seller.name') {
      // nothing special beyond recalc
    }
    recalc();
    saveSoon();
  });

  document.addEventListener('change', function (e) {
    var el = e.target;
    if (!el || !el.getAttribute) return;
    var key = el.getAttribute('data-bind');
    if (key) { setVal(key, el.value); saveSoon(); }
  });

  function updateSellerName() {
    var el = document.querySelector('[data-print="seller-name"]');
    if (el) el.textContent = state.seller.name || 'نام کسب‌وکار شما';
  }

  /* ------------------------------------------------------------------ */
  /* items                                                               */
  /* ------------------------------------------------------------------ */

  var itemsBody = document.getElementById('items-body');

  function renderItems() {
    var html = '';
    state.items.forEach(function (it, i) {
      html += '<tr data-idx="' + i + '">' +
        '<td class="col-row">' + faDigits(i + 1) + '</td>' +
        '<td><input data-item="desc" placeholder="مثلاً طراحی سایت" value="' + esc(it.desc) + '" aria-label="شرح کالا"></td>' +
        '<td class="col-qty"><input data-item="qty" inputmode="decimal" value="' + esc(it.qty) + '" aria-label="تعداد"></td>' +
        '<td class="col-price"><input data-item="price" inputmode="numeric" value="' + esc(it.price) + '" aria-label="قیمت واحد"></td>' +
        '<td class="col-disc"><input data-item="disc" inputmode="numeric" value="' + esc(it.disc) + '" aria-label="تخفیف"></td>' +
        '<td class="col-total line-total">—</td>' +
        '<td class="no-print col-x"><button class="row-del" type="button" title="حذف ردیف" aria-label="حذف ردیف">×</button></td>' +
        '</tr>';
    });
    itemsBody.innerHTML = html;
  }

  itemsBody.addEventListener('input', function (e) {
    var el = e.target;
    if (!el || !el.getAttribute) return;
    var field = el.getAttribute('data-item');
    if (!field) return;
    var tr = el.closest('tr');
    var idx = tr ? +tr.dataset.idx : -1;
    if (idx < 0 || !state.items[idx]) return;
    state.items[idx][field] = el.value;
    recalc();
    saveSoon();
  });

  itemsBody.addEventListener('click', function (e) {
    var btn = e.target.closest ? e.target.closest('.row-del') : null;
    if (!btn) return;
    var tr = btn.closest('tr');
    var idx = tr ? +tr.dataset.idx : -1;
    if (idx < 0) return;
    state.items.splice(idx, 1);
    if (!state.items.length) state.items.push({ desc: '', qty: 1, price: 0, disc: 0 });
    renderItems();
    recalc();
    saveSoon();
  });

  document.getElementById('btn-add-row').addEventListener('click', function () {
    state.items.push({ desc: '', qty: 1, price: 0, disc: 0 });
    renderItems();
    recalc();
    saveSoon();
    var rows = itemsBody.querySelectorAll('tr');
    var last = rows[rows.length - 1];
    if (last) {
      var inp = last.querySelector('input');
      if (inp) inp.focus();
    }
  });

  /* ------------------------------------------------------------------ */
  /* totals                                                              */
  /* ------------------------------------------------------------------ */

  function recalc() {
    var sub = 0, disc = 0;
    var rows = itemsBody.querySelectorAll('tr');
    state.items.forEach(function (it, i) {
      var qty = parseNum(it.qty);
      var price = parseNum(it.price);
      var d = parseNum(it.disc);
      var gross = qty * price;
      var line = Math.max(0, gross - d);
      sub += gross;
      disc += d;
      var cell = rows[i] ? rows[i].querySelector('.line-total') : null;
      if (cell) cell.textContent = fmt(line);
    });

    var after = Math.max(0, sub - disc);
    var vatPct = Math.max(0, parseNum(state.vat));
    var vatAmt = Math.round(after * vatPct / 100);
    var shipping = parseNum(state.shipping);
    var total = after + vatAmt + shipping;

    document.getElementById('t-sub').textContent = fmt(sub);
    document.getElementById('t-disc').textContent = fmt(disc);
    document.getElementById('t-vat').textContent = fmt(vatAmt);
    document.getElementById('t-total').textContent = fmt(total) + ' تومان';
    document.getElementById('t-words').textContent = total > 0 ? numToWords(total) + ' تومان' : '—';
  }

  /* ------------------------------------------------------------------ */
  /* logo                                                                */
  /* ------------------------------------------------------------------ */

  var logoImg = document.getElementById('logo-img');
  var logoEmpty = document.getElementById('logo-empty');
  var logoTools = document.getElementById('logo-tools');

  function updateLogoBox() {
    if (state.logo) {
      logoImg.src = state.logo;
      logoImg.hidden = false;
      logoEmpty.hidden = true;
      logoTools.hidden = false;
    } else {
      logoImg.removeAttribute('src');
      logoImg.hidden = true;
      logoEmpty.hidden = false;
      logoTools.hidden = true;
    }
  }

  function onLogoPick(e) {
    var file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file || !/^image\//.test(file.type)) return;
    var reader = new FileReader();
    reader.onload = function () {
      var img = new Image();
      img.onload = function () {
        var maxW = 240, maxH = 96;
        var scale = Math.min(maxW / img.width, maxH / img.height, 1);
        var c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.width * scale));
        c.height = Math.max(1, Math.round(img.height * scale));
        var ctx = c.getContext('2d');
        ctx.drawImage(img, 0, 0, c.width, c.height);
        try {
          state.logo = c.toDataURL('image/png');
        } catch (err) { return; }
        updateLogoBox();
        save();
      };
      img.onerror = function () {};
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  }

  document.getElementById('logo-input').addEventListener('change', onLogoPick);
  document.getElementById('logo-input2').addEventListener('change', onLogoPick);
  document.getElementById('logo-remove').addEventListener('click', function () {
    state.logo = '';
    updateLogoBox();
    save();
  });

  /* ------------------------------------------------------------------ */
  /* actions                                                             */
  /* ------------------------------------------------------------------ */

  var toastEl = document.getElementById('toast');
  var toastTimer = null;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('show'); }, 1600);
  }

  document.getElementById('btn-save').addEventListener('click', function () {
    save();
    toast('ذخیره شد؛ دفعه بعد همین‌جا برمی‌گردد');
  });

  document.getElementById('btn-print').addEventListener('click', function () {
    save();
    var prev = document.title;
    var who = state.buyer.name || state.seller.name || '';
    document.title = 'فاکتور ' + enDigits(state.number) + (who ? ' - ' + who : '');
    window.print();
    setTimeout(function () { document.title = prev; }, 800);
  });

  document.getElementById('btn-new').addEventListener('click', function () {
    var n = parseInt(enDigits(state.number).replace(/[^0-9]/g, ''), 10);
    var next = isFinite(n) ? String(n + 1) : '1001';
    var keepSeller = state.seller;
    var keepLogo = state.logo;
    state = defaultState();
    state.seller = keepSeller;
    state.logo = keepLogo;
    state.number = next;
    fillForm();
    renderItems();
    recalc();
    save();
    toast('فاکتور جدید ساخته شد؛ شماره: ' + faDigits(next));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  /* ------------------------------------------------------------------ */
  /* init                                                                */
  /* ------------------------------------------------------------------ */

  fillForm();
  renderItems();
  recalc();
})();
