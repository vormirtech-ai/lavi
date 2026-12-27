/*  views/pos.js — the order screen.
 *  Left:   categories.
 *  Centre: order type, customer, search and the touch tiles.
 *  Right:  the running order, the selected line's editor, totals and Charge.
 *  Bottom: order actions.
 */
(function (App) {
  'use strict';

  var U = App.U, UI = App.UI, Store = App.Store;
  var DRAFT_KEY = 'lavi_pos.draft';
  var BEST_DAYS = 30, BEST_COUNT = 24;

  var ORDER_TYPES = [
    { id: 'Dine-In',  label: 'Dine-In',   icon: 'dine' },
    { id: 'Takeaway', label: 'Take Away', icon: 'bag' },
    { id: 'Delivery', label: 'Delivery',  icon: 'truck' },
    { id: 'Parcel',   label: 'Parcel',    icon: 'box' }
  ];

  var ICONS = {
    dine:   '<path d="M4 10h16M6 10v9M18 10v9M12 10v9M8 5h8l2 5H6z"/>',
    bag:    '<path d="M5 8h14l-1 12H6zM9 8V6a3 3 0 0 1 6 0v2"/>',
    truck:  '<path d="M3 6h11v10H3zM14 10h4l3 3v3h-7"/><circle cx="7.5" cy="17.5" r="2"/><circle cx="17.5" cy="17.5" r="2"/>',
    box:    '<path d="M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8"/>',
    search: '<circle cx="11" cy="11" r="6"/><path d="M16 16l4 4"/>',
    trash:  '<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13M10.5 11v5M13.5 11v5"/>',
    plus:   '<path d="M12 5v14M5 12h14"/>',
    minus:  '<path d="M5 12h14"/>'
  };

  var cart = [];
  var meta = newMeta();
  var activeCat = 'quick';
  var search = '';
  var selected = null;   // key of the order line open in the editor
  var bestIds = [];      // item ids, best seller first
  var root = null;

  function icon(name) {
    return U.el('span', { class: 'ico', 'aria-hidden': 'true',
      html: '<svg viewBox="0 0 24 24">' + ICONS[name] + '</svg>' });
  }

  function newMeta() {
    return {
      billId: null, billNo: null, createdAt: null, status: 'new',
      orderType: 'Dine-In', tableNo: '', customerName: '', customerPhone: '',
      discountType: 'flat', discountValue: 0, paymentMode: 'Cash', note: ''
    };
  }

  /* ------------------------------------------------------------ draft */

  function saveDraft() {
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify({ cart: cart, meta: meta }));
    } catch (e) { /* storage full — the order is still safe in memory */ }
  }

  function loadDraft() {
    try {
      var raw = localStorage.getItem(DRAFT_KEY);
      if (!raw) return;
      var d = JSON.parse(raw);
      if (d && Array.isArray(d.cart) && d.cart.length) {
        cart = d.cart;
        meta = Object.assign(newMeta(), d.meta || {});
      }
    } catch (e) { /* ignore a corrupt draft */ }
  }

  function clearDraft() {
    try { localStorage.removeItem(DRAFT_KEY); } catch (e) {}
  }

  /* ------------------------------------------------------------- cart */

  function keyFor(itemId, variant) { return itemId + '||' + variant; }

  function addToCart(itemId, variant) {
    var item = Store.menuItem(itemId);
    if (!item) return;
    var v = item.variants.filter(function (x) { return x.label === variant; })[0];
    if (!v) return;

    var key = keyFor(itemId, variant);
    var line = cart.filter(function (l) { return l.key === key; })[0];
    if (line) line.qty += 1;
    else cart.push({
      key: key, itemId: itemId, name: item.name, cat: item.cat,
      variant: variant, price: v.price, qty: 1, note: ''
    });

    selected = key;
    saveDraft();
    renderCart();
    flashLine(key);
  }

  function setQty(key, qty) {
    var i = cart.findIndex(function (l) { return l.key === key; });
    if (i < 0) return;
    qty = Math.max(0, Math.round(U.num(qty)));
    if (qty === 0) {
      cart.splice(i, 1);
      if (selected === key) selected = cart.length ? cart[Math.min(i, cart.length - 1)].key : null;
    } else {
      cart[i].qty = Math.min(qty, 999);
      selected = key;
    }
    saveDraft();
    renderCart();
  }

  function resetOrder() {
    cart = [];
    meta = newMeta();
    selected = null;
    clearDraft();
    closeCart();
    renderOrder();
  }

  function flashLine(key) {
    var node = root && root.querySelector('[data-line="' + CSS.escape(key) + '"]');
    if (!node) return;
    node.classList.add('is-flash');
    node.scrollIntoView({ block: 'nearest' });
    setTimeout(function () { node.classList.remove('is-flash'); }, 400);
  }

  /* ------------------------------------------------------- menu panel */

  function visibleItems() {
    var items = Store.activeMenu();
    if (search) {
      return items.filter(function (i) {
        return U.match(i.name, search) || U.match(Store.category(i.cat).name, search);
      });
    }
    if (activeCat === 'quick') return items.filter(function (i) { return i.popular; });
    if (activeCat === 'best') {
      return items.filter(function (i) { return bestIds.indexOf(i.id) !== -1; })
        .sort(function (a, b) { return bestIds.indexOf(a.id) - bestIds.indexOf(b.id); });
    }
    if (activeCat === 'all') return items;
    return items.filter(function (i) { return i.cat === activeCat; });
  }

  // The menu card has no veg / non-veg field, so the dot is worked out from the
  // category and the item's name.
  var NON_VEG_CATS = ['nonveg', 'nvrice'];
  var NON_VEG_WORDS = /\b(anda|egg|eggs|omelet|omelette|chicken|murg|murgh|mutton|gosht|keema|machhli|machli|fish|prawn|prawns|jhinga|non[- ]?veg)\b/i;

  function isNonVeg(item) {
    return NON_VEG_CATS.indexOf(item.cat) !== -1 ||
      NON_VEG_WORDS.test(item.name + ' ' + Store.category(item.cat).name);
  }

  /*  One tile per item. A single-price item is one big button; an item sold as
   *  Half / Full (or Tari / Masala) carries one button per size, so every item
   *  is still a single tap.
   */
  function tile(item) {
    var nonVeg = isNonVeg(item);
    var single = item.variants.length === 1;

    var top = U.el('span', { class: 'tile__top' }, [
      U.el('span', { class: 'tile__name', text: item.name }),
      item.note ? U.el('span', { class: 'tile__note', text: item.note }) : null,
      U.el('span', { class: 'tile__dot' + (nonVeg ? ' is-nonveg' : ''), title: nonVeg ? 'Non-veg' : 'Veg' }),
      U.el('span', { class: 'tile__qty', hidden: true })
    ]);

    function price(v) {
      return [
        v.label !== 'Plate' ? U.el('span', { class: 'tile__size', text: v.label }) : null,
        U.el('span', { class: 'tile__price', text: '₹' + U.moneyShort(v.price) })
      ];
    }

    if (single) {
      var only = item.variants[0];
      return U.el('button', {
        type: 'button', class: 'tile js-add', dataset: { tile: item.id, item: item.id, variant: only.label }
      }, [top, U.el('span', { class: 'tile__foot' }, [
        U.el('span', { class: 'tile__add' }, price(only))
      ])]);
    }

    return U.el('div', { class: 'tile', dataset: { tile: item.id } }, [
      top,
      U.el('span', { class: 'tile__foot' }, item.variants.map(function (v) {
        return U.el('button', {
          type: 'button', class: 'tile__add js-add',
          dataset: { item: item.id, variant: v.label },
          'aria-label': item.name + ' ' + v.label + ' ₹' + U.moneyShort(v.price)
        }, price(v));
      }))
    ]);
  }

  function tileGrid(items) {
    return U.el('div', { class: 'tiles' }, items.map(tile));
  }

  function renderMenu() {
    var host = root.querySelector('#menu-body');
    if (!host) return;
    host.innerHTML = '';
    host.scrollTop = 0;

    var items = visibleItems();
    if (!items.length) {
      host.appendChild(search
        ? UI.empty('', 'No items found', 'Nothing matches “' + search + '”.')
        : activeCat === 'best'
          ? UI.empty('', 'No sales yet', 'Items sold in the last ' + BEST_DAYS + ' days will show here.')
          : UI.empty('', 'No items here', 'Add items to this category on the Menu screen.'));
      return;
    }

    if (activeCat === 'best' && !search) {
      host.appendChild(tileGrid(items));
      renderTileCounts();
      return;
    }

    var groups = U.groupBy(items, function (i) { return i.cat; });
    // Any category no longer in the settings list still gets rendered.
    var ids = Store.categories().map(function (c) { return c.id; });
    ids = ids.filter(function (id) { return groups[id]; })
      .concat(Object.keys(groups).filter(function (id) { return ids.indexOf(id) === -1; }));

    ids.forEach(function (id) {
      if (ids.length > 1) {
        host.appendChild(U.el('h2', { class: 'tiles__title', text: Store.category(id).name }));
      }
      host.appendChild(tileGrid(U.sortBy(groups[id], 'sort')));
    });
    renderTileCounts();
  }

  // Shows how many of each item are already on the order.
  function renderTileCounts() {
    var counts = {};
    cart.forEach(function (l) { counts[l.itemId] = (counts[l.itemId] || 0) + l.qty; });
    U.qsa('[data-tile]', root).forEach(function (node) {
      var badge = node.querySelector('.tile__qty');
      var n = counts[node.dataset.tile] || 0;
      badge.hidden = !n;
      badge.textContent = n ? '×' + n : '';
    });
  }

  function pickCategory(id) {
    activeCat = id;
    search = '';
    var box = root.querySelector('#menu-search');
    if (box) box.value = '';
    renderTabs();
    renderMenu();
  }

  function renderTabs() {
    var host = root.querySelector('#cat-tabs');
    if (!host) return;
    host.innerHTML = '';
    var tabs = [{ id: 'quick', name: 'Quick Picks' }]
      .concat(Store.categories())
      .concat([{ id: 'all', name: 'Full Menu' }]);

    tabs.forEach(function (t) {
      var on = activeCat === t.id && !search;
      host.appendChild(U.el('button', {
        type: 'button', class: 'rail__btn' + (on ? ' is-active' : ''),
        'aria-pressed': on ? 'true' : 'false', text: t.name,
        onclick: function () { pickCategory(t.id); }
      }));
    });
    var best = root.querySelector('#btn-best');
    if (best) best.classList.toggle('is-active', activeCat === 'best' && !search);
  }

  function showBestSellers() {
    var today = U.today();
    Store.billsBetween(U.addDays(today, -BEST_DAYS), today).then(function (bills) {
      var sold = {};
      bills.forEach(function (b) {
        if (b.status !== 'paid') return;
        (b.items || []).forEach(function (l) { sold[l.itemId] = (sold[l.itemId] || 0) + U.num(l.qty); });
      });
      bestIds = Object.keys(sold)
        .sort(function (a, b) { return sold[b] - sold[a]; }).slice(0, BEST_COUNT);
      pickCategory('best');
    }).catch(UI.err);
  }

  /* ------------------------------------------------------ order panel */

  function toggleCart() {
    document.body.classList.toggle('is-cart-open');
  }

  function closeCart() {
    document.body.classList.remove('is-cart-open');
  }

  function totals() {
    return Store.calcTotals(cart, {
      discountType: meta.discountType,
      discountValue: meta.discountValue
    });
  }

  function lineFor(key) {
    return cart.filter(function (l) { return l.key === key; })[0];
  }

  function lineAmount(l) { return U.round2(l.price * l.qty); }

  function renderOrder() {
    renderCart();
    renderHeaderMeta();
  }

  function renderCart() {
    if (!root.querySelector('#cart-body')) return;
    renderLines();
    renderEditor();
    renderTotals();
  }

  function renderLines() {
    var host = root.querySelector('#cart-body');
    var scroll = host.scrollTop;
    host.innerHTML = '';

    if (!cart.length) {
      host.appendChild(UI.empty('', 'No items yet', 'Tap an item to start the order.'));
    }
    cart.forEach(function (l) {
      var on = l.key === selected;
      host.appendChild(U.el('div', { class: 'line' + (on ? ' is-selected' : ''), dataset: { line: l.key } }, [
        U.el('button', {
          type: 'button', class: 'line__pick', 'aria-pressed': on ? 'true' : 'false',
          onclick: function () { selected = l.key; renderCart(); }
        }, [
          U.el('span', { class: 'line__name' }, [
            U.el('span', { text: l.name + (l.variant && l.variant !== 'Plate' ? ' (' + l.variant + ')' : '') }),
            U.el('small', { class: 'line__note', text: l.note || '', hidden: !l.note })
          ]),
          U.el('span', { class: 'line__num line__num--qty', text: String(l.qty) }),
          U.el('span', { class: 'line__num', text: U.money(l.price) }),
          U.el('span', { class: 'line__num', text: U.money(lineAmount(l)) })
        ]),
        U.el('button', {
          type: 'button', class: 'line__del', 'aria-label': 'Remove ' + l.name,
          onclick: function () { setQty(l.key, 0); }
        }, [icon('trash')])
      ]));
    });
    host.scrollTop = scroll;
    renderTileCounts();
  }

  /*  Editor for the selected line. Typing updates the row and the totals in
   *  place, never the editor itself, so the cursor and the next tap survive.
   */
  function renderEditor() {
    var host = root.querySelector('#cart-editor');
    var l = lineFor(selected);
    host.innerHTML = '';
    host.hidden = !l;
    if (!l) return;

    var amount = U.el('output', { class: 'editor__box', text: U.money(lineAmount(l)) });

    host.appendChild(U.el('div', { class: 'editor__row' }, [
      U.el('button', { type: 'button', class: 'round-btn', 'aria-label': 'One less',
        onclick: function () { setQty(l.key, l.qty - 1); } }, [icon('minus')]),
      U.el('label', { class: 'editor__field' }, [
        U.el('span', { text: 'Qty' }),
        U.el('input', {
          class: 'editor__box', type: 'text', inputmode: 'numeric', value: l.qty, autocomplete: 'off',
          onfocus: function (e) { e.target.select(); },
          oninput: function (e) {
            var n = Math.round(U.num(e.target.value));
            if (n < 1) return;
            l.qty = Math.min(n, 999);
            amount.textContent = U.money(lineAmount(l));
            saveDraft();
            renderLines();
            renderTotals();
          },
          onblur: function (e) { e.target.value = l.qty; }
        })
      ]),
      U.el('button', { type: 'button', class: 'round-btn', 'aria-label': 'One more',
        onclick: function () { setQty(l.key, l.qty + 1); } }, [icon('plus')]),
      U.el('div', { class: 'editor__field' }, [
        U.el('span', { text: 'Rate' }), U.el('output', { class: 'editor__box', text: U.money(l.price) })
      ]),
      U.el('div', { class: 'editor__field' }, [U.el('span', { text: 'Amount' }), amount])
    ]));

    host.appendChild(U.el('input', {
      class: 'editor__note', type: 'text', value: l.note || '', autocomplete: 'off',
      'aria-label': 'Kitchen note for ' + l.name,
      placeholder: 'Kitchen note, e.g. kam mirchi, extra butter',
      oninput: function (e) {
        l.note = e.target.value.trim();
        saveDraft();
        renderLines();
      }
    }));
  }

  function renderTotals() {
    var t = totals();
    var s = Store.settings();
    var cur = s.currency;
    var host = root.querySelector('#cart-foot');
    host.innerHTML = '';

    function cell(label, value, cls) {
      host.appendChild(U.el('div', { class: 'sum' + (cls ? ' ' + cls : '') }, [
        U.el('span', { text: label }), U.el('strong', { text: value })
      ]));
    }

    cell('Sub total', cur + U.money(t.subtotal));
    host.appendChild(U.el('button', { type: 'button', class: 'sum sum--btn', onclick: discountDialog }, [
      U.el('span', { text: 'Discount' + (t.discount > 0 && t.discountType === 'percent' ? ' ' + t.discountValue + '%' : '') }),
      U.el('strong', { text: (t.discount > 0 ? '− ' : '') + cur + U.money(t.discount) })
    ]));
    if (t.serviceCharge > 0) cell('Service ' + t.serviceChargeRate + '%', cur + U.money(t.serviceCharge));
    cell(t.gstRate ? 'GST ' + t.gstRate + '%' : 'Tax', cur + U.money(t.tax));
    if (t.roundOff) cell('Round off', (t.roundOff > 0 ? '+ ' : '− ') + cur + U.money(Math.abs(t.roundOff)));
    cell('Total', cur + U.money(t.total), 'sum--total');

    root.querySelector('#cart-count').textContent = t.qty;
    root.querySelector('#cart-count').hidden = !t.qty;
    root.querySelector('#charge-total').textContent = cur + U.money(t.total);
    root.querySelector('#bar-count').textContent = t.qty ? t.qty + (t.qty === 1 ? ' item' : ' items') : 'No items yet';
    root.querySelector('#bar-total').textContent = cur + U.money(t.total);

    ['#btn-settle', '#bar-settle', '#btn-hold', '#btn-clear'].forEach(function (id) {
      root.querySelector(id).disabled = !cart.length;
    });
    root.querySelector('#btn-void').disabled = !(meta.billId && meta.status === 'open');
  }

  /* ---------------------------------------------------- order options */

  function setOrderType(type) {
    meta.orderType = type;
    if (type !== 'Dine-In') meta.tableNo = '';
    saveDraft();
    renderHeaderMeta();
    if (type === 'Dine-In' && !meta.tableNo) tableDialog();
  }

  function tableDialog() {
    Store.openBills().then(function (bills) {
      var busy = {};
      bills.forEach(function (b) {
        if (b.tableNo && b.id !== meta.billId) busy[b.tableNo] = b.billNo;
      });

      return UI.modal({
        title: 'Choose a table', size: 'md',
        body: function (close) {
          var grid = U.el('div', { class: 'table-grid' });
          for (var i = 1; i <= U.num(Store.settings().tables, 12); i++) {
            var no = String(i);
            grid.appendChild(U.el('button', {
              type: 'button',
              class: 'table-btn' + (busy[no] ? ' is-busy' : '') + (String(meta.tableNo) === no ? ' is-active' : ''),
              onclick: close.bind(null, no)
            }, [
              U.el('strong', { text: no }),
              U.el('small', { text: busy[no] ? 'Held ' + busy[no] : 'Free' })
            ]));
          }
          return grid;
        },
        actions: [{ label: 'Cancel', value: null }, { label: 'No table', value: 'none' }]
      });
    }).then(function (choice) {
      if (choice === null) return;
      meta.tableNo = choice === 'none' ? '' : choice;
      if (meta.tableNo) meta.orderType = 'Dine-In';
      saveDraft();
      renderHeaderMeta();
    }).catch(UI.err);
  }

  function customerDialog() {
    var form = UI.form([
      { name: 'customerName', label: 'Customer name', type: 'text', width: 'half', value: meta.customerName, autofocus: true },
      { name: 'customerPhone', label: 'Phone', type: 'tel', width: 'half', value: meta.customerPhone }
    ]);
    return UI.modal({
      title: 'Customer', body: form.node,
      actions: [{ label: 'Cancel', value: false }, { label: 'Save customer', value: true, primary: true }]
    }).then(function (ok) {
      if (!ok) return;
      Object.assign(meta, form.values());
      saveDraft();
      renderHeaderMeta();
    });
  }

  function discountDialog() {
    var form = UI.form([
      { name: 'discountType', label: 'Discount type', type: 'select', width: 'half', value: meta.discountType,
        options: [{ value: 'flat', label: 'Flat (₹)' }, { value: 'percent', label: 'Percent (%)' }] },
      { name: 'discountValue', label: 'Value', type: 'number', width: 'half', min: 0, step: '0.01',
        value: meta.discountValue || '', autofocus: true }
    ]);
    return UI.modal({
      title: 'Apply discount', size: 'sm', body: form.node,
      actions: [
        { label: 'Remove', value: 'clear' },
        { label: 'Apply', value: 'apply', primary: true }
      ]
    }).then(function (choice) {
      if (!choice) return;
      if (choice === 'clear') { meta.discountType = 'flat'; meta.discountValue = 0; }
      else {
        var v = form.values();
        meta.discountType = v.discountType;
        meta.discountValue = Math.max(0, U.num(v.discountValue));
      }
      saveDraft();
      renderCart();
    });
  }
  // Everything on screen that comes from the order's details, not its items.
  function renderHeaderMeta() {
    if (!root.querySelector('#order-types')) return;

    U.qsa('#order-types .otype', root).forEach(function (b) {
      var on = b.dataset.type === meta.orderType;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });

    root.querySelector('#order-no').textContent = meta.billNo || 'New';

    var dineIn = meta.orderType === 'Dine-In';
    root.querySelector('#order-table').textContent = dineIn
      ? (meta.tableNo ? 'Table ' + meta.tableNo : 'Choose table')
      : meta.orderType;

    root.querySelector('#order-customer').textContent =
      [meta.customerName, meta.customerPhone].filter(Boolean).join(' - ') || 'Walk-in customer';

    root.querySelector('#order-note').value = meta.note || '';
  }

  /* ------------------------------------------------------- settlement */

  function buildBill(status, billNo) {
    var t = totals();
    return {
      id: meta.billId || U.uid('bill'),
      billNo: billNo,
      date: U.today(meta.createdAt ? new Date(meta.createdAt) : new Date()),
      createdAt: meta.createdAt || Date.now(),
      status: status,
      orderType: meta.orderType,
      tableNo: meta.tableNo,
      customerName: meta.customerName,
      customerPhone: meta.customerPhone,
      note: meta.note,
      paymentMode: meta.paymentMode,
      items: t.items.map(function (l) {
        return { itemId: l.itemId, name: l.name, cat: l.cat, variant: l.variant,
          price: l.price, qty: l.qty, amount: l.amount, note: l.note || '' };
      }),
      qty: t.qty,
      subtotal: t.subtotal,
      discountType: t.discountType,
      discountValue: t.discountValue,
      discount: t.discount,
      serviceChargeRate: t.serviceChargeRate,
      serviceCharge: t.serviceCharge,
      gstRate: t.gstRate,
      tax: t.tax,
      cgst: t.cgst,
      sgst: t.sgst,
      roundOff: t.roundOff,
      total: t.total
    };
  }

  function hold() {
    if (!cart.length) return;
    var promise = meta.billNo && meta.status === 'open'
      ? Promise.resolve(meta.billNo)
      : App.DB.nextSeq('token', 0).then(function (n) { return 'T-' + n; });

    promise.then(function (no) {
      var bill = buildBill('open', no);
      return Store.saveBill(bill);
    }).then(function (bill) {
      UI.ok('Order ' + bill.billNo + ' held.');
      resetOrder();
      refreshHeld();
    }).catch(UI.err);
  }

  function settle() {
    if (!cart.length) return;
    var t = totals();
    var s = Store.settings();

    var changeNote = U.el('div', { class: 'settle__change' });

    function refreshChange() {
      var mode = form.inputs.paymentMode.value;
      var got = U.num(form.inputs.tendered.value);
      var out = changeNote;
      if (mode === 'Due') {
        var due = U.round2(Math.max(0, t.total - Math.min(got, t.total)));
        out.textContent = due > 0
          ? 'Udhaar (baaki): ₹' + U.money(due)
          : 'Nothing outstanding — the bill is fully paid.';
        out.className = 'settle__change' + (due > 0 ? ' is-due' : '');
      } else {
        var change = got - t.total;
        out.textContent = change >= 0 ? 'Change to return: ₹' + U.money(change) : 'Short by ₹' + U.money(-change);
        out.className = 'settle__change' + (change < 0 ? ' is-short' : '');
      }
    }

    function applyMode() {
      var due = form.inputs.paymentMode.value === 'Due';
      form.show('customerName', due);
      form.show('customerPhone', due);
      form.label('tendered', due ? 'Received now (₹)' : 'Cash received');
      if (due && !form.inputs.tenderedTouched) form.inputs.tendered.value = 0;
      if (!due) form.inputs.tendered.value = Math.ceil(t.total);
      refreshChange();
    }

    var form = UI.form([
      { name: 'paymentMode', label: 'Payment mode', type: 'select', width: 'half', value: meta.paymentMode,
        options: ['Cash', 'UPI', 'Card', 'Due'].map(function (x) { return { value: x, label: x === 'Due' ? 'Due (Udhaar)' : x }; }) },
      { name: 'tendered', label: 'Cash received', type: 'number', width: 'half', min: 0, step: '1',
        value: Math.ceil(t.total), autofocus: true,
        onInput: function () { form.inputs.tenderedTouched = true; refreshChange(); } },
      { name: 'customerName', label: 'Customer name', type: 'text', width: 'half', required: true,
        value: meta.customerName, placeholder: 'Who is taking the udhaar' },
      { name: 'customerPhone', label: 'Phone number', type: 'tel', width: 'half',
        value: meta.customerPhone, placeholder: '10-digit mobile' },
      { name: 'print', label: 'Print bill after saving', type: 'checkbox', value: true }
    ]);

    form.inputs.paymentMode.addEventListener('change', applyMode);

    var body = U.el('div', {}, [
      U.el('div', { class: 'settle__total' }, [
        U.el('span', { text: 'Total payable' }),
        U.el('strong', { text: s.currency + U.money(t.total) })
      ]),
      form.node,
      changeNote
    ]);

    applyMode();

    UI.modal({
      title: 'Settle bill', body: body,
      actions: [
        { label: 'Cancel', value: false },
        {
          label: 'Save & Finish', primary: true,
          onClick: function (close) {
            if (form.inputs.paymentMode.value === 'Due' && !form.inputs.customerName.value.trim()) {
              form.inputs.customerName.focus();
              UI.err('A due bill needs the customer’s name.');
              return false;
            }
            close(true);
            return true;
          }
        }
      ]
    }).then(function (ok) {
      if (!ok) return;
      var v = form.values();
      meta.paymentMode = v.paymentMode;

      // Held orders carry a token number; a real bill number is minted on payment.
      var needsNumber = !meta.billNo || String(meta.billNo).indexOf('T-') === 0;
      var numberPromise = needsNumber ? Store.nextBillNo() : Promise.resolve(meta.billNo);

      numberPromise.then(function (no) {
        var bill = buildBill('paid', no);
        bill.tendered = U.num(v.tendered);

        if (v.paymentMode === 'Due') {
          bill.customerName = v.customerName;
          bill.customerPhone = v.customerPhone;
          bill.customerId = Store.customerKey(v.customerName, v.customerPhone);
          Store.markBillDue(bill, v.tendered);
          bill.change = 0;
          return Store.saveCustomer({ name: v.customerName, phone: v.customerPhone })
            .then(function () { return Store.saveBill(bill); });
        }

        bill.change = U.round2(Math.max(0, bill.tendered - bill.total));
        bill.dueAmount = 0;
        return Store.saveBill(bill);
      }).then(function (bill) {
        UI.ok(bill.dueAmount > 0
          ? 'Bill ' + bill.billNo + ' — ₹' + U.money(bill.dueAmount) + ' udhaar on ' + bill.customerName
          : 'Bill ' + bill.billNo + ' saved — ' + Store.settings().currency + U.money(bill.total));
        if (v.print) App.Receipt.print(bill, Store.settings());
        resetOrder();
        refreshHeld();
        App.Shell.refreshTodayStat();
      }).catch(UI.err);
    });
  }

  /* ------------------------------------------------------ held orders */

  function refreshHeld() {
    var host = root && root.querySelector('#held-strip');
    if (!host) return;
    Store.openBills().then(function (bills) {
      host.innerHTML = '';
      if (!bills.length) { host.hidden = true; return; }
      host.hidden = false;
      host.appendChild(U.el('span', { class: 'held__label', text: 'Held orders' }));
      bills.forEach(function (b) {
        host.appendChild(U.el('button', {
          type: 'button', class: 'held-chip',
          onclick: function () { resumeBill(b); }
        }, [
          U.el('strong', { text: b.billNo }),
          U.el('span', { text: (b.tableNo ? 'T' + b.tableNo + ' • ' : '') + '₹' + U.moneyShort(b.total) })
        ]));
      });
    });
  }

  function resumeBill(bill) {
    var proceed = cart.length
      ? UI.confirm('Replace current order?', 'The order on screen has not been saved. Open ' + bill.billNo + ' instead?', 'Open it')
      : Promise.resolve(true);

    proceed.then(function (yes) {
      if (!yes) return;
      cart = bill.items.map(function (l) {
        return {
          key: keyFor(l.itemId, l.variant), itemId: l.itemId, name: l.name, cat: l.cat,
          variant: l.variant, price: l.price, qty: l.qty, note: l.note || ''
        };
      });
      meta = Object.assign(newMeta(), {
        billId: bill.id, billNo: bill.billNo, createdAt: bill.createdAt, status: 'open',
        orderType: bill.orderType, tableNo: bill.tableNo,
        customerName: bill.customerName, customerPhone: bill.customerPhone,
        discountType: bill.discountType, discountValue: bill.discountValue,
        paymentMode: bill.paymentMode, note: bill.note
      });
      selected = null;
      saveDraft();
      renderOrder();
      UI.toast('Opened ' + bill.billNo);
    });
  }

  // Cancels the held order on screen. Like a cancelled bill, it stays on record.
  function voidOrder() {
    if (!meta.billId || meta.status !== 'open') return;
    var id = meta.billId, no = meta.billNo;
    UI.confirm('Void order ' + no + '?',
      'The held order is cancelled. It stays in Bills but never counts as a sale.', 'Void order', true)
      .then(function (yes) {
        if (!yes) return;
        return Store.getBill(id).then(function (bill) {
          bill.status = 'cancelled';
          return Store.saveBill(bill);
        }).then(function () {
          UI.ok('Order ' + no + ' voided.');
          resetOrder();
          refreshHeld();
        });
      }).catch(UI.err);
  }

  function clearOrder() {
    if (!cart.length) return;
    UI.confirm('Clear order?', meta.status === 'open'
      ? 'This empties the screen. ' + meta.billNo + ' stays held as it was last saved.'
      : 'All items on this order will be removed.', 'Clear order', true)
      .then(function (yes) { if (yes) { resetOrder(); UI.toast('Order cleared'); } });
  }

  /* ------------------------------------------------------------ mount */

  function onKey(e) {
    if (!root || !document.body.contains(root)) return;
    if (document.body.classList.contains('is-modal-open')) return;
    if (e.key === 'F2') { e.preventDefault(); root.querySelector('#menu-search').focus(); }
    if (e.key === 'F4') { e.preventDefault(); settle(); }
    if (e.key === 'F6') { e.preventDefault(); hold(); }
  }

  function footBtn(id, label, onclick, title) {
    return U.el('button', { id: id, type: 'button', class: 'foot__btn', text: label, onclick: onclick, title: title || null });
  }

  function render(container) {
    root = container;
    selected = null;
    search = '';
    loadDraft();
    var s = Store.settings();

    container.innerHTML = '';
    container.appendChild(U.el('div', { class: 'pos' }, [
      // ---- categories ----
      U.el('div', { class: 'pos__rail' }, [
        U.el('div', { class: 'rail__brand', text: s.name }),
        U.el('div', { class: 'rail__title', text: 'Category' }),
        U.el('div', { id: 'cat-tabs', class: 'rail__list' })
      ]),

      // ---- items ----
      U.el('div', { class: 'pos__menu' }, [
        U.el('div', { id: 'order-types', class: 'otypes' }, ORDER_TYPES.map(function (t) {
          return U.el('button', {
            type: 'button', class: 'otype', dataset: { type: t.id },
            onclick: function () { setOrderType(t.id); }
          }, [icon(t.icon), U.el('span', { text: t.label })]);
        })),
        U.el('div', { class: 'pos__find' }, [
          U.el('button', { type: 'button', class: 'customer', title: 'Customer details', onclick: customerDialog }, [
            icon('plus'), U.el('span', { id: 'order-customer', class: 'customer__name' })
          ]),
          U.el('label', { class: 'finder' }, [
            icon('search'),
            U.el('input', {
              id: 'menu-search', class: 'finder__input', type: 'search', 'aria-label': 'Search items',
              placeholder: 'Search items (F2)', autocomplete: 'off',
              oninput: U.debounce(function (e) {
                search = e.target.value.trim();
                renderTabs();
                renderMenu();
              }, 120)
            })
          ])
        ]),
        U.el('div', { id: 'held-strip', class: 'held', hidden: true }),
        U.el('div', { id: 'menu-body', class: 'pos__menu-body' })
      ]),

      // ---- order actions ----
      U.el('div', { class: 'pos__foot' }, [
        footBtn('btn-void', 'Void', voidOrder, 'Cancel the held order on screen'),
        footBtn('btn-clear', 'Clear', clearOrder),
        footBtn('btn-history', 'History', function () { App.Router.go('bills'); }),
        footBtn('btn-best', 'Most Sell', showBestSellers, 'Best sellers of the last ' + BEST_DAYS + ' days'),
        footBtn('btn-hold', 'Hold', hold, 'Hold this order (F6)')
      ]),

      // On a small screen the order panel is a sheet, so a bar keeps the running
      // total and the charge button in reach at all times.
      U.el('div', { class: 'pos__bar' }, [
        U.el('button', { type: 'button', class: 'pos__bar-open', onclick: toggleCart }, [
          U.el('span', { id: 'bar-count', class: 'pos__bar-count' }),
          U.el('span', { id: 'bar-total', class: 'pos__bar-total' })
        ]),
        U.el('button', { id: 'bar-settle', type: 'button', class: 'pos__bar-charge', text: 'Charge', onclick: settle })
      ]),

      // ---- the order ----
      U.el('aside', { class: 'pos__cart', 'aria-label': 'Current order' }, [
        U.el('header', { class: 'order-head' }, [
          U.el('span', {}, ['Order No: ', U.el('b', { id: 'order-no' })]),
          U.el('button', { id: 'order-table', type: 'button', class: 'order-head__table', onclick: tableDialog }),
          U.el('button', {
            type: 'button', class: 'order-head__close', 'aria-label': 'Close order panel',
            html: '&times;', onclick: closeCart
          })
        ]),
        U.el('div', { class: 'line-head' }, [
          U.el('span', { text: 'Product' }),
          U.el('span', { class: 'line-head__qty' }, ['Qty', U.el('b', { id: 'cart-count', hidden: true })]),
          U.el('span', { text: 'Each' }),
          U.el('span', { text: 'Total' })
        ]),
        U.el('div', { id: 'cart-body', class: 'lines' }),
        U.el('div', { id: 'cart-editor', class: 'editor', hidden: true }),
        U.el('div', { class: 'order-sum' }, [
          U.el('input', {
            id: 'order-note', class: 'order-note', type: 'text', autocomplete: 'off',
            placeholder: 'Type here to add a note for the whole order', 'aria-label': 'Order note',
            oninput: function (e) { meta.note = e.target.value.trim(); saveDraft(); }
          }),
          U.el('div', { id: 'cart-foot', class: 'sums' })
        ]),
        U.el('button', { id: 'btn-settle', type: 'button', class: 'charge', title: 'Charge and print (F4)', onclick: settle }, [
          U.el('span', { text: 'Charge' }), U.el('strong', { id: 'charge-total' })
        ])
      ])
    ]));

    // One delegated listener covers every tile in the menu.
    U.on(container.querySelector('#menu-body'), 'click', '.js-add', function (e, btn) {
      addToCart(btn.dataset.item, btn.dataset.variant);
    });

    renderTabs();
    renderMenu();
    renderOrder();
    refreshHeld();

    document.addEventListener('keydown', onKey);
    return function teardown() {
      document.removeEventListener('keydown', onKey);
      closeCart();
    };
  }

  App.Views = App.Views || {};
  App.Views.pos = { title: 'Order Screen', render: render };
})(window.App = window.App || {});
